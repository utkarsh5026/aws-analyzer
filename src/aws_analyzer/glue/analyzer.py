"""
GlueAnalyzer: the reads behind the Glue job pages. It lists the region's jobs with the triggers that start them and their
latest runs, one job with a window of runs and what its last measured run used, and one run with its log. Every call only
reads.
"""

from __future__ import annotations

import threading
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.analyzer import _BaseAnalyzer
from .._kit.days import listed_window
from .._kit.errors import _error_code, _error_name, _Hint
from .._kit.fmt import _utcnow
from .._kit.names import close_names, did_you_mean, same_name

from .analysis.parsing import parse_job, parse_run, parse_trigger
from .helpers import PYTHON_SHELL
from .models import (
    GlueJob, GlueRun, GlueTrigger, JobFacts, LogLine, LogStream, MetricPoint, RegionJobs, RunFacts, RunLog,
)
from .prices import GLUE_PRICES

LIST_DAYS = 7
LONGEST_DAYS = 90
LOG_LINES = 200
RUNS_IN_LIST = 200
RUNS_ON_PAGE = 1000
_RUNS_PER_CALL = 200
_AROUND = timedelta(days=30)
_AROUND_RUNS = 200
_MISSING = ("EntityNotFoundException",)
_NO_GROUP = ("ResourceNotFoundException",)
_POINTS_MOST = 240
_SHORTEST_PERIOD = 60
_EXECUTORS = "glue.driver.ExecutorAllocationManager.executors"
_METRICS = (("driver_heap", "glue.driver.jvm.heap.usage", "Average"),
            ("executor_heap", "glue.ALL.jvm.heap.usage", "Average"),
            ("cpu", "glue.ALL.system.cpuSystemLoad", "Average"),
            ("executors", f"{_EXECUTORS}.numberAllExecutors", "Average"),
            ("needed", f"{_EXECUTORS}.numberMaxNeededExecutors", "Maximum"))
_METRIC_LAG = timedelta(minutes=2)
_STREAMS_MOST = 30
_SPARK_GROUP, _PYTHON_GROUP = "/aws-glue/jobs", "/aws-glue/python-jobs"
_CONTINUOUS = "logs-v2"

PERMISSIONS = {
    "jobs": "glue:GetJobs", "triggers": "glue:GetTriggers", "runs": "glue:GetJobRuns",
    "metrics": "cloudwatch:GetMetricData", "log": "logs:DescribeLogStreams and logs:GetLogEvents",
}


def _from_ms(milliseconds: int) -> datetime:
    return datetime.fromtimestamp(milliseconds / 1000, tz=timezone.utc)


class GlueAnalyzer(_BaseAnalyzer):
    """
    Reads AWS Glue's jobs in one region: every job (jobs, then add_runs), one job over a window (job), one run (run) and
    its log (run_log). Returns dataclasses, never prints.
    """

    _LIST_PRICES = GLUE_PRICES

    def __init__(self, session: Any = None, *, region: str | None = None, profile: str | None = None,  # noqa: PLR0913
                 client: Any = None, clients: dict[str, Any] | None = None, prices: dict[str, float] | None = None):
        super().__init__(session, region=region, profile=profile, prices=prices)
        self._clients = dict(clients or {})
        self._lock = threading.Lock()
        self.max_workers = 8
        self.metrics_read = 0
        self.client = client or self._clients.get("glue") or self.session.client("glue", config=self._config)

    def _cloudwatch(self) -> Any:
        return self._cached_client("cloudwatch", lambda: self.session.client("cloudwatch", config=self._config))

    def _logs(self) -> Any:
        return self._cached_client("logs", lambda: self.session.client("logs", config=self._config))

    @staticmethod
    def _try(errors: dict[str, str], section: str, read: Callable[[], Any], otherwise: Any) -> Any:
        """
        What `read` returns, or `otherwise` with the refusal noted under `section`.
        """
        try:
            return read()
        except (ClientError, BotoCoreError) as exc:
            errors[section] = _error_name(exc)
            return otherwise

    def job_names(self) -> list[str]:
        """
        Every job's name (ListJobs).
        """
        return self._paginate("list_jobs", "JobNames")

    def triggers(self) -> dict[str, list[GlueTrigger]]:
        """
        The region's triggers, by the name of each job they start.
        """
        by_job: dict[str, list[GlueTrigger]] = defaultdict(list)
        for raw in self._paginate("get_triggers", "Triggers"):
            trigger = parse_trigger(raw)
            for name in trigger.jobs:
                by_job[name].append(trigger)
        return by_job

    def jobs(self, *, days: int = LIST_DAYS, until: date | None = None) -> RegionJobs:
        """
        Every job with the triggers that start it. Their runs come with add_runs(): the ones of the last `days`, or of
        those up to the day `until`.
        """
        starts, ends = listed_window(days, until)
        region = RegionJobs(self.region)
        started_by = self._try(region.errors, "triggers", self.triggers, {})
        for raw in self._paginate("get_jobs", "Jobs"):
            job = parse_job(raw)
            region.jobs.append(JobFacts(job, self.region, triggers=started_by.get(job.name, []), until=ends or _utcnow(),
                                        since=starts, errors=dict(region.errors)))
        return region

    def add_runs(self, jobs: list[JobFacts], *, most: int = RUNS_IN_LIST) -> None:
        """
        Fills in each job's runs in its window, its newest `most`. A refusal is noted in the job's errors.
        """
        self._map(lambda facts: self._fill_runs(facts, most), jobs)

    def _fill_runs(self, facts: JobFacts, most: int) -> None:
        def read() -> tuple[list[GlueRun], bool]:
            return self._runs_of(facts.job.name, facts.since, facts.until, most)

        found = self._try(facts.errors, "runs", read, None)
        if found is not None:
            facts.runs, facts.is_cut = found
            facts.has_runs_read = True

    def _runs_of(self, name: str, since: datetime | None, until: datetime | None,
                 most: int) -> tuple[list[GlueRun], bool]:
        """
        A job's runs that started in a window, newest first, and whether there were more than `most`. Glue lists them
        newest first, so reading stops at the first one before the window.
        """
        kept: list[GlueRun] = []
        token = ""
        while True:
            more = {"NextToken": token} if token else {}
            answer = self.client.get_job_runs(JobName=name, MaxResults=_RUNS_PER_CALL, **more)
            runs = [parse_run(raw) for raw in answer.get("JobRuns", [])]
            for run in runs:
                is_older = bool(since and run.started and run.started < since and not run.is_going)
                if is_older:
                    return kept, False
                if until is None or run.started is None or run.started <= until:
                    kept.append(run)
                if len(kept) > most:
                    return kept[:most], True
            token = answer.get("NextToken", "")
            if not token:
                return kept, False

    def _named(self, name: str) -> GlueJob:
        try:
            return parse_job(self.client.get_job(JobName=name)["Job"])
        except ClientError as exc:
            if _error_code(exc) not in _MISSING:
                raise
            return self._closest(name, exc)

    def _closest(self, name: str, missing: ClientError) -> GlueJob:
        """
        The job whose name differs from `name` only by case, else a _Hint with the closest names.
        """
        try:
            names = self.job_names()
        except (ClientError, BotoCoreError):
            names = []
        real = same_name(name, names)
        if real not in (None, name):
            return parse_job(self.client.get_job(JobName=real)["Job"])
        raise _Hint(f"There's no Glue job called {name} in {self.region}."
                    f"{did_you_mean(close_names(name, names))}") from missing

    def job(self, name: str, *, since: datetime | None = None, until: datetime | None = None) -> JobFacts:
        """
        One job with what starts it, its runs in the window (the last LIST_DAYS days unless given) and the Spark metrics
        of its newest run that worked and was measured. Raises _Hint when there's no such job.
        """
        now = _utcnow()
        job = self._named(name)
        ends = min(until or now, now)
        facts = JobFacts(job, self.region, since=since or ends - timedelta(days=LIST_DAYS), until=ends)
        facts.triggers = self._try(facts.errors, "triggers", lambda: self.triggers().get(job.name, []), [])
        self._fill_runs(facts, RUNS_ON_PAGE)
        measured = next((run for run in facts.runs if run.is_good and self._is_measured(job, run)), None)
        if measured is not None:
            facts.points = self._try(facts.errors, "metrics", lambda: self._points(measured), [])
            facts.measured = measured.id if facts.points else ""
        return facts

    @staticmethod
    def _is_measured(job: GlueJob, run: GlueRun) -> bool:
        return job.is_spark and (job.is_set("--enable-metrics") or "--enable-metrics" in run.settings)

    def _points(self, run: GlueRun) -> list[MetricPoint]:
        """
        A run's Spark metrics from CloudWatch, a point a minute or fewer for a long one.
        """
        if run.started is None:
            return []
        end = (run.ended or _utcnow()) + _METRIC_LAG
        seconds = (end - run.started).total_seconds()
        period = max(_SHORTEST_PERIOD, -(-int(seconds / _POINTS_MOST) // _SHORTEST_PERIOD) * _SHORTEST_PERIOD)
        dimensions = [{"Name": "JobName", "Value": run.job}, {"Name": "JobRunId", "Value": run.id},
                      {"Name": "Type", "Value": "gauge"}]
        queries = [{"Id": name, "MetricStat": {
            "Metric": {"Namespace": "Glue", "MetricName": metric, "Dimensions": dimensions}, "Period": period,
            "Stat": stat}} for name, metric, stat in _METRICS]
        pages = self._cloudwatch().get_paginator("get_metric_data").paginate(
            MetricDataQueries=queries, StartTime=run.started, EndTime=end)
        by_moment: dict[datetime, dict[str, float]] = defaultdict(dict)
        for page in pages:
            for result in page["MetricDataResults"]:
                for moment, value in zip(result["Timestamps"], result["Values"]):
                    by_moment[moment][result["Id"]] = value
        self.metrics_read += len(_METRICS)
        return [MetricPoint(moment, **by_moment[moment]) for moment in sorted(by_moment)]

    def run_status(self, name: str, run_id: str) -> GlueRun:
        """
        One run as it stands now, in one GetJobRun. Raises _Hint when Glue has no such run.
        """
        try:
            return parse_run(self.client.get_job_run(JobName=name, RunId=run_id)["JobRun"])
        except ClientError as exc:
            if _error_code(exc) in _MISSING:
                raise _Hint(f"Glue has no run {run_id} of {name} in {self.region}: it forgets one after 90 days.") from exc
            raise

    def run(self, name: str, run_id: str) -> RunFacts:
        """
        One run, with the job's runs over the 30 days before it (to say what's usual and what changed) and those since,
        and its Spark metrics when it was measured. Raises _Hint when there's no such job or run.
        """
        job = self._named(name)
        run = self.run_status(job.name, run_id)
        facts = JobFacts(job, self.region, until=_utcnow())
        facts.since = (run.started or _utcnow()) - _AROUND
        self._fill_runs(facts, _AROUND_RUNS)
        found = RunFacts(run, facts, errors=dict(facts.errors))
        if self._is_measured(job, run):
            found.points = self._try(found.errors, "metrics", lambda: self._points(run), [])
        return found

    @staticmethod
    def _log_groups(job: GlueJob, run: GlueRun) -> list[tuple[str, str]]:
        """
        The log groups a run may have written to, each with what's in it: what the script printed, then the errors and
        Spark's own lines, then the continuous log of Glue 4.0 and before.
        """
        settings = {**job.settings, **run.settings}
        base = _PYTHON_GROUP if job.kind == PYTHON_SHELL else _SPARK_GROUP
        base = settings.get("--custom-logGroup-prefix") or run.log_group or base
        base = base.rstrip("/")
        groups = [(f"{base}/error", "Errors"), (f"{base}/output", "Output")]
        if job.kind != PYTHON_SHELL:
            groups.append((settings.get("--continuous-log-logGroup") or f"{_SPARK_GROUP}/{_CONTINUOUS}", "Continuous"))
        return groups

    def _streams(self, job: GlueJob, run: GlueRun) -> list[LogStream]:
        """
        The streams a run wrote, the driver's before its workers'.
        """
        settings = {**job.settings, **run.settings}
        prefix = settings.get("--custom-logStream-prefix") or run.id
        streams = []
        for group, title in self._log_groups(job, run):
            for name in self._stream_names(group, prefix):
                rest = name[len(prefix):].strip("-_")
                is_driver = rest in ("", "driver")
                if rest.startswith("attempt") or "progress" in rest:
                    continue
                label = title if is_driver else f"{title}, worker {rest.removeprefix('executor').strip('-_') or rest}"
                streams.append((not is_driver, LogStream(f"{group}|{name}", label, group, name)))
        return [stream for _, stream in sorted(streams, key=lambda pair: pair[0])]

    def _stream_names(self, group: str, prefix: str) -> list[str]:
        try:
            answer = self._logs().describe_log_streams(logGroupName=group, logStreamNamePrefix=prefix,
                                                       limit=_STREAMS_MOST)
        except ClientError as exc:
            if _error_code(exc) in _NO_GROUP:
                return []
            raise
        return [stream["logStreamName"] for stream in answer.get("logStreams", [])]

    def run_log(self, name: str, run_id: str, stream: str = "", *, lines: int = LOG_LINES) -> RunLog:
        """
        The last lines of one of a run's log streams: the one whose key is `stream`, else its errors for a run that
        failed and its output for one that didn't. `missing` says why there are none. Raises _Hint when there's no such
        job or run, or stream.
        """
        job = self._named(name)
        run = self.run_status(job.name, run_id)
        log = RunLog(self._streams(job, run))
        if not log.streams:
            log.missing = "It wrote no log yet." if run.is_going else \
                "It wrote no log, or its log group has since deleted it: it may have stopped before its script began."
            return log
        wanted = "Errors" if run.is_failed else "Output"
        picked = next((each for each in log.streams if each.key == stream), None) if stream else \
            next((each for each in log.streams if each.label == wanted), log.streams[0])
        if picked is None:
            raise _Hint("The run has no such log stream.")
        log.picked = picked.key
        answer = self._logs().get_log_events(logGroupName=picked.group, logStreamName=picked.name, limit=lines,
                                             startFromHead=False)
        log.lines = [LogLine(_from_ms(event["timestamp"]), text) for event in answer["events"]
                     for text in event["message"].rstrip("\n").split("\n")]
        if not log.lines:
            log.missing = "Nothing was written to this one."
        return log
