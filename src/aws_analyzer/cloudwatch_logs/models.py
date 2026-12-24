"""
What CloudWatchLogsAnalyzer returns: log groups with what they were sent each day, the lines read from them, and how
far each group's read got.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from .helpers import GroupKind, function_of, group_kind, short_name

STANDARD = "STANDARD"


@dataclass
class DayLogs:
    """
    What a log group was sent on one UTC day: its lines and their bytes.
    """

    day: datetime
    lines: float = 0.0
    bytes: float = 0.0


@dataclass
class LogGroup:
    """
    A log group: what it keeps and for how long (`retention_days` None: forever), its class, and, once CloudWatch's
    numbers are read, what it was sent each day (`daily`, oldest first, today last; None until then).
    """

    name: str
    arn: str = ""
    stored_bytes: int = 0
    retention_days: int | None = None
    created: datetime | None = None
    log_class: str = STANDARD
    daily: list[DayLogs] | None = None

    @property
    def kind(self) -> GroupKind:
        return group_kind(self.name)

    @property
    def label(self) -> str:
        return short_name(self.name)

    @property
    def function(self) -> str:
        return function_of(self.name)

    @property
    def is_readable(self) -> bool:
        """
        Whether AWS lets its lines be read one by one: only the Standard class's (FilterLogEvents refuses the others).
        """
        return self.log_class == STANDARD

    @property
    def lines(self) -> float | None:
        """
        The lines it was sent over the days read, or None when they weren't read.
        """
        return None if self.daily is None else sum(day.lines for day in self.daily)

    @property
    def bytes(self) -> float | None:
        return None if self.daily is None else sum(day.bytes for day in self.daily)


@dataclass
class GroupList:
    """
    The region's log groups; `cut_short` when there are more than were listed, and `errors` what couldn't be read
    (section -> AWS's error code).
    """

    groups: list[LogGroup]
    cut_short: bool = False
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class LogLine:
    """
    One log event: when it was written, its log group and stream, its text and CloudWatch's ID for it.
    """

    time: datetime
    group: str
    stream: str
    message: str
    id: str = ""


@dataclass
class GroupRead:
    """
    One log group's part of a search: the lines found, oldest first, the moment from which every matching line up to
    the end of the window is among them (`covered_from`, None when not even the newest minute could be read whole),
    whether older ones were left unread (`cut_short`), and AWS's error code when it couldn't be read. A group cut short
    has its errors read further back: `older_errors`, oldest first, which go back to the window's start when
    `has_every_error`.
    """

    group: str
    lines: list[LogLine] = field(default_factory=list)
    covered_from: datetime | None = None
    cut_short: bool = False
    error: str = ""
    requests: int = 0
    older_errors: list[LogLine] = field(default_factory=list)
    has_every_error: bool = False

    @property
    def errors_cut_short(self) -> bool:
        return self.cut_short and not self.has_every_error
