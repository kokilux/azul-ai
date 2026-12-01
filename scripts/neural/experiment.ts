import { compareFinalPlayers } from '../../src/utils/gameOutcome';
/** Reproducible dataset collection and equal-budget baseline evaluation. */
import { existsSync, appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { initializeGame, draftTiles } from '../../src/utils/gameEngine';
import {
  getExperimentalMove, getAIMoveAdvanced, neuralFeatures, withTrainingSeed, generateAllMoves,
  exportWeights, importWeights, type SearchExperiment,
} from '../../src/utils/aiEngine';
import { validateNeuralModel } from '../../src/utils/neuralValue';

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}
const legacyRng = arg('rng', 'isolated-v2') === 'shared-v1';
const protocol = legacyRng ? 'shared-environment-rng-v1' : 'isolated-environment-rng-v2';
const environmentRandom = <T>(seed: number, run: () => T): T => legacyRng ? run() : withTrainingSeed(seed, run);
const engineHash = createHash('sha256').update(readFileSync(process.argv[1])).digest('hex');
const mode = arg('mode', 'collect');
const games = Number(arg('games', '100'));
const startSeed = Number(arg('seed', mode === 'collect' ? '10000' : '2000000'));
const timeMs = Number(arg('ms', '30'));
const maxDepth = Number(arg('depth', '2'));
const exploration = Number(arg('exploration', '0.08'));
const normalMix = arg('normal-mix', 'true') === 'true';
if (!Number.isFinite(exploration) || exploration < 0 || exploration > 1) throw new Error('Invalid exploration');
const out = arg('out', '.experiments/neural/data.jsonl');
if (!Number.isInteger(games) || games < 1 || !Number.isInteger(startSeed) ||
    !Number.isFinite(timeMs) || timeMs <= 0 || !Number.isInteger(maxDepth) || maxDepth < 1) throw new Error('Invalid experiment arguments');
mkdirSync(dirname(out), { recursive: true });
const modelPath = arg('model', '');
const modelText = modelPath ? readFileSync(modelPath, 'utf8') : '';
const model = modelText ? validateNeuralModel(JSON.parse(modelText)) : undefined;
const candidate: SearchExperiment = { model, timeMs, maxDepth, enhanced: arg('enhanced', 'false') === 'true',
  neuralScale: Number(arg('scale', String(model?.valueScale ?? 1))), neuralBlend: Number(arg('blend', '1')) };
const opponentPath = arg('opponent-model', '');
const opponentText = opponentPath ? readFileSync(opponentPath, 'utf8') : '';
const opponentModel = opponentText ? validateNeuralModel(JSON.parse(opponentText)) : undefined;
const opponentHash = opponentText ? createHash('sha256').update(opponentText).digest('hex') : null;
const baseline: SearchExperiment = { timeMs, maxDepth, model: opponentModel,
  enhanced: opponentModel ? arg('opponent-enhanced', 'true') === 'true' : false,
  neuralScale: opponentModel?.valueScale ?? 1 };
// Weight export includes a timestamp: record the actual fixed weights separately.
const baselinePath = arg('baseline', 'artifacts/neural/baseline-linear.json');
const baselineImported = importWeights(readFileSync(baselinePath, 'utf8'));
if (!baselineImported.success) throw new Error(baselineImported.message);
const weights = JSON.parse(exportWeights());
delete weights.exportedAt;
const weightHash = createHash('sha256').update(JSON.stringify(weights)).digest('hex');
const modelHash = modelText ? createHash('sha256').update(modelText).digest('hex') : null;
if (!['collect', 'eval'].includes(mode)) throw new Error('Mode must be collect or eval');
if (mode === 'eval' && !model) throw new Error('Evaluation requires --model');
if (!Number.isFinite(candidate.neuralScale) || candidate.neuralScale! <= 0 ||
    !Number.isFinite(candidate.neuralBlend) || candidate.neuralBlend! < 0 || candidate.neuralBlend! > 1) throw new Error('Invalid scale/blend');
if (mode === 'collect' && existsSync(out)) throw new Error('Collection output already exists; choose a new file');
const started = Date.now();
const startedCpu = process.cpuUsage();
let wins = 0, losses = 0, draws = 0, diffSum = 0;
const records: unknown[] = [];
for (let game = 0; game < games; game++) {
  const gameStarted = Date.now();
  const gameCpu = process.cpuUsage();
  const candidateSeat = game % 2;
  const seed = startSeed + Math.floor(game / 2);
  const result = withTrainingSeed(seed, () => {
    let state = initializeGame(['A', 'B'], ['ai', 'ai'], ['hard', 'hard'], false, false);
    const trajectory: { x: number[]; player: number; turn: number }[] = [];
    let turns = 0;
    while (state.phase === 'drafting' && turns < 1000) {
      const pi = state.currentPlayerIndex;
      if (mode === 'collect') trajectory.push({ x: neuralFeatures(state, pi), player: pi, turn: turns });
      // Search sampling must not consume the real environment's RNG stream.
      const move = environmentRandom((seed ^ Math.imul(turns + 1, 0x45d9f3b)) >>> 0, () => {
        if (mode === 'collect' && Math.random() < exploration) {
          const legal = generateAllMoves(state, pi);
          return legal[Math.floor(Math.random() * legal.length)];
        }
        if (mode === 'collect' && normalMix && game % 4 === 0) {
          state.players[pi].aiDifficulty = 'normal';
          return getAIMoveAdvanced(state);
        }
        return getExperimentalMove(state, pi === candidateSeat ? candidate : baseline);
      });
      state = environmentRandom((seed ^ Math.imul(state.round + 1, 0x27d4eb2d)) >>> 0, () =>
        draftTiles(state, move.source, move.color, move.targetRowIndex, pi));
      state.log = [];
      turns++;
    }
    if (state.phase !== 'game_over') throw new Error(`Incomplete game seed=${seed}`);
    const scores = state.players.map(p => p.score);
    if (mode === 'collect') {
      const lines = trajectory.map(sample => JSON.stringify({ game, seed, ...sample,
        y: scores[sample.player] - scores[1 - sample.player] })).join('\n');
      appendFileSync(out, lines + '\n');
    }
    return { scores, turns, seed, candidateSeat, outcome: compareFinalPlayers(state.players[candidateSeat], state.players[1 - candidateSeat]), difference: scores[candidateSeat] - scores[1 - candidateSeat] };
  });
  if (result.outcome > 0) wins++; else if (result.outcome < 0) losses++; else draws++;
  diffSum += result.difference;
  records.push(result);
  const cpu = process.cpuUsage(startedCpu);
  const perGameCpu = process.cpuUsage(gameCpu);
  console.log(JSON.stringify({ cpuSeconds: Math.max(0, cpu.user + cpu.system) / 1e6,
    cpuCounterReset: cpu.user < 0 || cpu.system < 0 || perGameCpu.user < 0 || perGameCpu.system < 0,
    gameCpuSeconds: Math.max(0, perGameCpu.user + perGameCpu.system) / 1e6,
    gameWallSeconds: (Date.now() - gameStarted) / 1000, game: game + 1, ...result, wins, losses, draws,
    elapsedSeconds: (Date.now() - started) / 1000 }));
  if (mode !== 'collect') {
    const n = game + 1, p = wins / n, z = 1.96;
    const center = (p + z * z / (2 * n)) / (1 + z * z / n);
    const margin = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n);
    writeFileSync(out, JSON.stringify({ protocol, mode, games: n, startSeed, wins, losses, draws,
      outcomeRule: 'azul-score-then-rows-v1', winRate: p, matchPointRate: (wins + 0.5 * draws) / n,
      wilson95: [center - margin, center + margin], meanScoreDifference: diffSum / n,
      timeMs, maxDepth, enhanced: candidate.enhanced, scale: candidate.neuralScale, blend: candidate.neuralBlend,
      weightHash, modelHash, opponentHash, opponentEnhanced: baseline.enhanced, engineHash, elapsedSeconds: (Date.now() - started) / 1000, records }, null, 2));
  }
}
if (mode === 'collect') writeFileSync(`${out}.meta.json`, JSON.stringify({ protocol, games, startSeed, timeMs, maxDepth, weightHash, modelHash, opponentHash, engineHash }));
