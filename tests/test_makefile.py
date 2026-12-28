"""
makefile.py's tasks: the list `make` shows, and `make lab`, which starts Agent Lab and installs it only when needed.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import makefile  # noqa: E402
import makefile_look  # noqa: E402


@pytest.fixture
def lab(tmp_path, monkeypatch) -> SimpleNamespace:
    """
    Agent Lab's environment in a temporary folder, with what would be made and installed kept instead.
    """
    project = tmp_path / "pyproject.toml"
    project.write_text("one", encoding="utf-8")
    did: list[str] = []

    def make_venv(python: str, venv: Path) -> Path:
        did.append("made")
        made = makefile.venv_python(venv)
        made.parent.mkdir(parents=True, exist_ok=True)
        made.touch()
        return made

    monkeypatch.setattr(makefile, "LAB_VENV", tmp_path / "home" / "venv")
    monkeypatch.setattr(makefile, "LAB_STAMP", tmp_path / "home" / "installed.sha256")
    monkeypatch.setattr(makefile, "LAB_PROJECTS", [project])
    monkeypatch.setattr(makefile, "make_venv", make_venv)
    monkeypatch.setattr(makefile, "pip_install", lambda python, *requirements: did.append("installed"))
    return SimpleNamespace(project=project, did=did)


def test_every_task_is_listed_and_a_make_target():
    listed = [task.name for group in makefile.TASK_GROUPS for task in group.tasks]
    assert sorted(listed) == sorted(makefile.TASKS)
    targets = re.search(r"^TASKS := (.+)$", (ROOT / "Makefile").read_text(encoding="utf-8"), re.MULTILINE)
    assert {*targets.group(1).split(), "demo"} == set(makefile.TASKS)


@pytest.mark.parametrize("arguments", [[], ["help"], ["--help"]])
def test_the_list_of_tasks(arguments, monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["makefile.py", *arguments])
    assert makefile.main() == 0
    shown = capsys.readouterr().out
    assert "Try it" in shown and 'make lab ARGS="--demo"' in shown


def test_rich_draws_the_same_words(monkeypatch, capsys):
    monkeypatch.setattr(makefile_look, "_shows_colour", lambda: True)
    rich = makefile_look._find_rich()
    monkeypatch.setattr(makefile_look, "_rich", rich)
    monkeypatch.setattr(makefile_look, "_console", rich.console.Console(highlight=False, width=100))
    makefile_look.task_list("aws-analyzer", makefile.TASK_GROUPS, makefile.TASK_EXAMPLES)
    makefile_look.table(["Name"], [["a[data,files]"]])
    with makefile_look.working("Installing x[all]"):
        pass
    makefile_look.result("FAIL", "s3[1]")
    shown = capsys.readouterr().out
    for words in ("Try it", "lab", "a[data,files]", "✓ Installing x[all]", "✗ s3[1]"):
        assert words in shown


def test_lab_installs_once_and_again_when_its_packages_change(lab):
    python = makefile.lab_python()
    assert lab.did == ["made", "installed"]
    assert makefile.lab_python() == python
    assert lab.did == ["made", "installed"]
    lab.project.write_text("two", encoding="utf-8")
    makefile.lab_python()
    assert lab.did == ["made", "installed", "installed"]


def test_lab_starts_over_after_an_install_that_failed(lab, monkeypatch):
    def fail(python: Path, *requirements: object) -> None:
        raise SystemExit("pip install failed:\nno internet")

    with monkeypatch.context() as broken:
        broken.setattr(makefile, "pip_install", fail)
        with pytest.raises(SystemExit):
            makefile.lab_python()
    makefile.lab_python()
    assert lab.did == ["made", "made", "installed"]


def test_lab_passes_its_options_on(lab, monkeypatch):
    commands = []
    monkeypatch.setattr(makefile, "serve", lambda command: commands.append(command) or 0)
    monkeypatch.setattr(sys, "argv", ["makefile.py", "lab", "--demo", "--port", "9000"])
    assert makefile.main() == 0
    assert commands[0][1:] == ["-m", "agent_lab", "--demo", "--port", "9000"]


def test_a_task_that_stops_says_why_without_a_traceback(monkeypatch, capsys):
    def stop(args: object, extra: list[str]) -> int:
        raise SystemExit("No Python 3.11 here")

    monkeypatch.setitem(makefile.TASKS, "envs", stop)
    monkeypatch.setattr(sys, "argv", ["makefile.py", "envs"])
    assert makefile.main() == 1
    assert "No Python 3.11 here" in capsys.readouterr().err
