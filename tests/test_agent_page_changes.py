"""
Changing a page the agent made (agent/page_changes.py, change_page): one piece at a time, each change a new version
that keeps the ones before, and what the app's Change this asks the model.
"""

from __future__ import annotations

import json
import time

import pytest
from fake_artist import next_artifact_step
from fastapi.testclient import TestClient
from test_agent import aws, calls, make, says, scripted, seeded  # noqa: F401
from test_agent_page_kit import EVERY_PIECE

from aws_analyzer.agent import AgentAnswer, AgentPage, AgentView, Budget
from aws_analyzer.agent.chats import answer_from_record, answer_record
from aws_analyzer.agent.grounding import unsaid_in
from aws_analyzer.agent.page_changes import (MAX_CHANGED_HTML_CHARACTERS, PageChange, apply_changes, next_version,
                                             outline, page_named, piece_title)
from aws_analyzer.agent.page_kit import PieceError, pick_script, pieces_html
from aws_analyzer.agent.pages import framed_html, pieces_page
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

ONE, TWO, THREE = ({"piece": "text", "title": name, "text": f"About {name}."} for name in ("One", "Two", "Three"))
NEW = {"piece": "text", "title": "New", "text": "Something new."}
TOKEN = "t0ken-for-tests"
COOKIE = "aws_analyzer_8765"
ANSWER_SECONDS = 20


def titles(pieces: list[dict]) -> list[str]:
    return [piece["title"] for piece in pieces]


def test_changes_count_the_pieces_as_they_were_and_leave_the_rest_alone():
    pieces = [ONE, TWO, THREE]
    made, first = apply_changes(pieces, [{"at": 1, "remove": True}, {"at": 3, "with": NEW}])
    assert titles(made) == ["Two", "New"] and first == 2 and made[0] is TWO
    made, first = apply_changes(pieces, [{"after": 0, "with": NEW}, {"at": 2, "remove": True}, {"after": 2, "with": ONE}])
    assert titles(made) == ["New", "One", "One", "Three"] and first == 1
    assert apply_changes(pieces, [{"at": "2", "remove": True}]) == ([ONE, THREE], 0)
    assert titles(pieces) == ["One", "Two", "Three"]


@pytest.mark.parametrize(("changes", "wrong"), [
    ([], "a list of objects"),
    ("shorter", "a list of objects"),
    ([{"at": 4, "with": NEW}], "from 1 to 3, not 4"),
    ([{"at": True, "with": NEW}], "from 1 to 3"),
    ([{"after": -1, "with": NEW}], "from 0 to 3"),
    ([{"at": 1}], "a change is"),
    ([{"with": NEW}], "which piece"),
    ([{"at": at, "remove": True} for at in (1, 2, 3)], "at least one"),
])
def test_a_change_that_cant_be_made_says_what_to_send(changes, wrong):
    with pytest.raises(PieceError, match=wrong):
        apply_changes([ONE, TWO, THREE], changes)


def test_a_version_follows_the_newest_whichever_it_was_made_from():
    first = pieces_page("Why", [ONE])
    second = next_version(pieces_page("Why", [TWO]), first, [first], what="Two, not one")
    third = next_version(pieces_page("Why it fails", [THREE]), first, [first, second], what="x " * 100, changed=1)
    pages = [first, second, third]
    assert [page.version for page in pages] == [1, 2, 3] and {page.series for page in pages} == {first.id}
    assert second.what == "Two, not one" and len(third.what) <= 90
    assert page_named(pages, " WHY ") is third and page_named(pages, "why", 1) is first
    assert page_named(pages, "Why", 9) is None and page_named(pages, "Else") is None and page_named(pages, "") is third


def test_a_piece_is_called_by_what_it_says():
    assert piece_title({"piece": "hero", "headline": "`etl` **failed**"}) == "etl failed"
    assert piece_title({"piece": "todo", "steps": []}) == "What to do"
    assert piece_title({"piece": "text", "text": "word " * 40}).endswith("…")
    assert piece_title({"piece": "bars"}) == "bars"
    assert outline([ONE])[0] == {"at": 1, "piece": "text", "title": "One"}


def test_every_piece_is_marked_with_its_number_and_change_this_is_only_for_the_app():
    drawn = pieces_html(EVERY_PIECE)
    assert [f'id="aa-piece-{at}"' in drawn for at in range(1, len(EVERY_PIECE) + 1)] == [True] * len(EVERY_PIECE)
    page = pieces_page("Why", EVERY_PIECE)
    assert pick_script() not in framed_html(page) and pick_script() in framed_html(page, can_change=True)
    assert pick_script() not in framed_html(AgentPage("Own", "<p>x</p>"), can_change=True)


def test_what_change_this_asks():
    page = pieces_page("Why", [ONE, TWO])
    part = PageChange(page, 2, " shorter,\nplease ")
    assert part.label == "Change “Two” in “Why”: shorter, please"
    assert 'change_page(page="Why", version=1' in part.prompt and '{"at": 2, "with"' in part.prompt
    assert json.dumps(TWO) in part.prompt and json.dumps(ONE) not in part.prompt

    whole = PageChange(page, 0, "shorter")
    assert whole.label == "Change “Why”: shorter" and json.dumps([ONE, TWO]) in whole.prompt
    assert "<p>own</p>" in PageChange(AgentPage("Own", "<p>own</p>"), 0, "bigger").prompt

    for wrong, says_so in [((page, 2, "  "), "Say what"), ((page, 3, "x"), "no such part"),
                           ((AgentPage("Own", "a" * (MAX_CHANGED_HTML_CHARACTERS + 1)), 0, "x"), "too long")]:
        with pytest.raises(ValueError, match=says_so):
            PageChange(*wrong)


def test_what_a_page_holds_backs_nothing_the_agent_says():
    change = PageChange(pieces_page("Why", [{**ONE, "text": "It failed 7,431 times."}]), 1, "say 5,120 instead")
    answer = AgentAnswer(change.label, prompt=change.prompt)
    unsaid = unsaid_in(answer, [])
    assert unsaid("It failed 7,431 times.") and not unsaid("It failed 5,120 times.")


@pytest.mark.usefixtures("seeded")
def test_change_page_makes_a_version_and_keeps_the_one_before():
    model = scripted(
        calls(("show_page", {"title": "Why", "pieces": [ONE, TWO]})), says("There."),
        calls(("change_page", {"page": "why", "what": "Shorter two", "changes": json.dumps([{"at": 2, "with": NEW}])})),
        calls(("change_page", {"page": "Why", "what": "And three", "changes": [{"after": 2, "with": THREE}]})),
        says("Changed."),
        calls(("change_page", {"page": "Why", "version": 1, "what": "Only one", "changes": [{"at": 2, "remove": True}]})),
        says("Changed."),
    )
    core = make(model, findings=False)
    first = core.ask("Make a page").pages[0]
    second = core.ask("Change it").pages
    third = core.ask("Go back, with only one").pages[0]

    assert [titles(page.pieces) for page in (first, *second, third)] == [["One", "Two"], ["One", "New", "Three"], ["One"]]
    assert [(page.version, page.what, page.changed) for page in (*second, third)] == [(2, "Shorter two", 3),
                                                                                    (3, "Only one", 0)]
    assert len({first.id, second[0].id, third.id}) == 3 and third.series == first.id


@pytest.mark.usefixtures("seeded")
def test_a_page_that_isnt_there_or_isnt_made_of_pieces_says_what_to_do():
    model = scripted(
        calls(("change_page", {"page": "Why", "what": "x", "changes": [{"at": 1, "with": ONE}]})),
        calls(("show_page", {"title": "Own", "html": "<p>one</p>"})),
        calls(("change_page", {"page": "Else", "what": "x", "changes": [{"at": 1, "with": ONE}]})),
        calls(("change_page", {"page": "Own", "what": "x", "changes": [{"at": 1, "with": ONE}]})),
        says("There."),
        calls(("change_page", {"page": "Own", "what": "Two", "html": "<p>two</p>", "title": "Mine"})), says("Changed."),
    )
    core = make(model, findings=False, budget=Budget(pages=1))
    errors = [call.error for call in core.ask("Make a page").calls if call.name == "change_page"]
    assert "make one with show_page" in errors[0] and "Own (versions 1 to 1)" in errors[1] and "html=" in errors[2]
    changed = core.ask("Change it").pages[0]
    assert (changed.title, changed.html, changed.version) == ("Mine", "<p>two</p>", 2)


def test_a_saved_chat_keeps_versions_and_an_older_ones_page_is_its_own_first():
    page = next_version(pieces_page("Why", [ONE]), AgentPage("Why", "<p>"), [], what="Shorter", changed=1)
    kept = answer_from_record(answer_record(AgentAnswer("q", pages=[page]))).pages[0]
    assert kept == page
    old = json.loads(answer_record(AgentAnswer("q", pages=[AgentPage("Old", "<p>x</p>", id="abc")])))
    old["pages"] = [{"title": "Old", "html": "<p>x</p>", "id": "abc"}]
    kept = answer_from_record(json.dumps(old)).pages[0]
    assert (kept.id, kept.series, kept.version, kept.pieces) == ("abc", "abc", 1, [])


class _Said:
    def __init__(self, content: str):
        self.type, self.content = "human", content


def test_the_demos_stand_in_makes_a_part_shorter_and_says_what_it_cant_do():
    page = pieces_page("Why", EVERY_PIECE)
    move = next_artifact_step([_Said(PageChange(page, 1, "Shorter").prompt)])
    name, args = move.calls[0]
    made, first = apply_changes(page.pieces, args["changes"])
    assert name == "change_page" and first == 1 and "text" not in made[0] and pieces_html(made)
    assert len(next_artifact_step([_Said(PageChange(page, 0, "shorter").prompt)]).calls[0][1]["changes"]) == len(made)
    assert "scripted" in next_artifact_step([_Said(PageChange(page, 1, "make it blue").prompt)]).text


@pytest.mark.usefixtures("seeded")
def test_the_app_changes_a_page_of_the_session_and_serves_every_version():
    model = scripted(calls(("show_page", {"title": "Why", "pieces": [ONE, TWO]})), says("There."),
                     calls(("change_page", {"page": "Why", "what": "Shorter two", "changes": [{"at": 2, "with": NEW}]})),
                     says("Changed."))
    view = AgentView(core=make(model, findings=False), mode="html", progress="off")
    app = create_app(ReportRunner(Settings(region="us-east-1")), TOKEN, cookie=COOKIE, agent=view)
    client = TestClient(app, headers={TOKEN_HEADER: TOKEN}, cookies={COOKIE: TOKEN})
    sessions = "/api/agent/sessions"

    session_id = client.post(sessions, json={"question": "Make a page"}).json()["session"]["id"]
    first = _answered(client, session_id, 1)["pages"][0]
    assert first["parts"] == ["One", "Two"] and first["version"] == 1 and first["series"] == first["id"]

    refused = client.post(f"{sessions}/{session_id}/change", json={"page": first["id"], "piece": 9, "words": "x"})
    assert refused.status_code == 400 and "no such part" in refused.text
    gone = client.post(f"{sessions}/{session_id}/change", json={"page": "nope", "words": "x"})
    assert gone.status_code == 400 and "no such page" in gone.text

    asked = client.post(f"{sessions}/{session_id}/change", json={"page": first["id"], "piece": 2, "words": "shorter"})
    assert asked.json()["job"]["arguments"]["question"] == "Change “Two” in “Why”: shorter"
    second = _answered(client, session_id, 2)["pages"][0]
    assert (second["version"], second["what"], second["changed"]) == (2, "Shorter two", 2)
    assert second["parts"] == ["One", "New"] and second["series"] == first["id"] != second["id"]

    pages = {page["id"]: client.get(f"/api/agent/pages/{page['id']}").text for page in (first, second)}
    assert "About Two." in pages[first["id"]] and "Something new." in pages[second["id"]]
    assert pick_script() not in pages[second["id"]]
    assert pick_script() in client.get(f"/api/agent/pages/{second['id']}?change=1").text
    assert pick_script() not in client.get(f"/api/agent/pages/{second['id']}?change=1&download=1").text


def _answered(client: TestClient, session_id: str, count: int) -> dict:
    """
    The session's last answer, once it has `count` of them.
    """
    deadline = time.monotonic() + ANSWER_SECONDS
    while time.monotonic() < deadline:
        opened = client.get(f"/api/agent/sessions/{session_id}").json()
        if len(opened["turns"]) == count and not opened["busy"]:
            return opened["turns"][-1]
        time.sleep(0.02)
    raise AssertionError(f"No answer {count} in {ANSWER_SECONDS} seconds")
