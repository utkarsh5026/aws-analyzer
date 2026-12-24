"""
S3Analyzer's read of what a bucket is connected to by its own settings: its event notifications, the bucket policy, its
replication rules and where its access logs go. Four requests, side by side.
"""

from __future__ import annotations

from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from ..._kit.errors import _error_name

from ..analysis.connections import BucketLinks
from ..helpers import parse_s3_uri, s3_uri

_NOT_SET = {"NoSuchBucketPolicy", "ReplicationConfigurationNotFoundError"}


class _ConnectionReads:
    """
    S3Analyzer's read for bucket_links().
    """

    def bucket_links(self, bucket: str) -> BucketLinks:
        """
        What the bucket's own settings connect it to: where its events, copies and access logs go, and the policy
        that says which services may write to it. A setting that can't be read is in `errors` (section -> error code);
        a bucket that isn't there raises.
        """
        bucket, _ = parse_s3_uri(bucket)
        client = self._client_for(bucket)
        links = BucketLinks(bucket, self._safe_region(bucket) or "")

        def replication() -> list[dict[str, Any]]:
            return client.get_bucket_replication(Bucket=bucket)["ReplicationConfiguration"].get("Rules", [])

        def logging() -> str:
            target = client.get_bucket_logging(Bucket=bucket).get("LoggingEnabled")
            return s3_uri(target["TargetBucket"], target.get("TargetPrefix", "")) if target else ""

        reads: dict[str, Callable[[], Any]] = {
            "notifications": lambda: self.notifications(bucket),
            "policy": lambda: self.bucket_policy(bucket),
            "replication": replication,
            "logging": logging,
        }

        def read(section: str) -> tuple[str, Any]:
            try:
                return section, reads[section]()
            except (ClientError, BotoCoreError) as exc:
                code = _error_name(exc)
                if code == "NoSuchBucket":
                    raise
                if code not in _NOT_SET:
                    links.errors[section] = code
                return section, None

        for section, found in self._map(read, list(reads)):
            if found:
                setattr(links, section, found)
        return links
