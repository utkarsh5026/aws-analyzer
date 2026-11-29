"""
How a function is wired, as data: what calls it, the function, and where its results, failed events and logs go and
the role it runs as. Pure: the notebook's diagram (blocks/info.py's wiring_block) and the web page's Wired to boxes
both draw from function_wiring, and a link that clashes with the function's settings (analysis/limits.py) is marked
on the box it's about, with why and the fix.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field

from ..._kit.fmt import _plural, human_size

from ..helpers import MB
from ..models import FunctionDetail, Trigger
from .functions import _source_name
from .limits import ConnectionLimit

DESTINATION_KINDS = {"sqs": "SQS queue", "sns": "SNS topic", "lambda": "Lambda function",
                     "events": "EventBridge bus", "s3": "S3 bucket"}
BIG_LOGS_KEPT_FOREVER = 100 * MB
CLASHES = "warn"
NOTHING_CALLS_IT = "Nothing calls it on its own: it's called directly (an SDK, Step Functions...)"


@dataclass
class WireNode:
    """
    One box of the diagram: what it is ('SQS queue', 'On failure', 'Logs'), its name, a line about it, its tone
    ('bad' a link that clashes with the function's settings, 'warn' something to look at, '' fine), the ARN or name
    it stands for (for a link to its page), and for a link that clashes, why and the fix.
    """

    kind: str
    name: str
    detail: str
    tone: str = ""
    arn: str = ""
    why: str = ""
    fix: str = ""


@dataclass
class Wiring:
    """
    A function's wiring, left to right: what calls it, the function (its name and what it runs), and where its
    results, failed events and logs go. `empty` is said where the callers would be when nothing calls it.
    """

    inputs: list[WireNode]
    name: str
    runs: str
    outputs: list[WireNode]
    empty: str = NOTHING_CALLS_IT
    clashes: list[str] = field(default_factory=list)


def _retries(count: int) -> str:
    if not count:
        return "no retries"
    return "1 retry" if count == 1 else f"{count} retries"


def destination(arn: str | None) -> tuple[str, str]:
    """
    (what it is, its name) for an on-success / on-failure destination or a dead-letter queue: an SQS queue, an SNS
    topic, another function...
    """
    parts = (arn or "").split(":")
    kind = DESTINATION_KINDS.get(parts[2], parts[2]) if len(parts) > 5 else ""
    return kind or "destination", _source_name(arn)[0] or (arn or "-")


def _caller_name(trigger: Trigger) -> str:
    return f"{trigger.kind} {trigger.source}".strip()


def _input_node(trigger: Trigger, clash: ConnectionLimit | None) -> WireNode:
    """
    A caller's box, marked when it's public, disabled, its last read had a problem, or its rule clashes with the
    function's settings.
    """
    is_disabled = (trigger.state or "").lower() == "disabled"
    has_problem = bool(trigger.last_result and trigger.last_result.upper().startswith("PROBLEM"))
    notes = ["anyone on the internet can call it" if trigger.public else "", "disabled" if is_disabled else "",
             trigger.detail, trigger.last_result]
    tone = "warn" if trigger.public or is_disabled or has_problem else ""
    name = trigger.source or ("anyone" if trigger.public else "-")
    node = WireNode(trigger.kind, name, "; ".join(filter(None, notes)), tone, trigger.arn or "")
    if clash is not None:
        node.tone, node.why, node.fix = "bad", clash.effect, clash.fix
    return node


def _log_node(detail: FunctionDetail) -> WireNode:
    """
    Where its logs go, how long they're kept and how much is stored, marked when big logs are kept forever.
    """
    fn, group = detail.function, detail.log_group
    if group is not None and group.retention_days is None:
        kept = "kept forever"
    elif group is not None and group.retention_days:
        kept = f"kept {_plural(group.retention_days, 'day')}"
    elif group is None and "log_group" not in detail.errors:
        kept = "no log group yet"
    else:
        kept = ""
    stored = f", {human_size(group.stored_bytes)} stored" if group is not None and group.stored_bytes else ""
    is_kept_forever = group is not None and group.retention_days is None
    is_big_forever = is_kept_forever and (group.stored_bytes or 0) >= BIG_LOGS_KEPT_FOREVER
    return WireNode("Logs", fn.log_group, (kept + stored).strip(", "), "warn" if is_big_forever else "",
                    fn.log_group)


def _failure_node(detail: FunctionDetail) -> WireNode | None:
    """
    Where its failed asynchronous events go: a destination or dead-letter queue, or nowhere (lost) when something
    calls it asynchronously; None when nothing does and none is set.
    """
    fn, config = detail.function, detail.async_config
    failure = (config.on_failure if config is not None else None) or fn.dead_letter
    asynchronous = list(dict.fromkeys(t.kind for t in detail.triggers if t.asynchronous))
    if failure:
        kind, name = destination(failure)
        retries = f"after {_retries(config.retries)}" if config is not None else ""
        return WireNode("On failure", name, f"{kind}, {retries}".rstrip(", "), "", failure)
    if asynchronous and config is not None:
        return WireNode("On failure", "nowhere: dropped",
                        f"events from {', '.join(asynchronous)} that still fail after {_retries(config.retries)} "
                        "are lost", "warn")
    return None


def _output_nodes(detail: FunctionDetail) -> list[WireNode]:
    """
    Where its results, failed events and logs go, and the role it runs as.
    """
    fn, config = detail.function, detail.async_config
    nodes = []
    if config is not None and config.on_success:
        kind, name = destination(config.on_success)
        nodes.append(WireNode("On success", name, f"{kind}: each asynchronous call's result", "", config.on_success))
    failure = _failure_node(detail)
    if failure is not None:
        nodes.append(failure)
    nodes.append(_log_node(detail))
    if fn.role:
        vpc = f" · in VPC {fn.vpc_id}" if fn.vpc_id else ""
        nodes.append(WireNode("Allowed to use", fn.role.split("/")[-1], f"its execution role{vpc}", "", fn.role))
    return nodes


def function_wiring(detail: FunctionDetail, limits: Iterable[ConnectionLimit] = ()) -> Wiring:
    """
    What calls the function and where its results, failed events and logs go, each caller whose rule clashes with
    the function's settings (a limit of tone 'warn', from connection_limits) marked 'bad' with why and the fix.
    """
    fn = detail.function
    clashes = {limit.caller: limit for limit in limits if limit.tone == CLASHES}
    inputs = [_input_node(trigger, clashes.get(_caller_name(trigger))) for trigger in detail.triggers]
    runs = " · ".join(filter(None, [fn.runtime or "container image", f"{fn.memory:,} MB", f"{fn.timeout} s timeout",
                                    fn.architecture]))
    return Wiring(inputs, fn.name, runs, _output_nodes(detail), clashes=sorted(clashes))
