"""
How long a share link really works. A presigned link dies when it expires or when the credentials that signed it do,
whichever comes first: temporary credentials (a role, SSO, a notebook's execution role) last 1 to 12 hours, so asking
for 7 days silently gives far less. Pure: the credentials' end comes in as a time.
"""

from __future__ import annotations

import shlex
from dataclasses import dataclass
from datetime import datetime, timedelta

LONGEST_SECONDS = 7 * 24 * 3600
SAFETY_SECONDS = 60
QUICK_PICKS = (("15 min", 15 * 60), ("1 hour", 3600), ("12 hours", 12 * 3600), ("7 days", LONGEST_SECONDS))


@dataclass
class LinkLifetime:
    """
    What a link asked to last `asked_seconds` gets: `seconds` (0 when the credentials are about to end), when it
    stops, and why it's shorter when it is.
    """

    asked_seconds: int
    seconds: int
    ends_at: datetime
    credentials_end: datetime | None
    is_temporary: bool

    @property
    def is_cut_short(self) -> bool:
        return self.seconds < self.asked_seconds

    @property
    def why_shorter(self) -> str:
        if not self.is_cut_short:
            return ""
        if self.seconds == 0:
            return "The credentials that would sign it end within a minute: sign in again, then make the link."
        if self.asked_seconds > LONGEST_SECONDS and self.seconds == LONGEST_SECONDS:
            return "S3 links last at most 7 days."
        return (
            "It's signed with temporary credentials, and a link can't outlive the credentials that signed it, "
            "so it stops a minute before they do."
        )


@dataclass
class QuickPick:
    """
    One of the link panel's choices: its label, what was asked, and what it would really get.
    """

    label: str
    asked_seconds: int
    seconds: int


def link_lifetime(
    asked_seconds: int,
    *,
    now: datetime,
    credentials_end: datetime | None,
    is_temporary: bool,
) -> LinkLifetime:
    """
    The time a link really gets: what was asked, at most 7 days, and with temporary credentials at most until a minute
    before they end.
    """
    seconds = max(0, min(asked_seconds, LONGEST_SECONDS))
    if is_temporary and credentials_end is not None:
        left = int((credentials_end - now).total_seconds()) - SAFETY_SECONDS
        seconds = max(0, min(seconds, left))
    return LinkLifetime(
        asked_seconds=asked_seconds,
        seconds=seconds,
        ends_at=now + timedelta(seconds=seconds),
        credentials_end=credentials_end,
        is_temporary=is_temporary,
    )


def quick_picks(*, now: datetime, credentials_end: datetime | None, is_temporary: bool) -> list[QuickPick]:
    """
    The panel's choices, each with what it would really get, so a 7-day pick that gets 47 minutes says so.
    """
    picks = []
    for label, asked in QUICK_PICKS:
        lifetime = link_lifetime(asked, now=now, credentials_end=credentials_end, is_temporary=is_temporary)
        picks.append(QuickPick(label, asked, lifetime.seconds))
    return picks


def presign_command(uri: str, seconds: int) -> str:
    """
    The AWS CLI line that makes the same link from a terminal, for a profile with longer-lived keys.
    """
    return f"aws s3 presign {shlex.quote(uri)} --expires-in {seconds}"
