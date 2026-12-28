"""
How makefile.py's tasks look in a terminal: the list of tasks, a spinner while a quiet step works, coloured results
and tables, drawn with Rich.

Rich is only for looks, so nothing needs it installed: without it, the copy pip carries is used, and without that one
either, or when the output goes to a file or a pipe, the same words are printed plain.
"""

from __future__ import annotations

import contextlib
import importlib
import os
import sys
import time
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from types import SimpleNamespace

_RICH_COPIES = ("rich", "pip._vendor.rich")
_RICH_MODULES = ("box", "console", "panel", "table", "text")
_MARKS = {"PASS": ("✓", "green"), "FAIL": ("✗", "bold red"), "WARN": ("!", "yellow"), "SKIP": ("–", "bright_black")}
_WIDEST = 100


@dataclass(frozen=True)
class TaskLine:
    """
    One task in the list: its name, what it does in a few words, and whether it's the one to try first.
    """

    name: str
    about: str
    is_first: bool = False


@dataclass(frozen=True)
class TaskGroup:
    """
    The tasks someone looks for together, under a title.
    """

    title: str
    tasks: tuple[TaskLine, ...]


def _shows_colour() -> bool:
    """
    Whether the output is a terminal that can show Rich's lines and marks.
    """
    encoding = (sys.stdout.encoding or "").lower().replace("-", "")
    return sys.stdout.isatty() and encoding == "utf8" and os.environ.get("TERM") != "dumb"


def _find_rich() -> SimpleNamespace | None:
    """
    Rich's modules, from the installed package or pip's own copy, or None to print plainly.
    """
    if not _shows_colour():
        return None
    for package in _RICH_COPIES:
        try:
            return SimpleNamespace(**{name: importlib.import_module(f"{package}.{name}") for name in _RICH_MODULES})
        except ImportError:
            continue
    return None


_rich = _find_rich()
_console = _rich.console.Console(highlight=False) if _rich else None


def _print(text: str, style: str = "") -> None:
    """
    Prints text as it is (its brackets aren't markup), in a style when there's colour.
    """
    if _console:
        _console.print(_rich.text.Text(text, style=style), soft_wrap=True)
    else:
        print(text, flush=True)


def say(text: str = "") -> None:
    """
    Prints a line the reader needs.
    """
    _print(text)


def aside(text: str) -> None:
    """
    Prints a line most readers can skip, dimmed.
    """
    _print(text, "bright_black")


def heading(text: str) -> None:
    """
    Says what's starting, for a step whose own output follows.
    """
    _print(f"› {text}" if _rich else f"- {text}...", "bold cyan")


def command(words: Sequence[object]) -> None:
    """
    Shows the command that's about to run.
    """
    aside(f"$ {' '.join(str(word) for word in words)}")


def result(status: str, text: str) -> None:
    """
    Prints how something went: PASS, FAIL, WARN or SKIP, then what.
    """
    if not _console:
        print(f"{status}  {text}", flush=True)
        return
    mark, style = _MARKS[status]
    _console.print(_rich.text.Text.assemble((f"{mark} ", style), text), soft_wrap=True)


def problem(text: str) -> None:
    """
    Says why a task stopped, on stderr: the first line stands out, the rest is its detail.
    """
    if not _rich:
        print(text, file=sys.stderr, flush=True)
        return
    headline, _, detail = text.partition("\n")
    words = _rich.text.Text.assemble(("✗ ", "bold red"), (headline, "bold"), f"\n{detail}" if detail else "")
    _rich.console.Console(stderr=True, highlight=False).print(words, soft_wrap=True)


@contextlib.contextmanager
def working(label: str) -> Iterator[None]:
    """
    A spinner while a quiet step works, then a line saying it's done and how long it took.
    """
    if not _console:
        print(f"- {label}...", flush=True)
        yield
        return
    started = time.monotonic()
    with _console.status(_rich.text.Text(label), spinner="dots"):
        yield
    done = _rich.text.Text.assemble(("✓ ", "green"), label, (f"  {time.monotonic() - started:.0f}s", "bright_black"))
    _console.print(done, soft_wrap=True)


def table(header: Sequence[str], rows: Sequence[Sequence[str]]) -> None:
    """
    Prints rows under a header, in columns.
    """
    if not _console:
        _plain_table([header, *rows])
        return
    drawn = _rich.table.Table(box=_rich.box.SIMPLE_HEAD, header_style="bold", pad_edge=False)
    for title in header:
        drawn.add_column(title, overflow="fold")
    for row in rows:
        drawn.add_row(*(_rich.text.Text(cell) for cell in row))
    _console.print(drawn)


def _plain_table(rows: Sequence[Sequence[str]]) -> None:
    """
    The table as text, each column as wide as its widest cell.
    """
    widths = [max(len(row[column]) for row in rows) for column in range(len(rows[0]))]
    for row in rows:
        print("  " + "  ".join(cell.ljust(width) for cell, width in zip(row, widths)).rstrip())


def task_list(title: str, groups: Sequence[TaskGroup], examples: Sequence[tuple[str, str]]) -> None:
    """
    The list `make` shows by itself: the tasks by group, then a few calls to copy.
    """
    if not _console:
        _plain_task_list(title, groups, examples)
        return
    width = min(_console.width, _WIDEST)
    name_width = max(len(task.name) for group in groups for task in group.tasks)
    _console.print(_rich.text.Text.assemble("\n ", (title, "bold"), ("   make <task>\n", "bright_black")))
    for group in groups:
        lines = _rich.table.Table.grid(padding=(0, 2))
        lines.add_column(width=name_width)
        lines.add_column()
        for task in group.tasks:
            name_style = "bold green" if task.is_first else "cyan"
            lines.add_row(_rich.text.Text(task.name, style=name_style), _rich.text.Text(task.about))
        _console.print(_rich.panel.Panel(lines, title=_rich.text.Text(group.title, style="bold default"), title_align="left",
                                         border_style="bright_black", box=_rich.box.ROUNDED, width=width))
    calls = _rich.table.Table.grid(padding=(0, 2))
    for call, about in examples:
        calls.add_row(_rich.text.Text(f" {call}", style="cyan"), _rich.text.Text(about, style="bright_black"))
    _console.print(calls)
    _console.print()


def _plain_task_list(title: str, groups: Sequence[TaskGroup], examples: Sequence[tuple[str, str]]) -> None:
    """
    The list of tasks as text.
    """
    print(f"{title}: make <task>")
    for group in groups:
        print(f"\n{group.title}")
        _plain_table([(task.name, task.about) for task in group.tasks])
    print("\nExamples")
    _plain_table(examples)
