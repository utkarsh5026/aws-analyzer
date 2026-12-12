"""
What this machine's files say: /proc's memory, load and processes, nvidia-smi's GPUs and
SageMaker's metadata file.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from ..._kit.text import _clip

from ..helpers import KB, MB, _APP_SETTINGS, _arn_name, _arn_part
from ..models import Environment, GPUInfo, KernelSession, ProcessInfo

_KERNEL_FILE = re.compile(r"kernel-([\w-]+)\.json")
_STAT_IDLE, _STAT_IOWAIT = 3, 4
_STAT_FIELDS = 8
_UTIME, _STIME = 11, 12


def parse_meminfo(text: str) -> dict[str, int]:
    """
    /proc/meminfo -> {'MemTotal': bytes, 'MemAvailable': bytes, ...}.
    """
    values: dict[str, int] = {}
    for line in text.splitlines():
        name, _, rest = line.partition(":")
        parts = rest.split()
        if parts and parts[0].isdigit():
            values[name.strip()] = int(parts[0]) * (
                KB if len(parts) > 1 and parts[1].lower() == "kb" else 1
            )
    return values


def parse_loadavg(text: str) -> tuple[float, float, float]:
    """
    /proc/loadavg -> the 1, 5 and 15-minute load averages (processes running or waiting to run).
    """
    one, five, fifteen = (float(value) for value in text.split()[:3])
    return one, five, fifteen


def parse_gpus(text: str) -> list[GPUInfo]:
    """
    nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits
    -> [GPUInfo]. '[N/A]' values become None.
    """

    def number(value: str) -> float | None:
        try:
            return float(value.strip())
        except ValueError:
            return None

    gpus = []
    for line in text.strip().splitlines():
        parts = line.rsplit(",", 3)
        if len(parts) != 4:
            continue
        busy, used, total = (number(value) for value in parts[1:])
        gpus.append(
            GPUInfo(
                parts[0].strip(),
                busy,
                None if used is None else int(used * MB),
                None if total is None else int(total * MB),
            )
        )
    return gpus


def parse_process(pid: int, status: str, cmdline: bytes) -> ProcessInfo | None:
    """
    One process from /proc/<pid>/status and /proc/<pid>/cmdline. None for kernel threads (no memory).
    """
    fields = dict(line.split(":", 1) for line in status.splitlines() if ":" in line)
    rss = fields.get("VmRSS", "").split()
    if not rss or not rss[0].isdigit():
        return None
    args = [arg.decode("utf-8", "replace") for arg in cmdline.split(b"\0") if arg]
    name = fields.get("Name", "").strip()
    return ProcessInfo(
        pid,
        name,
        _clip(" ".join(args) or name, 120),
        int(rss[0]) * KB,
        kernel=any("ipykernel" in arg for arg in args),
        kernel_id=kernel_id_of(args),
    )


def kernel_id_of(args: list[str]) -> str:
    """
    A Jupyter kernel's ID from its command line: the connection file it's started with is kernel-<id>.json. '' when
    there's none.
    """
    for arg in args:
        found = _KERNEL_FILE.search(arg)
        if found:
            return found.group(1)
    return ""


def parse_proc_stat(text: str) -> tuple[int, int]:
    """
    /proc/stat's first line -> (busy, total) clock ticks of every CPU since boot. Its fields are user, nice,
    system, idle, iowait, irq, softirq and steal; idle and iowait (waiting for the disk) count as not busy.
    """
    first = text.splitlines()[0].split()
    if not first or first[0] != "cpu":
        raise ValueError("/proc/stat doesn't start with its cpu line")
    ticks = [int(value) for value in first[1 : _STAT_FIELDS + 1]]
    resting = ticks[_STAT_IDLE] + ticks[_STAT_IOWAIT]
    total = sum(ticks)
    return total - resting, total


def parse_process_ticks(text: str) -> int:
    """
    /proc/<pid>/stat -> the CPU time the process has used, in clock ticks (user and system). Its name, in brackets,
    may hold spaces, so the fields are counted from the last bracket: utime and stime are the 14th and 15th fields
    of the line, the 12th and 13th after the name.
    """
    fields = text[text.rindex(")") + 2 :].split()
    return int(fields[_UTIME]) + int(fields[_STIME])


def busy_share(before: tuple[int, int] | None, after: tuple[int, int] | None) -> float | None:
    """
    The share of CPU time spent busy between two /proc/stat readings (0 to 1). None without both, or when no time
    passed.
    """
    if before is None or after is None:
        return None
    total = after[1] - before[1]
    if total <= 0:
        return None
    return min(max((after[0] - before[0]) / total, 0.0), 1.0)


def _session_time(text: Any) -> datetime | None:
    if not isinstance(text, str) or not text:
        return None
    try:
        moment = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def parse_sessions(data: Any) -> list[KernelSession]:
    """
    The Jupyter server's /api/sessions answer -> [KernelSession], one per notebook (or console) open with a kernel.
    Entries without a kernel are left out.
    """
    if not isinstance(data, list):
        return []
    found = []
    for entry in data:
        kernel = entry.get("kernel") if isinstance(entry, dict) else None
        if not isinstance(kernel, dict) or not kernel.get("id"):
            continue
        found.append(
            KernelSession(
                kernel_id=str(kernel["id"]),
                path=str(entry.get("path") or entry.get("name") or ""),
                kernel_name=str(kernel.get("name") or ""),
                state=str(kernel.get("execution_state") or ""),
                last_activity=_session_time(kernel.get("last_activity")),
                connections=int(kernel.get("connections") or 0),
            )
        )
    return found


def parse_metadata(data: dict[str, Any]) -> Environment:
    """
    SageMaker's resource-metadata.json -> Environment. Notebook instances write ResourceArn and ResourceName;
    Studio apps also write DomainId, AppType, and SpaceName or UserProfileName.
    """
    arn = data.get("ResourceArn") or ""
    resource = _arn_part(arn, 5)
    env = Environment(
        name=data.get("ResourceName") or _arn_name(arn),
        arn=arn,
        domain_id=data.get("DomainId") or "",
        user_profile=data.get("UserProfileName") or "",
        space=data.get("SpaceName") or "",
        app_type=data.get("AppType") or "",
        role_arn=data.get("ExecutionRoleArn") or "",
        metadata=dict(data),
    )
    if env.domain_id or resource.startswith("app/"):
        env.kind = "studio"
        parts = resource.split(
            "/"
        )  # app/<domain>/<space or user>/<app type>/<app name>
        if len(parts) == 5:
            env.domain_id = env.domain_id or parts[1]
            env.app_type = env.app_type or parts[3]
            env.name = parts[4] or env.name
            if not (env.space or env.user_profile):
                if env.app_type in _APP_SETTINGS:
                    env.space = parts[
                        2
                    ]  # JupyterLab and Code Editor apps always run in a space
                else:
                    env.user_profile = parts[2]
    elif resource.startswith("notebook-instance/"):
        env.kind = "notebook instance"
    else:
        env.kind = "other" if arn else "local"
    return env
