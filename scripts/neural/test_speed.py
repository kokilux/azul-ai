import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from collection import collect, sha
from checkpoints import argument, cached_match


class CollectionTests(unittest.TestCase):
    def test_resume_integrity_and_configuration(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            engine, model = root/'engine.js', root/'model.json'
            engine.write_text('engine'); model.write_text('{}')
            base = ['node',str(engine),'--enhanced','true','--opponent-enhanced','true']
            out = root/'data.jsonl'
            calls = []
            def backend(command, **kwargs):
                calls.append(command)
                path = Path(argument(command,'out'))
                n, seed = int(argument(command,'games')), int(argument(command,'seed'))
                path.write_text(''.join(json.dumps({'game':i,'seed':seed+i//2})+'\n' for i in range(n)))
                Path(str(path)+'.meta.json').write_text(json.dumps(dict(protocol='isolated-environment-rng-v2',
                    timeMs=80,maxDepth=3,modelHash=sha(model),opponentHash=sha(model),engineHash=sha(engine),games=n,startSeed=seed)))
            with patch('collection.subprocess.run',side_effect=backend):
                first = collect(base,out,8,100,str(model),str(model),workers=2,chunk_games=4)
                self.assertEqual(first['resumedGames'],0); self.assertEqual(len(calls),2)
                second = collect(base,out,8,100,str(model),str(model),workers=2,chunk_games=4)
                self.assertEqual(second['resumedGames'],8); self.assertEqual(len(calls),2)
                # Only a damaged shard is regenerated; completed work is preserved.
                (out.with_suffix('.chunks')/'000000.jsonl').write_text('damaged')
                third = collect(base,out,8,100,str(model),str(model),workers=2,chunk_games=4)
                self.assertEqual(third['resumedGames'],4); self.assertEqual(len(calls),3)
                rows=[json.loads(line) for line in out.read_text().splitlines()]
                self.assertEqual([r['seed'] for r in rows],[100,100,101,101,102,102,103,103])
                model.write_text('{"changed":true}')
                with self.assertRaises(ValueError): collect(base,out,8,100,str(model),str(model),chunk_games=4)


class MatchCacheTests(unittest.TestCase):
    def test_only_complete_identical_matches_are_reused(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); engine=root/'engine'; model=root/'model'; out=root/'result'
            engine.write_text('engine'); model.write_text('{"valueScale":0.25}')
            command=['node',str(engine),'--model',str(model),'--opponent-model',str(model),
                '--out',str(out),'--games','2','--seed','100','--ms','1200','--depth','9',
                '--enhanced','true','--opponent-enhanced','true']
            result=dict(games=2,wins=1,losses=1,draws=0,startSeed=100,engineHash=sha(engine),
                modelHash=sha(model),opponentHash=sha(model),timeMs=1200,maxDepth=9,scale=.25,blend=1,
                enhanced=True,opponentEnhanced=True,records=[dict(seed=100,candidateSeat=0),dict(seed=100,candidateSeat=1)])
            out.write_text(json.dumps(result));self.assertTrue(cached_match(command))
            result['games']=1;out.write_text(json.dumps(result));self.assertFalse(cached_match(command))
            result['games']=2;result['engineHash']='changed';out.write_text(json.dumps(result));self.assertFalse(cached_match(command))

if __name__=='__main__': unittest.main()
