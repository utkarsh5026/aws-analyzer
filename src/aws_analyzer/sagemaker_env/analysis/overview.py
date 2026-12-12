"""
The machine page's answer, worked out from what instance() and disk() read: one sentence on whether this machine has
room to work and what it wastes (machine_verdict), the checks it passed (machine_passing), its findings with each
problem said once (machine_findings), and how long it has been running (running_seconds). Pure: no AWS call, no file
read.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime
from typing import Iterable

from ..._kit.fmt import human_money, human_size

from ..helpers import hourly_price
from ..models import DiskReport, InstanceReport, Machine, Volume
from ..prices import SAGEMAKER_PRICES
from .common import FULL, _full
from .disk import disk_findings
from .notebooks import _gpu_idle, instance_findings

NEARLY_FULL = 0.95
QUIET_CPU = 0.5
MOST_PROBLEMS_SAID = 2
COMMANDS_BESIDE = "under Safe to clear, beside these fixes"

DISK = "disk"
MEMORY = "memory"
GPU = "gpu"
IDLE = "idle"


@dataclass
class MachineProblem:
    """
    One thing the verdict can be about: which part it is, how it reads inside the sentence ('the disk is 88% full'),
    the fact behind it for the line under it, and its tone ('bad' or 'warn').
    """

    part: str
    clause: str
    fact: str
    tone: str


@dataclass
class MachineVerdict:
    """
    The page's answer: a sentence, the facts behind it, its tone ('bad', 'warn' or 'ok') and the parts it's about
    (DISK, MEMORY, GPU, IDLE), which say where its buttons go.
    """

    headline: str
    detail: str
    tone: str
    parts: list[str]


def _home_volume(report: InstanceReport, disk: DiskReport | None) -> Volume | None:
    """
    The disk the notebooks live on: the one disk() measured, else the machine's first.
    """
    if disk is not None and disk.volume is not None:
        return disk.volume
    machine = report.machine
    return machine.volumes[0] if machine and machine.volumes else None


def _hourly(report: InstanceReport, prices: dict[str, float]) -> float | None:
    notebook = report.notebook
    if notebook is None or not notebook.instance_type:
        return None
    return hourly_price(notebook.instance_type, prices)


def _disk_problem(volume: Volume | None, disk: DiskReport | None) -> MachineProblem | None:
    if volume is None or volume.elastic or not _full(volume.share):
        return None
    clearable = sum(item.size for item in disk.clearable) if disk else 0
    fact = f"{human_size(volume.free)} free of {human_size(volume.total)}"
    if clearable:
        fact += f", and {human_size(clearable)} of it is caches and trash you can clear"
    tone = "bad" if volume.share >= NEARLY_FULL else "warn"
    return MachineProblem(DISK, f"the disk is {volume.share:.0%} full", fact, tone)


def _memory_problem(machine: Machine | None) -> MachineProblem | None:
    share = machine.memory_share if machine else None
    if machine is None or share is None or not _full(share):
        return None
    fact = f"{human_size(machine.memory_used or 0)} of {human_size(machine.memory_total or 0)} in use"
    tone = "bad" if share >= NEARLY_FULL else "warn"
    return MachineProblem(MEMORY, f"memory is {share:.0%} used", fact, tone)


def _gpu_problem(machine: Machine | None, hourly: float | None) -> MachineProblem | None:
    if not hourly or not _gpu_idle(machine):
        return None
    many = machine is not None and len(machine.gpus) > 1
    clause = f"the {'GPUs' if many else 'GPU'} you pay {human_money(hourly)}/hour for {'are' if many else 'is'} idle"
    return MachineProblem(GPU, clause, f"{'GPUs' if many else 'GPU'} under 5% busy", "warn")


def _idle_problem(report: InstanceReport, hourly: float | None) -> MachineProblem | None:
    notebook = report.notebook
    if notebook is None or notebook.idle != "off" or not hourly:
        return None
    clause = f"it bills {human_money(hourly)}/hour until someone stops it"
    return MachineProblem(IDLE, clause, "idle shutdown is off", "warn")


def machine_problems(
    report: InstanceReport, disk: DiskReport | None, prices: dict[str, float] | None = None
) -> list[MachineProblem]:
    """
    What's wrong with this machine, the one that stops work first: memory, then the disk, then a GPU paid for and
    idle, then nothing stopping it when it sits idle.
    """
    prices = SAGEMAKER_PRICES if prices is None else prices
    hourly = _hourly(report, prices)
    machine = report.machine
    found = [
        _memory_problem(machine),
        _disk_problem(_home_volume(report, disk), disk),
        _gpu_problem(machine, hourly),
        _idle_problem(report, hourly),
    ]
    return [problem for problem in found if problem is not None]


def _sentence(clauses: list[str]) -> str:
    text = ", and ".join(clauses)
    return f"{text[:1].upper()}{text[1:]}."


def _room_detail(machine: Machine | None, volume: Volume | None) -> str:
    facts = []
    if machine is not None and machine.load is not None and machine.cpus:
        facts.append(f"CPU load {machine.load[0]:.1f} of {machine.cpus} vCPUs")
    if machine is not None and machine.memory_share is not None:
        facts.append(f"{machine.memory_share:.0%} of memory used")
    if volume is not None and not volume.elastic:
        facts.append(f"the disk {volume.share:.0%} full")
    return " · ".join(facts)


def machine_verdict(
    report: InstanceReport, disk: DiskReport | None, prices: dict[str, float] | None = None
) -> MachineVerdict:
    """
    The page's answer in one sentence: the two problems that matter most, joined ('The disk is 88% full, and the GPU
    you pay $1.52/hour for is idle.'), with every problem's fact under it; or, with none, that it has room to work.
    """
    problems = machine_problems(report, disk, prices)
    if report.machine is None:
        return MachineVerdict("This machine couldn't be read.", "", "", [])
    if not problems:
        detail = _room_detail(report.machine, _home_volume(report, disk))
        return MachineVerdict("This machine has room to work.", detail, "ok", [])
    said = problems[:MOST_PROBLEMS_SAID]
    tone = "bad" if any(problem.tone == "bad" for problem in problems) else "warn"
    detail = " · ".join(problem.fact for problem in problems)
    parts = [problem.part for problem in problems]
    return MachineVerdict(_sentence([problem.clause for problem in said]), detail, tone, parts)


def machine_passing(report: InstanceReport, disk: DiskReport | None) -> list[str]:
    """
    The checks this machine passed, as short phrases, only for what was read: memory with room, a quiet CPU, a disk
    with room, no swapping, the GPU in use, idle shutdown on.
    """
    machine = report.machine
    passed: list[str] = []
    if machine is None:
        return passed
    share = machine.memory_share
    if share is not None and share < FULL:
        passed.append(f"Memory has room: {human_size(machine.memory_available or 0)} free")
    cpu = machine.cpu_share
    if cpu is not None and cpu < QUIET_CPU and machine.load is not None:
        passed.append(f"CPU quiet: load {machine.load[2]:.1f} over 15 min")
    volume = _home_volume(report, disk)
    if volume is not None and not volume.elastic and not _full(volume.share):
        passed.append(f"Disk has room: {human_size(volume.free)} free")
    if machine.swap_total and machine.swap_used == 0:
        passed.append("Not swapping to disk")
    if machine.gpus and not _gpu_idle(machine):
        passed.append("The GPU is in use")
    notebook = report.notebook
    if notebook is not None and notebook.idle == "on":
        minutes = f" after {notebook.idle_minutes} idle minutes" if notebook.idle_minutes else " when idle"
        passed.append(f"Stops itself{minutes}")
    return passed


def machine_findings(
    report: InstanceReport,
    disk: DiskReport | None,
    *,
    prices: dict[str, float] | None = None,
    allowed: Iterable[str] | None = None,
    now: datetime | None = None,
) -> list[tuple[str, str]]:
    """
    disk()'s and instance()'s findings together, the disk's first (a full disk stops work before money is wasted), each
    problem said once: disk() says more about the disk it measured (what fills it, how to make it bigger), so
    instance()'s warning about that disk is left out.
    """
    measured = disk.volume.path if disk is not None and disk.volume is not None else None
    trimmed = report
    if report.machine is not None and measured is not None:
        others = [volume for volume in report.machine.volumes if volume.path != measured]
        trimmed = replace(report, machine=replace(report.machine, volumes=others))
    found = disk_findings(disk, report.env, prices, now, commands_at=COMMANDS_BESIDE) if disk is not None else []
    return found + instance_findings(trimmed, prices, allowed, now)


def running_seconds(report: InstanceReport, now: datetime) -> tuple[float | None, bool]:
    """
    (seconds the notebook has been running, whether that's only about): a Studio app since it was made, this machine
    since it booted, else a notebook instance since it last changed, which is about when it last started.
    """
    notebook, machine = report.notebook, report.machine
    if notebook is None or not notebook.billing:
        return None, False
    if notebook.kind == "studio app" and notebook.created:
        return (now - notebook.created).total_seconds(), False
    if report.current and machine is not None and machine.booted:
        return (now - machine.booted).total_seconds(), False
    if notebook.changed is None:
        return None, False
    return (now - notebook.changed).total_seconds(), True
