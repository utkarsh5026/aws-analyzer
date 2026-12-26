"""
Uploading files to S3 from the page, only with `aws-analyzer serve --allow-uploads` (403 without it). The page's files
come through this server, since its Content-Security-Policy lets it talk to nothing else, in pieces small enough for a
notebook's proxy:

  GET  /api/s3/destination?path=       whether a typed path is there, before anything is sent
  POST /api/s3/upload-plan             what sending these files there would do (names taken, what they set off)
  POST /api/s3/upload?bucket=&key=     a small file, whole, as the request's body
  POST /api/s3/uploads                 opens a big file's upload: its ID and the size of each piece
  POST /api/s3/uploads/<id>/<number>   one piece, as the request's body; sending it again replaces it
  POST /api/s3/uploads/<id>/finish     puts the pieces together, and the file appears
  DELETE /api/s3/uploads/<id>          gives up, and throws the pieces away

A name that's taken is refused (409) unless the request says replace=true. Uploads nobody has sent a piece of for
IDLE_SECONDS, and those open when the server stops, are thrown away, so S3 doesn't bill for unfinished pieces.
"""

from __future__ import annotations

import logging
import secrets
import threading
import time
from collections.abc import Callable
from contextlib import suppress
from dataclasses import dataclass, field
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from .._kit.errors import _error_code
from ..s3.analysis.arrivals import PIECE_BYTES, ArrivalPlan, Incoming, upload_problem
from ..s3.analysis.destination import Destination
from ..s3.writer import NameTaken, ObjectPlace, S3Writer, SentPart
from .page_parts import page_json
from .runner import ReportRunner

log = logging.getLogger("aws_analyzer.server")
MOST_FILES = 10_000
IDLE_SECONDS = 6 * 60 * 60
UPLOADS_OFF = ("Uploads are off: this server only reads. Start it with `aws-analyzer serve --allow-uploads` to turn "
               "them on.")
DENIED_CODES = {"AccessDenied", "AllAccessDisabled", "403"}


class CantWrite(Exception):
    """
    A write the server won't or can't do, in words for the page, with the HTTP status to answer.
    """

    def __init__(self, message: str, status: int):
        super().__init__(message)
        self.status = status


def writer_of(runner: ReportRunner) -> S3Writer:
    """
    The S3Writer on the runner's S3 analyzer, only when the server was started with --allow-uploads.
    """
    if not runner.settings.allow_uploads:
        raise CantWrite(UPLOADS_OFF, 403)
    return S3Writer(runner.core("s3"))


def write_refusal(exc: ClientError | BotoCoreError, uri: str) -> CantWrite:
    """
    What S3's refusal of a write means and what to do about it.
    """
    if isinstance(exc, BotoCoreError):
        return CantWrite(f"S3 couldn't be reached: {exc}", 502)
    code = _error_code(exc)
    if code in DENIED_CODES:
        return CantWrite(f"Your AWS role can't write {uri}: it needs s3:PutObject there (and kms:GenerateDataKey when "
                         "the bucket encrypts with its own KMS key), and a bucket policy that doesn't refuse it.", 403)
    if code == "NoSuchBucket":
        return CantWrite(f"There's no bucket for {uri}.", 404)
    if code in ("BadDigest", "InvalidDigest"):
        return CantWrite(f"{uri} arrived changed on the way, so S3 refused it. Send it again.", 502)
    if code == "NoSuchUpload":
        return CantWrite(f"S3 no longer has the pieces of {uri}. Upload it again.", 410)
    return CantWrite(f"S3 refused {uri} ({code}).", 502)


def said_in_words(work: Callable[[], Any], uri: str) -> Any:
    """
    Runs a write, turning each way it can fail into CantWrite.
    """
    try:
        return work()
    except NameTaken as exc:
        raise CantWrite(f"{uri} is there already, so it was left alone.", 409) from exc
    except ValueError as exc:
        raise CantWrite(str(exc), 400) from exc
    except (ClientError, BotoCoreError) as exc:
        raise write_refusal(exc, uri) from exc


@dataclass
class OpenUpload:
    """
    A big file on its way: where to, its size, S3's ID for it, the pieces S3 has and when the last one came.
    """

    place: ObjectPlace
    size: int
    upload_id: str
    replace: bool
    id: str = field(default_factory=lambda: secrets.token_urlsafe(12))
    parts: dict[int, SentPart] = field(default_factory=dict)
    touched: float = field(default_factory=time.monotonic)

    @property
    def pieces(self) -> int:
        return -(-self.size // PIECE_BYTES)

    def size_of(self, number: int) -> int:
        """
        How many bytes the piece `number` has: PIECE_BYTES, or what's left for the last.
        """
        return min(PIECE_BYTES, self.size - (number - 1) * PIECE_BYTES)


class S3Uploads:
    """
    The page's uploads: the plan before them, and each big file open while its pieces come.
    """

    def __init__(self, runner: ReportRunner):
        self.runner = runner
        self._open: dict[str, OpenUpload] = {}
        self._lock = threading.Lock()

    def destination(self, path: str) -> Destination:
        writer_of(self.runner)
        return said_in_words(lambda: self.runner.core("s3").destination(path), path)

    def plan(self, destination: str, files: list[Incoming]) -> ArrivalPlan:
        writer_of(self.runner)
        if len(files) > MOST_FILES:
            raise CantWrite(f"That's more than {MOST_FILES:,} files: send a folder further down, or use "
                            "`aws s3 cp --recursive`.", 413)
        core = self.runner.core("s3")
        plan = said_in_words(lambda: core.plan_arrivals(destination, files), destination)
        plan.access = core.arrival_access(plan, "upload")
        return plan

    def send_whole(self, place: ObjectPlace, body: bytes, *, replace: bool) -> None:
        writer = writer_of(self.runner)
        said_in_words(lambda: writer.put_file(place, body, replace=replace), place.uri)

    def start(self, place: ObjectPlace, size: int, *, replace: bool) -> OpenUpload:
        writer = writer_of(self.runner)
        problem = upload_problem(size)
        if problem or size <= 0:
            raise CantWrite(problem or "Send an empty file whole.", 400)
        self._drop_idle()
        upload_id = said_in_words(lambda: writer.start_parts(place), place.uri)
        opened = OpenUpload(place, size, upload_id, replace)
        with self._lock:
            self._open[opened.id] = opened
        return opened

    def _opened(self, upload: str) -> OpenUpload:
        with self._lock:
            found = self._open.get(upload)
        if found is None:
            raise CantWrite("This upload isn't open any more (the server was restarted, or it waited too long). "
                            "Upload the file again.", 410)
        found.touched = time.monotonic()
        return found

    def send_piece(self, upload: str, number: int, body: bytes) -> int:
        """
        Sends one piece on to S3; how many bytes of the file S3 has now.
        """
        opened = self._opened(upload)
        if not 1 <= number <= opened.pieces or len(body) != opened.size_of(number):
            raise CantWrite(f"Piece {number} of {opened.place.uri} isn't the size it should be. The file may have "
                            "changed while it was being uploaded.", 400)
        writer = writer_of(self.runner)
        part = said_in_words(lambda: writer.put_part(opened.place, opened.upload_id, number, body), opened.place.uri)
        opened.parts[number] = part
        return sum(sent.size for sent in list(opened.parts.values()))

    def finish(self, upload: str) -> None:
        opened = self._opened(upload)
        if len(opened.parts) != opened.pieces:
            raise CantWrite(f"{opened.pieces - len(opened.parts)} pieces of {opened.place.uri} haven't come yet.", 400)
        writer, parts = writer_of(self.runner), list(opened.parts.values())
        try:
            said_in_words(lambda: writer.finish_parts(opened.place, opened.upload_id, parts, replace=opened.replace),
                          opened.place.uri)
        except CantWrite:
            self.drop(upload)
            raise
        with self._lock:
            self._open.pop(upload, None)

    def drop(self, upload: str) -> None:
        """
        Gives an upload up, throwing away the pieces S3 has. One that isn't open is already gone.
        """
        with self._lock:
            opened = self._open.pop(upload, None)
        if opened is None:
            return
        try:
            writer_of(self.runner).drop_parts(opened.place, opened.upload_id)
        except (ClientError, BotoCoreError) as exc:
            log.warning("Couldn't throw away the pieces of %s (it needs s3:AbortMultipartUpload): %s",
                        opened.place.uri, exc)

    def _drop_idle(self) -> None:
        cutoff = time.monotonic() - IDLE_SECONDS
        with self._lock:
            idle = [opened.id for opened in self._open.values() if opened.touched < cutoff]
        for upload in idle:
            self.drop(upload)

    def drop_all(self) -> None:
        with self._lock:
            still_open = list(self._open)
        for upload in still_open:
            with suppress(CantWrite):
                self.drop(upload)


class PlanFile(BaseModel):
    """
    A file the page wants to upload: its path below the destination, and its size.
    """

    path: str
    size: int = Field(ge=0)


class PlanAsked(BaseModel):
    """
    What POST /api/s3/upload-plan takes: where to, and the files.
    """

    destination: str
    files: list[PlanFile]


class UploadAsked(BaseModel):
    """
    What POST /api/s3/uploads takes: the exact bucket and key, the file's size, and whether to replace what's there.
    """

    bucket: str
    key: str
    size: int
    replace: bool = False


async def _piece_of(request: Request) -> bytes:
    """
    The request's body, refused as soon as it's longer than a piece.
    """
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > PIECE_BYTES:
            raise CantWrite(f"Send at most {PIECE_BYTES // 1024**2} MB at a time.", 413)
    return bytes(body)


def as_http(exc: CantWrite) -> HTTPException:
    return HTTPException(status_code=exc.status, detail=str(exc))


def _add_planning_routes(app: FastAPI, uploads: S3Uploads, check: Callable[[Request], None]) -> None:
    @app.get("/api/s3/destination")
    def destination(request: Request, path: str = "") -> dict[str, Any]:
        check(request)
        try:
            return page_json(uploads.destination(path))
        except CantWrite as exc:
            raise as_http(exc) from exc

    @app.post("/api/s3/upload-plan")
    def plan(request: Request, asked: PlanAsked) -> dict[str, Any]:
        check(request)
        try:
            return page_json(uploads.plan(asked.destination, [Incoming(each.path, each.size) for each in asked.files]))
        except CantWrite as exc:
            raise as_http(exc) from exc


def _add_sending_routes(app: FastAPI, uploads: S3Uploads, check: Callable[[Request], None]) -> None:
    @app.post("/api/s3/upload")
    async def whole(request: Request, bucket: str, key: str, replace: bool = False) -> dict[str, Any]:
        check(request)
        try:
            body = await _piece_of(request)
            await run_in_threadpool(uploads.send_whole, ObjectPlace(bucket, key), body, replace=replace)
        except CantWrite as exc:
            raise as_http(exc) from exc
        return {"sent": len(body)}

    @app.post("/api/s3/uploads")
    def start(request: Request, asked: UploadAsked) -> dict[str, Any]:
        check(request)
        try:
            opened = uploads.start(ObjectPlace(asked.bucket, asked.key), asked.size, replace=asked.replace)
        except CantWrite as exc:
            raise as_http(exc) from exc
        return {"id": opened.id, "piece_bytes": PIECE_BYTES, "pieces": opened.pieces}

    @app.post("/api/s3/uploads/{upload}/finish")
    def finish(request: Request, upload: str) -> dict[str, Any]:
        check(request)
        try:
            uploads.finish(upload)
        except CantWrite as exc:
            raise as_http(exc) from exc
        return {"finished": True}

    @app.post("/api/s3/uploads/{upload}/{number}")
    async def piece(request: Request, upload: str, number: int) -> dict[str, Any]:
        check(request)
        try:
            body = await _piece_of(request)
            return {"sent": await run_in_threadpool(uploads.send_piece, upload, number, body)}
        except CantWrite as exc:
            raise as_http(exc) from exc

    @app.delete("/api/s3/uploads/{upload}")
    def drop(request: Request, upload: str) -> dict[str, Any]:
        check(request)
        uploads.drop(upload)
        return {"dropped": True}


def add_upload_routes(app: FastAPI, uploads: S3Uploads, has_token: Callable[[Request], bool]) -> None:
    """
    The routes in the module's docstring. Each needs the page's token in its header, checked before the body is read,
    so another website or a stray form can't write.
    """

    def check(request: Request) -> None:
        if not has_token(request):
            raise HTTPException(status_code=403, detail="This needs the page's token: open the link the terminal "
                                                        "printed.")

    _add_planning_routes(app, uploads, check)
    _add_sending_routes(app, uploads, check)
