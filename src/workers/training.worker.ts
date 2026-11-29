import { beginTrainingCheckpoint, exportWeights, finishTrainingCheckpoint, importWeights, runLeagueTrainingBatch } from '../utils/aiEngine';
import { initializeGame } from '../utils/gameEngine';
import type { TrainingMessage, TrainingRequest } from './trainingProtocol';

const send = (message: TrainingMessage) => postMessage(message);

onmessage = ({ data }: MessageEvent<TrainingRequest>) => {
  try {
    if (!Number.isSafeInteger(data.count) || data.count <= 0) throw new Error('学習局数が不正です');
    const imported = importWeights(data.weights);
    if (!imported.success) throw new Error(imported.message);
    let completed = 0;
    while (completed < data.count) {
      beginTrainingCheckpoint();
      const end = Math.min(completed + 1000, data.count);
      while (completed < end) {
        const games = Math.min(10, end - completed);
        runLeagueTrainingBatch(initializeGame, { games, evaluateAfterBatch: false });
        completed += games;
        send({ type: 'progress', completed, validating: false });
      }
      send({ type: 'progress', completed, validating: true });
      const evaluation = finishTrainingCheckpoint(initializeGame);
      // Only validated weights cross back to the main thread/localStorage.
      send({ type: 'checkpoint', completed, weights: exportWeights(), evaluation });
    }
    send({ type: 'done' });
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
