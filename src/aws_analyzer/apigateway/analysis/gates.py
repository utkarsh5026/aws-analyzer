"""
The six gates every call goes through, in order, pure: the address (does this stage have the route?), the firewall, the
sign-in, the limits, the backend and the answer. Every view of a failure uses them, so "where did it stop?" always reads
the same: which gate each call of an access log stopped at (`stopped_at`, `gate_counts`), and one call's way through them
(`GateStep`).
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

from ..._kit.fmt import _plural
from ..models import Call, Stage

ADDRESS, FIREWALL, SIGN_IN, LIMITS, BACKEND, ANSWER = "address", "firewall", "signin", "limits", "backend", "answer"
GATES = (ADDRESS, FIREWALL, SIGN_IN, LIMITS, BACKEND, ANSWER)

NAMES = {ADDRESS: "Address", FIREWALL: "Firewall", SIGN_IN: "Sign-in", LIMITS: "Limits", BACKEND: "Backend",
         ANSWER: "Answer"}

ABOUT = {
    ADDRESS: "First I look for a route with this method and path on the stage. If there isn't one, the call stops here, "
             "and API Gateway says the oddly named 403 Missing Authentication Token (or a plain 404 on an HTTP API).",
    FIREWALL: "If a firewall (AWS WAF) is attached to the stage, it reads the call next, and can turn it away with a "
              "403 Forbidden before anything else sees it.",
    SIGN_IN: "Then the call shows who it is: a token, an AWS signature or an API key. No or a wrong one gets a 401 or a "
             "403, and your code never runs.",
    LIMITS: "Next come the limits: how many calls a second the stage, the caller's plan and the account allow. Over "
            "them, the answer is 429. A body that doesn't fit the route's rules is refused here too, with a 400.",
    BACKEND: "Now your backend runs: a Lambda function, another server or an AWS service. API Gateway waits up to a "
             "limit (29 or 30 seconds, or less if the route says so). Too slow is a 504, an answer it can't read a 502.",
    ANSWER: "Last, the answer goes back to the caller. A web page can read it only when it carries the right CORS "
            "header; without it, the browser hides even a good answer.",
}

OK, BAD, WARN, SKIP, UNKNOWN = "ok", "bad", "warn", "skip", "unknown"
NOT_REACHED = "not reached"

_LIMIT_STATUSES = (400, 413, 415, 429)
_SIGN_IN_STATUSES = (401, 403)
_NO_ROUTE = ("missing authentication token", "missing_authentication_token")


@dataclass
class GateStep:
    """
    One gate as a view draws it: how a call (or all of them) got on there ('ok', 'bad', 'warn', 'skip' for not reached,
    'unknown'), in a few words, what the gate does in plain words, and how many calls stopped at it.
    """

    key: str
    name: str
    state: str
    words: str
    about: str
    stopped: int = 0


def gate_step(key: str, state: str, words: str, stopped: int = 0) -> GateStep:
    return GateStep(key, NAMES[key], state, words, ABOUT[key], stopped)


def way(words: dict[str, str], at: str, state: str, said: str, *, end: str = "") -> list[GateStep]:
    """
    One call's way through the gates: through each one before `at` (`words` says how), stopped at `at` in `state`, and
    never at the rest, the last saying `end` (the status the caller got).
    """
    stop = GATES.index(at)
    steps = []
    for index, key in enumerate(GATES):
        if index < stop:
            steps.append(gate_step(key, OK, words.get(key, "passed")))
        elif index == stop:
            steps.append(gate_step(key, state, said))
        else:
            steps.append(gate_step(key, SKIP, end if key == ANSWER and end else NOT_REACHED))
    return steps


def reached_backend(call: Call) -> bool:
    """
    Whether a call got as far as its backend: the log has the integration's time or status.
    """
    return call.integration_ms is not None or bool(call.integration_status)


def stopped_at(call: Call) -> str:
    """
    The gate a call stopped at, 'answer' for one that went all the way (its backend's own 4xx included).
    """
    status = call.status or 0
    if not call.failed:
        return ANSWER
    if any(words in f"{call.error} {call.error_type}".lower() for words in _NO_ROUTE):
        return ADDRESS
    if status == 403 and (call.firewall == "403" or call.error_type == "WAF_FILTERED"):
        return FIREWALL
    if status >= 500:
        return SIGN_IN if call.auth_error and not reached_backend(call) else BACKEND
    if reached_backend(call):
        return ANSWER
    if status in _SIGN_IN_STATUSES:
        return SIGN_IN
    if status in _LIMIT_STATUSES:
        return LIMITS
    return ADDRESS if status == 404 else ANSWER


def _count_words(key: str, stopped: int, calls: int, answered: int) -> str:
    if key == ANSWER:
        return f"{answered:,} answered"
    if not stopped:
        return f"all {calls:,} found a route" if key == ADDRESS else "none stopped"
    return {ADDRESS: f"{stopped:,} found no route", FIREWALL: f"{stopped:,} blocked", SIGN_IN: f"{stopped:,} refused",
            LIMITS: f"{stopped:,} turned away", BACKEND: f"{stopped:,} failed"}[key]


def gate_counts(calls: list[Call], stage: Stage | None) -> list[GateStep]:
    """
    How many of a log's calls stopped at each gate, the last with how many got an answer: red at the backend, amber at
    the gates before it. The firewall says when the stage has none.
    """
    counts = Counter(stopped_at(call) for call in calls)
    steps = []
    for key in GATES:
        stopped = counts[key] if key != ANSWER else sum(call.failed for call in calls if stopped_at(call) == ANSWER)
        words = _count_words(key, stopped, len(calls), counts[ANSWER])
        if key == FIREWALL and not stopped and stage is not None:
            words = f"{stage.waf} watches" if stage.waf else "none attached"
        state = OK if not stopped else BAD if key == BACKEND else WARN
        steps.append(gate_step(key, state, words, stopped))
    return steps


def gates_sentence(steps: list[GateStep], calls: int) -> str:
    """
    Where the most calls stop, in a sentence for the top of the picture.
    """
    failed = [step for step in steps if step.stopped]
    if not calls:
        return "No call to follow in that time."
    if not failed:
        return f"{'The only call' if calls == 1 else f'All {calls:,} calls'} went through every gate and got an answer."
    worst = max(failed, key=lambda step: step.stopped)
    total = sum(step.stopped for step in failed)
    if worst.key == ANSWER:
        return f"{_plural(total, 'call')} of {calls:,} got an error, most of them from the backend itself."
    return f"{total:,} of {_plural(calls, 'call')} didn't get through. Most stopped at the {worst.name.lower()} gate."
