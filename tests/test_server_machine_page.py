"""
SageMaker's "This machine" page (src/aws_analyzer/server/machine_pages.py, machine_watch.py and their route), and the
reads under it: CPU ticks from /proc, each kernel's notebook from the Jupyter server's sessions, the verdict, the
passing checks and the findings said once. The page itself runs on demo.py's Studio space (its fake machine, Jupyter
server and clients), with the class hooks it patches put back after each test.
"""

from __future__ import annotations

import importlib.util
import inspect
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from aws_analyzer.sagemaker_env import (
    SageMakerAnalyzer,
    SageMakerView,
    busy_share,
    kernel_id_of,
    parse_proc_stat,
    parse_process_ticks,
    parse_sessions,
)
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.feeds import FEEDS
from aws_analyzer.server.machine_watch import (
    LiveProcess,
    MachineWatch,
    busiest_notebook,
    is_forgotten,
    process_kind,
    watch_for,
)
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"
HOOKS = ("_cpu_ticks", "_process_ticks", "_jupyter_get")
NOW = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)


def _demo():
    if "demo" in sys.modules:
        return sys.modules["demo"]
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    module = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def core(monkeypatch):
    for hook in HOOKS:
        monkeypatch.setattr(SageMakerAnalyzer, hook, inspect.getattr_static(SageMakerAnalyzer, hook))
    return SageMakerAnalyzer(region="us-east-1", **_demo().seed_sagemaker_env())


@pytest.fixture
def client(core):
    view = SageMakerView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region="us-east-1"), views={"sagemaker_env": view})
    yield TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))
    watch_for(core).stop()


# ----------------------------------------------------------------------------- the reads, pure


def test_cpu_ticks_and_busy_share():
    assert parse_proc_stat("cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 1 2 3\n") == (150, 1000)
    assert busy_share((150, 1000), (250, 1200)) == pytest.approx(0.5)
    assert busy_share(None, (250, 1200)) is None and busy_share((150, 1000), (150, 1000)) is None
    stat = "311 (jupyter lab (x)) S 1 311 311 0 -1 4194560 100 0 0 0 70 30 0 0 20 0 9 0 500 0 0"
    assert parse_process_ticks(stat) == 100


def test_kernel_ids_and_sessions():
    args = ["python", "-m", "ipykernel_launcher", "-f", "/home/u/.local/share/jupyter/runtime/kernel-1c9e-ab.json"]
    assert kernel_id_of(args) == "1c9e-ab" and kernel_id_of(["jupyter-lab", "--ip=0.0.0.0"]) == ""
    sessions = parse_sessions([
        {"path": "notebooks/a.ipynb", "kernel": {"id": "k1", "name": "py310", "execution_state": "busy",
                                                 "last_activity": "2026-12-12T11:59:00.5Z", "connections": 1}},
        {"name": "b.ipynb", "kernel": {"id": "k2"}},
        {"path": "c.ipynb"},
        "not a session",
    ])
    assert [(s.kernel_id, s.path, s.state) for s in sessions] == [("k1", "notebooks/a.ipynb", "busy"),
                                                                    ("k2", "b.ipynb", "")]
    assert sessions[0].last_activity == datetime(2026, 12, 12, 11, 59, 0, 500000, tzinfo=timezone.utc)


def test_jupyter_sessions_from_the_runtime_file(tmp_path):
    runtime = tmp_path / "home" / ".local/share/jupyter/runtime"
    runtime.mkdir(parents=True)
    (runtime / "jpserver-7.json").write_text(json.dumps({"url": "http://127.0.0.1:8888/", "token": "s3cret",
                                                          "pid": 7}))
    core = SageMakerAnalyzer(root=str(tmp_path))
    core.home = lambda: tmp_path / "home"
    asked = []

    def answer(url, token):
        asked.append((url, token))
        return [{"path": "x.ipynb", "kernel": {"id": "k", "execution_state": "idle"}}]

    core._jupyter_get = answer
    found = core.jupyter_sessions()
    assert asked == [("http://127.0.0.1:8888/api/sessions", "s3cret")]
    assert found.server == "http://127.0.0.1:8888" and found.sessions[0].path == "x.ipynb" and not found.error

    def refused(url, token):
        raise OSError("connection refused")

    core._jupyter_get = refused
    assert "didn't answer (connection refused)" in core.jupyter_sessions().error
    assert "no Jupyter server" in SageMakerAnalyzer(root=str(tmp_path / "empty")).jupyter_sessions().error


def _process(**changes) -> LiveProcess:
    base = dict(pid=1, name="a.ipynb", command="", kind="", memory=10**9, cpu=0.5, notebook="a.ipynb",
                kernel_name="python3", is_kernel=True, is_this_server=False, state="idle", busy_since=None,
                last_activity=NOW - timedelta(hours=3), forgotten=False)
    return LiveProcess(**{**base, **changes})


def test_what_each_process_is():
    class Process:
        pid, kernel, name = 9, True, "jupyter-lab"

    assert process_kind(Process(), kernel_name="py310", server_pid=9) == "notebook kernel · py310"
    Process.kernel = False
    assert process_kind(Process(), kernel_name="", server_pid=9) == "aws-analyzer serve"
    assert process_kind(Process(), kernel_name="", server_pid=1) == "Jupyter server"
    assert is_forgotten(_process(), NOW)
    assert not is_forgotten(_process(memory=10**6), NOW)
    assert not is_forgotten(_process(last_activity=NOW - timedelta(minutes=5)), NOW)
    busy = [_process(state="busy", cpu=0.2, notebook="a.ipynb"), _process(state="busy", cpu=0.9, notebook="b.ipynb")]
    assert busiest_notebook(busy) == "b.ipynb" and busiest_notebook([_process()]) == ""


# ----------------------------------------------------------------------------- the watch, on demo.py's machine


def test_the_watch_reads_each_process_and_kernel(core):
    watch = MachineWatch(core, seconds=5)
    first = watch.read()
    assert first.cpus == 8 and first.kernels == 3 and first.kernels_busy == 1
    ticks = core._process_ticks
    core._process_ticks = lambda folder: (ticks(folder) or 0) + (50 if Path(folder).name == "48211" else 0)
    by_name = {process.name: process for process in watch.read().processes}
    busy = by_name["churn-eda.ipynb"]
    assert busy.state == "busy" and busy.kind == "notebook kernel · py310" and busy.busy_since is not None
    assert busy.cpu is not None and busy.cpu > 0
    assert by_name["scratch.ipynb"].forgotten and not by_name["feature-importance.ipynb"].forgotten
    assert by_name["jupyter-lab"].kind == "Jupyter server"
    assert [point.busiest for point in watch.history()][-1] == "notebooks/churn-eda.ipynb"
    assert len(watch.history()) == 2


# ----------------------------------------------------------------------------- the page


def _page(client: TestClient, **params):
    return client.get("/api/sagemaker_env/machine", params=params, headers={TOKEN_HEADER: TOKEN})


def test_the_page_leads_with_the_disk_and_the_idle_gpu(client):
    answer = _page(client)
    assert answer.status_code == 200
    page = answer.json()
    assert page["where"]["label"] == "JupyterLab space churn-analysis"
    assert page["where"]["instance_type"] == "ml.g5.2xlarge"
    assert page["verdict"]["tone"] == "warn" and page["verdict"]["parts"][:2] == ["disk", "gpu"]
    assert page["verdict"]["headline"].startswith("The disk is 88% full, and the GPU you pay $1.52/hour for")
    assert "Not swapping to disk" in page["passing"]
    messages = [finding["message"] for finding in page["findings"]]
    assert sum("88% full" in message for message in messages) == 1
    assert any("under Safe to clear" in message for message in messages)


def test_the_page_says_what_fills_the_disk_and_what_it_costs(client):
    page = _page(client).json()
    disk = page["disk"]
    kinds = {part["name"]: part["kind"] for part in disk["parts"]}
    assert kinds["data/"] == "folder" and kinds["Jupyter trash"] == "clearable" and kinds["free"] == "free"
    assert kinds["elsewhere on the disk"] == "elsewhere"
    assert sum(part["size"] for part in disk["parts"]) == pytest.approx(disk["total"], rel=0.01)
    assert {part["what"] for part in disk["clearable"]} >= {"Jupyter trash", "pip cache"}
    cost = page["cost"]
    assert cost["hourly"] == 1.52 and cost["idle"] == "off" and cost["since_start"] > 0
    assert page["python"]["environments"] == 3 and "boto3" in page["python"]["packages"]


def test_the_page_comes_with_the_machine_now_and_its_history(client):
    page = _page(client).json()
    now = page["now"]
    assert now["kernels"] == 3 and now["memory_total"] > 0 and now["gpus"][0]["name"] == "NVIDIA A10G"
    assert {process["notebook"] for process in now["processes"] if process["is_kernel"]} == {
        "notebooks/churn-eda.ipynb", "notebooks/feature-importance.ipynb", "notebooks/scratch.ipynb"}
    assert len(page["history"]) >= 1 and page["watch_seconds"] == 5


def test_the_live_feed_sends_the_machine_and_its_point(core):
    feed = FEEDS[("sagemaker_env", "machine")]
    sample = feed.make(core, {})()
    assert sample["now"]["kernels"] == 3 and set(sample["point"]) >= {"at", "cpu", "memory", "gpu", "busiest"}
    watch_for(core).stop()


def test_the_page_needs_the_token(client):
    assert client.get("/api/sagemaker_env/machine").status_code in (401, 403)
