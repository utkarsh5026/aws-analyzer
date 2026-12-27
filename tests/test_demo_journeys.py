"""
The whole app as someone trying it meets it: `aws-analyzer demo` started as a command, the link it prints opened in
Chromium, every service opened from Home, and the journeys test_web_page.py's smaller scene can't make, through SNS
topics, EventBridge rules and a VPC's tabs. Everything between the click and moto is real, the command line included.
"""

from __future__ import annotations

import os
import re
import signal
import subprocess
import sys
import threading
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import pytest

from test_web_page import Troubles, _free_port, _hash, _page_in, chromium, expect  # noqa: F401

pytestmark = pytest.mark.xdist_group("demo_journeys")

SOURCES = Path(__file__).resolve().parents[1] / "src"
START_SECONDS = 120
STOP_SECONDS = 20
READ_MS = 30_000
DRAWN = "main .aa-ov-verdict, main .aa-s3-rows a, main a[href*='/@']"
LINK = re.compile(r"Open: (\S+)")


@dataclass
class Demo:
    """
    A running `aws-analyzer demo`: the link it printed and the environment it runs in.
    """

    link: str
    env: dict[str, str]

    def at(self, place: str) -> str:
        return f"{self.link}{place}"


def _command(*words: str) -> list[str]:
    return [sys.executable, "-m", "aws_analyzer", *words]


def _demo_environment(home: Path) -> dict[str, str]:
    """
    A machine with no AWS account: no AWS settings, and an empty home folder for what the server keeps.
    """
    kept = {name: value for name, value in os.environ.items() if not name.startswith("AWS_")}
    return {**kept, "HOME": str(home), "XDG_CACHE_HOME": str(home / ".cache"), "PYTHONPATH": str(SOURCES),
            "PYTHONUNBUFFERED": "1"}


def _printed_link(process: subprocess.Popen[str]) -> str:
    """
    The link the command prints once it's up; a command that ends or stays silent fails with what it said.
    """
    said = []
    silent = threading.Timer(START_SECONDS, process.kill)
    silent.start()
    try:
        for line in process.stdout:
            said.append(line)
            if found := LINK.search(line):
                return found.group(1)
    finally:
        silent.cancel()
    raise AssertionError("aws-analyzer demo printed no link:\n" + "".join(said)[-3000:])


@pytest.fixture(scope="module")
def demo(chromium, tmp_path_factory) -> Iterator[Demo]:  # noqa: F811
    """
    The demo, running for this file's tests, then stopped with Ctrl+C, which it must take as a normal end.
    """
    env = _demo_environment(tmp_path_factory.mktemp("home"))
    command = _command("demo", "--quiet", "--port", str(_free_port()))
    process = subprocess.Popen(command, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        yield Demo(_printed_link(process), env)
        process.send_signal(signal.SIGINT)
        said, _ = process.communicate(timeout=STOP_SECONDS)
        assert process.returncode == 0 and "Traceback" not in said, said[-3000:]
    finally:
        if process.poll() is None:
            process.kill()
            process.communicate()


@pytest.fixture
def page(chromium):  # noqa: F811
    troubles = Troubles()
    page = _page_in(chromium, troubles)
    page.set_default_timeout(READ_MS)
    yield page
    page.close()
    assert troubles.errors == []


def _go(page, place: str) -> None:
    page.evaluate("place => { location.hash = place; }", place)


def _title(page):
    return page.locator(".aa-pagetitle")


def _is_drawn(page) -> None:
    """
    Waits until the open page has read what it shows: a line of a list or a verdict is there, its waiting scene gone,
    and nothing failed.
    """
    expect(page.locator(DRAWN).first).to_be_visible(timeout=READ_MS)
    expect(page.locator("main .aa-waiting-scene")).to_have_count(0, timeout=READ_MS)
    expect(page.locator("main .aa-trouble")).to_have_count(0)


def test_every_service_opens_from_home_and_draws(page, demo):
    """
    Each service on Home, opened by its link as a first visitor does, shows its page and no error.
    """
    page.goto(demo.link)
    expect(page.locator(".aa-demo")).to_have_text("Demo data")
    services = page.locator(".aa-browse a")
    expect(services.first).to_be_visible()
    places = services.evaluate_all("links => links.map(link => link.getAttribute('href'))")
    assert len(places) >= 15
    for place in places:
        page.locator(f".aa-browse a[href='{place}']").first.click()
        _is_drawn(page)
        assert _hash(page).startswith(place)
        page.goto(demo.at("#/"))


def test_a_failing_function_is_found_from_the_list_and_explained(page, demo):
    """
    What the welcome says to try first: orders-etl in the list, then its errors with a cause.
    """
    page.goto(demo.at("#/lambda_functions/list"))
    page.locator("main a", has_text="orders-etl").first.click()
    expect(_title(page)).to_contain_text("orders-etl")
    page.locator(".aa-pagetabs a", has_text="Errors").click()
    expect(page.locator("main")).to_contain_text("causes", timeout=READ_MS)
    assert "tab=errors" in _hash(page)


def test_a_topic_says_who_turns_its_messages_away_and_leads_to_them(page, demo):
    page.goto(demo.at("#/messaging/topics"))
    page.locator(".aa-mx-line", has_text="orders-events").click()
    assert _hash(page) == "#/messaging/@topic/orders-events"
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("partner-webhooks and audit-events turn away")
    expect(page.locator(".aa-mx-letin")).to_contain_text("aws sqs set-queue-attributes")
    expect(page.locator(".aa-mx-neighbours")).to_contain_text("What it delivers to")
    page.locator("a.aa-mx-node", has_text="shipping-updates").click()
    expect(_title(page)).to_contain_text("shipping-updates")
    assert _hash(page) == "#/messaging/@queue/shipping-updates"


def test_a_rule_says_what_it_matches_and_where_it_sends(page, demo):
    page.goto(demo.at("#/messaging/rules"))
    page.locator(".aa-mx-line", has_text="order-placed").click()
    assert _hash(page) == "#/messaging/@rule/shop/order-placed"
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("audit-events turns away everything")
    expect(page.locator(".aa-mx-settings")).to_contain_text("Its pattern, as written")
    expect(page.locator(".aa-mx-neighbours")).to_contain_text("fraud-check")


@pytest.mark.parametrize(("name", "moved_to"), [
    ("orders-dlq", "#/messaging/@queue/orders-dlq"), ("price-alerts", "#/messaging/@topic/price-alerts"),
])
def test_a_name_alone_opens_its_own_page_from_another_things(page, demo, name, moved_to):
    """
    An address that knows only a name moves to its kind's page, not back to the thing that was open before.
    """
    page.goto(demo.at("#/messaging/@rule/shop%2Forder-placed"))
    expect(page.locator(".aa-ov-verdict-head")).to_be_visible(timeout=READ_MS)
    _go(page, f"#/messaging/@any/{name}")
    expect(_title(page)).to_contain_text(name)
    expect(page.locator(".aa-ov-verdict-head")).to_be_visible(timeout=READ_MS)
    expect(page).to_have_url(re.compile(f"{re.escape(moved_to)}$"))


def test_a_name_that_isnt_there_says_so_and_stays(page, demo):
    page.goto(demo.at("#/messaging/@rule/shop%2Forder-placed"))
    expect(page.locator(".aa-ov-verdict-head")).to_be_visible(timeout=READ_MS)
    _go(page, "#/messaging/@any/no-such-thing")
    expect(page.locator("main .aa-trouble")).to_contain_text("no-such-thing")
    assert _hash(page) == "#/messaging/@any/no-such-thing"


def test_an_answer_that_comes_late_doesnt_replace_the_page_opened_since(page, demo):
    """
    A slow read of one queue, left for another: its answer, back last, isn't drawn as the other's.
    """
    held = []
    page.route("**/api/messaging/thing?*name=orders-dlq*", held.append)
    page.goto(demo.at("#/messaging/@queue/orders-dlq"))
    expect(page.locator("main .aa-waiting-scene")).to_be_visible(timeout=READ_MS)
    _go(page, "#/messaging/@queue/shipping-updates")
    settings = page.locator(".aa-mx-node.aa-here")
    expect(settings).to_contain_text("shipping-updates", timeout=READ_MS)
    with page.expect_response("**/api/messaging/thing?*name=orders-dlq*"):
        held[0].continue_()
    page.wait_for_timeout(300)
    expect(settings).to_contain_text("shipping-updates")


@pytest.mark.parametrize(("tab", "shows"), [
    ("Subnets", ["private-c", "can't get out", "249 of 251"]),
    ("Routes", ["3 route tables", "NAT gateway"]),
    ("Security groups", ["lets anyone on the internet reach SSH", "aws ec2 revoke-security-group-ingress"]),
    ("Endpoints", ["secretsmanager", "private DNS off", "aws ec2 create-vpc-endpoint"]),
    ("Inside", ["2 Lambda functions", "report-api", "OpenSearch domain"]),
])
def test_each_tab_of_a_vpc_answers_its_question(page, demo, tab, shows):
    page.goto(demo.at("#/vpc/@vpc/acme-prod"))
    expect(page.locator(".aa-ov-verdict-head")).to_contain_text("has no way out", timeout=READ_MS)
    page.locator(".aa-pagetabs a", has_text=tab).click()
    for words in shows:
        expect(page.locator(".aa-vpc-table")).to_contain_text(words)


def test_the_url_command_prints_the_running_demos_link(demo):
    said = subprocess.run(_command("url", "--plain"), env=demo.env, capture_output=True, text=True, timeout=60)
    assert said.stdout.split() == [demo.link]
