import unittest
from selfplay_policy import collection_policy

class SelfplayTests(unittest.TestCase):
    def test_two_current_batches_then_history(self):
        base = ['node', 'bundle']
        for attempt in range(6):
            command, opponent, budget = collection_policy(base, attempt, 'current', 'old', True)
            self.assertEqual(opponent, 'old' if attempt % 3 == 2 else 'current')
            self.assertEqual(budget, dict(time_ms=200, depth=5))
            self.assertIn('--normal-mix', command)
            self.assertEqual(command[command.index('--normal-mix')+1], 'false')
        self.assertEqual(base, ['node','bundle'])

    def test_legacy_collection_unchanged(self):
        self.assertEqual(collection_policy(['node'], 0, 'current', 'old'), (['node'], 'old', {}))
