# Long-running training: diagnosis, acceleration and hosted execution

## What was slow

The old local collector was not deadlocked. While observed actively, the Node
process consumed about 97% of one CPU. Its first 175 completed games reported
3,740.495 seconds of wall time, but four inter-game intervals alone were
799.503, 669.844, 1,590.631 and 394.228 seconds (92.3% of that time). Ordinary
intervals below 10 seconds had a median of 2.1255 seconds. This strongly suggests
workspace suspension/resume or clock discontinuities, not merely expensive
search. The host's internal suspension state is not exposed, so the precise
mechanism is not proven. Keeping a process alive in the sandbox does **not**
guarantee that it receives CPU while the workspace is inactive.

The 175 completed games were copied to
`.experiments/speed-diagnosis/preserved-collection.jsonl` before stopping the old
collector. No incomplete results were promoted or labelled completed training.

## Changes and actual measurements

- Two independent collection processes use two CPU cores, with unchanged
  80ms/depth-3 search and paired seeds. Full-budget validation stays sequential
  at 1,200ms/adaptive-depth 4–9: the acceptance bar is not weakened.
- Collect in 20-game chunks. Completed shards carry model, opponent, code,
  seed/budget metadata and a data checksum. A corrupt/incomplete shard is
  regenerated; finished shards survive interruption. Model/code/config changes
  reject stale caches. Seed ordering is deterministic when assembling replay.
- On 40 actual collection games: one process **56.96s**, two **28.84s**
  (**1.97x**). Repeating the completed two-worker collection reused all 40 games
  in **0.008s**, without replaying them. These small CPU benchmarks are not a
  guarantee of identical throughput on another machine.
- Pure-neural inference skips redundant linear feature extraction; the value
  formula is unchanged. The wall-clock search can use the time saved for more
  work, so move sequences need not be identical.
- Training stops after 10 epochs without improved validation loss and retains
  the best epoch. A smoke run stopped after 12/60 epochs, retaining epoch 2.
  Patience is a training efficiency tradeoff, not evidence of stronger play.
- Completed fitting and evaluation stages are reused only when input/model/
  opponent/code/settings match. Partial validation matches are **not** treated
  as complete: that individual match series restarts, while completed preceding
  series can be reused.
- Progress includes completed/reused collection games and session time. Game
  logs separate CPU and wall time and flag CPU counter resets. Wall-minus-CPU
  time alone cannot distinguish suspension, scheduling and I/O.

Machine-readable measurements: `artifacts/neural/results/speed-diagnosis.json`.

## Hosted compute instead of waiting for a sandbox

`.github/workflows/neural-training.yml` is a manually dispatched standard Ubuntu
CPU job. It generates its own neural self-play bootstrap dataset, so it does not
rely on ignored files that exist only in the Arena workspace. The repository is
public; standard hosted runner availability/quotas and artifact storage limits
still apply. No GPU or paid larger runner is requested.

```sh
gh workflow run neural-training.yml --ref <current-working-branch> \
  -f auto_continue=true
# Inspect the actual run and its live logs, not the sandbox process list:
gh run list --workflow neural-training.yml
gh run view <run-id> --log
```

Each job has a 4.5-hour soft runtime budget (less than the 350-minute job cap),
then saves a compressed checkpoint artifact. If explicitly enabled with
`auto_continue=true`, a successful budget-limited run dispatches the next bounded
job with its own run ID as the checkpoint source. This continues toward the
existing two-generation, two-independent-tests, strict >90% goal. Fatal errors,
unknown kills/OOM, configuration mismatch and user cancellation stop the chain;
they are not silently retried as if learning succeeded. No model is auto-deployed.

The workflow serializes training jobs. Checkpoints contain simulated game data,
weights, logs and reports—not repository credentials. New checkpoints retain for 30 days; after a successful resumed save, the
superseded parent checkpoint is deleted to bound storage. The new archive keeps
its reports and promoted models. Download important models before expiration.
The first dispatched run used one-day retention; continuations use this updated
policy.
Restore is restricted to artifacts from this repository's training workflow.

To resume manually, run the workflow with `resume_run=<prior-run-id>` and the same
source configuration. Stage caches prevent completed work being discarded.
Model/search/trainer source changes are detected; incompatible checkpoints stop
rather than silently changing the benchmark. Workspace paths are relocated on
restore. Stop by cancelling the active Actions run (and any already queued
continuation); disabling the workflow also prevents future dispatches.

## Acceptance conditions are unchanged

Both candidate and frozen neural champion get the same 1,200ms search budget.
Generation 1 requires strict >90% wins in two complete disjoint 100-game tests;
only then does that winner become the reference for generation 2. Faster
collection, early stopping and successful workflow execution **do not** imply a
strength gain or completion of this goal. See `GENERATIONS.md` for methodology.

Hosted jobs select up to four available CPU cores for collection. The measured
1.97x result is specifically the local two-worker benchmark, not a four-core claim.

### Budget-boundary correction

The first hosted job ran from 19:02:27 to 23:33:04 UTC (runner timestamps) and
ended with exit 137 at its configured soft-budget/kill boundary. Its 38 MB
checkpoint artifact was saved, but the original wrapper rejected 137 and did
not dispatch a continuation. That timing suggests a timeout hard kill, not proof
of an out-of-memory failure. The wrapper now resumes exit 137 **only** when the
measured runtime has reached the 16,200-second budget; early kills and unrelated
errors remain fatal. No match is considered completed because of this change.
Restored checkpoint progress is also published as an Actions notice so status
can be checked through the GitHub API without downloading external log blobs.

## Paused search and frozen holdout

The automatic `Neural training` workflow is administratively disabled to prevent
further self-dispatch. The already-running job is not cancelled: it can finish
its bounded runtime and save a checkpoint. Its final self-dispatch may fail
because the workflow is disabled; check the checkpoint upload step separately.
Do not re-enable it until the training method has been reviewed.

`Revalidate frozen neural candidate` runs exactly two 100-game holdouts with
seeds 990000000 and 991000000 (separate from the eight audited attempts), at
1200ms/depth9 with enhanced search on both sides. It verifies the exact SHA256
of the 65% candidate from run 46298586094 and the bundled baseline before play.
It does not train, select another candidate, promote, deploy, or self-dispatch.
Reports (including partial reports on ordinary failure) and frozen weights are
retained for 30 days. A timeout/partial report is not a completed test. These
holdouts measure reproducibility, not achievement of the two-generation target;
seed-paired games are correlated and the original candidate was selected.

## Bounded adaptive self-play experiment

`Bounded adaptive neural self-play` is a separate opt-in experiment, not a restart
of the unlimited loop. It starts the collection/teacher policy from the frozen
65% candidate (hash checked) while retaining the bundled neural as the fixed
promotion opponent. It reuses the saved bootstrap replay, collects 1,000 fresh
games per update, and stops after three attempts or 4.5 active hours. Two of every
three batches use current-learner vs itself; the third uses a historical model
from the frozen champions and last four completed attempts. Collection search
is 200ms/depth5, with 4% random exploration and no normal-difficulty games.
This costs more per game and is an experiment, not proven strength improvement.
Evaluation gates remain two disjoint 100-game tests, strict >90%, positive point
difference, equal enhanced 1200ms/depth9; no automatic deployment. Seeds start at
300000000, separate from the original eight trials and independent holdouts.
The new archive preserves partial shards/replay/state but is NOT accepted by the
legacy training resume workflow; do not feed it to that workflow or auto-resume.

### Search-aligned selection revision

The bounded self-play workflow now opts into `--aligned-selection` with new
training seed range starting at 400000000 (fresh output, no old cache reuse).
The nine cheap development settings only shortlist two candidates. Both play
20 games at equal enhanced 1200ms/depth9 against the frozen champion, using the
same paired seeds (attempt seed +400000). The winner is frozen and plays 40
new games against the current learner (+500000). Only a complete result with
>55% wins, positive mean differential and equal full budgets replaces the
collection/teacher policy. Otherwise the incumbent is kept. This is a small
selection heuristic, not proof of improvement; selection games never count as
promotion evidence. The two unchanged 100-game >90% gates use separate seed
ranges (+200000, +300000), and automatic deployment remains disabled.
The teacher target is still outcome/distillation-based; search-value target
training has NOT been implemented in this revision. Extra validation may mean
fewer completed updates within the same 4.5-hour limit. The inspector includes
aligned and learner-validation results, including partial reports.

### Temporal-difference learning experiment

`--td-learning` compares the ordinary Monte Carlo width-64 model with width-64
and width-128 TD(lambda=0.8) models. TD targets bootstrap from the *next* recorded
position of the frozen teacher, convert acting-player signs, and blend with the
recursive return. Terminal rows retain the actual score difference. Returns
never cross game keys or missing-turn boundaries. No test outcomes are fitted.
For TD candidates the `distill` slot in file names/config is only a candidate
identifier; same-state distillation is bypassed. Exported `tdLambda` and `target`
metadata identify the effective objective, and caches check lambda explicitly.
The teacher is a value network, NOT a deep-search oracle; this is not yet search
value distillation and may still inherit teacher bias. Monte Carlo is retained
as a control and full-budget incumbent validation protects the collection policy.

The revised workflow uses fresh seeds starting at 500000000. Source run
46332583554 holds the successor archive, including the same hash-verified frozen
candidate and original bootstrap. The older source artifact was removed by the
legacy parent-cleanup policy; the first aligned-selection run consequently failed
before learning. The successor artifact was checked as present before dispatch.

### Incumbent fine-tuning experiment

`Bounded neural fine-tuning` is a separate 4.5-hour, three-attempt experiment
with seeds starting at 600000000. `--fine-tune` initializes compatible-width
TD candidates from the current learner, preserving its normalization and
residual convention and converting the final layer to training's points/20
units. It uses learning rate 0.0001; incompatible widths still train from scratch,
and the Monte Carlo candidate always starts randomly. Epoch zero is eligible
for best validation fit, so an update is not forced if every epoch fits worse.
This protects validation loss, not playing strength; the separate full-budget
incumbent matches remain mandatory. No production model is changed. Existing
TD-only experiments are not interrupted. Archives have the same adaptive layout
and are accepted by the read-only inspector, not the legacy resume workflow.
