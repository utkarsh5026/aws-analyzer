"""
StepFunctionsAnalyzer: talks to Step Functions and CloudWatch, and returns the dataclasses in models. For a
Lambda step it reads that run's log lines through the Lambda analyzer (aws_analyzer.lambda_functions, loaded the
first time it's needed). Never prints, and never starts, stops or redrives an execution.
"""

from __future__ import annotations

import threading
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError, NoRegionError

from .._kit.analyzer import _BaseAnalyzer
from .._kit.days import day_end
from .._kit.errors import _error_code, _Hint, _NotThere
from .._kit.fmt import _as_count, _fmt_dt, _utcnow, parse_time
from .._kit.names import close_names, same_name
from .._kit.preflight import JobAccess, _PermissionAsker, as_role, job_access

from .helpers import EXECUTION_ARN_RE, FAILED_STATUSES, STATE_MACHINE_ARN_RE, execution_arn, parse_execution_ref
from .models import (
    Attempt, Execution, ExecutionDetail, ExecutionPage, FailureGroup, FailureReport, LambdaSettings, MachineNumbers,
    Overview,
    StateMachine, StepRun, TimingReport,
)
from .prices import STEPFUNCTIONS_PRICES
from .changes import _ChangeReads
from .comparing import _CompareReads
from .express import _ExpressReads
from .following import ExecutionFollower
from .analysis.start_access import role_run_needs, start_need
from .analysis import fill_detail, group_failures, parse_execution, parse_state_machine
from .analysis.story import ExecutionStory, LogLine, StoryRun, lambda_steps, merge_log, step_lines
from .analysis.timing import timing_report


_METRIC_STAT_AND_FIELD = {
    "ExecutionsStarted": ("Sum", "started"),
    "ExecutionsSucceeded": ("Sum", "succeeded"),
    "ExecutionsFailed": ("Sum", "failed"),
    "ExecutionsTimedOut": ("Sum", "timed_out"),
    "ExecutionsAborted": ("Sum", "aborted"),
    "ExecutionThrottled": ("Sum", "throttled"),
    "ExecutionTime": ("Average", "avg_ms"),
}

_DAILY_COUNTS = {
    "started": ("daily_started",),
    "failed": ("daily_failed", "daily_unsuccessful"),
    "timed_out": ("daily_unsuccessful",),
    "aborted": ("daily_unsuccessful",),
}

_DAY_SECONDS = 86_400

_QUERIES_PER_CALL = 500

_TAIL_EVENTS = 200

_LIST_PAGE = 100
_SKIPPING_PAGE = 1_000
_SKIPPING_REQUESTS = 60
_CAUSES_READ = 5

_LOG_PAD = timedelta(minutes=2)

_TIME_MATCH_LINES = 2_000

_STORY_STEPS = 12

_MOST_FUNCTIONS = 20

TIMING_SAMPLE = 20

TIMING_EVENTS = 5_000


def _lambda_module() -> Any:
    """
    aws_analyzer.lambda_functions, whose log reading a Lambda step reuses. Loaded when it's first needed, so
    importing this module loads no other analyzer.
    """
    from .. import lambda_functions

    return lambda_functions


def _run_lines(story_run: StoryRun) -> list[LogLine]:
    """
    A Lambda run's lines for an execution's log, as the Lambda reports show them (readable_line): the lines that
    report an error marked, and the REPORT line summed up.
    """
    lambda_functions = _lambda_module()
    run, step = story_run.run, story_run.step
    failing = {id(event) for event, _, _ in run.failures}
    lines = []
    for event in run.events:
        is_report = lambda_functions.parse_report(event.message) is not None
        kind = "error" if id(event) in failing else ("report" if is_report else "")
        lines.append(LogLine(event.time, step.function, lambda_functions.readable_line(event.message), step.name, kind))
    return lines


def _functions_in_maps(machine: StateMachine) -> set[str]:
    """
    The Lambda functions called from inside a Map state, whose items run side by side.
    """
    maps = [state.path for state in machine.states if state.type == "Map"]
    return {state.function for state in machine.states
            if state.function and any(state.path.startswith(f"{path} > ") for path in maps)}


class StepFunctionsAnalyzer(_ChangeReads, _CompareReads, _ExpressReads, _PermissionAsker, _BaseAnalyzer):
    """
    Pure-logic Step Functions analysis: every method returns data; nothing is printed, started or changed.

    Methods about one state machine take its name or ARN. Executions are named by their ARN, 'machine/name', or a
    name with machine=. `prices` overrides STEPFUNCTIONS_PRICES. `client` is the Step Functions client and
    `clients` other boto3 clients by service name ('stepfunctions', 'cloudwatch'). `lambda_core` is the
    LambdaAnalyzer that reads a Lambda step's logs (one is made on this session when it's first needed).
    """

    _LIST_PRICES = STEPFUNCTIONS_PRICES

    def __init__(  # noqa: PLR0913
        self,
        session: Any = None,
        *,
        region: str | None = None,
        profile: str | None = None,
        client: Any = None,
        clients: dict[str, Any] | None = None,
        prices: dict[str, float] | None = None,
        lambda_core: Any = None,
    ):
        super().__init__(session, region=region, profile=profile, prices=prices)
        self._clients: dict[str, Any] = dict(clients or {})
        if client is not None:
            self._clients["stepfunctions"] = client
        self.given_client = self._clients.get("stepfunctions")
        self._lock = threading.Lock()
        self.max_workers = 8
        self._lambda_core = lambda_core
        self._machines: dict[str, StateMachine] = {}
        self._names: dict[str, str] | None = None

    @property
    def client(self) -> Any:
        """
        The Step Functions client, made on first use so a missing region shows up as a readable error.
        """
        return self._cached_client("stepfunctions", self._make_client)

    def _make_client(self) -> Any:
        try:
            return self.session.client("stepfunctions", config=self._config)
        except NoRegionError:
            raise ValueError(
                "No AWS region is set, and state machines are regional. Pass one: "
                "StepFunctionsView(StepFunctionsAnalyzer(region='us-east-1')), or set AWS_DEFAULT_REGION."
            ) from None

    def _cloudwatch(self) -> Any:
        return self._cached_client(
            "cloudwatch", lambda: self.session.client("cloudwatch", region_name=self.region, config=self._config))

    @property
    def lambda_core(self) -> Any:
        """
        The LambdaAnalyzer that reads Lambda steps' logs and when their functions were deployed, on this analyzer's
        session (with clients={'lambda': ...}'s client when one was given).
        """
        if self._lambda_core is None:
            with self._lock:
                if self._lambda_core is None:
                    given = {"lambda": self._clients["lambda"]} if "lambda" in self._clients else None
                    self._lambda_core = _lambda_module().LambdaAnalyzer(self.session, clients=given)
        return self._lambda_core


    def list_state_machines(self) -> list[dict[str, Any]]:
        """
        Every state machine in the region as ListStateMachines returns it (name, ARN, type, creation date).
        """
        machines = self._paginate("list_state_machines", "stateMachines")
        self._names = {m["name"]: m["stateMachineArn"] for m in machines}
        return machines

    def resolve(self, ref: str) -> str:
        """
        A state machine's ARN from its name (in any case) or ARN; an unknown name raises _NotThere with the closest names.
        """
        text = (ref or "").strip()
        if STATE_MACHINE_ARN_RE.match(text):
            return text
        names = self._names if self._names is not None and text in self._names else None
        if names is None:
            self.list_state_machines()
            names = self._names or {}
        real = same_name(text, names)
        if real is not None:
            return names[real]
        close = close_names(text, names)
        hint = f" Did you mean {', '.join(repr(c) for c in close)}?" if close else ""
        raise _NotThere(f"No state machine named {text!r} in {self.region}.{hint} overview() lists them.")

    def state_machine(self, ref: str) -> StateMachine:
        """
        One state machine: its type, definition (read into states), logging and tracing.
        """
        arn = self.resolve(ref)
        if arn not in self._machines:
            described = self.client.describe_state_machine(stateMachineArn=arn)
            self._machines[arn] = parse_state_machine(described)
        return self._machines[arn]

    def access_to_start(self, ref: str) -> JobAccess:
        """
        Whether an execution would be allowed from start to end, asked before it starts: whether you may start it, and
        whether the state machine's role may make the calls its states make. IAM's simulator answers, trying nothing.
        """
        machine = self.state_machine(ref)
        needs = role_run_needs(machine) if machine.role else []
        role = self._preflight(as_role(machine.role), needs, runs="an execution") if needs else None
        return job_access(self._my_preflight([start_need(machine)]), role)

    def read_lambda_settings(self, machine: StateMachine) -> StateMachine:
        """
        The settings of the Lambda functions the state machine calls that meet its states' own: each one's timeout and
        reserved concurrency (GetFunction, side by side, at most _MOST_FUNCTIONS), and the region's concurrency
        when a Map state runs one that has none (GetAccountSettings), kept in machine.lambda_settings. A read that fails is named in
        machine.errors['lambda'], and the rest of the report still works.
        """
        names = [name for name in machine.functions if name not in machine.lambda_settings][:_MOST_FUNCTIONS]
        if not names:
            return machine
        functions = dict(zip(names, self._map(lambda name: self._lambda_function(name, machine), names)))
        in_maps = _functions_in_maps(machine)
        shares_pool = any(f is not None and not f.reserved_concurrency and name in in_maps
                          for name, f in functions.items())
        pool = self._region_concurrency(machine) if shares_pool else None
        for name, function in functions.items():
            if function is not None:
                machine.lambda_settings[name] = LambdaSettings(function.timeout, function.reserved_concurrency, pool)
        return machine

    def read_children(self, machine: StateMachine) -> StateMachine:
        """
        The state machines its tasks start (DescribeStateMachine, side by side), kept in machine.children by ARN, so
        how long each may run can be held against how long its task waits. One that can't be read (another
        account's, or refused) is named in machine.errors['children'].
        """
        arns = [arn for arn in machine.child_machines if arn not in machine.children][:_MOST_FUNCTIONS]
        for arn, child in zip(arns, self._map(lambda arn: self._child(arn, machine), arns)):
            if child is not None:
                machine.children[arn] = child
        return machine

    def read_connections(self, machine: StateMachine) -> StateMachine:
        """
        What the state machine's states call, read so its limits can be held against theirs: its Lambda functions'
        settings (read_lambda_settings()) and the state machines it starts (read_children()).
        """
        return self.read_children(self.read_lambda_settings(machine))

    def _child(self, arn: str, machine: StateMachine) -> StateMachine | None:
        try:
            return self.state_machine(arn)
        except ClientError as exc:
            machine.errors["children"] = _error_code(exc)
        except BotoCoreError as exc:
            machine.errors["children"] = type(exc).__name__
        return None

    def _lambda_function(self, name: str, machine: StateMachine) -> Any:
        try:
            return self.lambda_core.function(name)
        except ClientError as exc:
            machine.errors["lambda"] = _error_code(exc)
        except BotoCoreError as exc:
            machine.errors["lambda"] = type(exc).__name__
        return None

    def _region_concurrency(self, machine: StateMachine) -> int | None:
        try:
            return self.lambda_core.account().concurrency
        except ClientError as exc:
            machine.errors["lambda_account"] = _error_code(exc)
        except BotoCoreError as exc:
            machine.errors["lambda_account"] = type(exc).__name__
        return None

    def state_machines(self) -> tuple[list[StateMachine], dict[str, str]]:
        """
        Every state machine in the region, described, and the ones that couldn't be (name -> error code).
        """
        errors: dict[str, str] = {}

        def describe(item: dict[str, Any]) -> StateMachine | None:
            try:
                return self.state_machine(item["stateMachineArn"])
            except ClientError as exc:
                errors[item["name"]] = _error_code(exc)
                return StateMachine(name=item["name"], arn=item["stateMachineArn"], type=item.get("type", ""),
                                    created=item.get("creationDate"), errors={"describe": _error_code(exc)})

        machines = [m for m in self._map(describe, self.list_state_machines()) if m is not None]
        return machines, errors


    def numbers(self, machines: list[StateMachine], *, days: int = 7,
                until: date | None = None) -> tuple[dict[str, MachineNumbers], int]:
        """
        Each state machine's CloudWatch numbers over the last `days` whole UTC days, or those up to `until` (ARN ->
        MachineNumbers), and how many metrics were read (GetMetricData bills per metric).
        """
        end = day_end(until, _utcnow())
        start = end - timedelta(days=days)
        queries, slots = [], {}
        for i, machine in enumerate(machines):
            for j, (metric, (stat, field_name)) in enumerate(_METRIC_STAT_AND_FIELD.items()):
                query_id = f"m{i}_{j}"
                slots[query_id] = (machine.arn, field_name)
                queries.append({"Id": query_id, "MetricStat": {
                    "Metric": {"Namespace": "AWS/States", "MetricName": metric,
                               "Dimensions": [{"Name": "StateMachineArn", "Value": machine.arn}]},
                    "Period": _DAY_SECONDS, "Stat": stat}})
        numbers = {m.arn: MachineNumbers(days=days, daily_started=[0] * days, daily_failed=[0] * days,
                                         daily_unsuccessful=[0] * days, first_day=start.date(), until=until)
                   for m in machines}
        for begin in range(0, len(queries), _QUERIES_PER_CALL):
            for result in self._metric_results(queries[begin: begin + _QUERIES_PER_CALL], start, end):
                arn, field_name = slots[result["Id"]]
                _add_metric(numbers[arn], field_name, result, start)
        return numbers, len(queries)

    def _metric_results(self, queries: list[dict[str, Any]], start: datetime, end: datetime) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        params: dict[str, Any] = {"MetricDataQueries": queries, "StartTime": start, "EndTime": end}
        while True:
            answer = self._cloudwatch().get_metric_data(**params)
            results += answer.get("MetricDataResults", [])
            if not answer.get("NextToken"):
                return results
            params["NextToken"] = answer["NextToken"]

    def overview(self, *, days: int = 7) -> Overview:
        """
        Every state machine in the region with its numbers over the last `days` days. Sections that couldn't be read
        are in errors ('metrics', or a state machine's name).
        """
        machines, errors = self.state_machines()
        overview = Overview(region=self.region, days=days, machines=machines, errors=dict(errors))
        if not machines:
            return overview
        try:
            overview.numbers, overview.metrics_read = self.numbers(machines, days=days)
        except (ClientError, BotoCoreError) as exc:
            overview.errors["metrics"] = _error_code(exc) if isinstance(exc, ClientError) else type(exc).__name__
        return overview


    def executions(
        self,
        ref: str,
        *,
        status: str | None = None,
        since: Any = "7d",
        until: Any = None,
        limit: Any = 200,
    ) -> ExecutionPage:
        """
        A state machine's executions started since `since` (and before `until`), newest first, at most `limit`
        (truncated says when it stopped there). status= keeps one outcome: 'failed', 'running', 'succeeded',
        'timed_out', 'aborted'. An Express workflow's come from its log group (page.source is 'logs').
        """
        machine = self.state_machine(ref)
        start, end = parse_time(since), parse_time(until)
        cap = _as_count(limit, "limit")
        if machine.is_express:
            return self._express_page(machine, _status_filter(status), (start, end), cap)
        page = ExecutionPage(machine, since=start, until=end)
        page.executions, page.truncated = self._list_executions(machine, _status_filter(status), (start, end), cap)
        return page

    def executions_with_failures(self, ref: str, *, since: Any = "7d", until: Any = None,
                                 limit: Any = 500) -> ExecutionPage:
        """
        A state machine's newest `limit` executions since `since` (and before `until`), as executions() lists them,
        and when they stop short of `since`, every one that didn't succeed in the range too (failed, timed out or
        aborted: three more ListExecutions, at most `limit` of them), added after the newest, so a failure older than
        the newest `limit` is still listed. page.with_failures says they were added.
        """
        page = self.executions(ref, since=since, until=until, limit=limit)
        if not page.truncated or page.source != "history":
            return page
        start = page.since or datetime.min.replace(tzinfo=timezone.utc)
        failed, page.failures_truncated = self._failed_executions(page.machine, (start, page.until),
                                                                    _as_count(limit, "limit"))
        listed = {execution.arn for execution in page.executions}
        page.executions += [execution for execution in failed if execution.arn not in listed]
        page.with_failures = True
        return page

    def _list_executions(self, machine: StateMachine, status: str | None,
                         window: tuple[datetime | None, datetime | None],
                         cap: int | None) -> tuple[list[Execution], bool]:
        """
        ListExecutions newest first, page by page, until one is older than the window's start or `cap` are
        read. Step Functions can't be asked for the ones before a moment, so those that started after the window are
        read past, at most _SKIPPING_REQUESTS pages of them.
        """
        start, end = window
        found: list[Execution] = []
        params: dict[str, Any] = {"stateMachineArn": machine.arn,
                                  "maxResults": _LIST_PAGE if end is None else _SKIPPING_PAGE}
        requests = 0
        if status:
            params["statusFilter"] = status
        while True:
            answer = self.client.list_executions(**params)
            requests += 1
            for item in answer.get("executions", []):
                execution = parse_execution(item, machine.name)
                if start is not None and execution.start is not None and execution.start < start:
                    return found, False
                if end is not None and execution.start is not None and execution.start >= end:
                    continue
                if cap is not None and len(found) >= cap:
                    return found, True
                found.append(execution)
            if not answer.get("nextToken"):
                return found, False
            if not found and requests >= _SKIPPING_REQUESTS:
                raise _Hint(f"More than {requests * _SKIPPING_PAGE:,} executions of {machine.name} started after "
                            f"{_fmt_dt(end, zone=True)}, too many to read past. Pick more recent days.")
            params["nextToken"] = answer["nextToken"]

    def execution_arn(self, ref: str, *, machine: str | None = None) -> str:
        """
        An execution's ARN from its ARN, a console link, 'machine/name', or a name with machine=.
        """
        named_machine, name = parse_execution_ref(ref)
        if EXECUTION_ARN_RE.match(name):
            return name
        machine = named_machine or machine
        if not machine:
            raise _Hint(f"Which state machine is {name!r} from? Name it too: execution('<state machine>/{name}'), "
                        "or pass the execution's ARN (executions('<state machine>') lists them).")
        state_machine = self.state_machine(machine)
        if state_machine.is_express:
            raise _Hint(f"{state_machine.name} is an Express workflow, whose executions are named by their ARN: "
                        f"executions('{state_machine.name}') lists them with it.")
        return execution_arn(state_machine.arn, name)

    def execution_status(self, arn: str) -> Execution:
        """
        One Standard execution as it stands now, in one DescribeExecution, without its history.
        """
        described = self.client.describe_execution(executionArn=arn)
        return parse_execution(described, described["stateMachineArn"].rsplit(":", 1)[-1])

    def execution(self, ref: str, *, machine: str | None = None, max_events: Any = 5_000,
                  logs: bool = True, started: datetime | None = None) -> ExecutionDetail:
        """
        One execution with every step it took, read from its history (up to max_events events), and for a failed
        Lambda step that run's log lines (logs=False skips them). An Express execution is read from its state
        machine's log group: around `started` when it's known (as executions() lists it), else the last 14 days.
        """
        arn = self.execution_arn(ref, machine=machine)
        express = EXECUTION_ARN_RE.match(arn)
        if express and express.group("kind") == "express":
            detail = self._express_detail(self.state_machine(express.group("machine")), arn, started)
            return self._with_lambda_run(detail, logs)
        described = self.client.describe_execution(executionArn=arn)
        state_machine = self.state_machine(described["stateMachineArn"])
        detail = ExecutionDetail(parse_execution(described, state_machine.name), machine=state_machine)
        events, detail.partial = self._history(arn, _as_count(max_events, "max_events"))
        fill_detail(detail, events)
        return self._with_lambda_run(detail, logs)

    def _with_lambda_run(self, detail: ExecutionDetail, logs: bool) -> ExecutionDetail:
        step = detail.failed_step
        if logs and step is not None and step.function:
            detail.lambda_run, detail.lambda_note = self.lambda_run(step)
        return detail

    def _history(self, arn: str, cap: int | None, *, data: bool = True) -> tuple[list[dict[str, Any]], bool]:
        """
        An execution's events oldest first, at most `cap`, and whether there were more. data=False leaves out each
        event's input and output, which timings don't need.
        """
        events: list[dict[str, Any]] = []
        params: dict[str, Any] = {"executionArn": arn, "maxResults": 1000, "includeExecutionData": data}
        while True:
            answer = self.client.get_execution_history(**params)
            events += answer.get("events", [])
            if cap is not None and len(events) >= cap:
                return events[:cap], bool(answer.get("nextToken")) or len(events) > cap
            if not answer.get("nextToken"):
                return events, False
            params["nextToken"] = answer["nextToken"]

    def _history_tail(self, arn: str) -> list[dict[str, Any]]:
        """
        The newest events of an execution's history, where a failure is: one request whatever its length.
        """
        answer = self.client.get_execution_history(executionArn=arn, reverseOrder=True, maxResults=_TAIL_EVENTS,
                                                   includeExecutionData=True)
        return answer.get("events", [])


    def history_since(self, arn: str, after: int) -> list[dict[str, Any]]:
        """
        An execution's events after the one numbered `after` (0: every one, as many as Step Functions keeps), read
        from the newest back, so a history already read costs one request however long it is.
        """
        events: list[dict[str, Any]] = []
        params: dict[str, Any] = {"executionArn": arn, "maxResults": 1000 if not after else _TAIL_EVENTS,
                                  "reverseOrder": True, "includeExecutionData": True}
        while True:
            answer = self.client.get_execution_history(**params)
            page = answer.get("events", [])
            events += [event for event in page if event["id"] > after]
            has_reached = any(event["id"] <= after for event in page)
            if has_reached or not answer.get("nextToken"):
                return events
            params["nextToken"] = answer["nextToken"]

    def follow(self, ref: str, *, machine: str | None = None, started: datetime | None = None) -> ExecutionFollower:
        """
        An execution to watch while it runs: each .look() reads what's new in its history and in the logs of the
        Lambda functions it called, and returns its steps with the Lambda run behind each try. It reads only when
        look() is called, and nothing once the execution has ended and its last lines are in.
        """
        return ExecutionFollower(self, ref, machine=machine, started=started)

    def function_lines(self, function: str, since: datetime, until: datetime, *, region: str | None = None,
                       limit: int | None = _TIME_MATCH_LINES) -> tuple[Any, str]:
        """
        What a Lambda function logged from since to until (a LogPage from aws_analyzer.lambda_functions) and '', or
        (None, why) when it can't be read.
        """
        try:
            page = self.lambda_core.log_events(function, since=since, until=until, limit=limit, region=region)
            _raise_log_error(page)
        except _Hint as exc:
            return None, str(exc)
        except ClientError as exc:
            return None, _log_failure(exc, function)
        return page, ""

    def split_log_runs(self, events: list[Any]) -> list[Any]:
        """
        Lambda log lines grouped into the runs they belong to (LogRuns), the ones with a request ID.
        """
        return [run for run in _lambda_module().split_runs(events) if run.request_id]

    def lambda_run(self, step: StepRun) -> tuple[Any, str]:
        """
        The Lambda run behind a step's last try (a LogRun from aws_analyzer.lambda_functions) and a note on how it
        was found: by its request ID when the history has one, else by time (the run that started just after the
        try was scheduled, which may be another call's when the function runs often). (None, why) when it can't be
        read.
        """
        attempt = step.attempts[-1] if step.attempts else None
        if attempt is None or not step.function:
            return None, ""
        region = step.function_region or None
        try:
            if step.request_id:
                run = self._run_by_request(step, attempt, region)
                return run, "found by its request ID" if run else "no run with that request ID is in its logs"
            run = self._run_by_time(step, attempt, region)
            return run, ("matched by time: the history names no request ID" if run
                         else "no run started in its logs while the step ran")
        except ClientError as exc:
            return None, _log_failure(exc, step.function)
        except BotoCoreError as exc:
            return None, f"its logs couldn't be read ({type(exc).__name__})"

    def execution_story(self, detail: ExecutionDetail, *, most: int = _STORY_STEPS) -> ExecutionStory:
        """
        An execution's whole log: Step Functions' own lines and the log lines of the Lambda run behind each Lambda
        step (at most `most` steps, the failed ones first, read side by side), merged by time.
        """
        steps, skipped = lambda_steps(detail, most)
        found = self._map(self.lambda_run, steps)
        runs = [StoryRun(step, run, note) for step, (run, note) in zip(steps, found)]
        lambda_lines = [_run_lines(story_run) for story_run in runs if story_run.run is not None]
        return ExecutionStory(merge_log(step_lines(detail), *lambda_lines), runs, skipped)

    def _run_by_request(self, step: StepRun, attempt: Attempt, region: str | None) -> Any:
        ended = attempt.ended or attempt.scheduled
        page = self.lambda_core.log_events(step.function, since=attempt.scheduled - _LOG_PAD, until=ended + _LOG_PAD,
                                           request_id=step.request_id, region=region)
        _raise_log_error(page)
        runs = _lambda_module().split_runs(page.events)
        return next((run for run in runs if run.request_id == step.request_id), None)

    def _run_by_time(self, step: StepRun, attempt: Attempt, region: str | None) -> Any:
        ended = attempt.ended or attempt.scheduled
        page = self.lambda_core.log_events(step.function, since=attempt.scheduled, until=ended + _LOG_PAD,
                                           limit=_TIME_MATCH_LINES, region=region)
        _raise_log_error(page)
        runs = [run for run in _lambda_module().split_runs(page.events) if run.request_id]
        started = [run for run in runs if run.start >= attempt.scheduled - timedelta(seconds=1)]
        return min(started, key=lambda run: run.start) if started else None


    def timings(
        self,
        ref: str,
        *,
        n: Any = TIMING_SAMPLE,
        since: Any = "7d",
        until: Any = None,
        progress: Callable[..., None] | None = None,
    ) -> TimingReport:
        """
        Where a state machine's time goes: the newest `n` executions that succeeded since `since` (and started before
        `until`), each one's history
        read (GetExecutionHistory: free, but rate-limited, hence a small sample), and per state how many times it ran,
        its median and longest run, its share of the time and its tries a run. An Express workflow's are read from
        its log group, which has them only when it logs everything.
        """
        machine = self.state_machine(ref)
        start = parse_time(since) or _utcnow() - timedelta(days=7)
        end = parse_time(until)
        asked = _as_count(n, "n") or TIMING_SAMPLE
        report = TimingReport(machine, start, asked, until=end)
        if machine.is_express:
            details, report.note = self._express_timings(machine, (start, end), asked)
            report.source = "logs"
        else:
            succeeded, _ = self._list_executions(machine, "SUCCEEDED", (start, end), asked)
            details = self._timed_details(machine, succeeded, progress)
        timing_report(machine, details, report)
        report.numbers = self._numbers_or_none(machine, start, end)
        return report

    def _timed_details(self, machine: StateMachine, executions: list[Execution],
                       progress: Callable[..., None] | None) -> list[ExecutionDetail]:
        """
        Each execution's steps, read from its whole history without inputs and outputs, newest first.
        """
        def read(execution: Execution) -> ExecutionDetail:
            detail = ExecutionDetail(execution, machine=machine)
            events, detail.partial = self._history(execution.arn, TIMING_EVENTS, data=False)
            return fill_detail(detail, events)

        details = []
        for detail in self._map(read, executions):
            details.append(detail)
            if progress is not None:
                progress(len(details), len(executions))
        return details

    def _numbers_or_none(self, machine: StateMachine, start: datetime,
                         end: datetime | None = None) -> MachineNumbers | None:
        """
        A state machine's CloudWatch numbers from `start` to `end` (today when None), or None when they can't be
        read.
        """
        try:
            days = max(1, ((end or _utcnow()) - start).days)
            last_day = (end - timedelta(microseconds=1)).astimezone(timezone.utc).date() if end is not None else None
            return self.numbers([machine], days=days, until=last_day)[0].get(machine.arn)
        except (ClientError, BotoCoreError):
            return None


    def failures(
        self,
        ref: str,
        *,
        since: Any = "7d",
        until: Any = None,
        limit: Any = 50,
        progress: Callable[..., None] | None = None,
    ) -> FailureReport:
        """
        Why a state machine's executions failed since `since` (and before `until`): the newest `limit` that failed,
        timed out or were aborted, each history's end read (one request each), grouped by the state they stopped at
        and the error. An Express workflow's are read from its log group. It also reads what changed around them
        (report.changes): when the Lambda functions they stopped in were deployed, and when the definition was
        updated.
        """
        machine = self.state_machine(ref)
        start = parse_time(since) or _utcnow() - timedelta(days=7)
        end = parse_time(until)
        cap = _as_count(limit, "limit")
        if machine.is_express:
            details, truncated = self._express_failures(machine, (start, end), cap)
            report = FailureReport(machine, start, failed=[d.execution for d in details], truncated=truncated,
                                   source="logs", until=end)
        else:
            failed, truncated = self._failed_executions(machine, (start, end), cap)
            report = FailureReport(machine, start, failed=failed, truncated=truncated, until=end)
            details = self._standard_failures(machine, failed, progress)
        report.read = len(details)
        report.groups = group_failures(details, _utcnow(), express=machine.is_express)
        self._read_changes(report)
        report.numbers = self._numbers_or_none(machine, start, end)
        return report

    def _standard_failures(self, machine: StateMachine, failed: list[Execution],
                           progress: Callable[..., None] | None) -> list[ExecutionDetail]:
        def read(execution: Execution) -> ExecutionDetail:
            return fill_detail(ExecutionDetail(execution, machine=machine), self._history_tail(execution.arn))

        details = []
        for detail in self._map(read, failed):
            details.append(detail)
            if progress is not None:
                progress(len(details), len(failed))
        return details

    def recent_causes(self, machine: StateMachine, *, since: datetime, most: int = _CAUSES_READ) -> list[FailureGroup]:
        """
        Why the newest `most` executions that failed or timed out since `since` did, grouped by state and error, the
        most frequent first: the end of each one's history, or an Express workflow's log group ([] when it doesn't
        log). Lighter than failures(), which also reads what changed and CloudWatch's numbers.
        """
        if not machine.has_executions:
            return []
        if machine.is_express:
            details, _ = self._express_failures(machine, (since, None), most)
        else:
            failed = [each for status in ("FAILED", "TIMED_OUT")
                      for each in self._list_executions(machine, status, (since, None), most)[0]]
            failed.sort(key=lambda each: each.start or since, reverse=True)
            details = self._standard_failures(machine, failed[:most], None)
        return group_failures(details, _utcnow(), express=machine.is_express)

    def _failed_executions(self, machine: StateMachine, window: tuple[datetime, datetime | None],
                           cap: int | None) -> tuple[list[Execution], bool]:
        found: list[Execution] = []
        truncated = False
        for status in FAILED_STATUSES:
            executions, cut = self._list_executions(machine, status, window, cap)
            found += executions
            truncated = truncated or cut
        found.sort(key=lambda e: e.start or window[0], reverse=True)
        if cap is not None and len(found) > cap:
            return found[:cap], True
        return found, truncated


def _add_metric(numbers: MachineNumbers, field_name: str, result: dict[str, Any], start: datetime) -> None:
    """
    One metric's daily values into MachineNumbers: summed (an average is weighted by the day's executions, which
    are read first), with the counts _DAILY_COUNTS names kept per day as well.
    """
    values = list(zip(result.get("Timestamps", []), result.get("Values", [])))
    if field_name == "avg_ms":
        weights = {_day(ts, start): numbers.daily_started[_day(ts, start)] for ts, _ in values
                   if 0 <= _day(ts, start) < numbers.days}
        total_weight = sum(weights.values())
        if values and total_weight:
            numbers.avg_ms = sum(v * weights.get(_day(ts, start), 0) for ts, v in values) / total_weight
        elif values:
            numbers.avg_ms = sum(v for _, v in values) / len(values)
        return
    setattr(numbers, field_name, getattr(numbers, field_name) + int(sum(v for _, v in values)))
    for daily_name in _DAILY_COUNTS.get(field_name, ()):
        daily = getattr(numbers, daily_name)
        for ts, value in values:
            day = _day(ts, start)
            if 0 <= day < numbers.days:
                daily[day] += int(value)


def _day(moment: datetime, start: datetime) -> int:
    return int((moment - start).total_seconds() // _DAY_SECONDS)


def _status_filter(status: str | None) -> str | None:
    """
    'failed' / 'timed out' / 'TIMED_OUT' -> ListExecutions' statusFilter; None for every execution.
    """
    if not status:
        return None
    value = status.strip().upper().replace(" ", "_").replace("-", "_")
    allowed = ("RUNNING", "SUCCEEDED", "FAILED", "TIMED_OUT", "ABORTED", "PENDING_REDRIVE")
    if value not in allowed:
        raise ValueError(f"status= is one of {', '.join(a.lower() for a in allowed)}, not {status!r}")
    return value


def _raise_log_error(page: Any) -> None:
    """
    A Lambda log page that couldn't be read raises its error, so lambda_run() says why.
    """
    code = (page.errors or {}).get("logs")
    if code:
        raise ClientError({"Error": {"Code": code, "Message": code}}, "FilterLogEvents")


def _log_failure(exc: ClientError, function: str) -> str:
    """
    Why a Lambda step's run couldn't be read, in a few words: the function is gone, it has no log group, or the
    error's code.
    """
    code = _error_code(exc)
    if code == "ResourceNotFoundException" and exc.operation_name == "GetFunction":
        return f"{function} no longer exists in this region"
    if code == "ResourceNotFoundException":
        return f"{function} has no log group (/aws/lambda/{function}): it hasn't logged, or it logs elsewhere"
    return f"its logs couldn't be read ({code})"
