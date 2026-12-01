"""
The lines of a function's code worth marking beside them, from its CodeMap: each AWS call it makes and each line
how_it_works()'s findings are about, said in a short sentence with what to do. An editor puts them in its gutter and
under their lines, so a reader sees what a file does and where it may go wrong without leaving it. Pure.
"""

from __future__ import annotations

from dataclasses import dataclass

from .model import AwsCall, CodeMap, CodeSpot
from .terms import _BATCHES

AWS = "aws"
WARN = "warn"
INFO = "info"
FIRST_PAGE_ONLY = "one"
LIST_PREFIXES = ("List", "Scan", "Query")


@dataclass
class LineMark:
    """
    One line worth marking: its file and line, 'aws' for an AWS call, else the finding's tone ('warn' or 'info'),
    a few words for the gutter's tooltip (`label`) and the sentence shown under the line (`detail`).
    """

    file: str
    line: int
    kind: str
    label: str
    detail: str


def _call_detail(call: AwsCall) -> str:
    """
    What an AWS call does in words: 'Reads S3 GetObject; its role needs s3:GetObject. In a loop: for row in rows:'.
    """
    access = call.access.capitalize() if call.access else "Calls"
    needs = f"; its role needs {call.permission}" if call.permission else ""
    once = " Made when Lambda loads the code, once per cold start." if call.startup else ""
    loop = f" In a loop ({call.loop})." if call.loop else ""
    return f"{access} {call.label}{needs}.{once}{loop}"


def _reads_one_page(call: AwsCall) -> bool:
    """
    Whether a list call reads only its first page, from a client the map followed (not guessed from its name).
    """
    return call.pages == FIRST_PAGE_ONLY and call.operation.startswith(LIST_PREFIXES) and not call.guessed


def _could_batch(call: AwsCall) -> bool:
    """
    Whether a call runs once per item in a loop when a batch call would send many at a time.
    """
    return bool(call.loop) and (call.service, call.operation) in _BATCHES and not call.guessed


def call_marks(call: AwsCall) -> list[LineMark]:
    """
    The marks an AWS call gets: the call itself, a warning when it reads only its first page, and a note when it
    sends one request per item in a loop that a batch call would send in fewer.
    """
    marks = [LineMark(call.file, call.line, AWS, call.label, _call_detail(call))]
    if _reads_one_page(call):
        marks.append(LineMark(call.file, call.line, WARN, "Reads only its first page", (
            f"{call.label} reads only its first page: the rest is left out without an error. Use its paginator, or "
            "loop while the answer has a next-page token."
        )))
    if _could_batch(call):
        alternative, size = _BATCHES[(call.service, call.operation)]
        marks.append(LineMark(call.file, call.line, INFO, "One request per item", (
            f"{call.label} runs once per item in {call.loop.rstrip(':')}: a request for each. {alternative} sends up "
            f"to {size:,} at a time, so a run takes fewer round trips."
        )))
    return marks


def _spot_words(spot: CodeSpot) -> tuple[str, str, str] | None:
    """
    A finding's line as (tone, label, sentence), or None for a line that's fine (a request with a timeout, a client
    made once, a write under /tmp) or that the findings leave out (a sleep while Lambda loads the code).
    """
    if spot.kind == "syntax":
        return WARN, "Doesn't parse", f"This line doesn't parse ({spot.detail}): Lambda can't load the file either."
    if spot.kind == "swallow":
        return WARN, "Drops errors", ("Errors are dropped here: a failed run reports success, so Lambda doesn't "
                                      "retry it and its event is lost. Log it and raise it again.")
    if spot.kind == "secret":
        return WARN, "Secret in the code", (f"A secret ({spot.detail}) is written in the code: anyone who can read the "
                                            "package can read it. Keep it in Secrets Manager or Parameter Store.")
    if spot.kind == "http" and not spot.ok:
        return WARN, "No timeout", ("This HTTP request has no timeout: if the server doesn't answer, the run waits until "
                                    "Lambda stops it, and you pay for the wait. Pass timeout=10.")
    if spot.kind == "write" and not spot.ok:
        return WARN, "Writes outside /tmp", (f"Writes to {spot.detail or 'a path'} outside /tmp: Lambda's disk is "
                                             "read-only there, so this fails. Write under /tmp.")
    if spot.kind == "client" and not spot.ok:
        return INFO, "Client made per call", ("A client is made on every call: made once at module level, warm runs "
                                              "reuse it and start faster.")
    if spot.kind == "sleep" and not spot.startup:
        return INFO, "Sleeps", "It sleeps here, and the function is billed for the time it waits."
    if spot.kind == "command":
        return INFO, "Runs a command", "Runs a command here: it needs the program in the package or a layer."
    return None


def spot_marks(spot: CodeSpot) -> list[LineMark]:
    """
    The mark a finding's line gets, or none for a line that's fine.
    """
    words = _spot_words(spot)
    if words is None or not spot.line:
        return []
    tone, label, detail = words
    return [LineMark(spot.file, spot.line, tone, label, detail)]


def line_marks(cmap: CodeMap) -> list[LineMark]:
    """
    Every line of a function's code worth marking, by file and line: its AWS calls and its findings' lines.
    """
    marks: list[LineMark] = []
    for call in cmap.aws:
        marks.extend(call_marks(call))
    for spot in cmap.spots:
        marks.extend(spot_marks(spot))
    return sorted(marks, key=lambda mark: (mark.file, mark.line))
