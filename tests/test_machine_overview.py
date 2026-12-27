"""
The machine page's answer (sagemaker_env/analysis/overview.py), pure: what's said about a machine with room, one that's
full, one whose GPU sits idle, one nothing stops, and one that couldn't be read.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from aws_analyzer.sagemaker_env.analysis.overview import (
    machine_passing, machine_problems, machine_verdict, running_seconds,
)
from aws_analyzer.sagemaker_env.models import (
    Clearable, DiskReport, Environment, GPUInfo, InstanceReport, Machine, NotebookInfo, Volume,
)

GB = 1024**3
NOW = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)
PRICES = {"ml.g4dn.xlarge": 0.736}


def a_machine(*, memory: float = 0.3, disk: float = 0.4, **settings) -> Machine:
    """
    A 16 GB machine with its memory and its 100 GB disk filled to a share.
    """
    volume = Volume("/home/ec2-user/SageMaker", "notebook volume", 100 * GB,
                    int(disk * 100) * GB, int((1 - disk) * 100) * GB)
    return Machine(**{"cpus": 4, "load": (0.4, 0.4, 0.3), "memory_total": 16 * GB,
                      "memory_available": int((1 - memory) * 16 * GB), "volumes": [volume], **settings})


def a_report(machine: Machine | None, **notebook) -> InstanceReport:
    info = NotebookInfo(**{"kind": "notebook instance", "name": "nb", "status": "InService",
                           "instance_type": "ml.g4dn.xlarge", **notebook})
    return InstanceReport(Environment(), info, machine)


def test_a_machine_with_room_says_so_with_its_numbers():
    verdict = machine_verdict(a_report(a_machine()), None, PRICES)
    assert (verdict.headline, verdict.tone, verdict.parts) == ("This machine has room to work.", "ok", [])
    assert verdict.detail == "CPU load 0.4 of 4 vCPUs · 30% of memory used · the disk 40% full"


@pytest.mark.parametrize(("share", "tone"), [(0.88, "warn"), (0.97, "bad")])
def test_full_memory_comes_before_a_full_disk(share, tone):
    verdict = machine_verdict(a_report(a_machine(memory=share, disk=0.9)), None, PRICES)
    assert verdict.headline == f"Memory is {share:.0%} used, and the disk is 90% full."
    assert verdict.tone == tone and verdict.parts == ["memory", "disk"]


def test_a_full_disk_says_how_much_can_be_cleared():
    machine = a_machine(disk=0.96)
    disk = DiskReport("/home/ec2-user/SageMaker", volume=machine.volumes[0],
                      clearable=[Clearable("pip cache", "safe", size=3 * GB), Clearable("trash", "safe", size=2 * GB)])
    verdict = machine_verdict(a_report(machine), disk, PRICES)
    assert verdict.tone == "bad" and "5.0 GB of it is caches and trash you can clear" in verdict.detail


@pytest.mark.parametrize(("count", "words"), [(1, "The GPU you pay $0.74/hour for is idle."),
                                              (2, "The GPUs you pay $0.74/hour for are idle.")])
def test_an_idle_gpu_is_what_you_pay_for(count, words):
    machine = a_machine(gpus=[GPUInfo("T4", busy=0.0)] * count)
    assert machine_verdict(a_report(machine), None, PRICES).headline == words
    assert machine_problems(a_report(machine, instance_type=""), None, PRICES) == []


def test_only_two_problems_are_in_the_sentence_and_all_are_under_it():
    machine = a_machine(memory=0.9, disk=0.9, gpus=[GPUInfo("T4", busy=0.0)])
    verdict = machine_verdict(a_report(machine, idle="off"), None, PRICES)
    assert verdict.parts == ["memory", "disk", "gpu", "idle"]
    assert "GPU" not in verdict.headline and verdict.detail.endswith("GPU under 5% busy · idle shutdown is off")


def test_a_notebook_nothing_stops_is_a_problem_only_when_its_known():
    assert machine_verdict(a_report(a_machine(), idle="off"), None, PRICES).headline == (
        "It bills $0.74/hour until someone stops it.")
    assert machine_problems(a_report(a_machine(), idle="unknown"), None, PRICES) == []


def test_a_machine_that_couldnt_be_read_claims_nothing():
    report = a_report(None)
    assert machine_verdict(report, None, PRICES).headline == "This machine couldn't be read."
    assert machine_passing(report, None) == []


def test_what_passes_is_only_what_was_read():
    machine = a_machine(swap_total=GB, swap_free=GB, gpus=[GPUInfo("T4", busy=80.0)])
    passed = machine_passing(a_report(machine, idle="on", idle_minutes=60), None)
    assert [words.split(":")[0] for words in passed] == [
        "Memory has room", "CPU quiet", "Disk has room", "Not swapping to disk", "The GPU is in use",
        "Stops itself after 60 idle minutes"]
    assert machine_passing(a_report(Machine()), None) == []


HOUR = timedelta(hours=1)


@pytest.mark.parametrize(("notebook", "booted", "expected"), [
    ({"kind": "studio app", "created": NOW - 2 * HOUR}, NOW - 9 * HOUR, (7200.0, False)),
    ({"changed": NOW - 5 * HOUR}, NOW - 3 * HOUR, (10800.0, False)),
    ({"changed": NOW - 5 * HOUR}, None, (18000.0, True)),
    ({}, None, (None, False)),
    ({"status": "Stopped", "changed": NOW - HOUR}, NOW - HOUR, (None, False)),
], ids=["studio app", "since boot", "since its last change", "unknown", "stopped"])
def test_how_long_it_has_been_running(notebook, booted, expected):
    assert running_seconds(a_report(a_machine(booted=booted), **notebook), NOW) == expected
