import { expect, it } from 'vitest';
import { exactSearchKey } from './searchKey';
import { initializeGame } from './gameEngine';

it('distinguishes blue/black, floor contents, factory effects and first-player ownership', () => {
  const state = initializeGame(['A', 'B'], ['ai', 'ai'], ['hard', 'neural'], false, false);
  state.plates[0].tiles = ['blue'];
  const initial = exactSearchKey(state, 0);
  state.plates[0].tiles = ['black'];
  expect(exactSearchKey(state, 0)).not.toBe(initial);
  state.players[0].floor = ['first'];
  const marker = exactSearchKey(state, 0);
  state.players[0].floor = ['special_5'];
  expect(exactSearchKey(state, 0)).not.toBe(marker);
  const factory = exactSearchKey(state, 0);
  state.plates[0].type = 'special_3';
  expect(exactSearchKey(state, 0)).not.toBe(factory);
  const owner = exactSearchKey(state, 0);
  state.firstPlayerThisRound = state.players[0].id;
  expect(exactSearchKey(state, 0)).not.toBe(owner);
});
