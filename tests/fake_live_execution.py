"""
Executions that are still running, for the tests and the demo: a state machine that charges a card, reserves stock and
checks for fraud side by side, then resizes an order's images four at a time, and an execution of it whose history and
log lines appear as the clock reaches them, as they would from AWS. 'retry' is one whose seventh image needs a second
try, 'fails' one whose seventh image never fits in memory, and 'crowd' one with 200 images, twenty at a time.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta, timezone
from typing import Any

from fake_stepfunctions import ACCOUNT, REGION, FakeRun, FakeStepFunctions, History, function_arn, invoke, throttled

MACHINE = "order-fulfilment"

KINDS = ("usual", "retry", "fails", "crowd")

THROTTLE_RETRY = {"ErrorEquals": ["Lambda.TooManyRequestsException"], "IntervalSeconds": 1, "MaxAttempts": 2,
                  "BackoffRate": 2}

STOCK = {"TableName": "stock", "Key": {"sku": {"S": "SKU-118"}}}

NOTICE = {"TopicArn": f"arn:aws:sns:{REGION}:{ACCOUNT}:order-updates", "Message": "Your order is on its way"}

DEFINITION = {
    "Comment": "Charges, reserves and checks an order at once, then resizes its images and tells the customer",
    "StartAt": "ValidateOrder",
    "States": {
        "ValidateOrder": invoke("validate-order", Next="Prepare"),
        "Prepare": {"Type": "Parallel", "Next": "ProcessItems", "Branches": [
            {"StartAt": "ChargeCard", "States": {"ChargeCard": invoke("charge-card", Retry=[THROTTLE_RETRY], End=True)}},
            {"StartAt": "ReserveStock", "States": {
                "ReserveStock": {"Type": "Task", "Resource": "arn:aws:states:::dynamodb:updateItem",
                                 "Parameters": STOCK, "Next": "PickWarehouse"},
                "PickWarehouse": invoke("pick-warehouse", End=True)}},
            {"StartAt": "FraudCheck", "States": {"FraudCheck": invoke("fraud-check", End=True)}}]},
        "ProcessItems": {"Type": "Map", "ItemsPath": "$.images", "MaxConcurrency": 4, "ItemProcessor": {
            "StartAt": "ResizeImage", "States": {"ResizeImage": invoke("image-resizer", End=True, Retry=[
                {"ErrorEquals": ["States.TaskFailed"], "IntervalSeconds": 2, "MaxAttempts": 1}])}},
            "Next": "NotifyCustomer"},
        "NotifyCustomer": {"Type": "Task", "Resource": "arn:aws:states:::sns:publish", "Parameters": NOTICE,
                           "End": True},
    },
}

Says = list[tuple[float, str, str, dict[str, Any]]]
"""
What a run logs: seconds after it starts, level, message and the line's other fields.
"""


@dataclass
class Run:
    """
    One try of a Lambda task: how long it ran, what it logged, its memory, and its error when it failed. throttled is
    a try Lambda had no room for: it logs nothing.
    """

    seconds: float
    says: Says = field(default_factory=list)
    used: int = 96
    memory: int = 256
    error: str = ""
    message: str = ""
    wait: float = 0.0
    throttled: bool = False


@dataclass
class Script:
    """
    An execution written as what happens when: events with the key of the one that caused each, numbered by time once
    all are there, and the log lines of its Lambda runs, (function, stream) -> [(moment, message)].
    """

    start: datetime
    kind: str = "retry"
    events: list[tuple[datetime, str, str | None, str, dict[str, Any]]] = field(default_factory=list)
    logs: dict[tuple[str, str], list[tuple[datetime, str]]] = field(default_factory=dict)
    runs: int = 0

    def add(self, at: float, key: str, cause: str | None, kind: str, **details: Any) -> str:
        self.events.append((self.start + timedelta(seconds=at), key, cause, kind, details))
        return key

    def entered(self, at: float, key: str, cause: str, kind: str, name: str, data: Any = None) -> str:
        return self.add(at, key, cause, f"{kind}StateEntered", stateEnteredEventDetails={
            "name": name, "input": json.dumps(data if data is not None else {})})

    def exited(self, at: float, key: str, cause: str, kind: str, name: str, data: Any = None) -> str:
        return self.add(at, key, cause, f"{kind}StateExited", stateExitedEventDetails={
            "name": name, "output": json.dumps(data if data is not None else {})})

    def request_id(self) -> str:
        self.runs += 1
        return f"{self.runs:08x}-{KINDS.index(self.kind):04x}-4000-8000-{int(self.start.timestamp()):012x}"

    def task(self, at: float, name: str, cause: str, service: str, action: str, parameters: dict[str, Any], *,
             seconds: float) -> tuple[float, str]:
        """
        A task of another service than Lambda. Returns when it ended and the key of its last event.
        """
        key = f"{name}@{at:.3f}"
        kind = {"resourceType": service, "resource": action}
        self.entered(at, key, cause, "Task", name)
        self.add(at + 0.01, f"{key}.scheduled", key, "TaskScheduled", taskScheduledEventDetails={
            **kind, "region": REGION, "parameters": json.dumps(parameters)})
        self.add(at + seconds, f"{key}.done", f"{key}.scheduled", "TaskSucceeded", taskSucceededEventDetails={
            **kind, "output": "{}"})
        return at + seconds, self.exited(at + seconds, f"{key}.exited", f"{key}.done", "Task", name)

    def lambda_task(self, at: float, name: str, cause: str, function: str, tries: list[Run], *,
                    data: Any = None) -> tuple[float, str]:
        """
        A Lambda task with its tries and their log lines. Returns when it ended and the key of its last event.
        """
        key = f"{name}@{at:.3f}{cause}"
        previous = self.entered(at, key, cause, "Task", name, data)
        kind = {"resourceType": "lambda", "resource": "invoke"}
        for number, run in enumerate(tries):
            at += run.wait + 0.01
            scheduled = self.add(at, f"{key}.{number}", previous, "TaskScheduled", taskScheduledEventDetails={
                **kind, "region": REGION,
                "parameters": json.dumps({"FunctionName": function_arn(function), "Payload": data or {}})})
            request_id = self.request_id()
            if not run.throttled:
                self.log(at + 0.02, function, request_id, run)
            at += run.seconds
            if run.error:
                cause_text = throttled(request_id) if run.throttled else json.dumps(
                    {"errorType": run.error, "errorMessage": run.message.format(id=request_id),
                     **({} if "{id}" in run.message else {"requestId": request_id})})
                previous = self.add(at, f"{key}.{number}.end", scheduled, "TaskFailed", taskFailedEventDetails={
                    **kind, "error": run.error, "cause": cause_text})
                continue
            output = {"Payload": {"ok": True}, "StatusCode": 200, "SdkResponseMetadata": {"RequestId": request_id}}
            previous = self.add(at, f"{key}.{number}.end", scheduled, "TaskSucceeded", taskSucceededEventDetails={
                **kind, "output": json.dumps(output)})
        if tries[-1].error:
            return at, previous
        return at, self.exited(at, f"{key}.exited", previous, "Task", name, {"ok": True})

    def log(self, at: float, function: str, request_id: str, run: Run) -> None:
        """
        A run's lines, as a function that logs JSON writes them, on a stream of its own.
        """
        start = self.start + timedelta(seconds=at)
        end = start + timedelta(seconds=run.seconds - 0.03)
        stream = f"{self.start:%Y/%m/%d}/[$LATEST]{request_id.replace('-', '')}"
        lines = [(start, f"START RequestId: {request_id} Version: $LATEST")]
        for seconds, level, message, fields in run.says:
            moment = start + timedelta(seconds=seconds)
            lines.append((moment, json.dumps({"timestamp": moment.isoformat(), "level": level, "message": message,
                                              "requestId": request_id, **fields})))
        milliseconds = (end - start).total_seconds() * 1000
        failed = f"\tStatus: error\tError Type: {run.error}" if run.error else ""
        lines += [(end, f"END RequestId: {request_id}"),
                  (end, f"REPORT RequestId: {request_id}\tDuration: {milliseconds:.2f} ms\tBilled Duration: "
                        f"{int(milliseconds) + 1} ms\tMemory Size: {run.memory} MB\tMax Memory Used: {run.used} MB"
                        f"{failed}")]
        self.logs[function, stream] = lines

    def numbered(self) -> list[dict[str, Any]]:
        """
        The events as Step Functions gives them: ordered by time, numbered from 1, each naming the one before it.
        """
        ordered = sorted(self.events, key=lambda event: event[0])
        ids = {key: number for number, (_, key, _, _, _) in enumerate(ordered, 1)}
        return [{"timestamp": moment, "type": kind, "id": ids[key], **details,
                 **({"previousEventId": ids[cause]} if cause else {})}
                for moment, key, cause, kind, details in ordered]


def _resize(item: int, seconds: float) -> Run:
    size = 2.3 + (item * 7 % 13) / 10
    return Run(seconds, [(0.1, "INFO", f"reading image-{item:02d}.png", {"size_mb": round(size, 1)}),
                         (seconds * 0.45, "INFO", "decoded", {"pixels": "4032 x 3024"}),
                         (seconds * 0.72, "INFO", "resized", {"widths": "1200, 600, 200"}),
                         (seconds * 0.94, "INFO", "wrote 3 files to S3", {"size_kb": 180 + item * 11})],
               used=380 + item * 13 % 120, memory=1024)


_OUT_OF_MEMORY = "RequestId: {id} Error: Runtime exited with error: signal: killed"


def _too_big(wait: float) -> Run:
    return Run(2.6, [(0.1, "INFO", "reading image-07.png", {"size_mb": 38.2}),
                     (1.0, "INFO", "decoding", {"pixels": "9504 x 6336"}),
                     (2.1, "WARN", "memory is nearly full", {"used_mb": 984})],
               used=1024, memory=1024, error="Runtime.ExitError", message=_OUT_OF_MEMORY, wait=wait)


def _slow_read() -> Run:
    return Run(3.1, [(0.1, "INFO", "reading image-07.png", {"size_mb": 3.1}),
                     (3.0, "ERROR", "S3 didn't answer in time", {"errorType": "ReadTimeoutError"})],
               used=140, memory=1024, error="ReadTimeoutError", message="S3 didn't answer in time")


def _item_tries(kind: str, item: int) -> list[Run]:
    seconds = 1.5 + (item * 5 % 9) / 10 if kind == "crowd" else 2.8 + (item * 5 % 7) * 0.33
    if kind == "crowd" and item in (31, 90):
        return [replace(_slow_read(), seconds=1.4, says=[(0.1, "INFO", f"reading image-{item:02d}.png", {}),
                                                         (1.3, "ERROR", "S3 didn't answer in time", {})]),
                replace(_resize(item, seconds), wait=2.0)]
    if item != 7 or kind == "usual":
        return [_resize(item, seconds)]
    return [_too_big(0), _too_big(2.0)] if kind == "fails" else [_slow_read(), replace(_resize(7, 2.9), wait=2.0)]


def _prepare(script: Script, at: float, cause: str, *, slow_fraud: bool) -> tuple[float, str]:
    """
    The Parallel state: three branches from the same moment, over when the last one is.
    """
    script.entered(at, "prepare", cause, "Parallel", "Prepare")
    script.add(at + 0.01, "prepare.started", "prepare", "ParallelStateStarted")
    begun = at + 0.02
    charge = [Run(4.0, [(0.1, "INFO", "charging the card ending 4242", {"amount": 148.20}),
                        (0.9, "INFO", "the bank asked for 3-D Secure", {}),
                        (2.2, "INFO", "still waiting for the bank", {"waited_s": 1.4}),
                        (3.6, "INFO", "payment authorised", {"payment": "pay_93fk2"})], used=112)]
    if slow_fraud:
        charge = [Run(0.05, error="Lambda.TooManyRequestsException", throttled=True), replace(charge[0], wait=1.0)]
    ended_charge = script.lambda_task(begun, "ChargeCard", "prepare.started", "charge-card", charge)
    reserved = script.task(begun, "ReserveStock", "prepare.started", "dynamodb", "updateItem", STOCK, seconds=0.08)
    ended_pick = script.lambda_task(reserved[0] + 0.01, "PickWarehouse", reserved[1], "pick-warehouse", [
        Run(2.2, [(0.2, "INFO", "4 warehouses have it", {"sku": "SKU-118"}),
                  (1.0, "INFO", "nearest is OAK-2", {"distance_km": 18}),
                  (1.8, "INFO", "held 12 units at OAK-2", {"until": "17:45"})])])
    fraud_seconds = 8.9 if slow_fraud else 5.2
    load = 2.9 if slow_fraud else 0.4
    level = "WARN" if slow_fraud else "INFO"
    ended_fraud = script.lambda_task(begun, "FraudCheck", "prepare.started", "fraud-check", [
        Run(fraud_seconds, [(0.3, "INFO", "cold start, loading model v14", {"size_mb": 212}),
                            (0.3 + load, level, f"loading the model took {load} s", {}),
                            (0.6 + load, "INFO", "built 38 features", {"orders": 17}),
                            (fraud_seconds * 0.7, "INFO", "asking the device service", {}),
                            (fraud_seconds * 0.95, "INFO", "score 0.04, allow", {"limit": 0.7})],
            used=701, memory=1024)])
    over, last = max(ended_charge, ended_pick, ended_fraud)
    script.add(over + 0.01, "prepare.done", last, "ParallelStateSucceeded")
    return over + 0.02, script.exited(over + 0.02, "prepare.exited", "prepare.done", "Parallel", "Prepare")


def _process(script: Script, at: float, cause: str, kind: str) -> tuple[float, str, bool]:
    """
    The Map state: a new item starts as soon as one of its places is free. Returns whether it failed too.
    """
    count, places = (200, 20) if kind == "crowd" else (12, 4)
    script.entered(at, "process", cause, "Map", "ProcessItems")
    script.add(at + 0.01, "process.started", "process", "MapStateStarted", mapStateStartedEventDetails={
        "length": count})
    free = [at + 0.02] * places
    ends = []
    for item in range(1, count + 1):
        free.sort()
        begun = free.pop(0)
        details = {"name": "ProcessItems", "index": item - 1}
        started = script.add(begun, f"item{item}", "process.started", "MapIterationStarted",
                             mapIterationStartedEventDetails=details)
        tries = _item_tries(kind, item)
        over, last = script.lambda_task(begun + 0.01, "ResizeImage", started, "image-resizer", tries,
                                        data={"key": f"uploads/88219/image-{item:02d}.png"})
        ending = "MapIterationFailed" if tries[-1].error else "MapIterationSucceeded"
        script.add(over + 0.005, f"item{item}.end", last, ending, **{
            f"{ending[0].lower()}{ending[1:]}EventDetails": details})
        free.append(over + 0.01)
        ends.append((over + 0.01, f"item{item}.end", bool(tries[-1].error)))
    broken = next((end for end in sorted(ends) if end[2]), None)
    if broken is not None:
        script.add(broken[0], "process.failed", broken[1], "MapStateFailed")
        return broken[0], "process.failed", True
    over, last, _ = max(ends)
    script.add(over, "process.done", last, "MapStateSucceeded")
    return over + 0.01, script.exited(over + 0.01, "process.exited", "process.done", "Map", "ProcessItems"), False


def written(kind: str, start: datetime) -> Script:
    """
    One execution of order-fulfilment from its start to its end: 'usual', 'retry', 'fails' or 'crowd'.
    """
    script = Script(start, kind)
    order = {"order_id": "88219", "customer_id": "C-4471", "amount": 14820}
    script.add(0, "start", None, "ExecutionStarted", executionStartedEventDetails={"input": json.dumps(order)})
    at, last = script.lambda_task(0.02, "ValidateOrder", "start", "validate-order", [
        Run(0.6, [(0.1, "INFO", "order 88219 has 12 items", {"total": 148.20}), (0.5, "INFO", "order is valid", {})],
            used=71)], data=order)
    at, last = _prepare(script, at + 0.01, last, slow_fraud=kind != "usual")
    at, last, has_failed = _process(script, at + 0.01, last, kind)
    if has_failed:
        script.events = [event for event in script.events if event[0] <= start + timedelta(seconds=at)]
        script.add(at + 0.01, "end", last, "ExecutionFailed", executionFailedEventDetails={
            "error": "Runtime.ExitError", "cause": "RequestId: 7 Error: Runtime exited with error: signal: killed"})
        return script
    at, last = script.task(at + 0.01, "NotifyCustomer", last, "sns", "publish", NOTICE, seconds=0.1)
    script.add(at + 0.01, "end", last, "ExecutionSucceeded", executionSucceededEventDetails={
        "output": json.dumps({"order_id": "88219", "images": 12})})
    return script


class LiveRun(FakeRun):
    """
    An execution as AWS would tell of it at the clock's moment: the events so far, and running until its last one.
    """

    def __init__(self, name: str, script: Script, clock: Callable[[], datetime]):
        self._whole = script.numbered()
        self._start, self._clock = script.start, clock
        super().__init__(MACHINE, name, "", History(script.start))

    @property
    def status(self) -> str:
        last = self._whole[-1]
        if last["timestamp"] > self._clock():
            return "RUNNING"
        return "FAILED" if last["type"] == "ExecutionFailed" else "SUCCEEDED"

    @property
    def has_begun(self) -> bool:
        return self._start <= self._clock()

    @status.setter
    def status(self, value: str) -> None:
        """
        FakeRun sets it once; the clock says it here.
        """

    @property
    def history(self) -> History:
        seen = [event for event in self._whole if event["timestamp"] <= self._clock()]
        told = History(self._start, {"order_id": "88219"})
        told.events = seen or self._whole[:1]
        told.now = told.events[-1]["timestamp"]
        return told

    @history.setter
    def history(self, value: History) -> None:
        """
        FakeRun sets it once; the clock says it here.
        """


def seed_live(fakes: dict[str, Any], logs: Any, executions: dict[str, tuple[str, datetime]]) -> None:
    """
    order-fulfilment and its executions (name -> its kind and when it starts) by the real clock, for the demo and the
    page's tests: in fake_stepfunctions.clients()'s fakes, their log lines in moto's CloudWatch Logs.
    """
    scripts = add_live(fakes["stepfunctions"], executions, lambda: datetime.now(timezone.utc))
    for name in FUNCTIONS:
        fakes["lambda"].deploys.setdefault(name, [scripts[0].start - timedelta(days=30)])
        try:
            logs.create_log_group(logGroupName=f"/aws/lambda/{name}")
        except logs.exceptions.ResourceAlreadyExistsException:
            continue
    put_logs(logs, scripts)


def add_live(fake: FakeStepFunctions, executions: dict[str, tuple[str, datetime]],
             clock: Callable[[], datetime]) -> list[Script]:
    """
    Puts order-fulfilment and its executions (name -> its kind and when it starts) in a FakeStepFunctions, with four
    usual ones that ended yesterday, and returns the scripts, whose .logs are what the Lambda functions wrote.
    """
    first = min(start for _, start in executions.values())
    fake.machines[MACHINE] = {"definition": DEFINITION, "created": first - timedelta(days=90)}
    earlier = {f"ord-80{number}": ("usual", first - timedelta(days=1, hours=number)) for number in range(4)}
    scripts = []
    for name, (kind, start) in {**earlier, **executions}.items():
        script = written(kind, start)
        fake.runs.append(LiveRun(name, script, clock))
        if name in executions:
            scripts.append(script)
    return scripts


FUNCTIONS = {"validate-order": 256, "charge-card": 256, "pick-warehouse": 256, "fraud-check": 1024,
             "image-resizer": 1024}


def put_logs(logs: Any, scripts: list[Script]) -> None:
    """
    Writes the scripts' log lines to CloudWatch Logs (moto's), the ones still to come with their own time: a read up
    to now doesn't see them yet.
    """
    for script in scripts:
        for (function, stream), lines in script.logs.items():
            group = f"/aws/lambda/{function}"
            logs.create_log_stream(logGroupName=group, logStreamName=stream)
            logs.put_log_events(logGroupName=group, logStreamName=stream, logEvents=[
                {"timestamp": int(moment.timestamp() * 1000), "message": message} for moment, message in lines])
