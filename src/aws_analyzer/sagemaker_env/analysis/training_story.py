"""
Training jobs told for the web page: each as a line with why it failed and what to change (JobLine), the verdict on a
window of them, and one job whole (JobStory): the verdict, the phases it went through, where its script broke, its
log with the lines the error is on, and the steps that fix it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime

from ..._kit.fmt import _plural, _utcnow, human_age, human_money
from ..._kit.text import _clip

from ..helpers import human_runtime
from ..models import HostLog, TrainingDetail, TrainingJob, TrainingList
from ..prices import SAGEMAKER_PRICES
from .common import TabVerdict
from .training import _TRACEBACK, _bigger_memory, _cause, short_reason

SCRIPT_ERROR = "script error"
_UNBILLED = ("Starting", "Pending", "LaunchingMLInstances", "PreparingTrainingStack", "Interrupted",
             "MaxWaitTimeExceeded")
_ENDED = ("Completed", "Failed", "Stopped")
_OWN_FRAME = re.compile(r'File "([^"]+)", line (\d+)')
_LIBRARY_PATH = re.compile(r"site-packages|dist-packages|/lib/python|/conda/|<frozen")
_REASON_CHARS = 160
_NAMED_MOST = 3
_CENT = 0.01
_JOB_TONES = {"Failed": "bad", "Completed": "ok", "InProgress": "live", "Stopped": "warn", "Stopping": "live"}
_WORDS = {"InProgress": "Running"}
_KIND_LABELS = {
    "missing package": "Missing package",
    "GPU memory": "GPU out of memory",
    "memory": "Out of memory",
    "disk": "Disk full",
    "capacity": "No capacity",
    "quota": "Quota used up",
    "time limit": "Hit its time limit",
    "spot interruption": "Spot taken back",
    "S3 access": "No access to S3",
    "input data": "Input data missing",
    SCRIPT_ERROR: "Script error",
}
_KIND_PHRASES = {
    "missing package": "a missing package",
    "GPU memory": "a GPU out of memory",
    "memory": "an instance out of memory",
    "disk": "a full disk",
    "capacity": "no capacity in AWS",
    "quota": "a used-up quota",
    "time limit": "the time limit",
    "spot interruption": "spot capacity taken back",
    "S3 access": "no access to S3",
    "input data": "missing input data",
    SCRIPT_ERROR: "an error in the script",
}


@dataclass
class JobLine:
    """
    A training job on a line: how it stands ('Failed', 'Running') with its tone, when it was made, started and ended,
    how long it ran, on what, what it cost, and, when it failed, the kind of failure, its reason and what to change.
    """

    name: str
    status: str
    tone: str
    created: datetime | None
    started: datetime | None
    ended: datetime | None
    seconds: float | None
    instances: str
    cost: float | None
    kind: str
    reason: str
    advice: str
    never_started: bool
    metrics: list[tuple[str, float]] = field(default_factory=list)


@dataclass
class TrainingTotals:
    """
    A window's jobs in numbers: how many, how many failed, run now and finished, what they cost and how many of them
    have no known price.
    """

    jobs: int
    failed: int
    running: int
    finished: int
    cost: float
    unpriced: int


@dataclass
class JobPhase:
    """
    A stretch of a job's life ('Starting', 'Downloading', 'Training', 'Uploading'): how long, and whether it's billed.
    """

    name: str
    seconds: float
    is_billed: bool


@dataclass
class LogRow:
    """
    A line of a job's log, and whether it's part of the error.
    """

    when: datetime | None
    text: str
    is_error: bool


@dataclass
class HostStory:
    """
    One instance's log: its host ('algo-1'), its lines and whether it holds an error, and whether older lines were
    left out.
    """

    host: str
    rows: list[LogRow]
    has_error: bool
    cut_short: bool


@dataclass
class BrokeAt:
    """
    Where the script broke: the host whose log says so, the traceback, and the script's own file and line.
    """

    host: str
    lines: list[str]
    file: str = ""
    line: int = 0


@dataclass
class JobStory:
    """
    One training job whole, as its page tells it.
    """

    line: JobLine
    verdict: TabVerdict
    phases: list[JobPhase]
    broke: BrokeAt | None
    steps: list[str]
    steps_note: str
    hosts: list[HostStory]


def kind_label(kind: str) -> str:
    """
    A failure's kind as a label: 'GPU memory' -> 'GPU out of memory'.
    """
    return _KIND_LABELS.get(kind, "")


def _did_not_finish(job: TrainingJob) -> bool:
    was_cut_off = job.status == "Stopped" and job.secondary in ("MaxRuntimeExceeded", "Interrupted")
    return job.status == "Failed" or was_cut_off


def fixes_for(job: TrainingJob, error: list[str] | None = None,
              prices: dict[str, float] | None = None) -> tuple[list[str], str]:
    """
    (the steps that fix a failed job, how to read them: 'either one', 'one of these', 'in this order' or ''), from its
    failure reason and its log's error; no steps for a job that didn't fail or whose failure isn't recognised.
    """
    prices = SAGEMAKER_PRICES if prices is None else prices
    cause = _cause(job, error) if _did_not_finish(job) else None
    if cause is None:
        return [], ""
    kind, found = cause[0].kind, cause[1]
    where = job.instances[0][0] if job.instances else "this instance type"
    paths = ", ".join(uri for _, uri in job.inputs if uri)
    package = found.group(1) if found.groups() else "it"
    steps: dict[str, tuple[list[str], str]] = {
        "missing package": ([f"Add {package} to a requirements.txt beside the script in source_dir: SageMaker installs "
                             "it before training", "Or use an image that has it"],
                            "either one"),
        "GPU memory": (["Lower the batch size", "Use gradient accumulation or mixed precision",
                        "Use a GPU with more memory"], "one of these"),
        "memory": (["Load the data in batches", f"Use an instance with more memory{_bigger_memory(job, prices)}"],
                   "either one"),
        "disk": ([f"Raise volume_size{f' from {job.volume_gb} GB' if job.volume_gb else ''} in the estimator",
                  "Or stream the data with input_mode='FastFile' instead of copying it"], "either one"),
        "capacity": (["Start it again later", f"Use an instance type other than {where}", "Run it in another region"],
                     "one of these"),
        "quota": (["Wait for the other jobs to finish",
                   "Ask for more in Service Quotas: aws service-quotas list-service-quotas --service-code sagemaker"],
                  "either one"),
        "time limit": (["Raise max_run in the estimator",
                        "Save checkpoints (checkpoint_s3_uri), so a longer run can resume"], "both"),
        "spot interruption": ((["Start it again: its checkpoints let it resume"] if job.checkpoints else
                               ["Set checkpoint_s3_uri, so the next interruption resumes instead of starting over",
                                "Then start it again"]), ""),
        "S3 access": (["Give the job's role s3:GetObject and s3:ListBucket on the input path",
                       "And s3:PutObject on the output path"], "both"),
        "input data": ([f"Check that {paths or 'the input path'} exists and has files in it"], ""),
        SCRIPT_ERROR: (["Fix the line the traceback names, then start the job again"], ""),
    }
    return steps.get(kind, ([], ""))


def _last_words(error: list[str]) -> str:
    """
    The line an error ends in ("KeyError: 'label'"), which says more than SageMaker's reason does.
    """
    return next((line.strip() for line in reversed(error) if line.strip() and line != "…"), "")


def job_line(job: TrainingJob, error: list[str] | None = None, prices: dict[str, float] | None = None,
             now: datetime | None = None) -> JobLine:
    """
    One job on a line.
    """
    prices = SAGEMAKER_PRICES if prices is None else prices
    now = now or _utcnow()
    failed = _did_not_finish(job)
    cause = _cause(job, error) if failed else None
    steps, _ = fixes_for(job, error, prices)
    never_started = job.is_finished and job.started is None
    return JobLine(
        name=job.name, status=_WORDS.get(job.status, job.status), tone=_JOB_TONES.get(job.status, ""),
        created=job.created, started=job.started, ended=job.ended, seconds=None if never_started else job.seconds(now),
        instances=job.instance_label + (", spot" if job.spot else ""),
        cost=None if never_started else job.cost(prices, now),
        kind=kind_label(cause[0].kind) if cause else "", advice=steps[0] if steps else "",
        reason=_clip(short_reason(job.failure), _REASON_CHARS) if failed else "", never_started=never_started,
        metrics=list(job.metrics))


def problems_first(lines: list[JobLine]) -> list[JobLine]:
    """
    Failed jobs, then those running, then the rest, each newest first.
    """
    place = {"bad": 0, "warn": 1, "live": 2}
    return sorted(lines, key=lambda line: (place.get(line.tone, 3), -(line.created.timestamp() if line.created else 0)))


def training_totals(lines: list[JobLine]) -> TrainingTotals:
    """
    A window's jobs, counted and priced.
    """
    return TrainingTotals(
        jobs=len(lines), failed=sum(line.status == "Failed" for line in lines),
        running=sum(line.tone == "live" for line in lines), finished=sum(line.status == "Completed" for line in lines),
        cost=sum(line.cost or 0 for line in lines),
        unpriced=sum(line.cost is None and not line.never_started for line in lines))


def _phrases(kinds: list[str]) -> str:
    phrases = [_KIND_PHRASES.get(kind, "something it doesn't say") for kind in dict.fromkeys(kinds)]
    text = " and ".join([", ".join(phrases[:-1]), phrases[-1]]) if len(phrases) > 1 else phrases[0]
    return text[:1].upper() + text[1:]


def training_verdict(report: TrainingList, now: datetime | None = None) -> TabVerdict:
    """
    How the window's jobs went, in one sentence: how many failed and whether it's one reason or several.
    """
    now = now or _utcnow()
    if "training jobs" in report.errors:
        return TabVerdict("The training jobs couldn't be read.")
    failed = [job for job in report.jobs if job.status == "Failed"]
    running = sum(job.status == "InProgress" for job in report.jobs)
    if not report.jobs:
        return TabVerdict("No training jobs were made in this window.")
    if not failed:
        detail = f"{running} still running" if running else ""
        return TabVerdict(f"None of the {_plural(len(report.jobs), 'training job')} failed.", detail, "ok")
    kinds = [cause[0].kind if (cause := _cause(job, None)) else "" for job in failed]
    last = max((job.ended or job.created for job in failed if job.ended or job.created), default=None)
    when = f"the last one failed {human_age(last, now)}" if last else ""
    detail = " · ".join(filter(None, [_phrases(kinds), when]))
    if len(failed) == 1:
        return TabVerdict(f"{failed[0].name} failed.", detail, "bad")
    share = f"{len(failed)} of the {len(report.jobs)} training jobs failed"
    if len(set(kinds)) == 1:
        return TabVerdict(f"{share}, all for the same reason.", detail, "bad")
    same = ", each for a different reason" if len(set(kinds)) == len(kinds) else ""
    return TabVerdict(f"{share}{same}.", detail, "bad")


def own_frame(error: list[str]) -> tuple[str, int]:
    """
    The script's own file and line in a traceback (the deepest frame that isn't in a library), or ('', 0).
    """
    frames = [match for line in error if (match := _OWN_FRAME.search(line))]
    own = [match for match in frames if not _LIBRARY_PATH.search(match.group(1))]
    picked = (own or frames)[-1] if frames else None
    return (picked.group(1), int(picked.group(2))) if picked else ("", 0)


def host_story(host: HostLog) -> HostStory:
    """
    A host's log with the lines of the error it ends in marked.
    """
    texts = [line.message for line in host.lines]
    starts = [i for i, text in enumerate(texts) if _TRACEBACK in text]
    wanted = set(host.error)
    is_traceback = bool(host.error) and _TRACEBACK in host.error[0]
    begin = starts[-1] if is_traceback and starts else 0
    rows = [LogRow(line.when, line.message, i >= begin and line.message in wanted) for i, line in enumerate(host.lines)]
    return HostStory(host.host, rows, bool(host.error), host.cut_short)


def job_phases(job: TrainingJob, now: datetime | None = None) -> list[JobPhase]:
    """
    What a job went through and for how long, without the status it ended in.
    """
    now = now or _utcnow()
    return [JobPhase(change.status, change.seconds(now) or 0.0, change.status not in _UNBILLED)
            for change in job.transitions if change.status not in _ENDED]


def _training_seconds(job: TrainingJob, now: datetime) -> float:
    return next((change.seconds(now) or 0.0 for change in job.transitions if change.status == "Training"), 0.0)


def _into_training(job: TrainingJob, now: datetime) -> str:
    seconds = _training_seconds(job, now)
    return f" {human_runtime(seconds)} into training" if seconds >= 60 else ""


def _failed_headline(job: TrainingJob, error: list[str], now: datetime) -> str:
    cause = _cause(job, error)
    where = job.instances[0][0] if job.instances else "that instance"
    into = _into_training(job, now)
    limit = f" of {human_runtime(job.max_runtime)}" if job.max_runtime else ""
    said = (_last_words(error) or short_reason(job.failure)).rstrip(".")
    if cause is None:
        return f"It failed: {_clip(said, _REASON_CHARS)}." if said else "It failed, and SageMaker didn't say why."
    package = cause[1].group(1) if cause[1].groups() else "a package"
    return {
        "missing package": f"The training script imports {package}, which the container doesn't have.",
        "GPU memory": f"The GPU ran out of memory{into}.",
        "memory": f"The instance ran out of memory{into}.",
        "disk": f"The instance's disk filled up{into}.",
        "capacity": f"AWS had no {where} free when it started.",
        "quota": f"The account's quota for {where} is used up.",
        "time limit": f"It reached its time limit{limit}, and SageMaker stopped it.",
        "spot interruption": "AWS took its spot capacity back before it finished.",
        "S3 access": "Its role can't reach its files in S3.",
        "input data": "SageMaker couldn't download its input data.",
        SCRIPT_ERROR: f"The script raised an error{into}{f': {_clip(said, _REASON_CHARS)}' if said else ''}.",
    }[cause[0].kind]


def _billed_words(line: JobLine, job: TrainingJob) -> str:
    if line.never_started:
        return "it never started, so nothing was billed"
    seconds = job.billable_seconds if job.billable_seconds is not None else line.seconds
    cost = ""
    if line.cost is not None:
        cost = f", about {human_money(line.cost)}" if line.cost >= _CENT else ", less than a cent"
    return f"{human_runtime(seconds)} billed{cost}"


def _metric_words(job: TrainingJob) -> str:
    return " · ".join(f"{name} {value:.4g}" for name, value in job.metrics[:_NAMED_MOST])


def job_verdict(job: TrainingJob, line: JobLine, broke: BrokeAt | None, now: datetime) -> TabVerdict:
    """
    One job in a sentence: what stopped it, how it finished, or how far it is, with what it cost.
    """
    billed = _billed_words(line, job)
    if job.status == "InProgress":
        limit = f"SageMaker stops it at {human_runtime(job.max_runtime)}" if job.max_runtime else ""
        ran = human_runtime(job.seconds(now))
        detail = " · ".join(filter(None, [limit, f"about {human_money(line.cost)} so far" if line.cost else ""]))
        return TabVerdict(f"It has been running for {ran} ({(job.secondary or 'starting').lower()} now).", detail, "")
    if _did_not_finish(job):
        at = f"It stopped at line {broke.line} of {broke.file.rsplit('/', 1)[-1]}" if broke and broke.line else ""
        detail = " · ".join(filter(None, [at, billed]))
        return TabVerdict(_failed_headline(job, broke.lines if broke else [], now), detail, "bad")
    if job.status == "Completed":
        detail = " · ".join(filter(None, [_metric_words(job), billed]))
        return TabVerdict(f"It finished in {human_runtime(line.seconds)}.", detail, "ok")
    return TabVerdict(f"It was stopped after {human_runtime(line.seconds)}.", billed, "warn")


def job_story(detail: TrainingDetail, prices: dict[str, float] | None = None, now: datetime | None = None) -> JobStory:
    """
    One training job whole: what happened, what it went through, where it broke and what to change.
    """
    prices = SAGEMAKER_PRICES if prices is None else prices
    now = now or _utcnow()
    job = detail.job
    failing = next((host for host in detail.hosts if host.error), None) if _did_not_finish(job) else None
    broke = BrokeAt(failing.host, failing.error, *own_frame(failing.error)) if failing else None
    error = failing.error if failing else []
    line = job_line(job, error, prices, now)
    steps, note = fixes_for(job, error, prices)
    return JobStory(line=line, verdict=job_verdict(job, line, broke, now), phases=job_phases(job, now), broke=broke,
                    steps=steps, steps_note=note, hosts=[host_story(host) for host in detail.hosts])
