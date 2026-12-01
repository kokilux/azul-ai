import json
from pathlib import Path
import tempfile
import unittest
from training_options import fine_tune_arguments

class TrainingOptionsTests(unittest.TestCase):
    def test_warm_start_tracks_incumbent_architecture_not_fixed_width(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'teacher.json'
            for width in [64,128]:
                sizes = [235,width,max(16,width//2),1]
                model = dict(featureSchema='azul-relative-235-v2', residualScoreDifference=True,
                    mean=[0]*235, layers=[dict(weights=[[0]*i for _ in range(j)], bias=[0]*j)
                                           for i,j in zip(sizes[:-1],sizes[1:])])
                path.write_text(json.dumps(model))
                self.assertIn('--warm-start',fine_tune_arguments(path,width,True,True))
                self.assertEqual(fine_tune_arguments(path,192-width,True,True),[])
                self.assertEqual(fine_tune_arguments(path,width,False,True),[])
                self.assertEqual(fine_tune_arguments(path,width,True,False),[])
                model['featureSchema']='azul-relative-234-v1'
                path.write_text(json.dumps(model))
                self.assertEqual(fine_tune_arguments(path,width,True,True),[])
