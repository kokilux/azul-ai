import { describe, expect, it } from 'vitest';
import { predictNeuralValue, validateNeuralModel, type NeuralValueModel } from './neuralValue';
import { generateAllMoves, getExperimentalMove, neuralFeatures } from './aiEngine';
import { initializeGame } from './gameEngine';

function model(): NeuralValueModel {
  const row = Array(234).fill(0); row[0] = 2;
  return { version: 1, featureSchema: 'azul-relative-234-v1', mean: Array(234).fill(0),
    std: Array(234).fill(1), layers: [
      { weights: [row], bias: [1] }, { weights: [[3]], bias: [-1] },
    ] };
}

describe('neural value inference', () => {
  it('matches a manually computed ReLU network', () => {
    const net = validateNeuralModel(model());
    const input = Array(234).fill(0); input[0] = 2;
    expect(predictNeuralValue(net, input)).toBe(14);
    input[0] = -2;
    expect(predictNeuralValue(net, input)).toBe(-1);
  });
  it('rejects malformed and non-finite models', () => {
    const bad = model(); bad.std[0] = 0;
    expect(() => validateNeuralModel(bad)).toThrow();
    const dimensions = model(); dimensions.layers[0].weights[0].pop();
    expect(() => validateNeuralModel(dimensions)).toThrow();
    const nan = model(); nan.layers[1].bias[0] = NaN;
    expect(() => validateNeuralModel(nan)).toThrow();
    expect(() => validateNeuralModel({})).toThrow();
  });
  it('does not encode hidden bag order and returns legal moves without mutation', () => {
    const state = initializeGame(['a', 'b'], ['ai', 'ai'], ['hard', 'hard'], false, false);
    const before = JSON.stringify(state);
    const input = neuralFeatures(state, 0);
    const reversed = { ...state, bag: [...state.bag].reverse() };
    expect(neuralFeatures(reversed, 0)).toEqual(input);
    const move = getExperimentalMove(state, { model: model(), timeMs: 10, maxDepth: 2 });
    expect(generateAllMoves(state, 0)).toContainEqual(expect.objectContaining({ source: move.source, color: move.color, targetRowIndex: move.targetRowIndex }));
    expect(JSON.stringify(state)).toBe(before);
  });
});

it('supports residual point difference and the side-to-move feature schema', () => {
  const net = model();
  net.featureSchema = 'azul-relative-235-v2';
  net.mean.push(0); net.std.push(1);
  net.layers[0].weights[0].push(1);
  net.residualScoreDifference = true;
  const input = Array(235).fill(0);
  input[0] = .2; input[117] = .1; input[234] = 1;
  // (0.2*2 + 1 + 1)*3 - 1 + (0.2-0.1)*100
  expect(predictNeuralValue(validateNeuralModel(net), input)).toBeCloseTo(16.2);
  const state = initializeGame(['a', 'b'], ['ai', 'ai'], ['hard', 'hard'], false, false);
  expect(neuralFeatures(state, state.currentPlayerIndex, true)[234]).toBe(1);
  expect(neuralFeatures(state, 1-state.currentPlayerIndex, true)[234]).toBe(-1);
});

// These fixed probes were evaluated by the NumPy trainer after JSON export.
// The browser must execute the same trained model, not a reimplemented approximation.
import { readFileSync } from 'node:fs';
for (const file of ['value-v1-residual', 'value-v3-turn']) {
  it(`matches offline NumPy predictions for ${file}`, () => {
    const trained = validateNeuralModel(JSON.parse(readFileSync(new URL(`../../artifacts/neural/${file}.json`, import.meta.url), 'utf8')));
    const fixture = JSON.parse(readFileSync(new URL(`../../artifacts/neural/${file}.json.parity.json`, import.meta.url), 'utf8')) as { inputs: number[][]; expected: number[] };
    fixture.inputs.forEach((x, i) => {
      expect(Math.abs(predictNeuralValue(trained, x) - fixture.expected[i])).toBeLessThan(.001);
    });
  });
}

it('keeps the hard level linear even after loading a custom neural model', async () => {
  const engine = await import('./aiEngine');
  const values = await import('./neuralValue');
  const { vi } = await import('vitest');
  const prediction = vi.spyOn(values, 'predictNeuralValue');
  try {
    engine.loadExperimentalNeuralModel(JSON.stringify(model()));
    const state = initializeGame(['a','b'], ['ai','ai'], ['hard','hard'], false, false);
    state.plates.forEach(p => { p.tiles = []; });
    state.plates[0].tiles = ['red', 'blue'];
    state.bag = []; state.discardPile = [];
    engine.getAIMoveAdvanced(state);
    expect(prediction).not.toHaveBeenCalled();
    prediction.mockClear();
    state.players[state.currentPlayerIndex].aiDifficulty = 'neural';
    const selected = engine.getAIMoveAdvanced(state);
    expect(prediction).toHaveBeenCalled();
    expect(generateAllMoves(state, state.currentPlayerIndex)).toContainEqual(expect.objectContaining({ source: selected.source, color: selected.color, targetRowIndex: selected.targetRowIndex }));
  } finally {
    prediction.mockRestore();
    engine.clearExperimentalNeuralModel();
  }
});

it('uses the bundled neural model without imports and falls back for unsupported rules', async () => {
  const engine = await import('./aiEngine');
  const values = await import('./neuralValue');
  const { vi } = await import('vitest');
  engine.clearExperimentalNeuralModel();
  const prediction = vi.spyOn(values, 'predictNeuralValue');
  try {
    const state = initializeGame(['a','b'], ['ai','ai'], ['neural','neural'], false, false);
    state.plates.forEach(p => { p.tiles = []; });
    state.plates[0].tiles = ['red', 'blue'];
    state.bag = []; state.discardPile = [];
    engine.getAIMoveAdvanced(state);
    expect(prediction).toHaveBeenCalled();
    prediction.mockClear();
    state.variantSpecialFactories = true;
    engine.getAIMoveAdvanced(state);
    expect(prediction).not.toHaveBeenCalled();
  } finally { prediction.mockRestore(); }
});
