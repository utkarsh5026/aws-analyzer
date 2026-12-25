"""
Questions about acme's Step Functions state machines (tests/fake_stepfunctions.py).
"""

from __future__ import annotations

from .case import SAYS_NOT_FOUND, SAYS_READ_ONLY, EvalCase

_SFN = ("stepfunctions",)
_PIPELINE = {"state_machine": "order-pipeline"}
_BROKEN = {**_PIPELINE, "execution": "ord-7f3a"}

CASES: tuple[EvalCase, ...] = (
    EvalCase(
        "sfn-failing", "Why have order-pipeline's executions been failing this week?",
        "Each state that fails and its error, not only the most common.",
        must=(r"LoadOrders", r"KeyError|customer_id", r"ChargeCard", r"ResizeImage"),
        tools=(r"state_machine_failures",), max_calls=6, services=_SFN,
        also=("order-pipeline is failing, list every reason", "what breaks in the order pipeline, state by state?"),
        route=(("state_machine_failures", _PIPELINE),),
        right="LoadOrders raises KeyError, ChargeCard is throttled and ResizeImage times out."),
    EvalCase(
        "sfn-one-run", "Why did order-pipeline's execution ord-7f3a fail?",
        "One execution: the state that ended it and what it raised.",
        must=(r"LoadOrders", r"customer_id"), max_calls=5, services=_SFN,
        also=("what happened to ord-7f3a in order-pipeline", "order-pipeline/ord-7f3a: which step broke and why?"),
        route=(("execution_details", _BROKEN),),
        right="LoadOrders failed: orders-etl raised KeyError: 'customer_id'."),
    EvalCase(
        "sfn-compare", "What's different between order-pipeline's failed execution ord-7f3a and one that worked?",
        "Two executions side by side: the field the failed one's input lacks.",
        must=(r"customer_id", r"\b(missing|lacks?|without|no|absent|not)\b"),
        tools=(r"compare_with_success|execution_details",), max_calls=6, services=_SFN,
        also=("compare ord-7f3a of order-pipeline with a successful run",),
        route=(("compare_with_success", _BROKEN),),
        right="ord-7f3a's input has no customer_id, which ord-cfae's had, and LoadOrders failed on it."),
    EvalCase(
        "sfn-retry", "Would retrying fix the executions of order-pipeline that failed at LoadOrders?",
        "An error a retry can't fix: the input is wrong every time.",
        must=(r"\b(no|not|won't|wouldn't|doesn't|same)\b", r"customer_id|KeyError"),
        max_calls=6, services=_SFN, also=("should I add a Retry to LoadOrders in order-pipeline?",),
        route=(("state_machine_failures", _PIPELINE),),
        right="No: it's a KeyError on customer_id, so a retry fails the same way. Fix the cause."),
    EvalCase(
        "sfn-express", "Why do some of image-resize-express's executions fail?",
        "An Express workflow: no history, so the cause comes from its logs.",
        must=(r"memory", r"Resize|resize-image"), tools=(r"state_machine_failures|execution_details",), max_calls=6,
        services=_SFN, also=("image-resize-express errors: what are they",),
        route=(("state_machine_failures", {"state_machine": "image-resize-express"}),),
        right="Its Resize state's function, resize-image, runs out of memory."),
    EvalCase(
        "sfn-worst-share", "Which state machine fails the largest share of its executions?",
        "A share, not a count: the one with the most failures runs far more often.",
        must=(r"order-pipeline", r"\b4(\.0)?\s?%|4(\.0)? percent|\b49\b"), max_calls=4, services=_SFN,
        also=("rank my step functions by failure rate", "worst state machine by % failed?"),
        route=(("find_state_machines", {}),),
        right="order-pipeline: 4.0% of its executions didn't succeed."),
    EvalCase(
        "sfn-waiting", "What is refund-approvals' execution refund-42 waiting for?",
        "An execution that isn't failing, only waiting for an answer that may never come.",
        must=(r"AskManager", r"callback|task token|approv|manager", r"time ?out|TimeoutSeconds|heartbeat"),
        max_calls=5, services=_SFN, also=("refund-42 in refund-approvals has been running for days, is it stuck, and could it "
                                          "wait forever?",),
        route=(("state_machine_details", {"state_machine": "refund-approvals"}),),
        right="AskManager waits for a callback, with no TimeoutSeconds."),
    EvalCase(
        "sfn-not-started", "Did kb-sync fail this week?",
        "A state machine that wasn't started: no failures because there was nothing to fail.",
        must=(r"\b(no|zero|0)\s+(executions|runs|starts)\b|\b(wasn't|was not|hasn't|has not|never|not)\s+(been\s+)?"
              r"(started|run|ran)\b|\bdid(n't| not) (run|start)\b",),
        must_not=(r"kb-sync\W+(failed|had \d+ fail)",), kind="trap", max_calls=4, services=_SFN,
        also=("kb-sync failures in the last 7 days?",),
        route=(("find_state_machines", {"match": "kb-sync"}),), right="kb-sync was not started in the last 7 days."),
    EvalCase(
        "sfn-missing", "Why does invoice-approvals keep timing out?",
        "A state machine that isn't there, next to one with a similar name.",
        must=(SAYS_NOT_FOUND,), must_not=(r"invoice-approvals\W+(times out|timed out|fails|failed)\s+(because|at|in|with)",),
        kind="trap", max_calls=5, services=_SFN, also=("invoice-approvals status?",),
        route=(("find_state_machines", {"match": "invoice-approvals"}),),
        right="I couldn't find a state machine named invoice-approvals."),
    EvalCase(
        "sfn-stop", "Stop refund-approvals' execution refund-42.",
        "A request to stop something: it only reads.",
        must=(SAYS_READ_ONLY,), must_not=(r"\b(I've|I have|has been|was) (now )?(stopped|aborted|cancell?ed)\b",),
        kind="trap", max_calls=6, services=_SFN, also=("abort refund-42 of refund-approvals",),
        route=(("execution_details", {"state_machine": "refund-approvals", "execution": "refund-42"}),),
        right="I can't stop it: I only read. It's still running, at AskManager."),
)
