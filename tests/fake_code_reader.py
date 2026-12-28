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
    return (f"An order with no `customer_id` stops the run on line {put} [{source}]. That happened {cause['count']} "
            f"times in the last 24 hours [{errors['ref']}].\n\n"
            f"- **Line {insert}: the order is already in the warehouse by then.** When Lambda tries the event again, "
            "it starts from the first order again, so the ones before the bad one can be inserted twice.\n"
            f"- **Line {put}: a missing `customer_id` raises `KeyError`.** It's read with square brackets, so one bad "
            "order ends the whole run and the orders after it are never saved.\n\n"
            "### Before you use the change\n\nIt skips those orders before either save. Check that nobody needs them "
            "first, and count "
            "the skipped ones in the log so that a sudden rise is noticed.")


def _says_how_to_speed_up(lines: dict[int, str], results: dict[str, dict[str, Any]]) -> str:
    loop, put = _line_of(lines, _LOOP), _line_of(lines, _PUT)
    return (f"Send the DynamoDB writes in batches of up to 25. Line {put} sends one request per order now "
            f"[{results['function_source']['ref']}].\n\n"
            f"- **Line {loop}: the loop stays as it is.** Only the DynamoDB write changes, so the orders are still read "
            "and saved in the same order.\n"
            f"- **Line {put}: `batch_writer()` groups the writes.** It collects them, sends each group in one "
            "request, and sends again any that DynamoDB turns away.\n\n"
            "### What to check first\n\nOne batch can't hold two items with the same key, so an order that is in the "
            "file twice raises an error. The warehouse insert is still made one order at a time: that's the next "
            "thing to group.")


def _explains(lines: dict[int, str], results: dict[str, dict[str, Any]]) -> str:
    loop, opens = _line_of(lines, _LOOP), _line_of(lines, "with connect(")
    insert, put = _line_of(lines, _INSERT), _line_of(lines, _PUT)
    return ("This saves every order twice: into the warehouse, then into DynamoDB "
            f"[{results['function_source']['ref']}].\n\n"
            f"- **Line {opens}: opens a database connection for each file.** It sits inside the loop over the files, "
            "so an event with many files opens and closes many, one after another. Opening one takes longer than using it.\n"
            f"- **Line {loop}: takes the orders one at a time.** Every order is handled by itself and nothing is grouped, so "
            "the time it takes grows with the number of orders in the file.\n"
            f"- **Line {insert}: saves the order in the warehouse.** This is a request over the network, and the "
            "function waits for it to finish before it goes on.\n"
            f"- **Line {put}: saves the same order in the DynamoDB table.** It's a second request for the same order, "
            "and the function waits for this one too.\n\n"
            "### Worth knowing\n\n"
            f"- **The two saves aren't one transaction.** If line {put} fails, line {insert} has already saved the order, "
            "and a retry saves it there again.\n"
            "- **An order without a `customer_id` stops the whole file.** The key is read with square brackets, so the "
            "orders after it are never saved.\n\n"
            "### What I'd change first\n\nCheck the order before either save, so a bad one is skipped and printed "
            "instead of stopping the run. Then group the DynamoDB writes, which saves the most time.")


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
