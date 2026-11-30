import unittest
from selection import shortlist, learner_improves

class SelectionTests(unittest.TestCase):
    def metrics(self):
        return dict(games=40, wins=23, losses=17, draws=0, timeMs=1200,
                    maxDepth=9, enhanced=True, opponentEnhanced=True, meanScoreDifference=1)

    def test_conservative_complete_equal_budget_validation(self):
        self.assertTrue(learner_improves(self.metrics()))
        for changes in [dict(games=39), dict(wins=22, losses=18),
                        dict(timeMs=30), dict(maxDepth=2), dict(enhanced=False),
                        dict(opponentEnhanced=False), dict(meanScoreDifference=0),
                        dict(draws=1)]:
            self.assertFalse(learner_improves({**self.metrics(), **changes}))

    def test_shortlist_is_ranked_and_does_not_mutate(self):
        options = [(.6, 1, 'a', .1), (.7, 0, 'b', .25), (.6, 2, 'c', .5)]
        self.assertEqual([x[2] for x in shortlist(options)], ['b', 'c'])
        self.assertEqual(options[0][2], 'a')
