import { compareFinalPlayers } from './gameOutcome';
/**
 * AI Engine for Azul with Reinforcement Learning
 * 
 * Strategic Principles (戦略原則):
 * 1. 序盤は多く取る - 3個一気に取れるならそれを優先
 * 2. 2列目は2個、3列目は3個で1回完成が理想
 * 3. 4-5列目は2回で完成が理想、1個だけ置くのは悪手
 * 4. 1個だけの配置は床の方がマシな場合が多い（特に大きい列）
 * 5. 色の分散は絶対に避ける - 同じ色を複数行に置かない
 * 6. 縦列（特に中央）を優先
 * 7. 相手の妨害と先手の価値
 * 8. ターン終了時の悪い状態を避ける:
 *    - 2,3列目が中途半端(1枚以上で未完成)
 *    - 4,5列目が3マス以上空き
 * 9. 置ける場所があるなら絶対にフロアに置かない
 */

import {
  GameState,
  PlayerBoard,
  TileColor,
  WallCell,
} from '../types/game';
import { WALL_LAYOUT, getValidRowsForColor, draftTiles } from './gameEngine';
import { predictNeuralValue, validateNeuralModel, type NeuralValueModel } from './neuralValue';
import { exactSearchKey } from './searchKey';
import bundledNeuralCandidate from '../../artifacts/neural/candidate.json';
import pretrainedCheckpoint from '../data/pretrainedWeights.json';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface AIMove {
  source: 'center' | { plateIndex: number };
  color: TileColor;
  targetRowIndex: number | 'floor';
}

interface ScoredMove extends AIMove {
  score: number;
}

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────

const FLOOR_PENALTIES = [-1, -1, -2, -2, -2, -3, -3];
const ALL_COLORS: TileColor[] = ['red', 'blue', 'yellow', 'black', 'cyan'];
const COLUMN_WEIGHTS = [1.0, 1.3, 1.6, 1.3, 1.0];

// 1個だけ置くペナルティ (rowIndex -> penalty)
const SINGLE_TILE_PENALTY: number[] = [
  0,    // Row 0: 1個で完成なのでOK
  -5,   // Row 1: 1個だけは微妙（次に1個必要だが中途半端）
  -10,  // Row 2: 1個だけは悪い（次に2個必要）
  -20,  // Row 3: 1個だけは非常に悪い（次に3個必要）
  -30,  // Row 4: 1個だけは最悪（次に4個必要）
];

// Completing a large pattern line converts many tiles into an immediate wall
// placement and avoids locking a scarce colour into a long unfinished line.
const LINE_COMPLETION_PRIORITY = [0, 10, 25, 70, 110];

// ターン終了時の悪い状態ペナルティ
// 2,3列目に中途半端に置いてある = 悪い
// 4,5列目に3マス以上空きがある = 悪い
const BAD_STATE_PENALTIES = {
  ROW_1_PARTIAL: -15,  // 2列目に1個だけ
  ROW_2_PARTIAL: -20,  // 3列目に1-2個
  ROW_3_MOSTLY_EMPTY: -25, // 4列目に0-1個 (3マス以上空き)
  ROW_4_MOSTLY_EMPTY: -35, // 5列目に0-2個 (3マス以上空き)
};

const NUM_FEATURES = 117;

// Training uses the rules evaluator for tactical signals, then adds the
// learned long-term value of the resulting position.  Keeping the learned
// contribution modest makes early training stable while still letting a
// better value function change the policy.
const TRAINING_VALUE_WEIGHT = 3;
const CHECKPOINT_EVALUATION_GAMES = 200;
const CHECKPOINT_ACCEPTANCE_RATE = 0.55;

export interface CheckpointEvaluation {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  score: number;
  accepted: boolean;
  meanScoreDifference: number;
}

let lastCheckpointEvaluation: CheckpointEvaluation | null = null;

// ─────────────────────────────────────────────
// Pre-trained weights
// ─────────────────────────────────────────────

const SEED_WEIGHTS: number[] = [
  // [0] current score
   1.20,
  // [1] opponent best score
  -0.95,
  // [2] score differential
   0.90,
  // [3..7] vertical column progress
   2.20, 3.00, 3.80, 3.00, 2.20,
  // [8..12] vertical near-complete
   8.00, 11.00, 14.00, 11.00, 8.00,
  // [13..17] horizontal row progress
   0.70, 0.75, 0.80, 0.85, 0.90,
  // [18..22] horizontal near-complete
   2.50, 2.70, 2.90, 3.10, 3.30,
  // [23..27] color completion progress
   1.60, 1.60, 1.60, 1.60, 1.60,
  // [28..32] color near-complete
   6.50, 6.50, 6.50, 6.50, 6.50,
  // [33] floor penalty
   2.80,
  // [34] total wall tiles
   0.55,
  // [35] wall adjacency
   0.70,
  // [36..40] pattern fill ratio
   0.50, 0.70, 1.00, 0.90, 0.75,
  // [41..45] inflexibility (1-2 tiles in big rows)
  -0.20, -0.50, -3.00, -8.00, -15.00,
  // [46..50] near-complete
   2.50, 3.00, 4.00, 5.00, 6.00,
  // [51] color focus bonus
   5.50,
  // [52] color scatter penalty
  -10.00,
  // [53..55] first player value
   5.00, 3.00, 7.00,
  // [56] opponent denial
   2.50,
  // [57] giving opponents tiles
  -3.00,
  // [58] completable lines
   2.50,
  // [59] flexibility
   0.20,
  // [60] endgame urgency
   6.00,
  // [61] floor risk
  -4.00,
  // [62] tiles taken bonus
   2.00,
  // [63] perfect fill bonus
   6.00,
  // [64..68] single tile penalty per row
  -1.00, -5.00, -10.00, -20.00, -30.00,
  // [69..73] ideal fill match
   2.50, 5.00, 7.00, 6.00, 5.50,
  // [74] early game aggression
   3.00,
  // NEW: [75..79] bad state penalties
  -15.00, // row 1 partial (2列目中途半端)
  -20.00, // row 2 partial (3列目中途半端)
  -25.00, // row 3 mostly empty (4列目ほぼ空)
  -35.00, // row 4 mostly empty (5列目ほぼ空)
  -50.00, // floor when could place (置けるのにフロア)
  // [80..116] strategic extensions: denial, centre columns, long-line
  // commitments, tile availability, and final-round risk.
   5.00, 5.00, 5.00, 5.00, 5.00, // opponent one-tile completions by colour
  -8.00, -4.00, -10.00,           // opponent threats / vertical / game end
   5.00, 8.00, 7.00, 6.00,         // central columns and aligned long lines
   3.00, 3.00, -5.00, -7.00,       // productive vs unsafe 4th/5th lines
   4.00, 4.00,                     // supply support / viable long lines
   2.00, -8.00, 4.00,              // final round / first-player risk / partials
   12.00, -12.00,                  // own vs opponent game-ending threat
   3.00, 2.00,                     // catch-up urgency / protecting a lead
   8.00, 3.00,                     // denial opportunity / opponent floor pressure
   6.00, 5.00, 3.00, -6.00,        // centre adjacency / column readiness / supply / conflicts
   5.00, 6.00,                     // immediate completion / endgame bonus potential
];

function expandWeights(weights: number[]): number[] {
  if (weights.length === NUM_FEATURES) return [...weights];
  // v5 checkpoints had the original 80 features.  Preserve those learned
  // values and initialise only the newly added strategic features.
  if (weights.length === 80) return [...weights, ...SEED_WEIGHTS.slice(80)];
  return [...SEED_WEIGHTS];
}

/**
 * Offline self-play checkpoint.  Keeping this in the bundle means a fresh
 * browser starts from the trained policy instead of from hand-tuned weights.
 * The runtime trainer can still refine it and stores those refinements in
 * localStorage.
 */
const PRETRAINED_WEIGHTS: number[] = expandWeights(pretrainedCheckpoint.weights);
const PRETRAINED_TRAINING_COUNT = pretrainedCheckpoint.trainingCount;

// ─────────────────────────────────────────────
// RL Weight Manager
// ─────────────────────────────────────────────

const STORAGE_KEY = 'azul_rl_weights_v6';
const TRAINING_COUNT_KEY = 'azul_rl_training_count_v6';
const LEGACY_STORAGE_KEY = 'azul_rl_weights_v5';
const LEGACY_TRAINING_COUNT_KEY = 'azul_rl_training_count_v5';

let currentWeights: number[] = [...PRETRAINED_WEIGHTS];
let trainingCount = 0;
let trainingCheckpointBaseline: number[] | null = null;
const humanTrajectory: { features: number[]; playerIndex: number }[] = [];

function loadWeights(): void {
  try {
    if (typeof localStorage === 'undefined') {
      currentWeights = [...PRETRAINED_WEIGHTS];
      trainingCount = PRETRAINED_TRAINING_COUNT;
      return;
    }
    const stored = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    const count = localStorage.getItem(TRAINING_COUNT_KEY) ?? localStorage.getItem(LEGACY_TRAINING_COUNT_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as number[];
      if (parsed.length === NUM_FEATURES || parsed.length === 80) {
        currentWeights = expandWeights(parsed);
        trainingCount = count ? parseInt(count, 10) : 0;
        return;
      }
    }
  } catch (_e) { /* ignore */ }
  currentWeights = [...PRETRAINED_WEIGHTS];
  trainingCount = PRETRAINED_TRAINING_COUNT;
}

function saveWeights(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentWeights));
    localStorage.setItem(TRAINING_COUNT_KEY, trainingCount.toString());
  } catch (_e) { /* ignore */ }
}

export function resetWeights(): void {
  currentWeights = [...PRETRAINED_WEIGHTS];
  trainingCount = PRETRAINED_TRAINING_COUNT;
  trainingCheckpointBaseline = null;
  lastCheckpointEvaluation = null;
  saveWeights();
}

export function getTrainingInfo(): { count: number; weights: number[] } {
  return { count: trainingCount, weights: [...currentWeights] };
}

export function getLastCheckpointEvaluation(): CheckpointEvaluation | null {
  return lastCheckpointEvaluation ? { ...lastCheckpointEvaluation } : null;
}

/** Groups incremental browser batches into one candidate checkpoint. */
export function beginTrainingCheckpoint(): void {
  trainingCheckpointBaseline = [...currentWeights];
  lastCheckpointEvaluation = null;
}

/** Save the position immediately before a human makes a decision. */
export function recordHumanDecision(state: GameState, playerIndex: number): void {
  humanTrajectory.push({ features: extractFeatures(state, playerIndex), playerIndex });
}

/**
 * Learn from a completed human game. Human wins receive a much stronger
 * terminal signal so the value function preserves successful human strategy.
 */
export function learnFromHumanGame(finalState: GameState): void {
  if (humanTrajectory.length === 0) return;

  const totalSteps = humanTrajectory.length;
  for (let t = 0; t < totalSteps; t++) {
    const { features, playerIndex } = humanTrajectory[t];
    const player = finalState.players[playerIndex];
    const opponentBest = Math.max(
      0,
      ...finalState.players.filter((_, i) => i !== playerIndex).map(p => p.score),
    );
    const won = finalState.winnerIds.includes(player.id);
    const terminalValue = (player.score - opponentBest * 0.6) / 10;
    const target = terminalValue * Math.pow(GAMMA, totalSteps - t - 1);
    const importance = won ? 6 : 0.5;
    const error = target - evaluateWithWeights(features, currentWeights);
    for (let i = 0; i < NUM_FEATURES; i++) {
      currentWeights[i] += LR * importance * error * features[i];
    }
  }

  humanTrajectory.length = 0;
  trainingCount++;
  saveWeights();
}

export function clearHumanTrajectory(): void {
  humanTrajectory.length = 0;
}

export function exportWeights(): string {
  return JSON.stringify({
    version: 5,
    features: NUM_FEATURES,
    trainingCount,
    weights: currentWeights,
    exportedAt: new Date().toISOString(),
  }, null, 2);
}

export function importWeights(json: string): { success: boolean; message: string } {
  try {
    const data = JSON.parse(json);
    if (!data.weights || !Array.isArray(data.weights)) {
      return { success: false, message: '無効なフォーマット' };
    }
    if (data.weights.length !== NUM_FEATURES && data.weights.length !== 80) {
      return { success: false, message: `特徴量数不一致 (期待:${NUM_FEATURES} または旧80, 実際:${data.weights.length})` };
    }
    currentWeights = expandWeights(data.weights);
    trainingCount = data.trainingCount || 0;
    trainingCheckpointBaseline = null;
    lastCheckpointEvaluation = null;
    saveWeights();
    return { success: true, message: `インポート成功! ${trainingCount.toLocaleString()}局` };
  } catch (e) {
    return { success: false, message: `パースエラー: ${e}` };
  }
}

loadWeights();

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function countRemainingTiles(state: GameState): number {
  let c = 0;
  for (const p of state.plates) c += p.tiles.length;
  return c + state.center.tiles.length;
}

function isEndgame(state: GameState): boolean {
  for (const p of state.players) {
    for (let r = 0; r < 5; r++) {
      if (p.wall[r].filter((c) => c.placed).length >= 4) return true;
    }
  }
  return state.round >= 4;
}

function getRoundProgress(state: GameState): number {
  const total = countRemainingTiles(state);
  const init = state.plates.length * 4;
  return 1 - total / Math.max(init, 1);
}

function isEarlyGame(state: GameState): boolean {
  return state.round <= 2 && getRoundProgress(state) < 0.5;
}

// Check which row already has this color in pattern line
function getRowWithColor(player: PlayerBoard, color: TileColor): number {
  for (let r = 0; r < 5; r++) {
    if (player.patternLines[r].some(t => t === color)) {
      return r;
    }
  }
  return -1;
}

// ─────────────────────────────────────────────
// Feature extraction
// ─────────────────────────────────────────────

export function extractFeatures(state: GameState, playerIndex: number): number[] {
  const f = new Array(NUM_FEATURES).fill(0);
  const player = state.players[playerIndex];

  let bestOppScore = 0;
  for (let i = 0; i < state.players.length; i++) {
    if (i !== playerIndex && state.players[i].score > bestOppScore) {
      bestOppScore = state.players[i].score;
    }
  }

  f[0] = player.score / 100;
  f[1] = bestOppScore / 100;
  f[2] = (player.score - bestOppScore) / 100;

  // Vertical columns
  for (let c = 0; c < 5; c++) {
    let placed = 0;
    for (let r = 0; r < 5; r++) {
      if (player.wall[r][c].placed) placed++;
    }
    f[3 + c] = placed / 5;
    f[8 + c] = placed >= 4 ? 1 : 0;
  }

  // Horizontal rows
  for (let r = 0; r < 5; r++) {
    const placed = player.wall[r].filter((c) => c.placed).length;
    f[13 + r] = placed / 5;
    f[18 + r] = placed >= 4 ? 1 : 0;
  }

  // Colors
  for (let ci = 0; ci < 5; ci++) {
    const color = ALL_COLORS[ci];
    let count = 0;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (player.wall[r][c].placed && player.wall[r][c].color === color) count++;
      }
    }
    f[23 + ci] = count / 5;
    f[28 + ci] = count >= 4 ? 1 : 0;
  }

  // Floor
  let floorPen = 0;
  for (let i = 0; i < player.floor.length; i++) {
    floorPen += FLOOR_PENALTIES[Math.min(i, 6)];
  }
  f[33] = floorPen / 14;

  // Wall tiles
  let totalWall = 0;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      if (player.wall[r][c].placed) totalWall++;
    }
  }
  f[34] = totalWall / 25;

  // Adjacency
  let adj = 0;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      if (!player.wall[r][c].placed) continue;
      if (r > 0 && player.wall[r - 1][c].placed) adj++;
      if (c > 0 && player.wall[r][c - 1].placed) adj++;
    }
  }
  f[35] = adj / 40;

  // Pattern lines
  for (let r = 0; r < 5; r++) {
    const cap = r + 1;
    const cnt = player.patternLines[r].filter((t) => t !== null).length;
    f[36 + r] = cnt / cap;
    if (cnt > 0 && cnt < cap && cap >= 3 && cnt <= Math.floor(cap / 2)) {
      f[41 + r] = (cap - cnt) / cap;
    }
    f[46 + r] = (cnt === cap - 1 && cnt > 0) ? 1 : 0;
  }

  // Color focus/scatter
  let focusBonus = 0;
  let scatterPenalty = 0;
  for (const color of ALL_COLORS) {
    let linesWithColor = 0;
    let wallCount = 0;
    for (let r = 0; r < 5; r++) {
      if (player.patternLines[r].some((t) => t === color)) linesWithColor++;
      for (let c = 0; c < 5; c++) {
        if (player.wall[r][c].placed && player.wall[r][c].color === color) wallCount++;
      }
    }
    if (linesWithColor === 1 && wallCount >= 1) focusBonus += wallCount;
    if (linesWithColor >= 2) scatterPenalty += (linesWithColor - 1) * 2; // Increased penalty
  }
  f[51] = focusBonus / 10;
  f[52] = scatterPenalty / 5;

  // First player
  const roundProg = getRoundProgress(state);
  const eg = isEndgame(state);
  f[53] = (!state.isFirstPlayerClaimedThisRound && roundProg < 0.3) ? 1 : 0;
  f[54] = (!state.isFirstPlayerClaimedThisRound && roundProg >= 0.3 && !eg) ? 1 : 0;
  f[55] = (!state.isFirstPlayerClaimedThisRound && eg) ? 1 : 0;

  // Opponent denial / risk of giving useful tiles
  let deny = 0;
  let giveRisk = 0;
  for (let i = 0; i < state.players.length; i++) {
    if (i === playerIndex) continue;
    const opp = state.players[i];
    for (let r = 0; r < 5; r++) {
      const line = opp.patternLines[r];
      const cnt = line.filter((t) => t !== null).length;
      const cap = r + 1;
      if (cnt > 0 && cnt === r) deny++;
      if (cnt > 0 && cnt < cap) {
        const color = line.find((t): t is TileColor => t !== null);
        if (color) {
          const needed = cap - cnt;
          const available = state.center.tiles.filter((t) => t === color).length +
            state.plates.reduce((acc, pl) => acc + pl.tiles.filter((t) => t === color).length, 0);
          if (available >= needed) giveRisk += needed * 0.15;
        }
      }
    }
  }
  f[56] = deny / 10;
  f[57] = Math.min(1, giveRisk / 5);

  // Completable
  let completable = 0;
  for (let r = 0; r < 5; r++) {
    const cnt = player.patternLines[r].filter((t) => t !== null).length;
    if (cnt === r && cnt > 0) completable++;
  }
  f[58] = completable / 5;

  // Flexibility
  let valid = 0;
  for (const color of ALL_COLORS) {
    valid += getValidRowsForColor(player, color, state.variantGrayWall).filter(Boolean).length;
  }
  f[59] = valid / 25;

  // Endgame urgency
  let close = 0;
  for (let r = 0; r < 5; r++) {
    if (player.wall[r].filter((c) => c.placed).length >= 4) close++;
  }
  f[60] = close;

  // Floor risk
  f[61] = player.floor.length / 7;

  // Early game
  f[74] = state.round <= 2 ? 1 : 0;

  // Bad state features [75..78]
  // Row 1 (2列目) partial: has 1 tile but not complete
  const row1cnt = player.patternLines[1].filter(t => t !== null).length;
  f[75] = (row1cnt === 1) ? 1 : 0;
  
  // Row 2 (3列目) partial: has 1-2 tiles but not complete
  const row2cnt = player.patternLines[2].filter(t => t !== null).length;
  f[76] = (row2cnt >= 1 && row2cnt <= 2) ? 1 : 0;
  
  // Row 3 (4列目) mostly empty: 0-1 tiles (3+ spaces left)
  const row3cnt = player.patternLines[3].filter(t => t !== null).length;
  f[77] = (row3cnt <= 1) ? 1 : 0;
  
  // Row 4 (5列目) mostly empty: 0-2 tiles (3+ spaces left)
  const row4cnt = player.patternLines[4].filter(t => t !== null).length;
  f[78] = (row4cnt <= 2) ? 1 : 0;

  // floor pressure: 1 when no legal row placement exists for any visible color
  let canPlaceAny = false;
  outer: for (const color of ALL_COLORS) {
    const validRows = getValidRowsForColor(player, color, state.variantGrayWall);
    if (validRows.some(Boolean)) { canPlaceAny = true; break outer; }
  }
  f[79] = canPlaceAny ? 0 : 1;

  // Strategic extensions [80..116].  These are deliberately state based so
  // they can be evaluated after every candidate move without leaking hidden
  // bag information.
  const visibleTiles = [...state.center.tiles, ...state.plates.flatMap((plate) => plate.tiles)];
  const visibleByColor = ALL_COLORS.map((color) => visibleTiles.filter((tile) => tile === color).length);
  let opponentImminent = 0;
  let opponentVerticalThreat = 0;
  let opponentGameEndThreat = 0;
  let opponentFloorPressure = 0;
  let opponentDenialOpportunity = 0;
  for (let i = 0; i < state.players.length; i++) {
    if (i === playerIndex) continue;
    const opponent = state.players[i];
    opponentFloorPressure += opponent.floor.length;
    for (let r = 0; r < 5; r++) {
      const count = opponent.patternLines[r].filter((tile) => tile !== null).length;
      const color = opponent.patternLines[r].find((tile): tile is TileColor => tile !== null);
      if (color && count === r) {
        f[80 + ALL_COLORS.indexOf(color)] += 1;
        opponentImminent++;
      }
      if (opponent.wall[r].filter((cell) => cell.placed).length >= 4) opponentGameEndThreat++;
      if (count > 0 && count < r + 1 && color && visibleTiles.includes(color)) opponentDenialOpportunity++;
    }
    for (let c = 0; c < 5; c++) {
      if (opponent.wall.filter((row) => row[c].placed).length >= 4) opponentVerticalThreat++;
    }
  }
  for (let ci = 0; ci < 5; ci++) f[80 + ci] /= 5;
  f[85] = opponentImminent / 5;
  f[86] = opponentVerticalThreat / 5;
  f[87] = opponentGameEndThreat / 5;

  const centralColumns = [1, 2, 3];
  let centralProgress = 0;
  let centralNearComplete = 0;
  let centralAdjacency = 0;
  for (const c of centralColumns) {
    const placed = player.wall.filter((row) => row[c].placed).length;
    centralProgress += placed;
    if (placed >= 4) centralNearComplete++;
    for (let r = 0; r < 5; r++) {
      if (player.wall[r][c].placed && ((r > 0 && player.wall[r - 1][c].placed) || (r < 4 && player.wall[r + 1][c].placed))) centralAdjacency++;
    }
  }
  f[88] = centralProgress / 15;
  f[89] = centralNearComplete / 3;
  f[90] = centralAdjacency / 10;

  let alignedLongLines = 0;
  let productiveFourth = 0;
  let productiveFifth = 0;
  let unsafeFourth = 0;
  let unsafeFifth = 0;
  let suppliedCommitments = 0;
  let viableLongLines = 0;
  let immediateCompletions = 0;
  let columnReady = 0;
  for (let r = 0; r < 5; r++) {
    const line = player.patternLines[r];
    const count = line.filter((tile) => tile !== null).length;
    const color = line.find((tile): tile is TileColor => tile !== null);
    if (!color) continue;
    const col = state.variantGrayWall ? findBestCol(player.wall, r, color) : WALL_LAYOUT[r].indexOf(color);
    const available = visibleByColor[ALL_COLORS.indexOf(color)];
    const missing = r + 1 - count;
    if (r >= 3 && col !== -1 && player.wall.filter((wallRow) => wallRow[col].placed).length >= 2) alignedLongLines++;
    if (r === 3 && count >= 2) productiveFourth++;
    if (r === 4 && count >= 2) productiveFifth++;
    if (r === 3 && count === 1 && (col === -1 || player.wall.filter((wallRow) => wallRow[col].placed).length < 2)) unsafeFourth++;
    if (r === 4 && count <= 2 && (col === -1 || player.wall.filter((wallRow) => wallRow[col].placed).length < 2)) unsafeFifth++;
    if (available >= missing) suppliedCommitments++;
    if (r >= 3 && available > 0 && col !== -1) viableLongLines++;
    if (count === r && available > 0) immediateCompletions++;
    if (col !== -1 && player.wall.filter((wallRow) => wallRow[col].placed).length >= 3 && count >= r - 1) columnReady++;
  }
  f[91] = alignedLongLines / 2;
  f[92] = productiveFourth;
  f[93] = productiveFifth;
  f[94] = unsafeFourth;
  f[95] = unsafeFifth;
  f[96] = suppliedCommitments / 5;
  f[97] = viableLongLines / 2;

  const finalRound = state.players.some((board) => board.wall.some((row) => row.filter((cell) => cell.placed).length >= 4));
  f[98] = finalRound ? 1 : 0;
  f[99] = finalRound && !state.isFirstPlayerClaimedThisRound ? 1 : 0;
  f[100] = finalRound ? (productiveFourth + productiveFifth) / 2 : 0;
  f[101] = player.wall.filter((row) => row.filter((cell) => cell.placed).length >= 4).length / 5;
  f[102] = opponentGameEndThreat / 5;
  f[103] = player.score < bestOppScore ? (bestOppScore - player.score) / 100 : 0;
  f[104] = player.score > bestOppScore ? (player.score - bestOppScore) / 100 : 0;
  f[105] = opponentDenialOpportunity / 5;
  f[106] = opponentFloorPressure / 14;
  f[107] = centralAdjacency / 10;
  f[108] = columnReady / 5;
  f[109] = suppliedCommitments / 5;
  f[110] = opponentImminent / 5;
  f[111] = scatterPenalty / 5;
  f[112] = immediateCompletions / 5;
  f[113] = alignedLongLines / 2;
  f[114] = (centralNearComplete + columnReady) / 8;
  f[115] = finalRound && player.floor.length > 0 ? player.floor.length / 7 : 0;
  f[116] = finalRound && immediateCompletions > 0 ? 1 : 0;

  return f;
}

// ─────────────────────────────────────────────
// Value function
// ─────────────────────────────────────────────

function evaluateWithWeights(features: number[], weights: number[]): number {
  let sum = 0;
  for (let i = 0; i < NUM_FEATURES; i++) {
    sum += features[i] * weights[i];
  }
  return sum;
}

function evaluateState(state: GameState, playerIndex: number): number {
  return evaluateWithWeights(extractFeatures(state, playerIndex), currentWeights);
}

export function neuralFeatures(state: GameState, playerIndex: number, includeTurn = false): number[] {
  // No bag/discard order or other hidden state enters the model.
  const opponents = state.players.map((p, i) => ({ score: p.score, i }))
    .filter(p => p.i !== playerIndex).sort((a, b) => b.score - a.score);
  const features = [...extractFeatures(state, playerIndex), ...extractFeatures(state, opponents[0].i)];
  if (includeTurn) features.push(state.currentPlayerIndex === playerIndex ? 1 : -1);
  return features;
}

export interface SearchExperiment {
  model?: NeuralValueModel;
  timeMs?: number;
  maxDepth?: number;
  neuralScale?: number;
  neuralBlend?: number;
  enhanced?: boolean;
}
let searchExperiment: SearchExperiment | null = null;
let experimentalNeuralModel: NeuralValueModel | undefined;
const bundledNeuralModel = validateNeuralModel(bundledNeuralCandidate);
const SEARCH_TIMEOUT = Symbol('search-timeout');

/** Neural candidates are opt-in; browser linear training never replaces them. */
export function loadExperimentalNeuralModel(json: string): void {
  experimentalNeuralModel = validateNeuralModel(JSON.parse(json));
}
export function hasExperimentalNeuralModel(): boolean {
  return experimentalNeuralModel !== undefined;
}
export function clearExperimentalNeuralModel(): void {
  experimentalNeuralModel = undefined;
}

/** Scoped experiments never mutate the frozen linear weights or production defaults. */
export function getExperimentalMove(state: GameState, options: SearchExperiment): AIMove {
  const previous = searchExperiment;
  searchExperiment = options;
  try { return getHardMove(state); } finally { searchExperiment = previous; }
}

function evaluateRelative(state: GameState, playerIndex: number): number {
  if (searchExperiment?.model) {
    const model = searchExperiment.model;
    const input = neuralFeatures(state, playerIndex, model.featureSchema === 'azul-relative-235-v2');
    // Antisymmetrize the network for two-player zero-sum point difference.
    const swapped = [...input.slice(117, 234), ...input.slice(0, 117)];
    if (input.length === 235) swapped.push(-input[234]);
    const value = (predictNeuralValue(model, input) - predictNeuralValue(model, swapped)) / 2;
    const blend = searchExperiment.neuralBlend ?? 1;
    const scaled = value * (searchExperiment.neuralScale ?? model.valueScale ?? 1);
    if (blend === 1) return scaled; // Pure neural search need not re-extract linear features.
    const mine = evaluateState(state, playerIndex);
    const other = Math.max(...state.players.filter((_, i) => i !== playerIndex).map(p =>
      evaluateState(state, state.players.indexOf(p))));
    return blend * scaled + (1 - blend) * (mine - other * 0.6);
  }
  const my = evaluateState(state, playerIndex);
  let best = -Infinity;
  for (let i = 0; i < state.players.length; i++) {
    if (i !== playerIndex) {
      const e = evaluateState(state, i);
      if (e > best) best = e;
    }
  }
  return my - best * 0.6;
}

// ─────────────────────────────────────────────
// Move generation
// ─────────────────────────────────────────────

export function generateAllMoves(state: GameState, playerIndex: number): AIMove[] {
  const player = state.players[playerIndex];
  const moves: AIMove[] = [];

  const add = (src: 'center' | { plateIndex: number }, tiles: TileColor[]) => {
    if (tiles.length === 0) return;
    const unique = Array.from(new Set(tiles));
    for (const color of unique) {
      const valid = getValidRowsForColor(player, color, state.variantGrayWall);
      for (let r = 0; r < 5; r++) {
        if (valid[r]) moves.push({ source: src, color, targetRowIndex: r });
      }
      moves.push({ source: src, color, targetRowIndex: 'floor' });
    }
  };

  for (let i = 0; i < state.plates.length; i++) {
    if (state.plates[i].tiles.length > 0) add({ plateIndex: i }, state.plates[i].tiles);
  }
  if (state.center.tiles.length > 0) add('center', state.center.tiles);

  return moves;
}

// ─────────────────────────────────────────────
// Simulation
// ─────────────────────────────────────────────



function simulateDraft(state: GameState, move: AIMove, pi: number): GameState {
  // Use the real engine transition for parity with special factories, tiling, and refill.
  const next = draftTiles(state, move.source, move.color, move.targetRowIndex, pi);
  // Keep search/training memory light: logs are UI-only.
  next.log = [];
  return next;
}

function scoreWall(wall: WallCell[][], r: number, c: number): number {
  let h = 1, v = 1;
  let cc = c - 1;
  while (cc >= 0 && wall[r][cc].placed) { h++; cc--; }
  cc = c + 1;
  while (cc < 5 && wall[r][cc].placed) { h++; cc++; }
  let rr = r - 1;
  while (rr >= 0 && wall[rr][c].placed) { v++; rr--; }
  rr = r + 1;
  while (rr < 5 && wall[rr][c].placed) { v++; rr++; }
  const hh = h > 1 ? h : 0;
  const vv = v > 1 ? v : 0;
  return hh === 0 && vv === 0 ? 1 : hh + vv;
}


// ─────────────────────────────────────────────
// Quick Move Evaluator
// ─────────────────────────────────────────────

function quickEvalMove(state: GameState, move: AIMove, pi: number): number {
  const player = state.players[pi];
  let score = 0;

  // Count tiles
  let colorCount = 0;
  let remaining: TileColor[] = [];
  if (move.source === 'center') {
    colorCount = state.center.tiles.filter((t) => t === move.color).length;
  } else {
    const plate = state.plates[move.source.plateIndex];
    colorCount = plate.tiles.filter((t) => t === move.color).length;
    remaining = plate.tiles.filter((t) => t !== move.color);
  }

  const early = isEarlyGame(state);
  
  // ═══════════════════════════════════════════
  // Floor is normally undesirable, but it remains a legal strategic choice.
  // In particular, putting a single tile into a new fifth line locks that
  // colour for several turns; a small floor penalty can be the better move.
  // ═══════════════════════════════════════════
  if (move.targetRowIndex === 'floor') {
    // Calculate the actual penalty instead of ruling the move out. This lets
    // the evaluator compare an intentional floor placement with a harmful
    // singleton in a long pattern line.
    let fIdx = player.floor.length;
    if (move.source === 'center' && state.center.hasFirstPlayerTile) fIdx++;
    let pen = 0;
    for (let i = 0; i < colorCount; i++) {
      pen += FLOOR_PENALTIES[Math.min(fIdx, 6)];
      fIdx++;
    }
    return pen * 2.5 - 30;
  }

  const rowIndex = move.targetRowIndex;
  const capacity = rowIndex + 1;
  const currentCount = player.patternLines[rowIndex].filter((t) => t !== null).length;
  const spacesLeft = capacity - currentCount;
  const toLine = Math.min(colorCount, spacesLeft);
  const toFloor = colorCount - toLine;
  const newCount = currentCount + toLine;
  const willComplete = newCount === capacity;
  const targetColumn = state.variantGrayWall
    ? findBestCol(player.wall, rowIndex, move.color)
    : WALL_LAYOUT[rowIndex].indexOf(move.color);
  const targetColumnProgress = targetColumn === -1
    ? 0
    : player.wall.filter((wallRow) => wallRow[targetColumn].placed).length;
  const supportsVerticalPlan = rowIndex >= 3 && targetColumnProgress >= 2;
  const finalRound = state.players.some((board) =>
    board.wall.some((wallRow) => wallRow.filter((cell) => cell.placed).length >= 4),
  );

  // ═══════════════════════════════════════════
  // CRITICAL: Color consistency - don't scatter!
  // ═══════════════════════════════════════════
  const existingRow = getRowWithColor(player, move.color);
  if (existingRow !== -1 && existingRow !== rowIndex) {
    // This color is already in another row - VERY BAD to place elsewhere
    score -= 100; // Severe penalty
  }
  
  // Also check if we're starting a new color when same color exists elsewhere
  if (currentCount === 0) {
    // Starting fresh - but if this color exists in another partial row, bad!
    for (let r = 0; r < 5; r++) {
      if (r === rowIndex) continue;
      const rowTiles = player.patternLines[r].filter(t => t !== null);
      if (rowTiles.length > 0 && rowTiles[0] === move.color) {
        score -= 80; // Don't start same color in new row
      }
    }
  }

  // ═══════════════════════════════════════════
  // Early game: prefer taking more tiles
  // ═══════════════════════════════════════════
  if (early) {
    score += colorCount * 3;
    if (colorCount >= 3) score += 8;
  }

  // ═══════════════════════════════════════════
  // Single tile placement penalty
  // ═══════════════════════════════════════════
  if (currentCount === 0 && toLine === 1 && capacity >= 2 && !supportsVerticalPlan && !finalRound) {
    score += SINGLE_TILE_PENALTY[rowIndex];
    if (early && rowIndex >= 3) {
      score -= 15; // Extra penalty in early game for big rows
    }
    if (rowIndex === 4) score -= 45;
  }

  // ═══════════════════════════════════════════
  // Ideal fill patterns
  // ═══════════════════════════════════════════
  if (currentCount === 0) {
    // Perfect fills: 2 in row 1, 3 in row 2, etc.
    if (rowIndex === 0 && toLine === 1) score += 5;
    else if (rowIndex === 1 && toLine === 2) score += 10;
    else if (rowIndex === 2 && toLine === 3) score += 15;
    else if (rowIndex === 3 && (toLine === 2 || toLine === 4)) score += 12;
    else if (rowIndex === 4 && (toLine === 3 || toLine === 2 || toLine === 5)) score += 10;
  }

  // ═══════════════════════════════════════════
  // Bad state after this move (turn end state)
  // ═══════════════════════════════════════════
  // Predict state after move and penalize bad patterns
  
  // Row 1 (2列目): 1 tile partial is bad
  if (rowIndex === 1 && newCount === 1) {
    score += BAD_STATE_PENALTIES.ROW_1_PARTIAL;
  }
  
  // Row 2 (3列目): 1-2 tiles partial is bad  
  if (rowIndex === 2 && newCount >= 1 && newCount <= 2) {
    score += BAD_STATE_PENALTIES.ROW_2_PARTIAL;
  }
  
  // Row 3 (4列目): 0-1 tiles (3+ spaces) is bad
  if (rowIndex === 3 && newCount <= 1 && !supportsVerticalPlan && !finalRound) {
    score += BAD_STATE_PENALTIES.ROW_3_MOSTLY_EMPTY;
  }
  
  // Row 4 (5列目): 0-2 tiles (3+ spaces) is bad
  if (rowIndex === 4 && newCount <= 2 && !supportsVerticalPlan && !finalRound) {
    score += BAD_STATE_PENALTIES.ROW_4_MOSTLY_EMPTY;
  }

  // ═══════════════════════════════════════════
  // Completion scoring
  // ═══════════════════════════════════════════
  if (willComplete) {
    score += LINE_COMPLETION_PRIORITY[rowIndex];
    let colIndex = state.variantGrayWall
      ? findBestCol(player.wall, rowIndex, move.color)
      : WALL_LAYOUT[rowIndex].indexOf(move.color);

    if (colIndex !== -1 && !player.wall[rowIndex][colIndex].placed) {
      player.wall[rowIndex][colIndex].placed = true;
      player.wall[rowIndex][colIndex].color = move.color;
      const pts = scoreWall(player.wall, rowIndex, colIndex);

      let colPlaced = 0;
      for (let r = 0; r < 5; r++) if (player.wall[r][colIndex].placed) colPlaced++;
      const cw = COLUMN_WEIGHTS[colIndex];
      score += pts * 5;
      score += colPlaced * 4 * cw;
      if (colPlaced === 5) score += 35 * cw;
      else if (colPlaced === 4) score += 18 * cw;
      else if (colPlaced === 3) score += 8 * cw;

      const rowPlaced = player.wall[rowIndex].filter((c) => c.placed).length;
      if (rowPlaced === 5) score += 12;
      else if (rowPlaced === 4) score += 6;

      let colorPlaced = 0;
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          if (player.wall[r][c].placed && player.wall[r][c].color === move.color) colorPlaced++;
        }
      }
      if (colorPlaced === 5) score += 22;
      else if (colorPlaced === 4) score += 14;
      else if (colorPlaced >= 3) score += 6;

      player.wall[rowIndex][colIndex].placed = false;
    }
  } else {
    // Partial fill
    const progress = newCount / capacity;

    let colIndex = state.variantGrayWall
      ? findBestCol(player.wall, rowIndex, move.color)
      : WALL_LAYOUT[rowIndex].indexOf(move.color);

    if (colIndex !== -1) {
      let adj = 0;
      if (rowIndex > 0 && player.wall[rowIndex - 1][colIndex].placed) adj++;
      if (rowIndex < 4 && player.wall[rowIndex + 1][colIndex].placed) adj++;
      if (colIndex > 0 && player.wall[rowIndex][colIndex - 1].placed) adj++;
      if (colIndex < 4 && player.wall[rowIndex][colIndex + 1].placed) adj++;
      score += adj * 6;

      let colPlaced = 0;
      for (let r = 0; r < 5; r++) if (player.wall[r][colIndex].placed) colPlaced++;
      score += colPlaced * 3.5 * COLUMN_WEIGHTS[colIndex];
    }

    score += progress * 15 + rowIndex;
    if (spacesLeft - toLine === 1) score += 12; // Near complete setup
  }

  // ═══════════════════════════════════════════
  // Floor overflow penalty
  // ═══════════════════════════════════════════
  if (toFloor > 0) {
    let fIdx = player.floor.length;
    if (move.source === 'center' && state.center.hasFirstPlayerTile) fIdx++;
    for (let i = 0; i < toFloor; i++) {
      score += FLOOR_PENALTIES[Math.min(fIdx, 6)] * 3.5;
      fIdx++;
    }
  }

  // ═══════════════════════════════════════════
  // First player value
  // ═══════════════════════════════════════════
  if (move.source === 'center' && state.center.hasFirstPlayerTile) {
    const fIdx = player.floor.length;
    score += FLOOR_PENALTIES[Math.min(fIdx, 6)];
    const rp = getRoundProgress(state);
    const eg = isEndgame(state);
    // Taking the start marker in a possible final round often forces an
    // unnecessary floor penalty after the game can already be ended.
    if (finalRound) score -= 10;
    else if (eg) score += 8;
    else if (rp < 0.3) score += 6;
    else score += 3.5;
  }

  // ═══════════════════════════════════════════
  // Opponent denial
  // ═══════════════════════════════════════════
  for (let i = 0; i < state.players.length; i++) {
    if (i === pi) continue;
    const opp = state.players[i];
    for (let r = 0; r < 5; r++) {
      const line = opp.patternLines[r];
      const cnt = line.filter((t) => t !== null).length;
      const cap = r + 1;
      if (cnt > 0 && cnt === cap - 1 && line.some((t) => t === move.color)) {
        // Denial may be worth accepting a small immediate loss: completing
        // this line can score and can also finish a row/column for the rival.
        let threat = 10 + rowIndex * 3;
        const opponentColumn = state.variantGrayWall
          ? findBestCol(opp.wall, r, move.color)
          : WALL_LAYOUT[r].indexOf(move.color);
        if (opponentColumn !== -1) {
          const vertical = opp.wall.filter((wallRow) => wallRow[opponentColumn].placed).length;
          threat += vertical * 4;
        }
        if (opp.wall[r].filter((cell) => cell.placed).length >= 4) threat += 20;
        score += threat;
      }
    }
  }

  // ═══════════════════════════════════════════
  // Giving opponents tiles
  // ═══════════════════════════════════════════
  if (remaining.length > 0) {
    for (let i = 0; i < state.players.length; i++) {
      if (i === pi) continue;
      const opp = state.players[i];
      for (const tile of remaining) {
        for (let r = 0; r < 5; r++) {
          const line = opp.patternLines[r];
          const cnt = line.filter((t) => t !== null).length;
          if (cnt > 0 && cnt === r && line.some((t) => t === tile)) {
            score -= 5;
          }
        }
      }
    }
  }

  return score;
}

function findBestCol(wall: WallCell[][], row: number, color: TileColor): number {
  let best = -1, bestS = -1;
  for (let c = 0; c < 5; c++) {
    if (wall[row][c].placed) continue;
    let conflict = false;
    for (let r = 0; r < 5; r++) {
      if (wall[r][c].placed && wall[r][c].color === color) { conflict = true; break; }
    }
    if (conflict) continue;
    wall[row][c].placed = true;
    wall[row][c].color = color;
    const s = scoreWall(wall, row, c) * COLUMN_WEIGHTS[c];
    wall[row][c].placed = false;
    if (s > bestS) { bestS = s; best = c; }
  }
  return best;
}

// ─────────────────────────────────────────────
// AI Levels
// ─────────────────────────────────────────────

function getEasyMove(state: GameState): AIMove {
  const moves = generateAllMoves(state, state.currentPlayerIndex);
  if (moves.length === 0) return fallback(state);
  const row = moves.filter((m) => m.targetRowIndex !== 'floor');
  const pool = row.length > 0 ? row : moves;
  return pool[Math.floor(Math.random() * pool.length)];
}

function getNormalMove(state: GameState): AIMove {
  const pi = state.currentPlayerIndex;
  const moves = generateAllMoves(state, pi);
  if (moves.length === 0) return fallback(state);
  const scored: ScoredMove[] = moves.map((m) => ({ ...m, score: quickEvalMove(state, m, pi) }));
  scored.sort((a, b) => b.score - a.score);
  return scored[0];
}

type TTFlag = 'exact' | 'lower' | 'upper';
interface TTEntry { depth: number; value: number; flag: TTFlag; best?: string }

function moveKey(m: AIMove): string {
  return `${m.source === 'center' ? 'c' : `p${m.source.plateIndex}`}:${m.color}:${m.targetRowIndex}`;
}

function hashState(s: GameState, root: number): string {
  if (searchExperiment?.enhanced) {
    // Full colour names, marker/shield contents and factory rules are material.
    // The legacy first-letter key aliases blue and black.
    return exactSearchKey(s, root);
  }
  let h = `${s.currentPlayerIndex}|${root}|${s.round}|${s.phase}|${s.center.hasFirstPlayerTile ? 1 : 0}|`;
  for (const p of s.players) {
    h += `${p.score},${p.floor.length};`;
    for (let r = 0; r < 5; r++) {
      const line = p.patternLines[r];
      for (let c = 0; c < line.length; c++) { const tile = line[c]; h += tile ? tile[0] : '.'; }
      h += '|';
      for (let c = 0; c < 5; c++) h += p.wall[r][c].placed ? p.wall[r][c].color[0] : '.';
      h += '/';
    }
  }
  h += '#';
  for (const pl of s.plates) h += pl.tiles.map((t) => t[0]).sort().join('') + ';';
  h += 'C' + s.center.tiles.map((t) => t[0]).sort().join('');
  return h;
}

function getHardMove(state: GameState): AIMove {
  const pi = state.currentPlayerIndex;
  const moves = generateAllMoves(state, pi);
  if (moves.length === 0) return fallback(state);
  if (moves.length === 1) return moves[0];

  const total = countRemainingTiles(state);
  let maxDepth: number;
  if (total <= 6) maxDepth = 9;
  else if (total <= 12) maxDepth = 7;
  else if (total <= 20) maxDepth = 5;
  else maxDepth = 4;

  const enhanced = searchExperiment?.enhanced ?? false;
  const scored: ScoredMove[] = moves.map((m) => ({ ...m, score: quickEvalMove(state, m, pi) }));
  scored.sort((a, b) => b.score - a.score);
  // Keep every legal root move in exact late-round searches.
  const search = scored.slice(0, enhanced && total <= 8 ? scored.length : Math.min(22, scored.length));

  let best = search[0];
  const tt = new Map<string, TTEntry>();
  const killers: string[][] = Array.from({ length: 16 }, () => []);
  const history = new Map<string, number>();
  maxDepth = Math.min(maxDepth, searchExperiment?.maxDepth ?? maxDepth);
  const deadline = Date.now() + (searchExperiment?.timeMs ?? 1200);

  for (let depth = 2; depth <= maxDepth; depth++) {
    try {
      let bestS = -Infinity;
      let bestAtDepth = best;
      let alpha = -Infinity;
      const beta = Infinity;
      const ordered = orderMoves(search, tt.get(hashState(state, pi))?.best, killers[depth] || [], history, true);
      for (const m of ordered) {
        if (Date.now() > deadline) return best;
        const ns = simulateDraft(state, m, pi);
        let sValue: number;
        const rootPrior = m.score * 0.15;
        if (ns.phase === 'game_over') sValue = terminal(ns, pi);
        else if (ns.phase !== 'drafting') sValue = evaluateRelative(ns, pi);
        else sValue = minimax(ns, depth - 1, enhanced ? alpha - rootPrior : alpha, beta, ns.currentPlayerIndex === pi, pi, tt, killers, history, deadline);
        // Keep the trained policy calibration; offset alpha for this move prior.
        sValue += rootPrior;
        if (sValue > bestS) { bestS = sValue; bestAtDepth = m; }
        if (sValue > alpha) alpha = sValue;
      }
      best = bestAtDepth;
      const bestIdx = search.findIndex((m) => moveKey(m) === moveKey(best));
      if (bestIdx > 0) { const [b] = search.splice(bestIdx, 1); search.unshift(b); }
      if (Date.now() > deadline) break;
    } catch (error) {
      if (error !== SEARCH_TIMEOUT) throw error;
      break; // Only a fully completed iteration may replace the previous best.
    }
  }
  return best;
}

function terminal(s: GameState, pi: number): number {
  const mine = s.players[pi];
  const opponents = s.players.filter((_, index) => index !== pi);
  const strongest = opponents.reduce((best, player) => compareFinalPlayers(player, best) > 0 ? player : best);
  const result = compareFinalPlayers(mine, strongest);
  return result * 10000 + mine.score - strongest.score;
}

function orderMoves(moves: ScoredMove[], pv: string | undefined, killer: string[], history: Map<string, number>, max: boolean): ScoredMove[] {
  return [...moves].sort((a, b) => {
    const ka = moveKey(a), kb = moveKey(b);
    const pa = ka === pv ? 1 : 0, pb = kb === pv ? 1 : 0;
    if (pa !== pb) return pb - pa;
    const kca = killer.includes(ka) ? 1 : 0, kcb = killer.includes(kb) ? 1 : 0;
    if (kca !== kcb) return kcb - kca;
    const ha = history.get(ka) ?? 0, hb = history.get(kb) ?? 0;
    if (ha !== hb) return hb - ha;
    return max ? b.score - a.score : a.score - b.score;
  });
}

function minimax(
  s: GameState, d: number, a: number, b: number, max: boolean, root: number,
  tt: Map<string, TTEntry>, killers: string[][], history: Map<string, number>, deadline: number,
): number {
  if (s.phase === 'game_over') return terminal(s, root);
  if (d <= 0 || s.phase !== 'drafting') return evaluateRelative(s, root);
  if (Date.now() > deadline) {
    if (searchExperiment?.enhanced) throw SEARCH_TIMEOUT;
    return evaluateRelative(s, root);
  }

  const alphaOrig = a, betaOrig = b;
  const key = hashState(s, root);
  const cached = tt.get(key);
  if (cached && cached.depth >= d) {
    if (cached.flag === 'exact') return cached.value;
    if (cached.flag === 'lower') a = Math.max(a, cached.value);
    if (cached.flag === 'upper') b = Math.min(b, cached.value);
    if (a >= b) return cached.value;
  }

  const ci = s.currentPlayerIndex;
  const moves = generateAllMoves(s, ci);
  if (moves.length === 0) return evaluateRelative(s, root);

  const scored: ScoredMove[] = moves.map((m) => ({ ...m, score: quickEvalMove(s, m, ci) }));
  // quickEvalMove scores the ACTING player's move, including at minimizing
  // nodes. Ascending order previously pruned away the strongest replies.
  const enhanced = searchExperiment?.enhanced ?? false;
  const ordered = orderMoves(scored, cached?.best, killers[d] || [], history, enhanced ? true : max)
    .slice(0, enhanced && countRemainingTiles(s) <= 8 ? scored.length : d >= 4 ? 10 : 14);

  let bestValue = max ? -Infinity : Infinity;
  let bestKey: string | undefined;
  for (const m of ordered) {
    const ns = simulateDraft(s, m, ci);
    const nm = ns.phase !== 'drafting' ? true : ns.currentPlayerIndex === root;
    const e = minimax(ns, d - 1, a, b, nm, root, tt, killers, history, deadline);
    if (max) {
      if (e > bestValue) { bestValue = e; bestKey = moveKey(m); }
      a = Math.max(a, e);
    } else {
      if (e < bestValue) { bestValue = e; bestKey = moveKey(m); }
      b = Math.min(b, e);
    }
    if (b <= a) {
      const mk = moveKey(m);
      const k = killers[d] || (killers[d] = []);
      if (!k.includes(mk)) { k.unshift(mk); if (k.length > 2) k.pop(); }
      history.set(mk, (history.get(mk) ?? 0) + d * d);
      break;
    }
  }

  const flag: TTFlag = bestValue <= alphaOrig ? 'upper' : bestValue >= betaOrig ? 'lower' : 'exact';
  if (tt.size < 40000) tt.set(key, { depth: d, value: bestValue, flag, best: bestKey });
  return bestValue;
}

// ─────────────────────────────────────────────
// Training
// ─────────────────────────────────────────────

const LR = 0.002;
const GAMMA = 0.97;

function trainingMove(
  state: GameState,
  playerIndex: number,
  weights: number[],
  explorationRate = 0,
): AIMove {
  const moves = generateAllMoves(state, playerIndex);
  if (moves.length === 0) return fallback(state);

  const scored = moves.map((move) => {
    const immediate = quickEvalMove(state, move, playerIndex);
    const next = simulateDraft(state, move, playerIndex);
    const longTerm = next.phase === 'game_over'
      ? terminal(next, playerIndex)
      : evaluateRelativeWithWeights(next, playerIndex, weights);
    return { ...move, score: immediate + TRAINING_VALUE_WEIGHT * longTerm };
  });
  scored.sort((a, b) => b.score - a.score);

  if (explorationRate > 0 && Math.random() < explorationRate) {
    const nonFloor = scored.filter((move) => move.targetRowIndex !== 'floor');
    const pool = nonFloor.length > 0 ? nonFloor : scored;
    return pool[Math.floor(Math.random() * pool.length)];
  }
  return scored[0];
}

function evaluateRelativeWithWeights(state: GameState, playerIndex: number, weights: number[]): number {
  const mine = evaluateWithWeights(extractFeatures(state, playerIndex), weights);
  let bestOpponent = -Infinity;
  for (let i = 0; i < state.players.length; i++) {
    if (i !== playerIndex) bestOpponent = Math.max(
      bestOpponent,
      evaluateWithWeights(extractFeatures(state, i), weights),
    );
  }
  return mine - bestOpponent * 0.6;
}

function playEvaluationGame(
  candidateWeights: number[],
  baselineWeights: number[],
  candidatePlayerIndex: number,
  initGame: (...args: any[]) => GameState,
): number {
  let state = initGame(['Candidate', 'Baseline'], ['ai', 'ai'], ['hard', 'hard'], false, false);
  let iterations = 1000;
  while (state.phase === 'drafting' && iterations-- > 0) {
    const playerIndex = state.currentPlayerIndex;
    const weights = playerIndex === candidatePlayerIndex ? candidateWeights : baselineWeights;
    state = simulateDraft(state, trainingMove(state, playerIndex, weights), playerIndex);
  }
  const candidateScore = state.players[candidatePlayerIndex].score;
  const baselineScore = state.players[1 - candidatePlayerIndex].score;
  return candidateScore - baselineScore;
}

/** Scoped to synchronous simulation; always restores the browser RNG. */
export function withTrainingSeed<T>(seed: number, run: () => T): T {
  const original = Math.random;
  let value = seed >>> 0;
  Math.random = () => {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0;
    return value / 4294967296;
  };
  try { return run(); } finally { Math.random = original; }
}

export function evaluateCheckpoint(
  candidateWeights: number[],
  baselineWeights: number[],
  initGame: (...args: any[]) => GameState,
): CheckpointEvaluation {
  let wins = 0, losses = 0, draws = 0, scoreDifference = 0;
  for (let game = 0; game < CHECKPOINT_EVALUATION_GAMES; game++) {
    // Identical seeded randomness for each pair, with learner seats swapped.
    const result = withTrainingSeed(20261125 + Math.floor(game / 2), () =>
      playEvaluationGame(candidateWeights, baselineWeights, game % 2, initGame));
    scoreDifference += result;
    if (result > 0) wins++;
    else if (result < 0) losses++;
    else draws++;
  }
  const score = (wins + draws * 0.5) / CHECKPOINT_EVALUATION_GAMES;
  return {
    games: CHECKPOINT_EVALUATION_GAMES, wins, losses, draws, score,
    meanScoreDifference: scoreDifference / CHECKPOINT_EVALUATION_GAMES,
    accepted: score >= CHECKPOINT_ACCEPTANCE_RATE && scoreDifference > 0,
  };
}

export interface TrainingGameOptions {
  variantGrayWall?: boolean;
  variantSpecialFactories?: boolean;
  opponent?: 'self' | 'baseline' | 'greedy';
  explorationRate?: number;
}

function pickOpponentMove(state: GameState, playerIndex: number, opponent: TrainingGameOptions['opponent']): AIMove {
  if (opponent === 'baseline') return trainingMove(state, playerIndex, PRETRAINED_WEIGHTS, 0.03);
  if (opponent === 'greedy') {
    const moves = generateAllMoves(state, playerIndex);
    if (moves.length === 0) return fallback(state);
    const scored = moves.map((m) => ({ ...m, score: quickEvalMove(state, m, playerIndex) }));
    scored.sort((a, b) => b.score - a.score);
    return scored[0];
  }
  return trainingMove(state, playerIndex, currentWeights, 0.12);
}

export function runOneTrainingGame(
  initGame: (...args: any[]) => GameState,
  options: TrainingGameOptions = {},
): { scores: number[]; games: number } {
  const variantGrayWall = options.variantGrayWall ?? false;
  const variantSpecialFactories = options.variantSpecialFactories ?? false;
  const opponent = options.opponent ?? 'self';
  const explorationRate = options.explorationRate ?? 0.12;
  const learnerIndex = Math.random() < 0.5 ? 0 : 1;
  const state: GameState = initGame(['RL_Learner', 'RL_Opp'], ['ai', 'ai'], ['hard', 'hard'], variantGrayWall, variantSpecialFactories);
  const traj: { f: number[]; pi: number }[] = [];
  let cur = state;
  let iter = 800;

  while (cur.phase === 'drafting' && iter-- > 0) {
    const pi = cur.currentPlayerIndex;
    const moves = generateAllMoves(cur, pi);
    if (moves.length === 0) break;

    if (pi === learnerIndex) traj.push({ f: extractFeatures(cur, pi), pi });
    const move = pi === learnerIndex
      ? trainingMove(cur, pi, currentWeights, explorationRate)
      : pickOpponentMove(cur, pi, opponent);
    cur = simulateDraft(cur, move, pi);
    if (cur.phase !== 'drafting' && cur.phase !== 'game_over') break;
  }

  const finals = cur.players.map((p) => p.score);
  const finalDiff = finals.map((score, i) => {
    let best = 0;
    for (let j = 0; j < finals.length; j++) if (j !== i && finals[j] > best) best = finals[j];
    return (score - best * 0.6) / 10;
  });

  const lastSeen: number[] = Array(cur.players.length).fill(-1);
  for (let t = traj.length - 1; t >= 0; t--) {
    const { f, pi } = traj[t];
    const pred = evaluateWithWeights(f, currentWeights);
    const stepsToEnd = traj.length - t - 1;
    const mcTarget = finalDiff[pi] * Math.pow(GAMMA, stepsToEnd);
    let target = mcTarget;
    const nextIdx = lastSeen[pi];
    if (nextIdx !== -1) {
      const bootstrapSteps = nextIdx - t;
      const bootstrap = Math.pow(GAMMA, bootstrapSteps) * evaluateWithWeights(traj[nextIdx].f, currentWeights);
      target = 0.7 * mcTarget + 0.3 * bootstrap;
    }
    const err = Math.max(-20, Math.min(20, target - pred));
    const norm = Math.max(1, f.reduce((sum, value) => sum + value * value, 0));
    for (let i = 0; i < NUM_FEATURES; i++) {
      currentWeights[i] += LR * err * f[i] / norm;
    }
    lastSeen[pi] = t;
  }

  trainingCount++;
  if (trainingCount % 10 === 0 && !trainingCheckpointBaseline) saveWeights();
  return { scores: finals, games: trainingCount };
}

export function runTrainingBatch(
  n: number,
  init: (...args: any[]) => GameState,
  evaluateAfterBatch = true,
): number {
  const baselineWeights = [...currentWeights];
  for (let i = 0; i < n; i++) runOneTrainingGame(init);
  if (!evaluateAfterBatch) return trainingCount;
  lastCheckpointEvaluation = evaluateCheckpoint(currentWeights, baselineWeights, init);
  if (!lastCheckpointEvaluation.accepted) currentWeights = baselineWeights;
  saveWeights();
  return trainingCount;
}

export interface LeagueTrainingOptions {
  games: number;
  evaluateAfterBatch?: boolean;
  curriculum?: Array<TrainingGameOptions & { weight?: number }>;
}

export function runLeagueTrainingBatch(
  init: (...args: any[]) => GameState,
  options: LeagueTrainingOptions,
): number {
  const baselineWeights = [...currentWeights];
  const curriculum = options.curriculum && options.curriculum.length > 0 ? options.curriculum : [
    { opponent: 'self' as const, variantGrayWall: false, variantSpecialFactories: false, weight: 4 },
    { opponent: 'baseline' as const, variantGrayWall: false, variantSpecialFactories: false, weight: 2 },
    { opponent: 'greedy' as const, variantGrayWall: false, variantSpecialFactories: false, weight: 1 },
    { opponent: 'self' as const, variantGrayWall: true, variantSpecialFactories: false, weight: 1 },
    { opponent: 'self' as const, variantGrayWall: false, variantSpecialFactories: true, weight: 1 },
  ];
  const pool: TrainingGameOptions[] = [];
  for (const c of curriculum) for (let i = 0; i < (c.weight ?? 1); i++) pool.push(c);

  for (let i = 0; i < options.games; i++) {
    const cfg = pool[Math.floor(Math.random() * pool.length)];
    runOneTrainingGame(init, cfg);
  }

  if (options.evaluateAfterBatch === false) return trainingCount;
  lastCheckpointEvaluation = evaluateCheckpoint(currentWeights, baselineWeights, init);
  if (!lastCheckpointEvaluation.accepted) currentWeights = baselineWeights;
  saveWeights();
  return trainingCount;
}

/** Evaluates all batches since beginTrainingCheckpoint and keeps only winners. */
export function finishTrainingCheckpoint(init: (...args: any[]) => GameState): CheckpointEvaluation {
  const baselineWeights = trainingCheckpointBaseline ?? [...currentWeights];
  trainingCheckpointBaseline = null;
  lastCheckpointEvaluation = evaluateCheckpoint(currentWeights, baselineWeights, init);
  if (!lastCheckpointEvaluation.accepted) currentWeights = baselineWeights;
  saveWeights();
  return lastCheckpointEvaluation;
}

/** Cancelling a training run restores its last accepted checkpoint. */
export function cancelTrainingCheckpoint(): void {
  if (trainingCheckpointBaseline) currentWeights = trainingCheckpointBaseline;
  trainingCheckpointBaseline = null;
  saveWeights();
}

// ─────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────

export function getAIMoveAdvanced(state: GameState): AIMove {
  const p = state.players[state.currentPlayerIndex];
  const d = p.aiDifficulty || 'normal';
  switch (d) {
    case 'easy': return getEasyMove(state);
    case 'normal': return getNormalMove(state);
    case 'hard': return getExperimentalMove(state, { enhanced: true });
    case 'neural':
      if (state.players.length === 2 && !state.variantGrayWall && !state.variantSpecialFactories) {
        return getExperimentalMove(state, { model: experimentalNeuralModel ?? bundledNeuralModel, enhanced: true });
      }
      // Neural fitting currently covers two-player standard Azul only.
      return getExperimentalMove(state, { enhanced: true });
    default: return getNormalMove(state);
  }
}

function fallback(s: GameState): AIMove {
  for (let i = 0; i < s.plates.length; i++) {
    if (s.plates[i].tiles.length > 0) {
      return { source: { plateIndex: i }, color: s.plates[i].tiles[0], targetRowIndex: 'floor' };
    }
  }
  if (s.center.tiles.length > 0) {
    return { source: 'center', color: s.center.tiles[0], targetRowIndex: 'floor' };
  }
  return { source: 'center', color: 'blue', targetRowIndex: 'floor' };
}
