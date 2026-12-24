"""
The reads behind the S3 browser's Analytics, each a job of its own (jobs.py) because a big folder takes a while: its
events are 'progress' (how many files so far), the page it read under the look's name, a 'note' when S3 refuses it, and
'done'. GET /api/jobs doesn't list them: the look follows its own read, and stops it when it's left.
"""

from __future__ import annotations

import logging
import time
import traceback
from collections.abc import Callable
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.errors import _error_code
from ..s3 import S3Analyzer
from ..s3.explorer.navigator import parse_location
from .jobs import DONE, FAILED, PROGRESS_EVERY, STOPPED, Job, JobStopped
from .page_parts import page_json
from .runner import ReportRunner
from .s3_browse import list_explanation, normal_uri

log = logging.getLogger("aws_analyzer.server")
SERVICE = "s3"
STOPPED_EARLY = "Stopped before it finished, so there's nothing to show."


class CantRead(ValueError):
    """
    A look that can't be read as asked: no bucket was named, or an option makes no sense.
    """


class Ticker:
    """
    What a read calls as it goes: it stops the job at Stop, and tells the page how far it is, at most every
    PROGRESS_EVERY seconds.
    """

    def __init__(self, job: Job, doing: str = "") -> None:
        self.job, self.doing = job, doing
        self._said_at = 0.0

    def tick(self, files: int, total: int | None = None) -> None:
        """
        `files` done so far, of `total` when that's known.
        """
        if self.job.stop.is_set():
            raise JobStopped
        now = time.monotonic()
        if now - self._said_at >= PROGRESS_EVERY:
            self._said_at = now
            self.job.add("progress", {"files": files, "size": 0, "total": total, "doing": self.doing})


def bucket_folder(uri: str) -> str:
    """
    A folder as the looks take it ('s3://bucket/folder/'), or CantRead when it names no bucket.
    """
    folder = normal_uri(uri)
    if not parse_location(folder)[0]:
        raise CantRead("Open a bucket first: this looks at a bucket or a folder at a time.")
    return folder


class LookJobs:
    """
    Runs looks' reads through the runner's S3Analyzer. A read returns its page, a dataclass; one that has something to
    show after Stop checks job.stop itself, the rest raise JobStopped from their ticks.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner

    def start(self, look: str, uri: str, read: Callable[[S3Analyzer, Job], Any]) -> Job:
        """
        Starts a look's read of `uri` ('' for every bucket); its job, at once.
        """
        job = Job(SERVICE, look, f"{look} of {uri}", {"uri": uri}, shown=False)
        return self.runner.jobs.start(job, lambda started: self._run(started, look, uri, read))

    def _run(self, job: Job, look: str, uri: str, read: Callable[[S3Analyzer, Job], Any]) -> None:
        state = FAILED
        try:
            page = read(self.runner.core(SERVICE), job)
            job.add(look, page_json(page))
            state = STOPPED if job.stop.is_set() else DONE
        except JobStopped:
            state = STOPPED
            _warn(job, STOPPED_EARLY)
        except (ClientError, BotoCoreError) as exc:
            code = _error_code(exc) if isinstance(exc, ClientError) else type(exc).__name__
            words = list_explanation(code, *parse_location(uri)) if uri else ""
            _warn(job, words or str(exc), code)
        except CantRead as exc:
            _warn(job, str(exc))
        except Exception as exc:  # noqa: BLE001 - the server's guard: the page gets a note, the log the traceback
            log.error("Reading the %s of %s failed:\n%s", look, uri or "S3", traceback.format_exc())
            _warn(job, f"It stopped with {type(exc).__name__}: {exc}. The details are in the terminal running "
                       "aws-analyzer serve.")
        finally:
            job.finish(state)


def _warn(job: Job, text: str, code: str = "") -> None:
    job.add("note", {"text": text, "code": code, "level": "warn"})
