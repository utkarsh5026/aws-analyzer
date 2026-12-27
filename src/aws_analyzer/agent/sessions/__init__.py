"""
Several conversations with the agent at once: each an AgentSession with an agent of its own (its guard, AWS clients,
budget and history), started, queued, held to a day's spending and stopped by a SessionBoard. Kept in memory; no web
package is imported here, so `aws-analyzer serve` (server/agent_sessions.py) is one front end among those it could have.

- models.py: SessionState and which state may follow which, and SessionLimits.
- twins.py: agent_beside(), another agent that answers as a given one does.
- spend.py: DayBook, what the day's questions cost, against the limits.
- session.py: AgentSession, and Turn, one question of it at work.
- board.py: SessionBoard.
"""

from __future__ import annotations

from .board import SessionBoard
from .models import DayLimitReached, SessionBusy, SessionGone, SessionLimits, SessionProblem, SessionState
from .session import AgentSession, Turn, TurnListener
from .spend import DayBook, DaySpend
from .twins import agent_beside

__all__ = ["AgentSession", "DayBook", "DayLimitReached", "DaySpend", "SessionBoard", "SessionBusy", "SessionGone",
           "SessionLimits", "SessionProblem", "SessionState", "Turn", "TurnListener", "agent_beside"]
