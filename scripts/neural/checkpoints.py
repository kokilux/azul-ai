"""Validate completed stage caches against inputs, code and exact search settings."""
import json
from pathlib import Path
from collection import sha


def argument(command, key, default=None):
    try: return command[command.index('--'+key)+1]
    except ValueError: return default


def cached_training(command):
    try:
        path = Path(argument(command,'out'))
        model = json.loads(path.read_text()); meta = model['metadata']
        return ('--turn-feature' in command and '--residual' in command
                and Path(str(path)+'.parity.json').exists()
                and meta['trainerSha256'] == sha(command[1])
                and meta['datasetSha256'] == sha(argument(command,'data'))
                and meta['teacherSha256'] == sha(argument(command,'teacher'))
                and meta['hidden'] == int(argument(command,'hidden'))
                and meta['seed'] == int(argument(command,'seed'))
                and meta['maxEpochs'] == int(argument(command,'epochs'))
                and meta['patience'] == int(argument(command,'patience','0'))
                and meta['distillationWeight'] == float(argument(command,'distill','0'))
                and meta.get('warmStartSha256') == (sha(argument(command,'warm-start')) if argument(command,'warm-start') else None)
                and meta.get('tdLambda') == (float(argument(command,'td-lambda')) if argument(command,'td-lambda') is not None else None)
                and meta['learningRate'] == float(argument(command,'lr','.001'))
                and model['featureSchema'] == 'azul-relative-235-v2'
                and model['residualScoreDifference'] is True)
    except (OSError, ValueError, KeyError, TypeError): return False


def cached_match(command):
    try:
        result = json.loads(Path(argument(command,'out')).read_text())
        n = int(argument(command,'games')); seed = int(argument(command,'seed'))
        opponent = argument(command,'opponent-model')
        model = json.loads(Path(argument(command,'model')).read_text())
        return (result['games'] == n and result['wins']+result['losses']+result['draws'] == n
                and len(result['records']) == n
                and all(r['seed'] == seed+i//2 and r['candidateSeat'] == i%2 for i,r in enumerate(result['records']))
                and result['startSeed'] == seed and result['engineHash'] == sha(command[1])
                and result['modelHash'] == sha(argument(command,'model'))
                and result['opponentHash'] == (sha(opponent) if opponent else None)
                and result['timeMs'] == float(argument(command,'ms'))
                and result['maxDepth'] == int(argument(command,'depth'))
                and result['scale'] == float(argument(command,'scale',str(model.get('valueScale',1))))
                and result['blend'] == float(argument(command,'blend','1'))
                and result['enhanced'] == (argument(command,'enhanced','false') == 'true')
                and result['opponentEnhanced'] == (bool(opponent) and argument(command,'opponent-enhanced','true') == 'true'))
    except (OSError, ValueError, KeyError, TypeError): return False
