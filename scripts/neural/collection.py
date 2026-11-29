"""Resumable collection in paired, independently seeded chunks (no weaker search)."""
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
from pathlib import Path
import subprocess
import time


def sha(path):
    with open(path, 'rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def collect(base, out, games, seed, model, opponent, workers=2, chunk_games=20,
            time_ms=80, depth=3, progress=None):
    if workers < 1 or chunk_games < 4 or chunk_games % 4:
        raise ValueError('workers>=1 and chunk size divisible by four required')
    out = Path(out)
    directory = out.with_suffix('.chunks'); directory.mkdir(parents=True, exist_ok=True)
    expected_common = dict(protocol='isolated-environment-rng-v2', timeMs=time_ms,
                           maxDepth=depth, modelHash=sha(model), opponentHash=sha(opponent),
                           engineHash=sha(base[1]))
    # One directory per exact collection configuration. Never reuse stale games
    # after changing models, code, sampling, seed or budgets.
    manifest = directory/'manifest.json'
    config = dict(expected_common, command=base, games=games, startSeed=seed, chunkGames=chunk_games)
    if manifest.exists() and json.loads(manifest.read_text()) != config:
        raise ValueError('Collection configuration changed; choose a new chunk output')
    manifest.write_text(json.dumps(config, indent=2))
    jobs = []
    for offset in range(0, games, chunk_games):
        count = min(chunk_games, games-offset)
        path = directory/f'{offset:06}.jsonl'
        expected = dict(expected_common, games=count, startSeed=seed+offset//2)
        jobs.append((path, expected))
    completed = 0
    resumed = 0
    started = time.monotonic()

    def execute(job):
        path, expected = job
        metadata = Path(str(path)+'.meta.json')
        if path.exists() and metadata.exists():
            try:
                saved = json.loads(metadata.read_text())
                if all(saved.get(k) == v for k,v in expected.items()) and saved.get('dataSha256') == sha(path):
                    return expected['games'], True
            except (ValueError, OSError): pass
        path.unlink(missing_ok=True); metadata.unlink(missing_ok=True)
        command = base + ['--mode','collect','--games',str(expected['games']),
                          '--seed',str(expected['startSeed']),'--ms',str(time_ms),'--depth',str(depth),
                          '--model',str(model),'--opponent-model',str(opponent),'--out',str(path)]
        with path.with_suffix('.log').open('w') as log:
            subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, check=True)
        saved = json.loads(metadata.read_text())
        if not all(saved.get(k) == v for k,v in expected.items()):
            raise ValueError('Collection metadata mismatch')
        saved['dataSha256'] = sha(path)
        temporary = metadata.with_suffix('.tmp')
        temporary.write_text(json.dumps(saved)); temporary.replace(metadata)
        return expected['games'], False

    pool = ThreadPoolExecutor(max_workers=workers)
    success = False
    try:
        futures = [pool.submit(execute, job) for job in jobs]
        for future in as_completed(futures):
            count, reused = future.result(); completed += count
            if reused: resumed += count
            if progress: progress(completed, resumed, time.monotonic()-started)
        success = True
    finally:
        pool.shutdown(wait=success, cancel_futures=True)
    # Atomic aggregate; order by seed rather than worker completion order.
    temporary = out.with_suffix('.tmp')
    with temporary.open('wb') as output:
        import shutil
        for path,_ in jobs:
            with path.open('rb') as source: shutil.copyfileobj(source,output)
    temporary.replace(out)
    return dict(games=completed, resumedGames=resumed, seconds=time.monotonic()-started)
