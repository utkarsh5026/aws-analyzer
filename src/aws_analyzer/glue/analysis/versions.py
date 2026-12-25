"""
Which Glue versions AWS still runs, pure: from its version support policy, read in December 2026
(docs.aws.amazon.com/glue/latest/dg/glue-version-support-policy.html).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from ..helpers import PYTHON_SHELL
from ..models import GlueJob

LATEST_VERSION = "6.1"
LATEST_PYTHON_SHELL = "3.9"
_SPARK_ENDS = {"0.9": (date(2022, 6, 1), date(2026, 4, 1)), "1.0": (date(2022, 9, 30), date(2026, 4, 1)),
               "2.0": (date(2024, 1, 31), date(2026, 4, 1))}
_PYTHON_36_ENDS = (date(2026, 3, 31), date(2026, 6, 1))
_PYTHON_SHELL_ENDS = {"2": (date(2022, 6, 1), date(2026, 4, 1)), "3": _PYTHON_36_ENDS, "3.6": _PYTHON_36_ENDS}


@dataclass
class VersionStanding:
    """
    Where a job's version is in its life: `name` as people say it, when support ended and when its runs stop starting.
    """

    name: str
    support_ended: date
    ends: date
    today: date

    @property
    def is_gone(self) -> bool:
        return self.today >= self.ends

    @property
    def is_unsupported(self) -> bool:
        return self.today >= self.support_ended


def version_words(job: GlueJob) -> str:
    """
    'Glue 5.0', or 'Python 3.9' for a Python shell job, whose Glue version changes nothing.
    """
    if job.kind == PYTHON_SHELL:
        return f"Python {job.python}" if job.python else "Python shell"
    return f"Glue {job.capacity.version}" if job.capacity.version else ""


def _is_python_39(job: GlueJob) -> bool:
    """
    Whether a Python shell job that only says "3" runs on 3.9: one made once 3.6's support had ended does.
    """
    return job.python == "3" and job.created is not None and job.created.date() >= _PYTHON_36_ENDS[0]


def version_standing(job: GlueJob, today: date) -> VersionStanding | None:
    """
    Where the job's version is in its life, once its support has ended; None while it's supported.
    """
    ends = _PYTHON_SHELL_ENDS.get(job.python) if job.kind == PYTHON_SHELL else _SPARK_ENDS.get(job.capacity.version)
    if ends is None or (job.kind == PYTHON_SHELL and _is_python_39(job)):
        return None
    standing = VersionStanding(version_words(job), *ends, today)
    return standing if standing.is_unsupported else None
