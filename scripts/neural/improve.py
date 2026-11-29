"""Long-running, restartable neural improvement experiment (never auto-deploys).

Round: train candidates -> select scale/architecture on development matches ->
independent full-budget test -> more mixed self-play if the target is not met.
Results/data live under ignored .experiments/, never overwrite production weights.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time

p = argparse.ArgumentParser()
p.add_argument('--data', required=True)
p.add_argument('--enhanced', action='store_true', help='Evaluate the enhanced candidate search, keeping legacy baseline')
p.add_argument('--initial-model', help='Optional already-developed candidate to test in round zero')
p.add_argument('--initial-scale', type=float, default=.25)
p.add_argument('--out', default='.experiments/improvement')
p.add_argument('--rounds', type=int, default=3, help='0 = keep iterating until target or manual stop')
p.add_argument('--target', type=float, default=.8)
p.add_argument('--test-games', type=int, default=100)
p.add_argument('--additional-games', type=int, default=1000)
p.add_argument('--seed', type=int, default=9000000)
a = p.parse_args()
if not 0 < a.target < 1 or a.test_games < 100 or a.rounds < 0 or a.additional_games < 20:
    p.error('Require target in (0,1), >=100 test games, rounds>=0 and >=20 additional games')
root = Path(a.out)
root.mkdir(parents=True, exist_ok=True)
data = Path(a.data)
state_path = root / 'status.json'
round_index = 0
history = []
if state_path.exists():
    previous = json.loads(state_path.read_text())
    if previous.get('targetReached'):
        print('Target already reached. See status.json; confirm on another seed set before deployment.')
        sys.exit(0)
    round_index = previous.get('round', 0)
    data = Path(previous.get('dataset', str(data)))
    history = previous.get('history', [])

# Compile once; child processes load their own frozen baseline and model.
bundle = '.tmp-neural-enhanced' if a.enhanced else '.tmp-neural'
subprocess.run(['npx', 'vite', 'build', '--ssr', 'scripts/neural/experiment.ts', '--outDir', bundle, '--emptyOutDir'], check=True)
base = ['node', f'{bundle}/experiment.js', '--enhanced', 'true' if a.enhanced else 'false']
env = {**os.environ, 'OPENBLAS_NUM_THREADS': '1'}

def status(phase, **extra):
    payload = {'phase': phase, 'round': round_index, 'dataset': str(data),
               'targetReached': False, 'enhancedSearch': a.enhanced, 'history': history, 'updatedAtUnix': time.time(), **extra}
    tmp = state_path.with_suffix('.tmp')
    tmp.write_text(json.dumps(payload, indent=2))
    tmp.replace(state_path)
    print(json.dumps({k:v for k,v in payload.items() if k != 'history'}), flush=True)

def run(command, log):
    with open(log, 'w') as output:
        subprocess.run(command, stdout=output, stderr=subprocess.STDOUT, check=True, env=env)

try:
    while a.rounds == 0 or round_index < a.rounds:
        directory = root / f'round-{round_index:03}'
        directory.mkdir(exist_ok=True)
        results = []
        # Paired whole-game validation inside fitting; opponent matches below
        # use a different seed range from both dataset and final test.
        if round_index == 0 and a.initial_model:
            selected, scale = a.initial_model, a.initial_scale
        else:
            for hidden in [32, 64, 128]:
                model = directory / f'value-{hidden}.json'
                status('training', hidden=hidden)
                run([sys.executable, 'scripts/neural/train.py', '--data', str(data), '--out', str(model),
                     '--hidden', str(hidden), '--epochs', '60', '--seed', str(42 + round_index),
                     '--residual', '--turn-feature'], directory / f'train-{hidden}.log')
                for scale in [.05, .1, .25]:
                    result = directory / f'dev-{hidden}-{scale}.json'
                    status('development-evaluation', hidden=hidden, scale=scale)
                    run(base + ['--mode', 'eval', '--games', '60', '--seed', str(a.seed + round_index * 100000),
                                '--ms', '25', '--depth', '2', '--model', str(model), '--scale', str(scale),
                                '--out', str(result)], result.with_suffix('.log'))
                    metrics = json.loads(result.read_text())
                    results.append((metrics['winRate'], metrics['meanScoreDifference'], str(model), scale))
            _, _, selected, scale = max(results)
        test = directory / 'full-budget-test.json'
        status('full-budget-test', model=selected, scale=scale, result=str(test))
        # This seed range is never used for model fitting or scale selection.
        run(base + ['--mode', 'eval', '--games', str(a.test_games),
                    '--seed', str(a.seed + 50000 + round_index * 100000), '--ms', '1200', '--depth', '9',
                    '--model', selected, '--scale', str(scale), '--out', str(test)], directory / 'full-budget-test.log')
        metrics = json.loads(test.read_text())
        passed = metrics['winRate'] > a.target and metrics['meanScoreDifference'] > 0
        history.append({'round': round_index, 'model': selected, 'scale': scale,
                        'test': str(test), 'winRate': metrics['winRate'], 'passed': passed})
        if passed:
            exported = json.loads(Path(selected).read_text())
            exported['valueScale'] = scale
            exported.setdefault('metadata', {})['testResult'] = str(test)
            winner = root / 'candidate-target-reached.json'
            winner.write_text(json.dumps(exported, separators=(',', ':')))
            status('target-reached', targetReached=True, model=str(winner), metrics=metrics,
                   caveat='Observed win rate, not proof of true population win rate; confirm independently before deployment.')
            break
        status('collecting-more-games')
        # Collect only fresh games, then merge. Do not fit on the test records.
        additional = directory / 'additional.jsonl'
        if additional.exists():
            additional.unlink()
        run(base + ['--mode', 'collect', '--games', str(a.additional_games),
                    '--seed', str(a.seed + 70000 + round_index * 100000), '--ms', '25', '--depth', '2',
                    '--model', selected, '--scale', str(scale), '--out', str(additional)], directory / 'collect.log')
        merged = directory / 'merged.jsonl'
        with merged.open('wb') as output:
            import shutil
            for source in [data, additional]:
                with source.open('rb') as input_file:
                    shutil.copyfileobj(input_file, output)
        data = merged
        round_index += 1
        status('round-complete')
    else:
        status('budget-exhausted', message='Target not achieved; no promotion.')
except KeyboardInterrupt:
    status('stopped', message='Production baseline unchanged. Rerun the command to restart this round.')
except Exception as error:
    status('error', message=str(error))
    raise
