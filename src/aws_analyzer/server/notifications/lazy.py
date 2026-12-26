"""
A server's one NotificationCenter, made the first time anything is told or asked: only then is it known which region
the server reads, which says whose notifications in the file these are.
"""

from __future__ import annotations

import threading
from typing import Any

from ..watch.store import watch_place, watches_path
from .center import NotificationCenter, notifications_path


class LazyCenter:
    """
    Calling it gives the centre of the profile and region in `settings` (the runner's Settings), another one once those
    changed: a server that wasn't signed in may be given another profile, whose notifications are its own.
    """

    def __init__(self, settings: Any) -> None:
        self._settings = settings
        self._making = threading.Lock()
        self._center: NotificationCenter | None = None

    def __call__(self) -> NotificationCenter:
        place = watch_place(self._settings)
        with self._making:
            if self._center is None or self._center.place != place:
                self._center = NotificationCenter(notifications_path(watches_path()), place)
            return self._center
