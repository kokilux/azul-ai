# Two neural generations above 90%: active experiment

The comparison is **neural vs neural**, not a weaker linear baseline. The
current bundled `artifacts/neural/candidate.json` is copied to immutable
`generation-000.json` before fitting. Both sides use enhanced search, equal
1,200ms/turn budgets, the same adaptive depth limits and isolated RNG streams.

```sh
OPENBLAS_NUM_THREADS=1 .venv/bin/python scripts/neural/generations.py \
  --initial artifacts/neural/candidate.json \
  --data .experiments/neural/teacher-v2.jsonl \
  --out .experiments/generations-90 --generations 2 --games 100 \
  --collect-games 1000 --epochs 60 --attempts 0
```

`--attempts 0` continues until two promotions, a manual stop, or an error. It is
not a promise that such a model exists or that fitting converges. Use a finite
`--attempts` budget for a bounded run. Models are never auto-deployed.

## One attempt

1. Add 1,000 exploration/mixed-policy games with neural opponents and depth-3,
   80ms search. Before generation 1, the league contains the initial champion;
   after promotion it also samples earlier champions to reduce forgetting.
   Collection retains the existing 25% greedy-policy mix and 8% exploration.
   Useful intermediate challengers (>50% development wins) become the next
   collection/distillation policy even before reaching 90%; they **do not**
   replace the frozen benchmark. This avoids discarding every intermediate gain.
2. Merge replay, retaining at most 2,000 complete game-seed pairs. Do not split
   positions from the same seed pair across train and validation. Fit streams
   JSONL into compact arrays so raw Python float objects do not exhaust memory.
   Completed attempts delete obsolete replay copies while keeping audit reports.
3. Fit 64- and 128-unit residual, side-to-move MLPs from scratch. Compare pure
   Monte Carlo outcome regression with 20% frozen-teacher value distillation.
   Training-only normalization, Adam/Huber, L2 and best-epoch retention remain.
4. Select architecture/distillation/value scale using separate development
   matches vs the current neural champion. A 60% development screening gate
   avoids spending full-budget hours on clearly uncompetitive candidates.
5. Require **strict >90% wins** and positive point difference over at least
   100 full-budget games. Draws do not count as wins. If it passes, run a second
   complete 100-game confirmation on non-overlapping seeds, without changing
   either model or search budgets. Both tests must pass; 90/100 is a failure,
   while 91/100 is a pass for one test.
6. Copy the winner to `generation-001.json`. It becomes the frozen opponent
   for the second generation. Repeat the same two-test gate before writing
   `generation-002.json` and marking the two-generation target complete.

Generation and attempt progress, opponent/candidate paths and promotion history
are written atomically to `status.json`. Raw matches include hashes of both
neural models and the compiled engine. Data, development and two test seed
ranges are disjoint. Restart with the same arguments after stopping the old
process; an interrupted attempt restarts rather than treating partial games as
completed tests. Configuration changes require a new output directory.

The >90% gate concerns **observed match win rates**, not proof of a >90% true
population rate. Repeated selection, correlated seed pairs and limited sample
sizes require further independent confirmation. Passing two generations also
does not establish superiority against humans or all possible play styles.
Snapshots make regression/non-transitive matchups testable; no unverified
candidate replaces the shipped model automatically. Import a promoted model
through the 深層学習 model control for opt-in testing before deployment.

## Actual first check

An outcome-plus-20%-distillation candidate was trained on the existing first
1,000-game dataset and evaluated against the current neural model with equal
30ms/depth-2 search: **17W/23L (42.5%), -3.625 mean points** over 40 games. It was
rejected, not deployed, and is not evidence of approaching the 90% target.
Weights and the report are retained under `artifacts/neural/`. The active ladder
starts with fresh self-play rather than assuming distillation improves strength.

Earlier 80%-vs-linear loops were stopped as superseded, preserving their partial
reports. They were not completed evaluations and are not evidence for this goal.

```sh
python3 scripts/neural/test_generation_rules.py
# General runner now supports a frozen neural opponent:
npm run neural:experiment -- --mode eval --games 100 --seed 50000000 \
  --ms 1200 --depth 9 --enhanced true --model path/to/challenger.json \
  --opponent-model path/to/frozen-champion.json --out .experiments/match.json
```

## Faster, resumable execution

The controller now defaults to two collection workers (`--workers 2`), reuses
checksummed completed 20-game shards, and reports chunk progress. Training uses
10-epoch validation patience. Matching complete fitting/development/test stages
are cached; incomplete stages are never mistaken for passing gates. The old
monolithic local collector was stopped with 175 completed games preserved.
See [RUNNING.md](RUNNING.md) for measured speed, the workspace-gap diagnosis and
the independent hosted-runner workflow. Automatic continuation is opt-in there.
