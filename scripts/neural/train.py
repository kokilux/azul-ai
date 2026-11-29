"""Offline 234 -> hidden -> hidden -> 1 ReLU MLP, NumPy Adam + Huber loss.
Whole seeded game-pairs are split; normalization is fit only on training games.
No test-match outcomes are used for fitting. Output is portable JSON inference.
"""
import argparse
import json
import hashlib
from pathlib import Path
import numpy as np

p = argparse.ArgumentParser()
p.add_argument('--data', required=True)
p.add_argument('--out', required=True)
p.add_argument('--hidden', type=int, default=64)
p.add_argument('--epochs', type=int, default=100)
p.add_argument('--seed', type=int, default=42)
p.add_argument('--turn-feature', action='store_true')
p.add_argument('--residual', action='store_true')
p.add_argument('--lr', type=float, default=0.001)
a = p.parse_args()
if not 1 <= a.hidden <= 256 or a.epochs < 1 or not 0 < a.lr <= 1:
    p.error('Invalid hidden width, epochs or learning rate')
rng = np.random.default_rng(a.seed)
rows = [json.loads(line) for line in Path(a.data).read_text().splitlines() if line]
seeds = np.array(sorted(set(r['seed'] for r in rows)))
if len(seeds) < 10:
    raise ValueError('Need at least ten distinct game seeds')
rng.shuffle(seeds)
valid_seeds = set(seeds[:max(2, len(seeds)//5)].tolist())
x = np.asarray([r['x'] for r in rows], dtype=np.float32)
# Collection records the acting player's perspective, so its turn indicator is +1.
if a.turn_feature:
    x = np.concatenate([x, np.ones((len(x), 1), dtype=np.float32)], axis=1)
if x.ndim != 2 or x.shape[1] != (235 if a.turn_feature else 234) or not np.isfinite(x).all():
    raise ValueError('Invalid training feature array')
y = np.asarray([r['y'] for r in rows], dtype=np.float32).reshape(-1, 1)
if not np.isfinite(y).all():
    raise ValueError('Non-finite training targets')
if a.residual:
    y -= 100 * (x[:,0:1] - x[:,117:118])
valid = np.asarray([r['seed'] in valid_seeds for r in rows])
# Seat-swap augmentation makes the target explicitly antisymmetric.
train_x, train_y = x[~valid], y[~valid]
swapped = np.concatenate([train_x[:,117:234], train_x[:,:117]], axis=1)
if a.turn_feature:
    swapped = np.concatenate([swapped, -train_x[:,234:235]], axis=1)
train_x = np.concatenate([train_x, swapped])
train_y = np.concatenate([train_y, -train_y])
mean = train_x.mean(axis=0)
std = np.maximum(train_x.std(axis=0), 0.05)
normalize = lambda v: np.clip((v - mean) / std, -10, 10)
train_x = normalize(train_x)
valid_x = normalize(x[valid])
valid_y = y[valid] / 20  # score-difference scale; output folded into last layer
train_y = train_y / 20
sizes = [train_x.shape[1], a.hidden, max(16, a.hidden//2), 1]
w = [(rng.standard_normal((i, j)) * np.sqrt(2 / i)).astype(np.float32) for i,j in zip(sizes[:-1], sizes[1:])]
b = [np.zeros((1, j), dtype=np.float32) for j in sizes[1:]]
params = w + b
m = [np.zeros_like(v) for v in params]
v = [np.zeros_like(v) for v in params]
step = 0
best_loss = float('inf')
best = None
best_epoch = 0
history = []

def forward(batch):
    acts = [batch]
    for i in range(3):
        z = acts[-1] @ w[i] + b[i]
        acts.append(np.maximum(z, 0) if i < 2 else z)
    return acts

for epoch in range(a.epochs):
    indices = rng.permutation(len(train_x))
    for start in range(0, len(indices), 256):
        batch = indices[start:start+256]
        acts = forward(train_x[batch])
        error = acts[-1] - train_y[batch]
        delta = np.clip(error, -1, 1) / len(batch)
        gw, gb = [None]*3, [None]*3
        for layer in range(2, -1, -1):
            gw[layer] = acts[layer].T @ delta + 1e-4 * w[layer]
            gb[layer] = delta.sum(axis=0, keepdims=True)
            if layer:
                delta = (delta @ w[layer].T) * (acts[layer] > 0)
        step += 1
        for i, (param, grad) in enumerate(zip(params, gw + gb)):
            m[i] = .9*m[i] + .1*grad
            v[i] = .999*v[i] + .001*grad*grad
            param -= a.lr * (m[i] / (1-.9**step)) / (np.sqrt(v[i]/(1-.999**step)) + 1e-8)
    error = forward(valid_x)[-1] - valid_y
    loss = float(np.mean(error**2))
    history.append({'epoch': epoch+1, 'validationRMSEPoints': 20*np.sqrt(loss).item()})
    if loss < best_loss:
        best_loss = loss
        best = [param.copy() for param in params]
        best_epoch = epoch + 1
    if epoch % 10 == 0 or epoch+1 == a.epochs:
        print(json.dumps(history[-1]), flush=True)

w, b = best[:3], best[3:]
w[-1] *= 20
b[-1] *= 20
model = {'version': 1, 'featureSchema': 'azul-relative-235-v2' if a.turn_feature else 'azul-relative-234-v1',
         'residualScoreDifference': a.residual, 'valueScale': 1,
         'mean': mean.tolist(), 'std': std.tolist(),
         'layers': [{'weights': wi.T.tolist(), 'bias': bi.ravel().tolist()} for wi, bi in zip(w,b)],
         'metadata': {'datasetSha256': hashlib.sha256(Path(a.data).read_bytes()).hexdigest(),
                      'bestEpoch': best_epoch, 'optimizer': 'Adam', 'loss': 'Huber',
                      'trainingRows': int((~valid).sum()), 'validationRows': int(valid.sum()),
                      'gameSeeds': len(seeds), 'hidden': a.hidden, 'seed': a.seed,
                      'bestValidationRMSEPoints': 20*np.sqrt(best_loss).item(),
                      'target': 'terminal_score_difference', 'history': history}}
Path(a.out).parent.mkdir(parents=True, exist_ok=True)
Path(a.out).write_text(json.dumps(model, separators=(',', ':')))
# Cross-runtime parity fixture, for the exact exported model.
probe = x[valid][:5]
expected = forward(normalize(probe))[-1].ravel()
if a.residual:
    expected += 100 * (probe[:,0] - probe[:,117])
expected = expected.tolist()
Path(a.out + '.parity.json').write_text(json.dumps({'inputs': probe.tolist(), 'expected': expected}))
print(json.dumps({k:v for k,v in model['metadata'].items() if k != 'history'}))
