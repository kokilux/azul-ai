# Offline neural fitting and iterative evaluation

Run from the repository root. No GPU, PyTorch, TensorFlow or remote model service
is required: NumPy trains the small MLP and TypeScript runs the exported network.

```sh
python3 -m venv .venv
.venv/bin/pip install -r scripts/neural/requirements.txt

# New dataset; choose a fresh output path (collection refuses to overwrite).
npm run neural:experiment -- --mode collect --games 1000 --seed 10000 \
  --ms 25 --depth 2 --out .experiments/example/data.jsonl

OPENBLAS_NUM_THREADS=1 .venv/bin/python scripts/neural/train.py \
  --data .experiments/example/data.jsonl --out .experiments/example/value.json \
  --hidden 64 --epochs 60 --residual --turn-feature

npm run neural:parity -- .experiments/example/value.json

# Development only: use a disjoint seed range from fitting.
npm run neural:experiment -- --mode eval --games 100 --seed 2000000 \
  --ms 25 --depth 2 --model .experiments/example/value.json --scale 0.1 \
  --out .experiments/example/development.json

# Actual production-strength comparison (can take hours for 100 games).
npm run neural:experiment -- --mode eval --games 100 --seed 5000000 \
  --ms 1200 --depth 9 --model artifacts/neural/candidate.json \
  --out .experiments/example/full-budget.json
```

Production hard search chooses a depth cap of 4–9 based on remaining tiles;
`--depth 9 --ms 1200` preserves those existing limits, not a shallower substitute.
Draws count as non-wins for strict win rate. Match-point rate is reported separately.
Incomplete games fail evaluation rather than counting as wins. Reports are
updated after each complete game and include seed, seat, individual scores,
weight/model hashes, approximate Wilson intervals and elapsed time.

`--baseline` defaults to the checked-in frozen linear snapshot. Scale and blend
are candidate-only settings; time/depth/branching limits are otherwise identical.
The default RNG protocol isolates real game transitions from search sampling.
`--rng shared-v1` is only for reproducing historical teacher collection.

## Continue improving automatically

```sh
OPENBLAS_NUM_THREADS=1 .venv/bin/python scripts/neural/improve.py \
  --data .experiments/neural/teacher-v2.jsonl \
  --initial-model artifacts/neural/candidate.json --initial-scale .25 \
  --out .experiments/improvement --rounds 0 --target .8 --test-games 100
```

Round zero tests the existing candidate on **new** full-budget seeds. If it fails,
the program adds 1,000 mixed-policy games, fits 32/64/128-unit networks with the
residual/turn features, selects architecture and scale on development matches,
and tests the selected model on a disjoint full-budget seed range. Further
rounds expand data and change fitting seeds. The fixed baseline never trains.

`--rounds 0` runs until strict observed win rate is **greater than** the target
and mean score difference is positive, or until interrupted/error. Default is
three rounds for safety. Each test has at least 100 games. This is an observed
sample threshold, **not** statistical proof of a true >80% win probability;
repeated selection across rounds also requires independent confirmation.

Watch `status.json`, `round-NNN/full-budget-test.json` and per-stage logs under
the output directory. Stop with Ctrl+C (or stop the Arena background process).
Rerunning the command restarts the interrupted round, not an unfinished match.
A success exports `candidate-target-reached.json`; it **never automatically
changes production weights or deploys a model**. Import it through the setup
screen to override the separate 深層学習 level. The bundled candidate is already
used by that level; 最強 is always linear.

The baseline hash is stable (export timestamps are excluded). Models and reports
needed to audit the initial experiments are checked into `artifacts/neural/`;
raw datasets, caches, Python environment and live experiment output are ignored.


### Enhanced runtime search

Use `--enhanced true` to evaluate the new candidate search. Omitting the option
retains the legacy candidate search, so existing baseline experiments remain
comparable. The baseline always uses legacy search. Runtime 最強 and 深層学習 use
the enhanced search, with linear and neural evaluators respectively. An omitted
`--scale` now respects a model's `valueScale` field, matching browser inference.
The previously started long-running loop keeps its loaded legacy bundle; its
results must not be relabelled as enhanced-search results.

To continue the improvement loop for the **new** search without overwriting a
running legacy experiment's bundle, add `--enhanced`, use a new output directory
and a disjoint seed range:

```sh
OPENBLAS_NUM_THREADS=1 .venv/bin/python scripts/neural/improve.py \
  --data .experiments/neural/teacher-v2.jsonl --enhanced \
  --initial-model artifacts/neural/candidate.json --initial-scale .25 \
  --out .experiments/improvement-enhanced --seed 12000000 --rounds 0 --test-games 100
```

Enhanced loops build to a separate `.tmp-neural-enhanced/` directory. Both modes
keep the linear comparison baseline on legacy search; status records which
candidate search is being tested. Do not compare overlapping/running results as
finished evaluations.

## Superseding goal: two >90% neural-vs-neural generations

See [GENERATIONS.md](GENERATIONS.md) for the new frozen-champion ladder, actual
initial trial and restart/test instructions. Unlike the earlier controller,
`generations.py` compares against a **neural opponent**, confirms each promotion
on a second independent full-budget test, then uses that winner as the next
frozen benchmark. The old 80%-vs-linear processes were stopped; partial reports
remain archived and must not be reported as completed evaluations.
