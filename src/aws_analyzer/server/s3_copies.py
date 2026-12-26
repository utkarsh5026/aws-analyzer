"""
Copying files inside S3 from the page, only with `aws-analyzer serve --allow-uploads` (403 without it): POST
/api/s3/copy-plan says what copying some picks to a folder would do, and POST /api/s3/copy copies exactly the files
the page then lists, as a job whose events are 'copied' (how many files and bytes so far), 'failed' (a file that
couldn't be, and why) and 'finished'. The bytes stay in AWS and the originals stay where they are: nothing is moved or
deleted.
"""

from __future__ import annotations

import logging
import threading
import time
import traceback
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Any

from fastapi import Depends, FastAPI
from pydantic import BaseModel, Field

from ..s3.analysis.arrivals import ArrivalPlan
from ..s3.helpers import parse_s3_uri
from ..s3.writer import CopyAsked, CopyStopped, ObjectPlace, S3Writer
from .jobs import DONE, FAILED, STOPPED, Job
from .notifications.errands import COPY, Errand
from .notifications.transfers import folder_page, shared_folder, transfer_outcome
from .page_parts import page_json
from .runner import ReportRunner
from .s3_uploads import MOST_FILES, CantWrite, as_http, said_in_words, writer_of

log = logging.getLogger("aws_analyzer.server")
SERVICE = "s3"
COPY_THREADS = 8
SAY_EVERY = 0.25
DENIED = 403


class CopyPlanAsked(BaseModel):
    """
    What POST /api/s3/copy-plan takes: the files and folders picked, and the folder they'd go to.
    """

    destination: str
    uris: list[str]


class CopyFile(BaseModel):
    """
    One file to copy, as the page showed it: where from, the exact key it gets, and whether it replaces what's there.
    """

    source: str
    key: str
    size: int = Field(ge=0)
    storage_class: str = "STANDARD"
    replace: bool = False


class CopyStart(BaseModel):
    """
    What POST /api/s3/copy takes: the bucket the files go to, and each file.
    """

    bucket: str
    files: list[CopyFile]


@dataclass
class _CopyRun:
    """
    A copy under way: its job, and what has been copied so far, counted by every thread. `why` is the first reason a
    file couldn't be, and was_denied that AWS refused, which ended it.
    """

    job: Job
    files: int = 0
    bytes: int = 0
    failed: int = 0
    why: str = ""
    was_denied: bool = False
    said_at: float = 0.0
    lock: threading.Lock = field(default_factory=threading.Lock)

    def say(self, *, bytes_done: int = 0, files_done: int = 0) -> None:
        with self.lock:
            self.bytes += bytes_done
            self.files += files_done
            now = time.monotonic()
            if now - self.said_at < SAY_EVERY:
                return
            self.said_at = now
            said = {"files": self.files, "bytes": self.bytes}
        self.job.add("copied", said)

    def fail(self, asked: CopyAsked, problem: CantWrite) -> None:
        with self.lock:
            self.failed += 1
            self.why = self.why or str(problem)
        self.job.add("failed", {"key": asked.target.key, "why": str(problem)})
        if problem.status == DENIED:
            self.was_denied = True
            self.job.stop.set()


def _landing(copies: list[CopyAsked]) -> str:
    """
    The folder the copies land in, as an s3:// address.
    """
    return f"s3://{copies[0].target.bucket}/{shared_folder(copy.target.key for copy in copies)}"


class S3Copies:
    """
    The page's copies: the plan, then the job that copies what the page lists.
    """

    def __init__(self, runner: ReportRunner):
        self.runner = runner

    def plan(self, asked: CopyPlanAsked) -> ArrivalPlan:
        writer_of(self.runner)
        core = self.runner.core(SERVICE)
        incoming = said_in_words(lambda: core.copy_sources(asked.uris, MOST_FILES), asked.destination)
        if not incoming:
            raise CantWrite("There are no files in what's picked.", 404)
        if len(incoming) > MOST_FILES:
            raise CantWrite(f"That's more than {MOST_FILES:,} files: pick fewer, or use `aws s3 cp --recursive`.", 413)
        plan = said_in_words(lambda: core.plan_arrivals(asked.destination, incoming, kind="copy"), asked.destination)
        plan.access = core.arrival_access(plan, "copy")
        return plan

    def start(self, asked: CopyStart) -> Job:
        writer = writer_of(self.runner)
        if not asked.files or len(asked.files) > MOST_FILES:
            raise CantWrite(f"Copy between 1 and {MOST_FILES:,} files at a time.", 400)
        copies = [CopyAsked(ObjectPlace(*parse_s3_uri(each.source)), ObjectPlace(asked.bucket, each.key), each.size,
                            each.storage_class, each.replace) for each in asked.files]
        if any(copy.source == copy.target for copy in copies):
            raise CantWrite("A file can't be copied onto itself.", 400)
        job = Job(SERVICE, "copy", f"copy {len(copies):,} files to s3://{asked.bucket}/", {}, shown=False,
                  errand=Errand(COPY, SERVICE, f"Copy to {_landing(copies)}", folder_page(_landing(copies))))
        return self.runner.jobs.start(job, lambda started: self._run(started, writer, copies))

    @staticmethod
    def _copy_one(writer: S3Writer, run: _CopyRun, asked: CopyAsked) -> None:
        if run.job.stop.is_set():
            return
        try:
            said_in_words(lambda: writer.copy_file(asked, on_bytes=lambda done: run.say(bytes_done=done),
                                                   stop=run.job.stop), asked.target.uri)
        except CopyStopped:
            return
        except CantWrite as problem:
            run.fail(asked, problem)
            return
        run.say(files_done=1)

    def _run(self, job: Job, writer: S3Writer, copies: list[CopyAsked]) -> None:
        """
        The copy's work, on a job's thread: the files side by side, then how it ended.
        """
        run, state = _CopyRun(job), DONE
        try:
            with ThreadPoolExecutor(max_workers=COPY_THREADS, thread_name_prefix="aws-analyzer-copy") as pool:
                list(pool.map(lambda asked: self._copy_one(writer, run, asked), copies))
            left = len(copies) - run.files - run.failed
            if job.stop.is_set():
                state = STOPPED
            if state == DONE or run.was_denied:
                job.outcome = transfer_outcome("copied", _landing(copies), run.files, run.failed + left, run.why)
            job.add("finished", {"files": run.files, "bytes": run.bytes, "failed": run.failed, "left": left})
        except Exception as exc:  # noqa: BLE001 - the server's guard: the page gets a note, the log the traceback
            state = FAILED
            log.error("S3 copy failed:\n%s", traceback.format_exc())
            job.add("note", {"text": f"The copy stopped with {type(exc).__name__}: {exc}. The details are in the "
                                     "terminal running aws-analyzer serve.", "level": "warn"})
        finally:
            job.finish(state)


def add_copy_routes(app: FastAPI, copies: S3Copies, check_token: Callable[..., None]) -> None:
    """
    POST /api/s3/copy-plan and POST /api/s3/copy (the job's summary at once): see the module's docstring.
    """

    @app.post("/api/s3/copy-plan", dependencies=[Depends(check_token)])
    def plan(asked: CopyPlanAsked) -> dict[str, Any]:
        try:
            return page_json(copies.plan(asked))
        except CantWrite as exc:
            raise as_http(exc) from exc

    @app.post("/api/s3/copy", dependencies=[Depends(check_token)])
    def copy(asked: CopyStart) -> dict[str, Any]:
        try:
            return copies.start(asked).summary()
        except (CantWrite, ValueError) as exc:
            problem = exc if isinstance(exc, CantWrite) else CantWrite(str(exc), 400)
            raise as_http(problem) from exc
