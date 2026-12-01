import unittest
try:
    import numpy as np
    from warm_start import warm_parameters
except ImportError:
    np = None

@unittest.skipIf(np is None, 'NumPy required (training requirements)')
class WarmStartTests(unittest.TestCase):
    def model(self):
        return dict(mean=[0,0], residualScoreDifference=True,
                    layers=[dict(weights=[[1,2]], bias=[3])])

    def test_export_scaling_preserves_function(self):
        w,b = warm_parameters(self.model(), [2,1], True)
        np.testing.assert_allclose(w[0].T*20, [[1,2]])
        np.testing.assert_allclose(b[0]*20, [[3]])

    def test_rejects_incompatible_network(self):
        for sizes,residual in [([3,1],True),([2,2],True),([2,1],False)]:
            with self.assertRaises(ValueError):
                warm_parameters(self.model(), sizes, residual)
