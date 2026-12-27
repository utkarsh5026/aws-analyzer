"""
how_it_works()'s outline of a function's code (lambda_functions/blocks/outline.py), in both drawings: a line with what
it does, a function folded under the line that calls it, one shown before, an imported module, and code that must not
become markup.
"""

from __future__ import annotations

import re

import pytest

from aws_analyzer._kit.render import _blocks_html, _render_text
from aws_analyzer.lambda_functions.analysis.codemap.model import CodeStep
from aws_analyzer.lambda_functions.blocks.outline import _Outline
from aws_analyzer.lambda_functions.style import _ROOT

TAGS = [("aws-reads", "S3 GetObject"), ("env", "BUCKET"), ("http", "GET acme.io"), ("aws-writes", "DynamoDB PutItem"),
        ("sleep", "2s"), ("file", "/tmp/a"), ("warn", "no timeout"), ("aws-sends", "SQS SendMessage")]


def a_function(name: str, *steps: CodeStep, **settings) -> CodeStep:
    return CodeStep("app.py", 10, f"def {name}(event):", "def", name=name, steps=list(steps), **settings)


def html(*steps: CodeStep) -> str:
    return _blocks_html([_Outline(list(steps), title="What it does")], root=_ROOT)


def words(drawn: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", drawn))


def text(*steps: CodeStep) -> str:
    return _render_text([_Outline(list(steps), title="What it does")], 50)


def test_the_handler_is_open_and_what_it_calls_is_folded_under_the_line():
    helper = a_function("load", *[CodeStep("app.py", 20 + at, "step()", notes=[tag]) for at, tag in enumerate(TAGS)])
    handler = a_function("handler", CodeStep("app.py", 11, "rows = load(event)", calls=[helper]))
    drawn = html(handler)
    assert drawn.count("<details") == 1 and "<details open" not in drawn
    head = words(drawn[drawn.index("<summary"):drawn.index("</summary>")])
    assert "load()" in head and "app.py line 10" in head
    assert "S3 GetObject reads" in head and "env BUCKET" in head and "+2 more" in head
    assert "SQS SendMessage" not in head and "SQS SendMessage" in words(drawn)


def test_a_function_shown_before_isnt_drawn_twice():
    again = a_function("load", CodeStep("app.py", 20, "deep()"), seen=True)
    handler = a_function("handler", CodeStep("app.py", 12, "load(event)", calls=[again]))
    said = "its steps are shown where it's first called"
    assert said in words(html(handler)).replace("&#x27;", "'") and "deep" not in html(handler)
    assert said in text(handler)


def test_a_function_with_nothing_to_follow_and_an_imported_module_say_so():
    empty = CodeStep("app.py", 3, "noop()", calls=[a_function("noop")])
    module = CodeStep("db.py", 1, "import db", "module", name="db", steps=[CodeStep("db.py", 2, "client = connect()")])
    drawn = words(html(empty, module)).replace("&#x27;", "'")
    assert "nothing in it to follow" in drawn and "db.py runs when it's imported" in drawn
    assert "nothing in it to follow" in text(empty) and "↳ db.py, run when it's imported" in text(module)


@pytest.mark.parametrize("unsafe", ["<script>alert(1)</script>", '"><img src=x onerror=alert(1)>'])
def test_a_functions_own_code_never_becomes_markup(unsafe):
    step = CodeStep(unsafe, 1, f"x = '{unsafe}'", notes=[("env", unsafe)],
                    calls=[CodeStep(unsafe, 2, "def f():", "def", name=unsafe)])
    drawn = html(step)
    assert "<script" not in drawn and "<img" not in drawn


def test_nothing_to_follow_says_so_in_both():
    assert "(nothing it can follow)" in html() and "(nothing it can follow)" in text()
