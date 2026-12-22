"""
S3Writer: the one place in aws-analyzer that puts files in a bucket, for `aws-analyzer serve --allow-uploads`. It
uploads files and copies them inside S3, and does nothing else: it never deletes, moves or renames, and unless a call
says replace=True it refuses a name that's taken (S3 itself checks, with If-None-Match, so two people can't both win).

It's a class of its own, beside S3Analyzer rather than part of it, so the notebook's S3View and the agent, which only
have an S3Analyzer, have no way to write.
"""

from __future__ import annotations

import base64
import hashlib
import mimetypes
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.errors import _error_code

from .analysis.arrivals import ONE_COPY_BYTES, key_problem
from .analyzer.s3_analyzer import S3Analyzer
from .helpers import MB, s3_uri

TAKEN_CODES = {"PreconditionFailed", "412", "ConditionalRequestConflict", "409"}
UNKNOWN_TYPE = "application/octet-stream"
TYPE_OF_ENCODING = {"gzip": "application/gzip", "bzip2": "application/x-bzip2", "xz": "application/x-xz"}
COPY_PART_BYTES = 512 * MB
COPY_PART_THREADS = 8
KEPT_HEADERS = ("ContentType", "ContentEncoding", "ContentLanguage", "ContentDisposition", "CacheControl", "Metadata")


class NameTaken(Exception):
    """
    A file has this name already, and the call didn't say to replace it.
    """


class CopyStopped(Exception):
    """
    A copy in parts that was asked to stop: its parts are thrown away.
    """


@dataclass(frozen=True)
class ObjectPlace:
    """
    Where a file goes: a bucket and the exact key.
    """

    bucket: str
    key: str

    @property
    def uri(self) -> str:
        return s3_uri(self.bucket, self.key)


@dataclass(frozen=True)
class SentPart:
    """
    A piece S3 has: its number (from 1), its size and what S3 needs to put the file together (its ETag and checksums).
    """

    number: int
    size: int
    answer: dict[str, str]


@dataclass(frozen=True)
class CopyAsked:
    """
    One file to copy: where from (with its size and storage class, which the copy keeps) and where to.
    """

    source: ObjectPlace
    target: ObjectPlace
    size: int
    storage_class: str = "STANDARD"
    replace: bool = False


def content_type(key: str) -> str:
    """
    The type S3 should serve a file as, from its name; a compressed file ('orders.csv.gz') is its compression's, so a
    browser doesn't take it for the text inside.
    """
    kind, encoding = mimetypes.guess_type(key)
    if encoding:
        return TYPE_OF_ENCODING.get(encoding, UNKNOWN_TYPE)
    return kind or UNKNOWN_TYPE


def _md5(body: bytes) -> Any:
    return hashlib.md5(body, usedforsecurity=False)


def _checked(place: ObjectPlace) -> ObjectPlace:
    problem = key_problem(place.key)
    if problem:
        raise ValueError(f"{place.uri} can't be written: {problem}")
    return place


def _part_answer(answer: dict[str, Any]) -> dict[str, str]:
    """
    What CompleteMultipartUpload wants back from a part's answer: its ETag, and any checksum S3 worked out.
    """
    return {name: value for name, value in answer.items() if name == "ETag" or name.startswith("Checksum")
            and name != "ChecksumType"}


class S3Writer:
    """
    Uploads files and copies them inside S3, on an S3Analyzer's clients (its credentials, each bucket's own region).
    """

    def __init__(self, core: S3Analyzer):
        self.core = core

    def _client(self, bucket: str) -> Any:
        return self.core._client_for(bucket)

    def _has(self, place: ObjectPlace, etag: str) -> bool:
        """
        Whether the file there now is the one just sent: a retry after a lost answer finds its own first try.
        """
        try:
            head = self._client(place.bucket).head_object(Bucket=place.bucket, Key=place.key)
        except ClientError:
            return False
        return head.get("ETag", "").strip('"') == etag

    def put_file(self, place: ObjectPlace, body: bytes, *, replace: bool = False) -> None:
        """
        Uploads a small file in one request. S3 checks the MD5 sent with it and refuses bytes that don't match.
        """
        _checked(place)
        digest = _md5(body)
        params: dict[str, Any] = {"Bucket": place.bucket, "Key": place.key, "Body": body,
                                  "ContentType": content_type(place.key),
                                  "ContentMD5": base64.b64encode(digest.digest()).decode()}
        if not replace:
            params["IfNoneMatch"] = "*"
        try:
            self._client(place.bucket).put_object(**params)  # writes-on-request: a file the user uploads
        except ClientError as exc:
            if _error_code(exc) not in TAKEN_CODES:
                raise
            if not self._has(place, digest.hexdigest()):
                raise NameTaken(place.uri) from exc

    def start_parts(self, place: ObjectPlace, **headers: Any) -> str:
        """
        Opens an upload in parts and returns its ID; nothing shows in the bucket until finish_parts.
        """
        _checked(place)
        params = {"Bucket": place.bucket, "Key": place.key, "ContentType": content_type(place.key), **headers}
        client = self._client(place.bucket)
        return client.create_multipart_upload(**params)["UploadId"]  # writes-on-request: a big file's upload

    def put_part(self, place: ObjectPlace, upload_id: str, number: int, body: bytes) -> SentPart:
        """
        Sends one piece of a file (at least 5 MB, but for the last), its MD5 checked by S3.
        """
        params = {"Bucket": place.bucket, "Key": place.key, "UploadId": upload_id, "PartNumber": number, "Body": body,
                  "ContentMD5": base64.b64encode(_md5(body).digest()).decode()}
        answer = self._client(place.bucket).upload_part(**params)  # writes-on-request: a big file's piece
        return SentPart(number, len(body), _part_answer(answer))

    def finish_parts(self, place: ObjectPlace, upload_id: str, parts: list[SentPart], *, replace: bool = False) -> None:
        """
        Puts the pieces together: the file appears, whole, under its name.
        """
        ordered = sorted(parts, key=lambda part: part.number)
        listed = [{"PartNumber": part.number, **part.answer} for part in ordered]
        params: dict[str, Any] = {"Bucket": place.bucket, "Key": place.key, "UploadId": upload_id,
                                  "MultipartUpload": {"Parts": listed}}
        if not replace:
            params["IfNoneMatch"] = "*"
        try:
            self._client(place.bucket).complete_multipart_upload(**params)  # writes-on-request: a big file's end
        except ClientError as exc:
            if _error_code(exc) in TAKEN_CODES:
                raise NameTaken(place.uri) from exc
            raise

    def drop_parts(self, place: ObjectPlace, upload_id: str) -> None:
        """
        Throws away the pieces of an upload that won't be finished, so S3 doesn't bill for them.
        """
        params = {"Bucket": place.bucket, "Key": place.key, "UploadId": upload_id}
        self._client(place.bucket).abort_multipart_upload(**params)  # writes-on-request: its own unfinished pieces

    def _can_refuse_taken(self, client: Any) -> bool:
        """
        Whether this boto3 can ask S3 itself to refuse a copy onto a taken name (releases before late 2025 can't).
        """
        shape = client.meta.service_model.operation_model("CopyObject").input_shape
        return "IfNoneMatch" in shape.members

    def _is_taken(self, place: ObjectPlace) -> bool:
        return place.key in self.core.files_there(place.bucket, [place.key])

    def copy_file(self, asked: CopyAsked, *, on_bytes: Callable[[int], None] = lambda done: None,
                  stop: threading.Event | None = None) -> None:
        """
        Copies a file inside S3 (the bytes never come here), keeping its type, metadata, tags and storage class.
        It looks for a file of that name first, and where boto3 knows how it has S3 check again as it copies.
        `on_bytes` hears how many bytes each step copied; `stop` ends a big copy between parts (CopyStopped).
        """
        _checked(asked.target)
        if not asked.replace and self._is_taken(asked.target):
            raise NameTaken(asked.target.uri)
        if asked.size > ONE_COPY_BYTES:
            self._copy_in_parts(asked, on_bytes, stop or threading.Event())
            return
        client = self._client(asked.target.bucket)
        params: dict[str, Any] = {"Bucket": asked.target.bucket, "Key": asked.target.key,
                                  "CopySource": {"Bucket": asked.source.bucket, "Key": asked.source.key},
                                  "StorageClass": asked.storage_class}
        if not asked.replace and self._can_refuse_taken(client):
            params["IfNoneMatch"] = "*"
        try:
            client.copy_object(**params)  # writes-on-request: a file the user copies
        except ClientError as exc:
            if _error_code(exc) in TAKEN_CODES:
                raise NameTaken(asked.target.uri) from exc
            raise
        on_bytes(asked.size)

    def _source_headers(self, asked: CopyAsked) -> dict[str, Any]:
        """
        What a copy in parts has to be told to keep, which a copy in one request keeps by itself.
        """
        client = self._client(asked.source.bucket)
        head = client.head_object(Bucket=asked.source.bucket, Key=asked.source.key)
        headers = {name: head[name] for name in KEPT_HEADERS if head.get(name)}
        if head.get("TagCount"):
            tags = client.get_object_tagging(Bucket=asked.source.bucket, Key=asked.source.key)["TagSet"]
            headers["Tagging"] = urlencode({tag["Key"]: tag["Value"] for tag in tags})
        return {**headers, "StorageClass": asked.storage_class}

    def _copy_in_parts(self, asked: CopyAsked, on_bytes: Callable[[int], None], stop: threading.Event) -> None:
        upload_id = self.start_parts(asked.target, **self._source_headers(asked))
        client = self._client(asked.target.bucket)
        source = {"Bucket": asked.source.bucket, "Key": asked.source.key}

        def copy_part(start: int) -> SentPart:
            if stop.is_set():
                raise CopyStopped(asked.target.uri)
            number = start // COPY_PART_BYTES + 1
            end = min(start + COPY_PART_BYTES, asked.size) - 1
            params = {"Bucket": asked.target.bucket, "Key": asked.target.key, "UploadId": upload_id,
                      "PartNumber": number, "CopySource": source, "CopySourceRange": f"bytes={start}-{end}"}
            answer = client.upload_part_copy(**params)  # writes-on-request: a big copy's piece
            on_bytes(end - start + 1)
            return SentPart(number, end - start + 1, _part_answer(answer["CopyPartResult"]))

        try:
            with ThreadPoolExecutor(max_workers=COPY_PART_THREADS) as pool:
                parts = list(pool.map(copy_part, range(0, asked.size, COPY_PART_BYTES)))
            self.finish_parts(asked.target, upload_id, parts, replace=asked.replace)
        except BaseException:
            with suppress(ClientError, BotoCoreError):
                self.drop_parts(asked.target, upload_id)
            raise
