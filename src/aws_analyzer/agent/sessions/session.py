"""
One conversation with the agent (AgentSession), and one question of it at work (Turn).
"""

from __future__ import annotations

import secrets
import threading
from dataclasses import dataclass, field
from datetime import datetime
from typing import TYPE_CHECKING, Any, Callable, Protocol

from ..._kit.fmt import _utcnow
from .models import SessionState, can_follow

if TYPE_CHECKING:
    from ..answers import AgentAnswer

_ID_BYTES = 6


class TurnListener(Protocol):
    """
    Who follows a question: told once when it's taken (before anything else happens to it, with the board's lock held,
    so it mustn't call the board), when it starts working, and when it has ended.
    """

    def accepted(self, turn: Turn) -> None: ...

    def started(self, turn: Turn) -> None: ...

    def ended(self, turn: Turn) -> None: ...


@dataclass(eq=False)
class Turn:
    """
    A question of a session on its way to an answer. `run(view)` asks it (or goes on with it, `is_resuming`) and
    returns the AgentAnswer; `stop` ends it early. Once it has ended, `state` says how, with the `answer`, or the
    `problem` that kept it from having one.
    """

    session: AgentSession
    question: str
    run: Callable[[Any], AgentAnswer]
    listener: TurnListener
    stop: threading.Event = field(default_factory=threading.Event)
    is_resuming: bool = False
    asked_at: datetime = field(default_factory=_utcnow)
    state: SessionState = SessionState.QUEUED
    answer: AgentAnswer | None = None
    problem: str = ""


@dataclass(eq=False)
class AgentSession:
    """
    A conversation: its title, what it's about (`about`, the caller's own name for the page it was started from), its
    state, the question at work (`turn`), what the agent is doing now in a few words (`doing`), and its AgentView, made
    when its first question starts. `unanswered` is the last question when it ended without an answer, `problem` why.
    """

    title: str
    about: str = ""
    id: str = field(default_factory=lambda: secrets.token_urlsafe(_ID_BYTES))
    view: Any = None
    state: SessionState = SessionState.QUEUED
    turn: Turn | None = None
    doing: str = ""
    unanswered: str = ""
    problem: str = ""
    is_deleted: bool = False
    updated_at: datetime = field(default_factory=_utcnow)

    def move(self, state: SessionState) -> None:
        """
        Changes its state: ValueError for one that can't follow the state it's in.
        """
        if state != self.state and not can_follow(self.state, state):
            raise ValueError(f"A session can't go from {self.state} to {state}")
        self.state = state
        self.updated_at = _utcnow()

    @property
    def answers(self) -> list[AgentAnswer]:
        """
        Its answers so far, oldest first.
        """
        return list(self.view.core.history) if self.view is not None else []

    @property
    def is_waiting(self) -> bool:
        """
        Whether a big read waits for the user's choice.
        """
        return self.view is not None and bool(self.view.core.waiting)
