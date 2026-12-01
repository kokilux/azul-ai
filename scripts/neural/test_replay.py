import json
from pathlib import Path
import tempfile
import unittest
from replay import merge_recent

class ReplayIntegrityTests(unittest.TestCase):
    def test_new_source_owns_complete_duplicate_seed(self):
        with tempfile.TemporaryDirectory() as tmp:
            a,b,out = [Path(tmp)/n for n in ['a','b','out']]
            a.write_text(''.join(json.dumps(dict(seed=s,game=g,version='old'))+'\n' for s in [1,2] for g in [0,1]))
            b.write_text(''.join(json.dumps(dict(seed=2,game=g,version='new'))+'\n' for g in [0,1]))
            merge_recent([a,b],out,1)
            rows = [json.loads(line) for line in out.read_text().splitlines()]
            self.assertEqual(len(rows),2)
            self.assertTrue(all(row['version']=='new' for row in rows))
            self.assertEqual([row['game'] for row in rows],[0,1])

    def test_invalid_source_or_in_place_output_does_not_destroy_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            source,out = [Path(tmp)/n for n in ['source','out']]
            source.write_text('invalid json'); out.write_text('preserved')
            with self.assertRaises(ValueError): merge_recent([source],out)
            self.assertEqual(out.read_text(),'preserved')
            with self.assertRaises(ValueError): merge_recent([source],source)
            self.assertEqual(source.read_text(),'invalid json')
            with self.assertRaises(ValueError): merge_recent([source],out,0)
