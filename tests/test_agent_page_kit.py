"""
The pieces the agent's pages are made of (agent/page_kit/): each drawn from data, whatever it holds escaped, a piece
that can't be drawn saying what to send, show_page saying what in them no tool returned, and /artifact asking for one.
"""

from __future__ import annotations

import json

import pytest
from test_agent import aws, calls, make, says, scripted, seeded, system_text  # noqa: F401

from aws_analyzer.agent.page_kit import MOST_PIECES, PIECES, PIECES_GUIDE, PieceError, pieces_html, pieces_words
from aws_analyzer.agent.pages import framed_html, pieces_page

CHART = {"start": "2026-11-03T00:00:00Z", "step_minutes": 60, "values": [2, 0, 35], "what": "failed calls",
         "of": [100, 90, 604], "of_what": "calls", "lanes": [{"name": "No customer ID", "values": [1, 0, 9]}]}
STOPS = [{"name": "acme-uploads", "service": "s3"}, {"name": "orders-etl", "service": "lambda"}, {"name": "Nowhere"}]
EVERY_PIECE = [
    {"piece": "hero", "headline": "orders-etl failed `35` times", "text": "In the last **hour**.", "chart": CHART},
    {"piece": "numbers", "items": [{"value": "35", "label": "failed calls", "tone": "bad"}]},
    {"piece": "columns", "title": "By day", "labels": ["Mon", "Tue"], "values": [3, "1,204"], "what": "calls"},
    {"piece": "bars", "items": [{"name": "orders-etl", "value": 12.4, "shown": "$12.40"}, {"name": "b", "value": 0}]},
    {"piece": "whole", "parts": [{"name": "lost", "count": 8, "tone": "bad"}, {"name": "kept", "count": 42}]},
    {"piece": "causes", "causes": [{"count": 19, "name": "No customer ID", "error": "KeyError", "fix": "Set them aside",
                                    "code": "if x < 3:\n    pass"}, {"name": "Timeout", "count": 3}]},
    {"piece": "walkthrough", "thing": "file", "stops": STOPS,
     "steps": [{"at": 1, "title": "A file arrives"}, {"at": 3, "title": "It's dropped", "tone": "bad"}]},
    {"piece": "code", "file": "app.py", "lines": "1-2", "source": {"start": 1, "lines": ["def handler(event, context):",
                                                                                      "    return event['customer_id']"]},
     "notes": [{"lines": 2, "title": "Reads the customer ID", "tone": "bad"}],
     "failed": {"line": 2, "text": "KeyError, 40 times"}},
    {"piece": "map", "what": "calls", "columns": [[{"name": "orders-queue", "service": "sqs"}], [{"name": "orders-etl"}]],
     "links": [{"from": "orders-queue", "to": "orders-etl", "amount": 12, "shown": "12 calls"}]},
    {"piece": "compare", "options": [{"name": "Log less", "big": "$15", "best": True}, {"name": "Delete old logs"}]},
    {"piece": "timeline", "events": [{"when": "2026-11-03T14:15:00Z", "title": "Deployed"},
                                     {"when": "later", "title": "Failing", "tone": "bad"}]},
    {"piece": "table", "columns": ["Function", "Errors"], "rows": [["orders-etl", 85], ["b", None]]},
    {"piece": "text", "title": "Why", "text": "One.\n\nTwo."},
    {"piece": "todo", "steps": [{"do": "Raise the timeout", "gain": "stops 3", "command": "aws lambda ... --timeout 120"}]},
    {"piece": "calculator", "functions": ["orders-etl"], "source": {"functions": [
        {"name": "orders-etl", "memory_mb": 1024, "calls": 100, "run_seconds": 50, "logged_mb": 1024,
         "prices": {"million_calls": 0.2, "million_gb_seconds": 16.6667, "log_gb": 0.5}}]}},
    {"piece": "html", "html": "<svg><circle r='3'/></svg>"},
    {"piece": "source", "text": "The last 24 hours, us-east-1."},
]




UNREAD = [piece for piece in EVERY_PIECE if piece["piece"] not in ("code", "calculator")][:MOST_PIECES]


def test_every_piece_is_drawn_and_described_to_the_model():
    assert {piece["piece"] for piece in EVERY_PIECE} == set(PIECES)
    drawn = "".join(pieces_html([piece]) for piece in EVERY_PIECE)
    assert drawn.startswith('<main class="aa-art">') and drawn.count("<section") == 15
    for name in PIECES:
        assert f"{name} {{" in PIECES_GUIDE, name


def test_columns_call_out_the_latest_highest_and_say_each_one():
    drawn = pieces_html([{"piece": "columns", **CHART}])
    assert drawn.count("aa-peak") == 1 and "<em>35</em>" in drawn
    assert "02:00: 35 failed calls of 604 calls, 5.8%" in drawn and "00:00: 2 failed calls of 100 calls, 2.0%" in drawn
    assert drawn.count('<i style="left:') == 2


def test_a_chart_of_nothing_still_draws():
    drawn = pieces_html([{"piece": "columns", "labels": ["a", "b"], "values": [0, None], "what": "errors"}])
    assert "Nothing in this window" in drawn and "aa-peak" not in drawn


def test_whole_draws_a_square_per_item_until_there_are_too_many():
    drawn = pieces_html([EVERY_PIECE[4]])
    assert drawn.count("<i class=") == 50 and "One square is" not in drawn
    many = pieces_html([{"piece": "whole", "parts": [{"name": "ok", "count": 9000}, {"name": "lost", "count": 1}]}])
    assert "One square is about 51" in many and many.count("<i class=") < 200


def test_a_walkthrough_with_two_ways_gets_a_switch_and_known_services_their_icon():
    path = {"stops": STOPS, "steps": EVERY_PIECE[6]["steps"]}
    drawn = pieces_html([{"piece": "walkthrough", "paths": [{"name": "A file", **path}, {"name": "A message", **path}]}])
    assert drawn.count("data-aa-path=") == 2 and drawn.count('src="data:image/svg+xml;base64,') == 4
    assert '<span class="aa-stop-mark">N</span>' in drawn


def test_a_map_says_every_line_in_words():
    drawn = pieces_html([piece for piece in EVERY_PIECE if piece["piece"] == "map"])
    assert "<b>orders-queue</b> to <b>orders-etl</b>: 12 calls" in drawn and 'data-amount="12"' in drawn
    assert "A line is as wide as its calls" in drawn


def test_what_the_data_holds_is_text_never_markup():
    nasty = '<img src=x onerror="alert(1)">'
    pieces = [
        {"piece": "hero", "headline": nasty, "text": f"`{nasty}`", "chart": {**CHART, "what": nasty}},
        {"piece": "causes", "causes": [{"name": nasty, "error": nasty, "fix": nasty, "code": nasty, "count": 1}]},
        {"piece": "table", "columns": [nasty], "rows": [[nasty]]},
        {"piece": "bars", "items": [{"name": nasty, "value": 1, "shown": nasty, "tone": nasty}]},
        {"piece": "walkthrough", "thing": nasty, "stops": [{"name": nasty, "service": nasty}],
         "steps": [{"at": 1, "title": nasty, "tone": '"><hr>'}]},
        {"piece": "timeline", "events": [{"when": nasty, "title": nasty}]},
        {"piece": "whole", "parts": [{"name": nasty, "count": 1}]},
        {"piece": "map", "what": nasty, "columns": [[{"name": nasty, "note": nasty}], [{"name": "b"}]],
         "links": [{"from": nasty, "to": "b", "shown": nasty, "text": nasty}]},
        {"piece": "compare", "options": [{"name": nasty, "big": nasty, "what": nasty, "command": nasty,
                                          "points": [{"label": nasty, "text": nasty}]}, {"name": "b"}]},
        {"piece": "source", "text": nasty},
    ]
    drawn = pieces_html(pieces)
    assert "<img src=x" not in drawn and "&lt;img src=x" in drawn and '"><hr>' not in drawn


@pytest.mark.parametrize(("piece", "wrong"), [
    ({"piece": "pie"}, "use hero, numbers"),
    ({"piece": "hero"}, "needs 'headline'"),
    ({"piece": "columns", "values": [1, 2], "labels": ["a"]}, "one label per value"),
    ({"piece": "columns", "values": [1, 2]}, "needs 'start'"),
    ({"piece": "columns", "values": ["x"], "labels": ["a"]}, "needs a number"),
    ({"piece": "columns", "values": [-1], "labels": ["a"]}, "from 0 up"),
    ({"piece": "columns", **CHART, "lanes": [{"name": "x", "values": [1]}]}, "send 3, one per column"),
    ({"piece": "walkthrough", "stops": STOPS, "steps": [{"at": 4, "title": "x"}]}, "count them from 1"),
    ({"piece": "table", "columns": ["a"], "rows": [["1", "2"]]}, "one per column"),
    ({"piece": "todo", "steps": []}, "a list of objects"),
    ({"piece": "map", "columns": [[{"name": "a"}]], "links": []}, "2 to 4 lists of things"),
    ({"piece": "map", "columns": [[{"name": "a"}], [{"name": "a"}]]}, "'a' twice"),
    ({"piece": "map", "columns": [[{"name": "a"}], [{"name": "b"}]], "links": [{"from": "a", "to": "c"}]}, "names 'c'"),
    ({"piece": "map", "columns": [[{"name": "a"}], [{"name": "b"}]], "links": [{"from": "b", "to": "a"}]}, "left to right"),
    ({"piece": "map", "columns": [[{"name": "a"}], [{"name": "b"}]]}, "needs 'links'"),
    ({"piece": "compare", "options": [{"name": "a"}]}, "at least 2"),
    ({"piece": "compare", "options": [{"name": "a", "best": True}, {"name": "b", "best": True}]}, "one option with best"),
])
def test_a_piece_that_cant_be_drawn_says_what_to_send(piece, wrong):
    with pytest.raises(PieceError, match=wrong) as raised:
        pieces_html([EVERY_PIECE[0], piece])
    assert str(raised.value).startswith("Piece 2")


def test_a_page_isnt_empty_or_endless():
    for bad in ([], "words", None):
        with pytest.raises(PieceError, match="list of objects"):
            pieces_html(bad)
    with pytest.raises(PieceError, match="at most"):
        pieces_html([EVERY_PIECE[0]] * (MOST_PIECES + 1))
    with pytest.raises(PieceError, match="Piece 1 isn't an object"):
        pieces_html(["hero"])


def test_a_page_of_pieces_carries_the_kits_look_and_script():
    whole = framed_html(pieces_page("Why", UNREAD))
    assert whole.index(".aa-hero") < whole.index('<main class="aa-art">') < whole.index("data-aa-walk]")


def test_pieces_words_are_the_sentences_without_code_or_drawings():
    said = pieces_words(EVERY_PIECE)
    assert "Set them aside" in said and "orders-etl failed" in said
    assert "pass" not in said and "circle" not in said and "--timeout" not in said




@pytest.mark.usefixtures("seeded")
def test_show_page_draws_pieces_and_names_what_no_tool_returned():
    pieces = [{"piece": "hero", "headline": "etl-nightly failed 7,431 times", "text": "Its role is `acme-made-up-role`."},
              {"piece": "text", "text": "password=hunter2hunter2"}]
    model = scripted(calls(("function_errors", {"function": "etl-nightly", "since": "24h"})),
                     calls(("show_page", {"title": "Why", "pieces": pieces})), says("It's on the page."))
    answer = make(model, findings=False).ask("Make a page of why etl-nightly fails")

    shown = json.loads(model.prompts[-1][-1].content)
    assert any("7,431" in each for each in shown["not_in_your_results"])
    assert any("acme-made-up-role" in each for each in shown["not_in_your_results"])
    assert not any("etl-nightly" == each for each in shown["not_in_your_results"])
    assert '<main class="aa-art">' in answer.pages[0].html and "hunter2" not in answer.pages[0].html


@pytest.mark.usefixtures("seeded")
def test_function_errors_gives_the_rows_a_chart_takes():
    model = scripted(calls(("function_errors", {"function": "etl-nightly", "since": "24h"})), says("Done."))
    make(model, findings=False).ask("Why does etl-nightly fail?")
    result = json.loads(model.prompts[-1][-1].content)
    rows = result["over_time"]
    lanes = [{"name": cause["message"], "values": cause["over_time"]} for cause in result["causes"]]
    assert all(sum(cause["over_time"]) == cause["count"] for cause in result["causes"])
    values = rows.get("failed") or lanes[0]["values"]
    drawn = pieces_html([{"piece": "columns", "start": rows["start"], "step_minutes": rows["step_minutes"],
                          "values": values, "what": "failed calls", "lanes": lanes}])
    assert drawn.count("data-aa-says") == len(values)


@pytest.mark.usefixtures("seeded")
def test_artifact_asks_for_a_page_of_what_was_found():
    model = scripted(calls(("show_page", {"title": "Why", "pieces": json.dumps(UNREAD)})), says("It's there."))
    answer = make(model, findings=False).ask("/artifact walkthrough")
    sent = model.prompts[0][-1].content
    assert "function_errors' over_time is what columns takes" in system_text(model)
    assert answer.command == "artifact" and "What was asked for: walkthrough" in sent and "show_page" in sent
    assert len(answer.pages) == 1
