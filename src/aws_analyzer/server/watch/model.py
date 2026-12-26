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
class Wait:
    """
    Something to be told about once: which of its kind's waits it is, what it's about besides the watched thing (an
    execution's ARN, else ''), what finishes "Tell me when ...", when it was asked for, and what its checks keep.
    `says` is how far it is, or how it ended once `done_at` is there.
    """

    key: str
    about: str
    label: str
    asked: datetime
    state: dict[str, Any] = field(default_factory=dict)
    says: str = ""
    is_bad: bool = False
    done_at: datetime | None = None

    @property
    def id(self) -> str:
        return f"{self.key}|{self.about}"


@dataclass(frozen=True)
class Watch:
    """
    One thing someone watches, as it's kept: its kind ('function'), its name as the page writes it (a name, or an
    ARN from a list of every region), and what to tell about it once.
    """

    kind: str
    name: str
    waits: tuple[Wait, ...] = ()

    @property
    def id(self) -> str:
        return f"{self.kind}|{self.name}"


@dataclass(frozen=True)
class Metric:
    """
    One CloudWatch metric read a minute at a time: the key the judgement finds it by, where CloudWatch keeps it, and
    which statistic of each minute ('Sum', 'Maximum', 'Average'). `label` and `unit` say the number, in its lane under
    the thing's and for a kind that writes no judgement of its own; `is_trouble` is one that should be 0.
    """

    key: str
    namespace: str
    name: str
    dimensions: Mapping[str, str]
    stat: str = "Sum"
    label: str = ""
    unit: str = ""
    is_trouble: bool = False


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
    first: when, and what the kind's look() returned) and what digging into its failure found (`cause`). The metrics'
    first minute is `series_from`.
    """

    found: Found
    now: datetime
    series: dict[str, list[float | None]] = field(default_factory=dict)
    looks: list[tuple[datetime, Any]] = field(default_factory=list)
    cause: Any = None
    series_from: datetime | None = None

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
class Began:
    """
    When a thing's trouble began. `is_older` says it was there already at the start of the hour known, so it began
    then or before.
    """

    at: datetime
    is_older: bool = False


@dataclass(frozen=True)
class Reading:
    """
    What a thing's numbers say now: its state ('bad', 'warn', 'ok', 'quiet'), the few words that lead its tile
    ('Failing: 4 of the last 20 calls'), a line under them, its chart, the buttons that lead to the answer, and when
    its trouble began where the kind knows better than the chart's minutes tell.
    """

    state: str
    says: str
    more: str = ""
    chart: Chart | None = None
    links: list[Link] = field(default_factory=list)
    began: Began | None = None


@dataclass(frozen=True)
class Number:
    """
    One of a thing's metrics as its lane unfolds to: what it counts, its unit ('ms', 's' or '' for a count), a value a
    minute on the wall's clock, and whether any of it is trouble.
    """

    label: str
    unit: str
    values: list[float | None]
    is_trouble: bool = False


@dataclass(frozen=True)
class Mark:
    """
    Something that happened to a thing within the hour: 'changed', 'started' (failing) or 'recovered', and it in words.
    """

    what: str
    at: datetime
    says: str


@dataclass(frozen=True)
class WaitShown:
    """
    A wait as the page shows it, without what its checks keep.
    """

    id: str
    key: str
    about: str
    label: str
    asked: datetime
    says: str
    is_bad: bool
    done_at: datetime | None


@dataclass(frozen=True)
class Tile:
    """
    One watched thing as the wall draws it, its chart and numbers on the wall's clock. `began` is when its trouble
    began, as far as that's known (`began_earlier`: then or before), `since` when Watch noticed it, and `log_groups`
    the log groups it writes to in the server's region, and `waits` what to tell about it once.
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
    began: datetime | None = None
    began_earlier: bool = False
    numbers: list[Number] = field(default_factory=list)
    marks: list[Mark] = field(default_factory=list)
    log_groups: list[str] = field(default_factory=list)
    waits: list[WaitShown] = field(default_factory=list)


@dataclass(frozen=True)
class Event:
    """
    Something that started failing ('started'), came back ('recovered'), or that someone waited for ('told', with the
    `wait` it was and whether it ended badly), told once. `notification` is what the notification centre keeps it as,
    '' when it keeps nothing of it.
    """

    what: str
    tile_id: str
    shown: str
    service: str
    says: str
    more: str
    at: datetime
    wait: str = ""
    is_bad: bool = False
    notification: str = ""


@dataclass(frozen=True)
class WaitOffered:
    """
    What a thing of some kind can be waited for: its key, and what finishes "Tell me when ...".
    """

    key: str
    label: str


@dataclass(frozen=True)
class KindOffered:
    """
    A kind of thing the page can offer to watch: whose names it searches (`service`, and `kind` among its resources),
    what it's called, the page addresses that show one ('lambda_functions/@function'), and what it can be waited for.
    """

    kind: str
    service: str
    title: str
    pages: list[str]
    waits: list[WaitOffered] = field(default_factory=list)


@dataclass(frozen=True)
class Story:
    """
    The line under the headline: `lead`, what matters most in it ('orders-etl went first'), and `rest` after it. Both
    '' when there's nothing to say.
    """

    lead: str = ""
    rest: str = ""


@dataclass(frozen=True)
class SetShown:
    """
    A saved set as the page lists it: its name, its things' names, whether it's the one open, and whether the wall has
    changed since.
    """

    name: str
    things: list[str]
    is_open: bool = False
    is_changed: bool = False


@dataclass(frozen=True)
class Wall:
    """
    Everything on the wall: a tile per thing in the order they were added, what started and recovered lately, what
    can be watched, how many things at most, what watching costs for COST_HOURS hours, and why the last read of
    CloudWatch failed ('' when it didn't). Every lane's minutes start at `clock`, and `story` says what went first.
    `sets` are the saved sets, and `unsaved` the names of the things that are in none and would leave with the wall.
    `notified` changes whenever the notification centre does.
    """

    tiles: list[Tile]
    events: list[Event]
    kinds: list[KindOffered]
    most: int
    cost: float
    cost_hours: int
    read_at: datetime | None = None
    problem: str = ""
    clock: datetime | None = None
    story: Story = field(default_factory=Story)
    sets: list[SetShown] = field(default_factory=list)
    unsaved: list[str] = field(default_factory=list)
    notified: str = ""
