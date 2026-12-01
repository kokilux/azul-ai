import unittest
from td_targets import lambda_targets

class TDTests(unittest.TestCase):
    def test_terminal_and_player_perspective(self):
        keys = [(1,0)]*3
        self.assertEqual(lambda_targets([10,-10,10], [1,2,3], keys, [0,1,0], [0,1,2], 1), [10,-10,10])
        self.assertEqual(lambda_targets([10,-10,10], [1,2,3], keys, [0,1,0], [0,1,2], 0), [-2,-3,10])

    def test_no_cross_game_or_gap_leakage(self):
        self.assertEqual(lambda_targets([5,9], [1,2], [(1,0),(1,1)], [0,0], [0,1], .8), [5,9])
        self.assertEqual(lambda_targets([5,9], [1,2], [(1,0)]*2, [0,0], [0,2], .8), [5,9])

    def test_same_player_keeps_sign(self):
        self.assertAlmostEqual(lambda_targets([5,9], [1,2], [(1,0)]*2, [0,0], [0,1], .8)[0], 7.6)
