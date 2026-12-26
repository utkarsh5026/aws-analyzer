"""
What takes the space below a folder, for the S3 browser's Analytics: every file below it listed on many threads at
once (the s3 package's FanOutLister) and added up as the pages come (SummaryBuilder), so nothing is kept but the
totals. The same listing is counted for the looks beside it (the map, the field of files by size and age, a lifecycle
rule tried out: s3/analysis/landscape.py). POST /api/s3/space starts one as a job (s3_look_jobs.py): its events are
'progress' (files and bytes so far), then 'space' (a SpacePage) and 'done'. Stop ends the listing where it is, and what
it had read still comes back, marked, as does a folder with more than `limit` files.

It lists names, sizes, dates and storage classes (s3:ListBucket) and reads no file.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import asdict, dataclass
from datetime import datetime
from typing import Any

from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, Field

from .._kit.fmt import Stat, _utcnow
from ..s3.analysis.answers import space_answers
from ..s3.analysis.landscape import FIELD_AGES, FIELD_SIZES, LandscapeBuilder, field_verdict
from ..s3.analysis.space import cold_saving, space_checks, space_findings, space_verdict
from ..s3.analysis.summary import SummaryBuilder
from ..s3 import S3Analyzer
from ..s3.analyzer.fan_out import FanOutLister, ListedPage, ListingPlan
from ..s3.explorer.navigator import parse_location
from ..s3.models import ObjectInfo, PrefixSummary
from ..s3.prices import (
    ARCHIVE_INDEX_BYTES,
    MIN_STORAGE_DAYS,
    S3_PRICES,
    S3_TRANSITION_PRICES,
    TRANSITION_ORDER,
)
from .jobs import PROGRESS_EVERY, Job
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner
from .s3_look_jobs import CantRead, LookJobs, bucket_folder

FILES_READ_FIRST = 1_000_000
MOST_FOLDERS = 200
MOST_TYPES = 12
MOST_LARGEST = 5
MOST_PLACES = 400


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
class MapPart:
    """
    One tile of the map: a folder two levels down (`inner` '' for the files right in `outer`), what it holds, how many
    days ago its bytes changed on average, and the storage class and file type most of its bytes are.
    """

    outer: str
    inner: str
    uri: str
    files: int
    size: int
    cost_month: float
    average_days: float
    storage_class: str
    type: str


@dataclass
class ListedFile:
    """
    One file in the field or in a ranking.
    """

    key: str
    size: int
    modified: datetime
    storage_class: str


@dataclass
class FieldCell:
    """
    The files of one size band and one age band (`size_band` and `age_band` index the landscape's `sizes` and `ages`),
    with the largest of them.
    """

    size_band: int
    age_band: int
    files: int
    size: int
    cost_month: float
    largest: list[ListedFile]


@dataclass
class MonthPart:
    """
    The files last changed in one month ('2026-05').
    """

    month: str
    files: int
    size: int


@dataclass
class LifecycleRates:
    """
    What a lifecycle rule's sums need: dollars per GB-month and per 1,000 moves by class, each class's minimum days,
    the order files move down in, and an archived file's index bytes (at its class's rate, at Standard's).
    """

    storage: dict[str, float]
    moves: dict[str, float]
    minimum_days: dict[str, int]
    order: dict[str, int]
    index_bytes: list[int]


@dataclass
class Landscape:
    """
    The same listing three more ways: the map of folders two levels down, every file by size and age, and the bytes by
    age and class a lifecycle rule is worked out from. `by_age` rows are [days, class, too small to move (0 or 1),
    files, bytes, dollars a month, those dollars times their age].
    """

    places: list[MapPart]
    other_places: int
    sizes: list[str]
    ages: list[str]
    cells: list[FieldCell]
    largest: list[ListedFile]
    newest: list[ListedFile]
    oldest: list[ListedFile]
    months: list[MonthPart]
    by_age: list[list[Any]]
    field_verdict: dict[str, str]
    rates: LifecycleRates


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
    answers: list[PageAnswer]
    passing: list[str]
    landscape: Landscape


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


def _map_parts(landscape: LandscapeBuilder, uri: str) -> list[MapPart]:
    """
    The folders two levels down, those with the most bytes first, the rest of each outer folder added up in one.
    """
    ordered = sorted(landscape.places.items(), key=lambda item: -item[1].size)
    return [MapPart(outer, inner, f"{uri}{outer}{inner}", place.files, place.size, place.cost,
                    round(place.average_days, 1), _leading(place.classes), _leading(place.types))
            for (outer, inner), place in ordered[:MOST_PLACES]]


def _leading(sizes: dict[str, int]) -> str:
    return max(sizes, key=lambda name: sizes[name], default="")


def _field_cells(landscape: LandscapeBuilder) -> list[FieldCell]:
    return [FieldCell(size, age, cell.files, cell.size, cell.cost,
                      [_listed(obj) for _, _, obj in sorted(cell.largest, key=lambda kept: (-kept[0], kept[1]))])
            for (size, age), cell in sorted(landscape.cells.items())]


def _listed(obj: ObjectInfo) -> ListedFile:
    return ListedFile(obj.key, obj.size, obj.last_modified, obj.storage_class)


def _short(number: float) -> float:
    return float(f"{number:.8g}")


def _age_rows(landscape: LandscapeBuilder) -> list[list[Any]]:
    return [[days, storage_class, int(is_small), each.files, each.size, _short(each.cost), _short(each.cost_days)]
            for (days, storage_class, is_small), each in sorted(landscape.bins.items())]


def folder_landscape(landscape: LandscapeBuilder, uri: str) -> Landscape:
    """
    What the map, the field of files and the lifecycle rule are drawn from.
    """
    return Landscape(
        places=_map_parts(landscape, uri),
        other_places=max(0, len(landscape.places) - MOST_PLACES),
        sizes=[label for label, _ in FIELD_SIZES],
        ages=[label for label, _ in FIELD_AGES],
        cells=_field_cells(landscape),
        largest=[_listed(obj) for obj in landscape.largest],
        newest=[_listed(obj) for obj in landscape.newest],
        oldest=[_listed(obj) for obj in landscape.oldest],
        months=[MonthPart(month, stat.count, stat.size) for month, stat in sorted(landscape.months.items())],
        by_age=_age_rows(landscape),
        field_verdict=asdict(field_verdict(landscape)),
        rates=LifecycleRates(landscape.prices, S3_TRANSITION_PRICES, MIN_STORAGE_DAYS, TRANSITION_ORDER,
                             list(ARCHIVE_INDEX_BYTES)),
    )


def space_page(
    summary: PrefixSummary,
    landscape: LandscapeBuilder,
    *,
    prices: dict[str, float],
    has_own_prices: bool,
    is_stopped: bool,
) -> SpacePage:
    """
    A folder's summary as the page draws it. Pure: the listing has been read already.
    """
    verdict = space_verdict(summary, prices)
    cold = summary.cold_standard
    return SpacePage(
        uri=summary.uri,
        read_at=landscape.now,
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
        answers=page_answers(space_answers(summary, prices)),
        passing=space_checks(summary),
        landscape=folder_landscape(landscape, summary.uri),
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


def read_space(core: S3Analyzer, asked: SpaceAsked, job: Job) -> tuple[PrefixSummary, LandscapeBuilder]:
    """
    Every file below the folder added up (at most `limit` of them, or those read by Stop), its progress told to the job.
    """
    bucket, prefix = parse_location(asked.uri)
    now = _utcnow()
    builder = SummaryBuilder(asked.uri, top_n=MOST_LARGEST, now=now, prices=core.prices)
    landscape = LandscapeBuilder(asked.uri, now=now, prices=core.prices)
    said_at = 0.0

    def take(page: ListedPage) -> None:
        nonlocal said_at
        for listed in page.contents:
            obj = _object_of(bucket, listed)
            builder.add(obj)
            landscape.add(obj)
        at = time.monotonic()
        if at - said_at >= PROGRESS_EVERY:
            said_at = at
            job.add("progress", {"files": builder.summary.object_count, "size": builder.summary.total_size})

    plan = ListingPlan(bucket, prefix, most=asked.limit)
    fan_out = FanOutLister(core.listing_client()).run(plan, stop=job.stop, on_page=take)
    summary = builder.result()
    summary.truncated = not fan_out.complete
    return summary, landscape


class S3Space:
    """
    Reads folders' space through the runner's S3Analyzer, each a job of its own that the page follows and stops
    (GET /api/jobs doesn't list it).
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.jobs = LookJobs(runner)

    def start(self, asked: SpaceAsked) -> Job:
        """
        Starts reading a folder's space; its job, at once.
        """
        folder = asked.model_copy(update={"uri": bucket_folder(asked.uri)})
        return self.jobs.start("space", folder.uri, lambda core, job: _read_page(core, folder, job))


def _read_page(core: S3Analyzer, asked: SpaceAsked, job: Job) -> SpacePage:
    summary, landscape = read_space(core, asked, job)
    return space_page(summary, landscape, prices=core.prices, has_own_prices=core.prices != S3_PRICES,
                      is_stopped=job.stop.is_set())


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
