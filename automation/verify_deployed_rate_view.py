#!/usr/bin/env python3
"""Wait briefly for our own public Pages deployment, then fail closed.

Each attempt verifies exactly the same fixed, size-limited files against the
checked-out reviewed revision. No insurer source requests, writes, logs of
file contents, or acceptance of partial/stale files occur here.
"""
import sys
import time
from verify_live_rate_bridge import ALLOWED, verify_one
from verify_live_v117 import verify_live


def verify_deployed(attempts=8, delay_seconds=15):
    if attempts < 1 or delay_seconds < 0:
        raise ValueError("Invalid deployment retry configuration")
    for attempt in range(1, attempts+1):
        try:
            for name, limit in ALLOWED.items():
                verify_one(name, limit, retries=1)
            verify_live(retries=1)
        except (OSError, ValueError):
            if attempt == attempts:
                raise ValueError("Public deployment never matched reviewed revision") from None
            print(f"Public rate view not yet verified (attempt {attempt}/{attempts}); waiting for Pages.")
            time.sleep(delay_seconds)
        else:
            print("PASS: all public rate view files match the checked-out reviewed revision.")
            return True


if __name__ == "__main__":
    try:
        verify_deployed()
    except ValueError:
        print("PUBLIC RATE VIEW INTEGRITY CHECK FAILED; no file content logged.", file=sys.stderr)
        sys.exit(1)
