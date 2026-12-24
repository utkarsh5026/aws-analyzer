"""
The Python environments and Jupyter kernels told for the web page: each kernel beside the environment it starts
(EnvPair), split by whether it's still there after the notebook stops, the commands that fix what's wrong, and the
verdict.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from ..._kit.fmt import _plural

from ..helpers import _minor, new_env_call, shell_path
from ..models import EnvReport, KernelSpec, PythonEnv
from .common import TabVerdict
from .envs import _disks, kernels_lifecycle, lost_envs


@dataclass
class PairKernel:
    """
    A kernel as Jupyter's menu shows it, and whether what it starts isn't there any more.
    """

    name: str
    display: str
    is_broken: bool


@dataclass
class PairEnv:
    """
    An environment: its Python, how it was made and when, whether this page runs in it, and whether it goes when the
    notebook stops.
    """

    name: str
    python: str
    kind: str
    path: str
    made: datetime | None
    is_this: bool
    is_lost: bool


@dataclass
class EnvPair:
    """
    A kernel and the environment it starts; no kernel for one missing from Jupyter's menu, no environment for a kernel
    whose own is gone. `kept` is whether it's still there after the notebook stops (None: not on SageMaker), and
    `missing` the program a broken kernel starts.
    """

    kernel: PairKernel | None
    env: PairEnv | None
    kept: bool | None
    missing: str = ""


@dataclass
class EnvFix:
    """
    Something to do about the environments: what, why, and the command ('cell' to run in a notebook cell, 'terminal'
    in a terminal).
    """

    title: str
    why: str
    command: str
    where: str = "terminal"


@dataclass
class EnvStory:
    """
    The Environments tab: the verdict, the pairs, the fixes, and the disks' names and when the second is reset
    ('the app stops'), '' when this isn't SageMaker.
    """

    verdict: TabVerdict
    pairs: list[EnvPair] = field(default_factory=list)
    fixes: list[EnvFix] = field(default_factory=list)
    lost: int = 0
    broken: int = 0
    kept_disk: str = ""
    reset_disk: str = ""
    reset_when: str = ""


def _pair_env(env: PythonEnv, lost: set[str]) -> PairEnv:
    return PairEnv(env.name, env.python, env.kind, env.path, env.made, env.this, env.path in lost)


def env_pairs(report: EnvReport) -> list[EnvPair]:
    """
    Every kernel beside what it starts, then the environments no kernel starts.
    """
    lost = {env.path for env in lost_envs(report)}
    envs = {env.path: env for env in report.envs}
    pairs: list[EnvPair] = []
    used: set[str] = set()
    for kernel in report.kernels:
        env = envs.get(kernel.env)
        if env is not None:
            used.add(env.path)
        pairs.append(EnvPair(
            PairKernel(kernel.name, kernel.display, kernel.missing), _pair_env(env, lost) if env else None,
            env.kept if env else kernel.kept, kernel.program if env is None else ""))
    pairs += [EnvPair(None, _pair_env(env, lost), env.kept) for env in report.envs if env.path not in used]
    return pairs


def _broken_fix(kernel: KernelSpec, home: str | None) -> EnvFix:
    return EnvFix(f"Take {kernel.display} off the menu",
                  f"It starts {shell_path(kernel.program, home)}, which isn't there any more, so picking it fails.",
                  f"rm -rf {shell_path(kernel.path, home)}")


def _missing_kernels(report: EnvReport) -> list[PythonEnv]:
    """
    Environments in the kept folder that no kernel starts.
    """
    return [env for env in report.envs
            if not env.kernels and report.folder and Path(env.path).parent == Path(report.folder)]


def env_fixes(report: EnvReport, home: str | None = None, notebook: str = "") -> list[EnvFix]:
    """
    What to do about the environments, each with its command: make one again where it's kept, take a broken kernel
    off the menu, add a missing one, and get a tool that makes environments.
    """
    _, reset_disk, event = _disks(report.kind)
    folder = shell_path(report.folder, home) if report.folder else ""
    fixes = [EnvFix(f"Make {env.name} again where it's kept",
                    f"It's on the {reset_disk}, which is reset when {event}. This makes it in {folder}, which is kept; "
                    "then install its packages there.",
                    f"ui.{new_env_call(_minor(env.python), env.name)}", "cell")
             for env in (lost_envs(report) if event else [])]
    fixes += [_broken_fix(kernel, home) for kernel in report.kernels if kernel.missing]
    unlisted = _missing_kernels(report)
    fixes += [EnvFix(f"Put {env.name} in Jupyter's menu", "It has no kernel, so notebooks can't pick it.",
                     f"ui.{new_env_call(_minor(env.python), env.name)}", "cell") for env in unlisted]
    if unlisted and report.kind == "notebook instance":
        fixes.append(EnvFix("Add the kernels back at every start",
                            "Kernels are in ~/.local, which is reset when the notebook instance stops; this lifecycle "
                            "configuration adds them back by itself.", kernels_lifecycle(report.folder, notebook)))
    if not report.tools:
        fixes.append(EnvFix("Get a tool that makes environments", "There's no conda, mamba, micromamba or uv here.",
                            "%pip install uv", "cell"))
    return fixes


def _env_verdict(report: EnvReport, lost: list[PythonEnv], broken: list[KernelSpec]) -> TabVerdict:
    _, reset_disk, event = _disks(report.kind)
    kernels = f"{_plural(len(broken), 'kernel')} {'is' if len(broken) == 1 else 'are'} broken"
    if lost and event:
        names = lost[0].name if len(lost) == 1 else f"{len(lost)} environments"
        goes = "goes" if len(lost) == 1 else "go"
        what = f"The {names} environment" if len(lost) == 1 else names
        each = "it" if len(lost) == 1 else "them"
        detail = f"On the {reset_disk}, which is reset each time" + (f" · {kernels} too" if broken else "")
        return TabVerdict(f"{what} {goes} when {event}, with everything installed in {each}.", detail, "warn")
    if broken:
        return TabVerdict(f"{kernels}: picking {'it' if len(broken) == 1 else 'one'} in Jupyter fails.",
                          ", ".join(kernel.display for kernel in broken), "warn")
    if not report.envs:
        return TabVerdict("No Python environments were found here.")
    kept = "every one is still there after a restart" if event else ""
    return TabVerdict(f"{_plural(len(report.envs), 'environment')}, and every kernel starts.", kept, "ok")


def env_story(report: EnvReport, home: str | None = None, notebook: str = "") -> EnvStory:
    """
    environments()'s report as the page tells it.
    """
    lost = lost_envs(report)
    broken = [kernel for kernel in report.kernels if kernel.missing]
    kept_disk, reset_disk, event = _disks(report.kind)
    return EnvStory(_env_verdict(report, lost, broken), env_pairs(report), env_fixes(report, home, notebook), len(lost),
                    len(broken), kept_disk, reset_disk, event)
