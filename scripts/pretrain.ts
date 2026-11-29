import { writeFileSync } from 'node:fs';
import { runLeagueTrainingBatch, runTrainingBatch, exportWeights, getLastCheckpointEvaluation } from '../src/utils/aiEngine';
import { initializeGame } from '../src/utils/gameEngine';

const count = Number.parseInt(process.argv[2] ?? '1000000', 10);
const mode = process.argv[4] ?? 'league';
if (!Number.isInteger(count) || count <= 0) {
  throw new Error('Training game count must be a positive integer.');
}
const startedAt = Date.now();
for (let completed = 0; completed < count;) {
  const games = Math.min(1000, count - completed);
  if (mode === 'batch') runTrainingBatch(games, initializeGame);
  else runLeagueTrainingBatch(initializeGame, { games, evaluateAfterBatch: true });
  completed += games;
  // Persist each accepted checkpoint, not just the final candidate.
  writeFileSync(process.argv[3] ?? 'pretrained-weights.json', exportWeights());
  console.log(JSON.stringify({ completed, evaluation: getLastCheckpointEvaluation() }));
}
writeFileSync(process.argv[3] ?? 'pretrained-weights.json', exportWeights());
console.log(`trained ${count} games in ${((Date.now() - startedAt) / 1000).toFixed(1)}s mode=${mode}`);
