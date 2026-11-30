"""Read-only audit of completed/partial candidate results in a saved checkpoint."""
import argparse
import json
from pathlib import Path
import statistics
from report_progress import progress


def inspect(root):
    root=Path(root)
    result=progress(root)
    attempts=[]
    for work in sorted((root/'run').glob('g*-attempt*')):
        dev=[]; tests=[]
        for path in sorted(work.glob('dev-*.json')):
            try:
                m=json.loads(path.read_text())
                dev.append(dict(candidate=path.stem,games=m['games'],wins=m['wins'],losses=m['losses'],
                    draws=m['draws'],winRate=m['winRate'],meanScoreDifference=m['meanScoreDifference'],
                    timeMs=m['timeMs'],maxDepth=m['maxDepth']))
            except (ValueError,KeyError): continue
        for name in ['test','confirmation','aligned-0','aligned-1','learner-validation']:
            path=work/f'{name}.json'
            if not path.exists(): continue
            try:
                m=json.loads(path.read_text())
                tests.append(dict(stage=name,**{k:m.get(k) for k in ['games','wins','losses','draws','winRate',
                    'meanScoreDifference','timeMs','maxDepth','modelHash','opponentHash','startSeed']}))
            except ValueError: tests.append(dict(stage=name,partialReport=True))
        if dev or tests:
            attempts.append(dict(attempt=work.name,developmentCandidates=len(dev),
                developmentMedianWinRate=statistics.median(m['winRate'] for m in dev) if dev else None,
                developmentTop=sorted(dev,key=lambda m:m['winRate'],reverse=True)[:3],fullBudgetTests=tests))
    result['attempts']=attempts
    return result


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root');p.add_argument('--source-run',default='')
    a=p.parse_args();data=inspect(a.root);data['sourceRun']=a.source_run
    text=json.dumps(data,separators=(',',':'))
    # One annotation per attempt avoids annotation-size truncation.
    header={k:v for k,v in data.items() if k!='attempts'}
    for title,part in [('Checkpoint state',header)]+[(f"Checkpoint {x['attempt']}",x) for x in data['attempts']]:
        print(f'::notice title={title}::'+json.dumps(part,separators=(',',':')).replace('%','%25').replace('\n','%0A'))
    Path('checkpoint-inspection.json').write_text(json.dumps(data,indent=2))
