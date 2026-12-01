# Azul AI

Azul ボードゲームの Web 実装（React + TypeScript + Vite）です。人間対戦、AI対戦、特殊ルール、自己対戦による強化学習を備えています。

## セットアップ

```bash
npm ci
npm run dev
```

## スクリプト

| コマンド | 説明 |
| --- | --- |
| `npm run dev` | 開発サーバー起動 |
| `npm run build` | 本番ビルド |
| `npm run preview` | ビルド結果のプレビュー |
| `npm run typecheck` | TypeScript 型チェック (`tsc --noEmit`) |
| `npm run test` | Vitest によるユニットテスト |
| `npm run bench:ai` | AI難易度/バリアントのベンチマーク（`--suite smoke` / `--suite full`） |
| `npm run pretrain:ai` | AI 事前学習（長時間、デフォルトは league モード） |

## プロジェクト構成

- `src/types/game.ts` - ゲーム状態・型定義
- `src/utils/gameEngine.ts` - ルール実装（ドラフト、配置、得点、終了判定）
- `src/utils/aiEngine.ts` - AI（Easy/Normal/Hard）、特徴量評価、探索、自己対戦学習
- `src/components/` - UI コンポーネント
- `scripts/pretrain.ts` - 事前学習スクリプト
- `scripts/benchAi.ts` - AI ベンチマーク

## ルール/バリアント

- 標準 Azul ルール（2-4人、5/7/9皿）
- グレイウォール: 壁の色固定を解除し、同色の行/列重複を禁止して自由配置
- 特殊工場: Type 1-5 の特殊皿効果

実装上の明記:
- グレイウォールの自動配置は、合法手の中で隣接/列重みを考慮したヒューリスティックで選択します。
- special_4 は残りタイルを色グループ単位で左右に交互振り分けします（色グループ数が奇数の場合、左右で枚数差が出ることがあります）。
- special_5 シールドは床ライン上のペナルティ1回分を無効化するマーカーとして扱います。

## AI

- **初級 (easy)**: ランダム（床以外優先）
- **中級 (normal)**: ヒューリスティック評価による貪欲選択
- **最強 (hard)**: 117次元特徴量 + 自己対戦学習重み + 反復深化 Minimax/Alpha-Beta + 置換表

学習重みはブラウザ `localStorage` に保存され、JSON でエクスポート/インポートできます。Node 実行時は `localStorage` がないため永続化は無効化され、事前学習重み/初期重みで動作します。自己対戦学習は league/curriculum（self/baseline/greedy、通常/グレイウォール/特殊工場）をサポートします。

## 開発メモ

- 生成物 `.tmp-pretrain/`, `.tmp-bench/` は `.gitignore` 対象です。
- ルール変更時は `src/utils/gameEngine.test.ts` と `src/utils/aiEngine.test.ts` を更新してください。

### Incremental training checkpoints

Browser training and the offline pretrainer now evaluate every 1,000 training
 games (and the final partial block). Accepted weights become the next block's
baseline; rejected blocks are rolled back without undoing earlier promotions.
Stopping browser training discards only the unvalidated block. The training
counter records attempted games, not accepted improvements.

Browser training uses the league curriculum (self-play, frozen pretrained and
greedy opponents, plus gray-wall/special-factory variants). Updates use clipped
errors and feature-norm scaling to limit oversized linear-value updates.
Checkpoint validation uses 200 standard-rule games with seeded, seat-swapped
pairs; promotion requires at least 55% match points and positive mean score
difference. These are inexpensive training-policy games, **not** a measurement
of the full hard-search AI. Fixed validation seeds can be overfit through repeated
selection; independent seeds and full-search matches remain necessary before
claiming a strength gain. Browser training and evaluation run in an inline Web Worker, so checkpoint
validation does not block the UI thread. Stop terminates the worker immediately;
only validated checkpoints are imported and persisted on the main thread.
Unmounting the setup screen also terminates its worker. The production build
embeds the worker to preserve single-file deployment. Offline CLI evaluation
remains synchronous.

A local 1,000-game league smoke experiment produced 102W/91L/7D (52.75%, mean
score difference +0.755), so the candidate was correctly not promoted. This is
not evidence of a statistically established playing-strength improvement.

For a staged deep-learning proposal, see [Neural AI plan](docs/neural-ai-plan.md).

### Experimental neural value model

A real offline-trained 2-hidden-layer MLP can now replace the hard AI's leaf
value evaluator through a separate **深層学習** difficulty for two-player standard
games. Its trained model is bundled: no file import is required. The **最強** level
always uses the linear evaluator, even if a custom neural model has been loaded.
Custom neural imports override only 深層学習; resetting them restores the bundled
model. For 3–4 players or variant rules, setup explicitly falls back to 最強.
Browser league training still fits the existing linear weights, not the MLP.

See [training commands](scripts/neural/README.md) and [trained candidates and
results](artifacts/neural/README.md). The first equal-budget hard-search pilot
was 10W/2L (83.33%) over only 12 games: promising, but **not a confirmed stable
80% win rate**. An independent 100-game test and conditional improvement loop
run separately; results are not inferred from the pilot.


### Search and board visibility updates

最強 and 深層学習 now use improved move ordering (strong opponent replies are
retained), collision-safe state keys, complete legal late-round move candidates,
and timeout-safe iterative deepening. Candidate-specific root priors have their
alpha bounds adjusted consistently. Legacy search remains available to the
frozen-baseline experiment runner; use `--enhanced true` for the new candidate.
A 100-game short-budget check (30 ms, depth 2) against the same frozen baseline
produced 80W/20L for the improved neural search vs 76W/24L for its legacy version.
This is not a full-budget or human-strength claim. The earlier 12-game pilot
belongs to the legacy search and must not be attributed to the new algorithm.

Boards now show pattern-line fill counts/completion checks, individual wall-cell
occupancy checks, dashed dark empty cells, row/column fill counters and completed
row/column totals. Gray-wall placeholders use the explicit game variant rather
than guessing from a cell colour. Compact 24px tiles and a narrower factory pane
keep both boards side by side on desktop; narrow screens can scroll inside an
individual board without squeezing away occupancy indicators.

### Neural champion ladder (two successive >90% goals)

Factories now have 440px desktop / 520px wide-screen width. The new
[generational training controller](scripts/neural/GENERATIONS.md) freezes the
current **neural** model, combines exploration/search self-play, a historical
opponent league, bounded replay and optional value distillation, and requires
>90% in **two disjoint 100-game full-budget tests per generation** before moving
on to beat that winner. This replaces the earlier >80%-vs-linear experiment.
No >90% generation has been established yet; a first distillation trial lost
17–23 against the current neural model and was correctly rejected. The bundled
model remains unchanged while the new `.experiments/generations-90/` run works.

### Training runtime and speed

Local training showed long execution gaps consistent with workspace suspension
or clock discontinuities, so leaving a background sandbox process alive was not
a reliable continuous-training strategy. Collection is now two-process and
resumable in checksummed 20-game chunks: 40 games measured 56.96s → 28.84s.
Training has validation-based early stopping and exact-input stage reuse.
[Hosted-runner instructions and diagnosis](scripts/neural/RUNNING.md) describe
the GitHub Actions workflow, checkpointed bounded jobs and explicit continuation.
The two >90% neural-vs-neural validation requirements are unchanged and unachieved.


## 開発・変更前の検証

Node.js 22 と Python 3.11 を使用します。Python の学習・回帰テスト用依存は
仮想環境にインストールしてください（システム Python の変更は不要です）。

```bash
npm ci
npm run typecheck
npm test
npm run build
python3 -m venv .venv
.venv/bin/python -m pip install -r scripts/neural/requirements.txt
OPENBLAS_NUM_THREADS=1 .venv/bin/python -m unittest discover -s scripts/neural -p 'test_*.py'
```

PR と main への push では CI が上記の検証を実行します。通常の CI は学習や
デプロイを行いません。手動学習ワークフローの成功は勝率向上を意味しません。
学習の操作・保存期限・再開制約は [RUNNING.md](scripts/neural/RUNNING.md)、
レビュー結果と未解決リスクは [REPOSITORY_REVIEW.md](docs/REPOSITORY_REVIEW.md) を参照してください。
