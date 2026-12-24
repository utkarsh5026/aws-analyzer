"""
SageMaker's This machine page as data (GET /api/sagemaker_env/machine): the notebook this server runs in, read once
with instance() and disk() and turned into what the page draws with the pure analysis in sagemaker_env/analysis/:

    where     which notebook this is (its kind, name, instance type and size, region) and when it started
    verdict   one sentence on whether it has room to work and what it wastes, with the facts behind it
              (machine_verdict); `passing`, the checks it passed
    findings  disk()'s and instance()'s findings, each problem once (machine_findings), worst first
    cost      its price an hour, what it has cost since it started, a month if never stopped, its storage, and
              whether idle shutdown stops it
    disk      the disk the notebooks live on: what fills it by top folder, what's elsewhere on it, and the caches and
              trash that are safe to clear with the command for each (never run)
    python    this Python, the common packages and how many environments there are
    settings  the notebook's settings as (label, value) rows: role, network, idle shutdown, image, domain, space
    now       the newest reading of the machine watch (machine_watch.py), and `history`, its last ten minutes

The slow part (AWS, and measuring the disk) is kept for PAGE_KEPT seconds; `now` and `history` are the watch's, fresh
each time. Nothing here writes anything: every fix is a command to copy.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.errors import _error_name
from .._kit.fmt import HOURS_PER_MONTH, _utcnow
from ..sagemaker_env.analysis.notebooks import notebook_costs
from ..sagemaker_env.analysis.overview import (
    MachineVerdict,
    machine_findings,
    machine_passing,
    machine_verdict,
    running_seconds,
)
from ..sagemaker_env.analysis.settings import settings_rows
from ..sagemaker_env.helpers import describe_instance
from ..sagemaker_env.models import DiskReport, InstanceReport
from .machine_watch import HISTORY_SECONDS, MachineNow, MachinePoint, watch_for
from .page_parts import PageFinding, page_findings
from .runner import ReportRunner

SERVICE = "sagemaker_env"
PAGE_KEPT = 120.0
DISK_FILES = 200_000
TOP_FOLDERS = 6


@dataclass
class MachineWhere:
    """
    Which notebook this is: its kind ('notebook instance', 'studio', or 'local' when this isn't SageMaker), how it's
    named ('JupyterLab space churn-analysis'), its instance type and what that is ('8 vCPU · 32 GiB · 1 GPU'), its
    region, its domain and who owns it.
    """

    kind: str
    label: str
    instance_type: str
    size: str
    region: str
    domain: str = ""
    user: str = ""


@dataclass
class MachineCost:
    """
    What it costs: an hour, since it started (`rough` when that start is only about), a month if never stopped, its
    storage a month, and whether idle shutdown stops it ('on', 'off', 'unknown', 'n/a'), after how many minutes and
    where that's set.
    """

    hourly: float | None
    since_start: float | None
    running_seconds: float | None
    rough: bool
    month_if_on: float | None
    storage_month: float | None
    idle: str
    idle_minutes: int | None
    idle_source: str


@dataclass
class DiskPart:
    """
    One part of the disk, its name and size, and its kind: 'folder' (a top folder, less the caches and trash in it),
    'clearable' (a kind of cache or trash, safe to clear), 'elsewhere' (used, but not under the folder measured) or
    'free'.
    """

    name: str
    size: int
    kind: str


@dataclass
class ClearablePart:
    """
    Caches or trash that are safe to empty: what it is, its size, why it's safe and the command that empties it.
    """

    what: str
    size: int
    why: str
    command: str


@dataclass
class MachineDisk:
    """
    The disk the notebooks live on: the folder measured, the disk's size, use and free space, its label and what
    happens to it, the parts that fill it (largest first), what's safe to clear, and whether the count stopped early.
    """

    path: str
    label: str
    note: str
    total: int
    used: int
    free: int
    parts: list[DiskPart] = field(default_factory=list)
    clearable: list[ClearablePart] = field(default_factory=list)
    truncated: bool = False


@dataclass
class MachinePython:
    """
    This Python: its version, where it is, the common data packages' versions and how many environments there are.
    """

    version: str
    executable: str
    packages: dict[str, str]
    environments: int | None


@dataclass
class MachinePage:
    """
    The whole page (see the module's docstring).
    """

    where: MachineWhere
    verdict: MachineVerdict
    passing: list[str]
    findings: list[PageFinding]
    cost: MachineCost | None
    disk: MachineDisk | None
    python: MachinePython
    settings: list[tuple[str, str]]
    now: MachineNow
    history: list[MachinePoint]
    history_seconds: float
    watch_seconds: float
    read_at: datetime
    errors: dict[str, str] = field(default_factory=dict)


def machine_where(report: InstanceReport) -> MachineWhere:
    """
    Which notebook this is, in words, from instance()'s report.
    """
    env, notebook = report.env, report.notebook
    instance_type = notebook.instance_type if notebook else ""
    label = env.label if env.on_sagemaker else "This computer, not a SageMaker notebook"
    return MachineWhere(
        kind=env.kind,
        label=label,
        instance_type=instance_type,
        size=describe_instance(instance_type) if instance_type else "",
        region=env.region,
        domain=env.domain_id,
        user=env.user_profile,
    )


def machine_cost(report: InstanceReport, prices: dict[str, float], now: datetime) -> MachineCost | None:
    """
    What the notebook costs, from its instance type and how long it has been running; None when it isn't a notebook.
    """
    notebook = report.notebook
    if notebook is None:
        return None
    costs = notebook_costs(notebook, prices)
    hourly = costs.get("hourly")
    seconds, rough = running_seconds(report, now)
    since_start = hourly * seconds / 3600 if hourly is not None and seconds is not None else None
    return MachineCost(
        hourly=hourly,
        since_start=since_start,
        running_seconds=seconds,
        rough=rough,
        month_if_on=hourly * HOURS_PER_MONTH if hourly is not None else None,
        storage_month=costs.get("storage"),
        idle=notebook.idle,
        idle_minutes=notebook.idle_minutes,
        idle_source=notebook.idle_source,
    )


def _top_folder(path: str, measured: str) -> str:
    """
    The top folder a path is in, below the folder measured ('.cache' for '/home/u/.cache/pip').
    """
    relative = path[len(measured) :].strip("/") if path.startswith(measured) else path.strip("/")
    return relative.split("/", 1)[0]


def _clearable_by_folder(disk: DiskReport) -> dict[str, int]:
    """
    How much of each top folder is caches and trash safe to clear.
    """
    inside: dict[str, int] = {}
    for item in disk.clearable:
        if item.paths:
            top = _top_folder(item.paths[0], disk.path)
            inside[top] = inside.get(top, 0) + item.size
    return inside


def disk_parts(disk: DiskReport) -> list[DiskPart]:
    """
    What fills the disk, as one bar, largest first: the top folders (less the caches and trash in them, the largest
    TOP_FOLDERS, the rest as one part), each kind of cache or trash on its own (safe to clear), then what's elsewhere
    on the disk (used, but not under the folder measured: environments, the system) and the free space.
    """
    clearable = _clearable_by_folder(disk)
    folders = [
        DiskPart(f"{entry.path}/", entry.size - clearable.get(entry.path, 0), "folder")
        for entry in disk.folders.values()
        if "/" not in entry.path
    ]
    loose = disk.total.size - sum(entry.size for entry in disk.folders.values() if "/" not in entry.path)
    folders.sort(key=lambda part: -part.size)
    kept = [part for part in folders[:TOP_FOLDERS] if part.size > 0]
    rest = sum(part.size for part in folders[TOP_FOLDERS:]) + loose
    if rest > 0:
        kept.append(DiskPart("other files here", rest, "folder"))
    kept += [DiskPart(item.what, item.size, "clearable") for item in disk.clearable]
    parts = sorted(kept, key=lambda part: -part.size)
    volume = disk.volume
    if volume is None:
        return parts
    elsewhere = volume.used - disk.total.size
    if elsewhere > 0 and not disk.truncated:
        parts.append(DiskPart("elsewhere on the disk", elsewhere, "elsewhere"))
    parts.append(DiskPart("free", volume.free, "free"))
    return parts


def machine_disk(disk: DiskReport | None) -> MachineDisk | None:
    """
    The disk as the page's side column draws it, None when it couldn't be measured or is elastic (EFS: never full).
    """
    if disk is None or disk.volume is None or disk.volume.elastic:
        return None
    volume = disk.volume
    clearable = [ClearablePart(item.what, item.size, item.why, item.command) for item in disk.clearable]
    return MachineDisk(
        path=disk.path,
        label=volume.label,
        note=volume.note,
        total=volume.total,
        used=volume.used,
        free=volume.free,
        parts=disk_parts(disk),
        clearable=clearable,
        truncated=disk.truncated,
    )


@dataclass
class _Read:
    """
    What the slow part read: instance()'s report, the machine with its packages, disk()'s report, the number of
    environments, and what couldn't be read.
    """

    report: InstanceReport
    machine: Any
    disk: DiskReport | None
    environments: int | None
    errors: dict[str, str]
    at: float


class MachinePages:
    """
    The page's reads, on the service's analyzer (ReportRunner.core): the slow part kept for PAGE_KEPT seconds, one
    read at a time, and the watch's readings each time.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: _Read | None = None
        self._lock = threading.Lock()

    def _read(self, core: Any) -> _Read:
        errors: dict[str, str] = {}
        try:
            report = core.instance(machine=False)
        except (ClientError, BotoCoreError) as exc:
            report = InstanceReport(env=core.environment())
            errors["notebook"] = _error_name(exc)
        machine = core.machine()
        try:
            disk = core.disk(limit=DISK_FILES)
        except (OSError, ValueError) as exc:
            disk, errors["disk"] = None, str(exc)
        try:
            environments = len(core.environments().envs)
        except (OSError, ValueError) as exc:
            environments, errors["environments"] = None, str(exc)
        return _Read(report, machine, disk, environments, errors, time.monotonic())

    def _slow_part(self, core: Any, refresh: bool) -> _Read:
        with self._lock:
            kept = self._kept
            is_fresh = kept is not None and time.monotonic() - kept.at < PAGE_KEPT
            if is_fresh and not refresh and kept is not None:
                return kept
            self._kept = self._read(core)
            return self._kept

    def page(self, *, refresh: bool = False) -> MachinePage:
        """
        This machine's page: the notebook, its disk and cost (kept for PAGE_KEPT seconds unless `refresh`), and the
        watch's newest reading and history.
        """
        core = self.runner.core(SERVICE)
        watch = watch_for(core)
        now = watch.now()
        read = self._slow_part(core, refresh)
        report = replace(read.report, machine=watch.latest_machine or read.machine)
        moment = _utcnow()
        prices = core.prices
        findings = machine_findings(report, read.disk, prices=prices, now=moment)
        machine = read.machine
        return MachinePage(
            where=machine_where(report),
            verdict=machine_verdict(report, read.disk, prices),
            passing=machine_passing(report, read.disk),
            findings=page_findings(findings),
            cost=machine_cost(report, prices, moment),
            disk=machine_disk(read.disk),
            python=MachinePython(machine.python, machine.executable, dict(machine.packages), read.environments),
            settings=settings_rows(read.report),
            now=now,
            history=watch.history(),
            history_seconds=HISTORY_SECONDS,
            watch_seconds=watch.seconds,
            read_at=moment,
            errors=read.errors,
        )
