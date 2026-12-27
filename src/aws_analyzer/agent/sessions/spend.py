"""
What the day's questions cost, every session's together, so many agents at once can't spend more than one was meant to.
It counts from when the board was made: what an earlier run of the server spent isn't known.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import TYPE_CHECKING, Callable

from ..._kit.fmt import _in_zone, _utcnow, human_money
from .models import DayLimitReached, SessionLimits

if TYPE_CHECKING:
    from ..answers import AgentAnswer


@dataclass(frozen=True)
class DaySpend:
    """
    What questions cost: dollars (the model's and AWS's), and the tokens of answers whose model has no known price.
    """

    usd: float = 0.0
    unpriced_tokens: int = 0

    def __add__(self, other: DaySpend) -> DaySpend:
        return DaySpend(self.usd + other.usd, self.unpriced_tokens + other.unpriced_tokens)


def spend_of(answer: AgentAnswer) -> DaySpend:
    """
    What one answer has cost so far.
    """
    unpriced = answer.input_tokens + answer.output_tokens if answer.cost is None else 0
    return DaySpend((answer.cost or 0.0) + answer.aws_cost, unpriced)


def today() -> date:
    """
    Today in the time zone reports show times in.
    """
    return _in_zone(_utcnow()).date()


class DayBook:
    """
    The day's spend. An answer that paused and went on is counted once, at what it cost in the end: `note` takes the
    same key again and replaces what it had. Not locked: the board calls it under its own lock.
    """

    def __init__(self, day: Callable[[], date] = today):
        self._day = day
        self._noted: dict[str, DaySpend] = {}
        self._on = day()

    def _turn_page(self) -> None:
        if self._day() != self._on:
            self._on = self._day()
            self._noted.clear()

    def note(self, key: str, answer: AgentAnswer) -> None:
        """
        Counts an answer, known by `key`.
        """
        self._turn_page()
        self._noted[key] = spend_of(answer)

    @property
    def spent(self) -> DaySpend:
        """
        What today's questions cost so far.
        """
        self._turn_page()
        return sum(self._noted.values(), DaySpend())

    def check(self, limits: SessionLimits) -> None:
        """
        DayLimitReached when nothing more may be asked today.
        """
        spent = self.spent
        if spent.usd >= limits.usd_per_day:
            raise DayLimitReached(f"Today's questions have cost {human_money(spent.usd)}, and the limit is "
                                  f"{human_money(limits.usd_per_day)} a day: raise it to ask more, or go on tomorrow.")
        if spent.unpriced_tokens >= limits.tokens_per_day:
            raise DayLimitReached(f"Today's questions have used {spent.unpriced_tokens:,} tokens of a model whose price "
                                  f"isn't known, and the limit is {limits.tokens_per_day:,} a day: go on tomorrow, or "
                                  "restart the server.")
