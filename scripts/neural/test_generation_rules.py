import unittest
from generation_rules import qualifies, generation_passes

class PromotionTests(unittest.TestCase):
    def result(self, seed=1000, wins=91):
        return dict(games=100, wins=wins, losses=100-wins, draws=0,
                    meanScoreDifference=20, startSeed=seed,
                    modelHash='candidate', opponentHash='frozen-champion',
                    timeMs=1200, maxDepth=9, scale=.25, blend=1,
                    enhanced=True, opponentEnhanced=True, engineHash='engine')

    def test_strict_threshold_and_complete_test(self):
        self.assertFalse(qualifies(self.result(wins=90)))
        self.assertTrue(qualifies(self.result(wins=91)))
        incomplete = self.result(); incomplete['games'] = 99
        self.assertFalse(qualifies(incomplete))
        negative = self.result(); negative['meanScoreDifference'] = -1
        self.assertFalse(qualifies(negative))

    def test_rejects_invalid_counts_and_nonfinite_metrics(self):
        self.assertFalse(qualifies(dict(games=0), minimum=0))
        self.assertFalse(qualifies(self.result(), target=float('nan')))
        for changes in [dict(wins=True), dict(meanScoreDifference=float('inf')),
                        dict(meanScoreDifference=float('nan'))]:
            self.assertFalse(qualifies({**self.result(), **changes}))

    def test_two_disjoint_tests_same_frozen_models(self):
        self.assertTrue(generation_passes(self.result(), self.result(seed=2000)))
        self.assertFalse(generation_passes(self.result(), self.result(seed=1001)))
        different = self.result(seed=2000); different['opponentHash'] = 'other'
        self.assertFalse(generation_passes(self.result(), different))
        different = self.result(seed=2000); different['modelHash'] = 'other'
        self.assertFalse(generation_passes(self.result(), different))
        different = self.result(seed=2000); different['timeMs'] = 10
        self.assertFalse(generation_passes(self.result(), different))


class ReplayTests(unittest.TestCase):
    def test_keeps_whole_latest_seed_pairs(self):
        import tempfile
        import json
        from pathlib import Path
        from replay import merge_recent
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            first, second, out = [folder/name for name in ['a','b','out']]
            first.write_text(''.join(json.dumps({'seed': s, 'seat': i})+'\n' for s in [1,2] for i in [0,1]))
            second.write_text(''.join(json.dumps({'seed': 3, 'seat': i})+'\n' for i in [0,1]))
            merge_recent([first,second],out,2)
            rows = [json.loads(line) for line in out.read_text().splitlines()]
            self.assertEqual([row['seed'] for row in rows],[2,2,3,3])

if __name__ == '__main__': unittest.main()
