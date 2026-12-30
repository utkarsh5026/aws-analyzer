"""
The web page (`aws-analyzer serve`, built from web/) in a real browser: Chromium through Playwright, on the real
server running on uvicorn, over demo.py's S3 and Lambda data in moto (and its fake Bedrock for the chat). Each test does what someone using the page
does (search a service, open what it finds in a tab, switch the theme, pick a command, fill its form, run it, go back,
follow a next step, find a command or a name with Ctrl K) and checks what they'd see. Every test also fails on an error in the page's script or a Content-Security-Policy refusal.

They need Playwright's Chromium (`python -m playwright install chromium`) and skip without it, except where
AWS_ANALYZER_PAGE_TESTS=required, as in CI's Page tests job, where a missing browser fails them. A Chromium already
on the machine can be named with AWS_ANALYZER_TEST_CHROMIUM (its executable's path).
"""

from __future__ import annotations

import importlib.util
import json
import os
import re
import socket
import sys
import threading
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen

import boto3
import httpx
import pytest
import uvicorn
from botocore.exceptions import ClientError
from moto import mock_aws

import fake_apigateway
import fake_apigateway_setup
import fake_s3_lake
import fake_live_execution
import fake_logs
import fake_stepfunctions

from aws_analyzer import __version__
from aws_analyzer._kit.blocks import _Title
from aws_analyzer.agent import AgentView, InvestigatorToolkit
from aws_analyzer.apigateway import APIGatewayAnalyzer, APIGatewayView
from aws_analyzer.bedrock_chat import BedrockChatAnalyzer, BedrockChatView
from aws_analyzer.bedrock_kb import BedrockKBAnalyzer, BedrockKBView
from aws_analyzer.lambda_functions import LambdaAnalyzer, LambdaView
from aws_analyzer.athena import AthenaAnalyzer, AthenaView
from aws_analyzer.ecs import ECSAnalyzer
from aws_analyzer.glue import GlueAnalyzer
from aws_analyzer.iam import IAMAnalyzer
from aws_analyzer.opensearch import OpenSearchAnalyzer, OpenSearchView
from aws_analyzer.rds import RDSAnalyzer
from aws_analyzer.redshift import RedshiftAnalyzer
from aws_analyzer.s3 import S3Analyzer, S3View
from aws_analyzer.sagemaker_env import SageMakerAnalyzer, SageMakerView
from aws_analyzer.server import feeds as feeds_module
from aws_analyzer.server.app import create_app
from aws_analyzer.server.catalog import SERVICES, PagesOnlyView
from aws_analyzer._kit.preflight import ALLOWED, MISSING, NOTHING_ALLOWS, PolicyAnswer
from aws_analyzer.server.demo import simulated
from aws_analyzer.server.machine_watch import watch_for
from aws_analyzer.server.notifications import follower
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.watch import watcher as watcher_module
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer, StepFunctionsView

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / ".claude" / "skills" / "demo" / "demo.py"
TOKEN = "page-test-token"
BUCKET_FOLDER = "s3://demo-lake/raw/"
ELSEWHERE = "#/lambda_functions/function_info?name=gdpr-export&region=eu-west-1&run=1"
REQUIRED = os.environ.get("AWS_ANALYZER_PAGE_TESTS") == "required"
CHROMIUM = os.environ.get("AWS_ANALYZER_TEST_CHROMIUM")
SERVER_START_SECONDS = 20
WAIT_MS = 15_000
HOME_SHOW_MS = 10_000
FAILED_REQUEST = "Failed to load resource"
DEMO_BUCKETS = 10
OPEN_TABS = ".aa-tab:not(.aa-tab-watch, .aa-tab-editor)"

pytestmark = pytest.mark.xdist_group("web_page")


def _missing(reason: str) -> None:
    if REQUIRED:
        pytest.fail(f"{reason} (AWS_ANALYZER_PAGE_TESTS=required)")
    pytest.skip(reason)


try:
    from playwright.sync_api import Error as PlaywrightError
    from playwright.sync_api import Page, expect, sync_playwright
except ImportError:
    sync_playwright = None


def _demo_module():
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    module = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = module
    spec.loader.exec_module(module)
    return module


def _free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


SERVED_AGENT: dict = {}
DEMO_SYNC_SECONDS = 2.0


def _demo_views() -> dict:
    """
    Views on demo.py's S3 and Lambda data, seeded in the moto mock that's running, and on its fake Bedrock (whose
    knowledge bases' buckets are in moto too: DEMO_BUCKETS counts S3's three, theirs and Athena's), with
    fake_s3_lake's warehouse beside them.
    """
    demo = _demo_module()
    demo.SYNC_SECONDS = DEMO_SYNC_SECONDS
    demo.seed_s3()
    fake_s3_lake.seed(datetime.now(timezone.utc))
    demo.seed_dynamodb()
    lambda_clients = demo.seed_lambda_functions() or {}
    bedrock_clients = demo.seed_bedrock_kb() or {}
    SERVED_AGENT["view"] = AgentView(mode="html", progress="off", toolkits=["lambda", "s3", "vpc"],
                                     lambda_clients=lambda_clients.get("clients"), chat_model=demo._demo_model())
    SERVED_AGENT["view"].core._clients["bedrock"] = bedrock_clients["clients"]["bedrock"]
    s3_core = S3Analyzer(region="us-east-1")
    kb_core = BedrockKBAnalyzer(region="us-east-1", **bedrock_clients)
    s3_core._simulate = kb_core._simulate = simulated
    return {"s3": S3View(s3_core, mode="html", progress="off"),
            "bedrock_kb": BedrockKBView(kb_core, mode="html", progress="off"),
            "bedrock_chat": BedrockChatView(BedrockChatAnalyzer(region="us-east-1", **bedrock_clients), mode="html",
                                            progress="off"),
            "lambda_functions": LambdaView(LambdaAnalyzer(region="us-east-1", **lambda_clients), mode="html",
                                           progress="off")}


def _wait_until_started(server: uvicorn.Server) -> None:
    deadline = time.monotonic() + SERVER_START_SECONDS
    while not server.started:
        if time.monotonic() > deadline:
            raise RuntimeError("The page's server didn't start.")
        time.sleep(0.05)


SERVED_VIEWS: dict = {}
SAGEMAKER_HOOKS = ("_run", "_cpu_ticks", "_process_ticks", "_jupyter_get", "_disk_usage", "_cpu_count", "_gpu_query")


def _sagemaker_view() -> SageMakerView:
    """
    SageMaker on demo.py's Studio space, its machine's ten minutes already read, so This machine's chart is full.
    """
    demo = _demo_module()
    core = SageMakerAnalyzer(region="us-east-1", **demo.seed_sagemaker_env())
    demo.fill_machine_history(core)
    return SageMakerView(core, mode="html", progress="off")


def _put_back_sagemaker(hooks: dict) -> None:
    """
    The hooks demo.py's machine set on SageMakerAnalyzer, as they were, so other tests read their own fake machines.
    """
    for name, hook in hooks.items():
        if name in SageMakerAnalyzer.__dict__:
            delattr(SageMakerAnalyzer, name)
        if hook is not None:
            setattr(SageMakerAnalyzer, name, hook)


def _no_functions(now: datetime) -> None:
    """
    Stands in for fake_apigateway's Lambda functions, which would add a function and runs to the Lambda scene the
    other tests count on.
    """


def _apigateway_view() -> APIGatewayView:
    """
    API Gateway's View over acme's six APIs and their CloudWatch numbers, without the Lambda functions behind them, and
    what its Test tab sends calls through: a stand-in for the internet.
    """
    with patch.object(fake_apigateway, "_functions", _no_functions):
        seeded = _demo_module().seed_apigateway()
    core = APIGatewayAnalyzer(region="us-east-1", **seeded)
    fake_apigateway_setup.add_clients(core)
    core.api_transport = fake_apigateway_setup.Caller(core)
    core._simulate = simulated
    return APIGatewayView(core, mode="html", progress="off")


def _stepfunctions_view() -> StepFunctionsView:
    """
    Step Functions' View over acme's state machines and their executions, without the Lambda functions behind them.
    """
    fakes = fake_stepfunctions.clients(datetime.now(timezone.utc).replace(microsecond=0))
    core = StepFunctionsAnalyzer(region="us-east-1", clients=fakes)
    core._simulate = simulated
    return StepFunctionsView(core, mode="html", progress="off")


def _opensearch_view() -> OpenSearchView:
    """
    OpenSearch's View over acme's domains and Serverless collections, each answered by an in-memory OpenSearch.
    """
    core = OpenSearchAnalyzer(region="us-east-1", **_demo_module().seed_opensearch())
    return OpenSearchView(core, mode="html", progress="off")


def _athena_view() -> AthenaView:
    """
    Athena's View over acme's workgroups, a week of queries and the Glue catalog, its tables' folders in moto.
    """
    core = AthenaAnalyzer(region="us-east-1", **_demo_module().seed_athena())
    return AthenaView(core, mode="html", progress="off")


def _ecs_view() -> PagesOnlyView:
    """
    ECS's reads over acme's clusters: it has pages only, so its View just holds its analyzer.
    """
    return PagesOnlyView(ECSAnalyzer(region="us-east-1", **_demo_module().seed_ecs()))


def _iam_view() -> PagesOnlyView:
    """
    acme's IAM roles (tests/fake_iam.py).
    """
    return PagesOnlyView(IAMAnalyzer(region="us-east-1", **_demo_module().seed_iam()))


def _glue_view() -> PagesOnlyView:
    """
    Glue's reads over acme's jobs, which have pages only too.
    """
    return PagesOnlyView(GlueAnalyzer(region="us-east-1", **_demo_module().seed_glue()))


def _rds_view() -> PagesOnlyView:
    """
    RDS's reads over acme's databases, which have pages only too.
    """
    return PagesOnlyView(RDSAnalyzer(region="us-east-1", **_demo_module().seed_rds()))


def _redshift_view() -> PagesOnlyView:
    """
    Redshift's reads over acme's clusters and workgroups, which have pages only too.
    """
    return PagesOnlyView(RedshiftAnalyzer(region="us-east-1", **_demo_module().seed_redshift()))


@pytest.fixture(scope="module")
def served() -> Iterator[str]:
    """
    The page's address: the real app on uvicorn, on a free port, in a thread, over demo data in moto. Its Views are in
    SERVED_VIEWS, for a test that holds a command back.
    """
    hooks = {name: SageMakerAnalyzer.__dict__.get(name) for name in SAGEMAKER_HOOKS}
    with mock_aws():
        SERVED_VIEWS.update(_demo_views())
        _demo_module().seed_vpc()
        SERVED_VIEWS["sagemaker_env"] = _sagemaker_view()
        SERVED_VIEWS["apigateway"] = _apigateway_view()
        SERVED_VIEWS["stepfunctions"] = _stepfunctions_view()
        SERVED_VIEWS["opensearch"] = _opensearch_view()
        SERVED_VIEWS["athena"] = _athena_view()
        SERVED_VIEWS["ecs"] = _ecs_view()
        SERVED_VIEWS["glue"] = _glue_view()
        SERVED_VIEWS["rds"] = _rds_view()
        SERVED_VIEWS["redshift"] = _redshift_view()
        SERVED_VIEWS["iam"] = _iam_view()
        _demo_module().seed_cloudwatch_logs()
        runner = ReportRunner(Settings(region="us-east-1"), views=SERVED_VIEWS)
        port = _free_port()
        app = create_app(runner, TOKEN, cookie=f"aws_analyzer_{port}", agent=SERVED_AGENT["view"])
        SERVED_AGENT["sessions"] = app.state.agent_sessions
        SERVED_AGENT["follower"] = runner.follower
        config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
        server = uvicorn.Server(config)
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        _wait_until_started(server)
        yield f"http://127.0.0.1:{port}"
        server.should_exit = True
        thread.join(timeout=SERVER_START_SECONDS)
        watch_for(SERVED_VIEWS["sagemaker_env"].core).stop()
        SERVED_VIEWS.clear()
        SERVED_AGENT.clear()
        _put_back_sagemaker(hooks)


def _launch(playwright):
    options = {"executable_path": CHROMIUM} if CHROMIUM else {}
    try:
        return playwright.chromium.launch(**options)
    except PlaywrightError as error:
        _missing(f"No Chromium for Playwright: {str(error).splitlines()[0]}")


@pytest.fixture(scope="module")
def chromium():
    if sync_playwright is None:
        _missing("Playwright isn't installed (pip install -r requirements-dev.txt)")
    with sync_playwright() as playwright:
        browser = _launch(playwright)
        yield browser
        browser.close()


@dataclass
class Troubles:
    """
    What went wrong in the page while a test used it: script errors and what its Content-Security-Policy refused.
    """

    errors: list[str] = field(default_factory=list)


@pytest.fixture
def troubles() -> Troubles:
    return Troubles()


def _page_in(chromium, troubles: Troubles, *, scheme: str = "light") -> Page:
    page = chromium.new_page(viewport={"width": 1280, "height": 900}, color_scheme=scheme)
    page.set_default_timeout(WAIT_MS)
    page.on("pageerror", lambda error: troubles.errors.append(f"script error: {error}"))
    page.on("console", lambda message: _note_console(message, troubles))
    return page


def _note_console(message, troubles: Troubles) -> None:
    """
    Notes a console error: the page's own, or what its Content-Security-Policy refused ("Refused to ..."). The
    browser's line for an answer that wasn't 200 isn't one: a test that makes the server refuse a call expects it.
    """
    is_failed_request = message.text.startswith(FAILED_REQUEST)
    if message.type == "error" and not is_failed_request:
        troubles.errors.append(f"console: {message.text}")


@pytest.fixture
def page(chromium, troubles: Troubles) -> Iterator[Page]:
    """
    A new page for the test. A request the test was still changing when it ended (see _answer_from) is let go before
    the page closes, or its error would fail the next test's setup.
    """
    page = _page_in(chromium, troubles)
    yield page
    page.unroute_all(behavior="ignoreErrors")
    page.close()
    _follow_nothing()
    assert troubles.errors == []


def _follow_nothing() -> None:
    """
    Lets go of what the test's pages had followed by opening it while it ran, so the next test's bell is quiet.
    """
    if following := SERVED_AGENT.get("follower"):
        for each in list(following._follows):
            following.forget(each)


def _open(page: Page, served: str, hash_: str = "") -> None:
    page.goto(f"{served}/?token={TOKEN}{hash_}")
    page.locator(".aa-home, .aa-svc").first.wait_for()


PLAIN_TITLE = "Plain service"


@pytest.fixture
def plain_service(page) -> str:
    """
    A service with no pages of its own yet, as a new one starts: messaging's commands under another name, added to what
    the server offers. It's drawn as cards, its commands listed beside it.
    """
    def with_one_more(route) -> None:
        answer = route.fetch()
        offered = answer.json()
        messaging = next(service for service in offered["services"] if service["key"] == "messaging")
        offered["services"].append({**messaging, "key": "plain", "title": PLAIN_TITLE, "checkable": False})
        route.fulfill(response=answer, json=offered)

    page.route("**/api/catalog", with_one_more)
    return "#/plain"


def _status(page: Page):
    return page.locator(".aa-status")


def _wait_for_report(page: Page) -> None:
    expect(page.locator(".aa-status button", has_text="Run again")).to_be_visible()
    expect(page.locator(".aa-report")).to_be_visible()


def _wait_until(page, expression: str, arg: object = None) -> None:
    """
    Waits for a JavaScript expression to be true. Playwright's own wait_for_function repeats its check with eval()
    inside the page, which the page's Content-Security-Policy refuses unless the first check already passed.
    """
    deadline = time.monotonic() + WAIT_MS / 1000
    while not page.evaluate(expression, arg):
        assert time.monotonic() < deadline, f"Not true after {WAIT_MS} ms: {expression}"
        page.wait_for_timeout(50)


def _hash(page: Page) -> str:
    return page.evaluate("decodeURIComponent(location.hash)")


def _assert_centred(panel) -> None:
    """
    The panel has the same room on its left as on its right, in the box around it.
    """
    box, around = panel.bounding_box(), panel.locator("..").bounding_box()
    left_of, right_of = box["x"] - around["x"], around["x"] + around["width"] - box["x"] - box["width"]
    assert left_of > 0 and abs(left_of - right_of) < 2


def test_a_missing_permission_is_centred_on_a_list_page(page, served):
    message = ("AWS refused it (AccessDeniedException): User: arn:aws:iam::123456789012:user/ana is not authorized to "
               "perform: dynamodb:ListTables on resource: * because no identity-based policy allows it")
    page.route("**/api/dynamodb/tables*", lambda route: route.fulfill(status=502, json={"message": message}))
    _open(page, served, "#/dynamodb/tables")
    panel = page.locator("section.aa-access")
    expect(panel.locator("h3")).to_have_text("Couldn't read the tables: a permission is missing")
    _assert_centred(panel)


def test_a_missing_permission_shows_the_policy_to_add(page, served):
    message = ("AWS refused it (AccessDeniedException): User: arn:aws:sts::123456789012:assumed-role/notebook-role/i-0 "
               "is not authorized to perform: lambda:GetFunction on resource: "
               "arn:aws:lambda:us-east-1:123456789012:function:orders-etl because no identity-based policy allows it")
    page.route("**/api/lambda_functions/functions/orders-etl*",
               lambda route: route.fulfill(status=502, json={"message": message}))
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    panel = page.locator(".aa-access").first
    expect(panel.locator("h3")).to_have_text("Couldn't read orders-etl: a permission is missing")
    expect(panel).to_contain_text("The role notebook-role isn't allowed lambda:GetFunction")
    expect(panel.locator("pre")).to_contain_text("function:orders-etl")
    expect(panel.locator("pre")).not_to_contain_text("lambda:ListFunctions")
    expect(panel.locator("pre .tok-propertyName", has_text="Action")).to_be_visible()
    expect(panel.locator("pre .tok-string", has_text="lambda:GetFunction")).to_be_visible()
    _assert_centred(panel)
    panel.get_by_role("button", name="Everything for Lambda").click()
    expect(panel.locator("pre")).to_contain_text("lambda:ListFunctions")


def test_the_home_page_searches_one_service_and_reads_only_it(page, served):
    _open(page, served)
    expect(page.locator(".aa-home-title")).to_have_text("Find anything in your account")
    expect(page.locator(".aa-results-head")).to_contain_text("functions in Lambda")
    expect(page.locator(".aa-home-tile", has_text="Lambda").locator(".aa-read")).to_have_count(1)
    expect(page.locator(".aa-home-tile", has_text="S3").locator(".aa-read")).to_have_count(0)
    expect(page.locator(".aa-home-tile", has_text="S3")).to_have_attribute("title", "A click reads its names, once")
    page.fill("#search", "orders")
    expect(page.locator(".aa-hit-name").first).to_have_text("orders-etl")
    expect(page.locator("#where")).to_have_text("us-east-1Read-only")
    expect(page.locator(".aa-ver")).not_to_be_empty()
    assert page.title() == "aws-analyzer"


def test_a_service_read_once_shows_its_names_from_memory_in_another(page, served):
    _open(page, served)
    page.locator(".aa-home-tile", has_text="S3").click()
    expect(page.locator(".aa-results-head")).to_contain_text("buckets in S3")
    page.locator(".aa-home-tile", has_text="Lambda").click()
    page.fill("#search", "demo-lake")
    memory = page.locator(".aa-memory")
    expect(memory).to_contain_text("from memory · no new reads")
    expect(memory.locator("a", has_text="demo-lake")).to_be_visible()
    expect(page.locator(".aa-home-tile", has_text="S3").locator(".aa-read")).to_have_count(1)


def test_pasting_an_address_picks_its_service(page, served):
    _open(page, served)
    expect(page.locator(".aa-results-head")).to_contain_text("in Lambda")
    page.fill("#search", "s3://demo-lake/raw/2026/")
    expect(page.locator(".aa-home-tile.aa-on .aa-home-tile-name")).to_have_text("S3")
    expect(page.locator("#search")).to_have_value("s3://demo-lake/raw/2026/")
    expect(page.locator(".aa-place-name")).to_have_text("s3://demo-lake/raw/2026/")
    expect(page.locator(".aa-hit-name").first).to_have_text("demo-lake")
    page.fill("#search", "s3://demo-lake")
    expect(page.locator(".aa-place")).to_have_count(0)
    expect(page.locator(".aa-hit.aa-on .aa-hit-name")).to_have_text("demo-lake")


CUSTOMERS = "s3://demo-lake/curated/customers.csv"
CUSTOMERS_OPEN = f"#/s3/browse?uri=s3://demo-lake/curated/&file={CUSTOMERS}"


def test_a_pasted_s3_path_finds_the_file_itself(page, served):
    _open(page, served)
    page.fill("#search", CUSTOMERS)
    expect(page.locator(".aa-place")).to_contain_text("File in s3://demo-lake/curated/")
    page.keyboard.press("Enter")
    expect(page.locator(".aa-s3-row.aa-on")).to_contain_text("customers.csv")
    assert _hash(page) == CUSTOMERS_OPEN


def test_enter_right_after_pasting_an_s3_path_still_opens_the_file(page, served):
    _open(page, served)
    page.fill("#search", CUSTOMERS)
    page.keyboard.press("Enter")
    expect(page.locator(".aa-s3-row.aa-on")).to_contain_text("customers.csv")


def test_a_pasted_s3_path_with_nothing_there_says_so(page, served):
    _open(page, served)
    page.fill("#search", "s3://demo-lake/curated/nope.csv")
    page.keyboard.press("Enter")
    expect(page.locator(".aa-place")).to_contain_text("no file or folder named 'nope.csv'")
    expect(page.locator(".aa-home-title")).to_be_visible()


def test_ctrl_k_opens_the_file_a_pasted_s3_path_names(page, served):
    _open(page, served)
    page.keyboard.press("Control+k")
    page.fill("#palette-input", CUSTOMERS)
    expect(page.locator("#palette-list li").first).to_contain_text("File in s3://demo-lake/curated/")
    page.keyboard.press("Enter")
    expect(page.locator(".aa-s3-row.aa-on")).to_contain_text("customers.csv")
    expect(page.locator("#palette")).to_be_hidden()


def test_a_whole_arn_finds_its_function_in_every_search_box(page, served):
    arn = "arn:aws:lambda:us-east-1:123456789012:function:orders-etl"
    _open(page, served)
    expect(page.locator(".aa-results-head")).to_contain_text("in Lambda")
    page.fill("#search", f'"{arn}:prod",')
    expect(page.locator("#search")).to_have_value("orders-etl")
    expect(page.locator(".aa-hit-name").first).to_have_text("orders-etl")
    expect(page.locator(".aa-elsewhere")).to_have_count(0)
    page.keyboard.press("Control+k")
    page.fill("#palette-input", arn)
    expect(page.locator("#palette-list li .aa-t").first).to_have_text("orders-etl · function · Lambda")
    page.fill("#palette-input", "arn:aws:s3:::demo-lake/raw/a.csv")
    expect(page.locator("#palette-list li .aa-t").nth(0)).to_have_text("s3://demo-lake/raw/a.csv · file")
    expect(page.locator("#palette-list li .aa-t").nth(1)).to_have_text("demo-lake · bucket · S3")
    page.fill("#palette-input", "arn:aws:s3:::nobody-has-this")
    expect(page.locator(".aa-palette-note")).to_contain_text("Nothing in S3 is named")
    _open(page, served, "#/lambda_functions/list")
    page.fill("#aa-fl-find", arn)
    expect(page.locator(".aa-fl-name a")).to_have_text(["orders-etl"])


def test_an_arn_from_another_region_says_so(page, served):
    arn = "arn:aws:lambda:eu-west-1:123456789012:function:orders-etl"
    _open(page, served)
    expect(page.locator(".aa-results-head")).to_contain_text("in Lambda")
    page.fill("#search", arn)
    elsewhere = page.locator(".aa-elsewhere")
    expect(elsewhere).to_contain_text("Ireland (eu-west-1)")
    link = elsewhere.get_by_role("link", name="Open orders-etl there")
    expect(link).to_have_attribute("href", re.compile("@function/arn.*eu-west-1.*orders-etl"))
    _open(page, served, "#/lambda_functions/list")
    expect(page.locator(".aa-fl-name a").first).to_be_visible()
    page.fill("#aa-fl-find", arn)
    expect(page.get_by_text("pick it in the region menu")).to_be_visible()


def test_a_result_opens_in_a_tab_that_comes_back_after_a_reload(page, served):
    _open(page, served)
    page.fill("#search", "orders-etl")
    page.locator(".aa-hit-name", has_text="orders-etl").click()
    expect(page.locator(".aa-ov-strip")).to_be_visible()
    assert _hash(page) == "#/lambda_functions/@function/orders-etl"
    tab = page.locator(".aa-tab.aa-on")
    expect(tab).to_contain_text("orders-etl")
    expect(page.locator(OPEN_TABS)).to_have_count(2)
    page.reload()
    expect(page.locator(OPEN_TABS)).to_have_count(2)
    page.locator(".aa-tab-close").click()
    expect(page.locator(OPEN_TABS)).to_have_count(1)
    expect(page.locator(".aa-home-title")).to_be_visible()


def test_enter_opens_the_picked_result_and_new_tab_keeps_the_one_open(page, served):
    _open(page, served)
    page.fill("#search", "report")
    page.keyboard.press("Enter")
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("report-api")
    page.locator(".aa-tab", has_text="Home").click()
    page.fill("#search", "orders-etl")
    page.locator(".aa-hit").first.hover()
    page.locator(".aa-hit-tab").first.click()
    expect(page.locator(OPEN_TABS)).to_have_count(3)
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("orders-etl")


def test_the_theme_switch_is_kept(page, served):
    _open(page, served)
    page.locator(".aa-appearance-button").click()
    page.locator(".aa-modes button", has_text="Dark").click()
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")
    assert page.evaluate("document.body.dataset.jpThemeLight") == "false"
    page.reload()
    page.locator(".aa-home").wait_for()
    assert page.evaluate("document.documentElement.dataset.theme") == "dark"
    page.locator(".aa-appearance-button").click()
    page.locator(".aa-modes button", has_text="Light").click()
    expect(page.locator("html")).to_have_attribute("data-theme", "light")


SCENE_ADDRESSES = {
    "s3": "#/s3/@bucket/demo-lake?tab=empty", "lambda_functions": "#/lambda_functions/@function/orders-etl",
    "dynamodb": "#/dynamodb/@table/orders", "stepfunctions": "#/stepfunctions/@machine/order-pipeline",
    "apigateway": "#/apigateway/@api/orders-api", "vpc": "#/vpc/@vpc/acme-prod",
    "bedrock_kb": "#/bedrock_kb/@kb/support-docs", "opensearch": "#/opensearch/@store/vectors-prod",
    "ecs": "#/ecs/@service/prod%2Fcheckout-api", "glue": "#/glue/@job/orders-daily-etl",
    "rds": "#/rds/@database/instance%2Forders-db",
    "redshift": "#/redshift/@warehouse/cluster%2Forders-dw",
    "iam": "#/iam/@role/acme-lambda-role",
}


def test_each_service_has_a_scene_of_its_own(page, served):
    """
    What a page shows while it waits for AWS: every read of a service is held, so each scene stays to be seen. A
    service that opens on a list draws grey lines there, so a thing's page of its own shows its scene; the chat's
    service is on Bedrock's pages.
    """
    page.route(re.compile(r"/api/(?!catalog|jobs)"), lambda route: None)
    _open(page, served)
    missing = []
    for key in [service.key for service in SERVICES if service.key != "bedrock_chat"]:
        page.evaluate("address => { location.hash = address; }", SCENE_ADDRESSES.get(key, f"#/{key}"))
        try:
            page.locator(f".aa-scene-{key}").first.wait_for(timeout=4_000)
        except PlaywrightError:
            missing.append(key)
    assert not missing


def test_a_service_s_icon_has_a_move_of_its_own_when_pointed_at(page, served):
    _open(page, served)
    page.evaluate("location.hash = '#/s3'")
    page.locator(".aa-svc", has_text="Athena").hover()
    icon = page.locator(".aa-svc img[src$='/athena.svg']")
    expect(icon).to_have_css("animation-name", "aa-icon-owl")


def test_the_agent_has_a_scene_that_jumps_when_clicked(page, served):
    _open(page, served)
    page.evaluate("location.hash = '#/agent'")
    page.locator(".aa-scene-agent").click()
    expect(page.locator(".aa-scene-agent .aa-sc-poke")).to_have_count(7)


def test_nothing_moves_when_the_system_asks_for_less_motion(page, served):
    page.emulate_media(reduced_motion="reduce")
    _open(page, served)
    page.evaluate("location.hash = '#/agent'")
    expect(page.locator(".aa-scene-agent")).to_be_visible()
    moving = "document.querySelector('.aa-scene-agent').getAnimations({subtree: true}).length"
    assert page.evaluate(moving) == 0


def test_a_page_at_rest_stops_moving(page, served):
    """
    A scene greets with a few rounds and rests, so a page left open costs nothing: every animation on it ends.
    """
    _open(page, served)
    page.evaluate("location.hash = '#/agent'")
    expect(page.locator(".aa-scene-agent:not(.aa-working)")).to_be_visible(timeout=20_000)
    rounds = """[...document.querySelector('.aa-scene-agent').getAnimations({subtree: true})]
        .map((each) => each.effect.getComputedTiming().iterations)"""
    assert all(count != float("inf") for count in page.evaluate(rounds))


REPLAYED = "#/stepfunctions/@machine/order-pipeline?tab=executions&execution=ord-7f3a"


def test_an_execution_can_be_watched_walking_its_graph(page, served):
    """
    Replay opens the graph and plays: a token walks it, pausing holds it, and the end falls over where it failed.
    """
    _open(page, served, REPLAYED)
    page.locator(".aa-sfn-inspector button", has_text="Replay").click()
    expect(page.locator(".aa-rp-token")).to_have_count(1)
    expect(page.locator(".aa-player-says")).to_contain_text("ValidateOrder")
    page.locator(".aa-player-button").click()
    expect(page.locator(".aa-player-button")).to_have_text("Play")
    page.locator(".aa-player-slider").press("End")
    expect(page.locator(".aa-player-says")).to_have_text("It ends without succeeding, at OrderFailed")
    expect(page.locator(".aa-mood-fallen")).to_have_count(1)
    expect(page.locator(".aa-player-button")).to_have_text("Play again")


FLOW_GRAPH = "#/stepfunctions/@machine/order-pipeline"


def _drag(page, box: dict, dx: int, dy: int) -> None:
    """
    Drags with the mouse from the middle of a box.
    """
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + dx / 2, y + dy / 2)
    page.mouse.move(x + dx, y + dy)
    page.mouse.up()


def test_a_state_machines_graph_is_dragged_from_a_state_without_picking_it(page, served):
    _open(page, served, FLOW_GRAPH)
    state = page.locator(".aa-sfn-box", has_text="LoadOrders").last
    state.scroll_into_view_if_needed()
    before = state.bounding_box()
    _drag(page, before, 60, 40)
    after = state.bounding_box()
    assert (round(after["x"] - before["x"]), round(after["y"] - before["y"])) == (60, 40)
    expect(page.locator(".aa-sfn-state")).to_have_count(0)
    state.click()
    expect(page.locator(".aa-sfn-state")).to_contain_text("LoadOrders")


def test_a_state_machines_graph_takes_the_whole_window_with_its_state_beside_it(page, served):
    _open(page, served, FLOW_GRAPH)
    page.locator(".aa-sfn-zoom").get_by_role("button", name="Full screen").click()
    part = page.locator(".aa-sfn-flow")
    window = page.viewport_size
    _wait_until(page, "document.querySelector('.aa-sfn-flow').matches(':popover-open')")
    assert part.bounding_box() == {"x": 0, "y": 0, "width": window["width"], "height": window["height"]}
    state = page.locator(".aa-sfn-box", has_text="LoadOrders").last
    before = state.bounding_box()
    page.mouse.move(before["x"] + before["width"] / 2, before["y"] + before["height"] / 2)
    fitted = page.locator(".aa-sfn-zoom span").inner_text()
    page.mouse.wheel(0, -100)
    expect(page.locator(".aa-sfn-zoom span")).not_to_have_text(fitted)
    after = state.bounding_box()
    assert after["width"] > before["width"]
    assert abs((after["x"] + after["width"] / 2) - (before["x"] + before["width"] / 2)) < 4
    state.click()
    expect(part.locator(".aa-sfn-state")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".aa-full-window")).to_have_count(0)
    expect(part.locator(".aa-sfn-state")).to_be_visible()


def test_an_executions_path_goes_full_screen_with_its_replay_and_the_step_picked(page, served):
    _open(page, served, "#/stepfunctions/@execution/ord-7f3a?machine=order-pipeline")
    page.locator(".aa-sfn-path").get_by_role("button", name="Full screen").click()
    full = page.locator(".aa-full-window")
    window = page.viewport_size
    assert full.bounding_box() == {"x": 0, "y": 0, "width": window["width"], "height": window["height"]}
    full.locator(".aa-sfn-box", has_text="ChargeCard").last.click()
    expect(full.locator(".aa-sfn-beside")).to_contain_text("3 tries")
    full.locator(".aa-player-button").click()
    expect(full.locator(".aa-rp-token")).to_have_count(1)
    page.keyboard.press("Escape")
    expect(full).to_have_count(0)
    expect(page.locator(".aa-rp-token")).to_have_count(1)


def test_a_call_makes_its_trip_and_a_504_leaves_the_backend_working(page, served):
    _open(page, served, "#/apigateway/@api/orders-api?tab=calls")
    expect(page.locator(".aa-trip-station")).to_have_count(4)
    page.locator(".aa-player-slider").press("Home")
    expect(page.locator(".aa-player-says")).to_have_text("API Gateway takes the call")
    page.locator(".aa-player-slider").press("End")
    expect(page.locator(".aa-player-says")).to_contain_text("The caller gets 504 after 29 s")
    expect(page.locator(".aa-trip-lane")).to_have_count(2)


def test_a_maps_traffic_goes_a_few_rounds_then_rests(page, served):
    _open(page, served, "#/apigateway/@api/orders-api")
    expect(page.locator(".aa-traffic > i").first).to_be_attached()
    expect(page.locator(".aa-traffic > .aa-refused")).to_have_count(1)
    rounds = """document.querySelector('.aa-traffic').getAnimations({subtree: true})
        .map((each) => each.effect.getComputedTiming().iterations)"""
    assert page.evaluate(rounds) and all(count != float("inf") for count in page.evaluate(rounds))


def test_a_maps_dots_are_left_out_when_less_motion_is_asked_for(page, served):
    page.emulate_media(reduced_motion="reduce")
    _open(page, served, "#/apigateway/@api/orders-api")
    expect(page.locator(".aa-traffic")).to_be_attached()
    expect(page.locator(".aa-traffic > i")).to_have_count(0)


def test_the_appearance_menu_picks_a_colour_scheme_and_closes_on_escape(page, served):
    _open(page, served)
    page.locator(".aa-appearance-button").click()
    expect(page.locator(".aa-tiles button")).to_have_count(12)
    page.locator(".aa-tiles button", has_text="Deep teal").click()
    expect(page.locator("html")).to_have_attribute("data-scheme", "teal")
    expect(page.locator(".aa-tiles button", has_text="Deep teal")).to_have_attribute("aria-pressed", "true")
    expect(page.locator(".aa-appearance-about")).to_contain_text("Calm and technical")
    page.keyboard.press("Escape")
    expect(page.locator(".aa-appearance-panel")).to_have_count(0)


def test_nim_answers_why_a_function_fails_and_what_to_do_first(page, served):
    """
    The chips under a verdict: one question open at a time, its answer in the bubble with Nim's mood going along, the
    error logs read only once someone asks why, and a second click putting the bubble away.
    """
    asked: list[str] = []
    page.on("request", lambda request: asked.append(request.url) if "/why?" in request.url else None)
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    panel = page.locator(".aa-ov-verdict")
    why = panel.get_by_role("button", name="Why is it failing?")
    expect(why).to_be_visible(timeout=20_000)
    bubble = panel.locator(".aa-nim-bubble-box")
    expect(bubble).to_have_count(0)
    assert asked == []

    why.click()
    expect(bubble).to_contain_text("errors in its logs", timeout=20_000)
    expect(why).to_have_attribute("aria-expanded", "true")
    assert len(asked) == 1

    panel.get_by_role("button", name="What do I do first?").click()
    expect(bubble.locator(".aa-nim-says")).to_contain_text("Start with this:")
    expect(panel.locator(".aa-nim")).to_have_class(re.compile("aa-is-worried"))
    expect(why).to_have_attribute("aria-expanded", "false")

    panel.get_by_role("button", name="What do I do first?").click()
    expect(bubble).to_have_count(0)
    expect(panel.locator(".aa-nim")).to_have_class(re.compile("aa-is-flopped"))


def test_nim_answers_with_the_mascot_off_and_without_motion(page, served):
    page.add_init_script("localStorage.setItem('aa-mascot', 'off')")
    page.emulate_media(reduced_motion="reduce")
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    panel = page.locator(".aa-ov-verdict")
    panel.get_by_role("button", name="Is it serious?").click(timeout=20_000)
    expect(panel.locator(".aa-nim-says")).to_have_text("Yes: an event that keeps failing is lost for good.")
    expect(panel.locator(".aa-b-command")).to_contain_text("aws lambda put-function-event-invoke-config")
    expect(panel.locator(".aa-mood-icon")).to_be_visible()
    expect(page.locator(".aa-nim, .aa-talking")).to_have_count(0)


def test_nim_says_how_to_get_back_a_server_that_is_gone(page, served, troubles):
    _open(page, served)
    page.route("**/api/lambda_functions/functions/report-api*", lambda route: route.abort())
    page.evaluate("location.hash = '#/lambda_functions/@function/report-api'")
    trouble = page.locator(".aa-trouble")
    trouble.get_by_role("button", name="How do I get it back?").click()
    expect(trouble.locator(".aa-b-command")).to_contain_text("aws-analyzer serve")
    trouble.get_by_role("button", name="Did I lose anything?").click()
    expect(trouble.locator(".aa-nim-says")).to_contain_text("Nothing in your AWS account changed")


def test_the_mascot_can_be_turned_off_for_plain_icons(page, served):
    """
    The Appearance menu's switch takes Nim off every page, a plain icon saying how things went, and a reload keeps it.
    """
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    expect(page.locator(".aa-ov-verdict .aa-nim")).to_be_visible(timeout=20_000)
    page.locator(".aa-appearance-button").click()
    switch = page.get_by_role("switch", name="Cloud mascot")
    expect(switch).to_have_attribute("aria-checked", "true")
    switch.click()
    expect(switch).to_have_attribute("aria-checked", "false")
    expect(page.locator(".aa-nim")).to_have_count(0, timeout=HOME_SHOW_MS)
    expect(page.locator(".aa-ov-verdict .aa-mood-icon.aa-is-flopped")).to_be_visible()
    expect(page.locator(".aa-ask-agent .aa-mood-icon")).to_be_visible()

    page.reload()
    expect(page.locator(".aa-ov-verdict .aa-mood-icon.aa-is-flopped")).to_be_visible(timeout=20_000)
    page.evaluate("location.hash = '#/messaging'")
    expect(page.locator(".aa-mx-flow")).to_be_visible(timeout=20_000)
    expect(page.locator(".aa-nim, .aa-scene")).to_have_count(0)

    page.locator(".aa-appearance-button").click()
    page.get_by_role("switch", name="Cloud mascot").click()
    expect(page.locator(".aa-ov-verdict .aa-nim")).to_be_visible(timeout=HOME_SHOW_MS)


def test_nim_goes_home_and_comes_back_and_a_second_click_cuts_it_short(page, served):
    """
    The switch is kept at once while Nim walks home; clicking it again ends that show and starts the one back, and
    nothing of either is left on the page.
    """
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    expect(page.locator(".aa-ov-verdict .aa-nim")).to_be_visible(timeout=20_000)
    page.locator(".aa-appearance-button").click()
    switch = page.get_by_role("switch", name="Cloud mascot")
    show = page.locator(".aa-home-show")
    switch.click()
    expect(show.locator(".aa-nim")).to_have_count(1)
    expect(switch).to_have_attribute("aria-checked", "false")
    assert page.evaluate("localStorage.getItem('aa-mascot')") == "off"
    expect(page.locator(".aa-ov-verdict .aa-mood-icon")).to_have_count(1)

    switch.click()
    expect(switch).to_have_attribute("aria-checked", "true")
    expect(show).to_have_count(1)
    expect(show).to_have_count(0, timeout=HOME_SHOW_MS)
    expect(page.locator(".aa-ov-verdict .aa-nim")).to_be_visible()
    assert page.evaluate("localStorage.getItem('aa-mascot')") == "on"

    page.reload()
    expect(page.locator(".aa-ov-verdict .aa-nim")).to_be_visible(timeout=20_000)
    expect(show).to_have_count(0)


def test_the_mascot_goes_at_once_when_less_motion_is_asked_for(page, served):
    page.emulate_media(reduced_motion="reduce")
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    expect(page.locator(".aa-ov-verdict .aa-nim")).to_be_visible(timeout=20_000)
    page.locator(".aa-appearance-button").click()
    page.get_by_role("switch", name="Cloud mascot").click()
    expect(page.locator(".aa-ov-verdict .aa-mood-icon")).to_be_visible(timeout=1_000)
    expect(page.locator(".aa-home-show, .aa-nim")).to_have_count(0)


def test_ctrl_k_finds_names_already_read(page, served):
    _open(page, served)
    expect(page.locator(".aa-results-head")).to_contain_text("in Lambda")
    page.keyboard.press("Control+k")
    page.keyboard.type("orders-etl")
    first = page.locator("#palette-list li").first
    expect(first.locator(".aa-t")).to_have_text("orders-etl · function · Lambda")
    page.keyboard.press("Enter")
    expect(page.locator(".aa-pagetitle code")).to_have_text("orders-etl")
    assert _hash(page) == "#/lambda_functions/@function/orders-etl"


def test_messaging_opens_on_its_overview_with_no_menu_beside_it(page, served):
    _open(page, served)
    page.locator(".aa-browse a", has_text="SQS").click()
    expect(page.locator(".aa-ov-verdict")).to_be_visible(timeout=20_000)
    expect(page.locator(".aa-svc.aa-on")).to_have_text("SQS, SNS & EventBridge")
    expect(page.locator(".aa-side .aa-cmds, .aa-side-fold, .aa-page-cards")).to_have_count(0)


def test_messagings_tabs_are_lists_whose_lines_open_a_page_of_their_own(page, served, watched_queue):
    """
    Queues, topics and rules are lists, dead letters a list beside the one picked, none of them a report; a queue's
    line opens its page, and an old report's address goes there too.
    """
    _open(page, served, "#/messaging/queues")
    page.get_by_role("button", name="Read again").click()
    line = page.locator(".aa-mx-line", has=page.get_by_text("refunds", exact=True))
    expect(line).to_contain_text(WATCHED_QUEUE)
    page.get_by_label("Search a queue, its senders or its readers…").fill("no-such-queue")
    expect(page.locator(".aa-nothing")).to_contain_text("Nothing matches")
    page.get_by_label("Search a queue, its senders or its readers…").fill("refunds")
    line.click()
    assert _hash(page) == "#/messaging/@queue/refunds"
    expect(page.locator(".aa-pagetitle")).to_contain_text("refunds")
    expect(page.locator(".aa-mx-node.aa-here")).to_contain_text("refunds")
    expect(page.locator(".aa-mx-settings")).to_contain_text(f"3 tries, then {WATCHED_QUEUE}")
    page.locator("a.aa-mx-node", has_text=WATCHED_QUEUE).click()
    expect(page.locator(".aa-mx-neighbours").first).to_contain_text("Whose failures it catches")

    page.evaluate("location.hash = '#/messaging/queue_info?name=refunds&run=1'")
    expect(page.locator(".aa-pagetitle")).to_contain_text("refunds")
    assert _hash(page) == "#/messaging/@queue/refunds"

    page.evaluate(f"location.hash = '#/messaging/dead_letters?queue={WATCHED_QUEUE}'")
    expect(page.locator(".aa-mx-dead-detail h2")).to_have_text(WATCHED_QUEUE)
    for tab in ("topics", "rules"):
        page.evaluate(f"location.hash = '#/messaging/{tab}'")
        expect(page.locator(".aa-crumbs")).to_contain_text(tab.title())
        expect(page.locator(".aa-ov-verdict, .aa-nothing").first).to_be_visible()
    expect(page.locator(".aa-report, .aa-side .aa-cmds")).to_have_count(0)


def test_a_queues_page_follows_it_live_until_stopped(page, served, watched_queue, monkeypatch):
    """
    A queue's Right now panel counts a message as it arrives, says when one fails, and stops and starts again.
    """
    monkeypatch.setitem(feeds_module.FEEDS, ("messaging", "queue"),
                        replace(feeds_module.FEEDS["messaging", "queue"], every=0.3))
    sqs = boto3.client("sqs", region_name="us-east-1")
    _open(page, served, "#/messaging/queues")
    page.get_by_role("button", name="Read again").click()
    page.locator(".aa-mx-line", has=page.get_by_text("refunds", exact=True)).click()
    live = page.locator(".aa-mx-live")
    expect(live.locator(".aa-mx-live-head")).to_have_text("Nothing waits")
    sqs.send_message(QueueUrl=sqs.get_queue_url(QueueName="refunds")["QueueUrl"], MessageBody="{}")
    expect(live.locator(".aa-mx-live-head")).to_have_text("1 message waits")
    expect(page.locator(".aa-ov-strip")).to_contain_text("Waiting now1")
    sqs.send_message(QueueUrl=watched_queue, MessageBody="{}")
    expect(live.locator(".aa-mx-live-head")).to_have_text("1 message just failed")
    expect(live.locator(".aa-mx-live-failed")).to_have_count(1)
    expect(live.locator("a", has_text=f"Open {WATCHED_QUEUE}")).to_be_visible()
    live.get_by_role("button", name="Stop").click()
    expect(live.locator("h2")).to_have_text("Stopped")
    live.get_by_role("button", name="Look again").click()
    expect(live.locator("h2")).to_have_text("Right now")


def test_the_services_beside_fold_to_their_icons_and_stay_folded(page, served, plain_service):
    _open(page, served, plain_service)
    side = page.locator(".aa-side")
    expect(side.locator(".aa-cmds")).to_be_visible()
    side.locator(".aa-side-fold").click()
    expect(side).to_have_class(re.compile(r"\baa-folded\b"))
    expect(side.locator(".aa-cmds")).to_have_count(0)
    expect(side.locator(".aa-svc.aa-on img")).to_be_visible()
    assert side.bounding_box()["width"] < 80
    page.reload()
    expect(page.locator(".aa-side")).to_have_class(re.compile(r"\baa-folded\b"))
    page.locator(".aa-side-fold").click()
    expect(page.locator(".aa-side .aa-cmds")).to_be_visible()


SIDE_ON_RIGHT = re.compile(r"(^|\s)aa-on-right(\s|$)")


def test_the_services_side_moves_to_the_right_and_back_and_stays_there(page, served, plain_service):
    _open(page, served, plain_service)
    side = page.locator(".aa-side")
    page_width = page.viewport_size["width"]
    assert side.bounding_box()["x"] == 0
    page.get_by_role("button", name="Move the sidebar to the right").click()
    _expect_side_at_right(page, page_width)
    page.reload()
    _expect_side_at_right(page, page_width)
    side.locator(".aa-side-fold").click()
    _expect_side_at_right(page, page_width)
    page.get_by_role("button", name="Move the sidebar to the left").click()
    expect(side).not_to_have_class(SIDE_ON_RIGHT)
    assert side.bounding_box()["x"] == 0


def _expect_side_at_right(page, page_width):
    """
    The side ends at the page's right edge, its icons outermost, and what the page shows ends where the side begins.
    """
    expect(page.locator(".aa-side")).to_have_class(SIDE_ON_RIGHT)
    side, rail, main = (page.locator(part).bounding_box() for part in (".aa-side", ".aa-rail", ".aa-main"))
    assert side["x"] + side["width"] == pytest.approx(page_width, abs=1)
    assert rail["x"] + rail["width"] == pytest.approx(page_width, abs=1)
    assert main["x"] == 0
    assert main["x"] + main["width"] == pytest.approx(side["x"], abs=1)


def test_the_ask_drawer_stays_clear_of_a_side_on_the_right(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    page.get_by_role("button", name="Move the sidebar to the right").click()
    expect(page.locator(".aa-side")).to_have_class(SIDE_ON_RIGHT)
    side_starts = page.locator(".aa-side").bounding_box()["x"]
    page.locator(".aa-ask-agent").click()
    drawer = page.locator("aside.aa-ask").bounding_box()
    assert drawer["x"] + drawer["width"] == pytest.approx(side_starts, abs=1)


def test_a_service_icon_in_the_folded_side_opens_it(page, served, plain_service):
    _open(page, served, plain_service)
    side = page.locator(".aa-side")
    side.locator(".aa-side-fold").click()
    expect(side).to_have_class(re.compile(r"\baa-folded\b"))
    page.evaluate("location.hash = '#/s3'")
    side.locator(".aa-svc[href='#/plain']").click()
    expect(side).not_to_have_class(re.compile(r"\baa-folded\b"))
    expect(side.locator(".aa-svc.aa-on")).to_contain_text(PLAIN_TITLE)
    expect(side.locator(".aa-cmds")).to_be_visible()


def test_the_form_writes_the_call_as_in_a_notebook(page, served):
    _open(page, served, "#/s3/ls")
    call = page.locator(".aa-callbox input")
    expect(call).to_have_value("ls()")
    page.fill("#f-uri", BUCKET_FOLDER)
    page.check("input[name=details]")
    expect(call).to_have_value(f"ls('{BUCKET_FOLDER}', details=True)")
    page.uncheck("input[name=details]")
    page.fill("#f-limit", "1,000")
    expect(call).to_have_value(f"ls('{BUCKET_FOLDER}', limit=1000)")


def test_a_list_typed_in_a_box_keeps_its_commas_in_the_call(page, served):
    _open(page, served, "#/bedrock_chat/ask_all")
    page.fill("#f-questions", "['Refunds, how long?', 'Is it covered?']")
    expect(page.locator(".aa-callbox input")).to_have_value("ask_all(questions=['Refunds, how long?', 'Is it covered?'])")


def test_a_list_runs_as_soon_as_its_opened_with_a_filter_box_in_place_of_match(page, served):
    _open(page, served, "#/bedrock_chat/inference_profiles")
    _wait_for_report(page)
    expect(page.locator("#f-match")).to_have_count(0)
    rows = page.locator(".aa-report tbody tr")
    count = page.locator(".aa-list-filter-count")
    expect(count).to_have_text(re.compile(r"^\d+ rows$"))
    total = rows.count()
    page.keyboard.press("/")
    page.keyboard.type("global claude")
    expect(count).to_have_text(re.compile(rf"^\d+ of {total}$"))
    for text in rows.all_inner_texts():
        assert "global" in text.lower() and "claude" in text.lower()
    assert "q=global+claude" in _hash(page) and "run=" not in _hash(page)
    page.reload()
    _wait_for_report(page)
    expect(page.locator(".aa-list-filter input")).to_have_value("global claude")
    expect(count).to_have_text(re.compile(rf"^\d+ of {total}$"))
    page.fill(".aa-list-filter input", "nothing-is-called-this")
    expect(page.locator(".aa-b-nomatch")).to_be_visible()


def test_a_lists_match_from_a_link_fills_the_filter_and_the_whole_list_is_read(page, served):
    _open(page, served, "#/bedrock_chat/inference_profiles?match=support")
    _wait_for_report(page)
    expect(page.locator(".aa-list-filter input")).to_have_value("support")
    expect(_status(page).locator("code")).to_have_text("inference_profiles()")
    expect(page.locator(".aa-report tbody tr")).to_have_count(1)
    page.fill(".aa-list-filter input", "")
    expect(page.locator(".aa-report tbody tr")).to_have_count(11)


def test_a_command_that_needs_nothing_but_isnt_a_list_still_waits_for_run(page, served):
    _open(page, served, "#/bedrock_chat/transcript")
    expect(page.locator(".aa-bar-row button[type=submit]")).to_have_text("Run")
    expect(page.locator(".aa-report")).to_have_count(0)


def test_running_shows_the_report_and_puts_the_run_in_the_address(page, served):
    _open(page, served, "#/s3/ls")
    page.fill("#f-uri", BUCKET_FOLDER)
    page.click(".aa-run")
    _wait_for_report(page)
    assert _hash(page) == f"#/s3/ls?uri={BUCKET_FOLDER}&run=1"
    expect(_status(page).locator("code")).to_have_text(f"ls('{BUCKET_FOLDER}')")
    expect(_status(page)).to_contain_text(re.compile(r" · [\d.]+ s · "))
    expect(page.locator(".aa-report")).to_contain_text("backfill")
    assert page.title() == "ls · S3 · aws-analyzer"


def test_back_and_forward_show_a_report_again_without_running_it(page, served):
    _open(page, served, "#/s3/ls")
    page.fill("#f-uri", BUCKET_FOLDER)
    page.click(".aa-run")
    _wait_for_report(page)
    page.go_back()
    expect(page.locator(".aa-report")).to_have_count(0)
    expect(page.locator("#f-uri")).to_have_value("")
    page.go_forward()
    expect(_status(page)).to_contain_text("shown from earlier")
    expect(page.locator("#f-uri")).to_have_value(BUCKET_FOLDER)


def test_an_address_with_run_runs_its_command_when_opened(page, served):
    _open(page, served, ELSEWHERE)
    _wait_for_report(page)
    expect(_status(page).locator("code")).to_have_text("function_info('gdpr-export', region='eu-west-1')")
    expect(page.locator("#f-name")).to_have_value("gdpr-export")


def _without_job_streams(page) -> list[str]:
    """
    Refuses every job's Server-Sent Events, as a SageMaker notebook instance's proxy holds them back, and keeps the
    job sockets the page opens.
    """
    sockets: list[str] = []
    page.route(re.compile(r".*/api/jobs/[^/]+/events.*"), lambda route: route.abort())
    page.on("websocket", lambda socket: sockets.append(socket.url))
    return sockets


def test_a_report_comes_over_the_jobs_websocket(page, served):
    sockets = _without_job_streams(page)
    _open(page, served, f"#/s3/summary?uri={BUCKET_FOLDER}&run=1")
    _wait_for_report(page)
    expect(_status(page)).to_contain_text(re.compile(r" · [\d.]+ s · "))
    assert any("/api/jobs/" in url and "/socket?after=" in url for url in sockets)


def test_the_chat_answers_over_the_jobs_websocket(page, served):
    sockets = _without_job_streams(page)
    _open(page, served, "#/bedrock_kb/chat")
    box = page.get_by_label("Your question")
    box.fill("How do refunds work?")
    expect(page.get_by_role("button", name="Ask", exact=True)).to_be_enabled()
    box.press("Enter")
    expect(page.locator(".aa-chat-answer .aa-bk-answer").first).to_contain_text("Refunds are issued", timeout=20_000)
    assert any("/socket?after=" in url for url in sockets)


def test_a_report_falls_back_to_server_sent_events_when_a_socket_cant_open(page, served):
    page.route_web_socket(re.compile(r".*/api/jobs/.*"), lambda socket: socket.close())
    streams: list[str] = []
    page.on("request", lambda request: streams.append(request.url) if "/events" in request.url else None)
    _open(page, served, f"#/s3/summary?uri={BUCKET_FOLDER}&run=1")
    expect(page.locator(".aa-report")).to_be_visible(timeout=20_000)
    assert any("/api/jobs/" in url for url in streams)


def test_run_again_runs_it_afresh(page, served):
    _open(page, served, f"#/s3/ls?uri={BUCKET_FOLDER}&run=1")
    _wait_for_report(page)
    page.goto(f"{served}/?token={TOKEN}#/s3")
    page.go_back()
    expect(_status(page)).to_contain_text("shown from earlier")
    page.locator(".aa-status button", has_text="Run again").click()
    expect(_status(page)).to_contain_text(re.compile(r" · [\d.]+ s · "))


def test_a_next_step_opens_its_place_in_the_s3_browser(page, served):
    _open(page, served, f"#/s3/find?uri={BUCKET_FOLDER}&run=1")
    _wait_for_report(page)
    page.locator(".aa-step-run").first.click()
    expect(page.locator(".aa-switch")).to_have_count(0)
    assert _hash(page).startswith("#/s3/browse?")


def test_a_long_report_opens_in_parts_one_at_a_time(page, served):
    _open(page, served, ELSEWHERE)
    _wait_for_report(page)
    parts = page.locator(".aa-b-partlist [role=tab]")
    expect(parts.first).to_have_attribute("aria-selected", "true")
    parts.filter(has_text="What triggers it").click()
    expect(page.locator(".aa-b-partlist [aria-selected=true]")).to_have_text("What triggers it")
    expect(page.locator(".aa-report table")).to_have_count(1)
    page.keyboard.press("ArrowDown")
    expect(page.locator(".aa-b-partlist [aria-selected=true]")).to_have_text("The last 30 days")
    expect(page.locator(".aa-b-next")).to_be_visible()
    expect(page.locator(".aa-report")).not_to_contain_text("Ran with")


def test_a_report_in_parts_can_be_read_as_one_page_and_the_page_remembers(page, served):
    _open(page, served, ELSEWHERE)
    _wait_for_report(page)
    page.locator("button", has_text="Show as one page").click()
    expect(page.locator(".aa-b-partlist")).to_have_count(0)
    expect(page.locator(".aa-report")).to_contain_text("What triggers it")
    expect(page.locator(".aa-report")).to_contain_text("What it can reach")
    page.reload()
    _wait_for_report(page)
    expect(page.locator(".aa-b-partlist")).to_have_count(0)
    page.locator("button", has_text="Show in parts").click()
    expect(page.locator(".aa-b-partlist")).to_be_visible()


def test_a_call_in_a_lambda_report_opens_its_tab_on_the_functions_page(page, served):
    _open(page, served, "#/lambda_functions/how_it_works?name=support-agent-actions&run=1")
    _wait_for_report(page)
    page.locator(".aa-b-next li", has_text="file='actions.py'").locator(".aa-step-run").click()
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Code")
    assert _hash(page) == "#/lambda_functions/@function/support-agent-actions?tab=code&file=actions.py"


@pytest.mark.parametrize("address, goes_to", [
    ("errors?name=orders-etl&since=7d&run=1", "@function/orders-etl?tab=errors&since=7d"),
    ("performance?name=orders-etl&run=1", "@function/orders-etl?tab=performance"),
    ("runs?name=orders-etl&where=cold&run=1", "@function/orders-etl?tab=logs&search=cold"),
    ("diff?name=orders-etl&old=1&run=1", "@function/orders-etl?tab=changes&old=1"),
    ("function_info?name=orders-etl&run=1", "@function/orders-etl"),
    ("functions", "list"),
])
def test_an_old_lambda_report_address_opens_the_page_that_took_its_place(page, served, address, goes_to):
    _open(page, served, f"#/lambda_functions/{address}")
    expect(page.locator(".aa-pagetitle, .aa-head h1").first).to_be_visible()
    expect(page.locator(".aa-switch")).to_have_count(0)
    assert _hash(page) == f"#/lambda_functions/{goes_to}"


def test_the_switcher_lists_the_services_commands_and_opens_one(page, served):
    _open(page, served, "#/bedrock_chat/runs")
    page.locator(".aa-switch h1 button").click()
    expect(page.locator(".aa-switch-list input")).to_be_focused()
    page.keyboard.type("compare")
    found = page.locator(".aa-switch-items a").first
    expect(found).to_contain_text("Compare test runs")
    found.click()
    assert _hash(page) == "#/bedrock_chat/compare_runs"
    expect(page.locator(".aa-switch h1")).to_contain_text("Compare test runs")
    page.locator(".aa-switch h1 button").click()
    expect(page.locator(".aa-switch-list input")).to_be_focused()
    page.keyboard.type("saved runs")
    page.keyboard.press("Enter")
    expect(page.locator(".aa-switch h1")).to_contain_text("Load saved runs")


def test_an_old_s3_command_has_nothing_to_switch_to(page, served):
    _open(page, served, "#/s3/largest")
    expect(page.locator(".aa-switch h1")).to_contain_text("The biggest files")
    expect(page.locator(".aa-switch h1 button")).to_be_disabled()


def test_lambdas_icon_opens_the_function_list_with_no_menu_beside_it(page, served, plain_service):
    """
    Lambda, its functions, then one of them: two clicks from another service's page to a function's, with no page in between. The
    side folded on that page stays folded, since Lambda has no commands to unfold it for.
    """
    _open(page, served, plain_service)
    side = page.locator(".aa-side")
    side.locator(".aa-side-fold").click()
    side.locator(".aa-svc[title=Lambda]").click()
    expect(page.locator(".aa-head h1")).to_have_text("Functions")
    assert _hash(page) == "#/lambda_functions"
    expect(side.locator(".aa-cmds, .aa-side-fold")).to_have_count(0)
    page.locator(".aa-fl-name a", has_text="orders-etl").click()
    expect(page.locator(".aa-pagetitle code")).to_have_text("orders-etl")
    expect(side.locator(".aa-cmds")).to_have_count(0)
    _open(page, served, plain_service)
    expect(side).to_have_class(re.compile(r"\baa-folded\b"))


def test_the_call_is_shown_before_a_run_and_behind_its_button_after(page, served):
    _open(page, served, "#/lambda_functions/how_it_works?name=support-agent-actions&run=1")
    _wait_for_report(page)
    expect(page.locator(".aa-callbox")).to_be_hidden()
    expect(page.locator(".aa-options")).to_have_text("2 options")
    page.locator(".aa-callswitch").click()
    expect(page.locator(".aa-callbox input")).to_have_value("how_it_works('support-agent-actions')")


def test_the_form_folds_away_under_a_report(page, served):
    _open(page, served, "#/lambda_functions/how_it_works?name=support-agent-actions&run=1")
    _wait_for_report(page)
    expect(page.locator("#f-region")).to_be_hidden()
    page.locator(".aa-options").click()
    expect(page.locator("#f-region")).to_be_visible()


def test_the_changes_tab_compares_the_code_now_with_the_version_before_it(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    page.locator(".aa-ov-go", has_text="What changed").click()
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Changes")
    expect(page.locator(".aa-ov-verdict-head")).to_have_text("It now calls DynamoDB PutItem, which it didn't before")
    expect(page.locator(".aa-ch-stop [aria-current]")).to_have_count(2)
    expect(page.locator(".aa-ch-file")).to_have_count(2)
    expect(page.locator(".aa-ch-row.aa-added")).to_have_count(2)
    expect(page.locator(".aa-ch-call")).to_have_text("New here: DynamoDB PutItem. Its role needs dynamodb:PutItem")
    page.locator(".aa-ch-file", has_text="requirements.txt").click()
    expect(page.locator(".aa-ch-row.aa-removed")).to_contain_text("psycopg2-binary==2.9.9")
    page.reload()
    expect(page.locator(".aa-ch-file-head h2")).to_have_text("requirements.txt")
    page.locator(".aa-ch-file", has_text="etl.py").click()
    page.locator(".aa-ch-file-head a").click()
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Code")


def test_the_changes_tab_compares_the_versions_picked(page, served):
    _open(page, served, "#/lambda_functions/@function/churn-scoring?tab=changes&new=2")
    expect(page.locator(".aa-ov-verdict-detail")).to_contain_text("Version 2 compared with version 1")
    _pick(page, "The newer version", "$LATEST")
    expect(page.locator(".aa-ov-verdict-detail")).to_contain_text("$LATEST compared with version 1")
    page.locator(".aa-ch-stop a", has_text="v1").click()
    expect(page.locator(".aa-ov-verdict-head")).to_have_text("Nothing to compare version 1 with")


def test_the_changes_tab_says_how_to_keep_versions_when_there_are_none(page, served):
    _open(page, served, "#/lambda_functions/@function/report-api?tab=changes")
    expect(page.locator(".aa-ov-verdict-head")).to_have_text("Nothing to compare $LATEST with")
    expect(page.locator(".aa-b-command")).to_contain_text("aws lambda publish-version \\ --function-name report-api")
    _open(page, served, "#/lambda_functions/@function/report-api?tab=changes&old=9")
    expect(page.locator("main")).to_contain_text("report-api has no version or alias named 9.")


def test_a_functions_settings_tab_reads_each_setting_in_words(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=settings")
    expect(page.locator(".aa-ov-verdict-head")).to_have_text("5 settings worth changing")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("A python3.9 function with 1 GB")
    expect(page.locator(".aa-st-nav a")).to_contain_text(["What it runs", "Memory, time and room", "Network"])
    runtime = page.locator('[data-setting="runtime"]')
    expect(runtime).to_contain_text("python3.9")
    expect(runtime.locator(".aa-st-command")).to_contain_text("--runtime python3.14")
    expect(page.locator('[data-setting="variables"] .aa-marked')).to_have_text("DB_PASSWORD")
    expect(page.locator(".aa-st")).not_to_contain_text("change-me")
    page.locator('[data-setting="memory"] .aa-st-link').click()
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Cost")


def test_a_functions_vpc_setting_opens_the_vpcs_own_page(page, served):
    _open(page, served, "#/lambda_functions/@function/churn-scoring?tab=settings")
    vpc = page.locator('[data-setting="vpc"]')
    vpc_id = vpc.locator(".aa-st-value code").inner_text()
    link = vpc.locator(".aa-st-link")
    expect(link).to_have_text("Open the VPC's page")
    link.click()
    expect(page).to_have_url(re.compile(f"#/vpc/@vpc/{vpc_id}$"))
    expect(page.locator(".aa-pagetitle")).to_contain_text(vpc_id, timeout=20_000)


def test_a_functions_page_opens_on_its_overview_with_its_tabs(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    expect(page.locator(".aa-ov-strip")).to_be_visible()
    expect(page.locator(".aa-pagetitle code")).to_have_text("orders-etl")
    tabs = ["Overview", "Settings", "Errors", "Logs", "Performance", "Cost", "Code", "Changes", "Invoke"]
    expect(page.locator(".aa-pagetabs a")).to_have_text(tabs)
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Overview")
    expect(page.locator(".aa-ov-center")).to_contain_text("orders-etl")
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("orders-etl")
    page.locator(".aa-pagetabs a", has_text="Errors").click()
    expect(page.locator(".aa-err-chart")).to_be_visible()
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("orders-etl · errors")


def test_pointing_at_a_tab_shows_a_card_saying_what_its_for(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    expect(page.locator(".aa-ov-strip")).to_be_visible()
    page.locator(".aa-pagetabs a", has_text="Errors").hover()
    card = page.locator(".aa-tip.aa-tip-on")
    expect(card).to_be_visible()
    expect(card).to_contain_text("Why did it fail, and is it still failing?")
    expect(card).to_contain_text("Reads CloudWatch Logs and metrics")
    page.keyboard.press("Escape")
    expect(card).to_have_count(0)
    page.locator(".aa-tab.aa-on").hover()
    expect(page.locator(".aa-tip.aa-tip-on")).to_contain_text("Lambda function · Overview tab")
    expect(page.locator(".aa-tip.aa-tip-on .aa-tip-badge")).to_have_text("Open now")


KB_FILES = "#/bedrock_kb/@kb/support-docs?tab=files"


def test_a_knowledge_bases_page_opens_on_its_overview_with_its_tabs(page, served):
    _open(page, served, "#/bedrock_kb/@kb/support-docs")
    expect(page.locator(".aa-pagetitle code")).to_have_text("support-docs")
    expect(page.locator(".aa-pagetabs a")).to_have_text(["Overview", "Connections", "Files", "Syncs", "Search", "Chat"])
    expect(page.locator(".aa-ov-verdict")).to_contain_text("2 files failed to index", timeout=20_000)
    page.locator(".aa-pagetabs a", has_text="Files").click()
    expect(page.locator(".aa-kb-file").first).to_contain_text("Failed")


def test_the_knowledge_base_overview_draws_every_file_as_a_square_that_opens_it(page, served):
    _open(page, served, "#/bedrock_kb/@kb/support-docs")
    expect(page.locator(".aa-kbo-square")).to_have_count(44, timeout=20_000)
    expect(page.locator(".aa-kbo-square.aa-sq-failed")).to_have_count(2)
    expect(page.locator(".aa-ov-stat", has_text="Waiting for a sync")).to_contain_text("3")
    expect(page.locator(".aa-kbo-dot").first).to_be_attached()
    expect(page.locator(".aa-kbo-built")).to_contain_text("OpenSearch Serverless")
    expect(page.locator(".aa-ov-fix").first).to_contain_text("failed to index")
    page.locator(".aa-kbo-square.aa-sq-failed").first.click()
    expect(page.locator(".aa-kb-panel")).to_be_visible()
    assert "tab=files" in page.url and "file=" in page.url


def test_the_connections_tab_lights_a_things_path_and_opens_it(page, served):
    _open(page, served, "#/bedrock_kb/@kb/support-docs")
    page.locator(".aa-kbo-built a", has_text="See its connections").click()
    expect(page.locator(".aa-cx h2")).to_contain_text("2 agents ask it", timeout=20_000)
    expect(page.locator(".aa-cx-store")).to_contain_text("kb-support", timeout=20_000)
    expect(page.locator(".aa-cx-store")).to_contain_text("13,420 entries")
    page.locator("[data-key='field:vector']").hover()
    expect(page.locator("[data-key='field:text']")).to_have_class(re.compile("aa-dim"))
    expect(page.locator("[data-key='model']")).not_to_have_class(re.compile("aa-dim"))
    page.locator("[data-key='index']").click()
    expect(page.locator(".aa-cx-gone")).to_contain_text("every answer stops")
    assert "pick=index" in page.url
    page.locator(".aa-cx-opens a", has_text="Look at its documents").click()
    expect(page.locator(".aa-pagetitle code")).to_have_text("kb-support", timeout=20_000)


def test_a_knowledge_bases_role_says_what_it_is_not_allowed(page, served):
    _open(page, served, "#/bedrock_kb/@kb/legacy-faq?tab=connections")
    expect(page.locator(".aa-cx-role")).to_contain_text("2 of the 5 things it needs aren't allowed", timeout=20_000)
    page.locator(".aa-cx-role button").click()
    expect(page.locator(".aa-cx-checks li", has_text="not allowed")).to_have_count(2)


def test_a_knowledge_bases_file_opens_in_s3_unless_its_gone_from_it(page, served):
    _open(page, served, KB_FILES + "&state=deleted")
    page.locator(".aa-kb-file").first.click()
    expect(page.locator(".aa-kb-panel")).to_contain_text("not in S3")
    expect(page.locator(".aa-kb-panel button", has_text="Open in S3")).to_have_count(0)
    _open(page, served, KB_FILES + "&file=policies/warranty.pdf")
    page.locator(".aa-kb-panel button", has_text="Open in S3").click()
    expect(page).to_have_url(re.compile(r"#/s3/browse\?.*file=.*warranty\.pdf"))
    expect(page.locator(".aa-s3-row.aa-on")).to_contain_text("warranty.pdf", timeout=20_000)


def test_a_file_is_followed_into_the_index_chunk_by_chunk(page, served):
    _open(page, served, KB_FILES + "&search=warranty.pdf")
    page.locator(".aa-kb-file").first.click()
    page.locator(".aa-kb-panel a", has_text="Follow it into the index").click()
    expect(page.locator(".aa-tr-stop")).to_contain_text("It got all the way", timeout=20_000)
    expect(page.locator(".aa-tr-chunk")).to_have_count(5)
    page.locator(".aa-tr-chunk").nth(2).click()
    expect(page.locator(".aa-tr-entry")).to_contain_text("page 4")
    assert "chunk=3" in page.url
    page.go_back()
    expect(page.locator(".aa-tr-chunk").first).to_have_attribute("aria-pressed", "true")


def test_the_regions_connections_show_what_nothing_uses(page, served):
    _open(page, served, "#/bedrock_kb/connections")
    expect(page.locator(".aa-cx h1")).to_contain_text("4 knowledge bases and 5 vector databases", timeout=20_000)
    page.locator(".aa-cx fieldset button", has_text="Unused").click()
    lit = page.locator(".aa-cx-card:not(.aa-dim)")
    expect(lit).to_have_count(1)
    expect(lit).to_contain_text("kb-sandbox")
    lit.click()
    expect(page.locator(".aa-cx-panel")).to_contain_text("paid for around the clock")


def test_the_overviews_verdict_opens_the_failed_files(page, served):
    _open(page, served, "#/bedrock_kb/@kb/support-docs")
    page.locator(".aa-ov-verdict a", has_text="Failed files").click(timeout=20_000)
    expect(page.locator(".aa-kb-file")).to_have_count(2)


def test_a_knowledge_base_with_no_files_to_list_draws_its_syncs_instead(page, served):
    _open(page, served, "#/bedrock_kb/@kb/legacy-faq")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("FAILED", timeout=20_000)
    expect(page.locator(".aa-kbo-squares")).to_have_count(0)
    expect(page.locator(".aa-kbo-syncs")).to_contain_text("No sync in the last 30 days")


def test_the_files_tab_lists_problems_first_and_narrows_with_chips_and_the_search(page, served):
    _open(page, served, KB_FILES)
    expect(page.locator(".aa-kb-syncs code").first).to_contain_text("start-ingestion-job")
    expect(page.locator(".aa-kb-syncs")).to_contain_text("37 of 44 files synced")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("2 files failed to index")
    expect(page.locator(".aa-kb-file").first).to_be_in_viewport()
    page.locator(".aa-chip", has_text="Failed").click()
    expect(page.locator(".aa-kb-file")).to_have_count(2)
    assert "state=failed" in page.url
    page.locator(".aa-chip", has_text="All").click()
    expect(page.locator(".aa-kb-file")).to_have_count(44)
    page.locator(".aa-runs-search").fill("faq/answer-0")
    expect(page.locator(".aa-kb-file")).to_have_count(10)


def test_a_file_opens_beside_the_list_with_its_steps_chunks_and_metadata(page, served):
    _open(page, served, KB_FILES)
    page.locator(".aa-kb-file", has_text="warranty.pdf").click()
    panel = page.locator(".aa-kb-panel")
    expect(panel.locator(".aa-kb-step").first).to_contain_text("Stored in S3")
    listed, opened = page.locator(".aa-kb-files").bounding_box(), panel.bounding_box()
    assert opened["x"] >= listed["x"] + listed["width"]
    assert opened["y"] < listed["y"] + listed["height"]
    expect(panel.locator(".aa-kb-bar")).to_have_count(5)
    panel.locator(".aa-kb-bar").nth(1).click()
    expect(panel.locator("#aa-kb-chunk-2 .aa-kb-repeat")).to_be_visible()
    expect(panel.locator(".aa-kb-attributes")).to_contain_text("legal")
    assert "file=policies%2Fwarranty.pdf" in page.url
    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)


def test_a_question_asked_of_a_file_says_where_it_ranks(page, served):
    _open(page, served, f"{KB_FILES}&file=policies%2Fwarranty.pdf")
    page.locator(".aa-kb-ask input").fill("How long does the warranty last?")
    page.locator(".aa-kb-ask button").click()
    expect(page.locator(".aa-kb-rank")).to_contain_text("across the knowledge base")
    assert "ask=How" in page.url


TYPES_AS_IT_APPEARS = """
new MutationObserver((_, watcher) => {
  const box = document.querySelector(".aa-kb-ask input");
  if (!box) return;
  watcher.disconnect();
  box.value = "How long does the warranty last?";
  box.dispatchEvent(new InputEvent("input", { bubbles: true }));
}).observe(document, { childList: true, subtree: true });
"""


def test_a_question_typed_as_the_box_appears_is_kept(page, served):
    page.add_init_script(TYPES_AS_IT_APPEARS)
    _open(page, served, f"{KB_FILES}&file=policies%2Fwarranty.pdf")
    expect(page.locator(".aa-kb-ask input")).to_be_visible()
    page.wait_for_timeout(300)
    expect(page.locator(".aa-kb-ask input")).to_have_value("How long does the warranty last?")
    expect(page.locator(".aa-kb-ask button")).to_be_enabled()


def _errors_tab(page: Page, served: str, options: str = "") -> None:
    _open(page, served, f"#/lambda_functions/@function/orders-etl?tab=errors{options}")
    expect(page.locator(".aa-chart .recharts-surface")).to_be_visible()


def test_the_errors_tab_draws_the_chart_a_lane_per_cause_and_the_cause_picked(page, served):
    _errors_tab(page, served)
    expect(page.locator(".aa-ov-verdict")).to_contain_text("still failing")
    expect(page.locator(".aa-ov-stat", has_text="Events lost")).to_contain_text("8")
    expect(page.locator(".aa-chart .aa-chart-failed path").first).to_be_visible()
    causes = page.locator(".aa-err-cause-message")
    expect(page.locator(".aa-err-lane")).to_have_count(causes.count())
    expect(causes.first).to_have_text("KeyError: 'customer_id'")
    panel = page.locator(".aa-err-panel")
    expect(panel.locator(".aa-err-panel-title")).to_have_text("KeyError: 'customer_id'")
    expect(panel.locator(".aa-err-advice")).to_contain_text("didn't have ('customer_id')")
    expect(panel.locator(".aa-err-code li.aa-on")).to_contain_text('row["customer_id"]')
    expect(panel.locator(".aa-err-runs .aa-log-lv-error").first).to_contain_text("KeyError")
    expect(page.locator(".aa-err-fate", has_text="lost")).to_contain_text("acme-uploads")
    page.locator(".aa-ov-verdict a", has_text="See where KeyError fails").click()
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Code")
    assert "line=22" in _hash(page)


def test_a_cause_is_picked_from_its_line_its_lane_or_the_panels_arrows(page, served):
    _errors_tab(page, served)
    panel_title = page.locator(".aa-err-panel-title")
    page.locator(".aa-err-cause").nth(1).click()
    expect(panel_title).to_have_text("Task timed out after 60.00 seconds")
    expect(page.locator(".aa-err-lane.aa-on .aa-err-lane-name")).to_have_text("Timeout")
    page.get_by_title("Cause above").click()
    expect(panel_title).to_have_text("KeyError: 'customer_id'")
    page.locator(".aa-err-lane-name", has_text="ClientError").click()
    expect(panel_title).to_contain_text("AccessDeniedException")


def test_dragging_across_the_chart_counts_the_causes_in_that_range(page, served):
    _errors_tab(page, served)
    counts = page.locator(".aa-err-cause-count")
    whole = [int(text) for text in counts.all_inner_texts()]
    plot = page.locator(".aa-chart .recharts-wrapper").bounding_box()
    middle = plot["y"] + plot["height"] / 2
    page.mouse.move(plot["x"] + plot["width"] * 0.6, middle)
    page.mouse.down()
    page.mouse.move(plot["x"] + plot["width"] * 0.8, middle, steps=5)
    page.mouse.move(plot["x"] + plot["width"] * 0.95, middle, steps=5)
    page.mouse.up()
    expect(page.locator(".aa-err-range")).to_contain_text("failed calls")
    narrowed = [int(text) for text in counts.all_inner_texts()]
    assert sum(narrowed) < sum(whole) and all(part <= total for part, total in zip(narrowed, whole))
    page.get_by_role("button", name="Show the whole window").click()
    expect(page.locator(".aa-err-range")).to_have_count(0)
    assert [int(text) for text in counts.all_inner_texts()] == whole


def test_the_errors_tab_keeps_its_window_in_the_address(page, served):
    _errors_tab(page, served)
    expect(page.locator(".aa-tp-label")).to_have_text("Last 24 hours")
    page.locator(".aa-tp-field").click()
    page.locator(".aa-tp-preset", has_text="Last 7 days").click()
    expect(page.locator(".aa-tp-label")).to_have_text("Last 7 days")
    expect(page.locator(".aa-tp-pop")).to_have_count(0)
    assert _hash(page) == "#/lambda_functions/@function/orders-etl?tab=errors&since=7d"


def test_a_causes_run_opens_in_the_logs_tab(page, served):
    _errors_tab(page, served)
    page.locator(".aa-err-runs .aa-log-line").first.wait_for()
    page.locator(".aa-err-links a", has_text="Open this run in Logs").click()
    opened = page.locator(".aa-run-open")
    expect(opened).to_have_count(1)
    expect(opened).to_contain_text("KeyError: 'customer_id'")
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Logs")
    assert _hash(page).startswith("#/lambda_functions/@function/orders-etl?tab=logs&request=")


def test_a_runs_own_page_shows_its_trip_code_log_and_the_other_runs(page, served):
    _errors_tab(page, served)
    page.locator(".aa-err-links a", has_text="Open this run's page").click()
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("It needed 'customer_id'")
    assert _hash(page).startswith("#/lambda_functions/@run/")
    trip = page.locator(".aa-run-trip")
    expect(trip).to_contain_text("orders-queue")
    expect(trip.locator(".aa-tone-bad .aa-ov-node-kind")).to_have_text("Stopped here")
    expect(page.locator(".aa-run-next")).to_contain_text("orders-dlq")
    expect(page.locator(".aa-run-code-line.aa-stopped")).to_contain_text("table.put_item")
    expect(page.locator(".aa-run-code-note")).to_contain_text("new since version 1")
    expect(page.locator(".aa-run-code .tok-keyword").first).to_be_visible()
    expect(page.locator(".aa-log-silence")).to_contain_text("Nothing logged for")
    compare = page.locator(".aa-run-compare")
    compare.get_by_role("button", name="All runs").click()
    expect(compare.locator(".aa-run-field").first).to_be_visible()
    compare.get_by_role("button", name="Nearest good run").click()
    compare.locator("th a").click()
    expect(page.locator(".aa-pagetitle .aa-pill")).to_have_text("ok")
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("It worked")


def test_a_run_opens_on_its_own_page_from_the_logs_tab(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&since=24h")
    page.locator(".aa-run-row").first.click()
    page.locator(".aa-run-page-link").first.click()
    expect(page.locator(".aa-run-log .aa-log-line").first).to_be_visible()
    expect(page.locator(".aa-run-compare")).to_be_visible()


def test_the_logs_tab_keeps_the_failed_runs_and_opens_them_in_place(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&since=24h")
    rows = page.locator(".aa-run-row")
    expect(rows.first).to_be_visible()
    every = rows.count()
    page.locator(".aa-runs-chips button", has_text="Failed").click()
    expect(rows).not_to_have_count(every)
    assert all(text in ("failed", "timed out") for text in rows.locator(".aa-pill").all_inner_texts())
    rows.nth(0).click()
    rows.nth(1).click()
    opened = page.locator(".aa-run-open")
    expect(opened).to_have_count(2)
    first_item = page.locator(".aa-run-item").nth(0)
    expect(first_item.locator(".aa-run-open .aa-log-line").first).to_be_visible()
    rows.nth(0).click()
    expect(opened).to_have_count(1)
    page.locator(".aa-runs-fold").click()
    expect(opened).to_have_count(0)


def test_the_logs_tab_asks_the_runs_fields_sorts_and_groups_them(page, served):
    _open(page, served, "#/lambda_functions/@function/report-api?tab=logs&since=24h")
    expect(page.locator(".aa-run-row").first).to_be_visible()
    page.locator(".aa-runs-fields summary").click()
    page.locator(".aa-runs-field", has_text="rows").click()
    box = page.locator(".aa-runs-search")
    expect(box).to_have_value("rows ")
    box.press("End")
    box.type("> 880")
    box.press("Enter")
    expect(page.locator(".aa-runs-query")).to_contain_text("runs match rows > 880")
    expect(page.locator(".aa-run-values").first).to_contain_text("rows")
    _pick(page, "Sort: ", "rows")
    expect(page.get_by_role("button", name="Sort: ")).to_have_text("rows, largest first")
    assert "sort=-rows" in _hash(page)
    _pick(page, "Group by: ", "query.region")
    groups = page.locator(".aa-runs-group")
    expect(groups.first).to_be_visible()
    every = page.locator(".aa-run-row").count()
    groups.first.click()
    expect(page.locator(".aa-run-row")).not_to_have_count(every)
    expect(page.locator(".aa-runs-live-button")).to_be_disabled()


def test_the_logs_tab_reads_a_request_in_words_and_drops_a_part_of_it(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&since=1h")
    expect(page.locator(".aa-runs-note, .aa-nothing").first).to_be_visible()
    page.locator(".aa-runs-search").fill("slow runs with a KeyError in the last 2 days")
    page.locator(".aa-runs-ask").click()
    asked = page.locator(".aa-runs-asked")
    expect(asked).to_contain_text("'Slow' is read as over 5 seconds.")
    expect(asked).to_contain_text("duration > 5s")
    expect(page.locator(".aa-runs-search")).to_have_value("KeyError")
    address = parse_qs(_hash(page).split("?", 1)[1])
    assert (address["since"], address["search"], address["where"]) == (["2d"], ["KeyError"], ["duration > 5s"])
    asked.get_by_role("button", name=re.compile("duration > 5s")).click()
    expect(page.locator(".aa-run-row").first).to_contain_text("KeyError")
    assert "where=" not in _hash(page)


def test_the_logs_tab_asks_before_it_reads_past_its_limit(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&since=24h&lines=60")
    ask = page.locator(".aa-runs-more")
    expect(ask).to_contain_text("Raise the limit from 60 to 3,000 log lines")
    few = page.locator(".aa-run-row").count()
    ask.get_by_role("button", name="Read up to 3,000 lines").click()
    expect(ask).to_have_count(0)
    expect(page.locator(".aa-run-row").nth(few)).to_be_visible()


def test_the_logs_tab_follows_new_lines_live_until_stopped(page, served):
    sockets: list[str] = []
    polls: list[str] = []
    page.route(re.compile(r".*/api/live/lambda_functions/lines\?.*"), lambda route: route.abort())
    page.on("websocket", lambda socket: sockets.append(socket.url))
    page.on("request", lambda request: polls.append(request.url) if "/lines/poll?" in request.url else None)
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&since=24h")
    expect(page.locator(".aa-run-row").first).to_be_visible()
    live_button = page.locator(".aa-runs-live-button")
    live_button.click()
    expect(live_button).to_have_attribute("aria-pressed", "true")
    expect(page.locator(".aa-runs-live")).to_contain_text("Following new lines every 5", timeout=20_000)
    expect(page.locator(".aa-runs-live .aa-live-dot.aa-on")).to_have_count(1)
    assert any("/api/live/lambda_functions/lines/socket?name=orders-etl" in url for url in sockets) and not polls
    live_button.click()
    expect(page.locator(".aa-runs-live")).to_have_count(0)


def _start_run(request_id: str) -> None:
    logs = boto3.client("logs", region_name="us-east-1")
    logs.create_log_stream(logGroupName="/aws/lambda/orders-etl", logStreamName=request_id)
    logs.put_log_events(logGroupName="/aws/lambda/orders-etl", logStreamName=request_id,
                        logEvents=[{"timestamp": int(time.time() * 1000),
                                    "message": f"START RequestId: {request_id} Version: 1"}])


def test_live_holds_still_while_paused_and_keeps_its_runs_once_stopped(page, served):
    sockets: list[str] = []
    page.on("websocket", lambda socket: sockets.append(socket.url))
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&since=1h")
    expect(page.locator(".aa-run-row").first).to_be_visible()
    live_button = page.locator(".aa-runs-live-button")
    live_button.click()
    expect(page.locator(".aa-runs-live")).to_contain_text("Following new lines every 5", timeout=20_000)
    pause, runs = page.locator(".aa-runs-live .aa-pause"), page.locator(".aa-run-row")
    pause.click()
    held = runs.count()
    _start_run(f"paused-{time.time_ns()}")
    expect(pause).to_have_text("Show 1 new run", timeout=20_000)
    expect(runs).to_have_count(held)
    pause.click()
    expect(runs).to_have_count(held + 1)
    live_button.click()
    expect(page.locator(".aa-runs-live")).to_have_count(0)
    expect(runs).to_have_count(held + 1)
    live_button.click()
    expect(page.locator(".aa-runs-live .aa-live-dot.aa-on")).to_have_count(1)
    page.wait_for_timeout(500)
    since = [parse_qs(urlsplit(url).query)["since"][0] for url in (sockets[0], sockets[-1])]
    assert since[0] < since[1]


def test_live_polls_when_a_socket_cant_open(page, served):
    polls: list[str] = []
    page.route_web_socket(re.compile(r".*/api/live/.*"), lambda socket: socket.close())
    page.on("request", lambda request: polls.append(request.url) if "/lines/poll?" in request.url else None)
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&since=24h")
    expect(page.locator(".aa-run-row").first).to_be_visible()
    page.locator(".aa-runs-live-button").click()
    expect(page.locator(".aa-runs-live")).to_contain_text("Following new lines every 5", timeout=20_000)
    expect(page.locator(".aa-runs-live .aa-live-dot.aa-on")).to_have_count(1)
    assert polls and "name=orders-etl" in polls[0]


def test_live_waits_for_the_search_to_be_cleared(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&since=24h&search=KeyError")
    expect(page.locator(".aa-runs-live-button")).to_be_disabled()


def test_live_needs_a_window_that_runs_up_to_now(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&days=2026-11-20")
    live_button = page.locator(".aa-runs-live-button")
    expect(live_button).to_be_disabled()
    expect(live_button).to_have_attribute("title", re.compile("runs up to now"))


def test_the_time_picker_takes_a_range_of_days_and_what_is_typed(page, served):
    _errors_tab(page, served)
    page.locator(".aa-tp-field").click()
    expect(page.locator(".aa-tp-modes")).to_have_count(0)
    page.fill(".aa-tp-type", "yesterday to today")
    expect(page.locator(".aa-tp-said")).to_contain_text("Understood")
    expect(page.locator(".aa-tp-day.aa-tp-start")).to_have_count(1)
    page.locator(".aa-tp-type").press("Enter")
    assert re.search(r"tab=errors&since=\d{4}-\d\d-\d\d&until=\d{4}-\d\d-\d\d$", _hash(page))
    page.locator(".aa-tp-field").click()
    page.fill(".aa-tp-type", "last tuesday")
    expect(page.locator(".aa-tp-said")).to_contain_text("Didn’t catch")
    page.keyboard.press("Escape")
    expect(page.locator(".aa-tp-pop")).to_have_count(0)


def test_the_logs_tab_reads_separate_days(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&since=24h")
    expect(page.locator(".aa-run-row").first).to_be_visible()
    page.locator(".aa-tp-field").click()
    page.get_by_role("button", name="Separate days").click()
    expect(page.locator(".aa-tp-apply")).to_be_disabled()
    page.locator(".aa-tp-day.aa-tp-today").click()
    expect(page.locator(".aa-tp-token")).to_have_count(1)
    page.locator(".aa-tp-apply").click()
    assert re.search(r"tab=logs&days=\d{4}-\d\d-\d\d$", _hash(page))
    expect(page.locator(".aa-runs-note")).to_contain_text(" on ")
    expect(page.locator(".aa-run-row").first).to_be_visible()


WINDOWED_PAGES = [
    "#/vpc/@vpc/acme-prod",
    "#/messaging/overview",
    "#/apigateway/@api/orders-api",
    "#/apigateway/@api/orders-api?tab=changes",
    "#/stepfunctions/@machine/order-fulfilment",
    "#/stepfunctions/@machine/order-fulfilment?tab=executions",
    "#/sagemaker_env/endpoints",
    "#/lambda_functions/@function/orders-etl",
    "#/lambda_functions/@function/orders-etl?tab=cost",
    "#/lambda_functions/list",
    "#/stepfunctions/machines",
    "#/apigateway/apis",
    "#/vpc/vpcs",
    "#/dynamodb/tables",
    "#/ecs/services",
    "#/redshift/warehouses",
    "#/rds/databases",
    "#/glue/jobs",
    "#/cloudwatch_logs/groups",
    "#/bedrock_kb/@kb/support-docs?tab=syncs",
]


def test_a_line_of_a_list_opens_its_page_on_the_lists_days(page, served):
    page.goto(f"{served}/?token={TOKEN}#/vpc/vpcs?since=14d")
    expect(page.locator(".aa-tp-label")).to_have_text("Last 14 days")
    page.get_by_role("link", name=re.compile("^acme-prod: ")).click()
    expect(page).to_have_url(re.compile(r"@vpc/acme-prod\?since=14d"))
    expect(page.locator(".aa-tp-label")).to_have_text("Last 14 days")


@pytest.mark.parametrize("address", WINDOWED_PAGES)
def test_every_service_picks_its_time_the_same_way(page, served, address):
    ending = datetime.now(timezone.utc).date() - timedelta(days=3)
    page.goto(f"{served}/?token={TOKEN}{address}")
    page.locator(".aa-tp-field").click()
    page.fill(".aa-tp-type", f"{ending - timedelta(days=4)} to {ending}")
    page.locator(".aa-tp-type").press("Enter")
    expect(page).to_have_url(re.compile(f"since={ending - timedelta(days=4)}&until={ending}"))
    expect(page.locator(".aa-tp-detail")).to_contain_text("23:59")
    page.locator(".aa-tp-field").click()
    page.locator(".aa-tp-preset", has_text="Last 14 days").click()
    expect(page.locator(".aa-tp-label")).to_have_text("Last 14 days")
    page.go_back()
    expect(page.locator(".aa-tp-detail")).to_contain_text("23:59")


RECORD_THE_PICKER = """
    window.pickerStates = [];
    new MutationObserver(() => {
      const field = document.querySelector(".aa-tp-field");
      if (!field) return;
      const state = field.disabled ? "off" : "on";
      if (pickerStates.at(-1) !== state) pickerStates.push(state);
    }).observe(document, { subtree: true, childList: true, attributes: true });
"""


def test_the_picker_is_off_until_the_page_has_read_its_window(page, served):
    page.add_init_script(RECORD_THE_PICKER)
    page.goto(f"{served}/?token={TOKEN}#/vpc/@vpc/acme-prod")
    expect(page.locator(".aa-tp-field")).to_be_enabled()
    assert page.evaluate("pickerStates") == ["off", "on"]


def test_a_window_stays_from_tab_to_tab_and_the_picker_refuses_one_too_long(page, served):
    page.goto(f"{served}/?token={TOKEN}#/stepfunctions/@machine/order-fulfilment?since=14d")
    expect(page.locator(".aa-tp-label")).to_have_text("Last 14 days")
    page.locator(".aa-tp-field").click()
    expect(page.locator(".aa-tp-preset", has_text="Last hour")).to_have_count(0)
    page.fill(".aa-tp-type", "90d")
    expect(page.locator(".aa-tp-said")).to_contain_text("30 days")
    page.keyboard.press("Escape")
    page.get_by_role("link", name="Executions", exact=True).first.click()
    expect(page.locator(".aa-tp-label")).to_have_text("Last 14 days")


def test_a_runs_log_marks_its_failing_line_and_keeps_the_lines_asked_for(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&since=24h")
    expect(page.locator(".aa-run-row").first).to_be_visible()
    page.locator(".aa-runs-chips button", has_text="Failed").click()
    page.locator(".aa-run-row", has_text="KeyError").first.click()
    log = page.locator(".aa-run-open .aa-log-box")
    expect(log.locator(".aa-log-lv-error").first).to_contain_text("KeyError")
    expect(log.locator(".aa-log-badge").first).to_be_visible()
    expect(log.locator(".aa-log-hot.aa-log-frame").first).to_contain_text("etl.py")
    expect(log.locator(".aa-log-hot.aa-log-code").first).to_contain_text("customer_id")
    expect(log.locator(".aa-log-lv-report .aa-log-chip").first).to_contain_text("ran")
    expect(log.locator(".aa-log-count")).to_contain_text(" of ")
    log.get_by_role("button", name="Errors and warnings").click()
    assert all(badge in ("ERROR", "WARN") for badge in log.locator(".aa-log-badge").all_inner_texts())
    log.get_by_role("button", name="Its own").click()
    expect(log.locator(".aa-log-lv-report")).to_have_count(0)
    log.get_by_role("button", name="Wrap on").click()
    expect(log.locator(".aa-log.aa-log-nowrap")).to_have_count(1)


def test_a_search_in_the_logs_tab_goes_in_the_address(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs&since=24h")
    page.fill(".aa-runs-search", "KeyError")
    page.locator(".aa-runs-search").press("Enter")
    expect(page.locator(".aa-runs-note")).to_contain_text("holding KeyError")
    assert _hash(page) == "#/lambda_functions/@function/orders-etl?tab=logs&since=24h&search=KeyError"
    assert all("KeyError" in text for text in page.locator(".aa-run-summary").all_inner_texts())


def test_a_tab_and_its_commands_page_share_one_report(page, served):
    _open(page, served, "#/s3/@bucket/demo-lake")
    _wait_for_report(page)
    page.evaluate("location.hash = '#/s3/bucket_info?bucket=demo-lake&run=1'")
    expect(_status(page)).to_contain_text("shown from earlier")


def _code_tab(page: Page, served: str, options: str = "") -> None:
    _open(page, served, f"#/lambda_functions/@function/orders-etl?tab=code{options}")
    expect(page.locator(".aa-code-editbox .aa-cm .cm-line").first).to_be_visible(timeout=20_000)


def test_the_code_tab_shows_the_handlers_file_in_colour_beside_its_files(page, served):
    _code_tab(page, served)
    expect(page.locator(".aa-ov-verdict")).to_contain_text("of its own code in a 16.0 MB package, and it ships .env")
    expect(page.locator(".aa-code-keys")).to_contain_text("boto3 and botocore")
    expect(page.locator(".aa-code-keys")).to_contain_text("never shown")
    expect(page.locator(".aa-code-row.aa-on")).to_contain_text("etl.py")
    expect(page.locator(".aa-code-filehead code")).to_have_text("etl.py")
    expect(page.locator(".aa-cm .tok-keyword").first).to_be_visible()
    expect(page.locator(".aa-cm .cm-lineNumbers")).to_be_visible()
    page.locator(".aa-code-row", has_text="db.py").click()
    expect(page.locator(".aa-code-filehead code")).to_have_text("db.py")
    assert "file=db.py" in _hash(page)
    page.locator(".aa-code-row", has_text=".env").click()
    expect(page.locator(".aa-code-file .aa-b-note")).to_contain_text("secrets file")
    expect(page.locator(".aa-cm")).to_have_count(0)
    page.fill(".aa-code-filter", "endpoints")
    expect(page.locator(".aa-code-tree li")).to_have_count(3)


def test_a_search_of_the_code_ignores_case_and_offers_the_word_a_typo_was_close_to(page, served):
    _code_tab(page, served)
    box = page.locator(".aa-code-search input[type='search']")
    box.fill("orders_tabel")
    box.press("Enter")
    page.get_by_role("link", name="ORDERS_TABLE").click()
    expect(page.locator(".aa-code-results-head")).to_contain_text("1 match in 1 file")
    box.fill("orders_table")
    box.press("Enter")
    expect(page.locator(".aa-code-results-head")).to_contain_text("1 match in 1 file")


def test_a_search_of_the_code_lists_its_lines_and_opens_one_marked(page, served):
    _code_tab(page, served)
    page.fill(".aa-code-search input[type='search']", "environ")
    page.locator(".aa-code-search input[type='search']").press("Enter")
    expect(page.locator(".aa-code-results-head")).to_contain_text("2 matches in 1 file")
    page.locator(".aa-code-hit").nth(1).click()
    expect(page.locator(".aa-cm .aa-cm-target")).to_contain_text("DB_PASSWORD")
    expect(page.locator(".aa-cm .aa-cm-target .aa-code-found").first).to_have_text("environ")
    assert "q=environ" in _hash(page) and "line=19" in _hash(page)
    page.get_by_role("link", name="Clear the search").click()
    expect(page.locator(".aa-code-tree")).to_be_visible()


def test_a_click_on_a_python_name_says_where_its_defined_and_used(page, served):
    _code_tab(page, served)
    page.locator(".aa-cm .cm-content span", has_text=re.compile("^connect$")).first.click(modifiers=["Control"])
    panel = page.locator(".aa-code-symbol")
    expect(panel.locator("h3")).to_contain_text("connect")
    expect(panel.locator(".aa-code-def")).to_contain_text("def connect(host, password)")
    expect(panel.locator(".aa-code-uses li")).to_have_count(2)
    panel.locator(".aa-code-def").click()
    expect(page.locator(".aa-code-filehead code")).to_have_text("db.py")
    expect(page.locator(".aa-cm .aa-cm-target")).to_contain_text("def connect")
    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)
    assert "symbol=" not in _hash(page)


def test_the_code_tab_marks_each_aws_call_and_says_what_to_change_under_its_line(page, served):
    _code_tab(page, served)
    expect(page.locator(".aa-cm .aa-cm-mark-aws")).to_have_count(2)
    expect(page.locator(".aa-cm .aa-cm-note")).to_contain_text("One request per item")
    expect(page.locator(".aa-cm-status")).to_contain_text("2 AWS calls")
    page.get_by_role("button", name="Wrap").click()
    expect(page.locator(".aa-cm .cm-lineWrapping")).to_have_count(1)
    page.get_by_role("button", name="Wrap").click()


EDITOR_LINE = ".monaco-editor .view-lines .view-line"
IN_COLOUR = f"{EDITOR_LINE} .mtkb"


def _expect_text_on(editor, mark: str, text: str) -> None:
    """
    Waits until the editor's line that `mark` (a class drawn behind a line) is on holds `text`.
    """
    editor.page.wait_for_function("""([mark, text]) => {
        const editor = document.querySelector('.aa-code-editor');
        const tops = [...editor.querySelectorAll(mark)].map(each => Math.round(each.getBoundingClientRect().top));
        return [...editor.querySelectorAll('.view-lines .view-line')].some(line =>
            tops.includes(Math.round(line.getBoundingClientRect().top)) &&
            line.textContent.replace(/\\s+/g, ' ').includes(text));
    }""", arg=[mark, text])


def test_open_in_editor_shows_the_files_full_window_with_tabs_and_an_outline(page, served):
    _code_tab(page, served)
    page.get_by_role("link", name="Open in editor").click()
    editor = page.locator(".aa-code-editor")
    expect(editor).to_be_visible()
    assert "editor=1" in _hash(page)
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("etl.py")
    expect(editor.locator(IN_COLOUR).first).to_be_visible()
    editor.get_by_role("button", name="Outline").click()
    expect(editor.locator(".aa-cm-outline")).to_contain_text("handler")
    editor.get_by_role("button", name="Lines worth a look").click()
    expect(editor.locator(".aa-cm-marklist li")).to_have_count(3)
    editor.get_by_role("button", name="Explorer").click()
    editor.locator(".aa-code-row", has_text="db.py").click()
    expect(editor.locator(".aa-ce-tab")).to_have_count(2)
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("db.py")
    editor.get_by_role("button", name="Open db.py beside").click()
    expect(editor.locator(".aa-ce-beside .view-line").first).to_be_visible()
    assert "beside=db.py" in _hash(page)
    page.keyboard.press("Escape")
    expect(editor).to_have_count(0)
    assert "editor=" not in _hash(page) and "beside=" not in _hash(page)


def _editor(page: Page, served: str, options: str = ""):
    """
    orders-etl's code in the full-window editor, once its file is drawn.
    """
    _open(page, served, f"#/lambda_functions/@function/orders-etl?tab=code&file=etl.py&editor=1{options}")
    editor = page.locator(".aa-code-editor")
    expect(editor.locator(EDITOR_LINE).first).to_be_visible(timeout=20_000)
    return editor


def _editor_tab(page: Page, served: str, options: str = ""):
    """
    The code editor's own page, once it's drawn.
    """
    page.goto(f"{served}/?token={TOKEN}#/editor{options}")
    editor = page.locator(".aa-code-editor")
    expect(editor).to_be_visible(timeout=20_000)
    return editor


def test_the_editor_holds_two_functions_side_by_side(page, served):
    editor = _editor(page, served)
    editor.get_by_role("button", name="Open something").first.click()
    page.keyboard.type("support-agent")
    expect(page.locator(".aa-goto")).to_contain_text("support-agent-actions")
    page.keyboard.press("Control+Enter")
    beside = editor.locator(".aa-ce-beside")
    expect(beside.locator(".monaco-editor")).to_contain_text("find_order", timeout=20_000)
    expect(beside.locator(".aa-ce-tab")).to_contain_text("actions.py")
    expect(editor.get_by_label("Files in support-agent-actions's package")).to_contain_text("tickets.py")
    editor.get_by_label("Files in support-agent-actions's package").get_by_text("tickets.py").click()
    expect(editor.locator(".aa-ce-tab.aa-on").first).to_contain_text("tickets.py")
    expect(editor.locator(".aa-ce-tab.aa-on").first).to_contain_text("support-agent-actions")
    page.reload()
    expect(editor.locator(".aa-ce-beside .monaco-editor")).to_contain_text("find_order", timeout=20_000)
    editor.get_by_role("button", name="Close support-agent-actions", exact=True).click()
    expect(editor.locator(".aa-ce-beside")).to_have_count(0)
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("etl.py")
    assert "support-agent-actions" not in _hash(page)


def test_a_second_function_moves_them_both_to_the_code_editors_tab(page, served):
    editor = _editor(page, served)
    page.keyboard.press("Control+o")
    page.keyboard.type("report-api")
    expect(page.locator(".aa-goto")).to_contain_text("opens in the Code editor tab", timeout=20_000)
    expect(page.locator(".aa-goto-name").first).to_have_text("report-api", timeout=20_000)
    page.keyboard.press("Enter")
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("index.mjs", timeout=20_000)
    expect(editor.locator(".aa-ce-tab")).to_have_count(2)
    strip = page.locator(".aa-tabs")
    expect(strip.get_by_role("tab", name="Code editor · 2")).to_have_attribute("aria-selected", "true")
    page.keyboard.press("Escape")
    expect(editor).to_be_visible()

    strip.get_by_role("tab", name="orders-etl · code").click()
    expect(page.locator(".aa-code-tab .cm-line").first).to_be_visible(timeout=20_000)
    expect(editor).to_have_count(0)
    page.get_by_role("button", name="Add to the code editor").click()
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("etl.py")
    expect(editor.locator(".aa-ce-tab")).to_have_count(2)

    editor.get_by_role("link", name="orders-etl", exact=True).click()
    expect(strip.get_by_role("tab", name="Code editor · 2")).to_have_attribute("aria-selected", "false")
    expect(strip.get_by_role("button", name="Close Code editor · 2")).to_have_count(0)
    strip.get_by_role("tab", name="Code editor · 2").click()
    expect(editor.locator(".aa-ce-tab")).to_have_count(2)


def test_functions_ticked_in_the_list_open_together_in_the_code_editor(page, served):
    _open(page, served, "#/lambda_functions/list")
    page.get_by_label("Pick orders-etl to read its code").check(timeout=20_000)
    page.get_by_label("Pick report-api to read its code").check()
    picked = page.get_by_label("Functions picked")
    expect(picked).to_contain_text("2 functions picked")
    picked.get_by_role("button", name="Open in the code editor").click()
    editor = page.locator(".aa-code-editor")
    expect(editor.get_by_label("Files in report-api's package")).to_be_visible(timeout=20_000)
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("etl.py", timeout=20_000)


def test_the_empty_code_editor_offers_to_open_something(page, served):
    editor = _editor_tab(page, served)
    expect(page.get_by_label("Open something", exact=True)).to_be_focused(timeout=20_000)
    page.keyboard.press("Escape")
    expect(editor.get_by_role("heading", name="Read your code together")).to_be_visible()
    editor.locator(".aa-ce-start").get_by_role("button", name="Open something").first.click()
    page.keyboard.type("orders-etl")
    page.keyboard.press("Enter")
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("etl.py", timeout=20_000)


def test_several_functions_are_added_without_closing_the_box(page, served):
    editor = _editor(page, served)
    page.keyboard.press("Control+o")
    box = page.locator(".aa-goto")
    page.keyboard.type("arn:aws:lambda:us-east-1:123456789012:function:support-agent-actions")
    expect(box.locator(".aa-goto-name").first).to_have_text("support-agent-actions", timeout=20_000)
    page.keyboard.press("Shift+Enter")
    expect(box.locator("li", has_text="support-agent-actions")).to_contain_text("Open")
    page.keyboard.type("report-api")
    box.get_by_role("button", name="Add report-api", exact=True).click()
    page.keyboard.press("Escape")
    expect(editor.get_by_label("Files in support-agent-actions's package")).to_be_visible(timeout=20_000)
    expect(editor.get_by_label("Files in report-api's package")).to_be_visible(timeout=20_000)
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("etl.py")


def test_a_definition_opens_in_the_code_editor_and_the_functions_it_runs_beside_it(page, served):
    _open(page, served, "#/stepfunctions/@machine/order-pipeline?tab=definition")
    page.get_by_role("button", name="Open in the code editor").click(timeout=20_000)
    editor = page.locator(".aa-code-editor")
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("definition.asl.json", timeout=20_000)
    expect(editor.locator(".aa-ce-side")).to_contain_text("State machine")
    expect(editor.get_by_role("button", name="Ask", exact=False).filter(has_text="Ctrl I")).to_have_count(0)
    editor.get_by_role("button", name="Outline").click()
    expect(editor.locator(".aa-cm-outline")).to_contain_text("ChargeCard")
    editor.get_by_role("button", name="Open validate-order", exact=True).click()
    expect(editor.locator(".aa-ce-beside")).to_be_visible(timeout=20_000)
    assert "besidefn=validate-order" in _hash(page)
    expect(page.locator(".aa-tabs").get_by_role("tab", name="Code editor · 2")).to_be_visible()


def test_an_s3_file_is_found_by_its_path_and_searched_with_the_rest(page, served):
    editor = _editor_tab(page, served, "?with=orders-etl")
    page.keyboard.press("Control+o")
    box = page.locator(".aa-goto")
    page.keyboard.type("s3://demo-lake/rep")
    expect(box.locator("li", has_text="s3://demo-lake/reports/")).to_be_visible(timeout=20_000)
    page.keyboard.press("Enter")
    expect(page.get_by_label("Open something", exact=True)).to_have_value("s3://demo-lake/reports/")
    box.locator("li", has_text="daily.csv").locator("button").first.click(timeout=20_000)
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("daily.csv", timeout=20_000)
    expect(editor.locator(EDITOR_LINE).first).to_be_visible(timeout=20_000)
    expect(editor.get_by_label("Files of demo-lake")).to_contain_text("daily.csv")
    header = editor.locator(EDITOR_LINE).first.inner_text().split(",")[0]
    page.keyboard.press("Control+Shift+f")
    expect(editor.locator(".aa-code-search input[type='search']")).to_be_focused()
    page.keyboard.type(header)
    page.keyboard.press("Enter")
    expect(editor.get_by_label(f"Lines that hold {header}").last).to_contain_text("daily.csv", timeout=20_000)
    page.reload()
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("daily.csv", timeout=20_000)
    editor.get_by_role("button", name="Close demo-lake", exact=True).click()
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("etl.py", timeout=20_000)
    assert "s3" not in _hash(page)


def test_an_s3_file_opens_in_the_code_editor_from_its_browser(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/reports/&file=s3://demo-lake/reports/daily.csv")
    page.get_by_role("button", name="Open in the code editor").click(timeout=20_000)
    expect(page.locator(".aa-ce-tab.aa-on")).to_contain_text("daily.csv", timeout=20_000)
    page.get_by_role("tab", name="Home").click()
    expect(page.locator(".aa-code-editor")).to_have_count(0)
    page.get_by_role("tab", name="Code editor · 1").click()
    expect(page.locator(".aa-ce-tab.aa-on")).to_contain_text("daily.csv", timeout=20_000)


def _put_scratch(key: str, body: bytes) -> str:
    """
    Puts a file in demo-scratch; the code editor's options that open it.
    """
    boto3.client("s3", region_name="us-east-1").put_object(Bucket="demo-scratch", Key=key, Body=body)
    return f"?with=@s3:demo-scratch&fn=@s3:demo-scratch&file={key}"


def test_format_lays_out_a_one_line_json_file_and_puts_it_back(page, served):
    opened = _put_scratch("cfg/one-line.json", b'{"id":12345678901234567890,"tags":["a","b"]}')
    editor = _editor_tab(page, served, opened)
    lines = editor.locator(EDITOR_LINE)
    expect(lines).to_have_count(1, timeout=20_000)
    button = editor.get_by_role("button", name="Format", exact=True)
    expect(button).to_have_attribute("aria-pressed", "false")
    button.click()
    expect(lines).to_have_count(7)
    expect(lines.filter(has_text='"id"')).to_have_text('"id": 12345678901234567890,')
    expect(editor.locator(".aa-cm-status")).to_contain_text("7 lines")
    page.keyboard.press("Control+p")
    page.keyboard.type(":4")
    page.keyboard.press("Enter")
    expect(editor.locator(".aa-cm-status")).to_contain_text("Ln 4")
    page.reload()
    expect(lines).to_have_count(7, timeout=20_000)
    button.click()
    expect(lines).to_have_count(1)


def test_format_says_why_it_cant(page, served):
    editor = _editor_tab(page, served, _put_scratch("cfg/broken.json", b'{"id": 1,}'))
    button = editor.get_by_role("button", name="Format", exact=True)
    expect(button).to_be_disabled(timeout=20_000)
    expect(button).to_have_attribute("title", re.compile("isn't valid JSON"))


def test_the_map_of_the_file_is_off_until_asked_for(page, served):
    editor = _editor(page, served)
    expect(editor.locator(".minimap:visible")).to_have_count(0)
    for shown in (1, 0):
        page.keyboard.press("Control+Shift+p")
        page.keyboard.type("map of the file")
        page.keyboard.press("Enter")
        expect(editor.locator(".minimap:visible")).to_have_count(shown)


def test_go_to_and_search_work_across_the_functions_open(page, served):
    editor = _editor_tab(page, served, "?with=orders-etl,support-agent-actions")
    expect(editor.locator(EDITOR_LINE).first).to_be_visible(timeout=20_000)
    page.keyboard.press("Control+p")
    page.keyboard.type("tickets")
    expect(page.locator(".aa-goto")).to_contain_text("support-agent-actions", timeout=20_000)
    page.keyboard.press("Enter")
    expect(editor.locator(".aa-ce-tab.aa-on")).to_contain_text("tickets.py")
    page.keyboard.press("Control+Shift+f")
    expect(editor.locator(".aa-code-search input[type='search']")).to_be_focused()
    page.keyboard.type("environ")
    page.keyboard.press("Enter")
    side = editor.locator(".aa-ce-side")
    expect(side.get_by_role("heading", name="orders-etl")).to_be_visible(timeout=20_000)
    expect(side.get_by_role("heading", name="support-agent-actions")).to_be_visible()
    expect(side).to_contain_text("support/orders.py")


def test_a_theme_is_tried_in_the_command_list_and_kept_once_picked(page, served):
    editor = _editor(page, served)
    ground = "e => getComputedStyle(e).backgroundColor"
    first = editor.locator(".monaco-editor").evaluate(ground)
    page.keyboard.press("Control+Shift+p")
    page.keyboard.type("dracula")
    expect(editor).to_have_attribute("data-code-theme", "dark")
    page.keyboard.press("Escape")
    expect(editor.locator(".monaco-editor")).to_have_css("background-color", first)
    editor.get_by_role("button", name="Theme", exact=True).click()
    page.get_by_role("button", name="Monokai").click()
    page.keyboard.press("Escape")
    expect(editor).to_be_visible()
    page.reload()
    expect(editor.locator(EDITOR_LINE).first).to_be_visible(timeout=20_000)
    assert editor.locator(".monaco-editor").evaluate(ground) == "rgb(39, 40, 34)"


def test_each_file_has_its_languages_icon(page, served):
    editor = _editor_tab(page, served, "?with=orders-etl,report-api")
    tree = editor.locator(".aa-ce-side")
    for file, mark in (("etl.py", "python"), ("requirements.txt", "text"), ("index.mjs", "javascript")):
        row = tree.locator(".aa-code-row", has_text=file)
        expect(row.locator(f".aa-fi-{mark} svg")).to_be_visible(timeout=20_000)
    expect(editor.locator(".aa-ce-tab.aa-on .aa-fi-python svg")).to_be_visible()


def test_the_editor_takes_vs_codes_keys_and_its_dark_theme_with_the_page(page, served):
    editor = _editor(page, served)
    expect(editor).to_have_attribute("data-code-theme", "light")
    page.keyboard.press("Control+\\")
    expect(editor.locator(".aa-ce-beside .aa-ce-tab")).to_contain_text("etl.py")
    page.keyboard.press("Control+Shift+f")
    expect(editor.locator(".aa-code-search input[type='search']")).to_be_focused()
    page.keyboard.press("Control+Shift+e")
    expect(editor.locator(".aa-code-tree")).to_be_visible()
    editor.get_by_role("button", name="Filter files").click()
    expect(editor.locator(".aa-code-filter")).to_be_focused()
    page.keyboard.type("endpoints")
    expect(editor.locator(".aa-code-tree li")).to_have_count(3)
    page.evaluate("localStorage.setItem('aa-theme', 'dark')")
    page.reload()
    expect(editor).to_have_attribute("data-code-theme", "dark")
    expect(editor.locator(".monaco-editor").first).to_have_css("background-color", "rgb(31, 31, 31)")


def test_the_side_panel_folds_and_comes_back(page, served):
    editor = _editor(page, served)
    expect(editor.locator(".aa-ce-side")).to_be_visible()
    page.keyboard.press("Control+b")
    expect(editor.locator(".aa-ce-side")).to_have_count(0)
    editor.get_by_role("button", name="Explorer", exact=True).click()
    expect(editor.locator(".aa-ce-side")).to_be_visible()


def test_find_in_the_editor_counts_its_matches_and_closes_by_itself(page, served):
    editor = _editor(page, served)
    page.keyboard.press("Control+f")
    box = editor.locator(".find-widget.visible")
    count = box.locator(".matchesCount")
    words = box.get_by_role("textbox", name="Find")
    expect(words).to_be_focused()
    page.keyboard.type("LOADED")
    expect(count).to_have_text("1 of 6")
    page.keyboard.press("Enter")
    expect(count).to_have_text("2 of 6")
    page.keyboard.press("Alt+c")
    expect(count).to_have_text("No results")
    page.keyboard.press("Alt+c")
    page.keyboard.press("Escape")
    expect(box).to_have_count(0)
    expect(editor).to_be_visible()


def test_find_on_the_code_tab_says_which_match_it_shows_and_steps_through_them(page, served):
    _code_tab(page, served)
    page.locator(".aa-code-tab .cm-line").first.click()
    page.keyboard.press("Control+f")
    box = page.locator(".aa-code-tab .aa-find")
    count = box.locator(".aa-find-count")
    expect(box.get_by_label("Words to find")).to_be_focused()
    page.keyboard.type("LOADED")
    expect(count).to_have_text("1 of 6")
    page.keyboard.press("Enter")
    expect(count).to_have_text("2 of 6")
    page.keyboard.press("Shift+Enter")
    page.keyboard.press("Shift+Enter")
    expect(count).to_have_text("6 of 6")
    box.get_by_role("button", name="Match case").click()
    expect(count).to_have_text("No matches")
    expect(box.get_by_role("button", name="Next match")).to_be_disabled()
    box.get_by_role("button", name="Match case").click()
    page.keyboard.press("Alt+r")
    box.get_by_label("Words to find").fill("row(")
    expect(count).to_have_text("Not a valid pattern")
    page.keyboard.press("Escape")
    expect(box).to_have_count(0)


def _select_lines(viewer, first: str, last: str) -> None:
    """
    Drags over the code in `viewer` from the line that holds `first` to the one that holds `last`.
    """
    page = viewer.page
    boxes = [viewer.locator(".cm-line, .view-line", has_text=text).first for text in (first, last)]
    boxes[0].evaluate("""line => {
        if (!line.classList.contains('cm-line')) return;
        line.scrollIntoView({block: 'center'});
        line.closest('.cm-scroller').scrollLeft = 0;
    }""")
    start, end = (box.bounding_box() for box in boxes)
    page.mouse.move(start["x"] + 8, start["y"] + 6)
    page.mouse.down()
    page.mouse.move(end["x"] + 200, end["y"] + 8, steps=4)
    page.mouse.up()


ANSWERED_WITHIN_MS = 30_000


def _text_size(part) -> float:
    """
    How big a part's text is drawn, in pixels.
    """
    return float(part.evaluate("part => parseFloat(getComputedStyle(part).fontSize)"))


def _ask_in_editor(page, served, question: str):
    """
    Opens the full-window editor, selects orders-etl's loop and asks one of the toolbar's questions about it.
    """
    _code_tab(page, served)
    page.get_by_role("link", name="Open in editor").click()
    editor = page.locator(".aa-code-editor")
    expect(editor.locator(IN_COLOUR).first).to_be_visible()
    _select_lines(editor, "for row in rows", "table.put_item")
    page.locator(".aa-ask-bar").get_by_role("button", name=question).click()
    return editor


def test_lines_selected_in_the_editor_are_asked_about_in_a_quiet_panel(page, served):
    editor = _ask_in_editor(page, served, "Make faster")
    panel = editor.locator(".aa-ask-panel")
    expect(panel.locator(".aa-ask-question")).to_contain_text("20\u201322")
    expect(panel.locator(".aa-ask-headline")).to_contain_text("in batches of up to 25", timeout=ANSWERED_WITHIN_MS)
    points = panel.locator(".aa-ask-point")
    expect(points).to_have_count(2)
    expect(panel.locator(".aa-ask-detail")).to_have_count(2)
    expect(panel.locator(".aa-ask-section")).to_contain_text("What to check first")
    sizes = [_text_size(panel.locator(part).first) for part in (".aa-ask-headline", ".aa-ask-point", ".aa-ask-detail")]
    assert sizes == sorted(set(sizes), reverse=True)
    points.nth(1).click()
    expect(editor.locator(".aa-cm-cited")).to_have_count(1)

    panel.get_by_role("button", name="Show the change").click()
    expect(editor.locator(".aa-cm-added")).to_contain_text("batch_writer()")
    expect(editor.locator(".aa-change-bar")).to_contain_text("Suggested, not applied.")
    expect(editor.locator(".aa-cm-removed")).to_have_count(4)
    page.keyboard.press("Escape")
    expect(editor.locator(".aa-cm-added")).to_have_count(0)

    panel.locator(".aa-ask-next", has_text="Explain this").click()
    expect(panel.locator(".aa-ask-headline")).to_contain_text("twice", timeout=ANSWERED_WITHIN_MS)
    expect(panel.locator(".aa-ask-earlier").last).to_contain_text("in batches of up to 25")
    expect(panel.locator(".aa-ask-section")).to_have_count(2)
    panel.locator(".aa-line-link").first.hover()
    expect(editor.locator(".aa-cm-cited")).to_have_count(1)

    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)
    editor.locator(".aa-cm-pill-answered").click()
    expect(panel.locator(".aa-ask-headline")).to_contain_text("twice")
    page.keyboard.press("Control+i")
    expect(panel).to_have_count(0)
    page.keyboard.press("Escape")
    expect(editor).to_have_count(0)


def test_the_editors_chat_moves_to_a_tab_and_into_the_code_with_its_answer(page, served):
    editor = _ask_in_editor(page, served, "Explain")
    expect(editor.locator(".aa-ask-headline")).to_contain_text("twice", timeout=ANSWERED_WITHIN_MS)

    editor.get_by_role("button", name="Editor tab").click()
    expect(editor.locator(".aa-ask-panel")).to_have_count(0)
    tab = editor.locator(".aa-ask-tab")
    expect(tab.locator(".aa-ask-headline")).to_contain_text("twice")
    expect(tab.locator(".aa-ask-detail")).to_have_count(4)
    editor.get_by_role("button", name="Give it the whole editor").click()
    expect(tab.locator(".aa-ask-questions")).to_contain_text("Explain this")
    expect(tab.locator(".aa-ask-code-line").first).to_contain_text("with connect(")
    tab.locator(".aa-ask-point").nth(2).click()
    expect(tab).to_have_count(0)
    _expect_text_on(editor, ".aa-cm-cited", "db.insert")
    editor.locator(".aa-ce-chat button").click()

    editor.get_by_role("button", name="In the code").click()
    expect(editor.locator(".aa-ask-head-card .aa-ask-headline")).to_contain_text("twice")
    notes = editor.locator(".aa-ask-note")
    expect(notes).to_have_count(4)
    expect(notes.last).to_contain_text("a second request for the same order")
    expect(editor.locator(".aa-ask-steps")).to_contain_text("Point 1 of 4")
    assert page.evaluate("String(getSelection())") == ""
    editor.get_by_role("button", name="Next point").click()
    expect(notes.nth(1)).to_have_class(re.compile("aa-on"))
    _expect_text_on(editor, ".aa-cm-cited", "for row in rows")
    page.keyboard.press("Escape")
    expect(notes).to_have_count(0)


def test_a_follow_up_can_leave_the_lines_out(page, served):
    editor = _ask_in_editor(page, served, "Explain")
    panel = editor.locator(".aa-ask-panel")
    expect(panel.locator(".aa-ask-headline")).to_contain_text("twice", timeout=ANSWERED_WITHIN_MS)
    box = panel.locator(".aa-ask-box")
    expect(box).to_contain_text("20\u201322")
    box.get_by_role("button", name="Ask without these lines").click()
    expect(box).not_to_contain_text("20\u201322")
    expect(panel.locator(".aa-ask-headline")).to_contain_text("twice")

    editor.get_by_role("button", name="In the code").click()
    box = editor.locator(".aa-ask-foot-card textarea")
    box.fill("What does this function do?")
    box.press("Enter")
    expect(editor.locator(".aa-ask-card").first).to_contain_text("What does this function do?")


def test_the_editors_chat_stays_where_it_was_put_and_as_big(page, served):
    editor = _ask_in_editor(page, served, "Explain")
    panel = editor.locator(".aa-ask-panel")
    expect(panel).to_be_visible()
    before = panel.bounding_box()["width"]
    panel.get_by_role("separator", name="Drag to resize the chat").press("ArrowLeft")
    assert panel.bounding_box()["width"] == before + 24
    panel.get_by_role("button", name="Text size: small").click()
    editor.get_by_role("button", name="In the code").click()
    page.reload()
    editor = page.locator(".aa-code-editor")
    expect(editor.locator(IN_COLOUR).first).to_be_visible()
    page.keyboard.press("Control+i")
    card = editor.locator(".aa-ask-card").first
    expect(card.get_by_role("button", name="In the code")).to_have_attribute("aria-pressed", "true")
    expect(card.get_by_role("button", name="Text size: medium")).to_be_visible()


def test_ctrl_k_in_the_editor_asks_about_the_cursors_line_and_not_the_finder(page, served):
    _code_tab(page, served)
    page.get_by_role("link", name="Open in editor").click()
    page.locator(f".aa-code-editor {EDITOR_LINE}", has_text="import json").click()
    page.keyboard.press("Control+k")
    panel = page.locator(".aa-ask-panel")
    expect(panel).to_contain_text("Ask about line 2")
    expect(panel.locator("textarea")).to_be_focused(timeout=20_000)
    expect(page.locator(".aa-finder")).to_have_count(0)
    panel.get_by_role("button", name="In the code").click()
    expect(page.locator(".aa-ask-foot-card")).to_contain_text("Ask about line 2")


def test_a_file_named_with_an_at_sign_goes_with_the_question(page, served):
    _code_tab(page, served)
    page.get_by_role("link", name="Open in editor").click()
    page.locator(f".aa-code-editor {EDITOR_LINE}", has_text="import json").click()
    page.keyboard.press("Control+k")
    panel = page.locator(".aa-ask-panel")
    box = panel.locator("textarea")
    expect(box).to_be_focused(timeout=20_000)

    box.press_sequentially("Explain this with @d")
    files = panel.get_by_role("listbox", name="The function's files")
    expect(files.get_by_role("option").first).to_contain_text("db.py")
    page.keyboard.press("Escape")
    expect(files).to_have_count(0)
    expect(panel).to_be_visible()
    box.press_sequentially("b")
    page.keyboard.press("Enter")
    expect(box).to_have_value("Explain this with @db.py ")
    expect(panel).to_contain_text("Goes with")

    page.keyboard.press("Enter")
    expect(page.locator(".aa-ask-question")).to_contain_text("@db.py", timeout=ANSWERED_WITHIN_MS)


def test_only_the_full_window_editor_loads_monaco(page, served):
    asked = []
    page.on("request", lambda request: asked.append(request.url))
    _code_tab(page, served)
    expect(page.locator(".aa-code-tab .cm-line").first).to_be_visible(timeout=20_000)
    assert not [url for url in asked if "monaco" in url]
    page.get_by_role("link", name="Open in editor").click()
    expect(page.locator(IN_COLOUR).first).to_be_visible(timeout=20_000)
    assert [url for url in asked if "monaco" in url]


def test_a_name_in_the_editor_says_where_its_from_and_ctrl_click_finds_it(page, served):
    editor = _editor(page, served)
    name = editor.locator(".view-line span", has_text=re.compile("^connect$")).last
    expect(name).to_be_visible()
    name.hover()
    expect(editor.locator(".monaco-hover").first).to_contain_text("First named on line 7")
    name.click(modifiers=["Control"])
    expect(editor.locator(".aa-ce-side")).to_contain_text("Used 2 times", timeout=20_000)
    assert "symbol=connect" in _hash(page)


def test_a_line_number_in_the_editor_goes_in_the_address(page, served):
    editor = _editor(page, served)
    editor.locator(".line-numbers", has_text=re.compile("^10$")).click()
    _expect_text_on(editor, ".aa-cm-target", "ORDERS_TABLE")
    assert "line=10" in _hash(page)


def test_a_selection_on_the_code_tab_is_asked_about_in_the_editor(page, served):
    _code_tab(page, served)
    expect(page.locator(".aa-cm .tok-keyword").first).to_be_visible()
    _select_lines(page.locator(".aa-code-tab"), "for row in rows", "table.put_item")
    page.locator(".aa-ask-bar").get_by_role("button", name="Explain").click()
    expect(page.locator(".aa-code-editor .aa-ask-panel")).to_contain_text("Explain this")
    assert "editor=1" in _hash(page)


def test_ctrl_p_finds_a_file_and_opens_it_on_a_line(page, served):
    _code_tab(page, served)
    page.keyboard.press("Control+p")
    box = page.get_by_role("textbox", name="Go to a file, or file:line")
    expect(box).to_be_focused()
    box.fill("db:3")
    expect(page.locator(".aa-goto-list li").first).to_contain_text("db.py")
    box.press("Enter")
    expect(page.locator(".aa-code-editor .aa-ce-tab.aa-on")).to_contain_text("db.py")
    expect(page.locator(".aa-code-editor .aa-cm-target")).to_be_visible()
    assert "file=db.py" in _hash(page) and "line=3" in _hash(page)
    expect(page.locator(".aa-goto")).to_have_count(0)
    page.keyboard.press("Control+p")
    expect(page.locator(".aa-goto")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".aa-goto")).to_have_count(0)
    expect(page.locator(".aa-code-editor")).to_be_visible()


def test_where_an_error_fails_opens_on_its_line_in_the_code_tab(page, served):
    _errors_tab(page, served)
    page.locator(".aa-err-source").get_by_role("link", name="Open in Code").click()
    expect(page.locator(".aa-cm .aa-cm-target")).to_contain_text('row["customer_id"]')
    assert "tab=code" in _hash(page) and "line=" in _hash(page)


def test_an_edited_call_runs_as_written_and_fills_the_form(page, served):
    _open(page, served, "#/s3/ls")
    page.fill(".aa-callbox input", "ls('s3://demo-lake/')")
    page.click(".aa-run")
    _wait_for_report(page)
    assert _hash(page) == "#/s3/ls?uri=s3://demo-lake/&run=1"
    expect(page.locator("#f-uri")).to_have_value("s3://demo-lake/")


def test_a_call_the_server_refuses_says_why_in_red(page, served):
    _open(page, served, "#/s3/ls")
    page.fill(".aa-callbox input", "clean_downloads()")
    page.click(".aa-run")
    expect(page.locator(".aa-status.aa-bad")).to_contain_text("Couldn't run clean_downloads(): ")
    expect(page.locator(".aa-report")).to_have_count(0)


def test_ctrl_k_finds_a_command_and_enter_opens_it(page, served):
    _open(page, served, "#/s3")
    page.keyboard.press("Control+k")
    page.keyboard.type("bedrock sweep")
    first = page.locator("#palette-list li").first
    expect(first).to_have_class("aa-on")
    expect(first.locator(".aa-t")).to_have_text("sweep · Bedrock")
    page.keyboard.press("Enter")
    expect(page.locator("#palette")).to_be_hidden()
    assert _hash(page) == "#/bedrock_chat/sweep"


def test_the_finder_moves_with_the_arrows_and_closes_on_escape_or_a_click_outside(page, served):
    _open(page, served)
    page.click("#find")
    page.keyboard.type("sweep")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowUp")
    expect(page.locator("#palette-list li.aa-on")).to_contain_text("sweep")
    page.keyboard.press("Escape")
    expect(page.locator("#palette")).to_be_hidden()
    page.keyboard.press("Control+k")
    expect(page.locator("#palette-input")).to_have_value("")
    page.mouse.click(5, 880)
    expect(page.locator("#palette")).to_be_hidden()


def test_typing_straight_after_ctrl_k_keeps_every_letter(page, served):
    _open(page, served)
    for _ in range(10):
        page.keyboard.press("Control+k")
        page.keyboard.type("errors")
        expect(page.locator("#palette-input")).to_have_value("errors")
        page.keyboard.press("Escape")


def test_in_a_dark_browser_the_reports_are_told_the_page_is_dark(chromium, troubles, served):
    page = _page_in(chromium, troubles, scheme="dark")
    _open(page, served)
    assert page.evaluate("document.body.dataset.jpThemeLight") == "false"
    page.close()
    assert troubles.errors == []


def test_an_address_the_page_doesnt_know_opens_the_home_page(page, served):
    _open(page, served, "#/nothing/here")
    expect(page.locator(".aa-home-title")).to_have_text("Find anything in your account")


HELD_TOTAL = 1000
HELD_STEP = 10
HELD_TICK_SECONDS = 0.05


@pytest.fixture
def held_summary(served) -> Iterator[threading.Event]:
    """
    S3's summary held back: it ticks its progress (of HELD_TOTAL objects) until the test sets the Event it gets, or
    the page's Stop stops it, then shows a one-line report.
    """
    view = SERVED_VIEWS["s3"]
    go = threading.Event()

    def summary(uri: str, **options: object) -> None:
        with view._progress("Scanning", "objects") as tick:
            count = 0
            while not go.is_set():
                count = min(count + HELD_STEP, HELD_TOTAL - HELD_STEP)
                tick(count, HELD_TOTAL)
                time.sleep(HELD_TICK_SECONDS)
        view._show([_Title(f"Held summary of {uri}")])

    view.summary = summary
    yield go
    go.set()
    del view.summary


HELD_PAGE = "#/s3/summary?uri=s3://demo-lake/&run=1"


def test_a_long_command_shows_its_progress_and_stops_when_asked(page, served, held_summary):
    _open(page, served, HELD_PAGE)
    expect(page.locator(".aa-progress-text")).to_contain_text("of 1,000 objects")
    expect(page.locator(".aa-progress-track")).to_have_attribute("aria-valuenow", re.compile(r"\d+"))
    expect(page.locator(".aa-jobs summary")).to_have_text("1 running")
    page.locator(".aa-jobs summary").click()
    expect(page.locator(".aa-job")).to_contain_text("summary('s3://demo-lake/')")
    page.locator(".aa-jobs summary").click()
    page.locator(".aa-status .aa-stop").click()
    expect(_status(page)).to_contain_text("stopped after")
    expect(page.locator(".aa-report")).to_contain_text("Stopped before it finished")
    expect(page.locator(".aa-jobs")).to_have_count(0)


def test_a_job_goes_on_while_you_look_elsewhere_and_after_a_reload(page, served, held_summary):
    _open(page, served, HELD_PAGE)
    expect(page.locator(".aa-progress")).to_be_visible()
    page.evaluate("location.hash = '#/lambda_functions'")
    expect(page.locator(".aa-jobs summary")).to_have_text("1 running")
    page.reload()
    expect(page.locator(".aa-jobs summary")).to_have_text("1 running")
    page.locator(".aa-jobs summary").click()
    page.locator(".aa-job-call").click()
    expect(page.locator(".aa-progress")).to_be_visible()
    held_summary.set()
    _wait_for_report(page)
    expect(page.locator(".aa-report")).to_contain_text("Held summary of s3://demo-lake/")
    expect(page.locator(".aa-jobs")).to_have_count(0)
    jobs = page.evaluate("fetch('api/jobs', {headers: {'X-AWS-Analyzer-Token': '%s'}}).then(r => r.json())" % TOKEN)
    assert len(jobs["jobs"]) >= 1 and all(job["call"] != "" for job in jobs["jobs"])
    assert sum(job["state"] == "running" for job in jobs["jobs"]) == 0


def _open_beside(page: Page, address: str) -> None:
    """
    Opens an address as a link from Home does, in a tab of its own beside the ones open.
    """
    page.locator(".aa-tab", has_text="Home").click()
    page.evaluate("address => { location.hash = address; }", address)


def test_a_command_opens_in_a_tab_of_its_own_and_says_when_it_finishes_elsewhere(page, served, held_summary):
    _open(page, served, HELD_PAGE)
    expect(page.locator(".aa-tab.aa-on .aa-tab-spin")).to_be_visible()
    expect(page.locator(".aa-tab.aa-on .aa-tab-bar")).to_be_visible()
    _open_beside(page, "#/s3/find")
    expect(page.locator(OPEN_TABS)).to_have_count(3)
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("find")
    expect(page.locator(".aa-tgroup-chip")).to_have_count(0)
    held = page.locator(".aa-tab", has_text="summary")
    expect(held.locator(".aa-tab-spin")).to_be_visible()
    held_summary.set()
    expect(held.locator(".aa-tab-dot")).to_be_visible()
    expect(page.locator(".aa-ready")).to_have_text("1 ready")
    notice = page.locator(".aa-notice")
    expect(notice).to_contain_text("Ready to look at")
    expect(page.locator(".aa-notices-nim .aa-nim.aa-is-calm")).to_be_visible()
    expect(notice.locator("code")).to_have_text("summary('s3://demo-lake/')")
    expect(page).to_have_title(re.compile(r"^\(1\) "))
    notice.locator(".aa-notice-go").click()
    _wait_for_report(page)
    expect(page.locator(".aa-report")).to_contain_text("Held summary of s3://demo-lake/")
    expect(held.locator(".aa-tab-dot")).to_have_count(0)
    expect(page.locator(".aa-ready")).to_have_count(0)
    expect(page.locator(".aa-notice")).to_have_count(0)
    expect(page).not_to_have_title(re.compile(r"^\("))


def test_a_command_open_already_switches_to_its_tab_and_tabs_close_together(page, served, plain_service):
    _open(page, served, "#/s3/find")
    _open_beside(page, "#/s3/summary")
    expect(page.locator(OPEN_TABS)).to_have_count(3)
    _open_beside(page, "#/s3/find")
    expect(page.locator(OPEN_TABS)).to_have_count(3)
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("find")
    page.locator(".aa-tab", has_text="Home").click()
    page.evaluate("location.hash = '#/plain'")
    page.locator('.aa-cmds a.aa-cmd[href$="/queue_info"]').click()
    expect(page.locator(OPEN_TABS)).to_have_count(5)
    page.locator(".aa-opentabs summary").click()
    expect(page.locator(".aa-otabs section")).to_have_count(2)
    page.mouse.click(5, 880)
    expect(page.locator(".aa-otabs")).to_be_hidden()
    page.locator(".aa-opentabs summary").click()
    expect(page.locator(".aa-otabs")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".aa-otabs")).to_be_hidden()
    page.locator(".aa-tab", has_text="summary").locator(".aa-tab-link").click(button="right")
    menu = page.locator(".aa-menu")
    expect(menu).to_contain_text("Close all S3 tabs (2)")
    menu.locator("button", has_text="Close all S3 tabs").click()
    expect(page.locator(OPEN_TABS)).to_have_count(3)
    expect(page.locator(".aa-tab", has_text="summary")).to_have_count(0)
    page.locator(".aa-tab.aa-on .aa-tab-link").click(button="middle")
    expect(page.locator(OPEN_TABS)).to_have_count(2)
    page.keyboard.press("Alt+KeyW")
    expect(page.locator(OPEN_TABS)).to_have_count(1)


def test_a_tab_s_menu_stays_when_the_page_scrolls_itself_and_closes_when_you_scroll(page, served):
    _open(page, served, "#/s3/find")
    page.locator(".aa-tab.aa-on .aa-tab-link").click(button="right")
    menu = page.locator(".aa-menu")
    expect(menu).to_be_visible()
    page.evaluate("""() => new Promise((drawn) => {
      document.querySelector(".aa-tabs").dispatchEvent(new Event("scroll"));
      requestAnimationFrame(() => requestAnimationFrame(drawn));
    })""")
    expect(menu).to_be_visible()
    page.mouse.move(700, 600)
    page.mouse.wheel(0, 200)
    expect(menu).to_have_count(0)


def test_a_service_s_tabs_fold_into_one_label_and_open_again(page, served):
    _open(page, served, "#/s3/find")
    _open_beside(page, "#/s3/summary")
    page.locator(".aa-tab", has_text="find").locator(".aa-tab-link").click(button="right")
    page.get_by_role("menuitem", name="Fold the S3 tabs").click()
    label = page.locator(".aa-tgroup-chip")
    expect(label).to_contain_text("S3")
    expect(label.locator(".aa-tgroup-count")).to_have_text("2")
    expect(page.locator(".aa-tab", has_text="find")).to_have_count(0)
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("summary")
    label.click()
    expect(page.locator(".aa-tab", has_text="find")).to_have_count(1)


def test_tabs_with_no_room_wait_in_the_list(page, served):
    page.set_viewport_size({"width": 1000, "height": 800})
    _open(page, served, "#/s3/find")
    for command in ("summary", "largest", "newest", "oldest", "versions", "why403"):
        _open_beside(page, f"#/s3/{command}")
    expect(page.locator(".aa-opentabs summary")).to_contain_text("more")
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("why403")
    strip = page.locator(".aa-tabs")
    assert strip.evaluate("box => box.scrollWidth <= box.clientWidth")
    page.locator(".aa-opentabs summary").click()
    expect(page.locator(".aa-otab")).to_have_count(7)


def test_tabs_closed_in_quick_succession_stay_closed(page, served):
    """
    Both closes come before the browser tells the page its address changed, so the first one's news is late.
    """
    _open(page, served, "#/s3/find")
    _open_beside(page, "#/s3/summary")
    expect(page.locator(OPEN_TABS)).to_have_count(3)
    page.evaluate(
        """() => {
            const close = () => document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW", altKey: true }));
            close();
            close();
            return new Promise((done) => setTimeout(done, 300));
        }"""
    )
    expect(page.locator(OPEN_TABS)).to_have_count(1)
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("Home")


def test_a_tab_duplicates_from_its_menu_and_each_copy_can_be_picked(page, served):
    _open(page, served, "#/s3/find")
    _open_beside(page, "#/s3/summary")
    expect(page.locator(OPEN_TABS)).to_have_count(3)
    page.locator(".aa-tab", has_text="summary").locator(".aa-tab-link").click(button="right")
    page.locator(".aa-menu button", has_text="Duplicate").click()
    copies = page.locator(".aa-tab", has_text="summary")
    expect(copies).to_have_count(2)
    links = copies.locator(".aa-tab-link")
    expect(links.nth(1)).to_have_attribute("aria-selected", "true")
    links.nth(0).click()
    expect(links.nth(0)).to_have_attribute("aria-selected", "true")
    expect(links.nth(1)).to_have_attribute("aria-selected", "false")
    page.reload()
    expect(page.locator(OPEN_TABS)).to_have_count(4)
    copies.nth(1).locator(".aa-tab-close").click()
    expect(copies).to_have_count(1)
    expect(page.locator(OPEN_TABS)).to_have_count(3)


def test_the_function_list_shows_whats_running_now_when_asked(page, served):
    _open(page, served, "#/lambda_functions")
    live = page.locator(".aa-live")
    expect(page.locator(".aa-fl-row").first).to_be_visible()
    expect(live).to_have_count(0)
    page.get_by_role("button", name="Running now").click()
    expect(live.locator("h2")).to_have_text("Running now")
    expect(live.locator(".aa-live-headline")).to_have_text(re.compile(r"ran in the last 10 minutes|Nothing ran"))
    expect(live.locator(".aa-live-foot")).to_contain_text("CloudWatch metrics a read")
    live.locator("button", has_text="Pause").click()
    expect(live.locator("button")).to_have_text("Watch again")
    expect(page.locator(".aa-live-dot.aa-on")).to_have_count(0)
    page.get_by_role("button", name="Hide running now").click()
    expect(live).to_have_count(0)
    page.evaluate("location.hash = '#/lambda_functions/list?region=eu-west-1'")
    expect(page.get_by_role("button", name="Read again")).to_be_visible(timeout=20_000)
    expect(page.get_by_role("button", name="Running now")).to_have_count(0)


def test_the_result_picked_has_a_quick_look_from_what_the_search_read(page, served):
    _open(page, served)
    page.fill("#search", "orders-etl")
    look = page.locator(".aa-look")
    expect(look.locator(".aa-look-name")).to_have_text("orders-etl")
    expect(look.locator(".aa-facts")).to_contain_text("Handler")
    expect(look.locator(".aa-facts")).to_contain_text("Memory")
    expect(look.locator(".aa-run-link")).to_have_attribute("href", "#/lambda_functions/@function/orders-etl")
    page.fill("#search", "")
    page.locator("#search").press("ArrowDown")
    second = page.locator(".aa-hit").nth(1).locator(".aa-hit-name").inner_text()
    expect(look.locator(".aa-look-name")).to_have_text(second)


def test_a_service_page_says_what_needs_attention_and_home_remembers_it(page, served):
    _open(page, served, "#/s3/browse?view=analytics")
    block = page.locator(".aa-attention")
    expect(block.locator("h2")).to_have_text("Needs attention in S3")
    unencrypted = block.locator(".aa-concern", has_text="Turn on default encryption")
    expect(unencrypted.locator(".aa-targets a", has_text="demo-lake")).to_have_attribute(
        "href", "#/s3/@bucket/demo-lake")
    expect(block.locator(".aa-attention-meta")).to_contain_text("From overview()")
    block.locator("a", has_text="See the whole report").click()
    _wait_for_report(page)
    expect(_status(page)).to_contain_text("shown from earlier")

    page.goto(f"{served}/?token={TOKEN}#/")
    checked = page.locator(".aa-checked")
    expect(checked.locator(".aa-checked-line", has_text="S3")).to_contain_text("warning")
    page.locator(".aa-home-tile", has_text="S3").click()
    page.fill("#search", "demo-lake")
    expect(page.locator(".aa-look-check")).to_contain_text("What overview() found")


def test_home_sends_no_one_to_lambda_for_a_check_its_list_doesnt_run(page, served):
    _open(page, served)
    page.fill("#search", "orders-etl")
    expect(page.locator(".aa-look .aa-look-name")).to_have_text("orders-etl")
    expect(page.locator(".aa-look")).not_to_contain_text("hasn't been checked")


def _browser_rows(page: Page):
    return page.locator(".aa-s3-rows .aa-s3-row")


def _type_path(page, path: str) -> None:
    """
    Opens the address bar as a box, types a path into it and presses Enter.
    """
    page.locator(".aa-s3-address-end").click()
    page.fill("#aa-s3-path", path)
    page.locator("#aa-s3-path").press("Enter")
    expect(page.locator("#aa-s3-path")).to_have_count(0)


def test_a_files_age_in_the_s3_browser_counts_minutes_and_moves_on_while_the_page_stays_open(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/curated/")
    age = page.locator(".aa-s3-row", has_text="customers.csv").locator(".aa-s3-age")
    modified = datetime.fromisoformat(age.get_attribute("title"))
    page.clock.install(time=modified + timedelta(seconds=20))
    page.reload()
    expect(age).to_have_text("just now")
    page.clock.run_for("02:30")
    expect(age).to_have_text("2 min ago")
    page.clock.run_for("10:00")
    expect(age).to_have_text("12 min ago")


def test_the_s3_browser_clicks_through_buckets_and_folders_to_a_files_preview(page, served):
    _open(page, served, "#/s3")
    expect(page.locator(".aa-side .aa-cmds")).to_have_count(0)
    expect(page.locator(".aa-s3-line")).to_have_text(f"{DEMO_BUCKETS} buckets")
    _browser_rows(page).filter(has_text="demo-lake").click()
    expect(page.locator(".aa-s3 h1")).to_have_text("demo-lake")
    _browser_rows(page).filter(has_text="curated/").click()
    expect(page.locator(".aa-s3-trail")).to_have_text("All buckets/demo-lake/curated")
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("…/curated/")
    page.locator(".aa-s3-row", has_text="customers.csv").click()
    assert _hash(page) == "#/s3/browse?uri=s3://demo-lake/curated/&file=s3://demo-lake/curated/customers.csv"
    panel = page.locator(".aa-s3-panel")
    expect(panel.locator(".aa-s3-panel-name")).to_contain_text("customers.csv")
    expect(panel.locator(".aa-pv-table")).to_contain_text("USER#0")
    panel.locator("button", has_text="Details").click()
    details = panel.locator(".aa-s3-details")
    expect(details.locator(".aa-s3-tile", has_text="Size")).to_be_visible()
    expect(details.locator(".aa-s3-dgroup", has_text="Where it is")).to_contain_text("CSV · Table")
    expect(details.locator(".aa-s3-dgroup", has_text="Use it")).to_contain_text("pd.read_csv(f)")
    details.locator(".aa-s3-use-tabs button", has_text="Download").click()
    command = details.locator(".aa-cc")
    expect(command.locator(".aa-cc-strip")).to_contain_text("AWS CLI")
    expect(command.locator(".aa-aws-mark")).to_be_visible()
    expect(command.locator(".tok-function")).to_have_text(["s3", "cp"])
    expect(command.locator(".tok-url")).to_have_text("s3://demo-lake/curated/customers.csv")
    assert "Cascadia Code" in command.locator(".aa-code-lines").evaluate("each => getComputedStyle(each).fontFamily")
    expect(details).to_contain_text("s3://demo-lake/curated/customers.csv")
    expect(details.locator(".aa-s3-dgroup", has_text="What it is")).to_contain_text("text/csv")
    expect(details.locator(".aa-s3-dgroup", has_text="How S3 keeps it")).to_contain_text("Standard")
    expect(details.locator(".aa-report")).to_have_count(0)
    panel.locator("a[title='The file before']").click()
    expect(panel.locator(".aa-s3-panel-name")).to_contain_text("_SUCCESS")
    panel.locator("a[title='Close']").click()
    expect(page.locator(".aa-s3-panel")).to_have_count(0)
    page.locator(".aa-s3-info").click()
    expect(page.locator(".aa-fp")).to_be_visible()
    page.locator(".aa-s3-info").click()
    expect(page.locator(".aa-fp")).to_have_count(0)
    page.go_back()
    expect(panel.locator(".aa-s3-panel-name")).to_contain_text("_SUCCESS")


CUSTOMERS_PAGE = "#/s3/@file/demo-lake/curated/customers.csv"


def _row_menu(page: Page, name: str):
    """
    The menu a right-click on a line of the S3 browser opens.
    """
    page.locator(".aa-s3-row", has_text=name).locator("a").click(button="right")
    menu = page.locator(".aa-menu")
    expect(menu).to_be_visible()
    return menu


def test_a_right_click_opens_a_file_in_a_tab_of_its_own(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/curated/")
    _row_menu(page, "customers.csv").get_by_role("menuitem", name="Open in new tab").click()
    expect(page.locator(".aa-tab.aa-on")).to_have_text("customers.csv")
    expect(page.locator(OPEN_TABS)).to_have_count(3)
    assert _hash(page) == CUSTOMERS_PAGE
    expect(page.locator("main h1")).to_contain_text("customers.csv")
    expect(page.locator(".aa-s3-file .aa-pv-table")).to_contain_text("USER#0")
    expect(page.locator(".aa-s3-row")).to_have_count(0)
    page.locator(".aa-s3-file button", has_text="Details").click()
    expect(page.locator(".aa-s3-file .aa-s3-details")).to_contain_text("text/csv")
    assert _hash(page) == f"{CUSTOMERS_PAGE}?tab=head"
    page.reload()
    expect(page.locator(".aa-s3-file .aa-s3-details")).to_contain_text("text/csv")
    page.get_by_role("link", name="Show in its folder").click()
    expect(page.locator(".aa-s3-panel-name")).to_contain_text("customers.csv")
    page.get_by_role("button", name="Open in new tab").click()
    assert _hash(page) == CUSTOMERS_PAGE


def test_a_right_click_opens_a_file_in_a_browser_tab(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/curated/")
    menu = _row_menu(page, "customers.csv")
    with page.context.expect_page() as opened:
        menu.get_by_role("menuitem", name="Open in new browser tab").click()
    expect(opened.value.locator(".aa-s3-file .aa-pv-table")).to_contain_text("USER#0")


def test_a_folders_menu_opens_it_and_offers_no_download(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/")
    menu = _row_menu(page, "curated/")
    expect(menu.get_by_role("menuitem", name="Download")).to_have_count(0)
    menu.get_by_role("menuitem", name="Open in new tab").click()
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("…/curated/")
    expect(page.locator(OPEN_TABS)).to_have_count(3)


def test_a_file_page_says_when_the_file_is_gone(page, served):
    _open(page, served, "#/s3/@file/demo-lake/curated/customer")
    expect(page.locator(".aa-nothing")).to_contain_text("There's no customer in this folder now")
    expect(page.locator(".aa-s3-file")).to_have_count(0)


WAREHOUSE = "#/s3/browse?uri=s3://acme-warehouse/&view=analytics"


def test_s3s_analytics_says_where_the_space_goes_and_a_tile_goes_into_its_folder(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/")
    page.get_by_role("link", name="Analytics", exact=True).first.click()
    expect(page.locator(".aa-ov-verdict")).to_contain_text("logs/ holds 62% of the 3.9 MB", timeout=20_000)
    expect(page.locator(".aa-ov-strip")).to_contain_text("1,123")
    expect(page.locator(".aa-side .aa-cmds")).to_have_count(0)
    page.locator(".aa-an-block > a[title^='raw/']").click()
    expect(page.locator(".aa-s3-trail")).to_have_text("All buckets/demo-lake/raw")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("events/ holds", timeout=20_000)
    assert "view=analytics" in _hash(page)
    page.locator("a[title='The folder above']").click()
    expect(page.locator(".aa-ov-verdict")).to_contain_text("logs/ holds 62%")
    page.get_by_role("link", name="Files", exact=True).click()
    expect(page.locator(".aa-s3-line")).to_contain_text("7 folders")


def test_s3s_map_is_coloured_by_what_is_asked_and_says_what_a_tile_is(page, served):
    _open(page, served, WAREHOUSE)
    expect(page.locator(".aa-an-tile").first).to_be_visible(timeout=20_000)
    page.get_by_role("group", name="Colour by").get_by_role("button", name="Storage class").click()
    expect(page.locator(".aa-an-tools").first).to_contain_text("Deep Archive")
    page.locator(".aa-an-tile[aria-label^='events/2025/']").hover()
    expect(page.locator(".aa-an-pointed")).to_contain_text("events/2025/")
    expect(page.locator(".aa-an-pointed")).to_contain_text("mostly Standard")


def test_s3s_analytics_places_files_by_size_and_age(page, served):
    _open(page, served, f"{WAREHOUSE}&look=files&ranking=newest")
    listed = page.locator(".aa-an-listed")
    expect(listed).to_contain_text("The newest files", timeout=20_000)
    page.locator(".aa-an-cell[title^='over 5 GB, last changed over 3 years ago']").click()
    expect(listed.locator("tbody tr")).to_have_count(3)
    expect(listed).to_contain_text("archive/events-2021.tar")


def test_s3s_copies_are_ticked_added_up_and_written_as_a_script(page, served):
    _open(page, served, f"{WAREHOUSE}&look=duplicates")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("stored more than once", timeout=20_000)
    expect(page.locator(".aa-an-folder", has_text="backup/")).to_contain_text("of copies")
    page.get_by_role("button", name="All of scratch/ana/").click()
    total = page.locator(".aa-an-total")
    expect(total).to_contain_text("2 copies ticked: 32.0 GB")
    first = page.locator(".aa-an-group").first
    first.locator(".aa-an-copy", has_text="customers-final.csv").get_by_role("button", name="Keep this one").click()
    expect(total).to_contain_text("1 copy ticked: 16.0 GB")
    total.get_by_role("button", name="Write the script").click()
    script = page.locator(".aa-an-code")
    expect(script).to_contain_text('"scratch/ana/customers-final.csv": ["scratch/ana/customers (copy).csv"]')


def test_s3s_old_versions_are_cleared_by_a_rule_that_can_be_dragged(page, served):
    _open(page, served, f"{WAREHOUSE}&look=versions")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("Old versions are", timeout=20_000)
    page.get_by_role("button", name="Keep none after the days are up").click()
    expect(page.get_by_label("Old versions of each file always kept")).to_have_value("0")
    handle = page.get_by_role("slider", name="Days an old version is kept")
    handle.press("ArrowLeft")
    expect(page.get_by_label("Days an old version is kept, typed")).to_have_value("35")
    expect(page.locator(".aa-an-code")).to_contain_text('"NoncurrentDays": 35')
    expect(page.locator(".aa-an-code")).to_contain_text("scratch-uploads")


def test_s3s_lifecycle_rule_is_worked_out_as_it_changes(page, served):
    _open(page, served, f"{WAREHOUSE}&look=rule&move_after=60&to=STANDARD_IA")
    result = page.locator(".aa-an-result")
    expect(result).to_contain_text("Saves $", timeout=20_000)
    saved = result.inner_text()
    page.locator(".aa-an-classes").get_by_role("button", name="Glacier Instant").click()
    chosen = page.get_by_role("button", name="Storage class to move files to")
    expect(chosen).to_have_text("Glacier Instant")
    chosen.click()
    menu = page.get_by_role("menu", name="Storage class to move files to")
    expect(menu.get_by_role("group", name="need a restore").get_by_role("menuitemradio")).to_have_count(2)
    page.keyboard.press("Escape")
    expect(menu).to_have_count(0)
    expect(chosen).to_be_focused()
    assert result.inner_text() != saved
    handle = page.get_by_role("slider", name="Move files after")
    handle.hover()
    track = page.locator(".aa-an-ages").bounding_box()
    page.mouse.down()
    page.mouse.move(track["x"] + track["width"] * 0.788, track["y"] + track["height"] / 2, steps=4)
    page.mouse.up()
    expect(page.get_by_label("Days until files move")).to_have_value("365")
    expect(page.locator(".aa-an-code")).to_contain_text('"Days": 365')
    expect(page).to_have_url(re.compile("move_after=365&to=GLACIER_IR"))


def test_s3s_analytics_compares_a_folder_with_its_backup(page, served):
    _open(page, served, "#/s3/browse?uri=s3://acme-warehouse/orders/&view=analytics&look=compare")
    expect(page.locator(".aa-an-suggest").first).to_contain_text("backup/")
    page.get_by_label("The other folder").fill("s3://acme-warehouse/backup/orders/")
    page.get_by_role("button", name="Compare", exact=True).click()
    expect(page.locator(".aa-ov-verdict")).to_contain_text("7 files differ", timeout=20_000)
    expect(page.locator(".aa-an-diffs tbody tr")).to_have_count(7)
    page.locator(".aa-an-side", has_text="dt=").first.click()
    expect(page.locator(".aa-an-diffs tbody tr")).to_have_count(1)
    expect(page.locator(".aa-an-way").first).to_contain_text("--dryrun")


def test_s3s_analytics_asks_before_it_reads_files_and_shows_a_square_for_each(page, served):
    _open(page, served, "#/s3/browse?uri=s3://acme-warehouse/samples/&view=analytics&look=inside")
    expect(page.locator(".aa-an-ask")).to_contain_text("Would a job read these files")
    expect(page.locator(".aa-an-square")).to_have_count(0)
    page.get_by_role("link", name="Look into the first 200 files").click()
    expect(page.locator(".aa-an-square")).to_have_count(31, timeout=20_000)
    page.get_by_role("button", name="signed-scan.pdf: Scanned").click()
    expect(page.locator(".aa-an-picked")).to_contain_text("Scanned, no text")
    expect(page.locator(".aa-an-matrix")).to_contain_text("lacks amount, currency; adds total")


def test_s3s_analytics_of_every_bucket_opens_one(page, served):
    _open(page, served, "#/s3/browse?view=analytics")
    page.locator(".aa-an-bucket", has_text="demo-lake").click(timeout=20_000)
    expect(page.locator(".aa-ov-verdict")).to_contain_text("logs/ holds 62%", timeout=20_000)


OLDEST_LOG_DAYS = 30 * 34


def _oldest_log_name() -> str:
    """
    The name of demo.py's oldest log file in logs/app/, which it names by the month it was 34 months of 30 days ago,
    so the name moves on as the days do.
    """
    oldest = datetime.now(timezone.utc) - timedelta(days=OLDEST_LOG_DAYS)
    return f"{oldest:%Y-%m}.log.gz"


def test_the_largest_newest_and_oldest_files_are_drawn_by_the_page(page, served):
    _open(page, served, "#/s3/largest?uri=s3%3A%2F%2Fdemo-lake%2F&run=1")
    ranked = page.locator(".aa-ranked")
    expect(ranked.locator(".aa-b-verdict")).to_contain_text("of the 20 largest files are in logs/app/")
    expect(ranked.locator(".aa-ranked-row")).to_have_count(20)
    expect(ranked.locator(".aa-ranked-legend")).to_contain_text("Glacier Flexible")
    expect(ranked.locator(".aa-ranked-next")).to_contain_text("summary('s3://demo-lake/logs/app/')")
    expect(page.locator(".aa-report")).to_have_count(0)
    page.locator(".aa-in-bar input").nth(1).fill("5")
    page.locator("button", has_text="Run").click()
    expect(ranked.locator(".aa-ranked-row")).to_have_count(5)
    _open(page, served, "#/s3/newest?uri=s3%3A%2F%2Fdemo-lake%2F&run=1")
    expect(page.locator(".aa-ranked-group").first).to_contain_text("Today")
    expect(page.locator(".aa-ranked-row", has_text="tmp/empty.txt")).to_contain_text("unfinished?")
    _open(page, served, "#/s3/oldest?uri=s3%3A%2F%2Fdemo-lake%2F&run=1")
    expect(page.locator(".aa-ranked-group").first).to_contain_text("Over 3 years")
    oldest_log = _oldest_log_name()
    page.locator(".aa-ranked-row", has_text=oldest_log).locator("a").click()
    expect(page.locator(".aa-s3-panel-name")).to_contain_text(oldest_log)


def test_the_s3_browser_searches_sorts_and_lists_subfolders_in_the_page(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/")
    page.locator(".aa-s3-filters").click()
    page.locator(".aa-s3-filter-panel a", has_text="With subfolders").click()
    expect(page.locator(".aa-s3-line")).to_contain_text("1,123 files")
    expect(page.locator(".aa-s3-deep")).to_contain_text("With subfolders")
    page.locator(".aa-s3-search button", has_text="Filters").click()
    page.locator(".aa-s3-filter-panel button", has_text=".parquet").click()
    expect(page.locator("#aa-s3-find")).to_have_value(".parquet")
    page.keyboard.press("Escape")
    expect(_browser_rows(page)).to_have_count(5)
    expect(_browser_rows(page).first.locator(".aa-s3-where")).to_have_text("curated/orders/")
    page.fill("#aa-s3-find", ".parquet part-0000[12]*")
    expect(_browser_rows(page)).to_have_count(2)
    page.fill("#aa-s3-find", "")
    page.locator(".aa-s3-header button", has_text="Size").click()
    expect(_browser_rows(page).first).to_contain_text("archive/")
    page.fill("#aa-s3-find", "is:file")
    expect(page.locator(".aa-s3-terms")).to_contain_text("files only")
    biggest = _browser_rows(page).first
    expect(biggest).to_contain_text("events.json.gz")
    expect(biggest).to_contain_text("glacier")
    rows = page.locator(".aa-s3-rows")
    rows.focus()
    rows.press("ArrowDown")
    rows.press("ArrowDown")
    page.keyboard.press("Enter")
    expect(page.locator(".aa-s3-panel")).to_contain_text("restored")


def test_the_s3_browser_search_reads_sizes_dates_and_regexes(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/&deep=1")
    expect(page.locator(".aa-s3-line")).to_contain_text("1,123 files")
    page.fill("#aa-s3-find", r"/part-0000[12]/ .parquet")
    expect(_browser_rows(page)).to_have_count(2)
    page.fill("#aa-s3-find", ">1GB")
    expect(page.locator(".aa-s3-terms")).to_contain_text("larger than 1.0 GB")
    page.locator(".aa-s3-search button", has_text="Filters").click()
    page.locator(".aa-s3-filter-panel button", has_text="Over 1 MB").click()
    expect(page.locator("#aa-s3-find")).to_have_value(">1MB")
    page.keyboard.press("Escape")
    page.fill("#aa-s3-find", "/[/")
    problem = page.locator(".aa-s3-terms .aa-bad")
    expect(problem).to_contain_text("not a regular expression")
    problem.locator("button").click()
    expect(page.locator("#aa-s3-find")).to_have_value("")


SEARCH_WAIT = 20_000


def test_the_s3_browser_searches_this_folder_first_then_below_it_on_the_server(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/")
    page.fill("#aa-s3-find", "part-0000")
    expect(page.locator(".aa-s3-empty")).to_contain_text("No match in demo-lake")
    expect(page.locator(".aa-s3-scope button", has_text="This folder")).to_have_attribute("aria-pressed", "true")
    page.locator(".aa-s3-empty button", has_text="Search the whole bucket").click()
    expect(page.locator(".aa-s3-scope button", has_text="Whole bucket")).to_have_attribute("aria-pressed", "true")
    expect(_browser_rows(page).first.locator(".aa-s3-where")).to_have_text("curated/orders/", timeout=SEARCH_WAIT)
    expect(_browser_rows(page).first.locator("mark")).to_have_text("part-0000")
    page.fill("#aa-s3-find", "part-0000 .parquet")
    line = page.locator(".aa-s3-line", has_text="in the whole bucket")
    expect(line).to_contain_text("4 matches in the whole bucket · read 1,123 names", timeout=SEARCH_WAIT)
    expect(_browser_rows(page)).to_have_count(4)
    _browser_rows(page).first.locator(".aa-s3-open").click()
    expect(page.locator(".aa-s3-panel")).to_be_visible()
    page.locator(".aa-s3-scope button", has_text="This folder").click()
    expect(page.locator(".aa-s3-empty")).to_contain_text("No match in demo-lake")


def _describe(page, words: str) -> None:
    page.fill("#aa-s3-words", words)
    page.press("#aa-s3-words", "Enter")


def test_files_described_in_a_sentence_are_searched_for(page, served):
    _open(page, served, "#/s3/browse?uri=s3://acme-warehouse/orders/")
    page.locator(".aa-s3-describe").click()
    expect(page.locator("#aa-s3-words")).to_be_focused()
    page.locator(".aa-s3-describe-tries button").first.click()
    expect(page.locator(".aa-s3-terms")).to_contain_text("larger than 1.0 GB")
    expect(page.locator("#aa-s3-words")).to_have_value(re.compile("^big csv files"))
    expect(page.locator(".aa-s3-scope button", has_text="Whole bucket")).to_have_attribute("aria-pressed", "true")
    note = page.locator(".aa-s3-described")
    expect(note).to_contain_text("Read big as over 1 GB, nobody has touched in a month as not changed in 30 days.")
    expect(_browser_rows(page)).to_have_count(2, timeout=SEARCH_WAIT)
    expect(_browser_rows(page).last.locator(".aa-s3-where")).to_have_text("orders/")

    page.locator(".aa-s3-describe", has_text="Edit the search").click()
    expect(page.locator("#aa-s3-find")).to_have_value(".csv >1GB older:30d")
    page.locator(".aa-s3-terms button[aria-label*='larger']").click()
    expect(page.locator("#aa-s3-find")).to_have_value(".csv older:30d")
    expect(note).to_have_count(0)


def test_folders_are_described_by_what_they_hold(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/")
    page.locator(".aa-s3-describe").click()
    page.locator(".aa-s3-describe-tries button", has_text="folders with a file changed").click()
    expect(page.locator(".aa-s3-terms")).to_contain_text("holds a file that changed in the last 4 hours")
    row = _browser_rows(page).first
    expect(row.locator(".aa-s3-label")).to_have_text(re.compile("/$"), timeout=SEARCH_WAIT)
    expect(row.locator(".aa-s3-size")).to_have_attribute("title", re.compile(r"\d files?$"))
    expect(row.locator(".aa-s3-size")).to_have_text(re.compile("B$"))
    expect(row.locator(".aa-s3-age")).not_to_be_empty()
    page.locator(".aa-s3-scope button", has_text="Whole bucket").click()
    expect(page.locator(".aa-s3-line")).to_contain_text("in the whole bucket", timeout=SEARCH_WAIT)

    page.locator(".aa-s3-describe", has_text="Edit the search").click()
    expect(page.locator("#aa-s3-find")).to_have_value("has:newer:4h")
    page.fill("#aa-s3-find", "files:>1000000")
    expect(page.locator(".aa-s3-empty")).to_contain_text("Nothing matches", timeout=SEARCH_WAIT)


def test_a_description_says_what_a_search_cant_do(page, served):
    _open(page, served, "#/s3/browse?uri=s3://acme-warehouse/")
    page.locator(".aa-s3-describe").click()
    _describe(page, "CSV files with a channel column, anywhere in the bucket")
    expect(page.locator(".aa-s3-terms")).to_contain_text(".csv files")
    expect(page.locator(".aa-s3-described")).to_contain_text("means opening the files")

    page.locator(".aa-s3-described").get_by_role("button", name="Ask the agent instead").click()
    drawer = page.locator("aside.aa-ask")
    expect(drawer.locator(".aa-ask-body")).to_contain_text("CSV files with a channel column")
    drawer.get_by_role("button", name="Close").click()

    _describe(page, "the 10 largest files")
    expect(page.locator(".aa-s3-described a", has_text="Open the largest files")).to_be_visible()
    expect(page.locator(".aa-s3-terms")).to_have_count(0)
    page.locator(".aa-s3-described a", has_text="Open the largest files").click()
    assert "/s3/largest?uri=s3://acme-warehouse/" in _hash(page)


def test_a_description_without_a_model_says_where_to_pick_one(page, served):
    page.route("**/api/s3/describe", lambda route: route.fulfill(status=409, json={"message": "None is set up."}))
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/")
    page.locator(".aa-s3-describe").click()
    _describe(page, "big files")
    line = page.locator(".aa-s3-described")
    expect(line).to_contain_text("None is set up.")
    expect(line.locator("a")).to_have_attribute("href", "#/agent")
    page.locator(".aa-s3-filters").click()
    page.locator(".aa-s3-filter-panel button", has_text="Over 1 MB").click()
    expect(page.locator("#aa-s3-find")).to_have_value(">1MB")


def test_the_list_of_buckets_has_nothing_to_describe(page, served):
    _open(page, served, "#/s3/browse")
    expect(page.locator("#aa-s3-find")).to_be_visible()
    expect(page.locator(".aa-s3-describe")).to_have_count(0)


def test_a_name_cut_short_shows_whole_while_pointed_at(page, served):
    page.set_viewport_size({"width": 1280, "height": 800})
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/&deep=1")
    expect(page.locator(".aa-s3-line")).to_contain_text("1,123 files")
    page.locator(".aa-s3-info").click()
    page.fill("#aa-s3-find", "part-0000.json")
    row = _browser_rows(page).filter(has_text="part-0000.json.gz").first
    expect(row.locator(".aa-s3-full")).to_have_count(0)
    row.locator(".aa-s3-open").hover()
    expect(row.locator(".aa-s3-full")).to_have_text(re.compile(r"^raw/events/.+/part-0000\.json\.gz$"))
    page.mouse.move(0, 0)
    expect(row.locator(".aa-s3-full")).to_have_count(0)
    page.fill("#aa-s3-find", "")
    short = _browser_rows(page).filter(has_text="archive/").first
    short.locator(".aa-s3-open").hover()
    expect(short.locator(".aa-s3-full")).to_have_count(0)


def test_a_pasted_path_opens_its_folder_with_the_file_beside_it(page, served):
    _open(page, served, "#/s3/browse")
    _type_path(page, "https://s3.console.aws.amazon.com/s3/object/demo-lake?prefix=curated/customers.csv")
    expect(page.locator(".aa-s3 h1")).to_have_text("curated")
    expect(page.locator(".aa-s3-row.aa-on")).to_contain_text("customers.csv")
    _type_path(page, "s3://demo-lake/curated/nope")
    expect(page.locator(".aa-s3-notice")).to_contain_text("no file or folder named 'nope'")
    _type_path(page, "s3://ghost-bucket/")
    expect(page.locator(".aa-s3-problem")).to_contain_text("There's no bucket named 'ghost-bucket'")


def test_a_bucket_found_by_the_search_can_be_browsed(page, served):
    _open(page, served)
    page.locator(".aa-home-tile", has_text="S3").click()
    page.fill("#search", "demo-models")
    page.locator(".aa-look a", has_text="Browse its folders").click()
    expect(page.locator(".aa-s3 h1")).to_have_text("demo-models")
    expect(_browser_rows(page)).to_have_count(1)


PNG_1X1 = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360f8cf000000020001e221bc330000000049454e44ae426082")


def _panel(page: Page):
    return page.locator(".aa-s3-panel")


def test_a_files_preview_is_drawn_in_the_page_from_its_bytes(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/curated/&file=s3://demo-lake/curated/customers.csv")
    table = _panel(page).locator(".aa-pv-table")
    expect(table.locator("th").nth(1)).to_have_text("user_id")
    expect(table.locator("tbody tr").first).to_contain_text("USER#0")
    expect(_panel(page).locator(".aa-pv-said")).to_contain_text("The whole file")
    expect(_panel(page).locator(".aa-s3-panel-tabs button")).to_have_text(["Preview", "Details", "Versions", "Share link"])

    page.evaluate("location.hash = '#/s3/browse?uri=s3://demo-lake/curated/orders/&file=s3://demo-lake/curated/orders/part-00000.parquet'")
    _panel(page).get_by_role("tab", name="Preview", exact=True).click()
    expect(_panel(page).locator(".aa-pv-said")).to_contain_text("rows, 4 columns")
    expect(_panel(page).locator(".aa-pv-table tbody tr").first).to_contain_text("ORDER#000000")

    events_folder = f"s3://demo-lake/raw/events/{sys.modules['demo'].NOW:%Y/%m/%d}/"
    page.evaluate(f"location.hash = '#/s3/browse?uri={events_folder}&file={events_folder}part-0000.json.gz'")
    expect(_panel(page).locator(".aa-pv-said")).to_contain_text("lines")
    expect(_panel(page).locator(".aa-pv-table th").nth(1)).to_have_text("event_id")


def _is_on_top(page: Page, locator) -> bool:
    """
    Whether a click in the middle of what the locator finds would reach it, rather than something drawn over it.
    """
    return locator.evaluate(
        "e => { const r = e.getBoundingClientRect();"
        " return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }")


def test_a_full_screen_preview_lies_over_the_top_bar_and_closes(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/curated/&file=s3://demo-lake/curated/customers.csv")
    _panel(page).locator(".aa-pv-table").wait_for()
    _panel(page).get_by_role("button", name="Full screen").click()

    close = page.get_by_role("button", name="Close full screen")
    expect(close).to_be_visible()
    assert _is_on_top(page, close)
    assert _is_on_top(page, page.locator(".aa-pv-full .aa-pv-name"))

    close.click()
    expect(page.locator(".aa-pv-full")).to_have_count(0)
    expect(_panel(page).get_by_role("button", name="Full screen")).to_be_visible()


def test_a_picture_is_shown_from_its_address_and_a_file_downloads(page, served):
    import boto3
    boto3.client("s3", region_name="us-east-1").put_object(Bucket="demo-scratch", Key="pics/dot.png", Body=PNG_1X1)
    _open(page, served, "#/s3/browse?uri=s3://demo-scratch/pics/&file=s3://demo-scratch/pics/dot.png")
    picture = _panel(page).locator("img.aa-pv-image")
    expect(picture).to_be_visible()
    _wait_until(page, "document.querySelector('img.aa-pv-image').naturalWidth === 1")
    with page.expect_download() as saved:
        _panel(page).get_by_role("link", name="Download", exact=True).click()
    assert saved.value.suggested_filename == "dot.png"
    assert Path(saved.value.path()).read_bytes() == PNG_1X1


def test_a_json_file_on_one_line_folds_copies_and_fills_the_screen(page, served):
    import json

    import boto3
    claim = {"claim_id": "C-1042", "status": "open", "notes": "word " * 80, "parts": [{"sku": "A"}, {"sku": "B"}]}
    boto3.client("s3", region_name="us-east-1").put_object(
        Bucket="demo-scratch", Key="claims/claim_metadata.json", Body=json.dumps(claim).encode())
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    _open(page, served, "#/s3/browse?uri=s3://demo-scratch/claims/&file=s3://demo-scratch/claims/claim_metadata.json")
    tree = _panel(page).locator(".aa-js")
    expect(tree).to_contain_text("claim_id:")
    expect(_panel(page).locator(".aa-pv-table")).to_have_count(0)
    assert tree.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    expect(tree.locator("details[open]")).to_have_count(2)
    _panel(page).locator("button", has_text="Collapse all").click()
    expect(tree.locator("details[open]")).to_have_count(0)
    _panel(page).locator("button", has_text="Expand all").click()
    expect(tree.locator("details[open]")).to_have_count(4)
    _panel(page).locator(".aa-seg button", has_text="Formatted").click()
    expect(_panel(page).locator("pre.aa-pv-text")).to_contain_text('"claim_id": "C-1042"')
    _panel(page).locator("button", has_text="Copy").click()
    expect(_panel(page).locator("button", has_text="Copied")).to_be_visible()
    assert json.loads(page.evaluate("navigator.clipboard.readText()")) == claim
    _panel(page).locator("button", has_text="Full screen").click()
    expect(page.locator(".aa-pv-full")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".aa-pv-full")).to_have_count(0)


def test_a_file_the_page_cant_draw_offers_a_download(page, served):
    import boto3
    boto3.client("s3", region_name="us-east-1").put_object(Bucket="demo-scratch", Key="docs/deck.pptx", Body=b"PK")
    _open(page, served, "#/s3/browse?uri=s3://demo-scratch/docs/&file=s3://demo-scratch/docs/deck.pptx")
    expect(_panel(page).locator(".aa-pv-none")).to_contain_text("can't draw a .pptx file itself")
    expect(_panel(page).locator(".aa-report")).to_have_count(0)


_WORD_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' \
           'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
_WORD_RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def _word_file() -> bytes:
    """
    A small .docx: a heading, a paragraph, a page break and two links, one to a web page and one to javascript:.
    """
    import io
    import zipfile
    link = '<w:hyperlink r:id="{rid}"><w:r><w:t>{text}</w:t></w:r></w:hyperlink>'
    body = ('<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Model card: churn</w:t></w:r></w:p>'
            '<w:p><w:r><w:t>Trained on 12 months of orders. </w:t></w:r>'
            + link.format(rid="rWeb", text="Read the runbook") + ' '
            + link.format(rid="rBad", text="Not a link") + '</w:p>'
            '<w:p><w:r><w:br w:type="page"/></w:r><w:r><w:t>Second page.</w:t></w:r></w:p>')
    parts = {
        "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        "_rels/.rels": f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        f'<Relationship Id="rDoc" Type="{_WORD_RELS}/officeDocument" Target="word/document.xml"/></Relationships>',
        "word/_rels/document.xml.rels": f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/'
        f'relationships"><Relationship Id="rWeb" Type="{_WORD_RELS}/hyperlink" Target="https://example.com/runbook" '
        f'TargetMode="External"/><Relationship Id="rBad" Type="{_WORD_RELS}/hyperlink" Target="javascript:alert(1)" '
        f'TargetMode="External"/></Relationships>',
        "word/document.xml": f"<w:document {_WORD_NS}><w:body>{body}</w:body></w:document>",
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, text in parts.items():
            archive.writestr(name, text)
    return buffer.getvalue()


def test_a_word_file_is_laid_out_as_pages_like_a_pdf(page, served):
    import boto3
    boto3.client("s3", region_name="us-east-1").put_object(Bucket="demo-scratch", Key="docs/model-card.docx",
                                                           Body=_word_file())
    _open(page, served, "#/s3/browse?uri=s3://demo-scratch/docs/&file=s3://demo-scratch/docs/model-card.docx")
    word = _panel(page).locator(".aa-pv-word")
    expect(word.locator("section.aa-docx")).to_have_count(2)
    expect(word).to_contain_text("Model card: churn")
    expect(word).to_contain_text("Second page.")
    expect(_panel(page).locator(".aa-pv-said")).to_contain_text("2 pages. The whole file")
    web = word.locator("a", has_text="Read the runbook")
    expect(web).to_have_attribute("href", "https://example.com/runbook")
    expect(web).to_have_attribute("rel", "noopener noreferrer")
    assert word.locator("a", has_text="Not a link").get_attribute("href") is None
    expect(_panel(page).locator(".aa-report")).to_have_count(0)


def test_picked_lines_download_as_one_zip(page, served):
    import io
    import zipfile
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/curated/")
    rows = page.locator(".aa-s3-rows .aa-s3-row")
    rows.filter(has_text="orders/").locator("input").check()
    rows.filter(has_text="customers.csv").locator("input").check()
    picks = page.locator(".aa-s3-picks")
    expect(picks).to_contain_text("2 lines picked")
    expect(picks).to_contain_text("5 files")
    expect(picks).to_contain_text("as curated.zip")
    with page.expect_request("**/api/s3/zip") as sent, page.expect_download() as saved:
        picks.locator("button", has_text="Download .zip").click()
    assert sent.value.header_value("origin") == served
    assert saved.value.suggested_filename == "curated.zip"
    names = zipfile.ZipFile(io.BytesIO(Path(saved.value.path()).read_bytes())).namelist()
    assert sorted(names) == ["customers.csv"] + [f"orders/part-0000{i}.parquet" for i in range(4)]
    picks.locator("button", has_text="Clear").click()
    expect(page.locator(".aa-s3-picks")).to_have_count(0)


def test_the_open_folder_downloads_as_one_zip(page, served):
    import io
    import zipfile
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/curated/")
    with page.expect_download() as saved:
        page.locator(".aa-s3-more > button").click()
        page.locator(".aa-s3-menu button", has_text="Download .zip").click()
    assert saved.value.suggested_filename == "curated.zip"
    names = zipfile.ZipFile(io.BytesIO(Path(saved.value.path()).read_bytes())).namelist()
    assert "customers.csv" in names and "orders/part-00000.parquet" in names
    expect(page.locator(".aa-s3-zip-said")).to_contain_text("as curated.zip")

    _open(page, served, "#/s3/browse?uri=s3://demo-lake/nothing-here/")
    page.locator(".aa-s3-info").click()
    page.locator(".aa-fp button", has_text="Download .zip").click()
    expect(page.locator(".aa-fz.aa-bad")).to_contain_text("There are no files")


def test_the_folder_says_where_its_space_goes_and_what_changed_since_the_last_visit(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/&deep=1")
    page.locator(".aa-s3-info").click()
    folder = page.locator(".aa-fp")
    expect(folder.locator(".aa-tm-link", has_text="logs/")).to_have_attribute(
        "href", "#/s3/browse?uri=s3%3A%2F%2Fdemo-lake%2Flogs%2F&deep=1")
    expect(folder).to_contain_text("The first visit here in this browser")

    page.goto(f"{served}/?token={TOKEN}#/s3/browse?uri=s3://demo-lake/curated/")
    expect(page.locator(".aa-fp")).to_contain_text("The first visit here")
    two_hours_ago = "Date.now() - 2 * 3600 * 1000"
    page.evaluate(f"""() => {{
        const look = {{at: {two_hours_ago}, files: {{"curated/_SUCCESS": [0, 0]}}}};
        localStorage.setItem("aa-s3-look:s3://demo-lake/curated/", JSON.stringify({{before: null, latest: look}}));
    }}""")
    page.reload()
    changed = page.locator(".aa-fp-changed")
    expect(changed).to_contain_text("Since 2 h ago: 1 new, 0 gone, 1 changed")
    expect(page.locator(".aa-s3-row.aa-new")).to_contain_text("customers.csv")


KB_QUESTION = "question=How+long+do+refunds+take%3F&kb=support-docs&run=1"


def test_a_knowledge_bases_answer_is_drawn_by_the_page_with_its_citations(page, served):
    _open(page, served, f"#/bedrock_kb/ask?{KB_QUESTION}")
    answer = page.locator(".aa-bk-answer")
    expect(answer).to_contain_text("Refunds are issued within 5-7 business days")
    expect(answer.locator(".aa-md-mark")).to_have_text(["[1]", "[2]"])
    expect(page.locator(".aa-b-table a.aa-b-link").first).to_have_text("refund-policy.pdf")
    expect(page.locator(".aa-b-html")).to_have_count(0)


def test_a_search_draws_its_passages_with_the_questions_words_marked(page, served):
    _open(page, served, f"#/bedrock_kb/search?{KB_QUESTION}")
    passage = page.locator(".aa-bk-passage").first
    expect(passage.locator(".aa-bk-rank")).to_have_text("#1")
    expect(passage.locator("mark").first).to_have_text(re.compile("refund", re.IGNORECASE))
    expect(page.locator(".aa-b-html")).to_have_count(0)


def test_chat_code_comes_in_colour_and_copies_as_written(page, served):
    _open(page, served, "#/bedrock_chat/code?run=1")
    code = page.locator(".aa-bk-code").first
    expect(code.locator(".aa-tok-pf").first).to_be_visible()
    expect(code.locator(".aa-copy")).to_be_visible()
    expect(page.locator(".aa-b-html")).to_have_count(0)


def test_the_chat_streams_an_answer_follows_up_keeps_its_settings_and_comes_back_after_a_reload(page, served):
    _open(page, served, "#/bedrock_kb/chat")
    expect(page.get_by_role("button", name="Knowledge base")).to_contain_text("support-docs")
    expect(page.get_by_role("button", name="Model")).to_contain_text("Claude Haiku 4.5")
    box = page.get_by_label("Your question")
    box.fill("How do refunds work?")
    box.press("Enter")
    expect(page.get_by_role("button", name="Stop", exact=True)).to_be_visible()
    answer = page.locator(".aa-chat-answer .aa-bk-answer").first
    expect(answer).to_contain_text("Refunds are issued")
    expect(answer.locator(".aa-md-mark").first).to_have_text("1")
    expect(answer.locator(".aa-md-cited").first).to_be_visible()
    expect(page.locator(".aa-chat-answer .aa-b-html")).to_have_count(0)
    expect(page.locator(".aa-chat-facts").first).to_contain_text("grounded")
    expect(page.locator(".aa-chat-source").first).to_contain_text(".pdf")
    expect(page.locator(".aa-chat-rest")).to_have_count(0)
    expect(page.locator(".aa-chat-answer table")).to_have_count(0)
    box.fill("And for gift cards?")
    page.get_by_role("button", name="Ask", exact=True).click()
    expect(page.locator(".aa-chat-facts")).to_have_count(2)
    page.reload()
    expect(page.locator(".aa-chat-question")).to_have_count(2)
    settings = page.get_by_role("button", name=re.compile("^Settings"))
    settings.click()
    expect(page.get_by_role("spinbutton", name="Passages")).to_have_value("5")
    page.locator(".aa-setting-common .aa-chip", has_text="Temperature").click()
    page.get_by_label("Find a setting").fill("latency")
    page.get_by_label("Find a setting").press("Enter")
    expect(page.locator(".aa-setting-head label")).to_have_text(["Passages", "Temperature", "Latency"])
    page.reload()
    expect(settings).to_have_attribute("aria-label", "Settings, 3 in use")
    settings.click()
    expect(page.locator(".aa-setting-head label")).to_have_text(["Passages", "Temperature", "Latency"])
    page.get_by_role("button", name="Stop sending Latency").click()
    page.get_by_role("button", name="Reset").click()
    expect(page.locator(".aa-setting-head label")).to_have_text(["Passages"])
    page.keyboard.press("Escape")
    expect(page.locator(".aa-setting-head")).to_have_count(0)
    page.get_by_role("button", name="New chat").click()
    expect(page.locator(".aa-chat-question")).to_have_count(0)
    expect(page.locator(".aa-chat-empty h1")).to_have_text("Ask support-docs a question")


def test_a_knowledge_bases_chat_asks_only_the_files_picked(page, served):
    _open(page, served, "#/bedrock_kb/@kb/support-docs?tab=chat")
    page.get_by_role("button", name="Files: All files").click()
    panel = page.get_by_role("dialog", name="Files to look in")
    expect(panel.get_by_role("checkbox").nth(1)).to_be_visible()
    panel.get_by_role("textbox").fill("refund")
    expect(panel.get_by_role("checkbox")).to_have_count(1)
    panel.get_by_role("checkbox").check()
    expect(panel).to_contain_text("Questions look only in refund-policy.pdf")
    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)
    box = page.get_by_label("Your question")
    box.fill("How do refunds work?")
    box.press("Enter")
    expect(page.locator(".aa-chat-facts").first).to_contain_text("only refund-policy.pdf")
    for source in page.locator(".aa-chat-source").all():
        expect(source).to_contain_text("refund-policy.pdf")
    page.reload()
    page.get_by_role("button", name="Files: refund-policy.pdf").click()
    panel.get_by_role("button", name="All files").click()
    expect(page.get_by_role("button", name="Files: All files")).to_be_visible()


def test_the_history_jumps_to_a_question_and_downloads_the_chat(page, served, tmp_path):
    _open(page, served, "#/bedrock_kb/chat")
    toggle = page.get_by_role("button", name="History", exact=True)
    expect(toggle).to_have_count(0)
    box = page.get_by_label("Your question")
    box.fill("How do refunds work?")
    box.press("Enter")
    page.get_by_role("button", name="All passages found").click(timeout=20_000)
    expect(page.locator(".aa-chat-facts")).to_have_count(2)
    toggle.click()
    panel = page.get_by_role("dialog", name="History")
    expect(panel.locator(".aa-chat-outline")).to_have_count(2)
    panel.locator(".aa-chat-outline").first.click()
    expect(page.locator(".aa-chat-question").first).to_be_in_viewport()
    expect(panel).to_have_count(0)

    toggle.click()
    with page.expect_download() as waiting:
        panel.get_by_role("button", name="Markdown").click()
    waiting.value.save_as(tmp_path / "chat.md")
    saved = (tmp_path / "chat.md").read_text(encoding="utf-8")
    assert waiting.value.suggested_filename.startswith("support-docs-chat-")
    assert "> How do refunds work?" in saved and "Refunds are issued" in saved and "[1] refund-policy.pdf" in saved
    with page.expect_download() as waiting:
        panel.get_by_role("button", name="JSON").click()
    waiting.value.save_as(tmp_path / "chat.json")
    turns = json.loads((tmp_path / "chat.json").read_text(encoding="utf-8"))["turns"]
    assert [turn["kind"] for turn in turns] == ["answer", "search"]
    assert all(source["text"] for source in turns[1]["sources"])

    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)


def test_a_citation_opens_its_passage_beside_the_answer_and_an_old_chat_can_be_picked_up_again(page, served):
    _open(page, served, "#/bedrock_kb/chat")
    box = page.get_by_label("Your question")
    box.fill("How do refunds work?")
    box.press("Enter")
    marks = page.locator(".aa-chat-answer .aa-md-mark")
    marks.nth(1).click(timeout=20_000)
    panel = page.get_by_role("complementary", name="Sources")
    picked = panel.locator(".aa-chat-passage.aa-on")
    expect(picked).to_contain_text("warranty.pdf")
    expect(picked.locator("mark").first).to_be_visible()
    expect(page.locator(".aa-chat-source.aa-on")).to_contain_text("warranty.pdf")
    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)
    page.get_by_role("button", name="All passages found").click()
    expect(page.locator(".aa-chat-question")).to_have_count(2)
    expect(page.locator(".aa-chat-answer").last).to_contain_text("5 passages, best first")
    page.get_by_role("button", name="New chat").click()
    page.get_by_role("button", name="History").click()
    earlier = page.locator(".aa-chat-earlier").first
    expect(earlier).to_contain_text("How do refunds work?")
    expect(earlier).to_contain_text("2 questions")
    earlier.click()
    expect(page.locator(".aa-chat-question")).to_have_count(2)
    box.press("ArrowUp")
    expect(box).to_have_value("How do refunds work?")


def test_a_source_opens_its_document_beside_the_answer_at_the_passage(page, served):
    _open(page, served, "#/bedrock_kb/chat")
    box = page.get_by_label("Your question")
    box.fill("How do refunds work?")
    box.press("Enter")
    page.locator(".aa-chat-source").first.click(timeout=20_000)
    page.get_by_role("button", name="See it in the document").first.click()
    panel = page.get_by_role("complementary", name="Document")
    expect(panel.locator(".aa-chat-document-where")).to_contain_text("page 3")
    expect(panel.locator("iframe")).to_have_attribute("src", re.compile(r"refund-policy\.pdf.*#page=3&"))
    page.locator(".aa-chat-answer .aa-md-mark").nth(1).click()
    expect(panel.locator("h3")).to_contain_text("warranty.pdf")
    expect(panel.locator("iframe")).to_have_attribute("src", re.compile(r"warranty\.pdf.*#page=6&"))

    box.fill("What does error E1234 mean?")
    box.press("Enter")
    page.locator(".aa-chat-turn").nth(1).locator(".aa-chat-source").nth(1).click(timeout=20_000)
    expect(panel.locator(".aa-chat-document-where")).to_have_text("The passage is marked in the file.")
    marked = "() => [...CSS.highlights.get('aa-passage')].map((range) => range.toString()).join()"
    assert page.evaluate(marked).startswith("Error E1234 means the card issuer declined")
    panel.get_by_role("button", name="Full screen").click()
    assert page.locator(".aa-pv-full").bounding_box()["width"] == page.viewport_size["width"]
    page.keyboard.press("Escape")
    expect(page.locator(".aa-pv-full")).to_have_count(0)
    expect(panel).to_be_visible()
    panel.get_by_role("button", name="All passages").click()
    expect(page.get_by_role("complementary", name="Sources").locator(".aa-chat-passage")).to_have_count(2)


def test_a_document_that_cant_be_read_says_why_and_can_be_tried_again(page, served):
    _open(page, served, "#/bedrock_kb/chat")
    box = page.get_by_label("Your question")
    box.fill("How do refunds work?")
    box.press("Enter")
    page.locator(".aa-chat-source").first.click(timeout=20_000)
    page.route("**/api/s3/object?*", lambda route: route.fulfill(
        status=403, content_type="application/json", body='{"message": "Your AWS role can\'t read it"}'))
    page.get_by_role("button", name="See it in the document").first.click()
    panel = page.get_by_role("complementary", name="Document")
    expect(panel.locator(".aa-chat-problem")).to_contain_text("Couldn't open the file. Your AWS role can't read it")
    expect(panel.locator("iframe")).to_have_count(0)
    page.unroute("**/api/s3/object?*")
    panel.get_by_role("button", name="Try again").click()
    expect(panel.locator("iframe")).to_have_count(1)


def test_a_question_that_fails_keeps_its_words_and_can_be_asked_again(page, served):
    _open(page, served, "#/bedrock_kb/chat")
    expect(page.locator(".aa-chat-empty h1")).to_have_text("Ask support-docs a question")
    page.route("**/api/bedrock_chat/ask", lambda route: route.fulfill(
        status=400, content_type="application/json", body='{"message": "Check the settings: n is too large"}'))
    page.get_by_role("button", name="What do these documents cover?").click()
    expect(page.locator(".aa-chat-problem")).to_contain_text("Check the settings: n is too large")
    expect(page.locator(".aa-chat-question")).to_have_text("What do these documents cover?")
    page.unroute("**/api/bedrock_chat/ask")
    page.get_by_role("button", name="Try again").click()
    expect(page.locator(".aa-chat-answer .aa-bk-answer")).to_be_visible(timeout=20_000)
    expect(page.locator(".aa-chat-problem")).to_have_count(0)


def test_the_knowledge_base_picker_searches_by_name_or_id_and_works_from_the_keyboard(page, served):
    _open(page, served, "#/bedrock_kb/chat")
    field = page.get_by_role("button", name="Knowledge base")
    expect(field).to_have_attribute("title", re.compile("K7QJ2M4XNA"))
    field.click()
    search = page.get_by_label("Search knowledge bases by name or ID")
    expect(search).to_be_focused()
    options = page.get_by_role("listbox", name="Knowledge base", exact=True).get_by_role("option")
    expect(options).to_have_count(4)
    expect(page.locator(".aa-pick-line.aa-picked")).to_contain_text("support-docs")
    expect(options.filter(has_text="legacy-faq")).to_contain_text("failed")
    search.fill("hr8")
    expect(options).to_have_count(1)
    expect(options.first).to_contain_text("hr-policies")
    search.fill("sales")
    search.press("Enter")
    expect(options).to_have_count(0)
    expect(field).to_contain_text("sales-playbooks")
    expect(field).to_be_focused()
    field.press("ArrowDown")
    search.fill("nothing like it")
    expect(page.locator(".aa-pick-nothing")).to_contain_text("No knowledge base matches")
    search.fill("")
    search.press("ArrowDown")
    search.press("Escape")
    expect(options).to_have_count(0)
    expect(field).to_contain_text("sales-playbooks")
    field.click()
    page.locator(".aa-chat-empty h1").click(position={"x": 5, "y": 5}, force=True)
    expect(options).to_have_count(0)
    field.click()
    page.get_by_role("option", name=re.compile("support-docs")).click()
    expect(field).to_contain_text("support-docs")


def test_escape_closes_a_popup_of_the_question_box_before_the_sources(page, served):
    _open(page, served, "#/bedrock_kb/chat")
    box = page.get_by_label("Your question")
    box.fill("How do refunds work?")
    box.press("Enter")
    page.locator(".aa-chat-answer .aa-md-mark").first.click(timeout=20_000)
    sources = page.get_by_role("complementary", name="Sources")
    mode = page.get_by_role("button", name="What comes back")
    mode.click()
    expect(page.get_by_role("menuitemradio", name=re.compile("^Answer"))).to_be_focused()
    page.keyboard.press("Escape")
    expect(page.get_by_role("menu")).to_have_count(0)
    expect(sources).to_be_visible()
    page.keyboard.press("Escape")
    expect(sources).to_have_count(0)
    mode.click()
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    expect(mode).to_contain_text("Search only")
    expect(page.get_by_role("button", name="Search", exact=True)).to_be_visible()


def test_bedrock_is_one_service_with_its_pages_as_tabs(page, served):
    _open(page, served, "#/bedrock_chat")
    expect(page.locator(".aa-chat-empty h1")).to_be_visible()
    assert _hash(page) == "#/bedrock_kb/chat"
    expect(page.locator("#side a[title='Bedrock']")).to_have_count(1)
    expect(page.locator("#side a.aa-on")).to_have_attribute("title", "Bedrock")
    tabs = page.get_by_role("navigation", name="Bedrock's pages")
    expect(tabs.get_by_role("link")).to_have_text(["Knowledge bases", "Connections", "Chat", "Test", "Models"])
    tabs.get_by_role("link", name="Models").click()
    expect(page.get_by_placeholder("Search a name, ID, company or profile…")).to_be_visible(timeout=20_000)
    tabs.get_by_role("link", name="Test").click()
    page.get_by_role("link", name=re.compile("^Ask test questions")).click()
    assert _hash(page) == "#/bedrock_chat/ask_all"
    expect(tabs.locator("[aria-current=page]")).to_have_text("Test")
    expect(page.locator(".aa-bar-row button[type=submit]")).to_have_text("Run")
    expect(page.locator("#side a.aa-on")).to_have_attribute("title", "Bedrock")


def test_an_old_models_link_opens_the_models_page_with_its_search(page, served):
    _open(page, served, "#/bedrock_chat/models?match=nova")
    expect(page.get_by_placeholder("Search a name, ID, company or profile…")).to_have_value("nova", timeout=20_000)
    assert _hash(page) == "#/bedrock_kb/models?q=nova"


def test_the_function_list_fills_in_step_by_step_sorts_filters_and_opens_a_function(page, served):
    _open(page, served, "#/lambda_functions/list")
    rows = page.locator(".aa-fl-row")
    expect(page.locator(".aa-fl-line")).to_contain_text("worth a look", timeout=20_000)
    expect(rows.first).to_be_visible()
    first = rows.first.locator(".aa-fl-name a").inner_text()
    expect(rows.first.locator(".aa-fl-status")).to_have_class(re.compile(r"aa-tone-(bad|warn|idle)"))
    page.get_by_role("button", name=re.compile(r"^Healthy")).click()
    expect(rows.locator(".aa-fl-status")).to_have_text(["Healthy"] * rows.count())
    page.get_by_role("button", name=re.compile(r"^All")).click()
    page.get_by_role("button", name=re.compile(r"^Function")).click()
    names = rows.locator(".aa-fl-name a").all_inner_texts()
    assert names == sorted(names)
    page.get_by_label("Search the functions").fill(first)
    expect(rows).to_have_count(1)
    rows.first.locator(".aa-fl-open").click()
    panel = page.locator(".aa-fl-panel")
    expect(panel.locator("h2")).to_have_text(first)
    expect(panel.locator(".aa-fl-facts dt")).to_have_count(6)
    expect(panel.locator(".aa-fl-fixes")).to_have_count(0)
    panel.get_by_role("button", name="Analyze").click()
    expect(panel.locator(".aa-fl-fixes h3")).to_contain_text("worth fixing", timeout=20_000)
    expect(panel.locator(".aa-fl-fixes li").first).to_be_visible()
    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)
    rows.first.locator(".aa-fl-name a").click()
    assert _hash(page) == f"#/lambda_functions/@function/{first}"


def test_the_region_picker_finds_a_region_by_city_and_by_a_pasted_arn(page, served):
    _open(page, served, "#/lambda_functions/list")
    field = page.locator("#aa-fl-region")
    expect(field).to_contain_text("N. Virginia")
    field.click()
    search = page.get_by_label("Search regions by city, country or code")
    search.fill("tokyo")
    expect(page.locator(".aa-rp-line.aa-marked")).to_contain_text("ap-northeast-1")
    search.press("Enter")
    assert _hash(page) == "#/lambda_functions/list?region=ap-northeast-1"
    expect(field).to_contain_text("Tokyo")
    field.click()
    search.fill("arn:aws:lambda:eu-west-1:123456789012:function:etl")
    expect(page.locator(".aa-rp-said")).to_contain_text("eu-west-1")
    search.press("Enter")
    assert _hash(page) == "#/lambda_functions/list?region=eu-west-1"
    field.click()
    page.keyboard.press("Escape")
    expect(page.locator(".aa-rp-pop")).to_have_count(0)


def test_a_functions_overview_shows_its_verdict_fixes_and_wiring(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("since it was changed", timeout=20_000)
    expect(page.locator(".aa-ov-stat", has_text="Failed")).to_be_visible()
    expect(page.locator(".aa-ov-fix").first).to_be_visible()
    clash = page.locator(".aa-ov-node.aa-tone-bad")
    expect(clash).to_contain_text("orders-queue")
    expect(page.locator(".aa-ov-bar")).to_have_count(30)
    queue_fix = page.locator(".aa-ov-fix", has_text="Messages from orders-queue")
    queue_fix.locator(".aa-ov-fix-face").click()
    expect(queue_fix).to_contain_text("aws sqs set-queue-attributes")
    page.locator(".aa-ov-verdict a", has_text="Errors by cause").click()
    assert _hash(page).startswith("#/lambda_functions/@function/orders-etl?tab=errors")


def test_the_performance_tab_narrows_to_a_dragged_stretch_and_opens_a_run(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=performance")
    chart = page.locator(".aa-runs-chart")
    expect(chart.locator(".recharts-surface")).to_be_visible(timeout=20_000)
    expect(page.locator(".aa-ov-verdict")).to_contain_text("Typical run")
    expect(page.locator(".aa-ov-stat", has_text="Hit the timeout")).to_contain_text("3")
    expect(chart).to_contain_text("hung until the 60 s timeout")
    stretch = page.locator(".aa-pf-stretch")
    expect(stretch).to_contain_text("The whole 24 hours")
    box = chart.bounding_box()
    page.mouse.move(box["x"] + box["width"] * 0.3, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] * 0.7, box["y"] + box["height"] / 2, steps=8)
    page.mouse.up()
    expect(stretch).to_contain_text("From ")
    stretch.get_by_role("button", name="Whole window").click()
    expect(stretch).to_contain_text("The whole 24 hours")
    page.locator(".aa-runs-warm path, .aa-runs-warm .recharts-symbols").first.click(force=True)
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Logs")
    assert "request=" in _hash(page)


@pytest.fixture
def no_calls(served) -> Iterator[None]:
    """
    The calls other tests made to orders-etl and report-api are forgotten first, since the server keeps them, and what
    the bell says about this one's after it.
    """
    headers = {"X-AWS-Analyzer-Token": TOKEN}
    for name in ("orders-etl", "report-api"):
        httpx.delete(f"{served}/api/lambda_functions/functions/{name}/invoke/calls", headers=headers)
    yield
    httpx.delete(f"{served}/api/notifications", headers=headers)


def test_the_invoke_tab_runs_the_event_and_draws_how_the_call_went(page, served, no_calls):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=invoke")
    expect(page.locator(".aa-iv-event", has_text="SQS message")).to_be_visible(timeout=20_000)
    editor = page.locator(".aa-iv-editor .cm-content")
    editor.fill("{order_id: ")
    expect(page.locator(".aa-iv-check")).to_contain_text("Not JSON yet")
    expect(page.locator(".aa-iv-go")).to_be_disabled()
    editor.fill('{"order_id": 42}')
    expect(editor.locator(".tok-propertyName")).to_have_text('"order_id"')
    expect(editor.locator(".tok-number")).to_have_text("42")
    page.locator(".aa-iv-go").click()
    expect(page.locator(".aa-ov-verdict")).to_contain_text("Failed with KeyError: 'customer_id'", timeout=20_000)
    expect(page.locator(".aa-ov-verdict")).to_contain_text("Line 22 of etl.py")
    expect(page.locator(".aa-iv-log .aa-log-lv-error")).to_be_visible()
    expect(page.locator(".aa-iv-command")).to_contain_text("aws lambda invoke \\ --function-name orders-etl")
    expect(page.locator(".aa-iv-board .aa-iv-row")).to_have_count(1)
    page.locator(".aa-ov-verdict").get_by_role("link", name="in Logs").click()
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Logs")
    assert "request=" in _hash(page)


def test_several_inputs_run_side_by_side_and_each_call_keeps_what_it_was_sent(page, served, no_calls, held_invoke):
    _open(page, served, "#/lambda_functions/@function/report-api?tab=invoke")
    editor = page.locator(".aa-iv-editor .cm-content")
    tabs = page.locator(".aa-iv-input")
    expect(editor).to_be_visible(timeout=20_000)
    editor.fill('{"customer_id": "c-1"}')
    page.locator(".aa-iv-rename").click()
    page.locator(".aa-iv-name").fill("Order 42")
    page.locator(".aa-iv-name").press("Enter")
    page.locator(".aa-iv-new").click()
    editor.fill('{"order_id": 43}')
    page.locator(".aa-iv-rename").click()
    page.locator(".aa-iv-name").fill("No customer")
    page.locator(".aa-iv-name").press("Enter")
    expect(tabs).to_have_text([re.compile("Order 42"), re.compile("No customer")])

    page.get_by_role("button", name="Invoke all 2 inputs").dblclick()
    monitor = page.locator(".aa-iv-monitor")
    expect(monitor.locator("h2")).to_have_text("2 running")
    expect(page.locator(".aa-iv-together")).to_have_attribute("aria-pressed", "true")
    expect(page.locator(".aa-iv-go")).to_be_enabled()
    editor.fill('{"order_id": 44}')

    held_invoke.set()
    expect(monitor.locator("h2")).to_have_text("1 of 2 calls failed", timeout=20_000)
    expect(monitor).to_contain_text("No customer: Failed with KeyError: 'customer_id'")
    whose = page.locator(".aa-iv-stream .aa-iv-whose")
    expect(whose.filter(has_text="Order 42").first).to_be_visible()
    whose.filter(has_text="No customer").first.click()
    expect(page.locator(".aa-iv-log .aa-log-lv-error")).to_be_visible()
    expect(page.locator(".aa-ov-verdict")).to_contain_text("KeyError")
    monitor.get_by_role("button", name="Input", exact=True).click()
    expect(page.locator(".aa-iv-sent")).to_contain_text("43")
    page.locator(".aa-iv-edit").click()
    expect(tabs).to_have_count(3)
    expect(editor).to_contain_text("43")

    page.reload()
    expect(tabs).to_have_count(3, timeout=20_000)
    expect(monitor.locator("h2")).to_have_text("1 of 2 calls failed")
    page.locator(".aa-iv-clear").click()
    expect(monitor).to_have_count(0)


def test_start_again_opens_the_start_tab_with_its_input_and_follows_the_new_execution(page, served):
    _open(page, served, "#/stepfunctions/@machine/order-pipeline?tab=executions&execution=ord-5d21")
    page.locator(".aa-sfn-inspector .aa-sfn-again").click()
    editor = page.locator(".aa-sfn-start-input .cm-content")
    expect(editor).to_contain_text(re.compile('"order_id": "88219"'), timeout=20_000)
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Start")
    go = page.locator(".aa-sfn-start-go")
    editor.fill("{order_id: ")
    expect(go).to_be_disabled()
    editor.fill('{"order_id": "42"}')
    page.locator(".aa-sfn-start-name").fill("ord again")
    expect(go).to_be_disabled()
    page.locator(".aa-sfn-start-name").fill("ord-again")
    expect(page.locator(".aa-sfn-started")).to_have_count(0)
    go.dblclick()
    expect(page.locator(".aa-sfn-started")).to_contain_text("ord-again")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("Succeeded", timeout=20_000)
    expect(page.locator(".aa-note, .aa-b-warn")).to_have_count(0)
    page.locator(".aa-pagetabs a", has_text="Executions").click()
    expect(page.locator(".aa-sfn-exec", has_text="ord-again")).to_have_count(1)


def test_a_steps_function_is_run_again_with_the_event_it_sent(page, served, no_calls):
    _open(page, served, "#/stepfunctions/@execution/ord-7f3a?machine=order-pipeline&step=4")
    page.locator(".aa-sfn-step .aa-sfn-invoke-again").click()
    editor = page.locator(".aa-iv-editor .cm-content")
    expect(editor).to_contain_text('"order_id": "88219"', timeout=20_000)
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Invoke")
    origin = page.locator(".aa-iv-origin")
    expect(origin).to_contain_text("The event LoadOrders sent in ord-7f3a")
    go, compared = page.locator(".aa-iv-go"), page.locator(".aa-iv-then-now")
    expect(go).to_be_enabled(timeout=20_000)
    expect(page.locator(".aa-iv-monitor, .aa-ov-verdict")).to_have_count(0)
    go.click()
    expect(compared).to_contain_text("It fails again, with the same error", timeout=20_000)
    editor.fill('{"customer_id": "C-4471"}')
    expect(origin).to_contain_text("edited")
    go.click()
    expect(compared).to_contain_text("It works with your edits", timeout=20_000)
    origin.get_by_role("button", name="Put it back").click()
    expect(editor).to_contain_text('"order_id": "88219"')
    compared.get_by_role("link", name="Start ord-7f3a again").click()
    expect(page.locator(".aa-sfn-start-input .cm-content")).to_contain_text('"order_id": "88219"', timeout=20_000)


def test_a_call_you_may_not_make_is_stopped_before_it_runs(page, served, monkeypatch):
    refusal = ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no identity-based policy allows it"}},
                          "Invoke")
    asked = []

    def refuse(self, fn, payload, *, qualifier, dry_run):
        asked.append(dry_run)
        raise refusal

    monkeypatch.setattr(LambdaAnalyzer, "_sent", refuse)
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=invoke")
    check = page.locator(".aa-job-check")
    expect(check).to_contain_text("lambda:InvokeFunction", timeout=20_000)
    expect(page.locator(".aa-iv-go")).to_be_disabled()
    assert asked == [True]
    monkeypatch.undo()
    check.get_by_role("button", name="Check again").click()
    expect(page.locator(".aa-iv-go")).to_be_enabled(timeout=20_000)


@pytest.fixture
def forgotten_news(served) -> Iterator[None]:
    """
    What the bell kept is forgotten after the test, so the next one finds it empty.
    """
    yield
    httpx.delete(f"{served}/api/notifications", headers={"X-AWS-Analyzer-Token": TOKEN})


def test_an_execution_whose_role_lacks_a_call_is_stopped_and_can_be_tried_anyway(page, served, monkeypatch, forgotten_news):
    core = SERVED_VIEWS["stepfunctions"].core

    def simulate(principal: str, actions: list[str], resource: str) -> dict[str, PolicyAnswer]:
        is_missing = principal.endswith("sfn-order-pipeline") and resource.endswith(":validate-order")
        return {action: PolicyAnswer(MISSING, NOTHING_ALLOWS) if is_missing else PolicyAnswer(ALLOWED)
                for action in actions}

    monkeypatch.setattr(core, "_simulate", simulate)
    _open(page, served, "#/stepfunctions/@machine/order-pipeline?tab=start")
    check = page.locator(".aa-job-check")
    expect(check).to_contain_text("the role sfn-order-pipeline is missing 1 of", timeout=20_000)
    expect(page.locator(".aa-sfn-start-go")).to_be_disabled()
    page.locator(".aa-sfn-start-name").fill("ord-anyway")
    page.locator(".aa-try-anyway").click()
    expect(page.locator(".aa-sfn-started")).to_contain_text("ord-anyway", timeout=20_000)
    expect(page.locator(".aa-ov-verdict")).to_contain_text("Succeeded", timeout=20_000)


@pytest.fixture
def moving_order(served) -> Iterator[Callable[[], None]]:
    """
    An execution of order-pipeline, ord-moving, that runs until the function given is called, then has succeeded.
    """
    states = SERVED_VIEWS["stepfunctions"].core._clients["stepfunctions"]
    arn = states._start_execution(fake_stepfunctions.machine_arn("order-pipeline"), name="ord-moving")["executionArn"]
    ended = states.finishing[arn][1]
    states.finishing[arn] = (float("inf"), ended)

    def finish() -> None:
        states.finishing[arn] = (0.0, ended)
        states._finish_due()

    yield finish
    states.finishing.pop(arn, None)
    states.runs[:] = [run for run in states.runs if run.arn != arn]


def test_read_again_reads_every_part_of_a_state_machine_and_it_stays_read(page, served, moving_order):
    _open(page, served, "#/stepfunctions/@machine/order-pipeline?tab=executions&days=5&execution=ord-moving")
    listed = page.locator(".aa-sfn-exec", has_text="ord-moving")
    opened = page.locator(".aa-sfn-inspector")
    expect(listed).to_contain_text("running", ignore_case=True, timeout=20_000)
    expect(opened).to_contain_text("running", ignore_case=True)
    moving_order()
    page.get_by_role("button", name="Read again").click()
    expect(listed).to_contain_text("succeeded", ignore_case=True, timeout=20_000)
    expect(opened).to_contain_text("Succeeded")

    page.locator(".aa-pagetabs a", has_text="Overview").click()
    recent = page.locator(".aa-ov-columns a", has_text="ord-moving")
    expect(recent).to_have_attribute("title", "succeeded", timeout=20_000)
    page.goto(f"{served}/#/stepfunctions/machines")
    expect(recent).to_have_count(0)
    page.goto(f"{served}/#/stepfunctions/@machine/order-pipeline?tab=executions&days=5&execution=ord-moving")
    expect(listed).to_contain_text("succeeded", ignore_case=True, timeout=20_000)


def test_the_list_catches_up_with_an_execution_that_ended_before_it_was_opened(page, served, moving_order):
    _open(page, served, "#/stepfunctions/@machine/order-pipeline?tab=executions&days=6&execution=ord-7f3a")
    listed = page.locator(".aa-sfn-exec", has_text="ord-moving")
    expect(listed).to_contain_text("running", ignore_case=True, timeout=20_000)
    expect(page.locator(".aa-sfn-inspector")).to_contain_text("ord-7f3a")
    moving_order()
    listed.click()
    expect(page.locator(".aa-sfn-inspector")).to_contain_text("Succeeded", timeout=20_000)
    expect(listed).to_contain_text("succeeded", ignore_case=True, timeout=20_000)


def test_a_sync_whose_role_cant_read_the_bucket_never_starts(page, served):
    _open(page, served, "#/bedrock_kb/@kb/legacy-faq?tab=syncs")
    page.locator(".aa-kb-sync-go").click(timeout=20_000)
    refused = page.locator(".aa-kb-sync-refused")
    expect(refused).to_contain_text("Sync not started", timeout=20_000)
    expect(refused).to_contain_text("s3:GetObject")
    expect(refused.locator(".aa-try-anyway")).to_be_visible()
    expect(page.locator(".aa-bell-going")).to_have_count(0)


def test_the_invoke_tab_takes_its_event_from_a_json_file(page, served, tmp_path):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=invoke")
    expect(page.locator(".aa-iv-event", has_text="SQS message")).to_be_visible(timeout=20_000)
    event_file = tmp_path / "order.json"
    event_file.write_text('\ufeff{"order_id": 7, "customer_id": "c-1"}', encoding="utf-8")
    page.locator(".aa-iv input[type=file]").set_input_files(str(event_file))
    expect(page.locator(".aa-iv-editor .cm-content")).to_have_text('{"order_id": 7, "customer_id": "c-1"}')
    expect(page.locator(".aa-iv-check")).to_contain_text("from order.json")
    expect(page.locator(".aa-iv-go")).to_be_enabled()
    broken = tmp_path / "broken.json"
    broken.write_text("{order_id: ", encoding="utf-8")
    page.locator(".aa-iv input[type=file]").set_input_files(str(broken))
    expect(page.locator(".aa-iv-check")).to_contain_text("broken.json: Not JSON yet")
    expect(page.locator(".aa-iv-go")).to_be_disabled()


def test_the_cost_tab_works_out_its_cost_and_another_memory_size(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=cost")
    expect(page.locator(".aa-cost-table tbody tr")).to_have_count(4, timeout=20_000)
    expect(page.locator(".aa-ov-verdict")).to_contain_text("of it is writing logs")
    expect(page.locator(".aa-cost-curve")).to_be_visible()
    slider = page.locator("#aa-cost-memory")
    expect(page.locator(".aa-cost-slider output")).to_have_text("256 MB")
    slider.press("ArrowRight")
    expect(page.locator(".aa-cost-slider output")).to_have_text("512 MB")
    expect(page.locator(".aa-cost-command code")).to_contain_text("--memory-size 512")
    slider.press("Home")
    expect(page.locator(".aa-cost-slider output")).to_have_text("128 MB")
    expect(page.locator(".aa-cost-fit")).to_contain_text("Too small")
    assert "memory=128" in _hash(page)


def test_a_buckets_page_has_its_tabs_and_plans_that_change_nothing(page, served):
    _open(page, served, "#/s3/@bucket/demo-lake")
    tabs = page.locator(".aa-pagetabs a")
    expect(tabs).to_have_text(["Health", "Deleted files", "Unfinished uploads", "Archive restore", "Empty plan"])
    _wait_for_report(page)

    tabs.filter(has_text="Archive restore").click()
    page.fill(".aa-plan-form input[type=text]", "archive/")
    page.locator(".aa-plan-form button[type=submit]").click()
    expect(page.locator(".aa-plan-tier")).to_have_count(3)
    expect(page.locator(".aa-plan-tier.aa-on")).to_contain_text("Bulk")
    page.locator(".aa-plan-tier", has_text="Expedited").click()
    expect(page.locator(".aa-plan-card h3").first).to_have_text("What Expedited costs, in full")
    assert "tier=Expedited" in _hash(page)

    tabs.filter(has_text="Empty plan").click()
    expect(page.locator(".aa-plan-way.aa-on h3")).to_contain_text("Delete everything now")
    expect(page.locator(".aa-plan-way").nth(1)).to_contain_text("put-bucket-lifecycle-configuration")


def test_why_403_names_the_check_that_failed(page, served):
    uri = "s3://demo-lake/curated/customers.csv"
    _open(page, served, f"#/s3/why403?uri={uri}&principal=arn:aws:iam::123456789012:role/etl&run=1")
    expect(page.locator(".aa-why-verdict")).to_contain_text("Found it · check 4 of 6")
    expect(page.locator(".aa-why-step")).to_have_count(6)
    expect(page.locator(".aa-why-cause pre")).to_contain_text('"Resource": "arn:aws:s3:::demo-lake/*"')


def test_a_share_link_says_how_long_it_really_works(page, served):
    _open(page, served, "#/s3/browse?uri=s3://demo-lake/curated/&file=s3://demo-lake/curated/customers.csv")
    _panel(page).get_by_role("tab", name="Share link").click()
    expect(_panel(page).locator(".aa-share-link input")).to_have_value(re.compile(r"^https://demo-lake\.s3"))
    _panel(page).locator(".aa-plan-chips button", has_text="7 days").click()
    expect(_panel(page).locator(".aa-share pre")).to_contain_text("--expires-in 604800")


def test_the_side_leaves_the_agents_checks_to_the_ask_drawer(page, served, plain_service):
    _open(page, served, plain_service)
    page.locator(".aa-side .aa-page-link, .aa-side .aa-cmd").first.wait_for()

    expect(page.locator(".aa-side")).not_to_contain_text("Ask the agent")
    expect(page.locator(".aa-side .aa-agent-cmds")).to_have_count(0)


def test_a_slash_in_the_agents_box_lists_its_commands(page, served):
    page.goto(f"{served}/?token={TOKEN}#/agent")
    box = page.locator(".aa-ag-input")
    box.fill("/slo")

    menu = page.locator(".aa-ag-menu")
    menu.wait_for()
    assert menu.locator(".aa-ag-option").first.inner_text().startswith("/slow")
    box.press("Enter")

    assert box.input_value() == "/slow "
    assert menu.count() == 0
    page.locator(".aa-ag-hint", has_text="Why is it slow?").wait_for()


@pytest.fixture
def switchable_agent(served) -> Iterator[Any]:
    """
    The served agent, whose model can be switched: whichever is picked is the scripted one, which is put back after.
    """
    core = SERVED_AGENT["view"].core
    scripted = core.given_chat_model
    core._new_chat_model = lambda: scripted.model_copy(update={"model_name": core.model_id})
    _forget_sessions()
    yield core
    _forget_sessions()
    del core._new_chat_model
    core.use_model(chat_model=scripted)


def test_a_click_in_the_question_box_switches_the_model(page, served, switchable_agent):
    page.goto(f"{served}/?token={TOKEN}#/agent")
    button = page.locator(".aa-ag-model")
    button.click()
    menu = page.locator(".aa-mp-pop")

    expect(menu.locator(".aa-mp-group").first).to_contain_text("Suggested")
    expect(menu.locator(".aa-mp-line").first).to_contain_text("Claude Haiku 4.5")
    menu.get_by_role("radio", name="Anywhere").click()
    menu.locator(".aa-mp-line", has_text="Claude Sonnet 5").click()

    expect(menu).to_have_count(0)
    expect(button).to_contain_text("Claude Sonnet 5")
    assert switchable_agent.model_id == "global.anthropic.claude-sonnet-5"


def test_the_model_menu_works_from_the_keyboard_and_esc_closes_it(page, served, switchable_agent):
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-ag-model").click()
    page.locator(".aa-mp-line").first.wait_for()
    page.keyboard.type("nova")
    expect(page.locator(".aa-mp-line")).to_have_count(3)
    page.keyboard.press("Escape")
    expect(page.locator(".aa-mp-pop")).to_have_count(0)

    page.keyboard.press("Enter")
    page.locator(".aa-mp-line").first.wait_for()
    page.keyboard.type("nova pro")
    page.keyboard.press("Enter")

    expect(page.locator(".aa-ag-model")).to_contain_text("Nova Pro")
    assert switchable_agent.model_id == "amazon.nova-pro-v1:0"


def test_another_model_answers_in_a_new_session_and_the_old_one_keeps_its_own(page, served, switchable_agent):
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-ag-input").fill("Which Lambda failed in the last 24 hours, and why?")
    page.locator(".aa-ag-input").press("Enter")
    page.locator(".aa-ag-answer").wait_for()
    first_model = page.locator(".aa-ag-model").inner_text()

    page.locator(".aa-ag-model").click()
    page.locator(".aa-mp-line", has_text="Claude Opus 5.5").first.click()
    strip = page.locator(".aa-mp-strip")
    expect(strip).to_contain_text("Switch to Claude Opus 5.5? It answers in a new session; this one keeps its model.")
    strip.get_by_role("button", name="Keep this one").click()
    expect(strip).to_have_count(0)
    expect(page.locator(".aa-ag-turn")).to_have_count(1)
    page.keyboard.press("Escape")
    expect(page.locator(".aa-mp-pop")).to_have_count(0)

    page.locator(".aa-ag-model").click()
    page.locator(".aa-mp-line", has_text="Claude Opus 5.5").first.click()
    page.get_by_role("button", name="Switch", exact=True).click()
    expect(page.locator(".aa-ag-model")).to_contain_text("Claude Opus 5.5")
    expect(page.locator(".aa-ag-turn")).to_have_count(0)

    page.locator(".aa-as-row .aa-as-open").click()
    expect(page.locator(".aa-ag-turn")).to_have_count(1)
    expect(page.locator(".aa-ag-model")).to_have_text(first_model)


def test_a_provider_that_cant_be_used_says_why_in_the_menu(page, served, monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-ag-model").click()
    page.get_by_role("tab", name="OpenAI", exact=True).click()
    expect(page.locator(".aa-mp-other")).to_contain_text("What the agent reads goes to OpenAI, outside AWS.")
    page.get_by_role("button", name="Use gpt-4.1", exact=True).click()

    expect(page.locator(".aa-mp-strip")).to_contain_text("OPENAI_API_KEY")
    assert SERVED_AGENT["view"].core.provider != "openai"


def _forget_sessions() -> None:
    """
    The agent as it is before its first question: no session, whichever test ran before.
    """
    board = SERVED_AGENT["sessions"].board
    for session in board.all():
        board.delete(session.id)


def _newest_session():
    """
    The agent's session that changed last.
    """
    return SERVED_AGENT["sessions"].board.all()[0]


HELD_WORD = "patiently"
FOUR_ANSWERS_MS = 30_000


@pytest.fixture
def held_answers(monkeypatch, served):
    """
    Keeps the model from answering a question with HELD_WORD in it until the event is set, so sessions stay at work for
    as long as a test looks at them.
    """
    gate = threading.Event()
    served_model = type(SERVED_AGENT["view"].core.given_chat_model)
    generate = served_model._generate

    def held(self, messages, *args, **kwargs):
        asked = [str(message.content) for message in messages if message.type == "human"]
        if HELD_WORD in asked[-1]:
            gate.wait(SERVER_START_SECONDS)
        return generate(self, messages, *args, **kwargs)

    monkeypatch.setattr(served_model, "_generate", held)
    yield gate
    gate.set()
    _forget_sessions()


def _ask_the_agent(page: Page, question: str) -> None:
    """
    Asks it in the box, and waits until its session is the one open.
    """
    box = page.locator(".aa-ag-input")
    box.fill(question)
    box.press("Enter")
    page.locator(".aa-as-row.aa-on", has_text=question[:len("Question 1")]).wait_for()


def test_make_an_artifact_opens_the_page_beside_the_conversation(page, served):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-ag-input").wait_for()
    _ask_the_agent(page, "Which Lambda failed last night, and why?")

    page.get_by_role("button", name="Make an artifact").click()
    expect(page.locator(".aa-make-menu button")).to_have_count(5)
    page.keyboard.press("Escape")
    expect(page.locator(".aa-make-menu")).to_have_count(0)
    page.get_by_role("button", name="Make an artifact").click()
    page.locator(".aa-make-menu button", has_text="Report").click()

    panel = page.locator(".aa-artifact")
    expect(panel.locator("h2")).to_have_text("Why orders-etl is failing")
    expect(page.locator(".aa-as-rail")).to_be_hidden()
    shown = page.frame_locator(".aa-artifact iframe")
    expect(shown.locator("h1")).to_contain_text("orders-etl failed")
    expect(shown.locator(".aa-fix:visible")).to_have_count(1)
    shown.locator("[data-aa-cause]").nth(1).click()
    expect(shown.locator(".aa-fix:visible")).to_contain_text("--timeout 120")

    panel.get_by_role("button", name="Full window").click()
    expect(page.locator(".aa-ag-page-full iframe")).to_be_visible()
    page.get_by_role("button", name="Close the full window").click()
    expect(page.locator(".aa-ag-page-full")).to_have_count(0)
    panel.get_by_role("button", name="Full window").click()
    expect(page.locator(".aa-ag-page-full:modal")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".aa-ag-page-full")).to_have_count(0)
    page.get_by_role("button", name="Close the artifact").click()
    expect(panel).to_have_count(0)
    expect(page.locator(".aa-as-rail")).to_be_visible()
    page.locator(".aa-artifact-card").click()
    expect(panel.locator("h2")).to_have_text("Why orders-etl is failing")


def test_a_walkthrough_artifact_steps_through_and_the_first_page_is_kept(page, served):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-ag-input").wait_for()
    _ask_the_agent(page, "Which Lambda failed last night, and why?")
    page.get_by_role("button", name="Make an artifact").wait_for()
    for kind in ("summary", "walkthrough"):
        page.locator(".aa-ag-input").fill(f"/artifact {kind}")
        page.locator(".aa-ag-input").press("Enter")
        expect(page.locator(".aa-artifact iframe")).to_have_attribute(
            "title", re.compile("in short" if kind == "summary" else "What happens when"))

    shown = page.frame_locator(".aa-artifact iframe")
    expect(shown.locator(".aa-where:visible")).to_have_text("Step 1 of 4")
    shown.get_by_role("button", name="Next").click()
    expect(shown.locator(".aa-steps li.aa-on:visible h3")).to_have_text("The run fails")
    shown.get_by_role("button", name="A message").click()
    expect(shown.locator(".aa-where:visible")).to_have_text("Step 1 of 3")
    expect(page.locator(".aa-artifact-card")).to_have_count(2)


def test_a_page_of_the_code_lights_the_lines_a_note_is_about(page, served):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-ag-input").wait_for()
    _ask_the_agent(page, "Which Lambda failed last night, and why?")
    page.get_by_role("button", name="Make an artifact").click()
    page.locator(".aa-make-menu button", has_text="The code").click()

    shown = page.frame_locator(".aa-artifact iframe")
    expect(shown.locator(".aa-pin")).to_contain_text("KeyError: 'customer_id'")
    expect(shown.locator(".aa-ln.aa-lit")).to_contain_text("table.put_item(")
    expect(shown.locator(".aa-where")).to_have_text("Step 5 of 5")
    shown.get_by_role("button", name="Start again").click()
    expect(shown.locator(".aa-ln.aa-lit")).to_have_count(3)
    shown.get_by_role("button", name="Next").click()
    expect(shown.locator(".aa-ln.aa-lit").first).to_contain_text("json.loads")
    shown.get_by_role("button", name="Copy the new lines").click()
    expect(shown.locator("[data-aa-copy-new]")).to_have_text("Copied")


def test_a_page_of_the_costs_draws_its_map_and_follows_the_thing_picked(page, served):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-ag-input").wait_for()
    _ask_the_agent(page, "Which Lambda failed last night, and why?")
    page.get_by_role("button", name="Make an artifact").wait_for()
    page.locator(".aa-ag-input").fill("/artifact cost")
    page.locator(".aa-ag-input").press("Enter")

    page.get_by_role("button", name="Full window").click()
    shown = page.frame_locator(".aa-ag-page-full iframe")
    expect(shown.locator(".aa-map path")).to_have_count(5)
    widths = shown.locator(".aa-map path").evaluate_all("all => all.map((path) => Number(path.getAttribute('stroke-width')))")
    assert max(widths) == widths[3] > 5 * widths[4]
    shown.locator("[data-aa-thing=orders-queue]").click()
    expect(shown.locator(".aa-links li:visible")).to_have_text(["orders-queue to orders-etl: calls it"])
    expect(shown.locator(".aa-map path.aa-dim")).to_have_count(4)
    shown.locator("[data-aa-thing=orders-queue]").click()
    expect(shown.locator(".aa-map path.aa-dim")).to_have_count(0)
    expect(shown.locator(".aa-option")).to_have_count(2)

    calc = shown.locator(".aa-calc")
    expect(calc.locator(".aa-calc-sum li b").first).to_have_text(shown.locator("[data-aa-thing='Running it'] small").inner_text())
    written = calc.locator("tbody tr").evaluate_all(
        "rows => rows.map((row) => [...row.cells].map((cell) => cell.textContent))")
    total = calc.locator(".aa-calc-sum strong")
    for label, running, logs, kept, month in written:
        calc.get_by_role("button", name=label).click()
        expect(calc.locator(".aa-calc-sum li b")).to_have_text([running, logs, kept])
        expect(total).to_have_text(month)
    calc.get_by_role("button", name="As it is now").click()
    expect(calc.locator(".aa-calc-sum em")).to_have_text("what it costs now")
    calc.get_by_label("What each call logs").press("ArrowLeft")
    expect(calc.locator(".aa-calc-sum em")).to_contain_text("less than now")
    calc.get_by_label("Calls").press("End")
    expect(calc.locator(".aa-calc-sum em")).to_contain_text("more than now")


def _style_of(shown) -> str:
    return shown.locator("html").evaluate("root => (root.dataset.aaStyle || 'ember') + root.style.cssText")


def test_design_restyles_a_page_at_once_and_new_ones_start_with_it(page, served):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-ag-input").wait_for()
    _ask_the_agent(page, "Which Lambda failed last night, and why?")
    page.get_by_role("button", name="Make an artifact").wait_for()
    page.locator(".aa-ag-input").fill("/artifact report")
    page.locator(".aa-ag-input").press("Enter")
    panel, shown = page.locator(".aa-artifact"), page.frame_locator(".aa-artifact iframe")
    shown.locator(".aa-causes button").nth(1).click()
    picked = shown.locator(".aa-fix:visible").inner_text()

    panel.get_by_role("button", name="Design").click()
    menu = page.locator(".aa-design-menu")
    expect(menu.locator(".aa-page-style[aria-pressed=true]")).to_have_text("Ember")
    menu.get_by_role("button", name="Compact").click()
    menu.get_by_role("button", name="Plum").click()
    expect(shown.locator("html[data-aa-style=compact][data-aa-accent]")).to_have_count(1)
    assert "#8a2f7b" in _style_of(shown)
    assert shown.locator(".aa-fix:visible").inner_text() == picked
    download = panel.get_by_role("link", name="Download").get_attribute("href")
    assert "style=compact&accent=8a2f7b" in download
    menu.get_by_role("button", name="Print").click()
    expect(shown.locator(".aa-fix:visible")).to_have_count(3)
    expect(menu.get_by_role("button", name="Plum")).to_have_count(0)
    menu.get_by_role("button", name="Compact").click()
    expect(shown.locator("html[data-aa-style=compact]")).to_have_count(1)
    page.keyboard.press("Escape")
    expect(menu).to_have_count(0)

    panel.get_by_role("button", name="Change", exact=True).click()
    panel.get_by_role("textbox").fill("Make it ready to print")
    panel.get_by_role("textbox").press("Enter")
    expect(shown.locator("html[data-aa-style=print]")).to_have_count(1)
    expect(panel.locator(".aa-versions")).to_contain_text("Version 2 of 2")
    page.reload()
    page.locator(".aa-artifact-card").last.click()
    expect(shown.locator("html[data-aa-style=print]")).to_have_count(1)
    page.evaluate("localStorage.removeItem('aa-page-design')")
    page.reload()


def test_change_this_makes_a_version_and_the_one_before_is_kept(page, served):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-ag-input").wait_for()
    _ask_the_agent(page, "Which Lambda failed last night, and why?")
    page.get_by_role("button", name="Make an artifact").wait_for()
    page.locator(".aa-ag-input").fill("/artifact report")
    page.locator(".aa-ag-input").press("Enter")
    panel, shown = page.locator(".aa-artifact"), page.frame_locator(".aa-artifact iframe")
    expect(shown.locator(".aa-fix:visible")).to_have_count(1)
    expect(shown.locator(".aa-fix:visible")).to_contain_text("ends the whole run")
    expect(panel.locator(".aa-versions")).to_have_count(0)

    shown.locator("#aa-piece-2").hover()
    shown.locator("#aa-piece-2 > .aa-change").click()
    box = panel.locator(".aa-artifact-change input")
    expect(box).to_have_attribute("placeholder", re.compile("“Three separate problems"))
    expect(box).to_be_focused()
    expect(shown.locator("#aa-piece-2.aa-picked")).to_have_count(1)
    box.press("Escape")
    expect(box).to_have_count(0)
    expect(shown.locator(".aa-picked")).to_have_count(0)
    shown.locator("#aa-piece-2").hover()
    shown.locator("#aa-piece-2 > .aa-change").click()
    panel.get_by_role("button", name="Shorter").click()

    expect(panel.locator(".aa-versions")).to_contain_text("Version 2 of 2")
    expect(shown.locator(".aa-fix:visible")).to_have_count(1)
    expect(shown.locator(".aa-fix:visible")).not_to_contain_text("ends the whole run")
    expect(shown.locator("h1")).to_contain_text("orders-etl failed")
    expect(page.locator(".aa-ag-question").last).to_contain_text("Change “Three separate problems")
    expect(page.locator(".aa-artifact-card").last).to_contain_text("Version 2: Shorter part")

    panel.locator(".aa-versions > button").click()
    panel.locator(".aa-version-menu button", has_text="Version 1").click()
    expect(shown.locator(".aa-fix:visible")).to_have_count(1)
    expect(shown.locator(".aa-fix:visible")).to_contain_text("ends the whole run")
    panel.get_by_role("button", name="Change", exact=True).click()
    expect(box).to_have_attribute("placeholder", "What should change in this page, from version 1?")
    box.fill("make it blue")
    box.press("Enter")
    expect(page.locator(".aa-ag-turn").last).to_contain_text("I left the page as it was")
    expect(panel.locator(".aa-versions")).to_contain_text("Version 1 of 2")


def test_the_ask_drawer_makes_an_artifact_and_shows_it_full_window(page, served):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/lambda_functions/@function/orders-etl")
    page.locator(".aa-ask-agent").click()
    drawer = page.locator(".aa-ask")
    drawer.locator(".aa-ag-input").fill("Which Lambda failed last night, and why?")
    drawer.locator(".aa-ag-input").press("Enter")
    drawer.get_by_role("button", name="Make an artifact").click()
    drawer.locator(".aa-make-menu button", has_text="Report").click()
    expect(drawer.locator(".aa-ag-question").last).to_have_text("/artifact report")
    drawer.locator(".aa-artifact-card").click()
    expect(page.frame_locator(".aa-ag-page-full iframe").locator("h1")).to_contain_text("orders-etl failed")


def test_several_questions_are_worked_on_at_once_and_all_are_in_view(page, served, held_answers):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-ag-input").wait_for()
    assert page.locator(".aa-as-rail").count() == 0

    for number in range(1, 5):
        _ask_the_agent(page, f"Question {number}, patiently: which Lambda failed?")
        assert _hash(page).startswith("#/agent/")
        page.locator(".aa-as-new").click()
        page.locator(".aa-as-new.aa-on").wait_for()

    expect(page.locator(".aa-as-working .aa-as-row")).to_have_count(4)
    expect(page.locator(".aa-as-working .aa-as-row", has_text="Next in line")).to_have_count(1)
    expect(page.locator(".aa-agents")).to_contain_text("4 working")

    held_answers.set()
    expect(page.locator(".aa-as-ended .aa-as-row")).to_have_count(4, timeout=FOUR_ANSWERS_MS)
    expect(page.locator(".aa-agents")).to_have_count(0)
    page.locator(".aa-as-row", has_text="Question 2").locator(".aa-as-open").click()
    expect(page.locator(".aa-ag-turn")).to_have_count(1)
    expect(page.locator(".aa-ag-turn .aa-ag-answer")).to_contain_text("orders-etl")
    expect(page.locator(".aa-as-title")).to_contain_text("Question 2")

    page.reload()
    expect(page.locator(".aa-ag-turn .aa-ag-answer")).to_contain_text("orders-etl")


WATCH_NEW_SESSION = """() => new Promise((done) => {
  const looks = [];
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    const isNew = document.querySelector(".aa-as-new.aa-on") !== null;
    looks.push({ isNew, isOldShown: document.querySelector(".aa-ag-working") !== null });
    if (looks.length < 400) port2.postMessage(0);
    else done(looks);
  };
  document.querySelector(".aa-as-new").click();
  port2.postMessage(0);
})"""


def test_a_new_session_never_shows_the_one_just_left(page, served, held_answers):
    """
    Looks at the page between every two things the browser does: a box of the old session, still there for a moment,
    would lose what's typed in it.
    """
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    _ask_the_agent(page, "Question 1, patiently: which Lambda failed?")
    page.locator(".aa-ag-working").wait_for()

    looks = page.evaluate(WATCH_NEW_SESSION)
    page.locator(".aa-as-new.aa-on").wait_for()

    assert [look for look in looks if look["isNew"] and look["isOldShown"]] == []
    expect(page.locator(".aa-ag-working")).to_have_count(0)


def test_a_session_is_renamed_while_it_works_and_deleted_on_a_second_click(page, served, held_answers):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    _ask_the_agent(page, "Question 1, patiently: which Lambda failed?")
    page.locator(".aa-ag-working").wait_for()

    page.get_by_role("button", name="Rename this session").click()
    page.get_by_label("The session's title").fill("Last night's failures")
    page.get_by_label("The session's title").press("Enter")
    expect(page.locator(".aa-as-title")).to_have_text("Last night's failures")
    expect(page.locator(".aa-as-row.aa-on")).to_contain_text("Last night's failures")

    held_answers.set()
    page.locator(".aa-ag-turn .aa-ag-answer").wait_for()
    row = page.locator(".aa-as-row.aa-on")
    row.hover()
    row.locator(".aa-as-delete").click()
    expect(row.locator(".aa-as-delete")).to_have_text("Delete?")
    row.locator(".aa-as-delete").click()

    _wait_until(page, "location.hash === '#/agent'")
    expect(page.locator(".aa-as-rail")).to_have_count(0)


def test_a_question_stopped_before_its_turn_can_be_asked_again(page, served, held_answers):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    for number in range(1, 5):
        _ask_the_agent(page, f"Question {number}, patiently: which Lambda failed?")
        if number < 4:
            page.locator(".aa-as-new").click()
            page.locator(".aa-as-new.aa-on").wait_for()
    expect(page.locator(".aa-ag-working")).to_contain_text("Next in line")

    page.get_by_role("button", name="Stop").click()

    page.locator(".aa-ag-unanswered").wait_for()
    held_answers.set()
    page.get_by_role("button", name="Ask again").click()
    page.locator(".aa-ag-turn .aa-ag-answer").wait_for()
    assert page.locator(".aa-ag-unanswered").count() == 0


def test_the_ask_drawer_keeps_a_session_for_each_thing(page, served):
    _forget_sessions()
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    page.locator(".aa-ask-agent").click()
    drawer = page.locator(".aa-ask")
    drawer.locator(".aa-ag-input").fill("Which Lambda failed in the last 24 hours?")
    drawer.locator(".aa-ag-input").press("Enter")
    drawer.locator(".aa-ag-answer").first.wait_for()

    page.evaluate("location.hash = '#/lambda_functions/@function/report-api'")
    expect(drawer.locator(".aa-ag-answer")).to_have_count(0)
    page.evaluate("location.hash = '#/lambda_functions/@function/orders-etl'")
    expect(drawer.locator(".aa-ag-answer")).to_have_count(1)

    drawer.get_by_role("button", name="New session").click()
    expect(drawer.locator(".aa-ag-answer")).to_have_count(0)
    assert len(SERVED_AGENT["sessions"].board.all()) == 1


def test_an_answer_folds_its_tool_calls_and_a_citation_opens_the_one_it_cites(page, served):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-ag-input").fill("Which Lambda failed in the last 24 hours, and why?")
    page.locator(".aa-ag-input").press("Enter")

    turn = page.locator(".aa-ag-turn").last
    turn.locator(".aa-ag-answer").wait_for()
    fold = turn.locator(".aa-ag-fold")
    expect(fold).to_contain_text("4 steps")
    expect(fold).to_have_attribute("aria-expanded", "false")
    assert fold.locator(".aa-ag-badge[title='AWS Lambda']").count() == 1
    assert turn.locator(".aa-ag-call").count() == 0
    expect(turn.locator(".aa-ag-answer .aa-md-doc .aa-md-table th").first).to_have_text("Function")

    turn.locator(".aa-ag-answer .aa-ag-cite").first.click()

    expect(fold).to_have_attribute("aria-expanded", "true")
    cited = turn.locator(".aa-ag-call.aa-picked")
    expect(cited.locator(".aa-ag-words")).to_have_text("Checked every function's health")
    expect(cited.locator(".aa-ag-behind")).not_to_have_attribute("open", "")
    expect(cited.locator(".aa-ag-code")).to_have_text("function_health()")
    expect(cited.locator(".aa-ag-said")).to_contain_text("2 of 5 functions had failed calls")
    expect(cited.locator(".aa-ag-detail")).to_contain_text("lambda:ListFunctions")


@pytest.fixture
def helped_agent():
    """
    The served agent, able to hand parts of a question to helpers, as `aws-analyzer serve` starts it.
    """
    core = SERVED_AGENT["view"].core
    toolkits = list(core.toolkits)
    core.toolkits.append(InvestigatorToolkit().bind(core))
    yield
    core.toolkits[:] = toolkits
    _forget_sessions()


def test_helpers_and_other_sessions_show_as_running_now_and_how_it_went_in_plain_words(page, served, held_answers,
                                                                                        helped_agent):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    _ask_the_agent(page, "Question 1, patiently: which Lambda failed?")
    page.locator(".aa-as-new").click()
    page.locator(".aa-as-new.aa-on").wait_for()
    _ask_the_agent(page, "Look into each Lambda that failed, side by side")

    page.locator(".aa-ag-turn .aa-ag-answer").wait_for()
    running = page.locator(".aa-ag-running")
    expect(running).to_contain_text("1 other session")
    running.locator(".aa-ag-running-head").click()
    expect(running.locator(".aa-ag-running-row")).to_contain_text("Question 1, patiently")

    fold = page.locator(".aa-ag-turn .aa-ag-fold")
    expect(fold).to_contain_text("2 helpers")
    fold.click()
    helper = page.locator(".aa-ag-helper", has_text="orders-etl")
    expect(helper.locator(".aa-ag-words")).to_have_text(["Read orders-etl's errors", "Timed orders-etl's runs"])
    expect(helper.locator(".aa-ag-reported")).to_contain_text("orders-etl fails most often with KeyError")
    assert "function_errors" not in page.locator(".aa-ag-trail").inner_text()

    running.get_by_role("button", name="Stop Question 1").click()
    held_answers.set()
    expect(running).to_have_count(0)


def test_the_ask_drawer_asks_about_the_page_it_sits_beside(page, served):
    _forget_sessions()
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=code")
    page.locator(".aa-ask-agent").click()

    drawer = page.locator(".aa-ask")
    expect(drawer.locator(".aa-ask-name")).to_have_text("orders-etl")
    expect(drawer.locator(".aa-ask-where")).to_have_text("Code")
    drawer.locator(".aa-ask-checks").click()
    expect(drawer.locator(".aa-ag-menu li").first).to_contain_text("/explain-code")
    drawer.locator(".aa-ag-input").fill("What does this function do?")
    drawer.locator(".aa-ag-input").press("Enter")

    drawer.locator(".aa-ag-asked-about", has_text="orders-etl · Code tab").first.wait_for()
    drawer.locator(".aa-ag-answer").first.wait_for()
    assert _hash(page).startswith("#/lambda_functions/@function/orders-etl")
    assert _newest_session().answers[-1].focus.value("function") == "orders-etl"

    drawer.get_by_role("button", name="Close").click()
    page.locator(".aa-ask-agent[aria-expanded=false]").wait_for()
    assert drawer.count() == 0


def test_every_services_page_has_the_agent_beside_it_saying_what_it_shows(page, served):
    _forget_sessions()
    _open(page, served, "#/dynamodb/tables")
    page.locator(".aa-ask-agent").click()

    drawer = page.locator(".aa-ask")
    expect(drawer.locator(".aa-ask-name")).to_have_text("Tables")
    expect(drawer.locator(".aa-ask-says")).to_contain_text("need a look", timeout=20_000)
    expect(drawer.locator(".aa-ask-limits")).to_contain_text("no tools for this service")
    expect(drawer.locator(".aa-ask-questions")).to_contain_text("What does this page tell me")
    names = page.locator(".aa-tl-row .aa-fl-name")
    assert names.count() and all(box["width"] > 60 for box in (each.bounding_box() for each in names.all()))

    page.evaluate("location.hash = '#/stepfunctions/machines'")
    expect(drawer.locator(".aa-ask-name")).to_have_text("State machines")
    page.evaluate("location.hash = '#/'")
    expect(drawer).to_have_count(0)


def test_a_row_pointed_at_goes_with_the_next_question(page, served):
    _forget_sessions()
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=logs")
    page.locator(".aa-ask-agent").click()
    drawer = page.locator(".aa-ask")
    runs = page.locator("[data-ask]")
    runs.first.wait_for(timeout=20_000)

    runs.first.hover()
    page.locator("button.aa-ask-point").click()
    expect(drawer.locator(".aa-ask-tag")).to_have_count(1)
    expect(drawer.locator(".aa-ag-input")).to_be_focused()

    drawer.locator(".aa-ask-pointing").click()
    runs.nth(1).click()
    expect(drawer.locator(".aa-ask-tag")).to_have_count(2)
    drawer.locator(".aa-ask-tag button").first.click()
    expect(drawer.locator(".aa-ask-tag")).to_have_count(1)

    drawer.locator(".aa-ag-input").fill("What happened here?")
    drawer.locator(".aa-ag-input").press("Enter")
    drawer.locator(".aa-ag-answer").first.wait_for()
    assert _newest_session().answers[-1].focus.value("request_id")
    expect(drawer.locator(".aa-ask-tag")).to_have_count(0)


def test_a_citation_lights_the_row_it_is_about(page, served):
    _forget_sessions()
    _open(page, served, "#/lambda_functions")
    page.locator(".aa-ask-agent").click()
    drawer = page.locator(".aa-ask")
    drawer.locator(".aa-ag-input").fill("Which Lambda failed in the last 24 hours, and why?")
    drawer.locator(".aa-ag-input").press("Enter")
    drawer.locator(".aa-ag-answer").first.wait_for()
    page.locator("[data-ask]", has_text="orders-etl").first.wait_for(timeout=20_000)

    calls = _newest_session().answers[-1].calls
    read = next(call for call in calls if call.name == "function_errors" and "orders-etl" in call.args.values())
    drawer.locator(".aa-ag-cite", has_text=str(read.ref)).first.click()
    expect(page.locator("[data-ask-lit]")).to_contain_text("orders-etl")


def test_an_answer_offers_questions_to_ask_next(page, served):
    _forget_sessions()
    page.goto(f"{served}/?token={TOKEN}#/agent")
    box = page.locator(".aa-ag-input")
    box.fill("Which Lambda failed in the last 24 hours?")
    box.press("Enter")

    rows = page.locator(".aa-ag-asknext .aa-ag-follow")
    rows.first.wait_for()
    questions = rows.all_inner_texts()
    assert len(questions) >= 2 and "orders-etl" in questions[0]
    expect(page.locator(".aa-ag-ghost")).to_contain_text(questions[0])
    assert box.input_value() == ""

    box.press("ArrowDown")
    expect(page.locator(".aa-ag-ghost")).to_contain_text(questions[1])
    box.press("Tab")
    expect(box).to_have_value(questions[1])
    expect(page.locator(".aa-ag-ghost")).to_have_count(0)

    asked = len(_newest_session().answers)
    box.fill("")
    rows.nth(0).click()
    expect(box).to_have_value(questions[0])
    assert len(_newest_session().answers) == asked


def test_the_ask_drawer_offers_short_questions_to_ask_next(page, served):
    _forget_sessions()
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    page.locator(".aa-ask-agent").click()
    drawer = page.locator(".aa-ask")
    drawer.locator(".aa-ag-input").fill("Which Lambda failed in the last 24 hours?")
    drawer.locator(".aa-ag-input").press("Enter")

    rows = drawer.locator(".aa-ag-asknext.aa-compact .aa-ag-follow")
    rows.first.wait_for()
    question = rows.first.inner_text()
    rows.first.click()
    expect(drawer.locator(".aa-ag-input")).to_have_value(question)


def test_the_ask_drawer_is_made_wider_by_dragging_its_edge(page, served):
    page.set_viewport_size({"width": 1600, "height": 900})
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    page.locator(".aa-ask-agent").click()
    drawer = page.locator(".aa-ask")
    edge = drawer.locator(".aa-ask-edge")
    edge.wait_for()
    before = drawer.bounding_box()["width"]

    handle = edge.bounding_box()
    middle_y = handle["y"] + handle["height"] / 2
    page.mouse.move(handle["x"] + handle["width"] / 2, middle_y)
    page.mouse.down()
    page.mouse.move(handle["x"] - 200, middle_y, steps=5)
    page.mouse.up()

    wider = drawer.bounding_box()["width"]
    assert wider > before + 150
    assert page.evaluate("localStorage.getItem('aa-ask-width')") == str(round(wider))

    edge.press("ArrowRight")
    assert drawer.bounding_box()["width"] < wider

    edge.dblclick()
    _wait_until(page, "document.querySelector('.aa-ask').getBoundingClientRect().width < 470")
    assert page.evaluate("localStorage.getItem('aa-ask-width')") == ""


def test_this_machine_shows_the_notebook_live_and_what_to_fix(page, served):
    _open(page, served, "#/sagemaker_env/machine")
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("The disk is 88% full")
    expect(page.locator(".aa-mx-where")).to_contain_text("ml.g5.2xlarge")
    rows = page.locator(".aa-mx-procs tbody tr")
    expect(rows.filter(has_text="churn-eda.ipynb")).to_contain_text("running a cell")
    expect(rows.filter(has_text="scratch.ipynb")).to_contain_text("holds 1.2 GB")
    expect(page.locator(".aa-mx-burst")).to_contain_text("churn-eda.ipynb ran a cell")
    expect(page.locator(".aa-mx-clear", has_text="pip cache")).to_contain_text("pip cache purge")
    page.get_by_role("button", name="Pause").click()
    expect(page.locator(".aa-mx-live")).to_have_text("Paused")
    page.locator(".aa-ov-go", has_text="Free").click()
    assert _hash(page) == "#/sagemaker_env/machine?focus=disk"
    expect(page.locator("#aa-mx-disk")).to_be_in_viewport()


FIRST_COUNT_MS = 3000


def test_the_cost_so_far_moves_on_from_where_it_was_instead_of_counting_from_zero_each_second(page, served):
    """
    The first count up from 0 starts again from where it is at each second's tick, so it takes a little over two
    seconds to settle, depending on when in that second the page's data came. The cost is read once it has.
    """
    _open(page, served, "#/sagemaker_env/machine")
    cost = page.locator(".aa-ov-strip > div", has_text="Cost so far").locator("dd")
    expect(cost).to_contain_text("$")
    page.wait_for_timeout(FIRST_COUNT_MS)
    shown = cost.evaluate("""async (cell) => {
        const read = [];
        const until = performance.now() + 2500;
        while (performance.now() < until) {
            read.push(Number(cell.textContent.replace(/[$,]/g, "")));
            await new Promise(requestAnimationFrame);
        }
        return read;
    }""")
    assert min(shown) > 0
    assert shown == sorted(shown)
    assert max(shown) - min(shown) < 0.05


def test_sagemaker_is_one_page_of_tabs_with_no_menu_of_commands(page, served):
    _open(page, served, "#/sagemaker_env")
    tabs = page.locator(".aa-pagetabs a")
    expect(tabs).to_have_count(8)
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("This machine")
    expect(page.locator(".aa-shell")).to_have_class(re.compile("aa-side-folded"))
    tabs.filter(has_text="Running now").click()
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("3 things nobody seems to use")
    expect(tabs.filter(has_text="Running now")).to_contain_text("3")
    page.locator(".aa-sm-row", has_text="forecasting").click()
    assert _hash(page) == "#/sagemaker_env/running?pick=d-acme12345678/forecasting"
    expect(page.locator(".aa-sm-box")).to_contain_text("aws sagemaker delete-app")
    expect(page.locator(".aa-sm-facts").last).to_contain_text("forecasting (private)")


def test_a_training_failure_opens_from_its_pipeline_and_its_list(page, served):
    _open(page, served, "#/sagemaker_env/pipelines")
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("churn-pipeline failed twice in a row")
    page.locator(".aa-sm-step", has_text="Evaluate").click()
    assert "step=Evaluate" in _hash(page)
    page.locator(".aa-sm-step", has_text="TrainModel").click()
    page.get_by_role("link", name="See its log and what to change").click()
    assert _hash(page) == "#/sagemaker_env/@training_job/churn-xgb-0517"
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("imports lightgbm")
    expect(page.locator(".aa-sm-error mark")).to_have_text(["train.py", "4"])
    page.get_by_role("link", name="All training jobs").click()
    page.locator(".aa-sm-row", has_text="bert-finetune-0516").click()
    page.get_by_role("link", name="Open its log and settings").click()
    expect(page.locator(".aa-sm-log")).to_contain_text("CUDA out of memory")
    page.get_by_role("button", name="algo-2").click()
    expect(page.locator(".aa-sm-log")).not_to_contain_text("CUDA out of memory")


@pytest.mark.parametrize(("old", "new"), [
    ("instance?run=1", "machine"),
    ("instance?name=old-experiment&run=1", "running?pick=old-experiment"),
    ("training_jobs?since=30d&run=1", "training?since=30d"),
    ("training_job?name=xgb-tuning-7&run=1", "@training_job/xgb-tuning-7"),
    ("pipeline_run?pipeline=nightly-features&run=1", "pipelines?pipeline=nightly-features"),
])
def test_an_old_sagemaker_report_opens_the_page_that_took_its_place(page, served, old, new):
    _open(page, served, f"#/sagemaker_env/{old}")
    _wait_until(page, "hash => location.hash === hash", arg=f"#/sagemaker_env/{new}")
    expect(page.locator(".aa-ov-verdict")).to_be_visible()


def test_the_disk_opens_a_folder_and_the_other_tabs_draw_their_own(page, served):
    _open(page, served, "#/sagemaker_env/disk")
    page.locator(".aa-sm-tile", has_text="data/raw/").click()
    expect(page.locator("main")).to_contain_text("events-2024.parquet")
    page.get_by_role("link", name="Back to the whole disk").click()
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("The disk is 88% full")
    page.locator(".aa-pagetabs a", has_text="Environments").click()
    expect(page.locator(".aa-sm-pair", has_text="legacy")).to_contain_text("fails to start")
    page.locator(".aa-pagetabs a", has_text="Endpoints").click()
    expect(page.locator(".aa-sm-endpoint", has_text="churn-v1")).to_contain_text("Idle")
    page.locator(".aa-pagetabs a", has_text="Who got in").click()
    expect(page.locator(".aa-sm-lane").first).to_contain_text("refused twice")
    assert page.locator(".aa-html").count() == 0


def test_the_api_list_leads_with_the_worst_api_and_filters_in_the_page(page, served):
    """
    The search names a function as well as "jwt", which moto's random API IDs sometimes hold.
    """
    _open(page, served, "#/apigateway/apis")
    rows = page.locator(".aa-al-row")
    expect(rows.first).to_contain_text("orders-api")
    expect(rows.filter(has_text="orders-api")).to_contain_text("5 s to spare")
    expect(rows.filter(has_text="orders-api")).to_contain_text("most of the bill")
    expect(rows.filter(has_text="partner-api")).to_contain_text("none on 2 routes")
    expect(rows.filter(has_text="chat-ws")).to_contain_text("no time limit")
    expect(page.locator(".aa-al-banner")).to_contain_text("orders-api returns 5xx on 2.9% of calls")
    page.locator(".aa-fl-views button", has_text="Not used").click()
    expect(rows).to_have_count(1)
    expect(rows.first).to_contain_text("legacy-v1")
    page.locator(".aa-fl-views button", has_text="All").click()
    page.get_by_label("Search the APIs").fill("jwt search-q")
    expect(rows).to_have_count(1)
    rows.first.locator(".aa-fl-open").click()
    assert _hash(page) == "#/apigateway/@api/search-api"



def test_api_gateway_and_vpc_open_on_their_lists_with_no_menu_beside_them(page, served):
    """
    Each service's address is its list, and an old command address opens its tab on the page of the thing it named.
    """
    _open(page, served, "#/apigateway")
    expect(page.locator(".aa-al-row").first).to_contain_text("orders-api")
    expect(page.locator(".aa-side .aa-cmds")).to_have_count(0)
    page.evaluate("location.hash = '#/apigateway/calls?name=orders-api&status=5xx&run=1'")
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Calls")
    expect(page.locator("button[aria-pressed=true]", has_text="Server errors 5xx")).to_be_visible(timeout=20_000)

    page.evaluate("location.hash = '#/vpc'")
    expect(page.locator(".aa-vl-row").first).to_contain_text("acme-prod")
    expect(page.locator(".aa-side .aa-cmds")).to_have_count(0)
    page.evaluate("location.hash = '#/vpc/security_groups?vpc=acme-prod&run=1'")
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Security groups")
    page.evaluate("location.hash = '#/vpc/subnets'")
    expect(page.locator(".aa-vl-row").first).to_contain_text("acme-prod")


def test_the_ecs_list_leads_with_the_service_thats_down_and_narrows(page, served):
    _open(page, served, "#/ecs")
    expect(page.locator(".aa-el-banner")).to_contain_text("prod/search-indexer: ECS can't find room for a task")
    rows = page.locator(".aa-el-row a")
    expect(rows).to_have_count(7)
    expect(rows.first).to_have_text("prod/search-indexer: Down")
    page.locator(".aa-fl-views button", has_text="Short of tasks").click()
    expect(rows).to_have_count(2)
    page.locator("#aa-el-find").fill("arn:aws:ecs:us-east-1:123456789012:service/prod/checkout-api")
    expect(rows).to_have_count(1)
    page.locator("#aa-el-find").fill("nothing like it")
    expect(page.locator(".aa-fl-empty")).to_contain_text("No service matches")
    failed_job = page.locator(".aa-el-lone .aa-ecs-task", has_text="Crashed (exit code 1)")
    failed_job.locator("button").first.click()
    failed = failed_job.locator(".aa-ecs-lines li", has_text="ValueError")
    expect(failed.locator(".aa-level")).to_have_text("ERROR")


def test_an_ecs_services_page_leads_from_its_verdict_to_what_the_task_said_last(page, served):
    _open(page, served, "#/ecs")
    page.locator(".aa-el-row a", has_text="prod/checkout-api").click()
    expect(page).to_have_url(re.compile(r"#/ecs/@service/prod%2Fcheckout-api$"))
    expect(page.locator("main")).to_contain_text("Only 2 of 4 tasks running: its tasks ran out of memory")
    expect(page.locator(".aa-ecs-usage svg path").first).to_be_visible()
    page.get_by_role("link", name="See its last lines").click()
    expect(page.locator(".aa-ecs-lines")).to_contain_text("price cache holds")
    page.locator(".aa-pagetabs a", has_text="Events").click()
    expect(page.locator(".aa-ecs-events li").first).to_be_visible()
    page.evaluate("location.hash = '#/ecs/@service/prod%2Femail-sender?tab=settings'")
    expect(page.locator(".aa-ecs-container")).to_contain_text("SMTP_PASSWORD")


def test_the_glue_list_leads_with_the_job_thats_failing_and_narrows(page, served):
    _open(page, served, "#/glue")
    expect(page.locator(".aa-gl-banner")).to_contain_text("orders-daily-etl: The column discount_code isn't there")
    expect(page.locator(".aa-gl-row").first).to_contain_text("Failing")
    expect(page.locator(".aa-gl-bars").first).to_be_visible()
    page.locator(".aa-fl-views button", has_text="Runs failed").click()
    expect(page.locator(".aa-gl-name")).to_have_text(["orders-daily-etl", "clickstream-sessions"])
    page.locator(".aa-fl-views button", has_text="All").click()
    page.locator("#aa-gl-find").fill("arn:aws:glue:us-east-1:123456789012:job/customer-dedupe")
    expect(page.locator(".aa-gl-name")).to_have_text(["customer-dedupe"])


def test_a_glue_jobs_page_leads_from_its_verdict_to_the_line_that_failed(page, served):
    _open(page, served, "#/glue/@job/orders-daily-etl")
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("Its last 8 runs failed")
    expect(page.locator(".aa-gl-bar")).to_have_count(11)
    page.get_by_role("link", name="See why it failed").click()
    expect(page).to_have_url(re.compile(r"#/glue/@job_run/jr_\w+\?job=orders-daily-etl$"))
    expect(page.locator(".aa-gl-said")).to_contain_text("UNRESOLVED_COLUMN")
    expect(page.locator(".aa-gl-lines .aa-telling").first).to_contain_text("Traceback")
    expect(page.locator(".aa-gl-lines .aa-telling .aa-level").first).to_have_text("ERROR")
    page.locator(".aa-gl-log button", has_text="Output").click()
    expect(page.locator(".aa-gl-lines")).to_contain_text("reading raw_orders")
    page.locator(".aa-crumbs a", has_text="orders-daily-etl").click()
    expect(page).to_have_url(re.compile(r"#/glue/@job/orders-daily-etl$"))


def test_the_redshift_list_leads_with_what_stopped_and_narrows(page, served):
    _open(page, served, "#/redshift")
    expect(page.locator(".aa-rl-banner")).to_contain_text("adhoc: Its queries are turned off")
    expect(page.locator(".aa-rl-row", has_text="orders-dw")).to_contain_text("34%")
    page.locator(".aa-fl-views button", has_text="Billed while idle").click()
    expect(page.locator(".aa-rl-name")).to_have_text(["ml-sandbox", "bi-reports"])
    page.locator(".aa-fl-views button", has_text="All").click()
    page.locator("#aa-rl-find").fill("arn:aws:redshift:us-east-1:123456789012:cluster:legacy-dw")
    expect(page.locator(".aa-rl-name")).to_have_text(["legacy-dw"])
    page.locator(".aa-rl-row a").click()
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("91% full")


def test_a_redshift_clusters_page_leads_from_waiting_queries_to_the_sql_that_names_them(page, served):
    _open(page, served, "#/redshift/@warehouse/cluster%2Forders-dw")
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("queries spend 34% of their time waiting in line")
    expect(page.locator(".aa-rs-use svg")).to_be_visible()
    page.get_by_role("link", name="Find the slow ones").click()
    expect(page).to_have_url(re.compile(r"tab=queries$"))
    expect(page.locator(".aa-rs-questions")).to_contain_text("from sys_query_history")
    expect(page.locator(".aa-rs-advice")).to_contain_text("Set a sort key on orders_items")
    page.locator(".aa-pagetabs a", has_text="Events").click()
    expect(page.locator(".aa-rs-events li").first).to_be_visible()


def test_a_redshift_workgroup_has_no_events_and_a_paused_cluster_no_made_up_cost(page, served):
    _open(page, served, "#/redshift/@warehouse/serverless%2Fanalytics?tab=settings")
    expect(page.locator(".aa-rs")).to_contain_text("no ceiling set")
    expect(page.locator(".aa-pagetabs a", has_text="Events")).to_have_count(0)
    page.evaluate("location.hash = '#/redshift/@warehouse/cluster%2Ffinance-archive'")
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("It's paused")
    expect(page.locator(".aa-ov-strip")).to_contain_text("not known")


def test_the_rds_list_leads_with_the_worst_and_narrows(page, served):
    _open(page, served, "#/rds")
    names = page.locator(".aa-dbl-name")
    expect(names).to_have_count(8)
    expect(page.locator(".aa-db-short")).to_have_count(3)
    expect(page.locator(".aa-db-short").first).to_contain_text("6 daysuntil its disk is full")
    expect(page.locator(".aa-db-money")).to_contain_text("nobody uses it")
    expect(page.locator(".aa-dbl-row", has_text="Filling up")).to_contain_text("89%")
    page.locator(".aa-fl-views button", has_text="Near a limit").click()
    expect(names).to_have_text(["orders-db", "search-api", "sessions-db"])
    page.locator(".aa-fl-views button", has_text="All").click()
    page.locator("#aa-dbl-find").fill("arn:aws:rds:us-east-1:123456789012:db:sessions-db")
    expect(names).to_have_text(["sessions-db"])
    page.locator(".aa-dbl-row a").click()
    expect(page.locator(".aa-ov-verdict")).to_contain_text("of about 341")


def test_a_databases_page_leads_from_whats_running_out_to_the_statements_behind_it(page, served):
    _open(page, served, "#/rds/@database/instance%2Forders-db")
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("Its disk is full in about 6 days")
    expect(page.locator(".aa-db-chart")).to_contain_text("if it keeps growing like this")
    expect(page.locator(".aa-db-forecast")).to_contain_text("Full,")
    expect(page.locator(".aa-db-busiest")).to_contain_text("SELECT * FROM order_items")
    page.locator(".aa-db-limit", has_text="CPU").click()
    expect(page).to_have_url(re.compile(r"look=cpu$"))
    expect(page.locator(".aa-db-chart")).to_contain_text("Its CPU keeps up")
    expect(page.locator(".aa-db-forecast")).to_have_count(0)
    page.locator(".aa-pagetabs a", has_text="Queries").click()
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("One statement is 58% of its load")
    expect(page.locator(".aa-db-query").first).to_contain_text("SELECT * FROM order_items")
    expect(page.locator(".aa-db-load")).to_contain_text("2 vCPUs")
    expect(page.locator(".aa-db-statement")).to_contain_text("Without it, the busiest moment goes from")
    page.locator(".aa-db-query", has_text="UPDATE orders").click()
    expect(page.locator(".aa-db-statement")).to_contain_text("EXPLAIN UPDATE orders")
    expect(page.locator(".aa-db-statement")).to_contain_text("Another transaction holds the rows it wants")
    assert "query=digest-2" in page.url
    expect(page.locator(".aa-db-questions")).to_contain_text("pg_stat_activity")
    page.locator(".aa-db-question", has_text="What blocks what?").click()
    expect(page.locator(".aa-db-questions pre")).to_contain_text("pg_blocking_pids")
    page.locator(".aa-pagetabs a", has_text="Settings").click()
    expect(page.locator(".aa-db")).to_contain_text("psql \"host=orders-db")


def test_a_database_that_records_no_queries_says_how_to_turn_it_on(page, served):
    _open(page, served, "#/rds/@database/instance%2Flegacy-crm?tab=queries")
    expect(page.locator(".aa-db-dark")).to_contain_text("--enable-performance-insights")
    page.evaluate("location.hash = '#/rds/@database/cluster%2Fcheckout?tab=queries'")
    page.locator(".aa-db-members-pick a", has_text="reader").click()
    expect(page.locator(".aa-db-members-pick .aa-on")).to_contain_text("reader")


def test_a_glue_jobs_runs_narrow_and_its_settings_hide_values(page, served):
    _open(page, served, "#/glue/@job/clickstream-sessions")
    page.locator(".aa-gl-causes a", has_text="Ran out of memory").click()
    expect(page.locator(".aa-gl-run")).to_have_count(6)
    page.get_by_role("button", name="Worked 50").click()
    expect(page.locator(".aa-gl-run")).to_have_count(50)
    page.evaluate("location.hash = '#/glue/@job/finance-month-end?tab=settings'")
    expect(page.locator(".aa-gl-arguments")).to_contain_text("--ledger_db_password")
    expect(page.locator(".aa-gl-arguments")).to_contain_text("not shown")


def test_the_role_list_leads_with_the_role_to_close_and_its_map_narrows_it(page, served):
    _open(page, served, "#/iam")
    expect(page.locator(".aa-iam-lead")).to_contain_text("Close github-deploy first. Any GitHub repository can use")
    names = page.locator(".aa-rl-name")
    expect(names).to_have_count(16)
    expect(names.first).to_have_text("github-deploy")
    page.get_by_role("button", name="AWS services: anything, 2: show them in the list").click()
    expect(names).to_have_text(["platform-automation", "report-api"])
    page.get_by_role("button", name="Show every role").click()
    page.locator("#aa-rl-find").fill("arn:aws:iam::123456789012:role/checkout-api")
    expect(names).to_have_text(["checkout-api"])
    page.locator("#aa-rl-find").fill("")
    page.locator(".aa-iam-chip", has_text="github-deploy").click()
    expect(page).to_have_url(re.compile(r"#/iam/@role/github-deploy$"))


def test_a_roles_page_shows_what_it_opens_and_what_it_never_uses(page, served):
    _open(page, served, "#/iam/@role/acme-lambda-role")
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("Lambda can change DynamoDB")
    expect(page.locator(".aa-iam-tile.aa-idle")).to_contain_text("SQS")
    page.locator(".aa-pagetabs a", has_text="What it can do").click()
    expect(page.locator(".aa-iam-reach")).to_have_count(4)
    page.locator(".aa-iam-reaches button", has_text="Never used").click()
    expect(page.locator(".aa-iam-reach")).to_have_count(1)
    page.locator(".aa-iam-reach-face").click()
    expect(page.locator(".aa-iam-reach-detail")).to_contain_text("sqs:SendMessage")
    page.locator(".aa-pagetabs a", has_text="Who can use it").click()
    expect(page.locator(".aa-iam-trust")).to_contain_text("lambda.amazonaws.com")
    page.locator(".aa-pagetabs a", has_text="Policies").click()
    expect(page.locator(".aa-iam-policy")).to_have_count(4)


def test_a_pasted_refusal_is_asked_of_iam_and_answered_with_the_policy(page, served):
    _open(page, served, "#/iam/@role/acme-lambda-role?tab=check")
    page.get_by_label("What it should do, or the error it got").fill(
        "User: arn:aws:sts::123456789012:assumed-role/acme-lambda-role/orders-etl is not authorized to perform: "
        "s3:PutObject on resource: arn:aws:s3:::acme-raw/a.csv because no identity-based policy allows it")
    expect(page.get_by_label("To what (blank: anything)")).to_have_value("arn:aws:s3:::acme-raw/a.csv")
    page.get_by_role("button", name="Ask IAM").click()
    expect(page.locator(".aa-iam-answer")).to_contain_text("No, it may not s3:PutObject")
    expect(page.locator(".aa-iam-fix")).to_contain_text("aws iam put-role-policy \\ --role-name acme-lambda-role")
    copy = page.locator(".aa-iam-fix .aa-cc").last.get_by_role("button", name="Copy")
    expect(copy).to_have_attribute("title", re.compile(r"^Copy aws iam put-role-policy --role-name acme-lambda-role "))


def test_a_refusal_typed_the_moment_the_check_form_appears_is_kept(page, served):
    page.add_init_script("""
        new MutationObserver((changes, watching) => {
            const box = document.querySelector(".aa-iam-check-form input");
            if (!box) return;
            watching.disconnect();
            box.value = "not authorized to perform: s3:PutObject on resource: arn:aws:s3:::acme-raw/a.csv because";
            box.dispatchEvent(new Event("input", { bubbles: true }));
            window.typedAtOnce = true;
        }).observe(document, { childList: true, subtree: true });
    """)
    _open(page, served, "#/iam/@role/acme-lambda-role?tab=check")
    _wait_until(page, "window.typedAtOnce")
    page.wait_for_timeout(300)
    expect(page.get_by_label("To what (blank: anything)")).to_have_value("arn:aws:s3:::acme-raw/a.csv")


def test_the_vpc_list_leads_with_the_vpc_that_cant_get_out_and_opens_it(page, served):
    _open(page, served, "#/vpc/vpcs")
    rows = page.locator(".aa-vl-row")
    expect(rows.first).to_contain_text("acme-prod")
    expect(rows.first).to_contain_text("Can't get out")
    expect(rows.first).to_contain_text("2 of 3 private get out")
    expect(rows.first).to_contain_text("mostly NAT")
    expect(rows.first.locator(".aa-vl-square.aa-tone-bad")).to_have_count(1)
    expect(page.locator(".aa-vl-banner")).to_contain_text("In acme-prod, private-c has no way out")
    page.locator(".aa-fl-views button", has_text="Can't get out").click()
    expect(rows).to_have_count(1)
    page.locator(".aa-fl-views button", has_text="All").click()
    page.get_by_label("Search the VPCs").fill("sandbox")
    expect(rows).to_have_count(1)
    expect(rows.first).to_contain_text("nothing runs in it")
    page.get_by_label("Search the VPCs").fill("lambda")
    rows.first.locator(".aa-fl-open").click()
    assert _hash(page) == "#/vpc/@vpc/acme-prod"


def test_bedrock_knowledge_bases_open_on_their_list_with_no_menu_beside_it(page, served, plain_service):
    _open(page, served, "#/bedrock_kb")
    expect(page.locator(".aa-fl-row")).to_have_count(4)
    expect(page.locator(".aa-side .aa-cmds")).to_have_count(0)
    expect(page.locator(".aa-side-fold")).to_have_count(0)
    page.locator(".aa-side .aa-svc[href='#/plain']").click()
    expect(page.locator(".aa-side .aa-cmds")).to_be_visible()


def test_a_knowledge_bases_search_tab_searches_compares_and_checks_test_questions(page, served):
    _open(page, served, "#/bedrock_kb/@kb/support-docs?tab=search")
    page.get_by_label("Question to search for").fill("How long do refunds take?")
    page.get_by_label("Question to search for").press("Enter")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("refund-policy.pdf, page 3 matches best")
    expect(page.locator(".aa-kbs-passage")).to_have_count(5)
    expect(page.locator(".aa-kbs-passage mark").first).to_have_text("Refunds")
    expect(page.locator(".aa-report")).to_have_count(0)
    assert _hash(page) == "#/bedrock_kb/@kb/support-docs?tab=search&question=How+long+do+refunds+take?"
    page.get_by_role("button", name="Compare settings").click()
    page.get_by_role("button", name="Compare", exact=True).click()
    expect(page.locator(".aa-ov-verdict")).to_contain_text("Both searches find the same passages")
    expect(page.locator(".aa-kbs-matrix tbody tr")).to_have_count(10)
    page.get_by_role("button", name="Test questions").click()
    box = page.locator(".aa-kbs-form textarea")
    box.fill("How long do refunds take?")
    page.get_by_role("button", name="Check them").click()
    expect(page.locator(".aa-kbs-problem")).to_contain_text("Line 1")
    box.fill("How long do refunds take? | refund-policy.pdf")
    page.get_by_role("button", name="Check them").click()
    expect(page.locator(".aa-ov-verdict")).to_contain_text("The question found its file")
    expect(page.locator(".aa-kbs-case")).to_contain_text("#1")


def test_a_passage_opens_its_file_on_the_files_tab(page, served):
    _open(page, served, "#/bedrock_kb/@kb/support-docs?tab=search&question=refunds")
    page.locator(".aa-kbs-passage a", has_text="refund-policy.pdf").first.click()
    expect(page.locator(".aa-kb-panel")).to_contain_text("refund-policy.pdf")


def test_the_syncs_tab_says_how_they_went_what_each_did_and_how_to_start_the_next(page, served):
    _open(page, served, "#/bedrock_kb/@kb/support-docs?tab=syncs")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("The last sync of docs-s3 left 2 files out")
    expect(page.locator(".aa-kby-sync")).to_have_count(6)
    expect(page.locator(".aa-kby-sync", has_text="nothing indexed")).to_contain_text("s3:GetObject")
    expect(page.locator(".aa-kb-syncs code").first).to_contain_text("start-ingestion-job")
    expect(page.locator(".aa-report")).to_have_count(0)
    page.locator(".aa-ov-verdict a", has_text="Failed files").click()
    expect(page.locator(".aa-kb-file")).to_have_count(2)


def test_a_knowledge_bases_chat_tab_answers_from_it_and_keeps_the_conversation_between_tabs(page, served):
    _open(page, served, "#/bedrock_kb/@kb/support-docs")
    tabs = page.locator(".aa-pagetabs")
    tabs.get_by_role("link", name="Chat").click()
    expect(page.locator(".aa-chat-empty h2")).to_have_text("Ask support-docs a question")
    expect(page.get_by_role("button", name="Knowledge base")).to_have_count(0)
    expect(page.get_by_role("button", name="Model")).to_contain_text("Claude Haiku 4.5")
    expect(page.locator(".aa-pagetitle")).to_be_in_viewport()
    box = page.get_by_label("Your question")
    box.fill("How do refunds work?")
    box.press("Enter")
    expect(page.get_by_role("button", name="Stop", exact=True)).to_be_visible()
    tabs.get_by_role("link", name="Files").click()
    expect(page.locator(".aa-kb-file").first).to_be_visible(timeout=20_000)
    tabs.get_by_role("link", name="Chat").click()
    answer = page.locator(".aa-chat-answer .aa-bk-answer")
    expect(answer).to_contain_text("Refunds are issued", timeout=20_000)
    expect(page.locator(".aa-chat-facts")).to_have_count(1, timeout=20_000)
    answer.locator(".aa-md-mark").first.click()
    expect(page.get_by_role("complementary", name="Sources")).to_be_visible()
    expect(tabs).to_be_in_viewport()

    page.evaluate("location.hash = '#/bedrock_kb/@kb/hr-policies?tab=chat'")
    expect(page.locator(".aa-chat-empty h2")).to_have_text("Ask hr-policies a question")
    expect(page.get_by_role("button", name="History")).to_have_count(0)
    page.evaluate("location.hash = '#/bedrock_kb/@kb/support-docs?tab=chat'")
    page.get_by_role("button", name="History").click()
    page.locator(".aa-chat-earlier").first.click()
    expect(page.locator(".aa-chat-question")).to_have_text("How do refunds work?")


def test_a_question_in_the_address_waits_in_the_chat_tabs_box(page, served):
    _open(page, served, "#/bedrock_kb/@kb/support-docs?tab=search&question=How+long+do+refunds+take?")
    page.get_by_role("link", name="Ask it in the chat").click()
    expect(page.get_by_label("Your question")).to_have_value("How long do refunds take?")
    expect(page.locator(".aa-pagetabs .aa-on")).to_have_text("Chat")
    expect(page.locator(".aa-chat-question")).to_have_count(0)


def test_the_chat_tab_of_a_knowledge_base_that_isnt_there_says_so_and_asks_no_other(page, served):
    _open(page, served, "#/bedrock_kb/@kb/no-such-kb?tab=chat")
    expect(page.locator(".aa-chat")).to_contain_text("There's no knowledge base called no-such-kb")
    expect(page.get_by_label("Your question")).to_be_disabled()


def test_the_knowledge_base_list_leads_with_the_failed_one_and_opens_one(page, served):
    _open(page, served, "#/bedrock_kb/kbs")
    rows = page.locator(".aa-fl-row")
    expect(rows).to_have_count(4)
    expect(rows.first).to_contain_text("legacy-faq")
    expect(rows.first).to_contain_text("Failed")
    expect(rows.nth(1)).to_contain_text("Files failed")
    expect(rows.last).to_contain_text("hr-policies")
    page.locator(".aa-fl-views button", has_text="Nothing to search").click()
    expect(rows).to_have_count(2)
    page.locator(".aa-fl-views button", has_text="All").click()
    page.get_by_label("Search the knowledge bases").fill("opensearch")
    expect(rows).to_have_count(1)
    rows.first.locator(".aa-fl-open").click()
    chat = page.locator(".aa-fl-analyze").get_by_role("link", name="Chat")
    expect(chat).to_have_attribute("href", "#/bedrock_kb/@kb/support-docs?tab=chat")
    page.locator(".aa-fl-analyze-go").click()
    expect(page.locator(".aa-fl-fixes")).to_contain_text("2 files failed to index")
    rows.first.get_by_text("support-docs", exact=True).click()
    _wait_until(page, "location.hash.startsWith('#/bedrock_kb/@kb/support-docs')")


def test_an_apis_other_tabs_say_why_calls_failed_and_how_the_stages_differ(page, served):
    _open(page, served, "#/apigateway/@api/orders-api?tab=errors&stage=prod")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("POST /orders")
    expect(page.locator(".aa-ag-cause").first).to_contain_text("504")
    page.locator(".aa-pagetabs a, .aa-pagetabs button", has_text="Performance").first.click()
    expect(page.locator(".aa-ov-verdict")).to_contain_text("29")
    page.locator(".aa-pagetabs a, .aa-pagetabs button", has_text="Calls").first.click()
    calls = page.locator(".aa-ag-call")
    expect(calls.first).to_be_visible()
    page.locator(".aa-chip", has_text="Server errors").click()
    expect(calls.first).to_contain_text("POST /orders")
    expect(page.locator(".aa-ag-detail")).to_contain_text("Open the Lambda run")
    page.locator(".aa-pagetabs a, .aa-pagetabs button", has_text="Routes").first.click()
    expect(page.locator(".aa-ag-route-open")).to_contain_text("orders-etl")
    page.locator(".aa-pagetabs a, .aa-pagetabs button", has_text="Stages").first.click()
    expect(page.locator(".aa-ov-verdict")).to_contain_text("dev has 3 settings to change")
    expect(page.locator(".aa-ag-stages")).to_contain_text("X-Ray tracing")


def test_nim_finds_out_why_a_pasted_error_happened_and_keeps_it_out_of_the_address(page, served):
    _open(page, served, "#/apigateway/@api/orders-api?tab=why&stage=prod")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("Tell me what the caller saw")
    page.get_by_label("What the caller saw").fill('POST /prod/orders\n504 {"message": "Endpoint request timed out"}')
    page.get_by_role("button", name="Find out why").click()
    expect(page.locator(".aa-why-reason").first).to_be_visible()
    expect(page.locator(".aa-gate-bad")).to_contain_text("Backend")
    expect(page.locator(".aa-chip.aa-on")).to_have_text("504 Endpoint request timed out")
    assert "timed" not in page.url
    page.locator(".aa-chip", has_text="403 Missing Authentication Token").click()
    _wait_until(page, "location.hash.includes('kind=missing-route')")
    expect(page.locator(".aa-gate[aria-pressed=true]")).to_contain_text("Address")


def test_a_test_call_goes_only_when_sent_and_its_token_stays_in_the_page(page, served):
    sent = SERVED_VIEWS["apigateway"].core.api_transport.sent
    before = len(sent)
    _open(page, served, "#/apigateway/@api/orders-api?tab=test&stage=prod&route=GET+%2Forders")
    expect(page.locator(".aa-test-form")).to_contain_text("never saved or logged")
    page.locator(".aa-test-form input[type=password]").fill("page-only-token")
    assert len(sent) == before
    page.locator(".aa-test-send").click()
    expect(page.locator(".aa-test-answer")).to_be_visible()
    expect(page.locator(".aa-gates-panel h2")).to_have_text("How far it got")
    assert len(sent) == before + 1
    assert "page-only-token" not in page.url
    assert "page-only-token" not in page.evaluate("JSON.stringify([{...localStorage}, {...sessionStorage}])")
    expect(page.locator(".aa-test-answer")).not_to_contain_text("page-only-token")
    page.locator(".aa-test-route", has_text="DELETE").click()
    expect(page.locator(".aa-test-form")).to_contain_text("never sent from here")
    expect(page.locator(".aa-test-send")).to_have_count(0)
    expect(page.locator(".aa-test-answer")).to_have_count(0)


def test_the_check_up_opens_a_cell_and_calls_the_safe_routes_when_asked(page, served):
    _open(page, served, "#/apigateway/@api/orders-api?tab=checkup&stage=prod")
    cells = page.locator(".aa-checkup-cell")
    expect(cells.first).to_be_visible()
    expect(page.locator(".aa-checkup-cell[aria-pressed=true]")).to_have_count(1)
    page.locator(".aa-checkup tbody tr", has_text="GET /health").locator(".aa-checkup-cell").first.click()
    _wait_until(page, "decodeURIComponent(location.hash).replaceAll('+', ' ').includes('cell=GET /health|stage')")
    expect(page.locator(".aa-nim-note")).to_contain_text("GET /health")
    page.get_by_role("button", name="safe route").click()
    expect(page.locator(".aa-checkup thead")).to_contain_text("Called just now")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("I just called")


def test_what_changed_compares_two_stages(page, served):
    _open(page, served, "#/apigateway/@api/orders-api?tab=changes&stage=prod")
    expect(page.locator(".aa-ov-verdict")).to_be_visible()
    page.get_by_role("button", name="Compare with dev").click()
    _wait_until(page, "location.hash.includes('other=dev')")
    expect(page.locator("section[aria-label='Edits and stages'] h2")).to_have_text("dev, against prod")


def test_an_apis_overview_leads_to_the_tab_that_answers(page, served):
    _open(page, served, "#/apigateway/@api/orders-api")
    expect(page.locator(".aa-api-way")).to_have_count(4)
    page.locator(".aa-api-way", has_text="It worked before").click()
    _wait_until(page, "location.hash.includes('tab=changes')")


def test_an_execution_opens_in_a_tab_of_its_own_with_everything_on_one_page(page, served):
    listed = "#/stepfunctions/@machine/order-pipeline?tab=executions&execution=ord-7f3a"
    page.goto(f"{served}/?token={TOKEN}{listed}")
    page.locator(".aa-sfn-own-tab").click()
    page.wait_for_selector(".aa-sfn-bench")
    assert "#/stepfunctions/@execution/ord-7f3a?machine=order-pipeline" in page.url
    assert page.locator(".aa-tab", has_text="order-pipeline").count() == 1
    assert page.locator(".aa-tab", has_text="ord-7f3a").count() == 1
    assert "Failed at LoadOrders" in page.locator(".aa-ov-verdict").inner_text()
    picked = page.locator(".aa-sfn-picked")
    assert "LoadOrders" in picked.inner_text() and "KeyError" in picked.inner_text()
    for part in (".aa-sfn-graph", ".aa-sfn-time", ".aa-sfn-io", ".aa-sfn-commands"):
        assert page.locator(part).is_visible()
    expect(picked.locator(".aa-sfn-data")).to_contain_text("order_id")
    picked.get_by_role("button", name="Output").click()
    expect(picked.locator(".aa-sfn-data")).to_contain_text("No output: it didn't finish with one.")
    expect(picked.locator(".aa-sfn-data")).not_to_contain_text("order_id")
    page.locator(".aa-sfn-path .aa-sfn-box", has_text="ChargeCard").last.click()
    picked.get_by_text("3 tries").wait_for()
    page.keyboard.press("j")
    picked.locator("h4", has_text="LoadOrders").wait_for()
    page.reload()
    picked.locator("h4", has_text="LoadOrders").wait_for()


@pytest.fixture
def live_order(served) -> Iterator[str]:
    """
    An execution of order-fulfilment that began 9 seconds ago and fails 12 seconds from now, as its page's address.
    """
    clients = SERVED_VIEWS["stepfunctions"].core._clients
    states = clients["stepfunctions"]
    began = datetime.now(timezone.utc) - timedelta(seconds=9)
    logs = boto3.client("logs", region_name="us-east-1")
    fake_live_execution.seed_live(clients, logs, {"ord-live": ("fails", began)})
    yield "#/stepfunctions/@execution/ord-live?machine=order-fulfilment"
    states.machines.pop(fake_live_execution.MACHINE)
    states.runs[:] = [run for run in states.runs if run.machine != fake_live_execution.MACHINE]


def test_a_running_execution_is_watched_with_its_logs_side_by_side(page, served, live_order):
    _open(page, served, live_order)
    expect(page.locator(".aa-pagetabs .aa-on", has_text="Logs")).to_be_visible()
    expect(page.locator(".aa-lx-live")).to_have_text("Live")
    lanes = page.locator(".aa-lx-section", has_text="Prepare").locator(".aa-lx-lane")
    expect(lanes).to_have_count(3)
    expect(page.locator(".aa-lx-log")).to_contain_text("payment authorised")
    page.locator(".aa-lx-play").click()
    expect(page.locator(".aa-lx-live")).to_contain_text("Back to live")
    page.keyboard.press("l")
    expect(page.locator(".aa-lx-live")).to_have_text("Live")
    expect(page.locator(".aa-lx-headline")).to_contain_text("Failed at ResizeImage", timeout=30_000)
    page.get_by_text("Show the line").click()
    expect(page.locator(".aa-lx-line.aa-lit")).to_contain_text("signal: killed")
    page.locator(".aa-lx-item.aa-bad").click()
    drawer = page.locator(".aa-lx-drawer")
    expect(drawer).to_contain_text("2 tries")
    expect(drawer).to_contain_text("image-07.png")
    page.keyboard.press("Escape")
    expect(drawer).to_have_count(0)
    page.locator(".aa-lx-find input").fill("warehouses")
    expect(page.locator(".aa-lx-section")).to_have_count(1)
    page.locator(".aa-lx-find input").fill("")
    page.get_by_role("button", name="One stream").click()
    expect(page.locator(".aa-lx-row").first).to_be_visible()


def _pick(page, label, option):
    """
    Picks an option of one of the page's own menus by its words.
    """
    page.get_by_role("button", name=label).click()
    page.get_by_role("menuitemradio", name=option, exact=True).click()


def test_a_table_opens_from_the_list_and_shows_how_to_ask_it_for_items(page, served):
    _open(page, served, "#/dynamodb")
    page.locator(".aa-tl-row", has_text="orders").get_by_role("link").click()
    assert _hash(page) == "#/dynamodb/@table/orders"
    expect(page.locator(".aa-ov-verdict")).to_contain_text("Point-in-time recovery is off")
    paths = page.locator(".aa-ddb-path")
    expect(paths).to_have_count(2)
    expect(paths.nth(1)).to_contain_text("Give a status to get its items in created order")
    paths.nth(1).get_by_role("link").click()
    expect(page.get_by_role("button", name="Which key to ask by")).to_contain_text("by-status")


def test_dynamodb_opens_on_its_tables_the_worst_first(page, served):
    _open(page, served, "#/dynamodb")
    rows = page.locator(".aa-tl-row")
    expect(page.locator(".aa-tl-spark")).to_be_visible(timeout=20_000)
    expect(rows).to_have_count(3)
    expect(rows.first).to_contain_text("sessions")
    expect(rows.first).to_contain_text("Throttled")
    expect(page.locator(".aa-tl-banner")).to_contain_text("throttle events")
    expect(page.locator(".aa-side-body")).to_have_count(0)
    page.get_by_role("button", name="Table", exact=True).click()
    expect(rows.first).to_contain_text("counters")
    page.get_by_label("Search the tables").fill("by-status")
    expect(rows).to_have_count(1)
    expect(rows.first).to_contain_text("orders")


@pytest.mark.parametrize(("report", "opens"), [
    ("tables?run=1", "#/dynamodb/tables"), ("sample?table=orders&run=1", "#/dynamodb/@table/orders?tab=items&spread=1"),
    ("value_counts?table=orders&attribute=status", "#/dynamodb/@table/orders?tab=schema&attr=status"),
    ("count", "#/dynamodb"),
])
def test_an_old_dynamodb_report_opens_the_page_that_does_it(page, served, report, opens):
    _open(page, served, f"#/dynamodb/{report}")
    _wait_until(page, "start => location.hash.startsWith(start)", arg=opens)
    expect(page.locator(".aa-report, .aa-command")).to_have_count(0)


def test_a_table_is_counted_and_its_values_and_largest_items_looked_for(page, served):
    _open(page, served, "#/dynamodb/@table/orders?tab=items")
    more = page.get_by_role("button", name="More for these items")
    more.click()
    page.get_by_role("menuitem", name="Look across the whole table").click()
    expect(page.get_by_text("A few items from each part of the table.", exact=False)).to_be_visible()
    more.click()
    page.get_by_role("menuitem", name="Count every item").click()
    expect(page.get_by_label("Count every item")).to_contain_text("Counting reads every item")
    page.get_by_role("button", name="Count", exact=True).click()
    expect(page.locator(".aa-ddb-counted")).to_have_text("408 items")
    _open(page, served, "#/dynamodb/@table/orders?tab=schema&n=200&attr=status")
    counted = page.locator(".aa-ddb-counted-values")
    counted.get_by_role("button", name="Every item").click()
    expect(counted.locator("li")).to_have_count(4)
    expect(counted).to_contain_text("408 items read, all there are")
    largest = page.get_by_label("Largest items")
    largest.get_by_role("button", name="Every item").click()
    expect(largest).to_contain_text("USER#999 / EXPORT")


def test_a_select_runs_on_a_tables_page_and_its_items_open(page, served):
    _open(page, served, "#/dynamodb/@table/orders?tab=partiql")
    how = page.locator(".aa-ddb-how")
    page.get_by_role("button", name="Any items").click()
    expect(how).to_contain_text("goes through the whole table")
    page.get_by_role("button", name="By pk", exact=True).click()
    page.get_by_label("Value 1").fill("USER#1")
    expect(how).to_contain_text("reads only the items with that key")
    page.keyboard.press("Enter")
    rows = page.locator(".aa-ddb-row")
    expect(rows).to_have_count(13)
    rows.first.click()
    page.get_by_role("button", name="JSON", exact=True).click()
    expect(page.get_by_label("Item", exact=True)).to_contain_text("partition key, string")
    page.reload()
    expect(page.get_by_label("Value 1")).to_have_value("USER#1")
    page.get_by_label("The SELECT to run").fill("DELETE FROM orders")
    expect(page.get_by_text("Only a SELECT runs here", exact=False)).to_be_visible()
    expect(page.get_by_role("button", name="Run", exact=True)).to_be_disabled()


def test_a_tables_items_are_asked_for_by_key_filtered_and_opened_whole(page, served):
    _open(page, served, "#/dynamodb/@table/orders?tab=items")
    rows = page.locator(".aa-ddb-row")
    expect(rows).to_have_count(50)
    page.get_by_role("button", name="More items").click()
    expect(rows).to_have_count(100)
    page.get_by_label("pk, a string").fill("USER#1")
    _pick(page, "How sk compares", "starts with")
    page.get_by_label("sk value").fill("ORDER#")
    page.keyboard.press("Enter")
    expect(rows).to_have_count(12)
    page.get_by_role("button", name="Filter", exact=True).click()
    page.get_by_label("Attribute to filter by").fill("status")
    page.get_by_label("Value to filter by").fill("failed")
    page.keyboard.press("Enter")
    expect(page.locator(".aa-ddb-read")).to_contain_text("of 12 read")
    rows.first.click()
    item = page.get_by_label("Item", exact=True)
    expect(item.get_by_role("link", name="All with status = failed")).to_be_visible()
    item.get_by_role("button", name="JSON", exact=True).click()
    expect(item).to_contain_text("partition key, string")
    page.keyboard.press("Escape")
    expect(item).to_have_count(0)
    page.reload()
    expect(page.get_by_label("pk, a string")).to_have_value("USER#1")
    expect(rows.first).to_contain_text("USER#1")


PAYLOADS = "#/dynamodb/@table/orders?tab=items&pk=USER%237"


def test_a_tables_payloads_are_read_by_what_is_in_them(page, served):
    _open(page, served, PAYLOADS)
    rows = page.locator(".aa-ddb-row")
    expect(rows.nth(1).locator(".aa-pl-kind")).to_have_text("XML")
    rows.first.click()
    item = page.get_by_label("Item", exact=True)
    expect(item).to_contain_text("text holding JSON")
    expect(item.locator(".aa-pl-table")).to_contain_text("Running shoes")
    item.get_by_role("button", name="customer").click()
    item.get_by_role("button", name="total").click()
    expect(item.locator(".aa-pl-reach")).to_contain_text('json.loads(json.loads(item["event"])["Message"])["order"]')
    page.keyboard.press("ArrowDown")
    expect(item).to_contain_text("ORDER#0001")
    item.get_by_role("button", name="failure").click()
    expect(item.locator(".aa-pl-trace")).to_contain_text("where your code stopped")
    rows.nth(3).click()
    expect(item.locator(".aa-pl-how")).to_contain_text("base64")


def test_a_list_of_one_record_is_a_table_like_a_list_of_several(page, served):
    _open(page, served, PAYLOADS)
    page.get_by_role("button", name="More for these items").click()
    page.get_by_role("menuitem", name="Paste a payload to read").click()
    page.get_by_label("The payload to read").fill('{"lines": [{"sku": "A1", "qty": 2}], "prefs": {"theme": "dark"}}')
    page.get_by_role("button", name="Read it").click()

    table = page.locator(".aa-pl-table")
    expect(table.locator("th")).to_have_text(["sku", "qty"])
    expect(table.locator("tbody tr")).to_have_count(1)
    table.get_by_role("button", name="A1").click()
    expect(page.locator(".aa-pl-reach")).to_contain_text('["lines"][0]["sku"]')
    theme = page.locator(".aa-pl-line", has_text="theme").last
    assert theme.evaluate("line => getComputedStyle(line).borderBottomWidth") == "1px", "a lone pair is ruled too"


def test_a_search_looks_inside_payloads_and_two_are_compared(page, served):
    _open(page, served, PAYLOADS)
    rows = page.locator(".aa-ddb-row")
    expect(rows).to_have_count(11)
    page.keyboard.press("/")
    page.keyboard.type("payment_failed")
    expect(rows).to_have_count(1)
    expect(page.locator(".aa-ddb-matches")).to_contain_text("1 item with")
    page.get_by_label("Find in these items").fill("")
    rows.first.click()
    page.get_by_role("button", name="Compare", exact=True).click()
    rows.nth(3).click()
    compared = page.locator(".aa-pl-compared")
    expect(compared).to_contain_text("3 values changed")
    expect(compared).to_contain_text("397.5")


def test_the_columns_picked_for_a_table_are_remembered(page, served):
    _open(page, served, PAYLOADS)
    heads = page.locator(".aa-ddb-items th")
    expect(heads.filter(has_text="note")).to_have_count(1)
    page.get_by_role("button", name=re.compile("^Columns")).click()
    page.get_by_role("checkbox", name="vip").check()
    page.get_by_role("checkbox", name="note").uncheck()
    page.reload()
    expect(heads.filter(has_text="vip")).to_have_count(1)
    expect(heads.filter(has_text="note")).to_have_count(0)
    page.locator(".aa-ddb-row", has_text="24 rows").click()
    table = page.locator(".aa-pl-table")
    expect(table).to_contain_text("24 rows, 99 columns, showing the 7")
    table.get_by_role("button", name="Columns").click()
    table.get_by_label("Find a column").fill("feature_42")
    table.get_by_role("checkbox", name="feature_42").check()
    page.reload()
    expect(table).to_contain_text("showing the 8 you picked")


RUN_LOGS = "order-run-logs"
RUN = "6513270e-269e-4d37-b2a7-4de452e6b438"


@pytest.fixture
def run_logs(served):
    """
    A table whose items are a run's log lines, under keys that all start with the run's ID.
    """
    tables = boto3.client("dynamodb", region_name="us-east-1")
    keys = {"order_id": "HASH", "log_key": "RANGE"}
    tables.create_table(TableName=RUN_LOGS, BillingMode="PAY_PER_REQUEST",
                        KeySchema=[{"AttributeName": name, "KeyType": kind} for name, kind in keys.items()],
                        AttributeDefinitions=[{"AttributeName": name, "AttributeType": "S"} for name in keys])
    lines = [("unzip", "INFO", "Reading s3://acme-raw/orders/batch-118.zip"), ("unzip", "INFO", "Found 6 files"),
             ("price", "INFO", "Pricing 12 lines"),
             ("price", "ERROR", "KeyError: 'tax_code'\nTraceback, in price\n  code = line['tax_code']")]
    for second, (step, level, message) in enumerate(lines, start=45):
        time = f"2026-12-30T07:24:{second}.000Z"
        item = {"order_id": "40-26", "log_key": f"{RUN}#{time}#{second:06d}", "execution": RUN, "time": time,
                "execution_started": "2026-12-30T07:24:44.000Z", "step": step, "level": level, "message": message}
        tables.put_item(TableName=RUN_LOGS, Item={name: {"S": value} for name, value in item.items()})
    yield RUN_LOGS
    tables.delete_table(TableName=RUN_LOGS)


def test_a_table_of_log_lines_reads_as_a_timeline(page, served, run_logs):
    _open(page, served, f"#/dynamodb/@table/{run_logs}?tab=items")
    timeline = page.locator(".aa-ddb-timeline")
    expect(timeline.locator("h3")).to_have_text(["unzip", "price"])
    expect(timeline).to_contain_text("started 30 Dec 2026, 07:24:44 UTC")
    timeline.get_by_role("button", name=re.compile("KeyError")).click()
    expect(timeline).to_contain_text("code = line['tax_code']")
    page.get_by_role("button", name="Table", exact=True).click()
    expect(page.locator(".aa-ddb-items tbody tr").first).to_contain_text("…2026-12-30T07:24:45")
    page.reload()
    expect(page.locator(".aa-ddb-items")).to_be_visible()


def test_an_open_log_line_leads_with_what_it_says(page, served, run_logs):
    _open(page, served, f"#/dynamodb/@table/{run_logs}?tab=items")
    page.locator(".aa-ddb-row").first.click()
    page.get_by_role("button", name="Open the item").click()
    item = page.get_by_label("Item", exact=True)
    expect(item.get_by_role("heading", level=2)).to_have_text("Reading s3://acme-raw/orders/batch-118.zip")
    expect(item.get_by_role("link", name="s3://acme-raw/orders/batch-118.zip")).to_have_attribute(
        "href", re.compile("^#/s3/@file/"))
    expect(item.get_by_label("Key", exact=True)).to_contain_text(f"execution {RUN}")
    expect(item.locator(".aa-ddb-same summary")).to_contain_text("The same in all 4 items read: execution")
    page.keyboard.press("ArrowDown")
    expect(item.get_by_role("heading", level=2)).to_have_text("Found 6 files")


def test_a_huge_column_keeps_to_its_place_and_opens_under_its_row(page, served):
    line = "The parcel left the warehouse on time but came back. "
    rows = [{"id": at, "customer": f"C-{at}", "status": "paid", "total": at * 2, "notes": line * times}
            for at, times in enumerate([2_000, 1, 40], start=1)]
    rows[0]["notes"] += "THE VERY END"
    _open(page, served, PAYLOADS)
    page.get_by_role("button", name="More for these items").click()
    page.get_by_role("menuitem", name="Paste a payload to read").click()
    page.get_by_label("The payload to read").fill(json.dumps(rows))
    page.get_by_role("button", name="Read it").click()

    table = page.locator(".aa-pl-table")
    expect(table.locator("tbody tr")).to_have_count(3)
    assert table.evaluate("each => [...each.querySelectorAll('*')].every(one => one.clientWidth === 0 "
                          "|| !['auto', 'scroll'].includes(getComputedStyle(one).overflowX) "
                          "|| one.scrollWidth <= one.clientWidth)"), "the other columns stay in view"
    assert table.locator("tbody tr").first.bounding_box()["height"] < 40

    table.get_by_role("button", name="The parcel left").first.click()
    whole = page.locator(".aa-pl-cell")
    expect(whole).to_contain_text("notes")
    expect(whole).to_contain_text("characters")
    whole.get_by_label("Close the cell").click()
    expect(whole).to_have_count(0)


def test_a_pasted_payload_is_read_without_being_sent(page, served):
    _open(page, served, PAYLOADS)
    page.get_by_role("button", name="More for these items").click()
    page.get_by_role("menuitem", name="Paste a payload to read").click()
    sent = []
    page.on("request", lambda request: sent.append(request.url))
    page.get_by_label("The payload to read").fill("route: express\nsteps:\n  - name: pick\n    timeout: 30\n")
    page.get_by_role("button", name="Read it").click()
    expect(page.locator(".aa-pl-try .aa-pl-tree").first).to_contain_text("express")
    assert not [url for url in sent if "/api/dynamodb" in url]


def test_the_code_that_reads_the_same_items_is_there_to_copy(page, served):
    _open(page, served, "#/dynamodb/@table/orders?tab=items&pk=USER%231")
    page.get_by_role("button", name="More for these items").click()
    page.get_by_role("menuitem", name="Code for this read").click()
    code = page.locator(".aa-ddb-snippets")
    expect(code).to_contain_text('Key("pk").eq("USER#1")')
    code.get_by_role("button", name="JavaScript").click()
    expect(code).to_contain_text("paginateQuery")
    page.locator(".aa-ddb-row").first.click()
    item = page.get_by_label("Item", exact=True)
    item.get_by_role("button", name="Code", exact=True).click()
    expect(item).to_contain_text("GetCommand")


def test_a_query_asked_by_picking_fields(page, served):
    _open(page, served, "#/dynamodb/@table/orders")
    page.get_by_role("link", name="Pick fields instead").click()
    ask = page.get_by_role("button", name="Get the query")
    expect(ask).to_be_disabled()
    page.get_by_role("button", name="Add status", exact=True).click()
    value = page.get_by_label("Value to ask by")
    expect(value).to_be_focused()
    page.keyboard.type("failed")
    page.get_by_label("Attribute to order by").fill("created")
    _pick(page, "Which end comes first", "highest or newest first")
    page.get_by_label("How many items").fill("5")
    page.keyboard.press("Enter")
    card = page.locator(".aa-qw-card")
    expect(card).to_contain_text("Query the index by-status")
    expect(card).to_contain_text("Tried: 5 items, 1 read unit")
    expect(card.locator("pre").first).to_contain_text("KeyConditionExpression")
    expect(card.locator(".aa-ddb-others")).to_contain_text("it needs an exact pk, which you don't have")
    card.get_by_role("button", name="See what it finds").click()
    expect(card.locator(".aa-ddb-row")).to_have_count(5)
    page.reload()
    expect(value).to_have_value("failed")
    page.get_by_role("button", name="Go on in words").click()
    expect(page.get_by_label("What you want")).to_have_value(
        "5 items where status is failed, by created, highest or newest first. ")
    page.get_by_role("button", name="Pick fields").click()
    expect(value).to_have_value("failed")


def test_the_query_forms_menus_are_the_pages_own(page, served):
    _open(page, served, "#/dynamodb/@table/orders?tab=query&mode=fields")
    expect(page.get_by_role("button", name="Add status", exact=True)).to_be_visible()
    expect(page.locator(".aa-ddb-need select, .aa-ddb-need datalist")).to_have_count(0)
    field = page.get_by_role("combobox", name="Attribute to ask by")
    field.click()
    fields = page.get_by_role("listbox", name="Attribute to ask by")
    expect(fields.get_by_role("group", name="Part of a key").get_by_role("option")).to_have_count(4)
    field.press_sequentially("to")
    expect(fields.get_by_role("option")).to_have_text(re.compile("^total"))
    field.press("Enter")
    expect(field).to_have_value("total")
    expect(fields).to_have_count(0)
    field.fill("nowhere")
    expect(fields).to_contain_text("You can still use it")
    field.press("Escape")
    expect(field).to_have_value("nowhere")
    compares = page.get_by_role("button", name="How the ask compares")
    compares.press("ArrowDown")
    menu = page.get_by_role("menu", name="How the ask compares")
    expect(menu.get_by_role("menuitemradio", name="is", exact=True)).to_be_focused()
    about = page.locator(".aa-om-box > p")
    expect(about).to_contain_text("when the field is a partition key")
    page.keyboard.press("c")
    expect(about).to_contain_text("No key can answer this alone")
    page.keyboard.press("Enter")
    expect(menu).to_have_count(0)
    expect(compares).to_have_text("contains")
    expect(compares).to_be_focused()
    _pick(page, "How the ask compares", "is missing")
    expect(page.get_by_label("Value to ask by")).to_have_count(0)


def test_a_long_menu_is_searched_and_stays_inside_the_window(page, served):
    _open(page, served, "#/lambda_functions/@function/report-api?tab=logs&since=24h")
    expect(page.locator(".aa-run-row").first).to_be_visible()
    page.get_by_role("button", name="Group by: ").click()
    find = page.get_by_label("Find in Group by")
    expect(find).to_be_focused()
    box = page.locator(".aa-om-box").bounding_box()
    size = page.viewport_size
    assert box["x"] >= 0 and box["x"] + box["width"] <= size["width"]
    assert box["y"] >= 0 and box["y"] + box["height"] <= size["height"]
    find.press_sequentially("region")
    expect(page.get_by_role("menuitemradio")).to_have_count(1)
    find.press("Enter")
    expect(page.locator(".aa-runs-group").first).to_be_visible()
    assert "group=query.region" in _hash(page)


def test_home_picks_the_service_to_search_from_its_own_menu(page, served):
    _open(page, served, "#/")
    chosen = page.get_by_role("button", name="Service to search")
    chosen.click()
    options = page.get_by_role("menu", name="Service to search").get_by_role("menuitemradio")
    expect(options.locator("img")).to_have_count(options.count())
    page.keyboard.press("Escape")
    _pick(page, "Service to search", "DynamoDB")
    expect(chosen).to_have_text("DynamoDB")
    expect(page.get_by_label("Search DynamoDB")).to_be_visible()


def test_an_example_to_pick_is_asked_with_a_click(page, served):
    _open(page, served, "#/dynamodb/@table/orders?tab=query&mode=fields")
    page.locator(".aa-qf-examples button", has_text="20 items where status is").click()
    expect(page.locator(".aa-qw-card")).to_contain_text("Query the index by-status")


def test_the_query_tab_designs_the_index_that_is_missing(page, served):
    _open(page, served, "#/dynamodb/@table/orders?tab=advisor&known=%5B%5B%22email%22%2C%22%3D%22%2C%22user1%40example.com%22%5D%5D")
    card = page.locator(".aa-qw-card")
    expect(card).to_contain_text("No key fits")
    expect(card).to_contain_text("1 of 408 items")
    index = card.get_by_label("An index on email would make it cheaper")
    expect(index.locator("pre").first).to_be_hidden()
    index.locator("summary").click()
    expect(index).to_contain_text("aws dynamodb update-table \\ --table-name orders")
    expect(index).to_contain_text("by-email")
    page.get_by_label("Value to ask by").fill("")
    expect(page.get_by_text("Give an example value for email.")).to_be_visible()


def test_the_overview_asks_the_query_writer_in_plain_words(page, served):
    _open(page, served, "#/dynamodb/@table/orders")
    ask = page.get_by_label("Ask for a query")
    expect(ask.get_by_role("button", name="The 20 newest for one status, by created")).to_be_visible()
    ask.get_by_label("What you want from the table").fill("The latest failed orders, newest first")
    page.keyboard.press("Enter")
    card = page.locator(".aa-qw-card")
    expect(card).to_contain_text("Failed orders of the last six months, newest first", timeout=30_000)
    expect(card).to_contain_text("Query on the index by-status")
    expect(card.locator("pre").first).to_contain_text("KeyConditionExpression")
    card.get_by_role("button", name="See what it finds").click()
    expect(card.locator(".aa-ddb-row").first).to_contain_text("failed")
    page.reload()
    expect(page.locator(".aa-qw-card")).to_contain_text("Failed orders")
    expect(page.locator(".aa-qw-turn")).to_have_count(1)
    page.get_by_role("button", name="Start over").click()
    expect(page.get_by_role("heading", name="What do you want from orders?")).to_be_visible()


def test_the_query_writer_says_what_is_wrong_with_a_query_and_why(page, served):
    _open(page, served, "#/dynamodb/@table/orders")
    page.get_by_role("link", name="Check a query of mine").click()
    expect(page.get_by_role("button", name="Ask", exact=True)).to_be_disabled()
    page.get_by_label("Your query").fill('table.query(KeyConditionExpression=Key("status").eq("failed"))')
    page.get_by_label("The error it gave").fill("ValidationException: Query condition missed key schema element: pk")
    page.get_by_role("button", name="Ask", exact=True).click()
    wrong = page.get_by_label("What was wrong")
    expect(wrong).to_contain_text("It gives status to the table, whose keys are pk and sk", timeout=30_000)
    expect(page.locator(".aa-qw-pasted").first).to_contain_text("KeyConditionExpression")
    page.get_by_role("button", name="Why this way?").click()
    expect(page.locator(".aa-qw-turn")).to_have_count(2, timeout=30_000)
    expect(page.locator(".aa-qw-turn").last).to_contain_text("partition key")
    expect(wrong).to_be_visible()
    page.get_by_label("What you want").fill("What did each customer spend in total?")
    page.keyboard.press("Enter")
    expect(page.get_by_label("The whole program")).to_contain_text("defaultdict", timeout=30_000)
    page.get_by_label("Versions").get_by_role("button", name="1").click()
    expect(wrong).to_be_visible()
    page.get_by_role("button", name="Start over").click()
    expect(page.locator(".aa-qw-start")).to_be_visible()


def test_a_tables_schema_shows_what_each_kind_of_item_holds(page, served):
    _open(page, served, "#/dynamodb/@table/orders?tab=schema")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("'amount' is a number in 366 items but a string in 1")
    rows = page.locator(".aa-ddb-attr")
    expect(rows).to_have_count(23)
    page.locator(".aa-ddb-kind", has_text="PROFILE").click()
    expect(rows).to_have_count(9)
    page.get_by_label("Find an attribute").fill("city")
    expect(rows).to_have_count(1)
    rows.first.click()
    panel = page.get_by_label("Attribute", exact=True)
    expect(panel).to_contain_text("In 40 of 408 items")
    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)
    page.get_by_role("link", name="See the odd items").click()
    expect(page.locator(".aa-ddb-row")).to_have_count(1)
    expect(page.get_by_role("button", name="How the filter compares")).to_have_text("is of type")


def test_a_resting_nim_stirs_now_and_then(page, served):
    page.add_init_script("""
        window.stirred = 0;
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (frames, options) {
            if (options?.id === "aa-nim-idle") window.stirred += 1;
            return animate.call(this, frames, options);
        };
    """)
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    expect(page.locator(".aa-ov-verdict .aa-nim.aa-is-flopped")).to_be_visible(timeout=20_000)
    assert page.evaluate("window.stirred") == 0
    page.wait_for_timeout(14_000)
    assert page.evaluate("window.stirred") >= 1


def test_a_function_that_never_ran_has_no_logs_yet_rather_than_an_error(page, served):
    _open(page, served, "#/lambda_functions/@function/feature-backfill?tab=logs")
    expect(page.locator(".aa-nothing")).to_contain_text("No logs yet", timeout=20_000)
    expect(page.get_by_text("Couldn't read its logs")).to_have_count(0)


def test_the_settings_tab_opens_with_what_to_change(page, served):
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=settings")
    verdict = page.locator(".aa-ov-verdict")
    expect(verdict).to_contain_text("settings worth changing", timeout=20_000)
    expect(verdict).to_contain_text("Its runtime is out of support")


def test_the_agents_tab_card_wears_its_face(page, served):
    page.goto(f"{served}/?token={TOKEN}#/agent")
    page.locator(".aa-tabs a", has_text="gent").first.hover()
    expect(page.locator(".aa-tip.aa-tip-on .aa-nim")).to_be_visible()


def test_a_verdicts_nim_laughs_when_petted_and_keeps_its_weather(page, served):
    """
    A click on the Nim beside a verdict makes it laugh for a moment; its storm stays, since the function still fails.
    """
    _open(page, served, "#/lambda_functions/@function/orders-etl")
    nim = page.locator(".aa-ov-verdict .aa-nim.aa-is-flopped")
    expect(nim).to_be_visible()
    page.locator(".aa-ov-verdict .aa-live-nim").click()
    expect(page.locator(".aa-ov-verdict .aa-nim.aa-is-flopped.aa-petted")).to_be_visible()
    expect(page.locator(".aa-ov-verdict .aa-nim-ballcap")).to_be_visible()
    expect(page.locator(".aa-ov-verdict .aa-petted")).to_have_count(0)
    expect(nim).to_be_visible()


def test_nim_has_the_weather_of_what_was_found(page, served):
    """
    Nim, the mascot: fog for a function that isn't there and a search with no match, a padlock when AWS says no, and
    the weather of a service's worst finding on its page.
    """
    _open(page, served, "#/lambda_functions/@function/no-such-function")
    expect(page.locator(".aa-trouble .aa-nim.aa-is-puzzled")).to_be_visible()
    denied = {"status": 502, "json": {"message": "AccessDeniedException: not authorized to perform lambda:GetFunction"}}
    page.route("**/api/lambda_functions/functions/locked-out**", lambda route: route.fulfill(**denied))
    page.evaluate("location.hash = '#/lambda_functions/@function/locked-out'")
    expect(page.locator(".aa-trouble .aa-nim.aa-is-locked")).to_be_visible()
    page.evaluate("location.hash = '#/s3/browse?uri=s3://demo-lake/'")
    page.locator(".aa-s3-search input").first.fill("nothing-like-this")
    expect(page.locator(".aa-s3-empty .aa-nim.aa-is-puzzled")).to_be_visible()
    page.evaluate("location.hash = '#/messaging'")
    expect(page.locator(".aa-ov-verdict .aa-nim:is(.aa-is-flopped, .aa-is-worried)")).to_be_visible()


def test_a_definition_reads_beside_its_states(page, served):
    page.goto(f"{served}/?token={TOKEN}#/stepfunctions/@machine/order-pipeline?tab=definition")
    page.wait_for_selector(".aa-sfn-def-text .aa-cm")
    strip = page.locator(".aa-sfn-def-strip")
    expect(strip).to_contain_text("The whole workflow")
    page.get_by_label("Find a state").fill("resize")
    expect(page.locator(".aa-sfn-def-state")).to_have_count(1)
    page.locator(".aa-sfn-def-state").click()
    expect(strip).to_contain_text("inside ProcessItems")
    expect(page.locator(".aa-sfn-def-text .cm-activeLine")).to_have_text('"ResizeImage": {')
    assert "state=ResizeImage" in page.url
    page.get_by_label("Find a state").fill("")
    page.get_by_role("button", name="Fold states").click()
    expect(page.locator(".aa-sfn-def-text .cm-foldPlaceholder")).to_have_count(9)
    expect(page.locator(".aa-sfn-def-text .aa-cm-note")).to_have_count(0)
    page.locator(".aa-sfn-def-state", has_text="ResizeImage").click()
    expect(page.locator(".aa-sfn-def-text .cm-foldPlaceholder")).to_have_count(8)
    page.locator(".aa-sfn-def-text .cm-line", has_text='"NotifyCustomer"').last.click()
    expect(page.locator(".aa-sfn-def-state.aa-on")).to_contain_text("NotifyCustomer")
    strip.get_by_role("button", name="On the graph").click()
    expect(page.locator(".aa-sfn-state")).to_contain_text("NotifyCustomer")


def test_a_state_machines_failures_are_worked_through_a_cause_at_a_time(page, served):
    page.goto(f"{served}/?token={TOKEN}#/stepfunctions/@machine/order-pipeline?tab=failures")
    detail = page.locator(".aa-sfn-cause-detail")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("LoadOrders fails with KeyError in orders-etl")
    expect(detail).to_contain_text("orders-etl version 2 was published")
    expect(detail.locator(".aa-sfn-failed")).to_have_count(3)
    page.locator(".aa-sfn-cause", has_text="ChargeCard").click()
    expect(detail).to_contain_text("A Retry rule for ChargeCard")
    assert "cause=ChargeCard" in page.url
    page.locator(".aa-sfn-lane", has_text="LoadOrders").click()
    expect(detail).to_contain_text("KeyError: 'customer_id'")
    detail.locator(".aa-sfn-failed").first.click()
    page.wait_for_selector(".aa-sfn-bench")
    assert "@execution/ord-7f3a" in page.url


def _came_back_from(page: Page, served: str, seen: str | None) -> None:
    """
    The page as someone who used it before opens it: with the version last seen here, or None for a browser that used
    a release from before versions were kept.
    """
    _open(page, served)
    page.evaluate("""seen => {
        localStorage.setItem("aa-search-service", "lambda_functions");
        if (seen === null) localStorage.removeItem("aa-version-seen");
        else localStorage.setItem("aa-version-seen", seen);
    }""", seen)
    page.reload()
    page.locator(".aa-home").wait_for()


def test_someone_new_isnt_told_about_an_upgrade_but_can_open_whats_new(page, served):
    _open(page, served)
    expect(page.locator(".aa-news-card")).to_have_count(0)
    expect(page.locator(".aa-news-dot")).to_have_count(0)
    assert page.evaluate("localStorage.getItem('aa-version-seen')") == __version__
    page.locator(".aa-news-button").click()
    expect(page.locator(".aa-news-page h1")).to_have_text("What's new")
    expect(page.locator(".aa-news-page")).to_contain_text(f"You're running aws-analyzer {__version__}.")
    expect(page.locator(".aa-news-badge")).to_have_count(0)
    assert page.title() == "What's new · aws-analyzer"


def _released_versions():
    """
    Every released version in CHANGELOG.md, newest first.
    """
    changelog = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    return re.findall(r"^## \[(\d+\.\d+\.\d+)\]", changelog, flags=re.MULTILINE)


def test_an_upgrade_is_a_dot_that_covers_nothing_until_whats_new_is_opened(page, served):
    newer, before = _released_versions()[1:3]
    _came_back_from(page, served, before)
    dot = page.locator(".aa-news-dot")
    expect(dot).to_be_visible()
    expect(page.locator(".aa-news-card")).to_have_count(0)
    page.locator(".aa-news-button").click()
    expect(page.locator(".aa-news-page")).to_contain_text(f"You went from {before} to {__version__}")
    expect(page.locator(".aa-news-release.aa-new h2", has_text=newer)).to_be_visible()
    expect(page.locator(".aa-news-release:not(.aa-new) h2").first).to_have_text(before)
    expect(page.locator(".aa-tab.aa-on")).to_contain_text("What's new")
    expect(dot).to_have_count(0)
    page.reload()
    expect(page.locator(".aa-news-release.aa-new h2", has_text=newer)).to_be_visible()
    expect(dot).to_have_count(0)


def test_a_browser_from_before_versions_were_kept_gets_the_dot_too(page, served):
    _came_back_from(page, served, None)
    expect(page.locator(".aa-news-dot")).to_be_visible()
    page.locator(".aa-news-button").click()
    expect(page.locator(".aa-news-page h1")).to_have_text("What's new")
    expect(page.locator(".aa-news-dot")).to_have_count(0)


def test_earlier_releases_open_below(page, served):
    page.goto(f"{served}/?token={TOKEN}#/whats-new")
    releases = page.locator(".aa-news-release")
    expect(releases).to_have_count(5)
    page.locator("button", has_text="Show earlier releases").click()
    expect(releases).to_have_count(10)


def _answer_from(page, path, changed):
    """
    Has the server's answer to `path` changed before the page gets it.
    """
    def answer(route):
        response = route.fetch()
        route.fulfill(response=response, json=changed(response.json()))

    page.route(f"**/{path}", answer)


def test_a_server_without_a_region_asks_for_one_then_opens_the_page_asked_for(page, served):
    asked = []

    def pick(route):
        asked.append(route.request.post_data_json)
        route.fulfill(json={"region": "us-east-1"})

    _answer_from(page, "api/catalog", lambda catalog: {**catalog, "region": ""})
    page.route("**/api/region", pick)
    page.goto(f"{served}/?token={TOKEN}#/dynamodb")
    gate = page.locator(".aa-region-gate")
    expect(gate.locator("h1")).to_have_text("Which region is your stuff in?")
    expect(page.locator(".aa-side")).to_have_count(0)
    gate.locator(".aa-rp-field").click()
    page.keyboard.type("virginia")
    page.keyboard.press("Enter")
    expect(page.locator(".aa-fl-top h1")).to_have_text("Tables")
    expect(gate).to_have_count(0)
    expect(page.locator("#where")).to_contain_text("us-east-1")
    assert asked == [{"region": "us-east-1"}]


def _sign_in(state, **parts):
    """
    What /api/sign-in answers (server/sign_in.py), as `state`.
    """
    dev = {"name": "dev", "signs_in_with": "IAM Identity Center", "region": "eu-west-1", "needs_code": False}
    return {"state": state, "profile": "", "account": "", "who": "", "headline": "", "words": "", "steps": [],
            "restart": False, "error": "", "profiles": [dev], "region": "", **parts}


def test_a_server_that_is_not_signed_in_says_how_then_opens_the_page_asked_for(page, served):
    asked = []
    answers = [_sign_in("expired", headline="Your AWS sign-in has run out", profile="dev", region="us-east-1",
                        steps=["aws sso login --profile dev"], error="The SSO session has expired"),
               _sign_in("ok", profile="dev", region="us-east-1", who="arn:aws:iam::111122223333:user/me")]

    def answer(route):
        if route.request.method == "GET":
            route.fulfill(json=_sign_in("missing", headline="Which AWS profile should it read with?"))
            return
        asked.append(route.request.post_data_json)
        route.fulfill(json=answers.pop(0))

    _answer_from(page, "api/catalog", lambda catalog: {**catalog, "region": ""})
    page.route("**/api/sign-in", answer)
    page.goto(f"{served}/?token={TOKEN}#/dynamodb")
    gate = page.locator(".aa-sign-in")
    expect(gate.locator("h1")).to_have_text("Which AWS profile should it read with?")
    expect(gate.locator("button", has_text="Try again")).to_have_count(0)
    gate.locator(".aa-sign-in-profiles button", has_text="IAM Identity Center · eu-west-1").click()
    expect(gate.locator("h1")).to_have_text("Your AWS sign-in has run out")
    expect(gate.locator(".aa-cc-code").first).to_contain_text("aws sso login --profile dev")
    gate.locator("button", has_text="Try again").click()
    expect(page.locator(".aa-fl-top h1")).to_have_text("Tables")
    expect(gate).to_have_count(0)
    expect(page.locator("#where")).to_contain_text("profile dev")
    assert asked == [{"profile": "dev"}, {"profile": "dev"}]


def test_uploads_on_is_said_the_same_on_the_bar_and_home(page, served):
    _answer_from(page, "api/catalog", lambda catalog: {**catalog, "uploads": True})
    _open(page, served)
    expect(page.locator("#where")).to_contain_text("Uploads on")
    expect(page.locator(".aa-access")).to_have_text("Uploads on")


def test_a_finding_many_tables_share_is_one_line_with_a_command_to_copy_for_each(page, served):
    parts = [{"text": "a bad write can't be undone."}]
    cases = [{"name": name, "parts": [], "commands": [f"aws dynamodb update-continuous-backups --table-name {name}"]}
             for name in ("counters", "orders", "sessions", "users")]
    concern = {"level": "warn", "headline": "Point-in-time recovery is off", "detail": "", "parts": parts,
               "cases": cases, "targets": [{"name": "orders", "command": "table_info",
                                            "arguments": {"table": "orders"}}]}
    _answer_from(page, "api/attention/s3", lambda checked: {
        **checked, "attention": {**checked["attention"], "concerns": [concern], "nothing": "", "note": ""}})
    page.goto(f"{served}/?token={TOKEN}#/s3/browse?view=analytics")
    shown = page.locator(".aa-concern")
    expect(shown).to_have_count(1)
    expect(shown.locator(".aa-concern-case")).to_have_count(3)
    expect(shown.locator(".aa-copy")).to_have_count(3)
    shown.locator(".aa-more-cases").click()
    expect(shown.locator(".aa-concern-case").last).to_contain_text("--table-name users")


def test_an_empty_service_says_so_and_where_else_to_look(page, served):
    def emptied(checked):
        return {**checked, "attention": {**checked["attention"], "concerns": [], "note": "", "verdict": "",
                                         "nothing": "No DynamoDB tables", "is_regional": True}}

    _answer_from(page, "api/attention/s3", emptied)
    page.goto(f"{served}/?token={TOKEN}#/s3/browse?view=analytics")
    block = page.locator(".aa-attention")
    expect(block).to_contain_text("No DynamoDB tables in N. Virginia")
    expect(block).not_to_contain_text("passed")
    expect(block).to_contain_text("aws-analyzer serve --region us-west-2")


def test_a_region_without_functions_says_so_and_looks_in_every_region(page, served):
    _answer_from(page, "api/lambda_functions/functions?*", lambda listing: {**listing, "functions": []})
    _open(page, served, "#/lambda_functions")
    empty = page.locator(".aa-fl-empty")
    expect(empty).to_contain_text("No Lambda functions in us-east-1")
    empty.locator("a", has_text="Look in every region").click()
    expect(page).to_have_url(re.compile("region=all"))


WATCHED_QUEUE = "refunds-failed"
WATCH_LOOK_SECONDS = 0.3


@pytest.fixture
def watched_queue(served, monkeypatch) -> Iterator[str]:
    """
    An empty dead-letter queue to watch, looked at more often than every 20 seconds; whatever a test watched is
    forgotten after it.
    """
    monkeypatch.setattr(watcher_module, "LOOK_SECONDS", WATCH_LOOK_SECONDS)
    sqs = boto3.client("sqs", region_name="us-east-1")
    dead = sqs.create_queue(QueueName=WATCHED_QUEUE)["QueueUrl"]
    redrive = {"deadLetterTargetArn": f"arn:aws:sqs:us-east-1:123456789012:{WATCHED_QUEUE}", "maxReceiveCount": "3"}
    source = sqs.create_queue(QueueName="refunds", Attributes={"RedrivePolicy": json.dumps(redrive)})["QueueUrl"]
    yield dead
    headers = {"X-AWS-Analyzer-Token": TOKEN}
    for tile in httpx.get(f"{served}/api/watch", headers=headers).json()["tiles"]:
        httpx.delete(f"{served}/api/watch", params={"id": tile["id"]}, headers=headers)
    for saved in httpx.get(f"{served}/api/watch", headers=headers).json()["sets"]:
        httpx.delete(f"{served}/api/watch/sets", params={"name": saved["name"]}, headers=headers)
    httpx.delete(f"{served}/api/notifications", headers=headers)
    for url in (dead, source):
        sqs.delete_queue(QueueUrl=url)


def _ask_for_the_wall(page: Page) -> None:
    """
    Makes the page ask for the wall now, as it does when its browser tab comes back, instead of within 15 seconds.
    """
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")


def test_watching_a_queue_from_the_empty_wall(page, served, watched_queue):
    page.goto(f"{served}/?token={TOKEN}#/watch")
    expect(page.locator(".aa-nothing")).to_contain_text("Keep an eye on what matters")
    page.locator("button", has_text="Watch something").click()
    page.locator(".aa-watch-search input").fill("refunds-f")
    page.locator(".aa-watch-name", has_text=WATCHED_QUEUE).click()
    expect(page.locator(".aa-watch-name.aa-on")).to_contain_text(WATCHED_QUEUE)
    page.keyboard.press("Escape")
    tile = page.locator(".aa-watch-tile")
    expect(tile).to_contain_text(WATCHED_QUEUE)
    expect(page.locator(".aa-watch-head h1")).to_have_text(f"{WATCHED_QUEUE} is fine")
    expect(page.locator(".aa-tab-watch .aa-watch-dot")).to_have_class(re.compile("aa-is-ok"))
    page.reload()
    expect(tile).to_contain_text(WATCHED_QUEUE)
    tile.locator(".aa-watch-drop").click()
    expect(page.locator(".aa-nothing")).to_be_visible()


def test_the_wall_puts_everything_on_one_clock_with_its_lines(page, served, watched_queue):
    page.goto(f"{served}/?token={TOKEN}#/lambda_functions/@function/orders-etl")
    page.locator(".aa-pagetitle .aa-watch").click()
    page.locator(".aa-tab-watch a").click()
    lane = page.locator(".aa-watch-tile", has_text="orders-etl")
    lane.locator(".aa-watch-unfold").click()
    expect(lane.locator(".aa-watch-number")).to_have_count(4)
    expect(lane.locator(".aa-watch-number").last).to_contain_text("Longest run")
    lines = page.locator(".aa-watch-lines")
    expect(lines.locator("h2")).to_have_text("What they're writing")
    expect(lines).to_contain_text("Live, 1 log group")
    lane.locator(".aa-watch-plot").first.click()
    expect(lines.locator("h2")).to_have_text(re.compile(r"What they wrote at \d\d:\d\d"))
    expect(lane.locator(".aa-watch-cursor")).to_have_count(5)
    page.locator(".aa-watch-slider").focus()
    page.keyboard.press("ArrowRight")
    page.mouse.move(2, 2)
    picked = page.locator(".aa-watch-at").inner_text().removeprefix("At ")
    expect(lines.locator("h2")).to_have_text(f"What they wrote at {picked}")
    lines.locator("button", has_text="Back to live").click()
    expect(page.locator(".aa-watch-at")).to_have_text("Point at a minute")
    expect(page.locator(".aa-watch-cursor")).to_have_count(0)


def test_a_watched_queue_that_gets_a_failed_message_says_so_on_any_page(page, served, watched_queue):
    page.goto(f"{served}/?token={TOKEN}#/messaging/@queue/{WATCHED_QUEUE}")
    button = page.locator(".aa-pagetitle .aa-watch")
    expect(button).to_have_text("Watch")
    button.click()
    expect(button).to_have_text("Watching")
    expect(page.locator(".aa-tab-watch .aa-watch-dot")).to_have_class(re.compile("aa-is-ok"))
    boto3.client("sqs", region_name="us-east-1").send_message(QueueUrl=watched_queue, MessageBody="{}")
    page.wait_for_timeout(4 * WATCH_LOOK_SECONDS * 1000)
    _ask_for_the_wall(page)
    notice = page.locator(".aa-watch-notice")
    expect(notice).to_contain_text(f"{WATCHED_QUEUE}: 1 failed message")
    expect(page.locator(".aa-watch-count")).to_have_text("1")
    expect(page).to_have_title(re.compile(r"^\(1\) "))
    notice.locator("a", has_text="Open Watch").click()
    expect(page.locator(".aa-watch-head h1")).to_have_text(f"{WATCHED_QUEUE} needs attention")
    expect(notice).to_have_count(0)
    page.locator(".aa-tab a", has_text="Home").click()
    expect(page.locator(".aa-watch-home")).to_contain_text("Watching 1: 1 needs attention")


@pytest.fixture
def empty_bell(served) -> None:
    """
    No notification left from an earlier test: they all share one server.
    """
    headers = {"X-AWS-Analyzer-Token": TOKEN}
    with urlopen(Request(f"{served}/api/notifications", method="DELETE", headers=headers)) as answer:
        assert answer.status < 300


def test_what_happened_stays_behind_the_bell_until_its_looked_at(page, served, watched_queue, empty_bell):
    sqs = boto3.client("sqs", region_name="us-east-1")
    page.goto(f"{served}/?token={TOKEN}#/messaging/@queue/{WATCHED_QUEUE}")
    page.locator(".aa-pagetitle .aa-watch").click()
    expect(page.locator(".aa-tab-watch .aa-watch-dot")).to_have_class(re.compile("aa-is-ok"))
    page.locator(".aa-tab a", has_text="Home").click()
    bell, panel = page.locator(".aa-bell summary"), page.locator(".aa-bell-panel")
    bell.click()
    expect(panel).to_contain_text("Nothing to tell you yet.")
    page.keyboard.press("Escape")
    expect(panel).to_be_hidden()
    sqs.send_message(QueueUrl=watched_queue, MessageBody="{}")
    page.wait_for_timeout(4 * WATCH_LOOK_SECONDS * 1000)
    _ask_for_the_wall(page)
    expect(page.locator(".aa-bell-count")).to_have_text("1")
    page.reload()
    expect(page.locator(".aa-watch-notice")).to_have_count(0)
    expect(page.locator(".aa-bell-count")).to_have_text("1")
    sqs.purge_queue(QueueUrl=watched_queue)
    page.wait_for_timeout(8 * WATCH_LOOK_SECONDS * 1000)
    _ask_for_the_wall(page)
    bell.click()
    line = panel.locator(".aa-bell-line")
    expect(line).to_have_count(1)
    expect(panel.locator(".aa-bell-headline")).to_have_text("One thing broke and came back.")
    expect(line.locator("strong")).to_have_text(WATCHED_QUEUE)
    expect(line).to_contain_text("1 failed message")
    expect(line).to_contain_text(re.compile(r"Back to normal by \d\d:\d\d"))
    line.locator(".aa-bell-open").click()
    expect(panel).to_be_hidden()
    expect(page.locator(".aa-pagetitle")).to_contain_text(WATCHED_QUEUE)
    expect(page.locator(".aa-bell-count")).to_have_count(0)
    bell.click()
    panel.locator("button", has_text="Clear").click()
    expect(panel).to_contain_text("Nothing to tell you yet.")


@pytest.fixture
def held_invoke(served, monkeypatch) -> Iterator[threading.Event]:
    """
    Calls to a Lambda function that answer only once the event is set; what the bell kept is forgotten after the test.
    """
    answer, invoke = threading.Event(), LambdaAnalyzer._invoke_function

    def held(self, *args, **kwargs):
        answer.wait(timeout=30)
        return invoke(self, *args, **kwargs)

    monkeypatch.setattr(LambdaAnalyzer, "_invoke_function", held)
    yield answer
    answer.set()
    httpx.delete(f"{served}/api/notifications", headers={"X-AWS-Analyzer-Token": TOKEN})


def _call_orders_etl(page, served) -> None:
    _open(page, served, "#/lambda_functions/@function/orders-etl?tab=invoke")
    page.locator(".aa-iv-go").click()
    expect(page.locator(".aa-bell-going")).to_have_count(1)


def test_a_call_left_to_run_is_told_by_nim_when_it_ends(page, served, held_invoke):
    _call_orders_etl(page, served)
    page.locator(".aa-tab a", has_text="Home").click()
    page.locator(".aa-bell summary").click()
    panel = page.locator(".aa-bell-panel")
    expect(panel.locator(".aa-bell-headline")).to_have_text("I'm keeping an eye on 1 thing for you.")
    expect(panel.locator(".aa-bell-under-way")).to_contain_text("Call to orders-etl")
    page.keyboard.press("Escape")
    held_invoke.set()
    told = page.locator(".aa-told-card")
    expect(told).to_contain_text("orders-etl: ")
    expect(page.locator(".aa-notices-nim .aa-quiet .aa-nim")).to_have_class(re.compile("aa-is-(calm|worried)"))
    page.locator(".aa-bell summary").click()
    expect(told).to_have_count(0)
    expect(panel.locator(".aa-bell-line strong")).to_have_text("orders-etl")
    panel.locator(".aa-nim-ask").first.click()
    expect(panel.locator(".aa-nim-bubble-box")).to_contain_text("orders-etl")
    panel.locator(".aa-bell-start").click()
    expect(page).to_have_url(re.compile("orders-etl"))
    expect(page.locator(".aa-bell-count")).to_have_count(0)


def test_a_call_watched_to_its_end_isnt_told_again(page, served, held_invoke, empty_bell):
    _call_orders_etl(page, served)
    held_invoke.set()
    expect(page.locator(".aa-iv-command")).to_be_visible()
    expect(page.locator(".aa-bell-going")).to_have_count(0)
    expect(page.locator(".aa-told-card")).to_have_count(0)
    expect(page.locator(".aa-bell-count")).to_have_count(0)
    page.locator(".aa-bell summary").click()
    expect(page.locator(".aa-bell-line")).to_have_count(1)


ROLLING_OUT = "#/ecs/@service/prod%2Fcheckout-api"
WILL_TELL, WOULD_TELL = "Will tell you when it's done", "Tell me when it's done"


def _running_glue_page() -> str:
    core = SERVED_VIEWS["glue"].core
    run = next(run for run in core.job("ml-features-build").runs if run.is_going)
    return f"#/glue/@job_run/{run.id}?job=ml-features-build"


@pytest.fixture
def quick_follower(served, monkeypatch) -> Iterator[None]:
    """
    What's followed is asked about several times a second, and nothing is followed or kept once the test is over.
    """
    monkeypatch.setattr(follower, "ASK_FIRST", 0.2)
    monkeypatch.setattr(follower, "ASK_MOST", 0.2)
    yield
    _follow_nothing()
    httpx.delete(f"{served}/api/notifications", headers={"X-AWS-Analyzer-Token": TOKEN})


def test_what_runs_when_its_opened_is_told_wherever_you_are_when_it_ends(page, served, quick_follower, monkeypatch):
    _open(page, served, ROLLING_OUT)
    expect(page.locator(".aa-posted")).to_have_text(WILL_TELL)
    page.locator(".aa-pagetabs a", has_text="Tasks").click()
    expect(page.locator(".aa-pagetabs .aa-on")).to_contain_text("Tasks")
    expect(page.locator(".aa-promise")).to_have_count(0)
    page.locator(".aa-tab a", has_text="Home").click()
    expect(page.locator(".aa-promise")).to_contain_text("I'll tell you when it's done")
    expect(page.locator(".aa-promise")).to_contain_text("prod/checkout-api: deployment")

    core = SERVED_VIEWS["ecs"].core
    going = next(each for each in core.service("prod/checkout-api").service.deployments if each.rollout == "IN_PROGRESS")
    monkeypatch.setattr(core, "deployment_status", lambda *_: replace(going, rollout="COMPLETED", running=4, desired=4))
    told = page.locator(".aa-told-card")
    expect(told).to_contain_text("prod/checkout-api: deployment is done")
    expect(told).to_contain_text("4 of 4 tasks running")
    expect(page.locator(".aa-promise")).to_have_count(0)
    told.locator("a").click()
    expect(page).to_have_url(re.compile(re.escape(ROLLING_OUT)))


@pytest.mark.parametrize("address", [
    _running_glue_page, "#/sagemaker_env/@training_job/xgb-tuning-7", "#/sagemaker_env/pipelines?pipeline=forecast-pipeline",
    "#/stepfunctions/@execution/ord-91c2?machine=order-pipeline",
])
def test_every_page_of_something_running_follows_it(page, served, quick_follower, address):
    _open(page, served, address() if callable(address) else address)
    expect(page.locator(".aa-posted")).to_have_text(WILL_TELL)
    expect(page.locator(".aa-bell-going")).to_have_count(1)


def test_the_page_reads_itself_again_when_what_it_shows_ends(page, served, quick_follower, monkeypatch):
    _open(page, served, _running_glue_page())
    expect(page.locator(".aa-posted")).to_have_text(WILL_TELL)
    core = SERVED_VIEWS["glue"].core
    ended = next(run for run in core.job("ml-features-build").runs if run.is_good)
    with page.expect_response(re.compile("api/glue/run\\?")):
        monkeypatch.setattr(core, "run_status", lambda *_: ended)
    expect(page.locator(".aa-told-card")).to_have_count(0)
    expect(page.locator(".aa-bell-count")).to_have_count(0)


def test_what_was_let_go_isnt_followed_when_its_opened_again(page, served, quick_follower):
    _open(page, served, ROLLING_OUT)
    expect(page.locator(".aa-posted")).to_have_text(WILL_TELL)
    page.locator(".aa-tab a", has_text="Home").click()
    page.locator(".aa-promise button", has_text="Don't tell me").click()
    expect(page.locator(".aa-promise")).to_have_count(0)
    expect(page.locator(".aa-bell-going")).to_have_count(0)
    page.goto(f"{served}/?token={TOKEN}{ROLLING_OUT}")
    page.reload()
    button = page.locator(".aa-posted button")
    expect(button).to_have_text(WOULD_TELL)
    button.click()
    expect(button).to_have_text(WILL_TELL)
    page.locator(".aa-bell summary").click()
    page.locator(".aa-bell-let-go").click()
    expect(page.locator(".aa-bell-under-way")).to_have_count(0)
    expect(button).to_have_text(WOULD_TELL)


def test_nothing_is_followed_by_itself_once_thats_turned_off(page, served, quick_follower):
    _open(page, served)
    page.locator(".aa-bell summary").click()
    always = page.locator(".aa-bell-always")
    expect(always).to_have_attribute("aria-checked", "true")
    always.click()
    expect(always).to_have_attribute("aria-checked", "false")
    page.reload()
    _open_beside(page, ROLLING_OUT)
    button = page.locator(".aa-posted button")
    expect(button).to_have_text(WOULD_TELL)
    expect(page.locator(".aa-bell-going")).to_have_count(0)
    button.click()
    expect(button).to_have_text(WILL_TELL)


def test_opening_the_wall_reads_what_it_still_says(page, served, watched_queue):
    page.goto(f"{served}/?token={TOKEN}#/messaging/@queue/{WATCHED_QUEUE}")
    page.locator(".aa-pagetitle .aa-watch").click()
    expect(page.locator(".aa-tab-watch .aa-watch-dot")).to_have_class(re.compile("aa-is-ok"))
    page.locator(".aa-tab a", has_text="Home").click()
    boto3.client("sqs", region_name="us-east-1").send_message(QueueUrl=watched_queue, MessageBody="{}")
    page.wait_for_timeout(4 * WATCH_LOOK_SECONDS * 1000)
    _ask_for_the_wall(page)
    expect(page.locator(".aa-bell-count")).to_have_text("1")
    page.locator(".aa-tab-watch a").click()
    expect(page.locator(".aa-bell-count")).to_have_count(0)
    page.locator(".aa-bell summary").click()
    expect(page.locator(".aa-bell-line")).to_contain_text("Not recovered yet")


def test_a_queue_says_once_on_any_page_when_its_empty(page, served, watched_queue):
    sqs = boto3.client("sqs", region_name="us-east-1")
    sqs.send_message(QueueUrl=watched_queue, MessageBody="{}")
    page.goto(f"{served}/?token={TOKEN}#/messaging/@queue/{WATCHED_QUEUE}")
    page.locator(".aa-pagetitle .aa-tell").click()
    page.locator(".aa-tell-choice", has_text="it's empty").click()
    expect(page.locator(".aa-pagetitle .aa-watch")).to_have_text("Watching")
    page.locator(".aa-tab-watch a").click()
    waiting = page.locator(".aa-watch-tile .aa-wait")
    expect(waiting).to_contain_text("Telling you when it's empty · 1 message left")
    page.locator(".aa-tab a", has_text="Home").click()
    sqs.purge_queue(QueueUrl=watched_queue)
    page.wait_for_timeout(8 * WATCH_LOOK_SECONDS * 1000)
    _ask_for_the_wall(page)
    notice = page.locator(".aa-watch-notice", has_text="The queue is empty")
    expect(notice).to_contain_text("You asked to be told when it's empty")
    notice.locator("a", has_text="Open Watch").click()
    expect(waiting).to_contain_text("The queue is empty · at ")
    waiting.locator("button").click()
    expect(waiting).to_have_count(0)
    page.locator(".aa-watch-ask").click()
    page.locator(".aa-tell-choices button", has_text="it's empty").click()
    expect(page.locator(".aa-watch-notice")).to_contain_text(f"{WATCHED_QUEUE} is empty already")


def test_a_wall_is_saved_as_a_set_opened_and_deleted(page, served, watched_queue):
    page.goto(f"{served}/?token={TOKEN}#/messaging/@queue/{WATCHED_QUEUE}")
    page.locator(".aa-pagetitle .aa-watch").click()
    page.locator(".aa-tab-watch a").click()
    sets, box = page.locator(".aa-sets"), page.locator(".aa-sets-box")
    sets.click()
    box.locator("input").fill("Refunds")
    page.keyboard.press("Enter")
    expect(sets).to_have_text("Refunds")
    page.goto(f"{served}/?token={TOKEN}#/lambda_functions/@function/orders-etl")
    page.locator(".aa-pagetitle .aa-watch").click()
    page.locator(".aa-tab-watch a").click()
    tiles = page.locator(".aa-watch-tile")
    expect(tiles).to_have_count(2)
    expect(page.locator(".aa-set-keep")).to_have_text("Save changes to Refunds")
    sets.click()
    box.locator(".aa-set-open").click()
    expect(box.locator(".aa-set-ask")).to_contain_text("orders-etl isn't in a set, so opening this one drops it.")
    expect(tiles).to_have_count(2)
    box.locator("button", has_text="Open Refunds anyway").click()
    expect(tiles).to_have_count(1)
    expect(page.locator(".aa-set-keep")).to_have_count(0)
    tiles.locator(".aa-watch-drop").click()
    page.locator(".aa-sets-first button", has_text="Open Refunds").click()
    expect(tiles).to_contain_text(WATCHED_QUEUE)
    sets.click()
    box.locator(".aa-set-drop").click()
    box.locator(".aa-set-drop", has_text="Delete?").click()
    expect(box).to_contain_text("Give this wall a name")
    expect(tiles).to_have_count(1)


@pytest.fixture
def called_functions() -> Iterator[None]:
    """
    The functions and the table order-pipeline calls that the account doesn't have.
    """
    functions = boto3.client("lambda", region_name="us-east-1")
    role = functions.get_function(FunctionName="orders-etl")["Configuration"]["Role"]
    names = ("validate-order", "charge-card", "resize-image")
    for name in names:
        functions.create_function(FunctionName=name, Runtime="python3.13", Role=role, Handler="app.handler",
                                  Code={"ZipFile": b"code"})
    tables = boto3.client("dynamodb", region_name="us-east-1")
    tables.create_table(TableName="inventory", BillingMode="PAY_PER_REQUEST",
                        KeySchema=[{"AttributeName": "sku", "KeyType": "HASH"}],
                        AttributeDefinitions=[{"AttributeName": "sku", "AttributeType": "S"}])
    yield
    tables.delete_table(TableName="inventory")
    for name in names:
        functions.delete_function(FunctionName=name)


def test_a_state_machine_is_watched_with_what_it_calls(page, served, watched_queue, called_functions):
    page.goto(f"{served}/?token={TOKEN}#/stepfunctions/@machine/order-pipeline")
    button = page.locator(".aa-watch-all")
    expect(button).to_have_text(re.compile(r"Watch it and what it calls \(\d\)"))
    count = int(re.search(r"\d", button.inner_text())[0])
    button.click()
    expect(button).to_have_text(f"Watching all {count}")
    button.click()
    expect(page.locator(".aa-watch-tile")).to_have_count(count)
    expect(page.locator(".aa-watch-grid")).to_contain_text("order-pipeline")


def test_w_watches_a_function_on_its_page_but_not_while_typing(page, served, watched_queue):
    page.goto(f"{served}/?token={TOKEN}#/lambda_functions/@function/orders-etl")
    button = page.locator(".aa-pagetitle .aa-watch")
    expect(button).to_have_text("Watch")
    page.keyboard.press("w")
    expect(button).to_have_text("Watching")
    page.keyboard.press("w")
    expect(button).to_have_text("Watch")
    page.keyboard.press("Control+k")
    page.keyboard.type("w")
    expect(button).to_have_text("Watch")


def test_a_state_machine_is_watched_from_its_list_and_its_page(page, served, watched_queue):
    page.goto(f"{served}/?token={TOKEN}#/stepfunctions/machines")
    row = page.locator(".aa-fl-row", has_text="order-pipeline")
    row.hover()
    row.locator(".aa-watch").click()
    expect(row.locator(".aa-watch")).to_have_text("Watching")
    row.get_by_text("order-pipeline", exact=True).click()
    expect(page.locator(".aa-pagetitle .aa-watch")).to_have_text("Watching")
    page.locator(".aa-tab-watch a").click()
    tile = page.locator(".aa-watch-tile")
    expect(tile).to_contain_text("order-pipeline")
    expect(tile).to_contain_text(re.compile("Running (1 now|longer than usual)"))
    page.locator("button", has_text="Watch something").click()
    page.locator(".aa-watch-search input").fill("image-resize")
    expect(page.locator(".aa-watch-name")).to_contain_text("Step Functions state machine · Express")
    page.locator(".aa-watch-search input").fill("arn:aws:states:us-east-1:123456789012:stateMachine:order-pipeline")
    expect(page.locator(".aa-watch-name")).to_have_count(1)
    expect(page.locator(".aa-watch-name")).to_contain_text("order-pipeline")


@pytest.mark.parametrize("where, line, name", [("#/dynamodb/tables", ".aa-tl-row", "sessions"),
                                               ("#/apigateway/apis", ".aa-al-row", "orders-api")])
def test_a_table_and_an_api_are_watched_from_their_list_and_their_page(page, served, watched_queue, where, line, name):
    page.goto(f"{served}/?token={TOKEN}{where}")
    row = page.locator(line).filter(has_text=name).first
    row.hover()
    row.locator(".aa-watch").click()
    expect(row.locator(".aa-watch")).to_have_text("Watching")
    assert page.url.endswith(where)
    page.locator(".aa-tab-watch a").click()
    tile = page.locator(".aa-watch-tile")
    expect(tile).to_contain_text(name)
    expect(tile).not_to_contain_text("read yet")
    tile.get_by_text(name, exact=True).first.click()
    expect(page.locator(".aa-pagetitle .aa-watch")).to_have_text("Watching")


def test_a_line_of_the_functions_list_is_watched_without_opening_it(page, served, watched_queue):
    page.goto(f"{served}/?token={TOKEN}#/lambda_functions/list")
    row = page.locator(".aa-fl-row", has_text="orders-etl")
    row.hover()
    row.locator(".aa-watch").click()
    expect(row.locator(".aa-watch")).to_have_text("Watching")
    assert page.url.endswith("#/lambda_functions/list")


def test_opensearch_opens_on_its_list_with_no_menu_beside_it_the_open_domain_first(page, served):
    _open(page, served, "#/opensearch")
    rows = page.locator(".aa-fl-row")
    expect(rows).to_have_count(6)
    expect(page.locator(".aa-side .aa-cmds")).to_have_count(0)
    expect(rows.first).to_contain_text("search-legacy")
    expect(rows.first).to_contain_text("Open to anyone")
    expect(page.locator(".aa-ol-capacity")).to_contain_text("5 OCU are billed with no traffic at all")
    page.locator(".aa-fl-views button", has_text="Serverless").click()
    expect(rows).to_have_count(3)
    page.get_by_label("Search the collections and domains").fill("kb-support")
    expect(rows).to_have_count(1)
    rows.first.locator(".aa-fl-open").click()
    page.locator(".aa-fl-analyze-go").click()
    expect(page.locator(".aa-fl-panel, aside").first).to_contain_text("show nothing worth fixing")
    rows.first.get_by_text("kb-support", exact=True).click()
    expect(page.locator(".aa-os-indexes")).to_be_visible()
    assert _hash(page) == "#/opensearch/@store/kb-support"


def test_an_opensearch_page_says_whats_wrong_and_its_fix_opens_the_documents(page, served):
    _open(page, served, "#/opensearch/@store/vectors-prod")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("Its vectors need more memory than its nodes have")
    expect(page.locator(".aa-os-index")).to_have_count(4)
    expect(page.locator(".aa-report")).to_have_count(0)
    page.locator(".aa-ov-verdict a", has_text="See the ones without a vector").click()
    expect(page.locator(".aa-os-doc").first).to_contain_text("No vector")
    expect(page.locator(".aa-os-form input")).to_have_value("embedding is missing")
    page.locator(".aa-os-open").first.click()
    expect(page.locator(".aa-os-document")).to_contain_text("No vector came back with it")
    page.keyboard.press("Escape")
    expect(page.locator(".aa-os-document")).to_have_count(0)


def test_an_opensearch_index_shows_its_vector_field_filters_and_a_search_to_copy(page, served):
    _open(page, served, "#/opensearch/@store/vectors-prod?tab=indexes")
    page.locator(".aa-os-line", has_text="legacy-faq").click()
    expect(page.locator(".aa-os-vector")).to_contain_text("nmslib")
    expect(page.locator(".aa-os-detail")).to_contain_text("Fields to filter on")
    expect(page.locator(".aa-os-detail pre")).to_contain_text("client.search(index='legacy-faq'")
    page.locator(".aa-ov-verdict a", has_text="Documents").click()
    expect(page.locator(".aa-os-doc").first).to_be_visible()
    assert "index=legacy-faq" in _hash(page)


def test_an_opensearch_search_ranks_documents_and_finds_more_like_one(page, served):
    _open(page, served, "#/opensearch/@store/kb-support?tab=search")
    page.get_by_label("Question to search for").fill("How long do refunds take?")
    page.get_by_label("Question to search for").press("Enter")
    expect(page.locator(".aa-os-hit")).to_have_count(10)
    expect(page.locator(".aa-ov-verdict")).to_contain_text("is the nearest match")
    expect(page.get_by_label("Question to search for")).to_have_value("How long do refunds take?")
    page.locator(".aa-os-hit a", has_text="More like this").first.click()
    expect(page.locator(".aa-os-like")).to_be_visible()
    expect(page.locator(".aa-os-hit").first).to_be_visible()
    page.locator(".aa-os-hit a").first.click()
    expect(page.locator(".aa-os-document")).to_contain_text("dimensions, length")


def test_a_question_no_model_can_embed_says_so_and_offers_the_documents(page, served):
    _open(page, served, "#/opensearch/@store/vectors-prod?tab=search&index=legacy-faq&question=refunds")
    expect(page.locator(".aa-os-why")).to_contain_text("No Bedrock text model makes 768-dimension vectors")
    page.locator(".aa-os-why a").click()
    page.locator(".aa-os-open").first.click()
    page.locator(".aa-os-document a", has_text="Nearest documents").click()
    expect(page.locator(".aa-os-hit").first).to_be_visible()


def test_an_old_opensearch_address_opens_the_store_and_a_wrong_name_says_so(page, served):
    _open(page, served, "#/opensearch/indexes?target=vectors-prod&run=1")
    expect(page.locator(".aa-os-vector").first).to_be_visible()
    assert _hash(page).startswith("#/opensearch/@store/vectors-prod?tab=indexes")
    _open(page, served, "#/opensearch/@store/vectors-prd")
    expect(page.locator("main")).to_contain_text("vectors-prod")


def test_athena_opens_on_its_page_and_the_verdict_leads_to_why_queries_failed(page, served):
    _open(page, served, "#/athena")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("8 of 52 queries failed")
    expect(page.locator(".aa-side .aa-cmds")).to_have_count(0)
    expect(page.locator(".aa-report")).to_have_count(0)
    page.locator(".aa-ov-verdict a").first.click()
    expect(page.locator(".aa-at-cause").first).to_contain_text("Table not found")
    assert _hash(page).startswith("#/athena/failures")
    page.locator(".aa-at-cause", has_text="Bad data").click()
    expect(page.locator(".aa-at-cause-detail .aa-at-error")).to_contain_text("HIVE_BAD_DATA")


def test_an_athena_query_is_found_filtered_and_read_beside_the_list(page, served):
    _open(page, served, "#/athena/queries")
    rows = page.locator(".aa-at-query")
    expect(rows.first).to_be_visible()
    page.locator(".aa-at-search input, input.aa-at-search").first.fill("customer_id")
    expect(rows.first).to_contain_text("customer_id")
    rows.first.click()
    expect(page.locator(".aa-at-detail")).to_contain_text("GROUP BY")
    assert "query=" in _hash(page)


def test_athena_s_costs_say_what_to_change_and_open_the_table(page, served):
    _open(page, served, "#/athena/costs")
    expect(page.locator(".aa-ov-verdict")).to_contain_text("90% of what queries cost")
    detail = page.locator(".aa-at-kind-detail")
    expect(detail).to_contain_text("Partition sales.events")
    page.locator(".aa-at-kind").nth(1).click()
    expect(detail).not_to_contain_text("Partition sales.events")
    page.locator(".aa-at-kind").first.click()
    detail.locator("a", has_text="sales.events").first.click()
    expect(page.locator(".aa-at-tablepage .aa-ov-verdict")).to_be_visible()
    assert _hash(page).startswith("#/athena/@glue_table/sales.events")


def test_a_glue_table_s_page_says_why_it_answers_nothing_and_gives_the_sql(page, served):
    _open(page, served, "#/athena/tables")
    page.locator(".aa-at-table", has_text="sales.clicks").first.click()
    expect(page.locator(".aa-at-tablepage .aa-ov-verdict")).to_contain_text("none of its partitions")
    expect(page.locator(".aa-at-snippets")).to_contain_text("MSCK REPAIR TABLE")
    expect(page.locator(".aa-at-columns")).to_be_visible()


def test_a_crawler_that_failed_says_why(page, served):
    _open(page, served, "#/athena/crawlers")
    page.locator(".aa-at-crawler", has_text="events-crawler").click()
    expect(page.locator(".aa-at-crawler-detail")).to_contain_text("is not authorized to perform")
    expect(page.locator(".aa-at-crawler-detail")).to_contain_text("aws glue start-crawler --name events-crawler")


def test_a_query_is_priced_on_the_page_and_never_run(page, served):
    _open(page, served, "#/athena/price")
    page.get_by_label("The SQL to price").fill("SELECT * FROM sales.orders")
    page.locator(".aa-at-price button.aa-primary").click()
    expect(page.locator(".aa-ov-verdict")).to_be_visible()
    expect(page.get_by_label("What it reads")).to_contain_text("sales.orders")


def test_an_old_athena_address_opens_the_page_that_took_its_place(page, served):
    _open(page, served, "#/athena/table_info?table=sales.orders&run=1")
    expect(page.locator(".aa-at-tablepage")).to_be_visible()
    _open(page, served, "#/athena/expensive?run=1")
    expect(page.locator(".aa-at-kind").first).to_be_visible()
    assert _hash(page).startswith("#/athena/costs")
    _open(page, served, "#/athena/@glue_table/sales.order")
    expect(page.locator("main")).to_contain_text("sales.orders")


LINE = ".aa-lg-line"


def test_cloudwatch_logs_shows_every_group_s_newest_lines_together(page, served):
    _open(page, served)
    page.evaluate("location.hash = '#/cloudwatch_logs'")
    page.locator(LINE).first.wait_for()
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("error lines in")
    places = page.locator(".aa-lg-group")
    expect(places.filter(has_text="orders-etl")).to_be_visible()
    expect(places.filter(has_text="checkout-api")).to_be_visible()
    problem = page.locator(".aa-lg-problem").first
    problem.click()
    expect(problem).to_have_attribute("aria-pressed", "true")
    expect(page.locator(f"{LINE}:not(.aa-error)")).to_have_count(0)
    page.get_by_role("button", name="Show them all").click()
    expect(page.locator(f"{LINE}:not(.aa-error)").first).to_be_visible()


def _open_lines(page: Page, served: str, search: str = "") -> None:
    _open(page, served)
    page.evaluate(f"location.hash = '#/cloudwatch_logs/lines{search}'")
    page.locator(LINE).first.wait_for()


def test_a_line_s_level_is_a_badge_and_its_request_id_stands_out(page, served):
    _open_lines(page, served, "?groups=/ecs/checkout-api,/ecs/payments-worker")
    placed = page.locator(LINE, has_text="Order placed").first
    expect(placed.locator(".aa-level")).to_have_text("OK")
    charged = page.locator(LINE, has_text="charge accepted").first
    expect(charged.locator(".aa-level")).to_have_text("INFO")
    expect(charged.locator(".aa-log-id")).to_have_text(re.compile(r"^[0-9a-f-]{36}$"))
    expect(page.locator(f"{LINE}.aa-error .aa-level").first).to_have_text("ERROR")


def test_each_error_says_whether_it_is_new(page, served):
    """
    On two errors logged as the test runs, found by the word they share: the demo's own lines are as old as the served
    page, so whether they're new or still happening depends on when this test's turn comes.
    """
    now = datetime.now(timezone.utc)
    new_error, old_error = "ERROR LedgerClosed: ledger is read only", "ERROR LedgerDrift: ledger totals differ"
    recent = [now - timedelta(minutes=minutes) for minutes in (0, 1, 2)]
    lines = [(moment, text) for moment in recent for text in (new_error, old_error)]
    fake_logs.put_lines(fake_logs.PAYMENTS, "payments-worker/ledger", [*lines, (now - timedelta(minutes=90), old_error)])

    _open_lines(page, served, "?q=ledger")
    fresh = page.locator(".aa-lg-problem", has_text="LedgerClosed")
    known = page.locator(".aa-lg-problem", has_text="LedgerDrift")
    expect(fresh.locator(".aa-new")).to_have_text("New")
    expect(fresh).to_contain_text("still happening")
    expect(known).to_contain_text("up from 1")
    expect(known.locator(".aa-new")).to_have_count(0)


def test_dragging_across_the_chart_reads_only_that_time(page, served):
    _open_lines(page, served)
    box = page.locator(".aa-lg-bars").bounding_box()
    middle = box["y"] + box["height"] / 2
    page.mouse.move(box["x"] + box["width"] * 0.5, middle)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] * 0.9, middle, steps=4)
    page.mouse.up()
    expect(page.locator(".aa-lg-slice")).to_contain_text("errors")
    page.get_by_role("button", name="Read only this time").click()
    expect(page.locator(".aa-lg-zoom")).to_be_visible()
    assert "from=" in _hash(page) and "to=" in _hash(page)
    expect(page.get_by_role("button", name="Live")).to_be_disabled()
    page.locator(".aa-lg-zoom").click()
    expect(page.locator(".aa-lg-zoom")).to_have_count(0)


def test_the_kinds_of_line_can_be_hidden_or_opened(page, served):
    _open_lines(page, served)
    page.get_by_role("button", name="Hide START, END, REPORT").click()
    expect(page.locator(LINE, has_text="REPORT RequestId")).to_have_count(0)
    page.get_by_role("button", name="Kinds of line").click()
    kind = page.locator(".aa-lg-kind").first
    kind.get_by_role("button", name="Hide").click()
    page.get_by_role("button", name="Lines", exact=True).click()
    page.get_by_role("button", name="1 kind hidden").click()
    expect(page.get_by_role("button", name="1 kind hidden")).to_have_count(0)


def test_a_field_s_value_is_put_in_the_search(page, served):
    _open_lines(page, served, "?since=24h")
    page.locator(".aa-lg-facet").get_by_role("button", name="504").first.click()
    expect(page.locator(".aa-lg-search input")).to_have_value("status:504")
    expect(page.locator(f"{LINE}:not(.aa-error)")).to_have_count(0)


def test_arrow_keys_go_from_line_to_line(page, served):
    _open_lines(page, served)
    faces = page.locator(".aa-lg-face")
    faces.first.focus()
    page.keyboard.press("j")
    page.keyboard.press("ArrowDown")
    expect(faces.nth(2)).to_be_focused()
    page.keyboard.press("k")
    expect(faces.nth(1)).to_be_focused()


def test_a_request_is_followed_through_every_service_on_one_clock(page, served):
    _open_lines(page, served, f"?since=24h&q={fake_logs.FAILED_REQUEST}")
    page.locator(".aa-lg-follow").click()
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("Failed in checkout-api")
    expect(page.locator("main")).to_contain_text("with nothing logged")
    expect(page.locator("main")).to_contain_text("Charging the card")
    page.evaluate("location.hash = '#/cloudwatch_logs/request'")
    page.locator("main a", has_text="orders-api").first.click()
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("Failed in")
    assert "at=" in _hash(page)


def test_a_request_id_is_followed_through_every_log_group(page, served):
    _open(page, served)
    page.evaluate("location.hash = '#/cloudwatch_logs/lines?since=24h'")
    page.locator(LINE).first.wait_for()
    page.fill(".aa-lg-search input", fake_logs.FAILED_REQUEST)
    page.keyboard.press("Enter")
    expect(page.locator(LINE)).to_have_count(4)
    assert f"q={fake_logs.FAILED_REQUEST}" in _hash(page)
    expect(page.locator(LINE, has_text="checkout-api").first).to_be_visible()
    expect(page.locator(f"{LINE} mark").first).to_have_text(fake_logs.FAILED_REQUEST)
    page.locator(LINE).first.locator(".aa-lg-face").click()
    page.get_by_role("button", name="Lines around it").click()
    expect(page.locator(".aa-lg-around .aa-this")).to_contain_text(fake_logs.FAILED_REQUEST)


def test_a_lambda_line_opens_its_whole_run(page, served):
    _open(page, served)
    page.evaluate("location.hash = '#/cloudwatch_logs/lines?since=24h&groups=/aws/lambda/orders-etl&q=REPORT'")
    page.locator(".aa-lg-face").first.click()
    page.get_by_role("link", name="The whole run").click()
    page.locator(".aa-pagetitle", has_text="orders-etl").wait_for()
    assert "tab=logs" in _hash(page) and "request=" in _hash(page)


def test_live_follows_the_log_groups_until_it_s_turned_off(page, served):
    _open(page, served)
    page.evaluate("location.hash = '#/cloudwatch_logs'")
    live = page.get_by_role("button", name="Live")
    live.click()
    expect(page.locator(".aa-lg-live")).to_contain_text("following")
    live.click()
    expect(page.locator(".aa-lg-live")).to_have_count(0)


def test_log_groups_picked_are_read_together(page, served):
    _open(page, served)
    page.evaluate("location.hash = '#/cloudwatch_logs/groups'")
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("a month across")
    checkout = page.locator("li", has_text="/ecs/checkout-api").last
    checkout.get_by_role("button", name="What to do about").click()
    expect(page.locator(".aa-lg-findings")).to_contain_text("aws logs put-retention-policy")
    for name in ("/ecs/checkout-api", "/ecs/payments-worker"):
        page.get_by_role("checkbox", name=f"Read {name}").check()
    page.locator(".aa-lg-picked a").click()
    page.locator(LINE).first.wait_for()
    expect(page.locator(".aa-lg-group")).to_have_count(2)
    assert "groups=/ecs/checkout-api,/ecs/payments-worker" in _hash(page)


def test_step_functions_opens_on_its_list_with_no_menu_and_old_addresses_land_on_a_page(page, served):
    _open(page, served, "#/stepfunctions")
    expect(page.locator(".aa-fl-row").first).to_be_visible(timeout=20_000)
    expect(page.locator(".aa-side .aa-cmds")).to_have_count(0)
    line = page.locator(".aa-fl-line")
    expect(line).to_contain_text("in 7 days", timeout=20_000)
    expect(line).to_contain_text("didn't succeed")
    page.evaluate("location.hash = '#/stepfunctions/overview?run=1'")
    page.wait_for_url("**#/stepfunctions/machines")
    page.evaluate("location.hash = '#/stepfunctions/graph?name=order-pipeline&timings=True&run=1'")
    page.wait_for_url("**#/stepfunctions/@machine/order-pipeline?by=timings")
    expect(page.locator(".aa-side .aa-cmds")).to_have_count(0)


def test_where_time_goes_is_a_table_whose_states_are_on_the_graph(page, served):
    """
    Each state's share of the time is in its row, whatever it is: a test that starts an execution changes the shares.
    """
    _open(page, served, "#/stepfunctions/@machine/order-pipeline?by=timings")
    timings = page.locator(".aa-sfn-timings")
    expect(timings.locator("tbody tr", has_text="ProcessItems")).to_contain_text(re.compile(r"\d\d\.\d%"), timeout=20_000)
    expect(timings).to_contain_text("LoadOrders runs unevenly")
    timings.locator(".aa-sfn-state-name", has_text="LoadOrders").click()
    expect(timings.locator("tr.aa-on")).to_contain_text("LoadOrders")


def test_an_execution_is_compared_with_the_last_that_worked_and_with_one_picked(page, served):
    _open(page, served, "#/stepfunctions/@machine/order-pipeline?tab=executions&execution=ord-7f3a")
    page.get_by_role("link", name="Compare with one that worked").click()
    compared = page.locator(".aa-sfn-compare")
    expect(compared.locator(".aa-ov-verdict")).to_contain_text("Its input has no customer_id, which ord-cfae's had")
    expect(compared.locator(".aa-sfn-inputs")).to_contain_text("missing here")
    _pick(page, "The execution to compare with", "ord-77e0")
    expect(compared.locator(".aa-sfn-compared thead")).to_contain_text("ord-77e0")
    page.wait_for_url("**other=ord-77e0**")
    compared.locator(".aa-sfn-state-name", has_text="LoadOrders").click()
    expect(page.locator(".aa-sfn-step h4")).to_have_text("LoadOrders")


def test_compares_old_address_opens_the_executions_own_page(page, served):
    _open(page, served, "#/stepfunctions/compare?execution=order-pipeline/ord-0b17&run=1")
    expect(page.locator(".aa-pagetabs a.aa-on")).to_have_text("Compare")
    expect(page.locator(".aa-sfn-compare .aa-ov-verdict")).to_contain_text("It ran out of time in ResizeImage")


def test_a_functions_wires_open_the_things_they_name(page, served):
    api_id = boto3.client("apigateway").get_rest_apis()["items"][0]["id"]
    lam = boto3.client("lambda")
    source = f"arn:aws:execute-api:us-east-1:123456789012:{api_id}/*/POST/orders"
    lam.add_permission(FunctionName="orders-etl", StatementId="wired-api", Action="lambda:InvokeFunction",
                       Principal="apigateway.amazonaws.com", SourceArn=source)
    try:
        _open(page, served, "#/lambda_functions/@function/orders-etl")
        wired = page.locator(".aa-ov-wired")
        expect(wired.get_by_role("link", name="acme-uploads")).to_have_attribute("href", "#/s3/@bucket/acme-uploads")
        wired.get_by_role("link", name=api_id).click()
        expect(page.locator(".aa-tab.aa-on")).to_contain_text(api_id)
        assert _hash(page) == f"#/apigateway/@api/{api_id}"
        expect(page.locator(".aa-ov-map, .aa-ov").first).to_be_visible()
    finally:
        lam.remove_permission(FunctionName="orders-etl", StatementId="wired-api")


def test_syncing_a_data_source_says_how_many_files_it_dealt_with(page, served):
    _open(page, served, "#/bedrock_kb/@kb/sales-playbooks?tab=syncs")
    panel = page.locator(".aa-kb-syncs")
    expect(panel).to_contain_text("0 of 5 files synced", timeout=20_000)
    panel.get_by_role("button", name="Sync crm-exports now").click()
    expect(panel).to_contain_text("crm-exports is synced: 4 added", timeout=30_000)
    expect(panel).to_contain_text("4 of 5 files synced", timeout=20_000)
    expect(panel).to_contain_text("Nothing is waiting for a sync")
    expect(panel.get_by_role("button", name="Sync crm-exports now")).to_be_enabled()
