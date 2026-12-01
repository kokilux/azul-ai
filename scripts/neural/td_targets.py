"""Undiscounted forward-view TD(lambda), respecting acting-player perspective."""

def lambda_targets(outcomes, values, keys, players, turns, trace):
    if not 0 <= trace <= 1:
        raise ValueError('lambda must be in [0,1]')
    result = list(outcomes)
    for i in range(len(result)-2, -1, -1):
        if keys[i] != keys[i+1] or turns[i+1] != turns[i]+1:
            continue  # Terminal row or discontinuous replay: retain outcome.
        sign = 1 if players[i] == players[i+1] else -1
        result[i] = sign * ((1-trace)*values[i+1] + trace*result[i+1])
    return result
