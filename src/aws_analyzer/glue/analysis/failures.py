"""
Why a run failed, pure: Glue's error message matched to what it means and what to do, and a job's failed runs grouped by
cause. An error it doesn't know is shown as Glue wrote it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..._kit.text import _clip
from ..models import EXPIRED, TIMED_OUT, GlueRun

_TITLE_WIDTH = 90
_ID_RE = re.compile(r"\b(?:jr_[0-9a-f]+(?:_attempt_\d+)?|[0-9a-f]{8}-[0-9a-f-]{27,}|0x[0-9a-f]+|\d+)\b", re.IGNORECASE)
_WRAPPER_RE = re.compile(r"^(?:Error Category: [\w ]+; )?(?:Failed Line Number: \d+; )?", re.IGNORECASE)
_JAVA_RE = re.compile(r"^(?:An error occurred while calling [\w.$]+\.\s*:?\s*)?(?:[a-z][\w$]*\.)+(?=[A-Z])")
_LINE_RE = re.compile(r"(?:Failed Line Number: |line )(\d+)", re.IGNORECASE)
_NAMED_COLUMN_RE = re.compile(r"(?:column|parameter|field|variable)[^`'\"]{0,60}?[`'\"]([\w.` ]+?)[`'\"]", re.IGNORECASE)
_ACTION_RE = re.compile(r"not authorized to perform:? ([\w-]+:\w+)")
_PATH_RE = re.compile(r"s3[an]?://[^\s;,'\")]+")
_MODULE_RE = re.compile(r"No module named '?([\w.]+)")


@dataclass
class Failure:
    """
    Why a run failed: a `kind` its runs are grouped by, a `title` of a few words, what it `means` and what to do (`fix`),
    a sentence each without its full stop, and the line of the script it names (None when it doesn't).
    """

    kind: str
    title: str
    means: str
    fix: str
    line: int | None = None


@dataclass
class _Known:
    """
    One failure the page can explain, by the words its message holds.
    """

    kind: str
    words: re.Pattern[str]
    title: str
    means: str
    fix: str


def _known(kind: str, words: str, title: str, means: str, fix: str) -> _Known:
    return _Known(kind, re.compile(words, re.IGNORECASE), title, means, fix)


KNOWN_FAILURES = (
    _known("version", r"glue version.{0,60}(end of life|no longer (available|supported)|not supported)",
           "Its Glue version is gone", "AWS no longer starts runs on this version",
           "Move the job to a newer Glue version and test it"),
    _known("concurrency", r"concurrent runs exceeded|ConcurrentRunsExceeded",
           "Already running", "The job was started again while it still ran, past the runs it may have at once",
           "Start it less often, or raise its maximum concurrency if two runs can't get in each other's way"),
    _known("capacity", r"ResourceNumberLimitExceeded|exceeded.{0,40}(dpu|capacity|resource)|resource unavailable|"
                       r"insufficient capacity",
           "No capacity to run on", "The account had no DPUs left, or AWS had none of these workers to give",
           "Start its jobs at different times, or ask for a higher DPU limit in Service Quotas"),
    _known("driver_memory", r"driver.{0,60}(out of memory|OutOfMemory|memory)|maxResultSize|"
                            r"Command failed with exit code (?:10|137)\b.{0,40}driver",
           "The driver ran out of memory",
           "The one machine that plans the work and collects results held more than it has room for: usually collect(), "
           "toPandas(), or millions of small files to list",
           "Write the result out instead of collecting it, group small files when reading (groupFiles), or give it a "
           "bigger worker type"),
    _known("memory", r"out of memory|OutOfMemory|exceeding memory limits|memoryOverhead|heap space|exit (?:code|status):? "
                     r"137|ExecutorLostFailure|Container killed",
           "Ran out of memory", "A worker needed more memory than it has, often because one key holds much of the data",
           "Give it a bigger worker type (G.2X holds twice what G.1X does), or split the data more before joins and "
           "groupings"),
    _known("disk", r"No space left on device|disk (?:is )?full", "Workers ran out of disk",
           "A shuffle, the step that moves rows between workers, wrote more than their disks hold",
           "Use more workers or a bigger type, or send shuffles to S3 with --write-shuffle-files-to-s3 true"),
    _known("table_missing", r"EntityNotFoundException|TABLE_OR_VIEW_NOT_FOUND|Table or view not found|"
                            r"Database .{1,80} not found",
           "A table isn't there", "The script reads a table the Glue Data Catalog doesn't have",
           "Check the database and table names, and that the crawler or job that makes the table ran first"),
    _known("column", r"UNRESOLVED_COLUMN|cannot resolve|Cannot find (?:field|column)|No such struct field|KeyError|"
                     r"cannot be resolved",
           "A column isn't there", "The script asks for a column the data doesn't have, so what it reads has changed, or "
                                   "the script has",
           "Compare the columns of the newest file with the script, and ask whoever sends the data"),
    _known("types", r"DATATYPE_MISMATCH|Failed to merge (?:incompatible )?(?:fields|data types)|cannot be cast|"
                    r"Parquet column cannot be converted|incompatible types|CAST_INVALID_INPUT",
           "A column changed type", "Some of the data holds a type the script or the table doesn't expect",
           "Find the files with the new type, and cast the column in the script or fix the table's schema"),
    _known("path_missing", r"Path does not exist|PATH_NOT_FOUND|NoSuchBucket|NoSuchKey|FileNotFoundException|"
                           r"Unable to infer schema",
           "Nothing to read", "The S3 folder or file it reads isn't there, or is empty",
           "Check the path in S3, and whether what writes it ran first"),
    _known("archived", r"InvalidObjectState|not valid for the object's storage class", "Some files are archived",
           "The folder has files in S3 Glacier, which can't be read until they're restored",
           "Leave archived classes out when reading (excludeStorageClasses), or restore the files"),
    _known("network", r"S3 endpoint or NAT gateway|validate VPC|Could not find subnet|enough free addresses|"
                      r"(?:Inbound|Outbound) rule in security group",
           "Its network isn't set up", "The connection puts the job in a VPC it can't work from",
           "Check its connection: the subnet needs a way to S3 (a gateway endpoint) and free addresses, and the security "
           "group must let its own members in"),
    _known("connect", r"timed? ?out.{0,40}(?:connect|connection)|connect(?:ion)? timed out|Communications link failure|"
                      r"Connection refused|JDBC|Could not connect|SQLException",
           "Couldn't talk to a database", "The database didn't answer, or refused what the job asked",
           "Check that the database is up, that its security group lets the job's in, and the login the connection uses"),
    _known("access", r"AccessDenied|Access Denied|not authorized|Forbidden|Status Code: 403|AccessControlException|"
                     r"Insufficient Lake Formation",
           "Not allowed", "The job's role isn't allowed to do what the script asked",
           "Add the permission to its role, and check the bucket's policy and Lake Formation too"),
    _known("module", r"ModuleNotFoundError|No module named|ImportError|ClassNotFoundException|NoClassDefFoundError",
           "A library is missing", "The script imports something that isn't installed on the workers",
           "Add it to --additional-python-modules, or its file to --extra-py-files or --extra-jars"),
    _known("syntax", r"SyntaxError|IndentationError|ParseException|PARSE_SYNTAX_ERROR", "The script doesn't parse",
           "A typo in the script or in its SQL stopped it before it did anything", "Fix the line it names, and run it again"),
    _known("bookmark", r"bookmark", "Its bookmark is out of step",
           "Glue's note of what was already processed doesn't match the run, usually because two ran at once",
           "Allow one run at a time, or reset it with aws glue reset-job-bookmark, which makes the next run read "
           "everything again"),
    _known("python", r"(?:Type|Value|Name|Attribute|Index|ZeroDivision|Runtime|Assertion)Error|"
                     r"Py4JJavaError|Exception in User Class",
           "The script raised an error", "The code itself failed, not Glue",
           "Read the lines before it in the run's log, which name the line of the script"),
)
_TIMED_OUT = Failure("timeout", "Ran out of time", "It ran as long as its timeout allows and Glue stopped it",
                     "See whether it was stuck or only slow: if it was still working, raise the timeout or give it more "
                     "workers")
_EXPIRED = Failure("expired", "Never started", "It waited for capacity longer than a queued run may",
                   "Start it when fewer jobs run, or ask for a higher DPU limit in Service Quotas")
_SILENT = Failure("unknown", "Failed without saying why", "Glue recorded no error for it",
                  "Read the last lines of the run's error log")


def error_text(message: str) -> str:
    """
    An error message without what Glue and Java wrap around it, on one line.
    """
    text = _WRAPPER_RE.sub("", " ".join(message.split()))
    return _JAVA_RE.sub("", text)


def _line_of(message: str) -> int | None:
    match = _LINE_RE.search(message)
    return int(match.group(1)) if match else None


def _named_title(kind: str, title: str, message: str) -> str:
    """
    The title with what the message names in it: the column, module or permission.
    """
    if kind == "column" and (match := _NAMED_COLUMN_RE.search(message)):
        return f"The column {match.group(1).replace('`', '')} isn't there"
    if kind == "module" and (match := _MODULE_RE.search(message)):
        return f"The library {match.group(1)} is missing"
    if kind == "access" and (match := _ACTION_RE.search(message)):
        return f"Not allowed to call {match.group(1)}"
    if kind == "path_missing" and (match := _PATH_RE.search(message)):
        return f"Nothing to read at {_clip(match.group(0).rstrip('.'), _TITLE_WIDTH)}"
    return title


def explain_failure(run: GlueRun) -> Failure:
    """
    Why a failed run failed, from its state and its error message.
    """
    if run.state == TIMED_OUT:
        return _TIMED_OUT
    if run.state == EXPIRED:
        return _EXPIRED
    message = run.error
    if not message:
        return _SILENT
    for known in KNOWN_FAILURES:
        if known.words.search(message):
            title = _named_title(known.kind, known.title, message)
            return Failure(known.kind, title, known.means, known.fix, _line_of(message))
    title = _clip(error_text(message), _TITLE_WIDTH)
    return Failure("other", title, "Glue recorded only this", "Read the last lines of the run's error log",
                   _line_of(message))


@dataclass
class FailureCause:
    """
    The runs that failed the same way, newest first, and why.
    """

    failure: Failure
    runs: list[GlueRun] = field(default_factory=list)

    @property
    def message(self) -> str:
        """
        The newest one's error, unwrapped.
        """
        return error_text(self.runs[0].error)


def _cause_key(run: GlueRun, failure: Failure) -> tuple[str, str]:
    words = failure.title if failure.kind != "other" else error_text(run.error)
    return failure.kind, _ID_RE.sub("#", words)


def failure_causes(runs: list[GlueRun]) -> list[FailureCause]:
    """
    The failed runs grouped by cause, the one that failed last first.
    """
    causes: dict[tuple[str, str], FailureCause] = {}
    for run in sorted(runs, key=lambda run: run.moment, reverse=True):
        if run.is_failed:
            failure = explain_failure(run)
            causes.setdefault(_cause_key(run, failure), FailureCause(failure)).runs.append(run)
    return list(causes.values())
