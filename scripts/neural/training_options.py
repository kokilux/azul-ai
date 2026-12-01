"""Choose compatible fine-tuning without importing the training CLI."""
import json
from pathlib import Path


def fine_tune_arguments(learner, width, enabled, candidate_uses_teacher):
    if not enabled or not candidate_uses_teacher:
        return []
    model = json.loads(Path(learner).read_text())
    sizes = [235, width, max(16, width//2), 1]
    if (model.get('featureSchema') != 'azul-relative-235-v2'
            or model.get('residualScoreDifference') is not True
            or len(model.get('mean', [])) != sizes[0]
            or len(model.get('layers', [])) != 3):
        return []
    for layer, inputs, outputs in zip(model['layers'], sizes[:-1], sizes[1:]):
        if (len(layer.get('bias', [])) != outputs
                or len(layer.get('weights', [])) != outputs
                or any(len(row) != inputs for row in layer['weights'])):
            return []
    return ['--warm-start', str(learner), '--lr', '0.0001']
