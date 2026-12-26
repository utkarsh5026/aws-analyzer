"""
What a session can be doing, which state may follow which, the limits every session shares, and what is raised when a
question can't be taken.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

SESSIONS_AT_ONCE = 3
USD_PER_DAY = 10.0
TOKENS_PER_DAY = 5_000_000


class SessionProblem(LookupError):
    """
    Something a session can't do now, in words for the user.
    """


class SessionGone(SessionProblem):
    """
    There's no session with that ID.
    """


class SessionBusy(SessionProblem):
    """
    The session is still answering its last question.
    """


class DayLimitReached(SessionProblem):
    """
    The day's questions have cost as much as they may.
    """


class SessionState(StrEnum):
    """
    What a session is doing: waiting for its turn, working, waiting for the user's choice on a big read, or how its
    last question ended.
    """

    QUEUED = "queued"
    WORKING = "working"
    NEEDS_YOU = "needs_you"
    DONE = "done"
    FAILED = "failed"
    STOPPED = "stopped"


_ENDS = frozenset({SessionState.DONE, SessionState.FAILED, SessionState.STOPPED})
_AFTER: dict[SessionState, frozenset[SessionState]] = {
    SessionState.QUEUED: frozenset({SessionState.WORKING, SessionState.STOPPED, SessionState.NEEDS_YOU}),
    SessionState.WORKING: _ENDS | {SessionState.NEEDS_YOU},
    SessionState.NEEDS_YOU: frozenset({SessionState.QUEUED}),
    **{ended: frozenset({SessionState.QUEUED}) for ended in _ENDS},
}


def can_follow(now: SessionState, after: SessionState) -> bool:
    """
    Whether a session in state `now` may go to `after`.
    """
    return after in _AFTER[now]


def is_at_rest(state: SessionState) -> bool:
    """
    Whether nothing is under way and nobody is waited for: the last question has ended.
    """
    return state in _ENDS


@dataclass(frozen=True)
class SessionLimits:
    """
    What every session shares: how many work side by side, and what a day's questions may cost together. A model whose
    price isn't known can't be held to dollars, so its questions are held to `tokens_per_day` instead.
    """

    at_once: int = SESSIONS_AT_ONCE
    usd_per_day: float = USD_PER_DAY
    tokens_per_day: int = TOKENS_PER_DAY
