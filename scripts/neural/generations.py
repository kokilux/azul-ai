"""Neural-vs-neural champion ladder: two generations, strict >90% promotion.
No automatic production deployment. Ctrl+C / stop process preserves checkpoints.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from generation_rules import qualifies, generation_passes
from replay import merge_recent
from collection import collect
from selfplay_policy import collection_policy
from selection import shortlist, learner_improves
from training_options import fine_tune_arguments
from checkpoints import cached_training, cached_match

p = argparse.ArgumentParser()
p.add_argument('--fine-tune', action='store_true', help='Include incumbent-initialized low-rate TD candidate')
p.add_argument('--td-learning', action='store_true', help='Compare Monte Carlo with forward-view TD(lambda) targets')
p.add_argument('--aligned-selection', action='store_true', help='Full-budget shortlist and incumbent validation before learner replacement')
p.add_argument('--adaptive-selfplay', action='store_true', help='Stronger collection, current learner self-play plus historical opponents')
p.add_argument('--initial', default='artifacts/neural/candidate.json')
p.add_argument('--starting-learner', help='Optional stronger collection/teacher policy; frozen gate opponent stays --initial')
p.add_argument('--workers', type=int, default=2)
p.add_argument('--data', required=True)
p.add_argument('--out', default='.experiments/generations')
p.add_argument('--generations', type=int, default=2)
p.add_argument('--games', type=int, default=100)
p.add_argument('--collect-games', type=int, default=1000)
p.add_argument('--replay-pairs', type=int, default=2000)
p.add_argument('--epochs', type=int, default=60)
p.add_argument('--attempts', type=int, default=0, help='0 = until both generations pass or manual stop')
p.add_argument('--seed', type=int, default=20000000)
a = p.parse_args()
if not 1 <= a.workers <= 4 or a.games < 100 or a.generations < 1 or a.collect_games < 20 or a.epochs < 1 or a.attempts < 0 or a.replay_pairs < 20 or a.games > 10000 or a.collect_games > 10000:
    p.error('Invalid generation/test/training budget')
root = Path(a.out).resolve(); root.mkdir(parents=True, exist_ok=True)
state_file = root/'status.json'
source_hash = hashlib.sha256(b''.join(Path(name).read_bytes() for name in [
    'src/utils/aiEngine.ts','src/utils/gameOutcome.ts','src/utils/gameEngine.ts','src/utils/neuralValue.ts',
    'scripts/neural/experiment.ts','scripts/neural/train.py','scripts/neural/generation_rules.py',
    'scripts/neural/generations.py','scripts/neural/collection.py','scripts/neural/selfplay_policy.py','scripts/neural/selection.py','scripts/neural/td_targets.py','scripts/neural/warm_start.py','scripts/neural/training_options.py'])).hexdigest()
config = {'sourceSha256': source_hash, 'generations': a.generations, 'games': a.games, 'seed': a.seed, 'target': .9,
          'replayPairs': a.replay_pairs, 'epochs': a.epochs, 'collectGames': a.collect_games,
          'fineTune': a.fine_tune, 'fineTune': a.fine_tune, 'tdLearning': a.td_learning, 'adaptiveSelfplay': a.adaptive_selfplay, 'alignedSelection': a.aligned_selection,
          'startingLearnerSha256': hashlib.sha256(Path(a.starting_learner).read_bytes()).hexdigest() if a.starting_learner else None,
          'initialSha256': hashlib.sha256(Path(a.initial).read_bytes()).hexdigest()}
if state_file.exists():
    state = json.loads(state_file.read_text())
    if state['config'] != config: raise ValueError('Resume configuration mismatch; choose another output directory')
else:
    initial = root/'generation-000.json'
    shutil.copyfile(a.initial, initial)
    state = {'config': config, 'generation': 1, 'attempt': 0, 'champion': str(initial),
             'dataset': str(Path(a.data).resolve()), 'history': []}
    if a.starting_learner:
        learner_copy = root/'starting-learner.json'
        shutil.copyfile(a.starting_learner, learner_copy)
        state['learner'] = str(learner_copy)
# Isolated bundle avoids altering the earlier legacy/enhanced experiments.
bundle = root/'bundle'
subprocess.run(['npx','vite','build','--ssr','scripts/neural/experiment.ts',
                '--outDir',str(bundle),'--emptyOutDir'], check=True)
base = ['node',str(bundle/'experiment.js'),'--enhanced','true','--opponent-enhanced','true']
env = {**os.environ, 'OPENBLAS_NUM_THREADS':'1'}

def update(phase, **extra):
    state.update(phase=phase, updatedAtUnix=time.time(), **extra)
    temporary = state_file.with_suffix('.tmp')
    temporary.write_text(json.dumps(state, indent=2)); temporary.replace(state_file)
    print(json.dumps({k:v for k,v in state.items() if k not in ['history','config']}), flush=True)

def run(command, log):
    if (command[0] == sys.executable and cached_training(command)) or (command[0] == 'node' and '--mode' in command and command[command.index('--mode')+1] == 'eval' and cached_match(command)):
        print(json.dumps({'cachedStage': str(log)}), flush=True)
        return
    with Path(log).open('w') as output:
        subprocess.run(command, check=True, stdout=output, stderr=subprocess.STDOUT, env=env)

try:
    while state['generation'] <= a.generations:
        if a.attempts and state['attempt'] >= a.attempts:
            update('attempt-budget-exhausted'); break
        generation, attempt = state['generation'], state['attempt']
        work = root/f'g{generation:02}-attempt{attempt:04}'; work.mkdir(exist_ok=True)
        champion = state['champion']
        learner = state.get('learner', champion)
        # Every purpose/attempt has a non-overlapping seed range.
        seed = a.seed + attempt*1000000
        fresh = work/'selfplay.jsonl'
        update('collecting', activeDirectory=str(work), frozenOpponent=champion)
        league = sorted(root.glob('generation-*.json'))
        if a.adaptive_selfplay:
            league += [Path(item['candidate']) for item in state['history'][-4:] if Path(item['candidate']).exists()]
        collection_opponent = str(league[attempt % len(league)])
        collection_base, collection_opponent, collection_budget = collection_policy(
            base, attempt, learner, collection_opponent, a.adaptive_selfplay)
        update('collecting', collectionOpponent=collection_opponent, collectionTimeMs=collection_budget.get('time_ms',80))
        collect(collection_base, fresh, a.collect_games, seed, learner, collection_opponent, workers=a.workers, **collection_budget,
                progress=lambda done, resumed, seconds: update('collecting', completedCollectionGames=done,
                    reusedCollectionGames=resumed, collectionSessionSeconds=round(seconds,2)))
        merged = work/'replay.jsonl'
        merge_recent([state['dataset'], fresh], merged, a.replay_pairs)
        # Monte Carlo outcomes + optional frozen-teacher value distillation.
        # Each candidate is fit from scratch to the accumulated experience;
        # reusing old replay and teacher values counteracts forgetting.
        options = []
        for width, distill in [(64,0), (64,.2), (128,.2)]:
            model = work/f'value-{width}-{distill}.json'
            update('training', width=width, distillation=distill)
            run([sys.executable,'scripts/neural/train.py','--data',str(merged),'--out',str(model),
                 '--hidden',str(width),'--epochs',str(a.epochs),'--patience','10','--seed',str(42+attempt),
                 '--residual','--turn-feature','--teacher',learner,'--distill',str(distill)] +
                (['--td-lambda','0.8'] if a.td_learning and distill else []) +
                fine_tune_arguments(learner, width, a.fine_tune, bool(distill)),
                work/f'train-{width}-{distill}.log')
            for scale in [.1,.25,.5]:
                result = work/f'dev-{width}-{distill}-{scale}.json'
                update('development', candidate=str(model), scale=scale)
                run(base + ['--mode','eval','--games','60','--seed',str(seed+100000),
                            '--ms','30','--depth','2','--model',str(model),'--scale',str(scale),
                            '--opponent-model',champion,'--out',str(result)], result.with_suffix('.log'))
                metrics = json.loads(result.read_text())
                options.append((metrics['winRate'],metrics['meanScoreDifference'],str(model),scale))
        if a.aligned_selection:
            aligned = []
            for index, (_, _, path, calibration) in enumerate(shortlist(options)):
                result = work/f'aligned-{index}.json'
                update('aligned-selection', candidate=path, scale=calibration)
                run(base + ['--mode','eval','--games','20','--seed',str(seed+400000),
                            '--ms','1200','--depth','9','--model',path,'--scale',str(calibration),
                            '--opponent-model',champion,'--out',str(result)], result.with_suffix('.log'))
                metrics = json.loads(result.read_text())
                aligned.append((metrics['winRate'],metrics['meanScoreDifference'],path,calibration))
            options = aligned
        dev_rate, _, selected, scale = max(options)
        # Freeze the calibrated candidate before both full-budget gates.
        candidate = work/'candidate.json'
        model = json.loads(Path(selected).read_text()); model['valueScale'] = scale
        candidate.write_text(json.dumps(model, separators=(',',':')))
        learner_match = None
        replace_learner = dev_rate > .5
        if a.aligned_selection:
            result = work/'learner-validation.json'
            update('learner-validation', candidate=str(candidate), incumbent=learner)
            run(base + ['--mode','eval','--games','40','--seed',str(seed+500000),
                        '--ms','1200','--depth','9','--model',str(candidate),
                        '--opponent-model',learner,'--out',str(result)], result.with_suffix('.log'))
            learner_match = json.loads(result.read_text())
            replace_learner = learner_improves(learner_match)
        tests = []
        if dev_rate > .6 and (not a.aligned_selection or replace_learner):
            for offset, name in [(200000,'test'),(300000,'confirmation')]:
                result = work/f'{name}.json'
                update(name, candidate=str(candidate))
                run(base + ['--mode','eval','--games',str(a.games),'--seed',str(seed+offset),
                            '--ms','1200','--depth','9','--model',str(candidate),
                            '--opponent-model',champion,'--out',str(result)], work/f'{name}.log')
                tests.append(json.loads(result.read_text()))
                if not qualifies(tests[-1], minimum=a.games): break
        promoted = len(tests) == 2 and generation_passes(tests[0],tests[1], minimum=a.games)
        state['history'].append({'generation':generation,'attempt':attempt,'candidate':str(candidate),
                                  'opponent':champion,'developmentWinRate':dev_rate,
                                  'testWinRates':[m['winRate'] for m in tests], 'promoted':promoted,
                                  'learnerReplaced':replace_learner,
                                  'learnerValidationWinRate':learner_match['winRate'] if learner_match else None})
        previous_replay = Path(state['dataset'])
        state['dataset'] = str(merged)
        state['attempt'] += 1
        # Keep useful intermediate learners even below the strict champion gate.
        # This changes collection/teacher policy, never the frozen test opponent.
        if replace_learner:
            state['learner'] = str(candidate)
        if promoted:
            next_champion = root/f'generation-{generation:03}.json'
            shutil.copyfile(candidate, next_champion)
            state['champion'] = str(next_champion)
            state['learner'] = str(next_champion)
            state['generation'] += 1
            update('promoted')
        else: update('not-promoted')
        # Keep original input and small reports/models, not every historical replay copy.
        if previous_replay.parent.parent == root and previous_replay.name == 'replay.jsonl':
            previous_replay.unlink(missing_ok=True)
        fresh.unlink(missing_ok=True)
        shutil.rmtree(fresh.with_suffix('.chunks'), ignore_errors=True)
    else:
        update('two-generation-target-reached', completed=True,
               caveat='Observed >90% in two separate tests per generation, not proof of population strength. Not auto-deployed.')
except KeyboardInterrupt:
    update('stopped'); sys.exit(130)
except Exception as error:
    update('error', error=str(error)); raise
