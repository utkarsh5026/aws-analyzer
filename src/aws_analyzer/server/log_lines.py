"""
A log's lines for the pages that show a few of them as written (an ECS task's, a Glue run's), each with the level its
badge shows. The level is read as CloudWatch Logs' own page reads it, so one line has the same badge on every page.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime

from ..cloudwatch_logs import read_line

_SAID_BY_THE_BADGE_RE = re.compile(r"^\s*\[?(?:ERROR|WARNING|WARN|SUCCESS|INFO|DEBUG)\]?:?\s+(?=\S)")


@dataclass
class WrittenLine:
    """
    One line of a log as it was written, without the level it starts with, and how serious it is: 'error', 'warn', 'ok', 'info', 'debug', or '' when it
    says none.
    """

    at: datetime
    text: str
    level: str


def written_line(at: datetime, text: str) -> WrittenLine:
    """
    A line with its level read from what it says, and without the level's own word at its start, which its badge says.
    """
    level = read_line(text).level
    return WrittenLine(at, _SAID_BY_THE_BADGE_RE.sub("", text) if level else text, level)
