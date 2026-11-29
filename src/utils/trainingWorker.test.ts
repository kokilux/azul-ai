import { beforeEach, describe, expect, it, vi } from 'vitest';

const engine = vi.hoisted(() => ({
  beginTrainingCheckpoint: vi.fn(),
  exportWeights: vi.fn(() => 'validated'),
  finishTrainingCheckpoint: vi.fn(() => ({ accepted: true })),
  importWeights: vi.fn(() => ({ success: true })),
  runLeagueTrainingBatch: vi.fn(),
}));
vi.mock('./aiEngine', () => engine);
vi.mock('./gameEngine', () => ({ initializeGame: vi.fn() }));

describe('training worker protocol', () => {
  const send = vi.fn();
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.stubGlobal('postMessage', send);
    vi.stubGlobal('onmessage', null);
    await import('../workers/training.worker');
  });

  const run = (count: number) => (globalThis.onmessage as unknown as (event: MessageEvent) => void)({ data: { count, weights: 'initial' } } as MessageEvent);

  it('validates each thousand games and the final partial block before publishing weights', () => {
    run(2501);
    expect(engine.beginTrainingCheckpoint).toHaveBeenCalledTimes(3);
    expect(engine.finishTrainingCheckpoint).toHaveBeenCalledTimes(3);
    const messages = send.mock.calls.map(([message]) => message);
    const checkpoints = messages.filter(message => message.type === 'checkpoint');
    expect(checkpoints.map(message => message.completed)).toEqual([1000, 2000, 2501]);
    expect(messages.filter(message => 'weights' in message)).toEqual(checkpoints);
    expect(messages.at(-1)).toEqual({ type: 'done' });
    const total = engine.runLeagueTrainingBatch.mock.calls.reduce((sum, call) => sum + call[1].games, 0);
    expect(total).toBe(2501);
  });

  it('reports validation progress before running the expensive gate', () => {
    run(1);
    const messages = send.mock.calls.map(([message]) => message);
    expect(messages.map(message => message.type)).toEqual(['progress', 'progress', 'checkpoint', 'done']);
    expect(messages[1]).toEqual({ type: 'progress', completed: 1, validating: true });
  });

  it('rejects invalid counts without starting training', () => {
    run(0);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }));
    expect(engine.runLeagueTrainingBatch).not.toHaveBeenCalled();
  });
});
