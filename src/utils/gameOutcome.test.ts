import { describe, expect, it } from 'vitest';
import { compareFinalPlayers } from './gameOutcome';

describe('final Azul ranking', () => {
  it('prioritizes points over completed rows', () => {
    expect(compareFinalPlayers({ score: 51, completedHorizontalRows: 1 }, { score: 50, completedHorizontalRows: 5 })).toBe(1);
  });
  it('breaks equal scores by completed horizontal rows', () => {
    const a = { score: 50, completedHorizontalRows: 2 };
    const b = { score: 50, completedHorizontalRows: 3 };
    expect(compareFinalPlayers(a, b)).toBe(-1);
    expect(compareFinalPlayers(b, a)).toBe(1);
    expect(compareFinalPlayers(a, a)).toBe(0);
  });
});
