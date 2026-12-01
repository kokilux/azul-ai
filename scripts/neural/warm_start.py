"""Load a compatible score-value network without changing its function."""
import numpy as np


def warm_parameters(model, sizes, residual):
    if len(model['mean']) != sizes[0] or bool(model.get('residualScoreDifference')) != residual:
        raise ValueError('Warm-start feature/residual schema mismatch')
    weights = [np.array(layer['weights'], dtype=np.float32).T.copy() for layer in model['layers']]
    biases = [np.array(layer['bias'], dtype=np.float32).reshape(1, -1).copy() for layer in model['layers']]
    if len(weights) != len(sizes)-1 or any(w.shape != (i,j) or b.shape != (1,j)
            for w,b,i,j in zip(weights,biases,sizes[:-1],sizes[1:])):
        raise ValueError('Warm-start architecture mismatch')
    # Training predicts points/20; export folds this factor back in.
    weights[-1] /= 20
    biases[-1] /= 20
    return weights, biases
