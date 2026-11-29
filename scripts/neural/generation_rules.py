"""Promotion policy shared by the controller and its unit tests."""

def qualifies(metrics, target=.9, minimum=100):
    games = metrics.get('games', 0)
    wins = metrics.get('wins', 0)
    losses = metrics.get('losses', 0)
    draws = metrics.get('draws', 0)
    return (all(isinstance(n, int) and n >= 0 for n in [games,wins,losses,draws])
            and games >= minimum and wins + losses + draws == games
            and wins / games > target
            and metrics.get('meanScoreDifference', 0) > 0)


def generation_passes(first, confirmation, target=.9, minimum=100):
    """Two independent complete tests vs the SAME frozen neural champion."""
    n1, n2 = first.get('games', 0), confirmation.get('games', 0)
    seed1, seed2 = first.get('startSeed'), confirmation.get('startSeed')
    disjoint = (isinstance(seed1, int) and isinstance(seed2, int)
                and (seed1 + (n1 + 1)//2 <= seed2 or seed2 + (n2 + 1)//2 <= seed1))
    same_models = (first.get('modelHash') and first.get('opponentHash')
                   and first.get('modelHash') == confirmation.get('modelHash')
                   and first.get('opponentHash') == confirmation.get('opponentHash'))
    same_budget = (first.get('timeMs') == 1200 and first.get('maxDepth') == 9
                   and first.get('enhanced') is True and first.get('opponentEnhanced') is True
                   and bool(first.get('engineHash'))) and all(first.get(key) == confirmation.get(key) for key in
                      ['timeMs', 'maxDepth', 'scale', 'blend', 'enhanced', 'opponentEnhanced', 'engineHash'])
    return bool(disjoint and same_models and same_budget
                and qualifies(first, target, minimum) and qualifies(confirmation, target, minimum))
