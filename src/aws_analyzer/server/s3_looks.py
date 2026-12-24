"""
The S3 browser's Analytics but for its space (s3_space.py), as data: POST /api/s3/looks/<look> with {uri, options}
starts one look's read as a job (s3_look_jobs.py), which ends in a page of the look's name. 'duplicates' is the copies
and the folders they're in (options method='etag', reading names only, or 'hash'), 'versions' the old versions and each
file's history, 'compare' the folder beside `other`, 'inside' what's in the files (option limit), 'buckets' every
bucket by size from CloudWatch. GET /api/s3/lifecycle?uri=&move_after=&to=&delete_after= or &old_days=&old_keep=
answers a lifecycle rule ready to add: the command that puts it with the rules the bucket already has, since S3
replaces them all. Everything is read-only: what would change a bucket is a command to copy.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from .._kit.errors import _error_code
from .._kit.fmt import _utcnow
from ..s3 import S3Analyzer
from ..s3.analysis.contents import contents_verdict, file_state, kind_totals, table_shapes
from ..s3.analysis.copies import copies_verdict, folder_ties, spare_folders, why_kept
from ..s3.analysis.cost import cloudwatch_cost
from ..s3.analysis.details import FileDetails, file_details_findings
from ..s3.analysis.duplicates import duplicate_findings
from ..s3.analysis.emptying import lifecycle_command
from ..s3.analysis.lifecycle import simulate_lifecycle_objects
from ..s3.analysis.retention import (
    MOST_VERSIONS_SHOWN,
    KeyHistory,
    VersionBuilder,
    VersionStory,
    cleaning_rules,
    retention_rule,
    rule_prefix,
    versions_verdict,
)
from ..s3.analysis.space import SpaceVerdict
from ..s3.analysis.sync import copy_ways, file_differences, folder_sides, side_names, sync_verdict
from ..s3.models import BucketInfo, CompareResult, DuplicateReport, FileDetailsReport, ObjectInfo
from ..s3.explorer.navigator import parse_location
from .jobs import Job
from .page_parts import page_findings
from .runner import ReportRunner
from .s3_look_jobs import CantRead, LookJobs, Ticker, bucket_folder

MOST_GROUPS = 300
MOST_COPIES = 40
MOST_TIES = 40
MOST_DIFFERENCES = 1000
MOST_FOLDERS = 200
MOST_SHAPED = 6
MOST_COLUMNS = 60
FIRST_FILES = 200
MOST_FILES = 2000
METRIC_WORKERS = 8
HIDDEN_FACTS = ("starts_with", "text_sample")


class LookAsked(BaseModel):
    """
    What POST /api/s3/looks/<look> takes: the folder ('' only for 'buckets') and the look's options, as texts.
    """

    uri: str = ""
    options: dict[str, str] = Field(default_factory=dict)


@dataclass
class LookPage:
    """
    What every look's page has: the folder, when it was read, and the sentence it opens with.
    """

    uri: str
    read_at: datetime
    verdict: dict[str, str]
    body: dict[str, Any] = field(default_factory=dict)
    findings: list[Any] = field(default_factory=list)


def _verdict(verdict: SpaceVerdict) -> dict[str, str]:
    return {"tone": verdict.tone, "headline": verdict.headline, "detail": verdict.detail}


def _file(obj: ObjectInfo) -> dict[str, Any]:
    return {"key": obj.key, "size": obj.size, "modified": obj.last_modified, "storage_class": obj.storage_class}


def duplicates_page(report: DuplicateReport, now: datetime) -> LookPage:
    """
    The copies as the page draws them: groups, the folders tied by them, and folders that hold nothing else.
    """
    spare = spare_folders(report)
    names = {folder.folder for folder in spare}
    groups = [{"size": group.size, "cost_month": group.monthly_cost, "matched_by": group.matched_by,
               "why": why_kept(group, names), "files": [_file(obj) for obj in group.objects[:MOST_COPIES + 1]],
               "more": max(0, len(group.objects) - MOST_COPIES - 1)} for group in report.groups[:MOST_GROUPS]]
    ties = folder_ties(report)
    body = {
        "method": report.method, "files": report.scanned.count, "size": report.scanned.size,
        "copies": report.copies, "spare_size": report.reclaimable, "cost_month": report.monthly_cost,
        "group_count": len(report.groups), "groups": groups,
        "ties": [asdict(tie) for tie in ties[:MOST_TIES]], "other_ties": max(0, len(ties) - MOST_TIES),
        "spare_folders": [{"folder": each.folder, "files": each.files, "size": each.duplicated.size}
                          for each in spare],
        "unsure": asdict(report.not_compared), "bytes_read": report.bytes_read, "files_read": report.files_read,
        "versioning": report.versioning or "",
    }
    told = [pair for pair in duplicate_findings(report) if "redundant" not in pair[1] and "holds only" not in pair[1]]
    return LookPage(report.uri, now, _verdict(copies_verdict(report)), body, page_findings(told))


def read_duplicates(core: S3Analyzer, uri: str, options: dict[str, str], job: Job) -> LookPage:
    method = options.get("method") or "etag"
    if method not in ("etag", "hash"):
        raise CantRead(f"method is 'etag' or 'hash', not {method!r}.")
    listing, reading = Ticker(job, "Listing"), Ticker(job, "Reading")
    report = core.find_duplicates(uri, method=method, progress=listing.tick,
                                  read_progress=lambda done, total: reading.tick(done, total))
    return duplicates_page(report, _utcnow())


def _history(history: KeyHistory) -> dict[str, Any]:
    versions = [{"id": each.version.version_id, "at": each.version.last_modified, "size": each.version.size,
                 "is_marker": each.version.is_delete_marker, "is_current": each.version.is_latest,
                 "replaced": each.replaced, "newer": each.newer}
                for each in history.versions[:MOST_VERSIONS_SHOWN]]
    return {"key": history.key, "old": asdict(history.old), "cost_month": history.cost,
            "is_deleted": history.is_deleted, "versions": versions,
            "more": max(0, len(history.versions) - MOST_VERSIONS_SHOWN)}


def versions_page(story: VersionStory, versioning: str, rules: list[dict[str, Any]], now: datetime) -> LookPage:
    """
    The old versions as the page draws them: above and below the waterline, the old ones by how long ago they were
    replaced, and the files with the most of them.
    """
    prefix = parse_location(story.uri)[1]
    cleaning = cleaning_rules(rules, prefix)
    body = {
        "versioning": versioning, "current": asdict(story.current), "replaced": asdict(story.replaced),
        "deleted": asdict(story.deleted), "markers": story.markers, "deleted_keys": story.deleted_keys,
        "lone_markers": story.lone_markers, "cost_current": story.cost_current, "cost_old": story.cost_old,
        "keys_with_old": story.keys_with_old, "is_whole": story.is_whole,
        "by_age": [[days, newer, *counted] for (days, newer), counted in sorted(story.bins.items())],
        "folders": [{"name": name, **asdict(stat)} for name, stat in list(story.folders.items())[:MOST_FOLDERS]],
        "histories": [_history(history) for history in story.histories],
        "cleaned_by": [_cleaning_words(rule) for rule in cleaning],
    }
    return LookPage(story.uri, now, _verdict(versions_verdict(story, versioning, is_cleaned=bool(cleaning))), body)


def _cleaning_words(rule: dict[str, Any]) -> dict[str, Any]:
    expiration = rule["NoncurrentVersionExpiration"]
    return {"id": rule.get("ID", ""), "prefix": rule_prefix(rule), "days": expiration.get("NoncurrentDays", 0),
            "keep": expiration.get("NewerNoncurrentVersions", 0)}


def _unless_refused(read: Callable[[], Any], otherwise: Any) -> Any:
    try:
        return read()
    except (ClientError, BotoCoreError):
        return otherwise


def read_versions(core: S3Analyzer, uri: str, options: dict[str, str], job: Job) -> LookPage:
    bucket, _ = parse_location(uri)
    now = _utcnow()
    builder = VersionBuilder(uri, now=now, prices=core.prices)
    ticker = Ticker(job, "Listing versions")
    for page in core.version_pages(uri):
        builder.add_page(page)
        if job.stop.is_set():
            builder.story.is_whole = False
            break
        ticker.tick(builder.seen)
    versioning = _unless_refused(lambda: core.versioning_status(bucket), "")
    rules = _unless_refused(lambda: core.lifecycle_rules(bucket), [])
    return versions_page(builder.result(), versioning, rules, now)


def compare_page(result: CompareResult, now: datetime) -> LookPage:
    """
    Two folders as the page draws them: every subfolder on both sides, the files that aren't the same, and what
    copying either way would send.
    """
    sides, differences = folder_sides(result), file_differences(result)
    body = {
        "other": result.uri_b, "names": list(side_names(result.uri_a, result.uri_b)), "same": result.identical, "unsure": result.unverifiable,
        "only_a": {"count": len(result.only_in_a), "size": sum(obj.size for obj in result.only_in_a)},
        "only_b": {"count": len(result.only_in_b), "size": sum(obj.size for obj in result.only_in_b)},
        "different": len(result.different),
        "folders": [asdict(side) for side in sides[:MOST_FOLDERS]], "other_folders": max(0, len(sides) - MOST_FOLDERS),
        "files": [asdict(each) for each in differences[:MOST_DIFFERENCES]], "file_count": len(differences),
        "ways": [asdict(way) for way in copy_ways(result)],
    }
    return LookPage(result.uri_a, now, _verdict(sync_verdict(result)), body)


def read_compare(core: S3Analyzer, uri: str, options: dict[str, str], job: Job) -> LookPage:
    if not options.get("other"):
        raise CantRead("Name the other folder to compare with, like s3://bucket/folder/.")
    result = core.compare(uri, bucket_folder(options["other"]), progress=Ticker(job, "Listing both").tick)
    return compare_page(result, _utcnow())


def _inside_file(file: FileDetails, state: str) -> dict[str, Any]:
    facts = {name: fact for name, fact in file.facts.items() if name not in HIDDEN_FACTS}
    columns = facts.get("columns")
    if isinstance(columns, list):
        facts["columns"] = [str(name) for name in columns[:MOST_COLUMNS]]
        facts["column_count"] = len(columns)
    return {"key": file.key, "size": file.size, "kind": file.format or "", "state": state, "summary": file.summary,
            "problem": file.error, "notes": file.notes, "facts": facts}


def inside_page(report: FileDetailsReport, now: datetime) -> LookPage:
    """
    What's in the files as the page draws it: each file with its state, the kinds, and the folders whose tables don't
    line up.
    """
    shaped = table_shapes(report)
    odd = {key for folder in shaped for key in folder.odd}
    states = {file.key: file_state(file, odd) for file in report.files}
    body = {
        "files": [_inside_file(file, states[file.key]) for file in report.files],
        "kinds": [asdict(kind) for kind in kind_totals(report, states)],
        "shapes": [{**asdict(folder), "columns": folder.columns[:MOST_COLUMNS],
                    "more_columns": max(0, len(folder.columns) - MOST_COLUMNS)} for folder in shaped[:MOST_SHAPED]],
        "is_whole": not report.truncated, "limit": report.limit, "bytes_read": report.bytes_read,
        "requests": report.requests, "seconds": report.seconds,
    }
    told = [pair for pair in file_details_findings(report) if not pair[1].startswith("Stopped at limit")]
    return LookPage(report.uri, now, _verdict(contents_verdict(report, states)), body, page_findings(told))


def read_inside(core: S3Analyzer, uri: str, options: dict[str, str], job: Job) -> LookPage:
    limit = _whole(options.get("limit"), "limit") or FIRST_FILES
    reading = Ticker(job, "Looking inside")
    report = core.file_details(uri, limit=min(limit, MOST_FILES), progress=Ticker(job, "Listing").tick,
                               read_progress=lambda done, total: reading.tick(done, total))
    return inside_page(report, _utcnow())


def read_buckets(core: S3Analyzer, uri: str, options: dict[str, str], job: Job) -> LookPage:
    """
    Every bucket with its size and cost, from CloudWatch's daily numbers (no file is listed).
    """
    buckets = core.list_buckets()
    for region in {bucket.region for bucket in buckets if bucket.region}:
        core.cloudwatch_in(region)
    ticker = Ticker(job, "Sizing buckets")
    sized: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=METRIC_WORKERS) as pool:
        for each in pool.map(lambda bucket: _sized_bucket(core, bucket), buckets):
            sized.append(each)
            ticker.tick(len(sized), len(buckets))
    sized.sort(key=lambda each: (-(each["size"] or 0), each["name"]))
    return LookPage("", _utcnow(), _verdict(SpaceVerdict("", "", "")), {"buckets": sized})


def _sized_bucket(core: S3Analyzer, bucket: BucketInfo) -> dict[str, Any]:
    metrics = _unless_refused(lambda: core.bucket_metrics(bucket.name), None)
    has_numbers = metrics is not None and bool(metrics.size_by_storage_type)
    cost = sum(part or 0.0 for part in cloudwatch_cost(metrics.size_by_storage_type, core.prices).values()) if (
        metrics and has_numbers) else None
    return {"name": bucket.name, "region": bucket.region or "", "created": bucket.created,
            "files": metrics.object_count if metrics else None,
            "size": metrics.total_size if metrics and has_numbers else None, "cost_month": cost}


READS: dict[str, Callable[[S3Analyzer, str, dict[str, str], Job], LookPage]] = {
    "duplicates": read_duplicates,
    "versions": read_versions,
    "compare": read_compare,
    "inside": read_inside,
    "buckets": read_buckets,
}


def _whole(text: str | None, name: str) -> int | None:
    if not text:
        return None
    if not text.isdigit():
        raise CantRead(f"{name} is a whole number, not {text!r}.")
    return int(text)


@dataclass
class RuleAsked:
    """
    The lifecycle rule to write: one on files (move_after with to, delete_after) or one on old versions (old_days, and
    old_keep newer ones to leave).
    """

    move_after: int | None = None
    to: str = ""
    delete_after: int | None = None
    old_days: int | None = None
    old_keep: int = 0


def lifecycle_code(core: S3Analyzer, uri: str, asked: RuleAsked) -> dict[str, Any]:
    """
    The rule as JSON and the command that adds it beside the bucket's rules, with those rules: S3 replaces a bucket's
    whole configuration, so a command holding only the new one would delete the rest. `replaces` is the ID of the
    bucket's rule it takes the place of ('' for none), `unread` why its rules couldn't be read.
    """
    bucket, prefix = parse_location(uri)
    rule = _rule_of(uri, prefix, asked)
    unread, existing = "", []
    try:
        existing = core.lifecycle_rules(bucket)
    except ClientError as exc:
        unread = _error_code(exc)
    except BotoCoreError as exc:
        unread = type(exc).__name__
    kept = [each for each in existing if each.get("ID") != rule["ID"]]
    return {"rule": json.dumps(rule, indent=2), "command": lifecycle_command(bucket, [*kept, rule]),
            "keeps": [{"id": each.get("ID", ""), "prefix": rule_prefix(each), "status": each.get("Status", "")}
                      for each in kept],
            "replaces": rule["ID"] if len(kept) < len(existing) else "", "unread": unread}


def _rule_of(uri: str, prefix: str, asked: RuleAsked) -> dict[str, Any]:
    if asked.old_days is not None:
        return retention_rule(prefix, days=max(1, asked.old_days), keep=asked.old_keep)
    impact = simulate_lifecycle_objects([], uri, move_after=asked.move_after, to=asked.to or None,
                                        delete_after=asked.delete_after)
    return impact.rule()


class S3Looks:
    """
    Starts the looks' reads and writes lifecycle rules, on the runner's S3Analyzer.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner, self.jobs = runner, LookJobs(runner)

    def start(self, look: str, asked: LookAsked) -> Job:
        """
        Starts one look's read; its job, at once.
        """
        read = READS[look]
        uri = "" if look == "buckets" else bucket_folder(asked.uri)
        return self.jobs.start(look, uri, lambda core, job: read(core, uri, asked.options, job))

    def lifecycle(self, uri: str, asked: RuleAsked) -> dict[str, Any]:
        return lifecycle_code(self.runner.core("s3"), bucket_folder(uri), asked)


def add_s3_look_routes(app: FastAPI, looks: S3Looks, check_token: Callable[..., None]) -> None:
    """
    POST /api/s3/looks/<look> and GET /api/s3/lifecycle (see the module's docstring).
    """

    @app.post("/api/s3/looks/{look}", dependencies=[Depends(check_token)])
    def start_look(look: str, asked: LookAsked) -> dict[str, Any]:
        if look not in READS:
            raise HTTPException(status_code=404, detail=f"There's no look called {look!r}.")
        try:
            return looks.start(look, asked).summary()
        except CantRead as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/s3/lifecycle", dependencies=[Depends(check_token)])
    async def lifecycle(uri: str, asked: RuleAsked = Depends()) -> dict[str, Any]:
        try:
            return await run_in_threadpool(looks.lifecycle, uri, asked)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
