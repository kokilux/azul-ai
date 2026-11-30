import unittest
from runtime_budget import resumable_exit

class RuntimeTests(unittest.TestCase):
    def test_expected_budget_kill_resumes_but_early_kill_does_not(self):
        self.assertTrue(resumable_exit(137,16230))
        self.assertFalse(resumable_exit(137,200))
        self.assertFalse(resumable_exit(1,16230))
        self.assertTrue(resumable_exit(124,16200))
        self.assertTrue(resumable_exit(0,20))

if __name__=='__main__': unittest.main()
