"""
The permissions an execution needs, worked out before it starts: yours to start it, and its state machine's role's for
what each state calls. A role that may not call the last state stops the execution there, with the states before it
already done. Pure: StepFunctionsAnalyzer.start_access asks IAM about them.
"""

from __future__ import annotations

from ..._kit.preflight import PermissionNeed
from ..models import Callee, StateDef, StateMachine

START = "states:StartExecution"
START_PERMISSIONS: dict[str, tuple[str, ...]] = {"start_execution": (START,)}
_INVOKE = "lambda:InvokeFunction"
_ARN_OF = {
    "function": "arn:{partition}:lambda:{region}:{account}:function:{name}",
    "table": "arn:{partition}:dynamodb:{region}:{account}:table/{name}",
    "queue": "arn:{partition}:sqs:{region}:{account}:{name}",
    "topic": "arn:{partition}:sns:{region}:{account}:{name}",
    "state_machine": "arn:{partition}:states:{region}:{account}:stateMachine:{name}",
    "bus": "arn:{partition}:events:{region}:{account}:event-bus/{name}",
    "job": "arn:{partition}:glue:{region}:{account}:job/{name}",
}
_CALLS_CHECKED = {
    ("function", "invoke"), ("queue", "sendMessage"), ("topic", "publish"), ("state_machine", "startExecution"),
    ("bus", "putEvents"), ("job", "startJobRun"),
    *(("table", action) for action in ("getItem", "putItem", "updateItem", "deleteItem", "query", "scan")),
}
_VERBS = {"invoke": "run", "sendMessage": "send to", "publish": "publish to", "startExecution": "start",
          "putEvents": "send events to", "startJobRun": "start", "getItem": "read from", "query": "read from",
          "scan": "read from"}
_WRITES_TO = "write to"
_NAMED_MOST = 2


def start_need(machine: StateMachine) -> PermissionNeed:
    return PermissionNeed(START, f"start {machine.name}", (machine.arn,), machine.arn)


def certain_states(machine: StateMachine) -> set[str]:
    """
    The paths of the states every execution reaches when nothing fails: from the first one on, up to a Choice.
    """
    top = {state.name: state for state in machine.states if not state.depth}
    found: set[str] = set()
    state = top.get(machine.start_at)
    while state is not None and state.path not in found:
        found.add(state.path)
        goes_on = state.next and not state.end and state.type != "Choice"
        state = top.get(state.next[0]) if goes_on else None
    return found


def _permission_of(callee: Callee) -> str:
    if callee.kind == "function":
        return _INVOKE
    return f"{callee.service}:{callee.action[:1].upper()}{callee.action[1:]}"


def _arn(callee: Callee, machine_arn: str) -> str:
    """
    The ARN of what a state calls, from the ARN it's named by or from its name, in the state machine's own region and
    account unless it says others.
    """
    if callee.reference.startswith("arn:"):
        return callee.reference
    _, partition, _, region, account = machine_arn.split(":")[:5]
    return _ARN_OF[callee.kind].format(partition=partition, region=callee.region or region,
                                       account=callee.account or account, name=callee.name)


def _named_states(states: list[StateDef]) -> str:
    names = [state.name for state in states[:_NAMED_MOST]]
    others = len(states) - len(names)
    return f"{', '.join(names)} and {others} more" if others else " and ".join(names)


def _role_need(callee: Callee, states: list[StateDef], machine: StateMachine, certain: set[str]) -> PermissionNeed:
    arn = _arn(callee, machine.arn)
    named = _named_states(states)
    is_certain = any(state.path in certain for state in states)
    lost = "" if is_certain else f"An execution that gets to {named} would stop there."
    verb = _VERBS.get(callee.action, _WRITES_TO)
    return PermissionNeed(_permission_of(callee), f"{verb} {callee.name} in {named}", (arn,), arn, lost)


def role_run_needs(machine: StateMachine) -> list[PermissionNeed]:
    """
    What the state machine's role needs for the calls whose permission and target its definition names, each once. A
    state every execution reaches can't go without; one behind a Choice, or inside a Map or a Parallel, may not be
    reached. Left out: a target picked at run time, a call made with another role's credentials, and services whose
    permissions don't follow from the call.
    """
    callers: dict[tuple[str, str], tuple[Callee, list[StateDef]]] = {}
    for state in machine.states:
        for callee in [] if state.borrows_role else state.calls:
            if callee.name and (callee.kind, callee.action) in _CALLS_CHECKED:
                key = _permission_of(callee), _arn(callee, machine.arn)
                callers.setdefault(key, (callee, []))[1].append(state)
    certain = certain_states(machine)
    return [_role_need(callee, states, machine, certain) for callee, states in callers.values()]
