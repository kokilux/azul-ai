"""Hosted-runner entrypoint; generates bootstrap data without sandbox-only files."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from collection import collect

p = argparse.ArgumentParser()
p.add_argument('--out', default='.experiments/cloud')
p.add_argument('--workers', type=int, default=2)
p.add_argument('--bootstrap-games', type=int, default=1000)
a = p.parse_args()
root = Path(a.out).resolve(); root.mkdir(parents=True, exist_ok=True)
# Restore paths if a downloaded checkpoint moved to another workspace.
state_path = root/'run'/'status.json'
if state_path.exists():
    state = json.loads(state_path.read_text())
    old = str(Path(state['champion']).parent.parent)
    def relocate(value):
        if isinstance(value,str) and value.startswith(old+'/'): return str(root)+value[len(old):]
        if isinstance(value,list): return [relocate(x) for x in value]
        if isinstance(value,dict): return {k:relocate(v) for k,v in value.items()}
        return value
    for path in [state_path, *root.rglob('manifest.json')]:
        path.write_text(json.dumps(relocate(json.loads(path.read_text())),indent=2))
    if state.get('completed'):
        print('Two generation target already reached; nothing to run.'); sys.exit(0)
# With a run checkpoint, its current dataset already exists; bootstrap is only
# needed before that run starts. Never regenerate the original data on resume.
if not state_path.exists():
    bundle = root/'bootstrap-bundle'
    subprocess.run(['npx','vite','build','--ssr','scripts/neural/experiment.ts',
                    '--outDir',str(bundle),'--emptyOutDir'],check=True)
    base = ['node',str(bundle/'experiment.js'),'--enhanced','true','--opponent-enhanced','true']
    collect(base,root/'bootstrap.jsonl',a.bootstrap_games,70000000,
            'artifacts/neural/candidate.json','artifacts/neural/candidate.json',workers=a.workers,
            progress=lambda n,r,s: print(json.dumps({'phase':'bootstrap','completed':n,'reused':r,'seconds':s}),flush=True))
# exec preserves signal delivery from the workflow's soft timeout to children.
os.execv(sys.executable,[sys.executable,'scripts/neural/generations.py',
    '--initial','artifacts/neural/candidate.json','--data',str(root/'bootstrap.jsonl'),
    '--out',str(root/'run'),'--generations','2','--games','100',
    '--collect-games','1000','--epochs','60','--attempts','0','--seed','80000000','--workers',str(a.workers)])
