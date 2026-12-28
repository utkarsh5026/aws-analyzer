"""
Running a command line: run_line() reads it, runs each pipeline's commands on a Tree, passing one's lines to the next,
and gives back a ShellAnswer: the lines the last ones wrote (at most so many), what to know about them, and what went
wrong.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.names import close_names, did_you_mean
from ..._kit.text import _clip
from ..results import hide_secrets
from .awk import run_awk
from .jq import run_jq
from .reading import Pipeline, ShellError, Word, parse_line
from .searching import grep, run_find, run_ls
from .sed import run_sed
from .session import Meter, Output, Session
from .text import (
    Command, run_cat, run_cd, run_cut, run_diff, run_echo, run_head, run_nl, run_pwd, run_sort, run_tac, run_tail,
    run_tr, run_uniq, run_wc, xargs,
)
from .tree import Tree

SHOWN_LINES = 400
SHOWN_CHARACTERS = 24_000
LINE_CHARACTERS = 600
_MOST_PIPELINES = 20
_MOST_STEPS = 15

_COMMANDS: dict[str, Command] = {
    "ls": run_ls, "find": run_find, "cat": run_cat, "head": run_head, "tail": run_tail, "sed": run_sed,
    "grep": grep("grep"), "egrep": grep("egrep"), "fgrep": grep("fgrep"), "rg": grep("rg"), "wc": run_wc,
    "sort": run_sort, "uniq": run_uniq, "cut": run_cut, "tr": run_tr, "awk": run_awk, "jq": run_jq, "nl": run_nl,
    "tac": run_tac, "diff": run_diff, "echo": run_echo, "cd": run_cd, "pwd": run_pwd,
    "true": lambda _shell, _args, piped: Output(piped or []), "false": lambda *_: Output(is_ok=False),
}
_SAME_AS = {"less": "cat", "more": "cat", "zcat": "cat", "gawk": "awk", "mawk": "awk", "ripgrep": "rg", "ll": "ls",
            "dir": "ls", "gsed": "sed"}
_NEEDS_PROGRAM = {"python", "python3", "node", "bash", "sh", "perl", "ruby", "aws", "curl", "wget", "git", "pip",
                  "docker", "sam"}
_WRITES = {"rm", "mv", "cp", "touch", "mkdir", "tee", "chmod", "chown", "ln", "truncate", "dd"}
_KEYWORDS = {"for", "while", "if", "do", "done", "then", "fi", "case", "function", "export", "read", "eval", "source"}

COMMAND_NAMES = (*(name for name in _COMMANDS if name not in ("true", "false")), "xargs")


@dataclass
class ShellAnswer:
    """
    What a command line gave.

        lines      what it wrote, at most SHOWN_LINES and SHOWN_CHARACTERS of it, each line clipped
        total      how many lines it wrote in all
        is_ok      whether its last command worked (a grep that found nothing didn't)
        notes      what to know about what was read
        problems   what went wrong, one sentence each
        cut_short  why it isn't everything, one sentence each
    """

    lines: list[str] = field(default_factory=list)
    total: int = 0
    is_ok: bool = True
    notes: list[str] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)
    cut_short: list[str] = field(default_factory=list)


def _no_command(name: str) -> ShellError:
    """
    Why there's no such command, and what to use.
    """
    has = f"the commands are {', '.join(COMMAND_NAMES)}"
    if name in _WRITES:
        return ShellError(f"there's no {name}: this shell only reads")
    if name in _NEEDS_PROGRAM:
        return ShellError(f"there's no {name}: this shell can't start programs; {has}")
    if name in _KEYWORDS:
        return ShellError(f"there's no {name}: loops and conditions aren't here; use globs, xargs or awk")
    return ShellError(f"there's no command {name}." + did_you_mean(close_names(name, COMMAND_NAMES)) + f" {has.capitalize()}")


def _run_words(shell: Session, words: list[str], piped: list[str] | None) -> Output:
    """
    One command, its words worked out.
    """
    name = words[0].rsplit("/", 1)[-1].lower()
    name = _SAME_AS.get(name, name)
    if name == "xargs":
        return xargs(_run_words)(shell, words[1:], piped)
    command = _COMMANDS.get(name)
    if command is None:
        raise _no_command(name)
    out = command(shell, words[1:], piped)
    shell.meter.use(sum(map(len, out.lines)))
    return out


def _expanded(shell: Session, step: tuple[Word, ...]) -> list[str]:
    """
    A command's words, each glob outside quotes as the paths it names; one that names none stays as it was written.
    """
    words = [step[0].text]
    for word in step[1:]:
        is_path = word.glob and not word.text.startswith("-")
        words += (shell.expand(word.glob) if is_path else []) or [word.text]
    return words


def _run_pipeline(shell: Session, pipeline: Pipeline) -> Output:
    """
    A pipeline's last output. What goes wrong in a command is kept in the session's problems, and what follows it gets
    no lines.
    """
    if len(pipeline.steps) > _MOST_STEPS:
        raise ShellError(f"that's {len(pipeline.steps)} commands in one pipeline: {_MOST_STEPS} at most")
    piped: list[str] | None = None
    out = Output()
    for step in pipeline.steps:
        problems_before = len(shell.problems)
        try:
            out = _run_words(shell, _expanded(shell, step), piped)
        except ShellError as exc:
            shell.problems.append(str(exc))
            return Output(is_ok=False)
        piped = out.lines
        out.is_ok = out.is_ok and len(shell.problems) == problems_before
    return out


def _is_wanted(pipeline: Pipeline, was_ok: bool) -> bool:
    return pipeline.after == ";" or (pipeline.after == "&&") == was_ok


def _fitting(lines: list[str]) -> list[str]:
    """
    As much of the output as the model is shown.
    """
    kept, characters = [], 0
    for line in lines[:SHOWN_LINES]:
        text = hide_secrets(_clip(line, LINE_CHARACTERS))
        characters += len(text) + 1
        if characters > SHOWN_CHARACTERS and kept:
            break
        kept.append(text)
    return kept


def run_line(tree: Tree, line: str, *, meter: Meter | None = None) -> ShellAnswer:
    """
    Runs a command line on a tree of files. What can't run is in the answer's problems, never raised; what the places
    raise when they can't read (an AWS error) is.
    """
    shell = Session(tree, meter=meter or Meter())
    written: list[str] = []
    is_ok = True
    try:
        pipelines = parse_line(line)
        if len(pipelines) > _MOST_PIPELINES:
            raise ShellError(f"that's {len(pipelines)} commands: {_MOST_PIPELINES} at most")
        for pipeline in pipelines:
            if _is_wanted(pipeline, is_ok):
                out = _run_pipeline(shell, pipeline)
                written += out.lines
                is_ok = out.is_ok
    except ShellError as exc:
        shell.problems.append(str(exc))
        is_ok = False
    lines = _fitting(written)
    if len(lines) < len(written):
        shell.cut_short.append(f"shown {len(lines):,} of {len(written):,} lines: narrow it with grep, or count with wc -l "
                               "or sort | uniq -c")
    return ShellAnswer(lines, len(written), is_ok, shell.notes, list(dict.fromkeys(shell.problems)), shell.cut_short)
