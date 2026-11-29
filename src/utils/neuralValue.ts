/** Dependency-free inference for offline-trained, versioned value networks. */
export interface NeuralValueModel {
  version: 1;
  featureSchema: 'azul-relative-234-v1' | 'azul-relative-235-v2';
  residualScoreDifference?: boolean;
  valueScale?: number;
  mean: number[];
  std: number[];
  layers: { weights: number[][]; bias: number[] }[];
  metadata?: Record<string, unknown>;
}

export function validateNeuralModel(value: unknown): NeuralValueModel {
  const model = value as NeuralValueModel;
  const size = model?.featureSchema === 'azul-relative-235-v2' ? 235 : 234;
  if (!model || model.version !== 1 || !['azul-relative-234-v1', 'azul-relative-235-v2'].includes(model.featureSchema) ||
      (model.residualScoreDifference !== undefined && typeof model.residualScoreDifference !== 'boolean') ||
      (model.valueScale !== undefined && (!Number.isFinite(model.valueScale) || model.valueScale <= 0 || model.valueScale > 10)) ||
      !Array.isArray(model.mean) || !Array.isArray(model.std) ||
      model.mean.length !== size || model.std.length !== size ||
      !model.mean.every(Number.isFinite) || !model.std.every(x => Number.isFinite(x) && x > 0) ||
      !Array.isArray(model.layers) || model.layers.length < 2 || model.layers.length > 4) {
    throw new Error('Invalid neural model schema/normalization');
  }
  let inputs = size;
  for (const layer of model.layers) {
    if (!layer || !Array.isArray(layer.weights) || !Array.isArray(layer.bias) ||
        layer.bias.length < 1 || layer.bias.length > 256 ||
        layer.weights.length !== layer.bias.length || !layer.bias.every(x => Number.isFinite(x) && Math.abs(x) <= 1e6) ||
        !layer.weights.every(row => Array.isArray(row) && row.length === inputs && row.every(x => Number.isFinite(x) && Math.abs(x) <= 1e6))) {
      throw new Error('Invalid neural layer dimensions/parameters');
    }
    inputs = layer.bias.length;
  }
  if (inputs !== 1) throw new Error('Neural value output must be scalar');
  return model;
}

export function predictNeuralValue(model: NeuralValueModel, features: number[]): number {
  if (features.length !== model.mean.length || !features.every(Number.isFinite)) throw new Error('Invalid neural input');
  let activation = features.map((x, i) => Math.max(-10, Math.min(10, (x - model.mean[i]) / model.std[i])));
  for (let index = 0; index < model.layers.length; index++) {
    const layer = model.layers[index];
    const next = new Array<number>(layer.bias.length);
    for (let j = 0; j < next.length; j++) {
      const row = layer.weights[j];
      let sum = layer.bias[j];
      for (let k = 0; k < row.length; k++) sum += row[k] * activation[k];
      next[j] = index < model.layers.length - 1 ? Math.max(0, sum) : sum;
    }
    activation = next;
  }
  if (!Number.isFinite(activation[0])) throw new Error('Non-finite neural prediction');
  return activation[0] + (model.residualScoreDifference ? 100 * (features[0] - features[117]) : 0);
}
