# Repository review and remediation

Scope: game/search outcome handling, neural experiment/training pipeline,
checkpoint/replay integrity, tests and contributor workflow. This is a targeted
source review, not a complete security audit or evidence of increased win rate.

## Findings, highest value first

1. **Fixed — incompatible warm-start could stop later training attempts.**
   `scripts/neural/generations.py`, `scripts/neural/training_options.py`.
   The controller always warm-started the width-64 candidate, even after a
   width-128 learner was selected. The trainer correctly rejected that mismatch,
   terminating the experiment. Select warm-start arguments by the incumbent's
   feature schema, residual convention and full layer dimensions instead.
   Regression coverage exercises 64/128 transitions and incompatible schemas in
   `scripts/neural/test_training_options.py`.

2. **Fixed — AI/evaluation ignored Azul's final-score tie-break.**
   `src/utils/aiEngine.ts`, `scripts/neural/experiment.ts`,
   `src/utils/gameOutcome.ts`. The UI/game engine resolves equal scores using
   completed horizontal rows, but search terminal values and experiment W/L/D
   counted all equal scores as draws. Both now use the same score-then-rows
   comparator; score difference remains separate for training and reporting.
   Tests: `src/utils/gameOutcome.test.ts`. New evaluation reports identify
   `outcomeRule: azul-score-then-rows-v1`. Historical archived results are NOT
   rewritten and should not be treated as directly identical measurements.
   Search source hashing includes the new comparator.

3. **Fixed — replay merging duplicated overlapping seeds and could truncate output.**
   `scripts/neural/replay.py`. When multiple sources contained the same seed,
   both versions were written, overweighting those games and potentially joining
   conflicting trajectories. Now the latest source owns each entire seed; output
   uses a temporary file and atomic replacement. In-place destinations and invalid
   limits are rejected. Tests in `scripts/neural/test_replay.py` cover duplicate
   ownership, paired rows, malformed input and source preservation. This assumes
   each source contains complete games; validating full game completeness at
   ingestion remains a separate improvement.

4. **Fixed — no automatic PR validation.**
   `.github/workflows/ci.yml`. Previously all workflows were manual experiments;
   everyday changes could merge without type checks or regression tests. CI now
   runs Node 22/Python 3.11, installs NumPy (so warm-start tests do not silently
   skip), checks TypeScript, runs TS/Python tests and builds the production app.
   Read-only permissions and bounded runtime; it never trains or deploys a model.
   Branch protection requiring this check must be enabled separately by a repo
   administrator; adding a workflow alone does not enforce merge protection.

5. **Fixed — malformed promotion metrics could pass or raise errors.**
   `scripts/neural/generation_rules.py`. Reject boolean counts, invalid thresholds,
   zero minimum and non-finite point differences instead of accepting infinity or
   risking division by zero. Tests in `scripts/neural/test_generation_rules.py`.
   Strict >90%, separate seed ranges and equal search budgets are unchanged.

6. **Documented — expiring, hard-coded checkpoint dependencies.**
   `.github/workflows/neural-selfplay.yml`, `neural-finetune.yml`,
   `neural-revalidate.yml`, `scripts/neural/RUNNING.md`. Training depends on
   30-day Actions artifacts. Parent cleanup already broke a prior run. The first
   two workflows use the preserved successor, but revalidation still references
   the original deleted parent. Before running it again, migrate to a durable,
   hash-verified model/bootstrap release or parameterized validated source. Do not
   assume queued/running jobs pick up later workflow changes. This review does
   not silently rerun expensive experiments or change artifact retention.

7. **Remaining — value target and report confidence limitations.**
   `scripts/neural/train.py`, `scripts/neural/experiment.ts`.
   TD bootstraps from a value teacher, not deep-search values; small development
   sets and repeated candidate selection may overfit. Wilson intervals currently
   treat seed-paired games as independent. Add seed-pair bootstrap intervals and
   an untouched final validation set before making strength claims. Promotion
   thresholds are not a substitute for statistical confidence.

8. **Remaining — hidden future state in search.**
   `src/utils/aiEngine.ts` (draft simulation / state hashing).
   Search can use the actual hidden bag order. Fairly evaluating realistic play
   needs public-information determinizations, invariant tests for hidden-bag
   permutations, and a fresh baseline under the same information policy. Changing
   only one side would invalidate model-strength comparisons.

9. **Remaining — browser-level regression coverage and artifact provenance.**
   `src/App.tsx`, `src/components/`, `scripts/neural/checkpoints.py`.
   Add browser smoke tests for legal drafting, AI turns, worker cancellation and
   responsive two-board layouts. Trainer cache metadata hashes the entry script
   but should also include helper modules for standalone training/cache use
   (controller source config already includes relevant helpers). Workflows should
   eventually pin third-party action revisions to reviewed commit SHAs.

## Developer experience

README now includes reproducible Node/Python validation commands and explains
that passing workflows do not establish model strength. `.gitignore` excludes
`adaptive-selfplay.tar.gz`, matching existing large-checkpoint conventions.

## Validation for this remediation

- `npm run typecheck`
- `npm test` — 37 tests
- `npm run build`
- `OPENBLAS_NUM_THREADS=1 .venv/bin/python -m unittest discover -s scripts/neural -p 'test_*.py'` — 20 tests, including NumPy tests
- `python -m compileall -q scripts/neural`
- `git diff --check`

No bundled neural weights changed, no deployment, and no training-strength claim.
