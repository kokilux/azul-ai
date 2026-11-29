# Neural Azul AI: staged plan and implementation status

## Current limitations

The current value function is a dot product of 117 handcrafted features and
learned weights. Hard AI combines it with alpha-beta search. More self-play
cannot express interactions that the linear feature model cannot represent.
The training move selector also differs from hard search, so improvements in
training-policy match points do not establish improvements in hard AI.

## Recommended staged approach

1. **Establish a held-out benchmark.** Freeze current weights and search limits.
   Compare on unseen seed sets, seat-swapped pairs and all supported variants;
   report mean point difference and uncertainty as well as match points. Keep
   model-selection seeds separate from final-report seeds.
2. **Train a small nonlinear value model first.** Start with a 117 → 128 → 64 → 1
   MLP. Normalize inputs using statistics fit only on the training set. Predict
   terminal score difference (or a calibrated win probability, with a separate
   target/head), with explicit target scaling. This tests whether nonlinear
   interactions help without changing the whole search system.
3. **Use stronger teacher data.** Collect states and outcomes from fixed-budget
   hard-search games, plus a mixture of weaker policies for coverage. Record
   rules, acting player, model version, seed and legal moves. Split by whole
   game, not individual positions. Fit teacher search values and eventual
   outcomes; compare against a freshly fitted linear model on the same data.
4. **Integrate as a leaf evaluator behind a feature flag.** Terminal scores
   remain exact. Benchmark inference latency and achieved search depth: a
   better but slower evaluator can make overall play weaker. Normalize value
   scale consistently with tactical scores and do not compare incompatible
   win probabilities and raw point estimates.
5. **Only then try policy + value / MCTS self-play.** Encode full public state
   (wall colors/occupancy, pattern lines, floor/shield, factories/center,
   first-player marker, round and rules), use legal-action masks and include
   gray-wall and special-factory behavior. Unknown future bag order is a chance
   event, not privileged input. Search visit distributions can supervise a
   policy head; maintain a frozen opponent pool to limit self-play forgetting.

## Training and deployment

Train offline in Python/PyTorch; do not assume browser GPUs are available.
Export a small versioned model (including normalization and feature schema).
A browser runtime such as ONNX Runtime Web or TensorFlow.js is an option, not
an existing dependency. Keep inference in a worker, allow CPU fallback and
ship weights with the app rather than requiring runtime downloads. A new
runtime must preserve the current single-file/offline deployment behavior or
explicitly document a change to it. Keep the current linear evaluator as a
fallback and reject incompatible/non-finite models.

## Acceptance criteria

- Improved held-out score difference and match points against frozen baseline
  at equal search time, not merely lower training loss.
- No legality/rule regressions across variants and 2–4 player configurations.
- No UI main-thread inference/training stalls; immediate cancellation.
- Report model size, inference latency, effective search depth and evaluation
  sample size. Deep learning is an experiment, not a guaranteed strength gain.

The initial nonlinear value-model experiment is now implemented: NumPy offline
fitting, dependency-free browser inference, frozen-baseline evaluation and
opt-in model loading. See `scripts/neural/README.md` and `artifacts/neural/README.md`
for actual results and limitations. Policy-head/MCTS training and broad variant
coverage remain proposals, not implemented features.
