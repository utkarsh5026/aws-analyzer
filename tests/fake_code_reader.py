"""
A stand-in for the model when lines are picked in the page's code editor, on demo.py's orders-etl:
`next_code_step(messages)` is what a model would do next to explain them, say why they fail or make them faster. It reads
the file (and the errors or the performance) with its real tools, finds the lines by what they hold, and suggests a
change made of what it read. About any other code it says it's a script.
"""

from __future__ import annotations

import re
from typing import Any

from fake_case_parts import CaseMove, told_results

_FUNCTION = re.compile(r"\bfunction: ([^\s;\]]+)")
_LINES = re.compile(r"\blines: (?P<file>[^\s;\]]+):(?P<first>\d+)(?:-(?P<last>\d+))?")
_WHY_FAILS = re.compile(r"\b(fail|error|wrong|break|crash)", re.IGNORECASE)
_FASTER = re.compile(r"\b(fast|slow|quick|speed|batch)", re.IGNORECASE)
_EXPLAINS = re.compile(r"\b(explain|what|how)\b", re.IGNORECASE)
_LOOP, _INSERT, _PUT = "for row in rows:", "db.insert(", "table.put_item("
ONLY_THIS = ("This demo's agent is a script, not a model: about code it can only explain the loop in orders-etl's "
             "`etl.py`, say why it fails and make it faster. On your own account (`aws-analyzer serve`) it's a real "
             "model that you pick, and you can ask it anything.")


def _read_lines(source: dict[str, Any]) -> dict[int, str]:
    pairs = [re.match(r"(?:>> )?(\d+): ?(.*)", line, re.DOTALL) for line in source.get("lines") or []]
    return {int(pair[1]): pair[2] for pair in pairs if pair}


def _line_of(lines: dict[int, str], text: str) -> int:
    return next((number for number, line in lines.items() if text in line), 0)


def _story(question: str) -> str:
    for name, asks in (("fail", _WHY_FAILS), ("fast", _FASTER), ("explain", _EXPLAINS)):
        if asks.search(question):
            return name
    return ""


def _skips_bad_rows(lines: dict[int, str]) -> dict[str, str]:
    loop, insert = _line_of(lines, _LOOP), _line_of(lines, _INSERT)
    pad = " " * (len(lines[insert]) - len(lines[insert].lstrip()))
    added = [f'{pad}if "customer_id" not in row:', f'{pad}    print("skipped an order with no customer_id")',
             f"{pad}    continue"]
    return {"lines": f"{loop}-{insert}", "code": "\n".join([lines[loop], *added, lines[insert]]),
            "why": "Skips an order with no customer_id before either insert"}


def _sends_batches(lines: dict[int, str]) -> dict[str, str]:
    loop, put = _line_of(lines, _LOOP), _line_of(lines, _PUT)
    pad = " " * (len(lines[loop]) - len(lines[loop].lstrip()))
    inside = [f"    {lines[number]}" for number in range(loop, put + 2)]
    code = [f"{pad}with table.batch_writer() as batch:", *(line.replace("table.put_item(", "batch.put_item(") for line in inside)]
    return {"lines": f"{loop}-{put + 1}", "code": "\n".join(code),
            "why": "Sends up to 25 orders in each request to DynamoDB"}


def _says_why_it_fails(lines: dict[int, str], results: dict[str, dict[str, Any]]) -> str:
    source, errors = results["function_source"]["ref"], results["function_errors"]
    cause = next((each for each in errors.get("causes") or [] if each["kind"] == "KeyError"), None)
    if cause is None:
        return f"No error in the last 24 hours comes from these lines [{errors['ref']}]."
    insert, put = _line_of(lines, _INSERT), _line_of(lines, _PUT)
    return (f"**An order with no `customer_id` stops the run on line {put}** [{source}]. That happened {cause['count']} "
            f"times in the last 24 hours [{errors['ref']}].\n\nThe warehouse insert on line {insert} has already run by "
            "then, so when Lambda tries again the same orders can be inserted twice. The change skips those orders "
            "before either insert: check that nobody needs them first.")


def _says_how_to_speed_up(lines: dict[int, str], results: dict[str, dict[str, Any]]) -> str:
    return (f"Line {_line_of(lines, _PUT)} sends DynamoDB one request per order [{results['function_source']['ref']}]. "
            "`batch_writer()` sends up to 25 in one request, and sends again any that DynamoDB turns away.")


def _explains(lines: dict[int, str], results: dict[str, dict[str, Any]]) -> str:
    loop, opens = _line_of(lines, _LOOP), _line_of(lines, "with connect(")
    return (f"This saves each order twice [{results['function_source']['ref']}]: into the warehouse on line "
            f"{_line_of(lines, _INSERT)}, then into the DynamoDB table on line {_line_of(lines, _PUT)}.\n\n"
            f"- The loop on line {loop} takes one order at a time.\n"
            f"- Line {opens} opens a new database connection for every file, because it sits inside the loop over them.")


_READS = {"fail": ("function_errors", {"since": "24h"}), "fast": ("function_performance", {"since": "24h"})}
_CHANGES = {"fail": _skips_bad_rows, "fast": _sends_batches}
_ANSWERS = {"fail": _says_why_it_fails, "fast": _says_how_to_speed_up, "explain": _explains}
_NEXT = {"fail": ["Make this faster", "Explain this"], "fast": ["Why does this fail?", "Explain this"],
         "explain": ["Why does this fail?", "Make this faster"]}


def next_code_step(messages: list[Any], question: str) -> tuple[CaseMove, list[str]] | None:
    """
    What the model does next about the lines picked, with the questions to ask after its answer; None when the last
    question names no lines.
    """
    start = max(i for i, message in enumerate(messages) if message.type == "human")
    asked = str(messages[start].content)
    picked, function = _LINES.search(asked), _FUNCTION.search(asked)
    if picked is None or function is None:
        return None
    results, story = told_results(messages[start + 1:]), _story(question)
    if "function_source" not in results:
        reads = [("function_source", {"function": function[1], "file": picked["file"], "lines": "1-200"})]
        if story in _READS:
            tool, options = _READS[story]
            reads.append((tool, {"function": function[1], **options}))
        return CaseMove(calls=reads), []

    lines = _read_lines(results["function_source"])
    if not story or not all(_line_of(lines, each) for each in (_LOOP, _INSERT, _PUT)):
        return CaseMove(answer=ONLY_THIS), []
    if story in _CHANGES and "suggest_change" not in results:
        return CaseMove(calls=[("suggest_change", {"file": picked["file"], **_CHANGES[story](lines)})]), []
    return CaseMove(answer=_ANSWERS[story](lines, results)), _NEXT[story]
