import type { CheckpointEvaluation } from '../utils/aiEngine';

export interface TrainingRequest { count: number; weights: string }
export type TrainingMessage =
  | { type: 'progress'; completed: number; validating: boolean }
  | { type: 'checkpoint'; completed: number; weights: string; evaluation: CheckpointEvaluation }
  | { type: 'done' }
  | { type: 'error'; message: string };
