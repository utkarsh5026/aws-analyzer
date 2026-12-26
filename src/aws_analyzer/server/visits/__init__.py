"""
What changed in a service since you last looked at it: "since yesterday 18:40, 2 things broke and 1 cleared".

- looks.py: a Look, what one check of a service found, small enough to keep, and what makes a problem the same one on
  another day (pure);
- changes.py: two Looks compared, as Changes worst first (pure);
- memory.py: the looks kept between runs, in the history file the notebook explorers keep theirs in.

A look is taken whenever a service's attention check runs (runner.py), so nothing more is read from AWS for it.
"""

from __future__ import annotations
