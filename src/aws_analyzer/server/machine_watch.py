"""
This machine, watched: a thread that reads it every WATCH_SECONDS (SageMakerAnalyzer.machine(), local files only,
and the Jupyter server's sessions) and keeps the last HISTORY_SECONDS of readings, so the machine page opens with its
last ten minutes already drawn and the live stream (feeds.py's sagemaker_env/machine) sends what's new.

Two readings make what one can't: how busy the CPUs were between them (/proc/stat's ticks), each process's share of
a vCPU (its own ticks), and how long a kernel has been running a cell (since the first reading that found it busy).
Each process is said in words: a notebook kernel with the notebook it runs (matched by the kernel's ID, which its
command line and the sessions list both carry), the Jupyter server, SageMaker's own, this server.

The thread starts the first time something asks for a reading (or when `serve` starts on SageMaker) and stops after
WATCH_KEPT_MINUTES with no one asking. It reads files and asks the Jupyter server on this machine; it never touches AWS
and changes nothing.
"""

from __future__ import annotations

import os
import threading
import time
import weakref
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from .._kit.fmt import _utcnow
from ..sagemaker_env.analysis.machine import busy_share

WATCH_SECONDS = 5.0
HISTORY_SECONDS = 600.0
SESSIONS_RETRY_SECONDS = 60.0
WATCH_KEPT_MINUTES = 60
FORGOTTEN_SECONDS = 3600.0
FORGOTTEN_BYTES = 500 * 1024**2
PROCESSES_KEPT = 8
_DEFAULT_TICKS = 100
_JUPYTER_SERVERS = ("jupyter-lab", "jupyter-server", "jupyter-notebook", "jupyter-labhub")
_BUSY = "busy"


@dataclass
class MachinePoint:
    """
    One reading on the chart: when, how busy the CPUs were, how much memory was used and how busy the GPUs were, each
    a share from 0 to 1 (None for what wasn't read), and the notebook running a cell then that used the most CPU
    (`busiest`, '' when none was), so the chart can say what a burst of work was.
    """

    at: datetime
    cpu: float | None
    memory: float | None
    gpu: float | None
    busiest: str = ""


@dataclass
class LiveProcess:
    """
    One process as the page lists it: its name and what it is in words (`kind`), the notebook a kernel runs and its
    kernel's name, its memory, its share of one vCPU since the last reading (as top shows it: over 1 when it uses more
    than one), and for a kernel whether it's running a cell (`state`), since when, when it last did anything, and
    whether it looks forgotten (idle over an hour, holding over 500 MB).
    """

    pid: int
    name: str
    command: str
    kind: str
    memory: int
    cpu: float | None = None
    notebook: str = ""
    kernel_name: str = ""
    is_kernel: bool = False
    is_this_server: bool = False
    state: str = ""
    busy_since: datetime | None = None
    last_activity: datetime | None = None
    forgotten: bool = False


@dataclass
class LiveGpu:
    """
    One GPU now: its name, how busy it is (0 to 1) and its memory.
    """

    name: str
    busy: float | None
    memory_used: int | None
    memory_total: int | None


@dataclass
class LiveDisk:
    """
    One disk now: where it is, what it is ('space volume'), what happens to it, and how full it is.
    """

    path: str
    label: str
    note: str
    total: int
    used: int
    free: int


@dataclass
class MachineNow:
    """
    The newest reading, whole: the CPUs (busy share, the 1, 5 and 15-minute load, how many), memory and swap, GPUs,
    disks, the biggest processes, the kernels (how many, how many running a cell, the memory they hold), when the
    machine started, why the Jupyter sessions couldn't be read, and the parts that couldn't be read at all.
    """

    read_at: datetime
    cpu: float | None
    load: list[float] | None
    cpus: int | None
    memory_used: int | None
    memory_total: int | None
    swap_used: int | None
    swap_total: int | None
    gpus: list[LiveGpu] = field(default_factory=list)
    disks: list[LiveDisk] = field(default_factory=list)
    processes: list[LiveProcess] = field(default_factory=list)
    kernels: int = 0
    kernels_busy: int = 0
    kernels_memory: int = 0
    booted: datetime | None = None
    sessions_error: str = ""
    errors: dict[str, str] = field(default_factory=dict)


def _clock_ticks() -> int:
    """
    Clock ticks a second, what /proc counts CPU time in.
    """
    try:
        return int(os.sysconf("SC_CLK_TCK"))
    except (AttributeError, ValueError, OSError):
        return _DEFAULT_TICKS


def gpu_share(gpus: list[Any]) -> float | None:
    """
    How busy the GPUs are on average (0 to 1), None without any or when nvidia-smi didn't say.
    """
    readings = [gpu.busy for gpu in gpus if gpu.busy is not None]
    if not readings:
        return None
    return sum(readings) / len(readings) / 100


def cpu_now(machine: Any, busy: float | None) -> float | None:
    """
    How busy the CPUs are: the share /proc/stat's ticks give between two readings, else the last minute's load over
    the vCPUs (at most 1).
    """
    if busy is not None:
        return busy
    if machine.load is None or not machine.cpus:
        return None
    return min(machine.load[0] / machine.cpus, 1.0)


def process_kind(process: Any, *, kernel_name: str, server_pid: int) -> str:
    """
    What a process is, in words: 'notebook kernel · py310', 'Jupyter server', 'SageMaker', 'aws-analyzer serve', or
    '' for anything else.
    """
    if process.kernel:
        return f"notebook kernel · {kernel_name}" if kernel_name else "notebook kernel"
    if process.pid == server_pid:
        return "aws-analyzer serve"
    if process.name in _JUPYTER_SERVERS:
        return "Jupyter server"
    if process.name.startswith("sagemaker"):
        return "SageMaker"
    return ""


def is_forgotten(process: LiveProcess, now: datetime) -> bool:
    """
    A kernel nobody has used for an hour that holds over 500 MB: worth shutting down.
    """
    if not process.is_kernel or process.state == _BUSY or process.last_activity is None:
        return False
    idle = (now - process.last_activity).total_seconds()
    return idle >= FORGOTTEN_SECONDS and process.memory >= FORGOTTEN_BYTES


def process_name(process: Any, notebook: str) -> str:
    """
    The name the page shows: a kernel's notebook's file name, else the process's own name.
    """
    if notebook:
        return notebook.rsplit("/", 1)[-1]
    return process.name


def busiest_notebook(processes: list[LiveProcess]) -> str:
    """
    The notebook whose kernel is running a cell and uses the most CPU, '' when no kernel is.
    """
    running = [process for process in processes if process.state == "busy" and process.notebook]
    if not running:
        return ""
    return max(running, key=lambda process: process.cpu or 0.0).notebook


class MachineWatch:
    """
    The thread that reads this machine every WATCH_SECONDS and what it keeps: the newest MachineNow, the history of
    MachinePoints, each process's ticks at the last reading and when each kernel started running its cell.
    """

    def __init__(self, core: Any, *, seconds: float = WATCH_SECONDS) -> None:
        self.core = core
        self.seconds = seconds
        self.points: deque[MachinePoint] = deque(maxlen=int(HISTORY_SECONDS / seconds) + 1)
        self.latest: MachineNow | None = None
        self.latest_machine: Any = None
        self._ticks_per_second = _clock_ticks()
        self._process_ticks: dict[int, tuple[int, float]] = {}
        self._cpu_ticks: tuple[int, int] | None = None
        self._busy_since: dict[str, datetime] = {}
        self._sessions: Any = None
        self._sessions_at = 0.0
        self._asked_at = time.monotonic()
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self._stop = threading.Event()

    def ask(self) -> None:
        """
        Someone wants readings: start the thread if it isn't running, and keep it going for WATCH_KEPT_MINUTES more.
        """
        self._asked_at = time.monotonic()
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return
            self._stop.clear()
            self._thread = threading.Thread(target=self._run, name="aws-analyzer-machine", daemon=True)
            self._thread.start()

    def stop(self) -> None:
        """
        Stops the thread (the tests', and a server's at its end).
        """
        self._stop.set()

    def _is_wanted(self) -> bool:
        return time.monotonic() - self._asked_at < WATCH_KEPT_MINUTES * 60

    def _run(self) -> None:
        while not self._stop.is_set() and self._is_wanted():
            self.read()
            self._stop.wait(self.seconds)

    def now(self) -> MachineNow:
        """
        The newest reading, reading now when there's none yet (the first time it's asked).
        """
        self.ask()
        latest = self.latest
        return latest if latest is not None else self.read()

    def history(self) -> list[MachinePoint]:
        """
        The readings of the last HISTORY_SECONDS, oldest first.
        """
        with self._lock:
            return list(self.points)

    def _jupyter(self) -> Any:
        """
        The Jupyter server's sessions, asked at each reading, or once a minute while it doesn't answer.
        """
        is_failing = self._sessions is not None and bool(self._sessions.error)
        is_too_soon = time.monotonic() - self._sessions_at < SESSIONS_RETRY_SECONDS
        if is_failing and is_too_soon:
            return self._sessions
        self._sessions = self.core.jupyter_sessions()
        self._sessions_at = time.monotonic()
        return self._sessions

    def read(self) -> MachineNow:
        """
        One reading: the machine, the Jupyter sessions, and what two readings make of them. Kept as the newest and
        added to the history.
        """
        machine = self.core.machine(top=PROCESSES_KEPT, packages=False)
        sessions = self._jupyter()
        moment = _utcnow()
        with self._lock:
            now = self._now(machine, sessions, moment)
            self.latest, self.latest_machine = now, machine
            memory = machine.memory_share
            point = MachinePoint(moment, now.cpu, memory, gpu_share(machine.gpus), busiest_notebook(now.processes))
            self.points.append(point)
        return now

    def _busy_share(self, machine: Any) -> float | None:
        share = busy_share(self._cpu_ticks, machine.cpu_ticks)
        self._cpu_ticks = machine.cpu_ticks
        return share

    def _process_cpu(self, process: Any, at: float) -> float | None:
        """
        A process's share of one vCPU since the last reading, from its ticks then and now.
        """
        if process.cpu_ticks is None:
            return None
        before = self._process_ticks.get(process.pid)
        self._process_ticks[process.pid] = (process.cpu_ticks, at)
        if before is None or at <= before[1]:
            return None
        used = (process.cpu_ticks - before[0]) / self._ticks_per_second
        return max(used / (at - before[1]), 0.0)

    def _kernel_state(self, kernel_id: str, session: Any, moment: datetime) -> tuple[str, datetime | None]:
        """
        A kernel's state and, while it's running a cell, since when (the first reading that found it busy).
        """
        state = session.state if session else ""
        if state != _BUSY:
            self._busy_since.pop(kernel_id, None)
            return state, None
        since = self._busy_since.setdefault(kernel_id, moment)
        return state, since

    def _live_process(self, process: Any, sessions: dict[str, Any], moment: datetime, at: float) -> LiveProcess:
        session = sessions.get(process.kernel_id) if process.kernel_id else None
        notebook = session.path if session else ""
        kernel_name = session.kernel_name if session else ""
        state, busy_since = self._kernel_state(process.kernel_id, session, moment)
        live = LiveProcess(
            pid=process.pid,
            name=process_name(process, notebook),
            command=process.command,
            kind=process_kind(process, kernel_name=kernel_name, server_pid=self.core.pid),
            memory=process.memory,
            cpu=self._process_cpu(process, at),
            notebook=notebook,
            kernel_name=kernel_name,
            is_kernel=process.kernel,
            is_this_server=process.pid == self.core.pid and not process.kernel,
            state=state,
            busy_since=busy_since,
            last_activity=session.last_activity if session else None,
        )
        live.forgotten = is_forgotten(live, moment)
        return live

    def _now(self, machine: Any, sessions: Any, moment: datetime) -> MachineNow:
        at = time.monotonic()
        by_kernel = {session.kernel_id: session for session in sessions.sessions}
        processes = [self._live_process(process, by_kernel, moment, at) for process in machine.processes]
        kept = {process.pid for process in machine.processes}
        self._process_ticks = {pid: ticks for pid, ticks in self._process_ticks.items() if pid in kept}
        busy_kernels = [session for session in sessions.sessions if session.state == _BUSY]
        return MachineNow(
            read_at=moment,
            cpu=cpu_now(machine, self._busy_share(machine)),
            load=list(machine.load) if machine.load else None,
            cpus=machine.cpus,
            memory_used=machine.memory_used,
            memory_total=machine.memory_total,
            swap_used=machine.swap_used,
            swap_total=machine.swap_total,
            gpus=[LiveGpu(gpu.name, _from_percent(gpu.busy), gpu.memory_used, gpu.memory_total) for gpu in machine.gpus],
            disks=[LiveDisk(v.path, v.label, v.note, v.total, v.used, v.free) for v in machine.volumes],
            processes=processes,
            kernels=machine.kernels,
            kernels_busy=len(busy_kernels),
            kernels_memory=machine.kernels_memory,
            booted=machine.booted,
            sessions_error=sessions.error,
            errors=dict(machine.errors),
        )


def _from_percent(percent: float | None) -> float | None:
    """
    37 -> 0.37: a percentage as a share from 0 to 1, None kept.
    """
    return None if percent is None else percent / 100


_WATCHES: weakref.WeakKeyDictionary[Any, MachineWatch] = weakref.WeakKeyDictionary()
_WATCHES_LOCK = threading.Lock()


def watch_for(core: Any) -> MachineWatch:
    """
    The one watch of this analyzer's machine (made on first use), shared by the page and the live stream.
    """
    with _WATCHES_LOCK:
        watch = _WATCHES.get(core)
        if watch is None:
            watch = MachineWatch(core)
            _WATCHES[core] = watch
        return watch
