import type { PlayerBoard } from '../types/game';

/** Azul ranking: final points, then completed horizontal rows. */
export function compareFinalPlayers(
  first: Pick<PlayerBoard, 'score' | 'completedHorizontalRows'>,
  second: Pick<PlayerBoard, 'score' | 'completedHorizontalRows'>,
): number {
  return Math.sign(first.score - second.score || first.completedHorizontalRows - second.completedHorizontalRows);
}
