"""
SessionBoard: every session there is, and the questions they work on. At most `limits.at_once` work side by side, each
on a thread of its own; the rest wait in the order they were asked. A session that needs the user's choice isn't
working, so it gives its place back.
"""

from __future__ import annotations

import logging
import threading
import traceback
from collections import deque
from dataclasses import replace
from typing import Any, Callable

from ..._kit.errors import _Hint
from ..chats import chat_title, clean_title
from .models import SessionBusy, SessionGone, SessionLimits, SessionProblem, SessionState, is_at_rest
from .session import AgentSession, Turn
from .spend import DayBook, DaySpend

log = logging.getLogger("aws_analyzer.agent")
SESSIONS_KEPT = 40


def _end_state(turn: Turn) -> SessionState:
    """
    How a question that worked ended.
    """
    answer = turn.answer
    if answer is None:
        return SessionState.FAILED
    if answer.waiting:
        return SessionState.NEEDS_YOU
    if turn.stop.is_set():
        return SessionState.STOPPED
    return SessionState.FAILED if answer.error else SessionState.DONE


class SessionBoard:
    """
    Starts, queues, limits and stops the sessions' questions. `make_view` makes the AgentView a new session answers
    with, one of its own each time (agent_beside); it's called on the question's thread, since it may read AWS. The
    newest SESSIONS_KEPT sessions are kept: past that, the oldest one that has ended goes.
    """

    def __init__(self, make_view: Callable[[], Any], limits: SessionLimits | None = None, *,
                 book: DayBook | None = None):
        self._make_view = make_view
        self.limits = limits or SessionLimits()
        self._book = book or DayBook()
        self._sessions: dict[str, AgentSession] = {}
        self._queue: deque[Turn] = deque()
        self._working: set[Turn] = set()
        self._lock = threading.Lock()

    @property
    def spent(self) -> DaySpend:
        """
        What today's questions cost so far.
        """
        with self._lock:
            return self._book.spent

    def all(self) -> list[AgentSession]:
        """
        Every session, the one that changed last first.
        """
        with self._lock:
            return sorted(self._sessions.values(), key=lambda session: session.updated_at, reverse=True)

    def get(self, session_id: str) -> AgentSession:
        """
        A session by its ID; SessionProblem when there's none.
        """
        with self._lock:
            return self._found(session_id)

    def _found(self, session_id: str) -> AgentSession:
        session = self._sessions.get(session_id)
        if session is None:
            raise SessionGone("That session is gone: it was deleted, or the server restarted.")
        return session

    def ahead_of(self, session: AgentSession) -> int:
        """
        How many questions start before a queued session's.
        """
        with self._lock:
            waiting = [turn.session for turn in self._queue]
            return waiting.index(session) if session in waiting else 0

    def new_session(self, question: str, *, about: str = "") -> AgentSession:
        """
        A session titled after its first question. It's on the board once that question is taken (submit).
        """
        return AgentSession(chat_title(question), about)

    def submit(self, turn: Turn) -> None:
        """
        Takes a question: it starts now when there's a place, else when one is free. SessionBusy while the session's
        last one is at work, DayLimitReached once the day's money is spent (going on with a question that waits for a
        choice is always allowed: its own budget holds it).
        """
        session = turn.session
        with self._lock:
            if session.is_deleted:
                raise SessionGone("That session was deleted.")
            if session.turn is not None:
                raise SessionBusy("This session is still answering: wait for it, stop it, or start another beside it.")
            if turn.is_resuming != session.is_waiting:
                raise SessionProblem("Nothing is waiting for a choice." if turn.is_resuming else
                                     "The agent is waiting for your choice on a big read: pick Go, Smaller or Skip "
                                     "first, or start another session.")
            if not turn.is_resuming:
                self._book.check(self.limits)
            self._sessions.setdefault(session.id, session)
            session.turn, session.doing, session.unanswered, session.problem = turn, "", "", ""
            session.move(SessionState.QUEUED)
            turn.listener.accepted(turn)
            self._queue.append(turn)
            self._start_next()
            self._forget_oldest()

    def _start_next(self) -> None:
        """
        Starts queued questions while there are places. Called with the lock held.
        """
        while self._queue and len(self._working) < self.limits.at_once:
            turn = self._queue.popleft()
            self._working.add(turn)
            turn.state = SessionState.WORKING
            turn.session.move(SessionState.WORKING)
            threading.Thread(target=self._work, args=(turn,), name=f"aws-analyzer-session-{turn.session.id}",
                             daemon=True).start()

    def _forget_oldest(self) -> None:
        extra = len(self._sessions) - SESSIONS_KEPT
        ended = sorted((each for each in self._sessions.values() if is_at_rest(each.state)),
                       key=lambda session: session.updated_at)
        for session in ended[:max(0, extra)]:
            del self._sessions[session.id]

    def _work(self, turn: Turn) -> None:
        """
        A question from start to end, on its own thread.
        """
        session = turn.session
        try:
            turn.listener.started(turn)
            if session.view is None:
                session.view = self._make_view()
            turn.answer = turn.run(session.view)
        except (_Hint, ImportError) as hint:
            turn.problem = str(hint)
        except Exception as exc:  # noqa: BLE001 - the board's guard: the user gets a sentence, the log the traceback
            log.error("agent question failed:\n%s", traceback.format_exc())
            turn.problem = (f"The question stopped with {type(exc).__name__}: {exc}. The details are in the terminal "
                            "running aws-analyzer serve.")
        with self._lock:
            self._working.discard(turn)
            if turn.answer is not None:
                self._book.note(f"{session.id}:{len(session.answers)}", turn.answer)
            self._end(turn, _end_state(turn))
            self._start_next()
        turn.listener.ended(turn)

    @staticmethod
    def _end(turn: Turn, state: SessionState) -> None:
        """
        Records how a question ended, on it and on its session. Called with the lock held.
        """
        session = turn.session
        turn.state = state
        session.turn, session.doing = None, ""
        session.move(state)
        if turn.answer is None:
            session.problem = turn.problem
            session.unanswered = "" if turn.is_resuming else turn.question

    def stop_turn(self, turn: Turn) -> None:
        """
        Stops a question: a queued one ends at once, one at work writes its answer from what it has read so far, and
        one that has ended stays as it is.
        """
        turn.stop.set()
        with self._lock:
            if turn not in self._queue:
                return
            self._queue.remove(turn)
            turn.problem = "" if turn.is_resuming else "Stopped before it started."
            self._end(turn, SessionState.NEEDS_YOU if turn.session.is_waiting else SessionState.STOPPED)
        turn.listener.ended(turn)

    def rename(self, session_id: str, title: str) -> AgentSession:
        """
        Gives a session a title of the user's; SessionProblem for an empty one.
        """
        try:
            cleaned = clean_title(title)
        except ValueError as exc:
            raise SessionProblem("A session's title can't be empty.") from exc
        with self._lock:
            session = self._found(session_id)
            session.title = cleaned
            return session

    def delete(self, session_id: str) -> None:
        """
        Forgets a session, stopping it first. What it spent still counts towards the day.
        """
        with self._lock:
            session = self._found(session_id)
            session.is_deleted = True
            turn = session.turn
            del self._sessions[session_id]
        if turn is not None:
            self.stop_turn(turn)

    def set_day_limit(self, usd: float) -> SessionLimits:
        """
        Changes what a day's questions may cost, in USD.
        """
        if not 0 < usd < float("inf"):
            raise SessionProblem("The day's limit is an amount of dollars above 0, such as 10.")
        with self._lock:
            self.limits = replace(self.limits, usd_per_day=usd)
            return self.limits
