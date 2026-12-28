"""
A change the agent suggests to code (agent/code_changes.py, agent/toolkits/code_tools.py): its old lines come from what
the tools read, never from the model, and one that can't be copied into the file is refused in words the model can act on.
"""

from __future__ import annotations

from dataclasses import asdict

import pytest

from aws_analyzer._kit.focus import Focus, FocusPart
from aws_analyzer.agent.answers import ToolCall
from aws_analyzer.agent.code_changes import AskedChange, CodeChange, change_from_record, change_of, with_change
from aws_analyzer.agent.toolkits.code_tools import is_about_code

CODE = """\
def handler(event):
    for row in event["rows"]:
        table.put_item(Item=row)
    return len(event["rows"])"""


def _read(code: str = CODE, file: str = "etl.py", first: int = 1) -> ToolCall:
    """
    A finished function_source call that returned `code` from line `first`.
    """
    lines = code.split("\n")
    numbered = [f"{number}: {text}" for number, text in enumerate(lines, first)]
    result = {"ref": 1, "function": "orders-etl", "file": file, "lines": numbered}
    return ToolCall("function_source", {"name": "orders-etl"}, result=result)


def _change(calls: list[ToolCall], lines: str = "3", code: str = "        batch.put_item(Item=row)"):
    return change_of(calls, AskedChange("etl.py", lines, code, "Sends  fewer requests"))


def test_the_old_lines_are_copied_from_what_was_read():
    change = _change([_read()], lines="2-3", code='    for row in event["rows"]:\n        save(row)\n')
    assert change.old == ('    for row in event["rows"]:', "        table.put_item(Item=row)")
    assert change.new == ('    for row in event["rows"]:', "        save(row)")
    assert (change.function, change.place, change.why) == ("orders-etl", "etl.py:2-3", "Sends fewer requests")


@pytest.mark.parametrize(("lines", "code", "says"), [
    ("3-9", "        pass", "aren't in what you read"),
    ("3", "        table.put_item(Item=row)", "nothing would change"),
    ("3", "        save(row", "Python"),
    ("three", "        pass", "lines"),
    ("3", "\n".join(["        save(row)"] * 500), "at most"),
])
def test_a_change_that_cant_be_made_says_why(lines, code, says):
    with pytest.raises(ValueError, match=says):
        _change([_read()], lines=lines, code=code)


def test_a_line_with_a_hidden_secret_is_never_part_of_a_change():
    with pytest.raises(ValueError, match="hidden secret"):
        _change([_read(CODE.replace("Item=row", 'Item="[hidden]"'))])


def test_a_change_takes_the_place_of_one_over_the_same_lines():
    first = CodeChange("orders-etl", "etl.py", 2, ("a", "b"), ("c",), "")
    beside = CodeChange("orders-etl", "etl.py", 8, ("x",), (), "")
    over = CodeChange("orders-etl", "etl.py", 3, ("b",), ("d",), "")
    assert with_change([first, beside], over) == [beside, over]


def test_a_saved_change_reads_back_as_it_was():
    change = _change([_read()])
    assert change_from_record({**asdict(change), "old": list(change.old), "new": list(change.new)}) == change
    assert change_from_record({"file": "etl.py"}) is None


def test_only_a_question_that_names_lines_is_about_code():
    lines = FocusPart("lines", "etl.py:3", "etl.py:3")
    assert is_about_code(Focus("lambda_functions", "code", parts=(lines,)))
    assert not is_about_code(Focus("lambda_functions", "code"))
    assert not is_about_code(None)
