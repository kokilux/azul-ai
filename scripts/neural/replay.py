"""Bounded replay retaining seeded game pairs; latest source owns duplicate seeds."""
import json
from collections import OrderedDict
from pathlib import Path
import os
import tempfile


def merge_recent(sources, destination, maximum_pairs=2000):
    if not isinstance(maximum_pairs, int) or isinstance(maximum_pairs, bool) or maximum_pairs < 1:
        raise ValueError('maximum_pairs must be a positive integer')
    sources = [Path(path) for path in sources]
    destination = Path(destination)
    if destination.resolve() in [path.resolve() for path in sources]:
        raise ValueError('Replay destination must differ from all sources')
    seeds = OrderedDict()
    for index, path in enumerate(sources):
        with path.open() as source:
            for line in source:
                seed = json.loads(line)['seed']
                seeds.pop(seed, None); seeds[seed] = index
    keep = set(list(seeds)[-maximum_pairs:])
    # Never destroy a previous checkpoint replay when a source is invalid or IO fails.
    fd, temporary = tempfile.mkstemp(dir=destination.parent, prefix=destination.name+'.', suffix='.tmp')
    try:
        with os.fdopen(fd, 'w') as output:
            for index, path in enumerate(sources):
                with path.open() as source:
                    for line in source:
                        seed = json.loads(line)['seed']
                        if seed in keep and seeds[seed] == index:
                            output.write(line)
        os.replace(temporary, destination)
    finally:
        Path(temporary).unlink(missing_ok=True)
