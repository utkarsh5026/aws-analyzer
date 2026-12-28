"""
A plan to empty a bucket so it can be deleted (or stop costing money): how much is in it (current files, old versions
and unfinished uploads), the way that fits its size (delete everything now, or a lifecycle rule that lets S3 do it),
the exact code or JSON to run, and what to check first. Pure: what's read comes in as a BucketConfig, BucketMetrics,
the unfinished uploads and the CloudTrail trails that write to the bucket. Nothing here deletes anything.
"""

from __future__ import annotations

import json
import shlex
from dataclasses import dataclass, field

from ..models import BucketConfig, BucketMetrics
from .cost import cloudwatch_cost

DELETE_NOW_MOST = 100_000
KEYS_PER_LIST = 1000
LIST_PRICE_PER_THOUSAND = 0.005
DELETE_NOW = "delete_now"
LIFECYCLE = "lifecycle"
EMPTY_RULE_ID = "empty-bucket"
MARKERS_RULE_ID = "clear-delete-markers"


@dataclass
class UploadCount:
    """
    How many unfinished multipart uploads a bucket holds (`cut_short` when there are more than were counted).
    """

    count: int = 0
    cut_short: bool = False


@dataclass
class EmptyPlan:
    """
    Everything the Empty plan tab shows for one bucket: what's in it, the way suggested, the code for both ways, and
    what to check before running it.
    """

    bucket: str
    is_versioned: bool
    objects: int | None
    size: int
    monthly_usd: float | None
    uploads: int
    uploads_cut_short: bool
    suggested: str
    delete_code: str
    lifecycle_json: str
    lifecycle_command: str
    delete_bucket_command: str
    checks: list[tuple[str, str]] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)

    @property
    def list_requests(self) -> int:
        return -(-(self.objects or 0) // KEYS_PER_LIST)

    @property
    def list_cost_usd(self) -> float:
        return self.list_requests / 1000 * LIST_PRICE_PER_THOUSAND


def empty_rules(*, is_versioned: bool) -> list[dict]:
    """
    The lifecycle rules that empty a bucket: current files, old versions and unfinished uploads expire a day on, and
    a second rule clears the delete markers left behind (Expiration can't hold Days and ExpiredObjectDeleteMarker in
    one rule). An unversioned bucket needs only the first, without its version part.
    """
    first: dict = {
        "ID": EMPTY_RULE_ID,
        "Status": "Enabled",
        "Filter": {},
        "Expiration": {"Days": 1},
        "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": 1},
    }
    if not is_versioned:
        return [first]
    first["NoncurrentVersionExpiration"] = {"NoncurrentDays": 1}
    markers = {
        "ID": MARKERS_RULE_ID,
        "Status": "Enabled",
        "Filter": {},
        "Expiration": {"ExpiredObjectDeleteMarker": True},
    }
    return [first, markers]


def delete_now_code(bucket: str, *, is_versioned: bool) -> str:
    """
    Python that deletes everything in a small bucket: every version (or file), then every unfinished upload.
    boto3's collections send DeleteObjects 1,000 keys at a time, which is free.
    """
    lines = ["import boto3", "", f"bucket = boto3.resource('s3').Bucket({bucket!r})"]
    lines.append("bucket.object_versions.delete()" if is_versioned else "bucket.objects.all().delete()")
    lines += ["", "for upload in bucket.multipart_uploads.all():", "    upload.abort()"]
    return "\n".join(lines)


def lifecycle_command(bucket: str, rules: list[dict]) -> str:
    """
    The AWS CLI call that puts `rules` as the bucket's whole lifecycle configuration.
    """
    configuration = json.dumps({"Rules": rules})
    return (
        f"aws s3api put-bucket-lifecycle-configuration --bucket {shlex.quote(bucket)} "
        f"--lifecycle-configuration {shlex.quote(configuration)}"
    )


def _suggested_way(objects: int | None) -> str:
    is_small = objects is not None and objects <= DELETE_NOW_MOST
    return DELETE_NOW if is_small else LIFECYCLE


def empty_checks(
    cfg: BucketConfig, *, trails: list[str], suggested: str
) -> list[tuple[str, str]]:
    """
    What to check before emptying, worst first: a trail that keeps writing, Object Lock, rules the plan replaces,
    replication, and that a deleted bucket's name is free for anyone.
    """
    checks: list[tuple[str, str]] = []
    if trails:
        names = ", ".join(trails)
        checks.append((
            "warn",
            f"CloudTrail writes here ({names}): it keeps adding files, so the bucket never empties. "
            "Stop the trail or point it elsewhere first.",
        ))
    if cfg.object_lock:
        checks.append((
            "warn",
            "Object Lock is on: a locked version can't be deleted or expire until its retention ends, "
            "and a legal hold stops it for good until removed.",
        ))
    if cfg.lifecycle_rules and suggested == LIFECYCLE:
        count = len(cfg.lifecycle_rules)
        checks.append((
            "warn",
            f"The rule replaces this bucket's {count} lifecycle {'rule' if count == 1 else 'rules'}: "
            "fine for a bucket you're deleting, not for one you keep.",
        ))
    if cfg.replication_rules:
        checks.append((
            "info",
            "This bucket replicates to another: emptying it doesn't empty the copies there.",
        ))
    checks.append((
        "info",
        "Deleting the bucket frees its name for anyone. If apps or old links still point here, empty it and block "
        "access instead of deleting it.",
    ))
    return checks


def empty_plan(
    cfg: BucketConfig,
    metrics: BucketMetrics,
    *,
    uploads: UploadCount,
    trails: list[str] | None = None,
    prices: dict[str, float] | None = None,
) -> EmptyPlan:
    """
    The plan for emptying cfg's bucket: delete now when it holds DELETE_NOW_MOST objects and versions or fewer (by
    CloudWatch's daily count, which counts noncurrent versions too), else a lifecycle rule.
    """
    is_versioned = cfg.versioning in ("Enabled", "Suspended")
    rules = empty_rules(is_versioned=is_versioned)
    costs = [cost for cost in cloudwatch_cost(metrics.size_by_storage_type, prices).values() if cost is not None]
    suggested = _suggested_way(metrics.object_count)
    return EmptyPlan(
        bucket=cfg.name,
        is_versioned=is_versioned,
        objects=metrics.object_count,
        size=metrics.total_size,
        monthly_usd=sum(costs) if costs else None,
        uploads=uploads.count,
        uploads_cut_short=uploads.cut_short,
        suggested=suggested,
        delete_code=delete_now_code(cfg.name, is_versioned=is_versioned),
        lifecycle_json=json.dumps({"Rules": rules}, indent=2),
        lifecycle_command=lifecycle_command(cfg.name, rules),
        delete_bucket_command=f"aws s3api delete-bucket --bucket {shlex.quote(cfg.name)}",
        checks=empty_checks(cfg, trails=trails or [], suggested=suggested),
        errors=dict(cfg.errors),
    )
