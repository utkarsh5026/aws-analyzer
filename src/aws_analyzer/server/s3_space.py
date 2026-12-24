"""
What takes the space below a folder, for the S3 browser's Analytics: every file below it listed on many threads at
once (the s3 package's FanOutLister) and added up as the pages come (SummaryBuilder), so nothing is kept but the
totals. POST /api/s3/space starts one as a job (jobs.py), because a big bucket takes a while: its events are
'progress' (files and bytes so far), then 'space' (a SpacePage) and 'done'. Stop ends the listing where it is, and what
it had read still comes back, marked, as does a folder with more than `limit` files.

It lists names, sizes, dates and storage classes (s3:ListBucket) and reads no file.
"""

from __future__ import annotations

import logging
import time
import traceback
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, Field

from .._kit.errors import _error_code
from .._kit.fmt import Stat, _utcnow
from ..s3.analysis.space import cold_saving, space_checks, space_findings, space_verdict
from ..s3.analysis.summary import SummaryBuilder
from ..s3 import S3Analyzer
from ..s3.analyzer.fan_out import FanOutLister, ListedPage, ListingPlan
from ..s3.explorer.navigator import parse_location
from ..s3.models import ObjectInfo, PrefixSummary
from ..s3.prices import S3_PRICES
from .jobs import DONE, FAILED, PROGRESS_EVERY, STOPPED, Job
from .page_parts import PageFinding, page_findings, page_json
from .runner import ReportRunner
from .s3_browse import list_explanation, normal_uri

log = logging.getLogger("aws_analyzer.server")
SERVICE = "s3"
FILES_READ_FIRST = 1_000_000
MOST_FOLDERS = 200
MOST_TYPES = 12
MOST_LARGEST = 5


class SpaceAsked(BaseModel):
    """
    What POST /api/s3/space takes: the folder, and how many files to read at most (None: every one).
    """

    uri: str
    limit: int | None = Field(default=FILES_READ_FIRST, ge=1)


@dataclass
class SpacePart:
    """
    One part of the space: a subfolder (its `uri` what opens it), a file type, a storage class or a band of ages, with
    its files, bytes and, for a storage class S3's price is known for, its dollars a month.
    """

    name: str
    files: int
    size: int
    uri: str = ""
    cost_month: float | None = None


@dataclass
class SpaceFile:
    """
    One file worth naming: the newest, the oldest or one of the largest.
    """

    uri: str
    name: str
    size: int
    modified: datetime


@dataclass
class SpacePage:
    """
    What takes the space below a folder. `is_whole`: every file was read; `is_stopped`: the reader stopped it.
    `folders` '' is the files right in the folder, `other_folders` how many subfolders past MOST_FOLDERS are left out.
    """

    uri: str
    read_at: datetime
    files: int
    size: int
    cost_month: float
    has_own_prices: bool
    is_whole: bool
    is_stopped: bool
    seconds: float
    newest: SpaceFile | None
    oldest: SpaceFile | None
    cold: SpacePart
    cold_saving: float
    folders: list[SpacePart]
    other_folders: int
    types: list[SpacePart]
    classes: list[SpacePart]
    ages: list[SpacePart]
    largest: list[SpaceFile]
    verdict: dict[str, Any]
    findings: list[PageFinding]
    passing: list[str]


class CantRead(ValueError):
    """
    A folder whose space can't be read: no bucket was named.
    """


def _space_file(obj: ObjectInfo | None) -> SpaceFile | None:
    return SpaceFile(obj.uri, obj.name, obj.size, obj.last_modified) if obj else None


def _parts(stats: dict[str, Stat], most: int | None = None) -> list[SpacePart]:
    return [SpacePart(name, stat.count, stat.size) for name, stat in list(stats.items())[:most]]


def _folder_parts(summary: PrefixSummary) -> list[SpacePart]:
    parts = _parts(summary.by_folder, MOST_FOLDERS)
    for part in parts:
        part.uri = f"{summary.uri}{part.name}" if part.name else ""
    return parts


def _class_parts(summary: PrefixSummary) -> list[SpacePart]:
    parts = _parts(summary.by_storage_class)
    for part in parts:
        part.cost_month = summary.cost_by_storage_class.get(part.name)
    return parts


def space_page(
    summary: PrefixSummary, *, now: datetime, prices: dict[str, float], has_own_prices: bool, is_stopped: bool
) -> SpacePage:
    """
    A folder's summary as the page draws it. Pure: the listing has been read already.
    """
    verdict = space_verdict(summary, prices)
    cold = summary.cold_standard
    return SpacePage(
        uri=summary.uri,
        read_at=now,
        files=summary.object_count,
        size=summary.total_size,
        cost_month=summary.monthly_cost,
        has_own_prices=has_own_prices,
        is_whole=not summary.truncated,
        is_stopped=is_stopped,
        seconds=summary.scan_seconds,
        newest=_space_file(summary.newest),
        oldest=_space_file(summary.oldest),
        cold=SpacePart("STANDARD", cold.count, cold.size),
        cold_saving=cold_saving(summary, prices),
        folders=_folder_parts(summary),
        other_folders=max(0, len(summary.by_folder) - MOST_FOLDERS),
        types=_parts(summary.by_extension, MOST_TYPES),
        classes=_class_parts(summary),
        ages=_parts(summary.age_histogram),
        largest=[file for file in map(_space_file, summary.largest) if file],
        verdict={"tone": verdict.tone, "headline": verdict.headline, "detail": verdict.detail},
        findings=page_findings(space_findings(summary, prices)),
        passing=space_checks(summary),
    )


def _object_of(bucket: str, listed: dict[str, Any]) -> ObjectInfo:
    return ObjectInfo(
        bucket,
        listed["Key"],
        listed["Size"],
        listed["LastModified"],
        listed.get("StorageClass", "STANDARD"),
        listed.get("ETag", "").strip('"'),
    )


def read_space(core: S3Analyzer, asked: SpaceAsked, job: Job) -> PrefixSummary:
    """
    Every file below the folder added up (at most `limit` of them, or those read by Stop), its progress told to the job.
    """
    bucket, prefix = parse_location(asked.uri)
    builder = SummaryBuilder(asked.uri, top_n=MOST_LARGEST, prices=core.prices)
    said_at = 0.0

    def take(page: ListedPage) -> None:
        nonlocal said_at
        for listed in page.contents:
            builder.add(_object_of(bucket, listed))
        now = time.monotonic()
        if now - said_at >= PROGRESS_EVERY:
            said_at = now
            job.add("progress", {"files": builder.summary.object_count, "size": builder.summary.total_size})

    plan = ListingPlan(bucket, prefix, most=asked.limit)
    fan_out = FanOutLister(core.listing_client()).run(plan, stop=job.stop, on_page=take)
    summary = builder.result()
    summary.truncated = not fan_out.complete
    return summary


class S3Space:
    """
    Reads folders' space through the runner's S3Analyzer, each a job of its own that the page follows and stops
    (GET /api/jobs doesn't list it).
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner

    def start(self, asked: SpaceAsked) -> Job:
        """
        Starts reading a folder's space; its job, at once.
        """
        uri = normal_uri(asked.uri)
        if not parse_location(uri)[0]:
            raise CantRead("Open a bucket first: its space is read a bucket or a folder at a time.")
        folder = asked.model_copy(update={"uri": uri})
        job = Job(SERVICE, "space", f"space of {uri}", {"uri": uri}, shown=False)
        return self.runner.jobs.start(job, lambda started: self._run(started, folder))

    def _run(self, job: Job, asked: SpaceAsked) -> None:
        """
        The read's work, on a job's thread: what it found, or why it couldn't, then done.
        """
        state = DONE
        try:
            core = self.runner.core(SERVICE)
            summary = read_space(core, asked, job)
            is_stopped = job.stop.is_set()
            page = space_page(summary, now=_utcnow(), prices=core.prices, has_own_prices=core.prices != S3_PRICES,
                              is_stopped=is_stopped)
            job.add("space", page_json(page))
            state = STOPPED if is_stopped else DONE
        except (ClientError, BotoCoreError) as exc:
            state = FAILED
            code = _error_code(exc) if isinstance(exc, ClientError) else type(exc).__name__
            words = list_explanation(code, *parse_location(asked.uri)) or str(exc)
            job.add("note", {"text": words, "code": code, "level": "warn"})
        except Exception as exc:  # noqa: BLE001 - the server's guard: the page gets a note, the log the traceback
            state = FAILED
            log.error("Reading the space of %s failed:\n%s", asked.uri, traceback.format_exc())
            job.add("note", {"text": f"It stopped with {type(exc).__name__}: {exc}. The details are in the terminal "
                                     "running aws-analyzer serve.", "level": "warn"})
        finally:
            job.finish(state)


def add_s3_space_route(app: FastAPI, space: S3Space, check_token: Callable[..., None]) -> None:
    """
    POST /api/s3/space (see the module's docstring): the job's summary at once, 400 when no bucket is named.
    """

    @app.post("/api/s3/space", dependencies=[Depends(check_token)])
    def folder_space(asked: SpaceAsked) -> dict[str, Any]:
        try:
            return space.start(asked).summary()
        except CantRead as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
