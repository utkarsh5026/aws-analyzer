"""
S3Analyzer's reads for the plans the web page shows: an honest share link, the archive restore planner and the
empty-bucket planner. Each reads and returns data; the restores, deletes and rules they plan are shown as commands to
run, never run here.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from datetime import datetime, timezone

from botocore.exceptions import BotoCoreError, ClientError

from ..._kit.errors import _error_name

from .threads import _pool_size, _run_in_threads
from ..helpers import parse_s3_uri, s3_uri
from ..models import BucketMetrics, ObjectInfo
from ..analysis.emptying import EmptyPlan, UploadCount, empty_plan
from ..analysis.restore import RestorePlan, RestoreState, archived_files, parse_restore_header, restore_plan
from ..analysis.sharing import LinkLifetime, QuickPick, link_lifetime, presign_command, quick_picks

RESTORE_LISTING_MOST = 20_000
RESTORE_STATES_MOST = 100
UPLOADS_COUNTED_MOST = 1000


def _nothing() -> None:
    """
    No progress to show: the restore states read in a moment.
    """


@dataclass
class SharedLink:
    """
    A share link with the time it really works, the other lengths it could have had, and the CLI line that makes it.
    """

    uri: str
    url: str
    lifetime: LinkLifetime
    picks: list[QuickPick]
    command: str


class _PlanReads:
    """
    S3Analyzer's reads behind the share link, the restore planner and the empty-bucket planner.
    """

    def credentials_end(self) -> tuple[bool, datetime | None]:
        """
        Whether the session signs with temporary credentials, and when they end (None when that isn't known). Read
        from the session itself: no request.
        """
        credentials = self.session.get_credentials()
        if credentials is None:
            return False, None
        frozen = credentials.get_frozen_credentials()
        ends = getattr(credentials, "_expiry_time", None)
        if isinstance(ends, datetime) and ends.tzinfo is None:
            ends = ends.replace(tzinfo=timezone.utc)
        return bool(frozen.token), ends if isinstance(ends, datetime) else None

    def share_link(self, uri: str, *, seconds: int = 3600, now: datetime | None = None) -> SharedLink:
        """
        A presigned link to one file that works for as long as the credentials allow, with when it really stops.
        """
        bucket, key = parse_s3_uri(uri)
        is_temporary, ends = self.credentials_end()
        moment = now or datetime.now(timezone.utc)
        lifetime = link_lifetime(seconds, now=moment, credentials_end=ends, is_temporary=is_temporary)
        url = self.presigned_url(s3_uri(bucket, key), expires=max(lifetime.seconds, 1))
        picks = quick_picks(now=moment, credentials_end=ends, is_temporary=is_temporary)
        command = presign_command(s3_uri(bucket, key), lifetime.asked_seconds)
        return SharedLink(s3_uri(bucket, key), url, lifetime, picks, command)

    def _restore_state(self, obj: ObjectInfo) -> tuple[str, RestoreState | None]:
        client = self._client_for(obj.bucket)
        try:
            answer = client.head_object(Bucket=obj.bucket, Key=obj.key)
        except ClientError:
            return obj.key, None
        return obj.key, parse_restore_header(answer.get("Restore"))

    def restore_plan(
        self,
        uri: str,
        *,
        days: int = 7,
        limit: int = RESTORE_LISTING_MOST,
        states: int = RESTORE_STATES_MOST,
    ) -> RestorePlan:
        """
        What restoring the archived files under `uri` costs at each speed, with the state of the first `states`
        archived files (HeadObject's Restore header). Lists at most `limit` files and says so.
        """
        objects = list(self.iter_objects(uri, limit=limit + 1))
        cut_short = len(objects) > limit
        objects = objects[:limit]
        plan = restore_plan(uri, objects, days=days, prices=self.prices, cut_short=cut_short)
        checked = archived_files(objects)[:states]
        read = _run_in_threads(self._restore_state, checked, _pool_size(self.client), _nothing, threading.Event())
        plan.states = {key: state for _, (key, state), error in read if error is None and state is not None}
        plan.states_checked = len(checked)
        return plan

    def archived_objects(self, uri: str, *, limit: int = RESTORE_LISTING_MOST) -> list[ObjectInfo]:
        """
        The archived files under `uri`, at most `limit` listed: what a restore script covers.
        """
        return archived_files(list(self.iter_objects(uri, limit=limit)))

    def _upload_count(self, bucket: str) -> UploadCount:
        client = self._client_for(bucket)
        answer = client.list_multipart_uploads(Bucket=bucket, MaxUploads=UPLOADS_COUNTED_MOST)
        return UploadCount(len(answer.get("Uploads", [])), bool(answer.get("IsTruncated")))

    def trails_writing_to(self, bucket: str) -> list[str]:
        """
        The CloudTrail trails (from any region) that write their logs into `bucket`.
        """
        cloudtrail = self.session.client("cloudtrail", region_name=self._safe_region(bucket), config=self._config)
        trails = cloudtrail.describe_trails(includeShadowTrails=True).get("trailList", [])
        names = {trail.get("Name", "") for trail in trails if trail.get("S3BucketName") == bucket}
        return sorted(name for name in names if name)

    def empty_plan(self, bucket: str) -> EmptyPlan:
        """
        How to empty `bucket`: what's in it (CloudWatch's count and size, unfinished uploads), the way that fits its
        size with the code to run, and what to check first. Sections it couldn't read are in the plan's `errors`.
        """
        name, _ = parse_s3_uri(bucket)
        cfg = self.bucket_config(name)
        errors: dict[str, str] = {}
        try:
            metrics = self.bucket_metrics(name)
        except (ClientError, BotoCoreError) as exc:
            metrics, errors["metrics"] = BucketMetrics(bucket=name), _error_name(exc)
        try:
            uploads = self._upload_count(name)
        except (ClientError, BotoCoreError) as exc:
            uploads, errors["uploads"] = UploadCount(), _error_name(exc)
        try:
            trails = self.trails_writing_to(name)
        except (ClientError, BotoCoreError) as exc:
            trails, errors["trails"] = [], _error_name(exc)
        plan = empty_plan(cfg, metrics, uploads=uploads, trails=trails, prices=self.prices)
        plan.errors.update(errors)
        return plan
