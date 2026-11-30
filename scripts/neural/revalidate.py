"""Bounded, frozen-candidate holdout; never trains, selects, or deploys."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

CANDIDATE = '6db96213cd284a8af97c0aa57b762e7c02ba8d0eafa11656d9293dc93ead5cd3'
BASELINE = '065b6e998a8ec6408136d70747ffb2569bfae2dd25412f3bdfd9c0b7969e65dc'
SEEDS = (990000000, 991000000)


def verify(path, expected):
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f'Frozen model hash mismatch: {path}')


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('checkpoint')
    p.add_argument('--out', default='.experiments/revalidation')
    a = p.parse_args()
    candidate = Path(a.checkpoint)/'run/g01-attempt0004/candidate.json'
    baseline = Path('artifacts/neural/candidate.json')
    verify(candidate, CANDIDATE)
    verify(baseline, BASELINE)
    out = Path(a.out).resolve(); out.mkdir(parents=True, exist_ok=True)
    subprocess.run(['npx','vite','build','--ssr','scripts/neural/experiment.ts',
                    '--outDir',str(out/'bundle'),'--emptyOutDir'], check=True)
    for seed in SEEDS:
        report = out/f'holdout-{seed}.json'
        subprocess.run(['node',str(out/'bundle/experiment.js'),'--mode','eval',
            '--games','100','--seed',str(seed),'--ms','1200','--depth','9',
            '--enhanced','true','--opponent-enhanced','true','--model',str(candidate),
            '--opponent-model',str(baseline),'--out',str(report)], check=True)
        data = json.loads(report.read_text())
        assert data['games'] == 100 and data['modelHash'] == CANDIDATE and data['opponentHash'] == BASELINE
        summary = {k:data[k] for k in ['games','wins','losses','draws','winRate','meanScoreDifference','modelHash','opponentHash']}
        print('::notice title=Independent holdout::'+json.dumps(summary), flush=True)
