"""
The styles the agent's pages can be drawn in (agent/page_styles.py): what reaches a page's markup, what the agent can
choose, and that the app offers the same ones.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from test_agent import aws, calls, make, says, scripted, seeded  # noqa: F401

from aws_analyzer.agent import AgentPage
from aws_analyzer.agent.chats import answer_from_record, answer_record
from aws_analyzer.agent.page_changes import next_version
from aws_analyzer.agent.page_kit import kit_style
from aws_analyzer.agent.page_styles import DEFAULT_STYLE, PAGE_STYLES, STYLE_KEYS, PageDesign, design_of
from aws_analyzer.agent.pages import framed_html, pieces_page

ONE = {"piece": "text", "title": "One", "text": "About one."}
WEB_STYLES = Path(__file__).parents[1] / "web/src/lib/pageDesign.ts"


def test_only_a_known_style_and_a_colour_reach_the_page():
    assert design_of("Big screen", "0A7480") == PageDesign("big-screen", "#0a7480")
    for bad in ('print" onload="x', "", "neon"):
        assert design_of(bad, 'red;}</style><script>') == PageDesign()
    page = pieces_page("Why", [ONE])
    assert framed_html(page).startswith("<!doctype html><html><head>")
    styled = framed_html(page, design=design_of("print", "#2346e0"))
    assert '<html data-aa-style="print" data-aa-accent style="--aa-accent-picked:#2346e0">' in styled


def test_a_page_of_the_agents_own_html_keeps_its_look():
    own = framed_html(AgentPage("Own", "<p>x</p>"), design=design_of("print"))
    assert 'data-aa-style="print"' not in own


def test_every_style_but_the_first_has_its_rules_and_the_app_offers_the_same():
    rules = kit_style()
    assert [key for key in STYLE_KEYS if f":root[data-aa-style={key}] {{" not in rules] == [DEFAULT_STYLE]
    offered = re.findall(r'key: "([\w-]+)",\s+title: "([^"]+)"[^}]*?accent: "(#\w+)"', WEB_STYLES.read_text())
    assert offered == [(style.key, style.title, style.accent) for style in PAGE_STYLES]


@pytest.mark.parametrize("key", [key for key in STYLE_KEYS if key != DEFAULT_STYLE])
def test_code_is_on_the_pages_own_ground_so_its_light_on_a_light_page(key):
    block = kit_style().split(f":root[data-aa-style={key}] {{", 1)[1].split("\n}", 1)[0]
    assert "--aa-code:" not in block and "color-scheme: dark" not in block


def test_a_style_the_agent_chose_stays_through_versions_and_saved_chats():
    first = pieces_page("Why", [ONE])
    first.style, first.styled = "print", 1
    second = next_version(pieces_page("Why", [ONE, ONE]), first, [first], what="Two")
    assert (second.style, second.styled, second.version) == ("print", 1, 2)


@pytest.mark.usefixtures("seeded")
def test_the_agent_can_restyle_a_page_without_touching_its_pieces():
    core = make(scripted(
        calls(("show_page", {"title": "Why", "pieces": [ONE], "style": "compact"})), says("Shown."),
        calls(("change_page", {"page": "Why", "what": "For printing", "style": "Print"})), says("Changed."),
        calls(("change_page", {"page": "Why", "what": "x", "style": "neon"})), says("I couldn't."),
    ), findings=False)
    first = core.ask("Make a page").pages[0]
    answer = core.ask("Make it ready to print")
    second = answer.pages[0]
    assert (first.style, first.styled) == ("compact", 1)
    assert (second.style, second.styled, second.version, second.changed) == ("print", 2, 2, 0)
    assert second.pieces == first.pieces
    kept = answer_from_record(answer_record(answer)).pages[0]
    assert (kept.style, kept.styled) == ("print", 2)
    refused = core.ask("Make it neon")
    assert not refused.pages and refused.calls[0].error
