"""Only budget-aligned forced kills are resumable; early 137/OOM stays fatal."""
import sys


def resumable_exit(status, seconds, budget=16200):
    return status in (0,124,130) or (status == 137 and seconds >= budget)


if __name__ == '__main__':
    status, seconds = map(int, sys.argv[1:3])
    if not resumable_exit(status,seconds): sys.exit(status or 1)
    print(f'Checkpoint-safe boundary: exit={status}, elapsed={seconds}s')
