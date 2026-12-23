"""
The plain data Watch speaks: a thing found in the account, the numbers read about it, what they say (a Reading), and
the wall the page draws. No AWS call and no service's name.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

CHART_MINUTES = 60
MINUTE = timedelta(minutes=1)

BAD = "bad"
WARN = "warn"
OK = "ok"
QUIET = "quiet"
READING = "reading"
UNREAD = "unread"


@dataclass(frozen=True)
class Watch:
    """
    One thing someone watches, as it's kept: its kind ('function') and its name as the page writes it (a name, or an
    ARN from a list of every region).
    """

    kind: str
    name: str

    @property
    def id(self) -> str:
        return f"{self.kind}|{self.name}"


@dataclass(frozen=True)
class Metric:
    """
    One CloudWatch metric read a minute at a time: the key the judgement finds it by, where CloudWatch keeps it, and
    which statistic of each minute ('Sum', 'Maximum', 'Average'). `label` and `unit` are for a kind that writes no
    judgement of its own, to say the number with.
    """

    key: str
    namespace: str
    name: str
    dimensions: Mapping[str, str]
    stat: str = "Sum"
    label: str = ""
    unit: str = ""


@dataclass(frozen=True)
class Found:
    """
    A watched thing as AWS knows it: the name to show, its region, and what the kind keeps about it for its own reads
    and judgement (a Function, a Queue).
    """

    name: str
    region: str
    thing: Any = None


@dataclass
class Seen:
    """
    Everything known about a thing when it's judged: when, its metrics over the last CHART_MINUTES (a value a minute,
    oldest first, None for a minute CloudWatch has nothing for), what each look between them saw (`looks`, oldest
    first: when, and what the kind's look() returned) and what digging into its failure found (`cause`).
    """

    found: Found
    now: datetime
    series: dict[str, list[float | None]] = field(default_factory=dict)
    looks: list[tuple[datetime, Any]] = field(default_factory=list)
    cause: Any = None

    def values(self, key: str, minutes: int = CHART_MINUTES) -> list[float]:
        """
        A metric's last `minutes` minutes, a missing one as 0.
        """
        return [value or 0.0 for value in self.series.get(key, [])[-minutes:]]

    def total(self, key: str, minutes: int = CHART_MINUTES) -> float:
        """
        A metric's sum over its last `minutes` minutes.
        """
        return sum(self.values(key, minutes))

    def last(self, key: str) -> float | None:
        """
        A metric's newest value there is, None when the hour holds none.
        """
        known = [value for value in self.series.get(key, []) if value is not None]
        return known[-1] if known else None


@dataclass(frozen=True)
class Link:
    """
    Where a tile's button goes: its words and the page's address.
    """

    label: str
    href: str


@dataclass(frozen=True)
class Chart:
    """
    A tile's small chart, a value a minute, oldest first: 'bars' (with the bad part of each in red) or a 'line', and
    what it counts in words.
    """

    shape: str
    values: list[float | None]
    label: str
    bad: list[float] = field(default_factory=list)


@dataclass(frozen=True)
class Reading:
    """
    What a thing's numbers say now: its state ('bad', 'warn', 'ok', 'quiet'), the few words that lead its tile
    ('Failing: 4 of the last 20 calls'), a line under them, its chart and the buttons that lead to the answer.
    """

    state: str
    says: str
    more: str = ""
    chart: Chart | None = None
    links: list[Link] = field(default_factory=list)


@dataclass(frozen=True)
class Tile:
    """
    One watched thing as the wall draws it.
    """

    id: str
    kind: str
    name: str
    shown: str
    service: str
    title: str
    region: str
    href: str
    reading: Reading
    since: datetime | None = None
    read_at: datetime | None = None


@dataclass(frozen=True)
class Event:
    """
    Something that started failing ('started') or came back ('recovered'), told once.
    """

    what: str
    tile_id: str
    shown: str
    service: str
    says: str
    more: str
    at: datetime


@dataclass(frozen=True)
class KindOffered:
    """
    A kind of thing the page can offer to watch: whose names it searches (`service`, and `kind` among its resources),
    what it's called, and the page addresses that show one ('lambda_functions/@function').
    """

    kind: str
    service: str
    title: str
    pages: list[str]


@dataclass(frozen=True)
class Wall:
    """
    Everything on the wall: a tile per thing in the order they were added, what started and recovered lately, what
    can be watched, how many things at most, what watching costs for COST_HOURS hours, and why the last read of
    CloudWatch failed ('' when it didn't).
    """

    tiles: list[Tile]
    events: list[Event]
    kinds: list[KindOffered]
    most: int
    cost: float
    cost_hours: int
    read_at: datetime | None = None
    problem: str = ""
