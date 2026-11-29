"""Bounded replay retaining complete seeded game pairs, never position-level splits."""
import json
from collections import OrderedDict

def merge_recent(sources, destination, maximum_pairs=2000):
    seeds = OrderedDict()
    for path in sources:
        with open(path) as source:
            for line in source:
                seed = json.loads(line)['seed']
                seeds.pop(seed, None); seeds[seed] = None
    keep = set(list(seeds)[-maximum_pairs:])
    with open(destination, 'w') as output:
        for path in sources:
            with open(path) as source:
                for line in source:
                    if json.loads(line)['seed'] in keep: output.write(line)
