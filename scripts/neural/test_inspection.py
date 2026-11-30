import json
from pathlib import Path
import tempfile
import unittest
from inspect_checkpoint import inspect

class InspectionTests(unittest.TestCase):
    def test_saved_phase_and_partial_test_are_not_reported_as_completed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);work=root/'run'/'g01-attempt0007';work.mkdir(parents=True)
            state={'phase':'test','generation':1,'attempt':7,'activeDirectory':'/old/workspace/g01-attempt0007'}
            source=root/'run'/'status.json';source.write_text(json.dumps(state));before=source.read_bytes()
            metrics=dict(games=53,wins=36,losses=16,draws=1,winRate=36/53,meanScoreDifference=6.18,timeMs=1200,maxDepth=9)
            (work/'test.json').write_text(json.dumps(metrics))
            (work/'dev-broken.json').write_text('{')
            result=inspect(root)
            self.assertEqual(result['phase'],'test')
            self.assertEqual(result['test']['games'],53)
            self.assertEqual(result['attempts'][0]['fullBudgetTests'][0]['games'],53)
            self.assertEqual(source.read_bytes(),before)

if __name__=='__main__': unittest.main()
