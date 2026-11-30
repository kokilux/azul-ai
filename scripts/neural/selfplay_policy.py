"""Collection-only policy; never changes evaluation opponents or budgets."""

def collection_policy(base, attempt, learner, historical, adaptive=False):
    if not adaptive:
        return list(base), historical, {}
    opponent = historical if attempt % 3 == 2 else learner
    return (list(base) + ['--normal-mix', 'false', '--exploration', '0.04'],
            opponent, dict(time_ms=200, depth=5))
