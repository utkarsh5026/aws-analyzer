"""
An in-memory AWS Glue for the tests and the web page's demo: acme's ETL jobs, one in each state the pages know (failing
since its script was saved, running out of memory now and then, far too many workers, a Glue version that's gone, a
trigger switched off, running slower than usual, a streaming job, a small healthy one), their runs, their Spark metrics in
CloudWatch and the lines their runs logged. Every request and answer is checked against the service model, as
fake_stepfunctions' are. moto has Glue jobs, but its runs never fail. (fake_athena.py has the Glue Data Catalog.)
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from botocore.exceptions import ClientError

from fake_stepfunctions import ACCOUNT, REGION, _Checked

SCRIPTS = f"s3://aws-glue-assets-{ACCOUNT}-{REGION}/scripts"
ORDERS, CLICKS, DEDUPE, INVENTORY = "orders-daily-etl", "clickstream-sessions", "customer-dedupe", "inventory-snapshot"
PARTNER, STREAM, FINANCE, FEATURES = "partner-feed-load", "events-to-lake", "finance-month-end", "ml-features-build"
SECRET_VALUE = "never-shown-anywhere"
NO_COLUMN = ("Error Category: QUERY_ERROR; Failed Line Number: 41; AnalysisException: [UNRESOLVED_COLUMN.WITH_SUGGESTION] A "
             "column, variable, or function parameter with name `discount_code` cannot be resolved. Did you mean one of the "
             "following? [`discount`, `order_id`, `customer_id`, `currency`, `total`].")
NO_MEMORY = ("Error Category: OUT_OF_MEMORY_ERROR; Failed Line Number: 63; An error occurred while calling "
             "o187.pyWriteDynamicFrame. Job aborted due to stage failure: ExecutorLostFailure (executor 7 exited caused by "
             "one of the running tasks) Reason: Command failed with exit code 137")
DENIED = ("Error Category: PERMISSION_ERROR; An error occurred while calling o95.parquet. User: "
          f"arn:aws:sts::{ACCOUNT}:assumed-role/glue-partner/GlueJobRunnerSession is not authorized to perform: "
          "s3:PutObject on resource: \"arn:aws:s3:::acme-lake/partners/\" (Service: Amazon S3; Status Code: 403)")
_LIST_MOST = 200


def run_id(seed: str) -> str:
    """
    A run's ID, the same for the same words each time.
    """
    return f"jr_{uuid.uuid5(uuid.NAMESPACE_DNS, seed).hex}{uuid.uuid5(uuid.NAMESPACE_URL, seed).hex}"


@dataclass
class World:
    """
    What the fake Glue holds: jobs, triggers and runs as Glue gives them, each measured run's metrics (metric name -> its
    values over the run) and each log stream's lines, by (group, stream).
    """

    now: datetime
    jobs: dict[str, dict[str, Any]] = field(default_factory=dict)
    triggers: list[dict[str, Any]] = field(default_factory=list)
    runs: list[dict[str, Any]] = field(default_factory=list)
    metrics: dict[str, dict[str, list[float]]] = field(default_factory=dict)
    logs: dict[tuple[str, str], list[tuple[datetime, str]]] = field(default_factory=dict)

    def ago(self, hours: float) -> datetime:
        return self.now - timedelta(hours=hours)

    def add_job(self, name: str, version: str, workers: tuple[str, int], *, kind: str = "glueetl",  # noqa: PLR0913
                python: str = "3", changed: float = 24 * 60, arguments: dict[str, str] | None = None,
                **more: Any) -> dict[str, Any]:
        """
        A job of `workers` (type, how many), last changed `changed` hours ago.
        """
        worker_type, count = workers
        size = {"WorkerType": worker_type, "NumberOfWorkers": count} if worker_type else {"MaxCapacity": 0.0625}
        self.jobs[name] = {
            "Name": name, "Role": f"arn:aws:iam::{ACCOUNT}:role/glue-etl", "CreatedOn": self.ago(24 * 400),
            "LastModifiedOn": self.ago(changed), "ExecutionProperty": {"MaxConcurrentRuns": 1},
            "Command": {"Name": kind, "ScriptLocation": f"{SCRIPTS}/{name}.py", "PythonVersion": python},
            "DefaultArguments": {"--job-language": "python", "--enable-metrics": "true",
                                 "--TempDir": f"s3://aws-glue-assets-{ACCOUNT}-{REGION}/temporary/", **(arguments or {})},
            "MaxRetries": 0, "Timeout": 120, "GlueVersion": version, "ExecutionClass": "STANDARD", **size, **more,
        }
        return self.jobs[name]

    def add_trigger(self, name: str, job: str, *, schedule: str = "", after: str = "", state: str = "ACTIVATED") -> None:
        """
        A trigger that starts `job` on a schedule, or after another job.
        """
        made: dict[str, Any] = {"Name": name, "State": state, "Actions": [{"JobName": job}],
                                "Type": "SCHEDULED" if schedule else "CONDITIONAL"}
        if schedule:
            made["Schedule"] = schedule
        if after:
            condition = {"LogicalOperator": "EQUALS", "JobName": after, "State": "SUCCEEDED"}
            made["Predicate"] = {"Logical": "ANY", "Conditions": [condition]}
        self.triggers.append(made)

    def add_run(self, job: str, *, hours: float, minutes: float, state: str = "SUCCEEDED",  # noqa: PLR0913
                error: str = "", trigger: str = "", retry_of: dict[str, Any] | None = None,
                **more: Any) -> dict[str, Any]:
        """
        A run that started `hours` ago and took `minutes` (so far, for one still running).
        """
        made, started = self.jobs[job], self.ago(hours)
        size = {key: made[key] for key in ("WorkerType", "NumberOfWorkers", "MaxCapacity") if key in made}
        run = {
            "Id": run_id(f"{job} {hours}"), "Attempt": 0, "JobName": job, "StartedOn": started, "JobRunState": state,
            "LastModifiedOn": started + timedelta(minutes=minutes), "ExecutionTime": round(minutes * 60),
            "Timeout": made["Timeout"], "GlueVersion": made["GlueVersion"], "ExecutionClass": made["ExecutionClass"],
            "LogGroupName": "/aws-glue/python-jobs" if made["Command"]["Name"] == "pythonshell" else "/aws-glue/jobs",
            **size, **more,
        }
        if state not in ("RUNNING", "STARTING", "WAITING"):
            run["CompletedOn"] = started + timedelta(minutes=minutes + 0.6)
        if error:
            run["ErrorMessage"] = error
        if trigger:
            run["TriggerName"] = trigger
        if retry_of:
            run |= {"Id": f"{retry_of['Id']}_attempt_1", "Attempt": 1, "PreviousRunId": retry_of["Id"]}
        self.runs.append(run)
        return run

    def log(self, run: dict[str, Any], kind: str, lines: list[str], *, worker: str = "") -> None:
        """
        The lines a run wrote to its 'error' or 'output' group, spread over the time it ran, the last at its end.
        """
        started, seconds = run["StartedOn"], run["ExecutionTime"]
        step = seconds / max(len(lines), 1)
        stamped = [(started + timedelta(seconds=step * (place + 1)), text) for place, text in enumerate(lines)]
        self.logs[(f"{run['LogGroupName']}/{kind}", f"{run['Id']}{worker}")] = stamped


_ORDERS_TRACEBACK = """Traceback (most recent call last):
  File "/tmp/orders-daily-etl.py", line 58, in <module>
    main()
  File "/tmp/orders-daily-etl.py", line 41, in main
    priced = orders.withColumn("net", F.col("total") - F.col("discount_code"))
  File "/opt/amazon/spark/python/lib/pyspark.zip/pyspark/sql/dataframe.py", line 5176, in withColumn
    return DataFrame(self._jdf.withColumn(colName, col._jc), self.sparkSession)
pyspark.errors.exceptions.captured.AnalysisException: [UNRESOLVED_COLUMN.WITH_SUGGESTION] A column, variable, or function \
parameter with name `discount_code` cannot be resolved. Did you mean one of the following? [`discount`, `order_id`, \
`customer_id`, `currency`, `total`]."""


def _orders_logs(world: World, run: dict[str, Any]) -> None:
    world.log(run, "error", [
        "INFO SparkContext: Running Spark version 3.5.4-amzn-0",
        "INFO GlueContext: Reading table acme_lake.raw_orders, 214 files",
        "INFO FileSourceStrategy: Pushed Filters: IsNotNull(order_id)",
        _ORDERS_TRACEBACK,
        "INFO SparkContext: Invoking stop() from shutdown hook",
    ])
    world.log(run, "output", ["reading raw_orders", "214 files, 1,840,221 orders", "columns: order_id, customer_id, "
                                                                                 "currency, total, discount"])


def _failing_orders(world: World) -> None:
    """
    A nightly job that has failed since its script was saved, trying again each time.
    """
    world.add_job(ORDERS, "5.0", ("G.2X", 10), changed=84, MaxRetries=1, Timeout=480,
                  Description="Cleans yesterday's orders and writes them to the lake",
                  arguments={"--source_table": "raw_orders", "--target_path": "s3://acme-lake/orders/"})
    world.add_trigger("nightly-orders", ORDERS, schedule="cron(15 2 * * ? *)")
    for day in range(27, 3, -1):
        run = world.add_run(ORDERS, hours=24 * day + 3, minutes=24 + (day * 7) % 5, trigger="nightly-orders")
        world.log(run, "output", ["reading raw_orders", "wrote 1,802,944 orders"])
    for day in (3, 2, 1, 0):
        first = world.add_run(ORDERS, hours=24 * day + 3, minutes=4.4, state="FAILED", error=NO_COLUMN,
                              trigger="nightly-orders")
        again = world.add_run(ORDERS, hours=24 * day + 2.9, minutes=4.2, state="FAILED", error=NO_COLUMN, retry_of=first)
        _orders_logs(world, first)
        _orders_logs(world, again)


def _forgetful_clicks(world: World) -> None:
    """
    A job that runs every three hours, and runs out of memory on the busy ones.
    """
    world.add_job(CLICKS, "4.0", ("G.1X", 20), arguments={"--lookback_hours": "3"})
    world.add_trigger("clicks-every-3h", CLICKS, schedule="cron(0 */3 * * ? *)")
    for place in range(80, 0, -1):
        hours = place * 3 - 1.5
        if place % 9 == 4:
            run = world.add_run(CLICKS, hours=hours, minutes=31, state="FAILED", error=NO_MEMORY, trigger="clicks-every-3h")
            world.log(run, "error", ["INFO DAGScheduler: Submitting 400 missing tasks",
                                     "ERROR TaskSchedulerImpl: Lost executor 7 on 172.31.4.19: Command "
                                     "failed with exit code 137",
                                     "INFO GlueExceptionAnalysisListener: stopping"])
            world.metrics[run["Id"]] = {
                "driver.jvm.heap.usage": [0.28] * 31,
                "ALL.jvm.heap.usage": [min(0.35 + 0.025 * minute, 0.97) for minute in range(31)],
                "ALL.system.cpuSystemLoad": [0.62 + 0.04 * (minute % 3) for minute in range(31)],
            }
        else:
            world.add_run(CLICKS, hours=hours, minutes=17 + place % 5, trigger="clicks-every-3h")


def _oversized_dedupe(world: World) -> None:
    """
    A job with far more workers than it has work for, and the 48 hours before Glue would stop a stuck run.
    """
    world.add_job(DEDUPE, "4.0", ("G.1X", 40), Timeout=2880)
    world.add_trigger("after-orders", DEDUPE, after=PARTNER)
    for day in range(27, -1, -1):
        run = world.add_run(DEDUPE, hours=24 * day + 5, minutes=38 + day % 4, trigger="after-orders")
    steps = 38
    world.metrics[run["Id"]] = {
        "driver.jvm.heap.usage": [0.22 + 0.006 * place for place in range(steps)],
        "ALL.jvm.heap.usage": [0.31 + 0.05 * (place % 4) for place in range(steps)],
        "ALL.system.cpuSystemLoad": [0.18 + 0.03 * (place % 3) for place in range(steps)],
        "numberAllExecutors": [39.0] * steps,
        "numberMaxNeededExecutors": [11.0 if 6 < place < 20 else 6.0 for place in range(steps)],
    }
    world.log(run, "output", ["customers: 4,120,884", "duplicates dropped: 18,205", "done"])


def _gone_and_off(world: World) -> None:
    """
    A job on a Glue version AWS no longer runs, and one whose trigger somebody switched off.
    """
    world.add_job(INVENTORY, "2.0", ("G.1X", 5), changed=24 * 700)
    world.add_trigger("inventory-weekly", INVENTORY, schedule="cron(0 6 ? * MON *)")
    world.add_job(FINANCE, "5.1", ("G.1X", 4), arguments={"--ledger_db_password": SECRET_VALUE})
    world.add_trigger("month-end", FINANCE, schedule="cron(0 7 1 * ? *)", state="DEACTIVATED")
    world.add_run(FINANCE, hours=24 * 54, minutes=12, trigger="month-end")


def _partner_feed(world: World) -> None:
    """
    A small Python shell job that works, once its role was let in.
    """
    world.add_job(PARTNER, "3.0", ("", 0), kind="pythonshell", python="3.9", arguments={"--partner": "globex"})
    world.add_trigger("partners-morning", PARTNER, schedule="cron(30 1 ? * MON-FRI *)")
    for day in range(27, -1, -1):
        run = world.add_run(PARTNER, hours=24 * day + 5.6, minutes=3 + day % 2, trigger="partners-morning")
        world.log(run, "output", ["fetched 12 files from globex", "wrote s3://acme-lake/partners/globex/"])


def _streaming_events(world: World) -> None:
    """
    A streaming job, up for days: its last run was stopped to deploy a new script.
    """
    world.add_job(STREAM, "5.0", ("G.025X", 4), kind="gluestreaming", changed=24 * 6, Timeout=10080)
    world.add_run(STREAM, hours=24 * 12, minutes=60 * 24 * 6, state="STOPPED")
    run = world.add_run(STREAM, hours=24 * 5.9, minutes=60 * 24 * 5.9, state="RUNNING")
    world.log(run, "output", ["batch 8496: 1,204 events", "batch 8497: 1,188 events", "batch 8498: 1,251 events"])


def _slow_features(world: World) -> None:
    """
    A job on Glue 6 that scales by itself, whose run going now has taken much longer than usual.
    """
    world.add_job(FEATURES, "6.0", ("G.1X", 20), arguments={"--scaling-profile": "balanced", "--feature_set": "churn"})
    world.add_trigger("features-daily", FEATURES, schedule="cron(0 5 * * ? *)")
    for day in range(13, 0, -1):
        world.add_run(FEATURES, hours=24 * day + 1.4, minutes=26 + day % 4, trigger="features-daily",
                      DPUSeconds=1620.0 * (6 + day % 3))
    run = world.add_run(FEATURES, hours=1.4, minutes=84, state="RUNNING", trigger="features-daily")
    steps = 80
    world.metrics[run["Id"]] = {
        "driver.jvm.heap.usage": [0.3] * steps,
        "ALL.jvm.heap.usage": [min(0.4 + 0.012 * place, 0.93) for place in range(steps)],
        "ALL.system.cpuSystemLoad": [0.71 if place < 20 else 0.09 for place in range(steps)],
        "numberAllExecutors": [min(2.0 + place, 14.0) if place < 22 else 2.0 for place in range(steps)],
        "numberMaxNeededExecutors": [14.0 if place < 20 else 1.0 for place in range(steps)],
    }
    world.log(run, "output", ["customers: 4,120,884", "joining 14 feature tables", "stage 22: 1 task of 200 left"])


def acme(now: datetime | None = None) -> World:
    """
    acme's Glue jobs, as of `now`.
    """
    world = World((now or datetime.now(timezone.utc)).replace(microsecond=0))
    for add in (_failing_orders, _forgetful_clicks, _oversized_dedupe, _gone_and_off, _partner_feed, _streaming_events,
                _slow_features):
        add(world)
    world.runs.sort(key=lambda run: run["StartedOn"], reverse=True)
    return world


class FakeGlueJobs(_Checked):
    """
    Glue's read operations about jobs, their triggers and runs, over a World.
    """

    service = "glue"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _missing(self, kind: str, operation: str) -> ClientError:
        return ClientError({"Error": {"Code": "EntityNotFoundException", "Message": f"{kind} not found"}}, operation)

    def _list_jobs(self, **params: Any) -> dict[str, Any]:
        return {"JobNames": list(self.world.jobs)}

    def _get_jobs(self, **params: Any) -> dict[str, Any]:
        return {"Jobs": list(self.world.jobs.values())}

    def _get_job(self, JobName: str) -> dict[str, Any]:
        if JobName not in self.world.jobs:
            raise self._missing("Job", "GetJob")
        return {"Job": self.world.jobs[JobName]}

    def _get_triggers(self, **params: Any) -> dict[str, Any]:
        return {"Triggers": self.world.triggers}

    def _get_job_runs(self, JobName: str, MaxResults: int = _LIST_MOST, NextToken: str = "0") -> dict[str, Any]:
        if JobName not in self.world.jobs:
            raise self._missing("Job", "GetJobRuns")
        runs = [run for run in self.world.runs if run["JobName"] == JobName]
        start = int(NextToken)
        page = {"JobRuns": runs[start:start + MaxResults]}
        return {**page, "NextToken": str(start + MaxResults)} if start + MaxResults < len(runs) else page

    def _get_job_run(self, JobName: str, RunId: str, **params: Any) -> dict[str, Any]:
        found = next((run for run in self.world.runs if (run["JobName"], run["Id"]) == (JobName, RunId)), None)
        if found is None:
            raise self._missing("Job run", "GetJobRun")
        return {"JobRun": found}


class FakeGlueMetrics(_Checked):
    """
    CloudWatch's Glue numbers for the runs measured, a value a period.
    """

    service = "cloudwatch"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _values(self, metric: dict[str, Any]) -> list[float]:
        by_name = {each["Name"]: each["Value"] for each in metric["Dimensions"]}
        kept = self.world.metrics.get(by_name["JobRunId"], {})
        return next((values for name, values in kept.items() if metric["MetricName"].endswith(name)), [])

    def _get_metric_data(self, MetricDataQueries: list[dict[str, Any]], StartTime: datetime, EndTime: datetime,
                         **params: Any) -> dict[str, Any]:
        results = []
        for query in MetricDataQueries:
            stat = query["MetricStat"]
            values, period = self._values(stat["Metric"]), stat["Period"]
            moments = [StartTime + timedelta(seconds=period * place) for place in range(len(values))]
            results.append({"Id": query["Id"], "Label": query["Id"], "StatusCode": "Complete",
                            "Timestamps": [moment for moment in moments if moment <= EndTime],
                            "Values": [value for moment, value in zip(moments, values) if moment <= EndTime]})
        return {"MetricDataResults": results}


class FakeGlueLogs(_Checked):
    """
    CloudWatch Logs with the streams the runs wrote.
    """

    service = "logs"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _missing_group(self, operation: str) -> ClientError:
        words = "The specified log group does not exist."
        return ClientError({"Error": {"Code": "ResourceNotFoundException", "Message": words}}, operation)

    def _describe_log_streams(self, logGroupName: str, logStreamNamePrefix: str = "", limit: int = 50,
                              **params: Any) -> dict[str, Any]:
        names = [stream for group, stream in self.world.logs if group == logGroupName]
        if not names:
            raise self._missing_group("DescribeLogStreams")
        found = sorted(name for name in names if name.startswith(logStreamNamePrefix))
        return {"logStreams": [{"logStreamName": name} for name in found[:limit]]}

    def _get_log_events(self, logGroupName: str, logStreamName: str, limit: int = 100, **params: Any) -> dict[str, Any]:
        lines = self.world.logs.get((logGroupName, logStreamName))
        if lines is None:
            raise self._missing_group("GetLogEvents")
        events = [{"timestamp": round(at.timestamp() * 1000), "message": text, "ingestionTime": 0}
                  for at, text in lines[-limit:]]
        return {"events": events, "nextForwardToken": "f", "nextBackwardToken": "b"}


def clients(world: World) -> dict[str, Any]:
    """
    The clients GlueAnalyzer reads through, over one World.
    """
    return {"glue": FakeGlueJobs(world), "cloudwatch": FakeGlueMetrics(world), "logs": FakeGlueLogs(world)}
