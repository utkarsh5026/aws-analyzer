"""
SageMaker's tabs as data (src/aws_analyzer/server/sagemaker_pages.py and its routes, over the pure
sagemaker_env/analysis/*_story.py): each on demo.py's Studio space and account, then what each says when there's
nothing there or nothing wrong, with no AWS behind it.
"""

from __future__ import annotations

import inspect
from datetime import datetime, timezone

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from test_server_machine_page import HOOKS, _demo

from aws_analyzer.sagemaker_env import (
    AccessReport,
    EndpointReport,
    EnvReport,
    PipelinesReport,
    RunningReport,
    SageMakerAnalyzer,
    SageMakerView,
    TrainingList,
    access_story,
    billing_story,
    endpoint_story,
    env_story,
    own_frame,
    pipelines_verdict,
    training_verdict,
)
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
NOW = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)
TABS = ("disk", "envs", "running", "training", "endpoints", "pipelines", "access")


@pytest.fixture
def core(monkeypatch):
    for hook in HOOKS:
        monkeypatch.setattr(SageMakerAnalyzer, hook, inspect.getattr_static(SageMakerAnalyzer, hook))
    return SageMakerAnalyzer(region="us-east-1", **_demo().seed_sagemaker_env())


@pytest.fixture
def client(core):
    view = SageMakerView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region="us-east-1"), views={"sagemaker_env": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, part: str, **params: object):
    return client.get(f"/api/sagemaker_env/{part}", params=params, headers={TOKEN_HEADER: TOKEN})


def _read(client: TestClient, part: str, **params: object) -> dict:
    answer = _get(client, part, **params)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _by_name(lines: list[dict]) -> dict[str, dict]:
    return {line["name"]: line for line in lines}


@pytest.mark.parametrize("tab", TABS)
def test_every_tab_leads_with_a_verdict_and_needs_the_token(client, tab):
    page = _read(client, tab)
    assert page["verdict"]["headline"].endswith(".")
    assert page["verdict"]["tone"] in ("bad", "warn")
    assert page["read_at"].endswith("Z")
    assert "<" not in page["verdict"]["headline"], "the page draws it, so no HTML comes with it"
    assert client.get(f"/api/sagemaker_env/{tab}").status_code in (401, 403)


def test_the_disk_says_what_fills_it_and_what_clearing_takes(client):
    page = _read(client, "disk")
    assert "88% full" in page["verdict"]["headline"]
    kinds = {tile["label"]: tile["kind"] for tile in page["tiles"]}
    assert kinds["data/raw/"] == "folder" and kinds["pip cache"] == "clearable"
    assert page["clearable_size"] == sum(part["size"] for part in page["clearable"])
    stale = [file for file in page["largest"] if file["is_stale"]]
    assert len(stale) == page["stale"] == 2
    assert stale[0]["move"].startswith("aws s3 cp ")
    assert page["bigger"]["size_gb"] == 100

    raw = next(tile for tile in page["tiles"] if tile["label"] == "data/raw/")
    deeper = _read(client, "disk", path=raw["path"])
    assert deeper["path"].endswith("/data/raw") and deeper["home"] == page["home"]
    refused = _get(client, "disk", path="/nope")
    assert refused.status_code == 400 and "/nope" in refused.json()["message"]


def test_each_kernel_is_beside_the_environment_it_starts(client):
    page = _read(client, "envs")
    pairs = {(pair["kernel"] or {}).get("name"): pair for pair in page["pairs"]}
    assert pairs["py310"]["env"]["name"] == "py310" and pairs["py310"]["kept"] is True
    assert pairs["legacy"]["kernel"]["is_broken"] and pairs["legacy"]["env"] is None
    assert pairs[None]["env"]["is_lost"], "scratch is in no kernel's menu and goes when the app stops"
    assert {fix["where"] for fix in page["fixes"]} == {"cell", "terminal"}


def test_running_now_says_what_looks_forgotten_and_how_to_stop_it(client):
    page = _read(client, "running")
    things = _by_name(page["running"])
    assert [thing["hourly"] or 0 for thing in page["running"]] == sorted(
        (thing["hourly"] or 0 for thing in page["running"]), reverse=True)
    assert things["old-experiment"]["is_forgotten"]
    assert things["old-experiment"]["stop"].startswith("aws sagemaker stop-notebook-instance")
    assert things["churn-analysis"]["is_this"] and not things["churn-analysis"]["stop"]
    assert things["xgb-tuning-7"]["monthly"] is None, "a job ends by itself, so no month is priced"
    assert page["totals"]["forgotten"] == sum(thing["is_forgotten"] for thing in page["running"]) == 3
    assert _by_name(page["stopped"])["archive-2024"]["delete"].startswith("aws sagemaker delete-notebook-instance")

    settings = dict(_read(client, "notebook", name=things["forecasting"]["lookup"])["settings"])
    assert settings["Space"].startswith("forecasting")
    missing = _get(client, "notebook", name="nope")
    assert missing.status_code in (400, 404) and "nope" in missing.json()["message"]


def test_training_jobs_say_why_each_failed_the_failures_first(client):
    page = _read(client, "training")
    assert [job["tone"] for job in page["jobs"]] == ["bad", "bad", "bad", "live", "ok"]
    jobs = _by_name(page["jobs"])
    assert jobs["churn-xgb-0517"]["kind"] == "Missing package"
    assert jobs["resnet-capacity-0514"]["never_started"] and jobs["resnet-capacity-0514"]["cost"] is None
    assert page["totals"]["failed"] == 3
    assert _get(client, "training", since="nonsense").status_code == 400


def test_a_job_s_page_marks_where_the_script_broke(client):
    page = _read(client, "job", name="bert-finetune-0516")
    assert page["broke"]["file"].endswith("finetune.py") and page["broke"]["line"] == 88
    assert [phase["is_billed"] for phase in page["phases"]] == [False, True, True]
    assert [host["has_error"] for host in page["hosts"]] == [True, False]
    assert page["steps"][0] == "Lower the batch size"
    assert dict(page["inputs"])["train"].startswith("s3://")

    never = _read(client, "job", name="resnet-capacity-0514")
    assert never["hosts"] == [] and never["broke"] is None
    assert "nothing was billed" in never["verdict"]["detail"]
    running = _read(client, "job", name="xgb-tuning-7")
    assert running["job"]["tone"] == "live" and running["steps"] == []
    missing = _get(client, "job", name="nope")
    assert missing.status_code == 404 and "nope" in missing.json()["message"]


def test_endpoints_say_which_nobody_calls_and_how_to_bring_one_back(client):
    page = _read(client, "endpoints", days=7)
    endpoints = _by_name(page["endpoints"])
    assert endpoints["churn-v1"]["can_go"] and "create-endpoint" in endpoints["churn-v1"]["bring_back"]
    assert not endpoints["churn-v2"]["can_go"] and len(endpoints["churn-v2"]["daily"]) == 7
    assert endpoints["sentiment-serverless"]["requests"] is None
    assert _get(client, "endpoints", days=0).status_code == 400


def test_a_pipeline_s_run_is_drawn_with_the_step_that_broke(client):
    listed = _read(client, "pipelines")["pipelines"]
    assert listed[0]["name"] == "churn-pipeline" and listed[0]["streak"] == 2
    run = _read(client, "run", pipeline="churn-pipeline")["run"]
    steps = _by_name(run["steps"])
    assert steps["TrainModel"]["tone"] == "bad" and steps["TrainModel"]["job"] == "churn-xgb-0517"
    assert steps["Evaluate"]["start"] is None, "it never ran, so it has no place in time"
    assert run["retry"].startswith("aws sagemaker retry-pipeline-execution")
    assert all(edge["source"] in steps and edge["target"] in steps for edge in run["edges"])

    older = _read(client, "run", pipeline="churn-pipeline", run="2")["run"]
    assert older["name"] == "run-0515" and older["tone"] == "ok" and older["retry"] == ""
    missing = _get(client, "run", pipeline="nope")
    assert missing.status_code == 404 and "nope" in missing.json()["message"]


def test_who_got_in_leads_with_who_was_refused(client):
    page = _read(client, "access")
    assert page["lanes"][0]["who"] == "contractor-2023" and page["lanes"][0]["refused"] == 2
    assert page["totals"]["refused_who"] == "contractor-2023" and page["totals"]["root"] == 1
    assert "lookup-events" in page["lookup"]
    assert _get(client, "access", days=999).status_code == 400


def test_a_tab_is_read_once_until_asked_again(client, core, monkeypatch):
    reads: list[int] = []
    endpoints = core.endpoints
    monkeypatch.setattr(core, "endpoints", lambda **kwargs: reads.append(1) or endpoints(**kwargs))
    _read(client, "endpoints")
    _read(client, "endpoints")
    assert len(reads) == 1
    _read(client, "endpoints", refresh="true")
    assert len(reads) == 2


def test_an_aws_refusal_is_said_in_words(client, core, monkeypatch):
    def refused(**_kwargs: object) -> None:
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "ListEndpoints")

    monkeypatch.setattr(core, "endpoints", refused)
    answer = _get(client, "endpoints")
    assert answer.status_code == 502 and "AccessDenied" in answer.json()["message"]


def test_an_empty_account_says_so_calmly():
    stories = [
        billing_story(RunningReport("us-east-1")).verdict,
        endpoint_story(EndpointReport("us-east-1")).verdict,
        pipelines_verdict(PipelinesReport("us-east-1"), []),
        training_verdict(TrainingList("us-east-1")),
        access_story(AccessReport("us-east-1", 30), NOW).verdict,
        env_story(EnvReport("studio")).verdict,
    ]
    for verdict in stories:
        assert verdict.headline.endswith(".")
        assert verdict.tone not in ("bad", "warn"), verdict


def test_an_error_s_own_frame_is_the_script_s_not_the_library_s():
    error = [
        "Traceback (most recent call last):",
        '  File "/opt/ml/code/train.py", line 12, in <module>',
        '  File "/opt/conda/lib/python3.10/site-packages/torch/nn.py", line 900, in forward',
        "ValueError: no",
    ]
    assert own_frame(error) == ("/opt/ml/code/train.py", 12)
    assert own_frame(["ValueError: no"]) == ("", 0)


def test_the_tabs_answer_what_someone_asks_next(client):
    def asked(part: str, **params: object) -> list[str]:
        return [answer["question"] for answer in _read(client, part, **params)["answers"]]

    assert asked("disk") == ["What can I delete safely?", "What happens when it fills?"]
    assert asked("running") == ["Is it safe to stop them?"] and asked("training") == ["What do I do first?"]
    assert asked("endpoints") == ["Can I delete the idle ones?"]
    assert asked("job", name="churn-xgb-0517") == ["What do I do first?", "Did I lose the work?"]
