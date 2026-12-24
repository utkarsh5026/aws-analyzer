"""
Who got into the notebooks, told for the web page: a lane per person with each time they opened, started, stopped or
were refused (AccessLane), the totals, and the verdict.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime

from ..._kit.fmt import _plural, _utcnow, human_age

from ..models import AccessEvent, AccessReport
from .access import _addresses, _history_command, _times, is_public_ip
from .common import TabVerdict

ROOT = "Root"
MOST_LANES = 14
DAY_SECONDS = 86400


@dataclass
class AccessMoment:
    """
    One time someone opened, started or stopped a notebook, or was refused (`refused`: AWS's code).
    """

    when: datetime
    who: str
    action: str
    notebook: str
    ip: str
    refused: str
    is_root: bool


@dataclass
class AccessLane:
    """
    One person's times in the window: how often they got in and were refused, from which addresses, and each moment,
    newest first.
    """

    who: str
    is_root: bool
    sign_ins: int
    refused: int
    ips: list[str]
    moments: list[AccessMoment]


@dataclass
class AccessTotals:
    """
    The window in numbers: sign-ins, the people who got in, refusals and who was refused most, the root user's times
    and when it last got in, and the internet addresses, with how many were seen only once.
    """

    sign_ins: int
    people: int
    refused: int
    refused_who: str
    root: int
    root_last: datetime | None
    addresses: int
    addresses_once: int


@dataclass
class AccessStory:
    """
    The Who got in tab: its verdict, a lane per person (refused first), the totals and the command that lists what the
    last person refused did elsewhere ('' when nobody was).
    """

    verdict: TabVerdict
    lanes: list[AccessLane] = field(default_factory=list)
    totals: AccessTotals | None = None
    lookup_who: str = ""
    lookup: str = ""


def access_moment(event: AccessEvent) -> AccessMoment:
    """
    One event as the page shows it.
    """
    return AccessMoment(event.when, event.who, event.action, event.notebook, event.ip, event.refused,
                        event.identity_type == ROOT)


def access_lanes(events: list[AccessEvent]) -> list[AccessLane]:
    """
    A lane per person: those refused first, then the root user, then who got in most.
    """
    by_person: dict[str, list[AccessEvent]] = {}
    for event in events:
        by_person.setdefault(event.who, []).append(event)
    lanes = []
    for who, theirs in by_person.items():
        moments = sorted((access_moment(event) for event in theirs), key=lambda moment: moment.when, reverse=True)
        lanes.append(AccessLane(
            who=who, is_root=any(moment.is_root for moment in moments),
            sign_ins=sum(event.is_sign_in and not event.refused for event in theirs),
            refused=sum(bool(event.refused) for event in theirs),
            ips=list(dict.fromkeys(moment.ip for moment in moments if moment.ip)), moments=moments))
    lanes.sort(key=lambda lane: (not lane.refused, not lane.is_root, -lane.sign_ins, lane.who))
    return lanes


def _access_totals(report: AccessReport) -> AccessTotals:
    refused = Counter(event.who for event in report.refused)
    root = [event for event in report.events if event.identity_type == ROOT and not event.refused]
    ips = Counter(event.ip for event in report.sign_ins if is_public_ip(event.ip))
    return AccessTotals(
        sign_ins=len(report.sign_ins), people=len({event.who for event in report.sign_ins}),
        refused=len(report.refused),
        refused_who=refused.most_common(1)[0][0] if refused else "", root=len(root),
        root_last=max((event.when for event in root), default=None), addresses=len(ips),
        addresses_once=sum(count == 1 for count in ips.values()))


def _refused_verdict(report: AccessReport, now: datetime) -> TabVerdict:
    refused = report.refused
    last = max(refused, key=lambda event: event.when)
    people = {event.who for event in refused}
    came_from = f" from {last.ip}" if last.ip else ""
    detail = f"{last.refused}, the last {human_age(last.when, now)}{came_from}"
    if len(people) > 1:
        return TabVerdict(f"{len(people)} people tried to get in and were refused.", detail, "bad")
    is_today = all((now - event.when).total_seconds() < DAY_SECONDS for event in refused)
    lately = " in the last day" if is_today else ""
    return TabVerdict(f"{last.who} tried to get in {_times(len(refused))}{lately} and was refused.",
                      f"{detail} · nobody else was refused", "bad")


def access_verdict(report: AccessReport, totals: AccessTotals, now: datetime) -> TabVerdict:
    """
    Whether anyone got in who shouldn't: refusals first, then the root user, else who got in.
    """
    if "cloudtrail" in report.errors and not report.events:
        return TabVerdict("Who got in couldn't be read.")
    if report.refused:
        return _refused_verdict(report, now)
    if totals.root:
        return TabVerdict(f"The account's root user got into a notebook {_times(totals.root)}.",
                          f"the last {human_age(totals.root_last, now)} · sign in with an IAM role instead", "warn")
    if not report.events:
        return TabVerdict("Nobody opened a notebook in this window.")
    people = "1 person" if totals.people == 1 else f"{totals.people} people"
    return TabVerdict(f"{people} opened a notebook, and nobody was refused.",
                      f"{_plural(totals.sign_ins, 'sign-in')} from {_addresses(totals.addresses)}",
                      "ok")


def access_story(report: AccessReport, now: datetime | None = None) -> AccessStory:
    """
    access()'s report as the page tells it.
    """
    now = now or _utcnow()
    totals = _access_totals(report)
    last = max(report.refused, key=lambda event: event.when, default=None)
    return AccessStory(
        verdict=access_verdict(report, totals, now), lanes=access_lanes(report.events)[:MOST_LANES], totals=totals,
        lookup_who=last.who if last else "", lookup=_history_command(last) if last else "")
