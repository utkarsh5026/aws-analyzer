"""
The VPC's "Can it connect?" page as data (#/vpc/connect): GET /api/vpc/reach?source=&to= is VPCAnalyzer.reach() as a
ReachPage (the answer, the path from each subnet with what each step does, the commands that fix it, the findings),
and GET /api/vpc/sources the functions and notebooks it can start from. The vpc analyzer is imported the first time
one is asked for, so `aws_analyzer.server.app` alone loads no analyzer. Nothing here sends a packet: the path is
worked out from what EC2 describes.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from starlette.concurrency import run_in_threadpool

from .._kit.errors import _error_code, _Hint
from .page_parts import PageFinding, page_findings, page_json
from .runner import ReportRunner

SERVICE = "vpc"
_AWS_REFUSED = 502
_NOT_FOUND_CODES = ("ResourceNotFoundException", "ValidationException")


@dataclass
class PageStep:
    """
    One step of a path: what it is, the resource, 'ok', 'blocked' or 'unknown', what it does, and its fix.
    """

    kind: str
    resource: str
    verdict: str
    says: str
    fix: str = ""


@dataclass
class PagePath:
    """
    The way out of one subnet: the subnet, its name and zone, its verdict, the way it goes and its steps.
    """

    subnet_id: str
    subnet_name: str
    zone: str
    verdict: str
    via: str
    steps: list[PageStep] = field(default_factory=list)


@dataclass
class ReachPage:
    """
    reach() as the page draws it: what it starts from and where it goes, the answer ('yes', 'no', 'partly',
    'unknown') with its sentence and tone, a path per subnet, the fixes (each once), the findings, what couldn't be
    read, and the notebook call that draws the same report.
    """

    source_label: str
    source_kind: str
    vpc_id: str
    destination: str
    port: int
    answer: str
    headline: str
    detail: str
    tone: str
    paths: list[PagePath]
    fixes: list[str]
    findings: list[PageFinding]
    errors: dict[str, str]
    call: str


@dataclass
class SourcesPage:
    """
    What a connection can start from: each choice's kind, name, and how reach() names it; and the lists that
    couldn't be read.
    """

    sources: list[dict[str, str]]
    errors: dict[str, str]


def _page_path(path: Any, network_subnets: dict[str, Any]) -> PagePath:
    subnet = network_subnets.get(path.subnet_id)
    steps = [PageStep(s.kind, s.resource, s.verdict, s.says, s.fix) for s in path.steps]
    return PagePath(path.subnet_id, subnet.name if subnet else "", subnet.zone if subnet else "", path.verdict,
                    path.via, steps)


def _fixes(reach: Any) -> list[str]:
    fixes: list[str] = []
    for path in reach.paths:
        stopped = path.stopped_at
        if stopped is not None and stopped.fix and stopped.fix not in fixes:
            fixes.append(stopped.fix)
    return fixes


def reach_page(core: Any, source: str, to: str) -> ReachPage:
    """
    Whether `source` reaches `to`, read through the runner's VPC analyzer, as the page draws it.
    """
    from .._kit.render import _call
    from ..vpc.analysis.findings import reach_findings
    from ..vpc.analysis.reach import reach_summary

    reach = core.reach(source, to or "internet")
    subnets = {s.id: s for s in core.network(reach.source.vpc_id, traffic=False).subnets} if reach.source.vpc_id else {}
    summary = reach_summary(reach)
    return ReachPage(
        source_label=reach.source.label, source_kind=reach.source.kind, vpc_id=reach.source.vpc_id,
        destination=reach.destination.label, port=reach.destination.port, answer=reach.answer,
        headline=summary.headline, detail=summary.detail, tone=summary.tone,
        paths=[_page_path(p, subnets) for p in reach.paths], fixes=_fixes(reach),
        findings=page_findings(reach_findings(reach, core.prices)), errors=dict(reach.errors),
        call=f"ui.{_call('reach', source, to=to or 'internet')}")


def sources_page(core: Any) -> SourcesPage:
    choices, errors = core.sources()
    return SourcesPage([{"kind": c.kind, "name": c.name, "ref": c.ref} for c in choices], errors)


def _is_not_found(code: str) -> bool:
    return code in _NOT_FOUND_CODES or code.endswith(".NotFound")


async def _answer(read: Callable[[], Any], asked: str = "") -> dict[str, Any]:
    """
    A page as the API answers it: 404 for something that isn't there, 400 for what can't be read as asked, 502 for
    another refusal from AWS, the reason in words each time.
    """
    try:
        return page_json(await run_in_threadpool(read))
    except _Hint as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ClientError as exc:
        code = _error_code(exc)
        message = exc.response.get("Error", {}).get("Message", "")
        if _is_not_found(code):
            raise HTTPException(status_code=404, detail=f"{asked or 'It'} wasn't found in this region ({message}).") from exc
        raise HTTPException(status_code=_AWS_REFUSED, detail=f"AWS refused it ({code}): {message}".rstrip(": ")) from exc
    except BotoCoreError as exc:
        raise HTTPException(status_code=_AWS_REFUSED, detail=f"AWS couldn't be reached ({type(exc).__name__}).") from exc


def add_vpc_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    GET /api/vpc/reach?source=&to= and GET /api/vpc/sources (see the module's docstring).
    """

    @app.get(f"/api/{SERVICE}/reach", dependencies=[Depends(check_token)])
    async def reach(source: str, to: str = "internet") -> dict[str, Any]:
        return await _answer(lambda: reach_page(runner.core(SERVICE), source, to), source)

    @app.get(f"/api/{SERVICE}/sources", dependencies=[Depends(check_token)])
    async def sources() -> dict[str, Any]:
        return await _answer(lambda: sources_page(runner.core(SERVICE)))
