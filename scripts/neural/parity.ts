import { readFileSync } from 'node:fs';
import { predictNeuralValue, validateNeuralModel } from '../../src/utils/neuralValue';
const model = validateNeuralModel(JSON.parse(readFileSync(process.argv[2], 'utf8')));
const fixture = JSON.parse(readFileSync(process.argv[2] + '.parity.json', 'utf8')) as { inputs: number[][]; expected: number[] };
const error = Math.max(...fixture.inputs.map((x, i) => Math.abs(predictNeuralValue(model, x) - fixture.expected[i])));
console.log(JSON.stringify({ maxAbsoluteError: error }));
if (error > 0.001) throw new Error('Python/TypeScript inference parity failed');
