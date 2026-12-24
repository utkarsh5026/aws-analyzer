"""
What's billing by the hour, told for the web page's Running now tab: one BilledThing per notebook, endpoint and job
(what it is, what it costs, what stops it, whether it looks forgotten and the command that stops it), the stopped
notebook instances whose disks are still billed, the totals, and the verdict.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime

from ..._kit.fmt import HOURS_PER_MONTH, _plural, _utcnow, human_money

from ..helpers import _APP_SETTINGS, _since, app_label, human_runtime
from ..models import Billable, RunningReport
from ..prices import SAGEMAKER_PRICES
from .common import TabVerdict
from .notebooks import stop_command
from .running import _forgotten, _unused_endpoint

_NAMED_MOST = 3
_NOTEBOOK_KINDS = ("notebook instance", "Studio app")
_JOB_KINDS = ("training job", "processing job")


@dataclass
class BilledThing:
    """
    One thing billing by the hour: `key` tells it apart (its ARN, else its kind and name), `title` is what people call
    it (a Studio app's space), `stops` what ends it in a few words, `note` what's worth saying about it, and
    `stop` the command that stops it with `after`, what's left once it has. `lookup` is the name a notebook's settings
    are read by, '' for anything else. `monthly` is None for a job, which ends by
    itself, and for a type whose price isn't known.
    """

    key: str
    title: str
    name: str
    kind: str
    what: str
    status: str
    instances: str
    hourly: float | None
    monthly: float | None
    since: datetime | None
    stops: str
    is_forgotten: bool
    is_this: bool
    note: str
    stop: str
    after: str
    lookup: str


@dataclass
class StoppedDisk:
    """
    A stopped notebook instance whose disk is still billed: when it stopped, the disk's size and what it costs a month.
    """

    name: str
    since: datetime | None
    volume_gb: int | None
    monthly: float
    delete: str


@dataclass
class BillingTotals:
    """
    What everything costs together: how many things run ('4 notebooks, 3 endpoints, 1 job'), an hour, a month if left
    on, the forgotten ones and the stopped notebooks' disks.
    """

    running: int
    kinds: str
    hourly: float
    monthly: float
    forgotten: int
    forgotten_hourly: float
    forgotten_monthly: float
    stopped: int
    stopped_monthly: float
    unpriced: int


@dataclass
class BillingStory:
    """
    The Running now tab: its verdict, what's running (the dearest first), the stopped disks and the totals.
    """

    verdict: TabVerdict
    running: list[BilledThing] = field(default_factory=list)
    stopped: list[StoppedDisk] = field(default_factory=list)
    totals: BillingTotals | None = None


def _title(b: Billable) -> str:
    if b.kind != "Studio app":
        return b.name
    return b.space or b.user_profile or b.name


def _what(b: Billable) -> str:
    if b.kind != "Studio app":
        return b.kind[:1].upper() + b.kind[1:]
    return f"{app_label(b.app_type)} {'space' if b.space else 'app'}"


def _stops(b: Billable, days: int) -> str:
    """
    What ends it, in a few words: 'nothing stops it', 'stops after 60 idle min', 'no requests in 7 days'.
    """
    if b.kind in _JOB_KINDS:
        return "stops when it's done"
    if b.kind == "endpoint":
        if b.serverless:
            return "billed per request"
        if b.invocations is None:
            return "traffic not known"
        return f"{b.invocations:,.0f} requests in {days} days" if b.invocations else f"no requests in {days} days"
    if b.idle == "on":
        return f"stops after {b.idle_minutes} idle min" if b.idle_minutes else "stops when idle"
    return "nothing stops it" if b.idle == "off" else "idle shutdown not known"


def _forgotten_note(b: Billable, hourly: float | None, days: int, now: datetime) -> str:
    if b.kind == "endpoint":
        return f"Nobody has called it in the last {days} days."
    seconds = _since(b.since, now) or 0
    so_far = f" It has cost about {human_money(hourly * seconds / 3600)} so far." if hourly else ""
    why = "nothing to stop it when idle"
    if b.kind == "Studio app":
        can_stop_itself = b.app_type in _APP_SETTINGS
        why = "a domain that doesn't shut idle apps down" if can_stop_itself else "no idle shutdown to turn on"
    return f"It has run for {human_runtime(seconds)} with {why}.{so_far}"


def _note(b: Billable, days: int) -> str:
    if b.this:
        return "This is the notebook this page runs on. The This machine tab has its CPU, memory and disk live."
    if b.kind in _JOB_KINDS:
        spot = " It's on spot capacity, so it costs less than the on-demand price shown." if b.spot else ""
        return f"It ends by itself.{spot}"
    if b.serverless:
        return "Serverless: it costs nothing while nobody calls it."
    if b.kind == "endpoint" and b.invocations:
        return f"It's being used: {b.invocations:,.0f} requests in the last {days} days."
    if b.idle == "on":
        return "It stops itself when it's idle, so there's nothing to do."
    if b.idle == "off":
        return "Nothing stops it when it's idle, so stop it when you're done."
    return ""


def _after(b: Billable) -> str:
    """
    What's left once it's stopped, or how to bring it back.
    """
    if b.kind == "notebook instance":
        return "Its files stay. While it's stopped you pay only for its disk."
    if b.kind == "Studio app":
        return "The files in the space stay." if b.space else "The files in the user's home folder stay."
    if b.kind == "endpoint" and b.config:
        return f"Its configuration {b.config} stays, so create-endpoint brings it back."
    return ""


def _lookup(b: Billable) -> str:
    if b.kind == "notebook instance":
        return b.name
    return f"{b.domain_id}/{b.space}" if b.kind == "Studio app" and b.space and b.domain_id else ""


def billed_thing(b: Billable, days: int, prices: dict[str, float], now: datetime) -> BilledThing:
    """
    One Billable as the page shows it.
    """
    hourly = None if not b.instances and not b.serverless else b.hourly(prices)
    is_forgotten = _forgotten(b, now) or _unused_endpoint(b, now)
    ends_itself = b.kind in _JOB_KINDS
    return BilledThing(
        key=b.arn or f"{b.kind}:{b.name}", title=_title(b), name=b.name, kind=b.kind, what=_what(b), status=b.status,
        instances=b.instance_label + (", spot" if b.spot else ""), hourly=hourly,
        monthly=None if hourly is None or ends_itself else hourly * HOURS_PER_MONTH, since=b.since,
        stops=_stops(b, days), is_forgotten=is_forgotten, is_this=b.this,
        note=_forgotten_note(b, hourly, days, now) if is_forgotten else _note(b, days),
        stop="" if b.this else stop_command(b), after="" if b.this else _after(b),
        lookup=_lookup(b))


def _kinds(report: RunningReport) -> str:
    counts = Counter("notebook" if b.kind in _NOTEBOOK_KINDS else "job" if b.kind in _JOB_KINDS else b.kind
                     for b in report.resources)
    return ", ".join(_plural(counts[kind], kind) for kind in ("notebook", "endpoint", "job") if counts[kind])


def _billing_totals(report: RunningReport, running: list[BilledThing], stopped: list[StoppedDisk]) -> BillingTotals:
    forgotten = [thing for thing in running if thing.is_forgotten]
    hourly = sum(thing.hourly or 0 for thing in running)
    wasted = sum(thing.hourly or 0 for thing in forgotten)
    return BillingTotals(
        running=len(running), kinds=_kinds(report), hourly=hourly, monthly=hourly * HOURS_PER_MONTH,
        forgotten=len(forgotten), forgotten_hourly=wasted, forgotten_monthly=wasted * HOURS_PER_MONTH,
        stopped=len(stopped), stopped_monthly=sum(disk.monthly for disk in stopped),
        unpriced=sum(thing.hourly is None for thing in running))


def _names(things: list[BilledThing]) -> str:
    names = [thing.title for thing in things]
    if len(names) > _NAMED_MOST:
        return f"{', '.join(names[:_NAMED_MOST])} and {len(names) - _NAMED_MOST} more"
    return " and ".join([", ".join(names[:-1]), names[-1]]) if len(names) > 1 else names[0]


def _billing_verdict(running: list[BilledThing], totals: BillingTotals) -> TabVerdict:
    if not running:
        disks = f"{human_money(totals.stopped_monthly)}/month in disks"
        kept = f"The disks of {_plural(totals.stopped, 'stopped notebook')} still cost {disks}"
        return TabVerdict("Nothing is billing by the hour.", kept if totals.stopped else "", "ok")
    every_hour = f"{human_money(totals.hourly)} an hour in all"
    forgotten = [thing for thing in running if thing.is_forgotten]
    if not forgotten:
        return TabVerdict(f"{totals.kinds} running, and none looks forgotten.", every_hour, "ok")
    count = len(forgotten)
    cost = f"{human_money(totals.forgotten_monthly)}/month"
    if count == 1:
        headline = f"{forgotten[0].title} costs {cost}, and nobody seems to use it."
        return TabVerdict(headline, f"{forgotten[0].what} on {forgotten[0].instances} · {every_hour}", "warn")
    detail = (f"{_names(forgotten)} · {human_money(totals.forgotten_hourly)} of the {human_money(totals.hourly)} "
              "you pay every hour")
    return TabVerdict(f"{count} things nobody seems to use are costing {cost}.", detail, "warn")


def billing_story(report: RunningReport, prices: dict[str, float] | None = None,
                  now: datetime | None = None) -> BillingStory:
    """
    running()'s report as the page tells it: what runs, the dearest first, what looks forgotten and what stopped
    notebooks still cost.
    """
    prices = SAGEMAKER_PRICES if prices is None else prices
    now = now or _utcnow()
    running = [billed_thing(b, report.days, prices, now) for b in report.resources]
    running.sort(key=lambda thing: -(thing.hourly or 0))
    gb_month = prices.get("notebook_storage", 0.0)
    stopped = [StoppedDisk(b.name, b.since, b.volume_gb, (b.volume_gb or 0) * gb_month,
                           f"aws sagemaker delete-notebook-instance --notebook-instance-name {b.name}")
               for b in report.stopped]
    stopped.sort(key=lambda disk: -disk.monthly)
    totals = _billing_totals(report, running, stopped)
    if report.errors and not running:
        return BillingStory(TabVerdict("What's running couldn't be read.", "", ""), running, stopped, totals)
    return BillingStory(_billing_verdict(running, totals), running, stopped, totals)
