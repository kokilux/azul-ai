"""Separate training-policy selection from the strict frozen-champion gate."""

def shortlist(options, limit=2):
    return sorted(options, reverse=True)[:limit]


def learner_improves(metrics, minimum=40):
    # Deliberately conservative selection heuristic, not statistical proof.
    n = metrics.get('games', 0)
    return (n == minimum
            and sum(metrics.get(k, 0) for k in ('wins', 'losses', 'draws')) == n
            and metrics.get('timeMs') == 1200 and metrics.get('maxDepth') == 9
            and metrics.get('enhanced') is True and metrics.get('opponentEnhanced') is True
            and metrics.get('wins', 0) / n > .55
            and metrics.get('meanScoreDifference', 0) > 0)
