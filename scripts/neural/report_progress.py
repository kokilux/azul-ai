"""Expose checkpoint progress through a small Actions annotation and summary."""
import json
import os
from pathlib import Path
import sys


def progress(root):
    root=Path(root); path=root/'run'/'status.json'
    state=json.loads(path.read_text()) if path.exists() else {}
    result={key:state.get(key) for key in ['phase','generation','attempt','completed','completedCollectionGames']}
    result['phase']=state.get('phase','bootstrap')
    history=state.get('history',[])
    if history:
        result['lastAttempt']={k:history[-1].get(k) for k in ['generation','attempt','developmentWinRate','testWinRates','promoted']}
    active=Path(state.get('activeDirectory',str(root/'run'/'pending')))
    if not active.exists(): active=root/'run'/active.name
    for name in ['test','confirmation']:
        path=active/f'{name}.json'
        if path.exists():
            try:
                metrics=json.loads(path.read_text())
                result[name]={k:metrics.get(k) for k in ['games','wins','losses','draws','winRate']}
            except ValueError: result[name]={'partialReport':True}
    return result


if __name__=='__main__':
    result=progress(sys.argv[1] if len(sys.argv)>1 else '.experiments/cloud')
    compact=json.dumps(result,separators=(',',':'))
    print('::notice title=Neural training progress::'+compact.replace('%','%25').replace('\r','%0D').replace('\n','%0A'))
    if os.getenv('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as out:
            out.write('## Neural training checkpoint\n```json\n'+json.dumps(result,indent=2)+'\n```\n')
