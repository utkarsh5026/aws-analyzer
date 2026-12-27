"""
The agent's pages (agent/pages.py, toolkits/page_tools.py): show_page puts a page the model designed under its answer,
kept with a saved chat, and aws-analyzer serve sends it sandboxed (PAGE_POLICY) to the frame the page draws it in,
only with the page's cookie.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from test_agent import aws, calls, make, says, scripted, seeded, system_text  # noqa: F401

from aws_analyzer.agent import AgentAnswer, AgentPage, AgentView, Budget, PageToolkit
from aws_analyzer.agent.chats import answer_from_record, answer_record
from aws_analyzer.agent.page_kit import kit_script
from aws_analyzer.agent.pages import (MAX_PAGE_BYTES, PAGE_CDNS, PAGE_FONTS, PAGE_POLICY, PAGE_STYLE,
                                      framed_html, page_file_name, page_of, page_title)
from aws_analyzer.agent.sessions import SessionState
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

PAGE = """<!doctype html><html><head><style>body{font:16px system-ui}</style></head>
<body><h1>How an upload reaches etl-nightly</h1><script>document.body.dataset.ready = "yes"</script></body></html>"""
TOKEN = "t0ken-for-tests"
COOKIE = "aws_analyzer_8765"




def test_page_of_keeps_html_and_says_what_to_change_when_it_isnt():
    page = page_of("  How   it flows \n", PAGE)
    assert page.title == "How it flows" and page.html == PAGE.strip() and len(page.id) == 32

    with pytest.raises(ValueError, match="empty"):
        page_of("x", "  ")
    with pytest.raises(ValueError, match="isn't HTML"):
        page_of("x", "# A heading\n\nsome *markdown*")
    with pytest.raises(ValueError, match="KB"):
        page_of("x", "<div>" + "a" * MAX_PAGE_BYTES + "</div>")
    assert page_title("") == "Page" and len(page_title("w " * 200)) == 120


def test_framed_html_adds_the_kits_script_before_the_body_ends_and_wraps_a_fragment():
    whole = framed_html(AgentPage("t", PAGE))
    assert whole.index(kit_script()) < whole.rindex("</body>") and whole.startswith("<!doctype html>")

    fragment = framed_html(AgentPage("t", "<svg><circle r='3'/></svg>"))
    assert fragment.startswith("<!doctype html>") and "<body><svg>" in fragment and kit_script() in fragment


def test_every_page_gets_the_shared_look_first_so_its_own_css_wins():
    whole = framed_html(AgentPage("t", PAGE))
    assert whole.index("<head>") < whole.index(PAGE_STYLE) < whole.index("body{font:16px system-ui}")
    assert whole.count(PAGE_FONTS) == 1 and whole.count(PAGE_STYLE) == 1

    bare = framed_html(AgentPage("t", '<html lang="en"><body><p class="aa-verdict">x</p></body></html>'))
    assert bare.index('<html lang="en">') < bare.index(PAGE_STYLE) < bare.index("aa-verdict\">")
    assert PAGE_STYLE in framed_html(AgentPage("t", "<svg/>"))
    assert "prefers-color-scheme:dark" in PAGE_STYLE and ".aa-next" in PAGE_STYLE


def test_the_page_policy_sandboxes_it_and_lets_nothing_out():
    assert PAGE_POLICY.startswith("sandbox allow-scripts")
    assert "allow-same-origin" not in PAGE_POLICY and "allow-popups" not in PAGE_POLICY
    assert "connect-src 'none'" in PAGE_POLICY and "form-action 'none'" in PAGE_POLICY
    script_sources = next(rule.split()[1:] for rule in PAGE_POLICY.split("; ") if rule.startswith("script-src"))
    assert "img-src data: blob:;" in PAGE_POLICY and set(PAGE_CDNS) <= set(script_sources)


def test_page_file_name():
    assert page_file_name(AgentPage("Where the cost goes: S3 & Lambda!", "<p>")) == "where-the-cost-goes-s3-lambda.html"
    assert page_file_name(AgentPage("✦✦", "<p>")) == "page.html"




@pytest.mark.usefixtures("seeded")
def test_show_page_puts_the_page_under_the_answer():
    model = scripted(
        calls(("show_page", {"title": "How an upload reaches etl-nightly", "html": PAGE})),
        says("The flow is in the page **How an upload reaches etl-nightly**."),
    )
    core = make(model, findings=False)

    answer = core.ask("Show me how an upload reaches etl-nightly")

    assert [page.title for page in answer.pages] == ["How an upload reaches etl-nightly"]
    assert answer.pages[0].html == PAGE.strip()
    assert "show_page" in model.bound[0]
    assert "Pages" in system_text(model) and "show_page(title, pieces)" in system_text(model)
    assert "aa-verdict" in system_text(model) and "walkthrough {" in system_text(model)
    assert "truly can't be done" in system_text(model)
    assert answer.calls[0].name == "show_page" and not answer.calls[0].error


@pytest.mark.usefixtures("seeded")
def test_show_page_again_with_its_title_replaces_it_and_the_budget_caps_the_rest():
    model = scripted(
        calls(("show_page", {"title": "One", "html": "<p>first</p>"})),
        calls(("show_page", {"title": "One", "html": "<p>second</p>"})),
        calls(("show_page", {"title": "Two", "html": "<p>two</p>"})),
        says("Done."),
    )
    core = make(model, findings=False, budget=Budget(pages=1), ask_more=False)

    answer = core.ask("Draw it")

    assert [(page.title, page.html) for page in answer.pages] == [("One", "<p>second</p>")]
    assert answer.calls[-1].refused == "pages"


@pytest.mark.usefixtures("seeded")
def test_bad_html_is_an_error_the_model_reads():
    model = scripted(calls(("show_page", {"title": "x", "html": "just words"})), says("Sorry."))
    answer = make(model, findings=False).ask("Draw it")
    assert answer.pages == [] and "isn't HTML" in answer.calls[0].error


@pytest.mark.usefixtures("seeded")
def test_pages_false_leaves_the_tool_out():
    core = make(findings=False, pages=False)
    assert not any(isinstance(kit, PageToolkit) for kit in core.toolkits)
    assert any(isinstance(kit, PageToolkit) for kit in make(findings=False).toolkits)


def test_a_saved_chat_keeps_its_pages_with_their_ids():
    page = AgentPage("Flow", PAGE)
    kept = answer_from_record(answer_record(AgentAnswer("q", text="a", pages=[page])))
    assert [(p.title, p.html, p.id) for p in kept.pages] == [("Flow", PAGE, page.id)]
    assert answer_from_record(answer_record(AgentAnswer("q"))).pages == []


@pytest.mark.usefixtures("seeded")
def test_a_notebook_names_the_pages_it_cant_show(capsys):
    view = AgentView(mode="text", progress="off", core=make(findings=False))
    view._show(view._answer_blocks(AgentAnswer("q", text="See the page.", pages=[AgentPage("Flow", PAGE)])))
    assert "1 page the agent designed (“Flow”)" in capsys.readouterr().out




@pytest.fixture
def served(request):
    request.getfixturevalue("seeded")
    view = AgentView(mode="html", progress="off", core=make(findings=False))
    page = AgentPage("How an upload reaches etl-nightly", PAGE)
    view.core.history.append(AgentAnswer("Show me", text="See the page.", pages=[page], thread=view.core.thread))
    app = create_app(ReportRunner(Settings(region="us-east-1")), TOKEN, cookie=COOKIE, agent=view)
    board = app.state.agent_sessions.board
    session = board.new_session("Show me")
    session.view, session.state = view, SessionState.DONE
    board._sessions[session.id] = session
    with TestClient(app) as client:
        yield client, page, session.id


def test_the_turn_names_its_pages(served):
    client, page, session_id = served
    turns = client.get(f"/api/agent/sessions/{session_id}", headers={TOKEN_HEADER: TOKEN}).json()["turns"]
    assert turns[-1]["pages"] == [{"id": page.id, "title": page.title, "size": page.size, "series": page.id,
                                   "version": 1, "what": "", "changed": 0, "style": "", "styled": 0,
                                   "parts": []}]


def test_a_page_is_served_sandboxed_only_with_the_cookie(served):
    client, page, _ = served
    assert client.get(f"/api/agent/pages/{page.id}", headers={TOKEN_HEADER: TOKEN}).status_code == 403
    assert client.get(f"/api/agent/pages/{page.id}?token={TOKEN}").status_code == 403

    client.cookies.set(COOKIE, TOKEN)
    shown = client.get(f"/api/agent/pages/{page.id}")
    assert shown.status_code == 200 and shown.headers["content-type"].startswith("text/html")
    assert shown.headers["content-security-policy"] == PAGE_POLICY
    assert "How an upload reaches etl-nightly" in shown.text and kit_script() in shown.text

    saved = client.get(f"/api/agent/pages/{page.id}?download=1")
    assert "how-an-upload-reaches-etl-nightly.html" in saved.headers["content-disposition"]
    assert client.get("/api/agent/pages/nope").status_code == 404
