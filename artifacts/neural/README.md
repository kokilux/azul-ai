# Actual trained neural candidates

**Experimental. No automatic replacement of the production model.**

| File | Fitting data | Architecture | Role |
|---|---|---|---|
| `baseline-linear.json` | Existing bundled checkpoint (5,000,000 attempted games) | 117-feature linear | Frozen comparison weights |
| `value-v1-direct.json` | 240 teacher/mixed-policy games | 234 → 64 → 32 → 1 | First direct score-difference model |
| `value-v1-residual.json` | Same 240 games | 234 → 64 → 32 → 1 + current point difference | Initial full-budget pilot candidate |
| `value-v2-residual.json` | First 1,000 games of expanded dataset | 234 → 64 → 32 → 1 + current point difference | Larger-data experiment |
| `value-v3-turn.json` | Same 1,000 games | 235 → 64 → 32 → 1 + current point difference | Adds relative side-to-move indicator |
| `candidate.json` | Exact v1 residual parameters | Same; value scale **0.25** | Importable calibrated candidate for browser testing |

`candidate.json` differs from `value-v1-residual.json` only in `valueScale`.
The full-budget pilot explicitly supplied that same scale of 0.25.

These are trained networks, not randomly initialized placeholders. The NumPy
trainer implements minibatch backpropagation, Adam, Huber loss, L2 regularization,
training-only input normalization, seat-swap augmentation and game-seed-level
validation. It retains the epoch with the lowest validation MSE. Point-difference
residuals and the turn feature were added as separate improvement experiments.
`.parity.json` files contain NumPy predictions on fixed probes; TypeScript tests
verify inference agreement within 0.001 points.

## Results and scope

- `results/development-summary.json`: small, short-budget **development** matches,
  including unsuccessful scale choices. They are not production-strength claims.
- `results/full-budget-pilot.json`: **10W / 2L / 0D (83.33%), +14.17 mean points**,
  unseen seeds 5,000,000–5,000,005, seat-swapped pairs. Both players use the same
  hard-search code, adaptive depth 4–9 and the existing maximum 1,200 ms/turn.
  Baseline weights are frozen and neither player learns during evaluation.
- **12 games are too few to establish a stable >80% population win rate.**
  Wilson 95% interval is approximately 55.2–95.3%; paired games are correlated,
  so this ordinary per-game interval is descriptive, not a rigorous paired test.
- A new, disjoint 100-game full-budget test and conditional automatic improvement
  loop are started separately. Their live output is under the ignored
  `.experiments/improvement/`; check `status.json` and the current round's
  `full-budget-test.json`. Do not treat the pilot as a completed 100-game test.

Only two-player standard Azul is covered. The browser falls back to the existing
linear AI for variants or 3–4 players. The separate 深層学習 level uses the bundled candidate without manual import.
Custom imports affect only that level, not 最強. Browser TD/league learning remains linear;
neural fitting is offline and does not modify its weights.

## Data provenance

Raw datasets are deliberately ignored, not checked into Git:

- Initial: 240 games, 15,952 positions, 120 paired game seeds starting at 10,000;
  15 ms/turn, maximum depth 2. 25% greedy-policy games and 8% exploration.
- Expanded: 3,000 games, 182,727 positions, 1,500 paired game seeds starting at
  100,000; 25 ms/turn, maximum depth 2, direct v1 network vs frozen baseline,
  with the same greedy/exploration mixture.
- v2/v3 fitting used the first 1,000 expanded games (60,485 positions), not all
  3,000 games. The full expanded dataset is available for the next rounds.
- Seeds are split by whole game pair, not by position, before fitting; all games
  sharing a seed stay in the same split. Swapped augmentation is training-only.
- Collection used the historical shared RNG protocol (`--rng shared-v1`). The
  production-budget pilot uses the improved isolated-environment protocol:
  search sampling cannot consume randomness used by real game transitions.
- Reproducible seed sets do not imply bit-identical decisions with wall-clock
  search deadlines. Runtime load can affect search depth and therefore outcomes.

The model input excludes hidden bag/discard order. The inherited search engine
still simulates engine refills from the state, identically for baseline and
candidate; these experiments do not fix that pre-existing hidden-information
search limitation.


## Enhanced search follow-up

The runtime now separates 最強 (linear) and 深層学習 (bundled neural) and improves
their search. The checked-in full-budget pilot above is still a **legacy-search**
result, not evidence for this changed search. New reports preserve both successful
and rejected short-budget experiments:

- `results/legacy-short-budget-100.json`: 76W/24L, +13.32 mean points.
- `results/enhanced-short-budget-100.json`: 80W/20L, +16.77 mean points.
- Both use new seeds starting 7,000,000, 30 ms/turn and depth 2 against the same
  frozen legacy linear baseline; neither is a full-production-budget result.
- `results/rejected-no-root-prior-40.json`: removing the calibrated root heuristic
  performed poorly (16W/23L/1D) and was **not** shipped. Restoring calibration and
  correcting alpha bounds was retained. Development runs are not independent
  confirmation; the 100-game seed range differs from the 40-game tuning range.

Changes include mover-relative opponent ordering, exact state keys (blue/black,
floor markers, special factories), full legal candidates near round end and
rejection of timed-out partial search iterations. Human playing strength is not
established by these automated matches.

## Neural-vs-neural >90% generation experiment

The current bundled model is the frozen generation-zero reference for
`scripts/neural/generations.py`. No new generation is claimed yet. An initial
20%-distillation trial (`value-distilled-rejected.json`) lost 17–23 to this
neural reference in a 40-game short-budget check; its report is
`results/rejected-distillation-vs-neural-40.json`. It is not the shipped model.
See `scripts/neural/GENERATIONS.md` for the active two-generation experiment.
