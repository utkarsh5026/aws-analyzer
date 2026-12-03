"""
S3's largest, newest and oldest files as data, for the browser's own drawing of those three commands: GET
/api/s3/ranked?uri=&ranking=largest|newest|oldest&n=20 lists the folder once through the s3 package's
S3Analyzer.rank_files(), then answers the files with what the pure s3.analysis.ranking says about them (the sentence
the page leads with, the folder most of them are in, old files still in Standard and what they'd cost archived, files
that look unfinished) and the next calls worth running. It reads one listing and changes nothing.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from starlette.concurrency import run_in_threadpool

from .._kit.blockjson import _action, _prose_parts
from .._kit.render import _call
from ..s3.analysis.ranking import (
    LARGEST,
    RANKINGS,
    FolderShare,
    Ranking,
    StaleFiles,
    is_stale,
    leading_folder,
    looks_unfinished,
    monthly_cost,
    parent_folder,
    ranking_findings,
    ranking_verdict,
    stale_in_standard,
)
from ..s3.helpers import parse_s3_uri, s3_uri
from ..s3.models import ObjectInfo
from .page_parts import PageFinding, page_findings, page_json
from .runner import ReportRunner

SERVICE = "s3"
MOST_FILES = 200
STATUS_OF_CODE = {"NoSuchBucket": 404, "AccessDenied": 403, "AllAccessDisabled": 403, "InvalidBucketName": 400}


@dataclass
class RankedFile:
    """
    One file in the ranking: where it is, its size, when it last changed, its storage class, what it costs a month,
    and whether it's old enough to archive or looks unfinished.
    """

    uri: str
    key: str
    name: str
    folder: str
    size: int
    modified: datetime
    storage_class: str
    cost_month: float
    is_stale: bool
    looks_unfinished: bool


@dataclass
class ClassShare:
    """
    How many of the ranked files, and how many bytes, are in one storage class.
    """

    storage_class: str
    files: int
    size: int


@dataclass
class NextStep:
    """
    A call worth running next, why, and the action the page runs or copies.
    """

    call: str
    why: str
    action: dict[str, Any]


@dataclass
class RankedPage:
    """
    The largest, newest or oldest files under a folder, as the page draws them.
    """

    uri: str
    bucket: str
    ranking: str
    n: int
    read_at: datetime
    scanned_files: int
    scanned_bytes: int
    top_bytes: int
    top_cost_month: float
    verdict: dict[str, Any]
    files: list[RankedFile]
    classes: list[ClassShare]
    lead: FolderShare | None
    stale: dict[str, Any] | None
    findings: list[PageFinding] = field(default_factory=list)
    next: list[NextStep] = field(default_factory=list)


class CantRank(Exception):
    """
    A ranking S3 wouldn't give, in words, with the status the page gets.
    """

    def __init__(self, message: str, status: int) -> None:
        super().__init__(message)
        self.status = status


def _ranked_file(obj: ObjectInfo, now: datetime, prices: dict[str, float]) -> RankedFile:
    return RankedFile(
        uri=obj.uri,
        key=obj.key,
        name=obj.name,
        folder=parent_folder(obj.key),
        size=obj.size,
        modified=obj.last_modified,
        storage_class=obj.storage_class,
        cost_month=monthly_cost([obj], prices=prices),
        is_stale=is_stale(obj, now),
        looks_unfinished=looks_unfinished(obj),
    )


def class_shares(files: list[ObjectInfo]) -> list[ClassShare]:
    """
    The ranked files by storage class, the class holding the most bytes first.
    """
    shares: dict[str, ClassShare] = {}
    for obj in files:
        share = shares.setdefault(obj.storage_class, ClassShare(obj.storage_class, 0, 0))
        share.files += 1
        share.size += obj.size
    return sorted(shares.values(), key=lambda share: share.size, reverse=True)


def _stale_json(stale: StaleFiles | None) -> dict[str, Any] | None:
    if stale is None:
        return None
    return {"files": len(stale.files), "size": stale.size, "cost_now": stale.cost_now,
            "cost_archived": stale.cost_archived, "saving": stale.saving, "folder": stale.folder}


def _ranking_verdict_json(ranking: Ranking, now: datetime, prices: dict[str, float]) -> dict[str, Any]:
    verdict = ranking_verdict(ranking, now, prices)
    return {"kind": "verdict", "tone": verdict.tone, "headline": verdict.headline, "detail": verdict.detail,
            "headline_parts": _prose_parts(verdict.headline), "detail_parts": _prose_parts(verdict.detail)}


def next_steps(ranking: Ranking, stale: StaleFiles | None) -> list[NextStep]:
    """
    Two or three calls worth running after a ranking: a closer look at the folder most of the files are in, what a
    lifecycle rule would do to the old ones, and the first file's metadata.
    """
    bucket, _ = parse_s3_uri(ranking.uri)
    steps: list[tuple[str, str]] = []
    lead = leading_folder(ranking.files)
    if lead and lead.folder:
        steps.append((_call("summary", s3_uri(bucket, lead.folder)), "what takes the space in the folder most are in"))
    if stale:
        steps.append((_call("what_if", s3_uri(bucket, stale.folder), move_after=365, to="GLACIER_IR"),
                      "what archiving the old ones would save"))
    if ranking.files:
        first = ranking.files[0]
        steps.append((_call("head", first.uri), f"everything S3 knows about {first.name}"))
    if ranking.ranking == LARGEST:
        steps.append((_call("duplicates", ranking.uri), "whether any of them are stored twice"))
    return [NextStep(call, why, _action(call)) for call, why in steps[:3]]


def ranked_page(ranking: Ranking, now: datetime, prices: dict[str, float]) -> RankedPage:
    """
    A ranking as the page draws it. Pure: the listing has been read already.
    """
    bucket, _ = parse_s3_uri(ranking.uri)
    stale = stale_in_standard(ranking.files, now, prices)
    return RankedPage(
        uri=ranking.uri,
        bucket=bucket,
        ranking=ranking.ranking,
        n=len(ranking.files),
        read_at=now,
        scanned_files=ranking.scanned_files,
        scanned_bytes=ranking.scanned_bytes,
        top_bytes=ranking.top_bytes,
        top_cost_month=monthly_cost(ranking.files, prices=prices),
        verdict=_ranking_verdict_json(ranking, now, prices),
        files=[_ranked_file(obj, now, prices) for obj in ranking.files],
        classes=class_shares(ranking.files),
        lead=leading_folder(ranking.files),
        stale=_stale_json(stale),
        findings=page_findings(ranking_findings(ranking, now, prices)),
        next=next_steps(ranking, stale),
    )


def _refusal(exc: ClientError | BotoCoreError, uri: str) -> CantRank:
    if isinstance(exc, BotoCoreError):
        return CantRank(f"S3 couldn't be reached: {exc}", 502)
    code = str(exc.response.get("Error", {}).get("Code", ""))
    status = STATUS_OF_CODE.get(code, 502)
    if status == 404:
        return CantRank(f"There's no bucket {parse_s3_uri(uri)[0]} (names are case-sensitive).", 404)
    if status == 403:
        return CantRank(f"Your AWS role can't list {uri}: it needs s3:ListBucket on the bucket.", 403)
    return CantRank(f"S3 couldn't list {uri}: {code or exc}", status)


class S3Ranked:
    """
    Reads rankings through the runner's S3Analyzer.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner

    def ranked(self, uri: str, ranking: str, n: int) -> RankedPage:
        if ranking not in RANKINGS:
            raise ValueError(f"ranking must be one of {', '.join(RANKINGS)}, not {ranking!r}")
        if not 1 <= n <= MOST_FILES:
            raise ValueError(f"n must be from 1 to {MOST_FILES}, not {n}")
        core = self.runner.core(SERVICE)
        found = core.rank_files(uri, ranking, n)
        return ranked_page(found, datetime.now(timezone.utc), core.prices)


def add_s3_ranked_route(app: FastAPI, ranked: S3Ranked, check_token: Callable[..., None]) -> None:
    """
    GET /api/s3/ranked (see the module's docstring).
    """

    @app.get("/api/s3/ranked", dependencies=[Depends(check_token)])
    async def ranked_files(uri: str, ranking: str = LARGEST, n: int = 20) -> dict[str, Any]:
        try:
            return page_json(await run_in_threadpool(ranked.ranked, uri, ranking, n))
        except (ClientError, BotoCoreError) as exc:
            problem = _refusal(exc, uri)
            raise HTTPException(status_code=problem.status, detail=str(problem)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
