"""
S3 files for the page, read-only: GET /api/s3/object is a file's bytes (all of them, or the range the page asks for:
the first part of a table to preview, a Parquet footer, the part of a video it plays), POST /api/s3/zip-plan says
what a .zip of some picks would hold (or why it can't be made), and POST /api/s3/zip is that .zip, streamed as it's
made. Both take the page's token as a header or ?token= / a form
field, since an <img>, a <video> and a download can't add a header.

What reaches the browser from S3 is untrusted, so the page's own origin never runs it: a file is sent as a type
chosen here from its name, never the Content-Type S3 holds, only pictures, sound, video and PDFs are shown in place
(the rest download, or the page reads them as data), and every answer but a PDF's carries a sandboxing
Content-Security-Policy, so even an SVG or HTML opened straight from its address runs nothing.
"""

from __future__ import annotations

import posixpath
import re
import zipfile
from collections.abc import Iterator
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Any, Callable
from urllib.parse import parse_qs, quote

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel
from fastapi.responses import Response, StreamingResponse
from starlette.concurrency import run_in_threadpool

from ..s3.explorer.navigator import Entry, parse_location
from ..s3.helpers import parse_s3_uri
from .runner import ReportRunner

SHOWN_IN_PLACE = {
    "png": "image/png", "jpg": "image/jpeg", "gif": "image/gif", "webp": "image/webp", "bmp": "image/bmp",
    "svg": "image/svg+xml", "ico": "image/x-icon", "mp3": "audio/mpeg", "wav": "audio/wav", "ogg": "audio/ogg",
    "flac": "audio/flac", "m4a": "audio/mp4", "aac": "audio/aac", "mp4": "video/mp4", "m4v": "video/mp4",
    "webm": "video/webm", "mov": "video/quicktime", "pdf": "application/pdf",
}
COMPRESSED_ENDINGS = (".gz", ".gzip", ".bz2", ".xz", ".zst", ".zstd", ".snappy", ".lz4", ".z")
SANDBOXED = "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'"
ONE_RANGE = re.compile(r"^bytes=(\d+-\d*|-\d+)$")
ZIP_MOST_FILES = 5_000
ZIP_MOST_BYTES = 5 * 1024**3
ZIP_LEVEL = 1
ZIP_NAME = re.compile(r"[^\w.\- ]+")
CHUNK_BYTES = 1024 * 1024
STATUS_OF_CODE = {"NoSuchKey": 404, "NoSuchBucket": 404, "404": 404, "AccessDenied": 403, "403": 403,
                  "InvalidRange": 416, "416": 416}


class CantSend(Exception):
    """
    A file or set of files the server won't send, and why, in words for the page (with the HTTP status to answer).
    """

    def __init__(self, message: str, status: int):
        super().__init__(message)
        self.status = status


@dataclass
class ZipMember:
    """
    One file of a .zip: where it is in S3, the path it gets inside the .zip, and its size.
    """

    uri: str
    path: str
    size: int
    modified: datetime | None


def file_type(uri: str) -> str:
    """
    A file's type as the page counts it ('a.CSV.gz' -> 'csv'), from its name.
    """
    bucket, key = parse_location(uri)
    return Entry("file", bucket, key).file_type


def is_compressed(uri: str) -> bool:
    return uri.lower().endswith(COMPRESSED_ENDINGS)


def media_type(uri: str) -> str:
    """
    The type a file is sent as: a picture's, a sound's, a video's or a PDF's from its name, else bytes to download.
    A compressed file ('logo.png.gz') is bytes too, since the browser would show it undecompressed.
    """
    if is_compressed(uri):
        return "application/octet-stream"
    return SHOWN_IN_PLACE.get(file_type(uri), "application/octet-stream")


def disposition(uri: str, *, download: bool) -> str:
    """
    The Content-Disposition for a file: attached (saved under its name) when asked to download or when it isn't one
    the browser shows in place, else inline.
    """
    name = posixpath.basename(parse_location(uri)[1].rstrip("/")) or "file"
    is_shown = media_type(uri) != "application/octet-stream"
    kind = "inline" if is_shown and not download else "attachment"
    return f"{kind}; filename*=UTF-8''{quote(name)}"


def security_policy(uri: str) -> str:
    """
    The Content-Security-Policy a file goes out with: sandboxed (nothing in it runs, even opened from its address),
    except a PDF, which the browser's own viewer draws and a sandbox would stop.
    """
    return "frame-ancestors 'self'" if media_type(uri) == "application/pdf" else SANDBOXED


def checked_range(header: str | None) -> str:
    """
    The one byte range the page asks for ('bytes=0-1023', 'bytes=-500'), or '' for the whole file; several ranges,
    or anything else, is refused.
    """
    if not header:
        return ""
    wanted = header.strip().replace(" ", "")
    if not ONE_RANGE.match(wanted):
        raise CantSend("Ask for one byte range, like bytes=0-1023.", 416)
    return wanted


def refusal(exc: ClientError | BotoCoreError, uri: str) -> CantSend:
    """
    What S3's refusal means, in words, with the status the page gets.
    """
    if isinstance(exc, BotoCoreError):
        return CantSend(f"S3 couldn't be reached: {exc}", 502)
    code = str(exc.response.get("Error", {}).get("Code", ""))
    status = STATUS_OF_CODE.get(code, 502)
    if status == 404:
        return CantSend(f"There's no file at {uri} (names are case-sensitive).", 404)
    if status == 403:
        return CantSend(f"Your AWS role can't read {uri}: it needs s3:GetObject on it.", 403)
    if status == 416:
        return CantSend("That range is past the end of the file.", 416)
    return CantSend(f"S3 couldn't send {uri}: {code or exc}", status)


def zip_path(key: str, base: str) -> str:
    """
    A file's path inside the .zip: its key below `base` (the folder the picks share), never absolute or with '..'.
    """
    inside = key[len(base):] if key.startswith(base) else key
    parts = [part for part in inside.split("/") if part not in ("", ".", "..")]
    return "/".join(parts) or "file"


def common_folder(keys: list[str]) -> str:
    """
    The folder every key is in ('raw/2026/' for raw/2026/a.csv and raw/2026/b/c.csv), '' when they share none.
    """
    if not keys:
        return ""
    shared = posixpath.commonprefix(keys)
    return shared[: shared.rfind("/") + 1]


def zip_name(text: str, keys: list[str], bucket: str = "") -> str:
    """
    The .zip's file name: the one asked for, cleaned, else the folder the files share, else their bucket, else 'files'.
    """
    asked = ZIP_NAME.sub("-", text.strip()).strip("-. ")
    shared = posixpath.basename(common_folder(keys).rstrip("/"))
    base = asked.removesuffix(".zip") or shared or bucket or "files"
    return f"{base}.zip"


def zip_date(moment: datetime | None) -> tuple[int, int, int, int, int, int]:
    when = (moment or datetime.now(timezone.utc)).timetuple()
    return (max(when.tm_year, 1980), when.tm_mon, when.tm_mday, when.tm_hour, when.tm_min, when.tm_sec)


class _Chunks:
    """
    Where zipfile writes: it keeps what was written until the .zip's stream takes it. It has no tell() or seek(), so
    zipfile writes a stream (sizes after each file), which is what lets the .zip go out while it's made.
    """

    def __init__(self) -> None:
        self.parts: list[bytes] = []

    def write(self, data: bytes) -> int:
        self.parts.append(bytes(data))
        return len(data)

    def flush(self) -> None:
        return None

    def take(self) -> Iterator[bytes]:
        parts, self.parts = self.parts, []
        yield from parts


class S3Files:
    """
    The page's reads of S3 files, on the runner's S3 analyzer (its client, its region and its settings).
    """

    def __init__(self, runner: ReportRunner):
        self.runner = runner

    def core(self) -> Any:
        return self.runner.core("s3")

    def open(self, uri: str, byte_range: str = "") -> Any:
        """
        A file's bytes from S3, not read yet, or CantSend saying why not.
        """
        bucket, key = parse_location(uri)
        if not bucket or not key or key.endswith("/"):
            raise CantSend("Name a file: s3://bucket/path/to/file.", 400)
        try:
            return self.core().open_object(f"s3://{bucket}/{key}", byte_range=byte_range)
        except (ClientError, BotoCoreError) as exc:
            raise refusal(exc, uri) from exc

    def _members_of(self, uri: str, room: int) -> list[ZipMember]:
        """
        The files one pick stands for: a folder's every file below it, a file itself. At most `room` of them.
        """
        bucket, key = parse_location(uri)
        if not bucket:
            raise CantSend(f"'{uri}' isn't an S3 path.", 400)
        is_folder = not key or key.endswith("/")
        found = self.core().iter_objects(f"s3://{bucket}/{key}", limit=room + 1 if is_folder else 1)
        members = []
        for item in found:
            if not is_folder and item.key != key:
                break
            if item.key.endswith("/") and not item.size:
                continue
            members.append(ZipMember(item.uri, item.key, item.size, item.last_modified))
        return members

    def zip_members(self, uris: list[str]) -> list[ZipMember]:
        """
        Every file the picks stand for, once each, with their paths inside the .zip below the folder they share; or
        CantSend when there are none, or more than ZIP_MOST_FILES or ZIP_MOST_BYTES.
        """
        members: dict[str, ZipMember] = {}
        try:
            for uri in uris:
                for member in self._members_of(uri, ZIP_MOST_FILES - len(members)):
                    members.setdefault(member.uri, member)
                if len(members) > ZIP_MOST_FILES:
                    raise CantSend(f"That's more than {ZIP_MOST_FILES:,} files: pick fewer, or a folder further "
                                   "down.", 413)
        except (ClientError, BotoCoreError) as exc:
            raise refusal(exc, uris[0] if uris else "") from exc
        picked = list(members.values())
        if not picked:
            raise CantSend("There are no files in what's picked.", 404)
        total = sum(member.size for member in picked)
        if total > ZIP_MOST_BYTES:
            raise CantSend(f"That's {total / 1024**3:.1f} GB, more than the {ZIP_MOST_BYTES // 1024**3} GB a .zip "
                           "here holds: pick fewer, or copy them with `aws s3 cp --recursive`.", 413)
        base = common_folder([member.path for member in picked])
        return [ZipMember(m.uri, zip_path(m.path, base), m.size, m.modified) for m in picked]

    def zip_stream(self, members: list[ZipMember]) -> Iterator[bytes]:
        """
        The .zip of `members`, a piece at a time, each file read from S3 as it's written. A file S3 refuses halfway
        ends the stream, so the browser says the download failed rather than saving a .zip without it.
        """
        sink = _Chunks()
        with zipfile.ZipFile(sink, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=ZIP_LEVEL) as archive:
            for member in members:
                info = zipfile.ZipInfo(member.path, zip_date(member.modified))
                info.compress_type = zipfile.ZIP_STORED if is_compressed(member.uri) else zipfile.ZIP_DEFLATED
                with archive.open(info, "w", force_zip64=True) as entry:
                    for chunk in self.open(member.uri).chunks(CHUNK_BYTES):
                        entry.write(chunk)
                        yield from sink.take()
                yield from sink.take()
        yield from sink.take()


class ZipAsk(BaseModel):
    """
    What the page asks a .zip's plan for: the picks (files and folders) and the name it would have.
    """

    uris: list[str]
    name: str = ""


@dataclass
class ZipPlan:
    """
    What a .zip of the picks would hold: how many files, their bytes, and its name.
    """

    files: int
    bytes: int
    name: str


def zip_plan(files: S3Files, ask: ZipAsk) -> ZipPlan:
    members = files.zip_members(ask.uris)
    name = zip_name(ask.name, [parse_s3_uri(member.uri)[1] for member in members], parse_s3_uri(members[0].uri)[0])
    return ZipPlan(len(members), sum(member.size for member in members), name)


def _object_response(files: S3Files, uri: str, byte_range: str, *, download: bool) -> Response:
    stream = files.open(uri, byte_range)
    headers = {"Accept-Ranges": "bytes", "Content-Length": str(stream.length),
               "Content-Disposition": disposition(uri, download=download),
               "Content-Security-Policy": security_policy(uri)}
    if stream.etag:
        headers["ETag"] = f'"{stream.etag}"'
    if stream.content_range:
        headers["Content-Range"] = stream.content_range
    status = 206 if stream.content_range else 200
    return StreamingResponse(stream.chunks(CHUNK_BYTES), status_code=status, media_type=media_type(uri),
                             headers=headers)


def _form_fields(body: bytes) -> dict[str, list[str]]:
    return parse_qs(body.decode("utf-8", "replace"), keep_blank_values=False)


def add_s3_file_routes(app: FastAPI, files: S3Files, check: Callable[[Request, str | None], None]) -> None:
    """
    GET /api/s3/object?uri=...[&download=1] (a Range header for part of it), POST /api/s3/zip-plan (JSON: uris,
    name) and POST /api/s3/zip (a form: token, uri repeated, name): see the module's docstring. `check` checks the token from the header or ?token=.
    """

    @app.get("/api/s3/object")
    def object_bytes(request: Request, uri: str, download: bool = False) -> Response:
        check(request, request.headers.get("X-AWS-Analyzer-Token"))
        try:
            return _object_response(files, uri, checked_range(request.headers.get("Range")), download=download)
        except CantSend as exc:
            raise HTTPException(status_code=exc.status, detail=str(exc)) from exc

    @app.post("/api/s3/zip-plan")
    def plan(request: Request, ask: ZipAsk) -> dict[str, Any]:
        check(request, request.headers.get("X-AWS-Analyzer-Token"))
        try:
            return asdict(zip_plan(files, ask))
        except CantSend as exc:
            raise HTTPException(status_code=exc.status, detail=str(exc)) from exc

    @app.post("/api/s3/zip")
    async def zipped(request: Request) -> Response:
        fields = _form_fields(await request.body())
        given = (fields.get("token") or [None])[0]
        check(request, request.headers.get("X-AWS-Analyzer-Token") or given)
        uris = fields.get("uri", [])
        try:
            members = await run_in_threadpool(files.zip_members, uris)
        except CantSend as exc:
            raise HTTPException(status_code=exc.status, detail=str(exc)) from exc
        keys = [parse_s3_uri(member.uri)[1] for member in members]
        name = zip_name((fields.get("name") or [""])[0], keys, parse_s3_uri(members[0].uri)[0])
        headers = {"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}",
                   "Content-Security-Policy": SANDBOXED}
        return StreamingResponse(files.zip_stream(members), media_type="application/zip", headers=headers)
