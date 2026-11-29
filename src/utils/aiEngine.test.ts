import { describe, expect, it } from 'vitest';
import { initializeGame } from './gameEngine';
import { getAIMoveAdvanced, runOneTrainingGame, runTrainingBatch, exportWeights, importWeights, resetWeights, withTrainingSeed, evaluateCheckpoint, getTrainingInfo, beginTrainingCheckpoint, finishTrainingCheckpoint, cancelTrainingCheckpoint } from './aiEngine';
import { GameState, TileColor } from '../types/game';

function emptyState(): GameState {
  const state = initializeGame(['A', 'B'], ['ai', 'ai'], ['hard', 'hard'], false, false);
  state.plates.forEach((p) => { p.tiles = []; p.type = 'normal'; p.specialColor = undefined; });
  state.center.tiles = [];
  state.center.hasFirstPlayerTile = false;
  state.players.forEach((p) => {
    p.score = 0;
    p.patternLines = Array(5).fill(null).map((_, i) => Array(i + 1).fill(null));
    p.wall = Array(5).fill(null).map(() => Array(5).fill(null).map(() => ({ color: 'blue' as TileColor, placed: false })));
    p.floor = [];
  });
  state.bag = [];
  state.discardPile = [];
  state.phase = 'drafting';
  state.currentPlayerIndex = 0;
  return state;
}

describe('aiEngine', () => {
  it('returns a legal move for hard AI', () => {
    const s = emptyState();
    s.plates[0].tiles = ['red', 'red', 'blue'];
    s.center.tiles = ['yellow'];
    const move = getAIMoveAdvanced(s);
    expect(['center', 'object']).toContain(typeof move.source === 'object' ? 'object' : move.source);
    expect(['red','blue','yellow','black','cyan']).toContain(move.color);
  });

  it('does not throw when special factories are enabled', () => {
    const s = emptyState();
    s.variantSpecialFactories = true;
    s.plates[0].type = 'special_3';
    s.plates[0].tiles = ['red', 'blue'];
    s.plates[1].tiles = ['yellow'];
    expect(() => getAIMoveAdvanced(s)).not.toThrow();
  });

  it('training game completes and returns scores', () => {
    const before = exportWeights();
    const result = runOneTrainingGame(initializeGame);
    expect(result.scores).toHaveLength(2);
    expect(result.games).toBeGreaterThan(0);
    importWeights(before); // restore
  });

  it('runTrainingBatch with evaluation disabled advances count', () => {
    const before = exportWeights();
    const info = runTrainingBatch(2, initializeGame, false);
    expect(info).toBeGreaterThan(0);
    importWeights(before);
  });

  it('export/import round-trips weights', () => {
    const before = exportWeights();
    const parsed = JSON.parse(before);
    expect(parsed.features).toBe(117);
    expect(Array.isArray(parsed.weights)).toBe(true);
    const res = importWeights(before);
    expect(res.success).toBe(true);
    resetWeights();
    importWeights(before);
  });
});


describe('training checkpoints', () => {
  it('seeded simulation is reproducible and restores RNG even on exceptions', () => {
    const original = Math.random;
    const sequence = () => Array.from({ length: 10 }, () => Math.random());
    expect(withTrainingSeed(42, sequence)).toEqual(withTrainingSeed(42, sequence));
    expect(withTrainingSeed(43, sequence)).not.toEqual(withTrainingSeed(42, sequence));
    expect(() => withTrainingSeed(1, () => { throw new Error('test'); })).toThrow('test');
    expect(Math.random).toBe(original);
  });

  // Cheap terminal fixtures exercise all 200 evaluation games without search.
  const terminalGame = () => {
    const state = emptyState();
    state.phase = 'game_over';
    state.players[0].score = 10;
    state.players[1].score = 10;
    return state;
  };

  it('does not promote identical drawn candidates', () => {
    const weights = getTrainingInfo().weights;
    const result = evaluateCheckpoint(weights, weights, terminalGame);
    expect(result).toMatchObject({ games: 200, draws: 200, score: 0.5, accepted: false, meanScoreDifference: 0 });
  });

  it('rejects a checkpoint and cancellation restores the last checkpoint', () => {
    const before = exportWeights();
    const original = getTrainingInfo().weights;
    beginTrainingCheckpoint();
    runTrainingBatch(1, initializeGame, false);
    finishTrainingCheckpoint(terminalGame);
    expect(getTrainingInfo().weights).toEqual(original);
    beginTrainingCheckpoint();
    runTrainingBatch(1, initializeGame, false);
    cancelTrainingCheckpoint();
    expect(getTrainingInfo().weights).toEqual(original);
    importWeights(before);
  });
});
