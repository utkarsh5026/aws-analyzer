"""
The S3 page's plans, as data: GET /api/s3/share?uri=&seconds= (a share link and how long it really works), GET
/api/s3/buckets/<bucket>/restore?prefix=&days= (the archive restore planner), GET .../restore/script?prefix=&tier=&days=
(the script that restores them, as text for the page to save), GET .../empty (the empty-bucket planner) and GET
/api/s3/why403?uri=&action=&principal= (why S3 refuses a request). Each reads through the runner's S3Analyzer and
changes nothing: restores, deletes and rules are commands for the user to run.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from starlette.concurrency import run_in_threadpool

from ..s3.analysis.access import ACTIONS, AccessCheck, AccessReport, short_name
from ..s3.analysis.emptying import EmptyPlan
from ..s3.analysis.restore import (
    RESTORED,
    RESTORING,
    TIERS,
    RestorePlan,
    restore_command,
    restore_findings,
    restore_script,
    restore_rank,
)
from ..s3.analyzer.plans import SharedLink
from ..s3.helpers import parse_s3_uri, s3_uri
from ..s3.models import ObjectInfo
from ..s3.prices import RESTORE_PRICES_READ, S3_PRICES
from .page_parts import PageFinding, page_findings, page_json
from .runner import ReportRunner
from .s3_files import refusal

SERVICE = "s3"
MOST_STATES_SHOWN = 100
DAYS_KEPT_MOST = 365


@dataclass
class SharePage:
    """
    A share link as the file panel shows it: the link, the time it really works and why, and the other lengths.
    """

    uri: str
    url: str
    asked_seconds: int
    seconds: int
    ends_at: datetime
    credentials_end: datetime | None
    is_temporary: bool
    is_cut_short: bool
    why_shorter: str
    picks: list[dict[str, Any]]
    command: str


@dataclass
class RestoreTierPage:
    """
    One retrieval speed on the planner: its price in parts, its wait, and the command for one file.
    """

    tier: str
    wait: str
    retrieval_usd: float
    requests_usd: float
    copy_usd: float
    total_usd: float
    available: bool
    why_not: str
    sample_command: str


@dataclass
class RestoreStatePage:
    """
    One archived file's state: 'archived', 'restoring' or 'restored' until when.
    """

    key: str
    state: str
    until: datetime | None


@dataclass
class RestorePage:
    """
    The archive restore planner for one folder.
    """

    uri: str
    days: int
    files: int
    size: int
    other_files: int
    scanned: int
    cut_short: bool
    classes: list[dict[str, Any]]
    tiers: list[RestoreTierPage]
    cheapest: str
    restored: int
    restoring: int
    states_checked: int
    states: list[RestoreStatePage]
    findings: list[PageFinding]
    standard_price: float
    prices_read: str


@dataclass
class ScriptPage:
    """
    A script for the page to save: its file name and its text.
    """

    name: str
    text: str


@dataclass
class EmptyPage:
    """
    The empty-bucket planner: the plan, its request count and cost, and its checks as findings.
    """

    plan: EmptyPlan
    list_requests: int
    list_cost_usd: float
    checks: list[PageFinding] = field(default_factory=list)


@dataclass
class AccessPage:
    """
    Why S3 refused a request: the verdict, the cause's step, and the six checks.
    """

    uri: str
    action: str
    action_words: str
    principal: str
    principal_name: str
    caller: str | None
    is_allowed: bool
    verdict: str
    cause: int | None
    checks: list[AccessCheck]
    errors: dict[str, str]


def share_page(link: SharedLink) -> SharePage:
    """
    A SharedLink as the page gets it.
    """
    lifetime = link.lifetime
    picks = [{"label": pick.label, "asked_seconds": pick.asked_seconds, "seconds": pick.seconds} for pick in link.picks]
    return SharePage(
        uri=link.uri,
        url=link.url,
        asked_seconds=lifetime.asked_seconds,
        seconds=lifetime.seconds,
        ends_at=lifetime.ends_at,
        credentials_end=lifetime.credentials_end,
        is_temporary=lifetime.is_temporary,
        is_cut_short=lifetime.is_cut_short,
        why_shorter=lifetime.why_shorter,
        picks=picks,
        command=link.command,
    )


def _sample(plan: RestorePlan, tier: str) -> str:
    bucket, prefix = parse_s3_uri(plan.uri)
    example = ObjectInfo(bucket, f"{prefix}<file>", 0, datetime.now())
    return restore_command(example, tier=tier, days=plan.days)


def restore_page(plan: RestorePlan, prices: dict[str, float]) -> RestorePage:
    """
    A RestorePlan as the page gets it: each speed priced in parts, the states restored first.
    """
    tiers = [
        RestoreTierPage(
            tier=option.tier,
            wait=option.wait,
            retrieval_usd=option.retrieval_usd,
            requests_usd=option.requests_usd,
            copy_usd=option.copy_usd,
            total_usd=option.total_usd,
            available=option.available,
            why_not=option.why_not,
            sample_command=_sample(plan, option.tier),
        )
        for option in plan.options
    ]
    ordered = sorted(plan.states.items(), key=lambda item: (restore_rank(item[1]), item[0]))
    states = [RestoreStatePage(key, state.state, state.until) for key, state in ordered[:MOST_STATES_SHOWN]]
    cheapest = plan.cheapest
    return RestorePage(
        uri=plan.uri,
        days=plan.days,
        files=plan.files,
        size=plan.size,
        other_files=plan.other_files,
        scanned=plan.scanned,
        cut_short=plan.cut_short,
        classes=[{"storage_class": each.storage_class, "files": each.files, "size": each.size} for each in plan.classes],
        tiers=tiers,
        cheapest=cheapest.tier if cheapest else "",
        restored=plan.count(RESTORED),
        restoring=plan.count(RESTORING),
        states_checked=plan.states_checked,
        states=states,
        findings=page_findings(restore_findings(plan)),
        standard_price=prices.get("STANDARD", S3_PRICES["STANDARD"]),
        prices_read=RESTORE_PRICES_READ,
    )


def access_page(report: AccessReport) -> AccessPage:
    """
    An AccessReport as the page gets it.
    """
    facts = report.facts
    return AccessPage(
        uri=s3_uri(facts.bucket, facts.key),
        action=facts.action,
        action_words=ACTIONS.get(facts.action, facts.action),
        principal=facts.principal,
        principal_name=short_name(facts.principal),
        caller=facts.caller,
        is_allowed=report.is_allowed,
        verdict=report.verdict,
        cause=report.cause,
        checks=report.checks,
        errors=facts.errors,
    )


def _days(days: int) -> int:
    if not 1 <= days <= DAYS_KEPT_MOST:
        raise ValueError(f"days must be from 1 to {DAYS_KEPT_MOST}")
    return days


class S3Plans:
    """
    Reads the plans on the runner's S3 analyzer, so the page and the S3 commands share their clients.
    """

    def __init__(self, runner: ReportRunner):
        self.runner = runner

    def core(self) -> Any:
        return self.runner.core(SERVICE)

    def share(self, uri: str, seconds: int) -> SharePage:
        return share_page(self.core().share_link(uri, seconds=seconds))

    def restore(self, bucket: str, prefix: str, days: int) -> RestorePage:
        core = self.core()
        plan = core.restore_plan(s3_uri(bucket, prefix), days=_days(days))
        return restore_page(plan, core.prices)

    def restore_script(self, bucket: str, prefix: str, tier: str, days: int) -> ScriptPage:
        if tier not in TIERS:
            raise ValueError(f"tier must be one of {', '.join(TIERS)}")
        objects = self.core().archived_objects(s3_uri(bucket, prefix))
        name = f"restore-{bucket}-{prefix.strip('/').replace('/', '-') or 'all'}.sh"
        return ScriptPage(name, restore_script(objects, tier=tier, days=_days(days)))

    def empty(self, bucket: str) -> EmptyPage:
        plan = self.core().empty_plan(bucket)
        return EmptyPage(plan, plan.list_requests, plan.list_cost_usd, page_findings(plan.checks))

    def why403(self, uri: str, action: str, principal: str) -> AccessPage:
        return access_page(self.core().why_denied(uri, action=action, principal=principal or None))


async def _answer(read: Callable[[], Any], uri: str) -> dict[str, Any]:
    try:
        return page_json(await run_in_threadpool(read))
    except (ClientError, BotoCoreError) as exc:
        problem = refusal(exc, uri)
        raise HTTPException(status_code=problem.status, detail=str(problem)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def add_s3_plan_routes(app: FastAPI, plans: S3Plans, check_token: Callable[..., None]) -> None:
    """
    The share link, the restore planner and its script, the empty-bucket planner and Why 403 (see the module's
    docstring).
    """
    base = "/api/s3/buckets/{bucket}"

    @app.get("/api/s3/share", dependencies=[Depends(check_token)])
    async def share(uri: str, seconds: int = 3600) -> dict[str, Any]:
        return await _answer(lambda: plans.share(uri, seconds), uri)

    @app.get(f"{base}/restore", dependencies=[Depends(check_token)])
    async def restore(bucket: str, prefix: str = "", days: int = 7) -> dict[str, Any]:
        return await _answer(lambda: plans.restore(bucket, prefix, days), s3_uri(bucket, prefix))

    @app.get(f"{base}/restore/script", dependencies=[Depends(check_token)])
    async def script(bucket: str, tier: str, prefix: str = "", days: int = 7) -> dict[str, Any]:
        return await _answer(lambda: plans.restore_script(bucket, prefix, tier, days), s3_uri(bucket, prefix))

    @app.get(f"{base}/empty", dependencies=[Depends(check_token)])
    async def empty(bucket: str) -> dict[str, Any]:
        return await _answer(lambda: plans.empty(bucket), s3_uri(bucket, ""))

    @app.get("/api/s3/why403", dependencies=[Depends(check_token)])
    async def why403(uri: str, action: str = "s3:GetObject", principal: str = "") -> dict[str, Any]:
        return await _answer(lambda: plans.why403(uri, action, principal), uri)
