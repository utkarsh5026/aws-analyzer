"""
`aws-analyzer demo`: the page on a made-up account. The account is made in a process of its own, as the command does,
because its seeds set hooks on the analyzers that other tests read their own fakes through; there every connection out
of the machine is refused, so a read that slipped past the fakes fails here.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest

from aws_analyzer.server import cli
from aws_analyzer.server import demo as demomod
from aws_analyzer.server.links import PageLink

ROOT = Path(__file__).resolve().parents[1]
FORCED = tomllib.loads((ROOT / "pyproject.toml").read_text())["tool"]["hatch"]["build"]["targets"]["wheel"]["force-include"]
CHECK_SECONDS = 180

SERVED = '''
import json, logging, socket, time

def refuse(self, address):
    raise AssertionError(f"the demo tried to connect to {address}")

socket.socket.connect = socket.socket.connect_ex = refuse
from starlette.testclient import TestClient
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.demo import demo_account
from aws_analyzer.server.runner import ReportRunner, Settings

HEADERS = {TOKEN_HEADER: "t"}
PAGES = ["api/attention/" + key for key in ("s3", "lambda_functions", "dynamodb", "messaging", "vpc", "athena")]
PAGES += ["api/lambda_functions/functions/orders-etl", "api/stepfunctions/machines?step=numbers", "api/ecs/services",
          "api/glue/jobs?step=runs", "api/iam/roles?step=policies",
          "api/redshift/warehouses?step=usage", "api/rds/databases?step=usage",
          "api/apigateway/apis?step=numbers", "api/bedrock_kb/kbs?step=details", "api/opensearch/stores?step=details",
          "api/cloudwatch_logs/lines?since=1h", "api/sagemaker_env/running", "api/athena/overview"]

def finish(client, job):
    path = f"api/jobs/{job}/events?token=t"
    with client.stream("GET", path) as stream:
        return "".join(stream.iter_text())

refused = []
logging.getLogger("moto").addHandler(type("Kept", (logging.Handler,), {"emit": lambda self, it: refused.append(it.getMessage())})())

with demo_account() as scene:
    runner = ReportRunner(Settings(region="us-east-1", allow_uploads=True, is_demo=True), views=scene.views)
    client = TestClient(create_app(runner, "t", agent=scene.agent), headers=HEADERS)
    found = {page: client.get(page).status_code for page in PAGES}
    found["demo"] = client.get("api/catalog").json()["demo"]
    for name, question in (("its own", "Which Lambda failed last night, and why?"), ("another", "How big is my bucket?")):
        asked = client.post("api/agent/sessions", json={"question": question})
        found[name] = finish(client, asked.json()["job"]["id"])
    deadline = time.time() + 20
    while not (waiting := scene.views["s3"].core.session.client("sqs", region_name="us-east-1").get_queue_attributes(
            QueueUrl="https://sqs.us-east-1.amazonaws.com/123456789012/orders",
            AttributeNames=["ApproximateNumberOfMessages"])["Attributes"]["ApproximateNumberOfMessages"] != "0"):
        assert time.time() < deadline, "the orders queue never filled"
        time.sleep(0.5)
    wait = client.post("api/watch/waits", json={"kind": "queue", "name": "orders", "wait": "empty"})
    found["wait"] = wait.status_code
    found["filled"], found["moto"] = waiting, refused
print("FOUND" + json.dumps(found))
'''


@pytest.fixture(scope="module")
def found() -> dict:
    """
    What the made-up account's pages answered, with a real account's settings around to be ignored.
    """
    env = {**os.environ, "PYTHONPATH": str(ROOT / "src"), "AWS_PROFILE": "work", "AWS_ENDPOINT_URL": "http://example.com"}
    ran = subprocess.run([sys.executable, "-c", SERVED], env=env, capture_output=True, text=True, timeout=CHECK_SECONDS)
    assert ran.returncode == 0, ran.stderr[-3000:]
    return json.loads(ran.stdout.partition("FOUND")[2])


def test_every_service_answers_and_nothing_leaves_the_machine(found):
    pages = {page: status for page, status in found.items() if page.startswith("api/")}
    assert set(pages.values()) == {200}, pages
    assert found["demo"] is True and found["wait"] == 200


def test_its_queue_fills_and_moto_runs_no_container(found):
    assert found["filled"] is True
    assert found["moto"] == []


def test_the_agent_answers_its_question_and_owns_up_to_being_a_script_on_any_other(found):
    assert "orders-etl" in found["its own"] and "is a script" not in found["its own"]
    assert "is a script, not a model" in found["another"]
    assert "read everything" not in found["its own"]


def test_nothing_of_a_real_account_is_left(monkeypatch):
    monkeypatch.setattr(os, "environ", {"AWS_PROFILE": "work", "AWS_ENDPOINT_URL_S3": "http://example.com",
                                        "AWS_ACCESS_KEY_ID": "real", "AWS_CONFIG_FILE": "/home/me/.aws/config"})
    demomod.leave_aws_behind()
    assert "AWS_PROFILE" not in os.environ and "AWS_ENDPOINT_URL_S3" not in os.environ
    assert (os.environ["AWS_ACCESS_KEY_ID"], os.environ["AWS_CONFIG_FILE"]) == ("testing", os.devnull)
    assert {os.environ[name] for name in demomod.KEPT_FILES} == {"off"}


def test_pages_that_open_at_once_dont_deadlock_loading_a_service():
    code = """
import threading
from aws_analyzer.server.catalog import load_services
load_services()
import boto3
gate, failed = threading.Barrier(3), []
def load(name):
    gate.wait()
    try:
        __import__("aws_analyzer.cloudwatch_logs" + name, fromlist=["x"])
    except Exception as exc:
        failed.append(type(exc).__name__)
threads = [threading.Thread(target=load, args=(name,)) for name in ("", ".analysis", ".helpers")]
[each.start() for each in threads], [each.join() for each in threads]
print(failed)
"""
    env = {**os.environ, "PYTHONPATH": str(ROOT / "src")}
    ran = subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True, timeout=60)
    assert ran.stdout.strip() == "[]", ran.stderr


def test_the_wheel_ships_every_module_the_account_is_made_of():
    shipped = {Path(source).stem: ROOT / source for source, target in FORCED.items() if "/demo_data/" in target}
    needed = {"demo", "fake_s3_lake", "fake_messaging", "fake_watch", "fake_live_execution"}
    for name in list(shipped):
        needed.update(re.findall(r"^\s*from (fake_\w+) import", shipped[name].read_text(), re.MULTILINE))
    assert needed <= set(shipped)
    sources = {source for source, target in FORCED.items() if "/demo_data/" in target}
    assert all((ROOT / source).is_file() for source in sources)


def test_without_moto_it_says_what_to_install(monkeypatch, capsys):
    monkeypatch.setitem(sys.modules, "moto", None)
    monkeypatch.setattr(cli, "page_link", lambda port, token, **_: PageLink(
        url=f"http://127.0.0.1:{port}/", local=f"http://127.0.0.1:{port}/", where="this machine", token=token))
    assert cli.main(["demo", "--port", "8790"]) == 1
    assert 'pip install "aws-analyzer[demo]"' in capsys.readouterr().err
