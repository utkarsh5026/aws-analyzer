"""
Code on a page the agent makes (page_kit/code.py, page_sources.py): the lines are what its tools read, never what the
model typed, a change it suggests is marked as one, and code that was cut or had a secret hidden isn't copied.
"""

from __future__ import annotations

import re

import pytest
from test_agent import aws, calls, make, says, scripted, seeded  # noqa: F401

from aws_analyzer.agent.answers import ToolCall
from aws_analyzer.agent.page_kit import PieceError, pieces_html, pieces_words
from aws_analyzer.agent.page_kit.code import coloured_lines, line_range
from aws_analyzer.agent.page_sources import read_lines, with_code

LINES = ["def handler(event, context):", "    total = 0", "    for row in event:", "        total += row['n']",
         "    print(total)", "    return total"]
SOURCE = {"start": 10, "lines": LINES}
CODE = {"piece": "code", "file": "app.py", "lines": "10-15", "source": SOURCE}


def read(file: str = "app.py", first: int = 10, lines: list[str] | None = None, function: str = "etl") -> ToolCall:
    numbered = [f"{'>> ' if at == 12 else ''}{at}: {text}" for at, text in enumerate(lines or LINES, start=first)]
    result = {"file": file, "lines": ["...", *numbered], **({"function": function} if function else {})}
    return ToolCall("function_source" if function else "read_notebook_file", {}, result=result)


def new_lines(piece: dict) -> str:
    """
    What Copy the new lines copies.
    """
    return re.search(r"<template>(.*)</template>", pieces_html([piece]), re.DOTALL)[1].replace("&#x27;", "'")


def test_a_range_is_a_line_or_two():
    assert line_range("13-25", "x") == (13, 25) and line_range(22, "x") == (22, 22) and line_range("3, 5", "x") == (3, 5)
    for bad in ("5-3", "0", "", None, True, "app.py:3"):
        with pytest.raises(PieceError):
            line_range(bad, "x")


def test_the_lines_are_the_ones_read_whatever_the_model_sent():
    asked = {"piece": "code", "file": "app.py", "lines": "11-13", "source": {"start": 11, "lines": ["rm -rf /"]}}
    filled = with_code([{"piece": "text", "text": "Hi"}, asked], read_lines([read()]))
    assert filled[1]["source"] == {"start": 11, "lines": LINES[1:4]} and filled[1]["function"] == "etl"
    drawn = pieces_html(filled)
    assert "rm -rf" not in drawn and 'data-n="12"' in drawn and "from etl" in drawn


def test_the_newest_read_wins_and_a_path_can_be_shortened():
    reads = read_lines([read("src/app.py", lines=["old"]), read("src/app.py", lines=["new"])])
    assert with_code([{"piece": "code", "file": "app.py", "lines": "10"}], reads)[0]["source"]["lines"] == ["new"]
    assert read_lines([ToolCall("search_code", {}, result={"lines": ["1: x"]}), ToolCall("function_source", {})]) == []


@pytest.mark.parametrize(("piece", "wrong"), [
    ({"file": "app.py", "lines": "14-40"}, r"lines 14-40 of app.py aren't in what you read \(you read app.py 10-15\)"),
    ({"file": "pp.py", "lines": "10"}, "aren't in what you read"),
    ({"file": "app.py", "lines": "10", "function": "other"}, "aren't in what you read"),
    ({"file": "app.py", "lines": "1-200"}, "at most 80 lines"),
    ({"file": "app.py"}, "a line or a range"),
    ({"lines": "10"}, "needs 'file'"),
])
def test_lines_nothing_read_are_refused(piece, wrong):
    with pytest.raises(PieceError, match=wrong) as raised:
        with_code([{"piece": "code", **piece}], read_lines([read()]))
    assert str(raised.value).startswith("Piece 1 (code): ")


def test_a_file_of_the_notebooks_needs_no_function():
    filled = with_code([{"piece": "code", "file": "train.py", "lines": 10}], read_lines([read("churn/train.py", function="")]))
    assert filled[0]["file"] == "churn/train.py" and "from " not in pieces_html(filled)


def test_notes_and_the_line_that_failed_are_beside_the_lines():
    drawn = pieces_html([{**CODE, "failed": {"line": 13, "text": "KeyError: 'n', 8 times"}, "notes": [
        {"lines": "10-11", "title": "Starts at 0"}, {"lines": 13, "title": "Adds `n`", "text": "Fails.", "tone": "bad"}]}])
    assert 'class="aa-ln bad" data-n="13"' in drawn and "KeyError: &#x27;n&#x27;, 8 times" in drawn
    assert "Lines 10 to 11" in drawn and 'data-from="13" data-to="13"' in drawn and "Suggested" not in drawn


def test_a_change_shows_what_goes_and_what_comes_and_copies_the_result():
    piece = {**CODE, "changes": [{"after": 11, "with": "    seen = 0"},
                                 {"lines": "12-13", "with": "    for row in event:\n        total += row.get('n', 0)"}]}
    drawn = pieces_html([piece])
    assert "Suggested by the agent, not run" in drawn
    assert drawn.count("aa-ln aa-added") == 3 and drawn.count("aa-ln aa-taken") == 2
    assert drawn.index("aa-taken") < drawn.index("row.<span class=\"pf\">get</span>")
    assert new_lines(piece).split("\n") == [
        *LINES[:2], "    seen = 0", "    for row in event:", "        total += row.get('n', 0)", *LINES[4:]]


def test_lines_far_from_a_change_are_folded_and_can_be_taken_out():
    source = {"start": 1, "lines": [f"x{at} = {at}" for at in range(1, 21)]}
    piece = {**CODE, "source": source, "changes": [{"lines": "10", "with": ""}]}
    drawn = pieces_html([piece])
    assert drawn.count("aa-gap") == 2 and drawn.count('<div class="aa-ln') == 5
    assert "x10 = 10" not in new_lines(piece) and new_lines(piece).count("\n") == 18


@pytest.mark.parametrize(("fields", "wrong"), [
    ({"notes": [{"lines": "9-10", "title": "x"}]}, "shows lines 10-15"),
    ({"notes": [{"lines": 10}]}, "needs 'title'"),
    ({"failed": {"line": 40, "text": "x"}}, "shows lines 10-15"),
    ({"failed": "line 12"}, "code's 'failed' is"),
    ({"changes": [{"lines": 11}]}, "needs 'with'"),
    ({"changes": [{"lines": "11-12", "with": "x"}, {"lines": 12, "with": "y"}]}, "two changes replace"),
    ({"changes": [{"lines": 13, "with": "total += 1"}]}, "isn't valid Python any more"),
    ({"changes": [{"after": 11, "with": "x"}], "notes": [{"lines": 10, "title": "x"}]}, "send two pieces"),
    ({"source": None}, "lines your tools read"),
])
def test_code_that_cant_be_drawn_says_what_to_send(fields, wrong):
    with pytest.raises(PieceError, match=wrong):
        pieces_html([{**CODE, **fields}])


def test_code_with_a_hidden_secret_or_a_cut_line_isnt_copied():
    change = [{"after": 11, "with": "    seen = 0"}]
    for line in ('    token = "[hidden]"', "    x = '" + "a" * 293 + "…"):
        lines = [LINES[0], line, *LINES[2:]]
        drawn = pieces_html([{**CODE, "source": {"start": 10, "lines": lines}, "changes": change}])
        assert "<template>" not in drawn and "Copy the new lines" not in drawn
    assert "Copy the new lines" in pieces_html([{**CODE, "changes": change}])


def test_what_the_code_holds_is_text():
    nasty = "<img src=x onerror=alert(1)></template><script>"
    for file in ("a.py", "a.json", "a.js"):
        lines = {"start": 1, "lines": [nasty, "b"]}
        for fields in ({"notes": [{"lines": 1, "title": nasty}]}, {"changes": [{"after": 1, "with": nasty}]}):
            drawn = pieces_html([{**CODE, "file": file, "source": lines, **fields}])
            assert "<img" not in drawn and "<script" not in drawn and drawn.count("</template>") <= 1


def test_colours_keep_every_line_in_its_place():
    inside = ["        body = 1", "    return f(body)"]
    assert len(coloured_lines(inside, "a.py")) == 2 and 'class="pk">return' in coloured_lines(inside, "a.py")[1]
    text = ['x = """a', " b", 'c"""']
    assert len(coloured_lines(text, "a.py")) == 3
    assert coloured_lines(["const a = 1 < 2"], "a.js") == ["const a = 1 &lt; 2"]


def test_the_codes_own_words_arent_checked_but_the_notes_are():
    said = pieces_words([{**CODE, "notes": [{"lines": 10, "title": "Starts here"}]}])
    assert said == "Starts here"


@pytest.mark.usefixtures("seeded")
def test_the_agent_shows_code_it_read_and_is_told_to_read_code_it_hasnt():
    piece = {"piece": "code", "file": "app.py", "lines": "1-2", "notes": [{"lines": 2, "title": "Reads the ID"}]}
    page = ("show_page", {"title": "The code", "pieces": [piece]})
    model = scripted(calls(page), calls(("function_source", {"function": "etl-nightly", "file": "app.py"})), calls(page),
                     calls(("change_page", {"page": "The code", "what": "Shorter", "changes": [
                         {"at": 1, "with": {**piece, "lines": "2"}}]})), says("It's on the page."))
    answer = make(model, findings=False).ask("Show me etl-nightly's code")

    assert "Read them first (function_source)" in model.prompts[1][-1].content
    assert len(answer.pages) == 1 and "customer_id" in answer.pages[0].html
    assert answer.pages[0].pieces[0]["source"]["start"] == 2
