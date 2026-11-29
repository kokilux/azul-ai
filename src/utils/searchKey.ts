import type { GameState } from '../types/game';

/** Exact search-state identity: colour initials/floor length alone are unsafe. */
export function exactSearchKey(s: GameState, root: number): string {
  return JSON.stringify([root, s.currentPlayerIndex, s.round, s.phase,
    s.variantGrayWall, s.variantSpecialFactories, s.firstPlayerThisRound,
    s.isFirstPlayerClaimedThisRound, s.center,
    s.players.map(p => [p.score, p.patternLines, p.wall, p.floor]),
    s.plates.map(p => [p.type, p.specialColor, p.tiles]), s.bag, s.discardPile]);
}
