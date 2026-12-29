"""
The lab's site: its routes (app.py) over tests run by the scripted model, that the built page is the one web/ makes, and
the page itself in Chromium.
"""

from __future__ import annotations

import hashlib
import os
import re
import threading
import time
from pathlib import Path

import pytest
import uvicorn
from fastapi.testclient import TestClient

from agent_lab import lab as lab_module
from agent_lab.app import SITE, create_app
from agent_lab.demo import toolkits_on
from agent_lab.lab import SERVICES, Lab
from agent_lab.scripted_model import TrialModel
from agent_lab.trials import CAUSES, FACT_READERS, TrialPlan
from aws_analyzer.agent import AgentAnalyzer

TOKEN = "test-token"
HEADERS = {"X-Agent-Lab-Token": TOKEN}
WEB = Path(__file__).resolve().parents[1] / "web"
BUILD_SETTINGS = ("index.html", "package-lock.json", "vite.config.ts")
CHROMIUM = os.environ.get("AWS_ANALYZER_TEST_CHROMIUM")
ARE_REQUIRED = os.environ.get("AWS_ANALYZER_PAGE_TESTS") == "required"
WAIT_MS = 30_000


@pytest.fixture
def lab(buckets, workflows, apis, tables, knowledge_bases):
    toolkits = toolkits_on(workflows, apis, knowledge_bases)
    return Lab(AgentAnalyzer(toolkits=toolkits, **{**buckets, "chat_model": TrialModel()}))


@pytest.fixture
def client(lab):
    with TestClient(create_app(lab, TOKEN)) as test_client:
        yield test_client


def _follow(client: TestClient, test_id: str) -> tuple[dict, list[dict]]:
    """
    Everything a test sends, asked for as the page does, with its summary at the end.
    """
    events: list[dict] = []
    while not events or events[-1]["kind"] != "ended":
        answer = client.get(f"/api/tests/{test_id}?after={len(events)}", headers=HEADERS)
        assert answer.status_code == 200, answer.text
        events += answer.json()["events"]
    return client.get(f"/api/tests/{test_id}?after={len(events)}", headers=HEADERS).json()["test"], events


def test_a_test_is_followed_from_its_facts_to_its_marks(client):
    started = client.post("/api/tests", headers=HEADERS, json={"questions": 4})
    assert started.status_code == 200, started.text
    summary, events = _follow(client, started.json()["id"])

    kinds = [event["kind"] for event in events]
    assert kinds.count("question") == kinds.count("marked") == 4 and "facts" in kinds
    assert [event["at"] for event in events] == sorted(event["at"] for event in events)
    answered = next(event["data"]["answer"] for event in events if event["kind"] == "answered")
    assert answered["nodes"] and answered["calls"][0]["code"].startswith("function_")
    assert summary["state"] == "done" and sum(summary["verdicts"].values()) == 4
    assert client.get("/api/lab", headers=HEADERS).json()["tests"][0]["id"] == summary["id"]


def test_every_service_can_be_picked_and_says_what_it_sends(client):
    offered = client.get("/api/lab", headers=HEADERS).json()["services"]
    assert [each["key"] for each in offered] == list(FACT_READERS)
    assert {each["key"]: each["place"] for each in offered} == {"lambda": "us-east-1", "s3": "this account",
                                                                   "stepfunctions": "us-east-1", "apigateway": "us-east-1",
                                                                   "dynamodb": "us-east-1", "bedrock_kb": "us-east-1"}
    assert "never what's in a file" in offered[1]["sends"] and "but not their values" in offered[2]["sends"]
    assert "but not who called" in offered[3]["sends"] and "but not their values" in offered[4]["sends"]
    assert "but not what's in the documents" in offered[5]["sends"]


def test_one_runs_at_a_time_and_stop_ends_it(client, monkeypatch):
    monkeypatch.setattr(lab_module.TrialRunner, "run", lambda self: self.stop.wait(10))
    first = client.post("/api/tests", headers=HEADERS, json={}).json()
    assert client.post("/api/tests", headers=HEADERS, json={}).status_code == 409
    assert client.delete(f"/api/tests/{first['id']}", headers=HEADERS).status_code == 200
    assert _follow(client, first["id"])[0]["state"] == "stopped"


@pytest.mark.parametrize(("asked", "why"), [({"questions": 0}, "between 1 and 100"), ({"service": "ec2"}, "'ec2' yet"),
                                            ({"marker": "nobody"}, "No model is saved yet")])
def test_a_test_that_cannot_be_run_is_refused_in_words(client, asked, why):
    refused = client.post("/api/tests", headers=HEADERS, json=asked)
    assert refused.status_code == 400 and why in refused.json()["detail"]


def test_a_problem_ends_the_test_and_frees_the_lab(client, monkeypatch):
    def fail(_runner):
        raise RuntimeError("no luck")

    monkeypatch.setattr(lab_module.TrialRunner, "run", fail)
    summary, events = _follow(client, client.post("/api/tests", headers=HEADERS, json={}).json()["id"])
    assert summary["state"] == "failed" and "RuntimeError: no luck" in events[0]["data"]["text"]
    assert client.post("/api/tests", headers=HEADERS, json={}).status_code == 200


def test_without_a_model_it_says_so_and_takes_one():
    with TestClient(create_app(Lab(AgentAnalyzer(toolkits=["lambda"], mcp=False)), TOKEN)) as client:
        assert not client.get("/api/lab", headers=HEADERS).json()["model"]["is_ready"]
        assert client.post("/api/tests", headers=HEADERS, json={}).status_code == 400
        asked = {"provider": "openai", "model": "gpt-4.1"}
        assert "OPENAI_API_KEY" in client.post("/api/model", headers=HEADERS, json=asked).json()["detail"]
        taken = client.post("/api/model", headers=HEADERS, json={**asked, "api_key": "sk-test"})
        assert taken.json()["model"]["is_ready"] and "sk-test" not in taken.text


def test_only_its_link_opens_it(client):
    assert client.get("/").status_code == 401
    assert client.get("/api/lab").status_code == 401
    assert client.get("/api/tests/nope", headers=HEADERS).status_code == 404
    page = client.get(f"/?token={TOKEN}")
    assert page.status_code == 200 and TOKEN in page.text and "script-src 'self'" in page.headers["content-security-policy"]
    assert client.get("/").status_code == 200


def test_the_site_is_built_from_web():
    names = [path.relative_to(WEB).as_posix() for path in (WEB / "src").rglob("*")
             if path.is_file() and ".test." not in path.name]
    digest = hashlib.sha256()
    for name in sorted([*names, *BUILD_SETTINGS]):
        digest.update(f"{name}\n".encode() + (WEB / name).read_bytes())
    built = (SITE / "sources.sha256").read_text().strip()
    assert digest.hexdigest() == built, "The site is older than agent-lab/web: run npm run build there."


def test_the_page_has_words_for_every_cause():
    written = (WEB / "src" / "causes.ts").read_text().partition("Record<Cause, Meaning> = {")[2].partition("\n};")[0]
    assert re.findall(r"^  (\w+): \{", written, re.MULTILINE) == list(CAUSES)


@pytest.fixture
def address(lab):
    server = uvicorn.Server(uvicorn.Config(create_app(lab, TOKEN), port=0, log_level="error"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(0.01)
    port = server.servers[0].sockets[0].getsockname()[1]
    yield f"http://127.0.0.1:{port}/?token={TOKEN}"
    server.should_exit = True
    thread.join()


@pytest.fixture
def page():
    playwright = pytest.importorskip("playwright.sync_api")
    with playwright.sync_playwright() as started:
        try:
            browser = started.chromium.launch(executable_path=CHROMIUM)
        except playwright.Error as exc:
            if ARE_REQUIRED:
                raise
            pytest.skip(f"no Chromium to open the page in: {exc}")
        opened = browser.new_page()
        opened.set_default_timeout(WAIT_MS)
        problems: list[str] = []
        opened.on("pageerror", lambda error: problems.append(str(error)))
        opened.on("console", lambda said: problems.append(said.text) if said.type == "error" else None)
        yield opened
        browser.close()
        assert not problems


def test_the_page_runs_a_test_and_opens_a_question(address, page):
    page.goto(address)
    page.get_by_label("Questions").fill("4")
    page.get_by_role("button", name="Run the test").click()
    page.get_by_role("link", name="New test").wait_for()
    assert "right" in page.locator("h1").inner_text() and TOKEN not in page.url
    assert page.locator("button.row").count() == 4

    page.locator("button.row").nth(2).click()
    assert page.locator(".inspector h2").inner_text() == page.locator(".row-question").nth(3).inner_text()
    assert page.locator(".key li").count() and page.locator(".answer-text").inner_text()

    page.reload()
    page.locator("button.row").nth(3).wait_for()
    page.get_by_role("link", name="New test").click()
    page.locator(".earlier a").wait_for()


def test_the_page_shows_why_an_answer_went_wrong(address, page, lab):
    test = lab.start(TrialPlan(questions=8, seed=1))
    page.goto(f"{address}#/test/{test.id}")
    page.get_by_role("link", name="New test").wait_for()
    causes = page.locator(".causes")
    assert "Made up" in causes.inner_text() and "Left out" in causes.inner_text()

    causes.get_by_role("button", name="Made up").click()
    assert page.locator("button.row").count() == 1 and "Made up" in page.locator(".row-note").last.inner_text()
    causes.locator("li", has_text="Made up").locator(".chip").click()
    trace = page.locator(".trace")
    assert "No tool returned 208 MB" in trace.locator("summary").inner_text()
    assert trace.locator("mark.is-said").inner_text() == "208 MB" and trace.locator(".is-broken").count() == 1
    trace.locator("button.found-call").first.click()
    page.locator(".steps details[open]").wait_for()

    facts = page.locator(".facts")
    asked = facts.locator(".fact-group li").count()
    facts.get_by_role("button", name="All").click()
    assert facts.locator(".fact-group li").count() > asked > 0


@pytest.mark.parametrize(("key", "place"), [("s3", "this account"), ("stepfunctions", "us-east-1"),
                                            ("apigateway", "us-east-1"), ("dynamodb", "us-east-1"),
                                            ("bedrock_kb", "us-east-1")])
def test_the_page_tests_the_service_picked(address, page, key, place):
    service = SERVICES[key]
    page.goto(address)
    page.get_by_label("Service").select_option(service.things)
    assert service.things in page.locator(".order").inner_text() and place in page.locator(".order").inner_text()
    page.get_by_label("Questions").fill("3")
    page.get_by_role("button", name="Run the test").click()
    page.get_by_role("link", name="New test").wait_for()
    assert f"Questions about {service.title}" in page.locator(".verdict").inner_text()
    assert page.locator("button.row").count() == 3

    page.get_by_role("link", name="New test").click()
    page.locator(".earlier a").wait_for()
    assert page.get_by_label("Service").input_value() == key
