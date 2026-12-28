"""
The Shell toolkit: shell(command), command lines like Unix's over what the agent can read, so it can search, count and
join in one step what would take several calls. The shell is the package's own (shell/), in Python: it starts no
process, reaches no network and writes nothing, and its folders (shell_places.py) are the functions' code, windows of
their logs, the conversation's earlier results and the Python workspace.
"""

from __future__ import annotations

from typing import Any, Callable

import boto3
from botocore.exceptions import ClientError

from ..._kit.fmt import _plural
from ..._kit.text import _clip
from ..budget import Budget
from ..shell import COMMAND_NAMES, ShellFolder, ShellAnswer, Tree, run_line
from .base import Toolkit
from .lambda_tools import LambdaToolkit
from .python_tools import PythonToolkit
from .shell_places import LOG_LINES, MOST_PACKAGES, CodePlace, LogsPlace, LogWindows, ResultsPlace, WorkspacePlace

_SUMMARY_CHARACTERS = 90
_READS = ("lambda:GetFunction", "lambda:ListFunctions", "logs:DescribeLogGroups", "logs:FilterLogEvents",
          "the package's download link (HTTPS, from S3)")


def summarize_shell(answer: ShellAnswer) -> dict[str, Any]:
    """
    shell()'s answer: what the command line wrote, how many lines that is in all, and what to know about it: notes, the
    error when part of it went wrong, and why it isn't everything (stopped_at).
    """
    out: dict[str, Any] = {"output": "\n".join(answer.lines), "lines": answer.total}
    if answer.notes:
        out["notes"] = answer.notes
    if answer.problems:
        out["error"] = "; ".join(answer.problems)
    if answer.cut_short:
        out.update(cut_short=True, stopped_at="; ".join(answer.cut_short))
    if answer.problems and not answer.lines:
        out["_summary"] = _clip(answer.problems[0], _SUMMARY_CHARACTERS)
    elif not answer.total:
        out["_summary"] = "nothing matched" if not answer.is_ok else "it wrote nothing"
    else:
        only = answer.lines[0].strip() if answer.total == 1 else ""
        out["_summary"] = _clip(only, _SUMMARY_CHARACTERS) or _plural(answer.total, "line")
    return out


class ShellToolkit(Toolkit):
    """
    shell, added to every agent unless AgentAnalyzer(shell=False). No analyzer of its own: what it reads from AWS it
    reads through the Lambda toolkit's, and without that toolkit it has the results and the workspace only.
    """

    name = "shell"
    title = "Shell"
    view = "AgentView"
    asks = frozenset({"shell"})
    privacy = ("The agent's shell is the package's own: it starts no program, writes nothing and reads only functions' "
               "code, their logs and what the agent's checks returned, with anything that looks like a secret hidden "
               "before a command sees it; secrets files (.env, keys) are never read.")

    def __init__(self) -> None:
        super().__init__()
        self._windows = LogWindows()

    @property
    def reads(self) -> dict[str, tuple[str, ...]]:
        """
        What a command line can read from AWS: nothing without the Lambda toolkit.
        """
        return {"shell": _READS if self.peer("lambda") is not None else ()}

    def make_analyzer(self, session: Any) -> None:
        return None

    @property
    def region(self) -> str:
        """
        The agent's session's region: the shell has none of its own.
        """
        session = getattr(self.agent, "session", None) or boto3.session.Session()
        return session.region_name or ""

    @property
    def client(self) -> None:
        return None

    def regions(self, which: Any = None) -> list[str]:
        return [self.region]

    def permission_for(self, exc: ClientError) -> str:
        """
        The permission a refused read needed, as the Lambda toolkit names it: the reads are its.
        """
        kit = self.peer("lambda")
        return kit.permission_for(exc) if kit is not None else super().permission_for(exc)

    def instructions(self, budget: Budget) -> str:
        if self.peer("lambda") is None:
            return self._instructions([], [])
        folders = [
            "/lambda/<function>/ is a function's code (/lambda/<function>@3/ a version's), its own files; a search "
            f"leaves out packed libraries unless you name one. A command reads at most {MOST_PACKAGES} functions' code.",
            f"/logs/<function>/<window>/ is its logs, the newest {LOG_LINES:,} lines of the window ('24h', '90m' or "
            "'2026-10-01T10:00Z..2026-10-01T12:00Z'): lines.log (time, request ID, message, one log line a line), "
            "lines.jsonl, and runs.jsonl (a run a line: status, duration_ms, memory_used_mb, cold_start, error)."]
        examples = [
            "cd /lambda/orders-etl && grep -rn 'put_item' . | cut -d: -f1 | sort | uniq -c",
            "diff -r /lambda/orders-etl@3 /lambda/orders-etl",
            "grep -h ERROR /logs/orders-etl/24h/lines.log | cut -d' ' -f3- | sort | uniq -c | sort -rn | head",
            "jq -r 'select(.status==\"failed\") | .start[11:13]' /logs/orders-etl/24h/runs.jsonl | sort | uniq -c",
            "awk '/^.*REPORT/ {n++} END {print n}' /logs/orders-etl/1h/lines.log"]
        return self._instructions(folders, examples)

    def _instructions(self, folders: list[str], examples: list[str]) -> str:
        folders = [*folders, "/results/<ref>.json is what a check you made returned, to pick from with jq."]
        if self.peer("python") is not None:
            folders.append("/workspace/ is the Python workspace's files, to read (run_python writes them).")
        examples = [*examples, "jq -c '.functions[] | [.name, .errors]' /results/3.json"]
        return "\n".join([
            "Shell",
            "- shell(command) runs a command line over what you can read. Chain commands with | to search, filter, count "
            "and join in one call instead of several, and to keep what you don't need out of the conversation. It has "
            f"{', '.join(COMMAND_NAMES)}, with |, ;, &&, || and globs. It only reads: no >, $(...), loops or programs.",
            *(f"- {folder}" for folder in folders),
            "- It's for what the other tools don't give in one call: a search piped into a count, a value counted "
            "across runs, two versions side by side. Failure causes, metrics and settings come from their own tools.",
            "- Counts and sums in its output are worked out from every line it read: copy them. Each call starts at /, so "
            "begin with cd when several commands share a folder. When it says error or notes, read them before you "
            "answer.",
            "  For example:", *(f"    {example}" for example in examples)])

    def tools(self) -> list[Callable[..., dict[str, Any]]]:
        return [self.shell]

    def shell(self, command: str, region: str = "") -> dict[str, Any]:
        """
        Runs a read-only command line over the account's Lambda code and logs and your earlier results, like a Unix
        shell: grep, rg, find, ls, cat, head, tail, sed -n, awk, sort, uniq, cut, tr, wc, jq, diff and xargs, chained
        with |, ; and &&. Folders: /lambda/<function>/ (its code; <function>@3 for a version), /logs/<function>/24h/
        (lines.log, lines.jsonl, runs.jsonl; '<start>..<end>' in ISO UTC works too) and /results/<ref>.json. 'ls /'
        lists them. command: "grep -rn 'timeout' /lambda/orders-etl | head -20". Gives output (what it wrote), lines
        (how many in all) and notes. region: empty for the default region.
        """
        return {**summarize_shell(run_line(Tree(self._places(region.strip())), command)),
                **({"region": region.strip()} if region.strip() else {})}

    def _places(self, region: str) -> list[ShellFolder]:
        """
        The folders at the top of the tree, for one command line.
        """
        places: list[ShellFolder] = []
        functions, python = self.peer("lambda"), self.peer("python")
        run = self.agent._run if self.agent is not None else None
        if isinstance(functions, LambdaToolkit):
            places += [CodePlace(functions, region), LogsPlace(functions, self._windows.of(run), region)]
        places.append(ResultsPlace(self._earlier_calls()))
        if isinstance(python, PythonToolkit):
            places.append(WorkspacePlace(python.workspace))
        return places

    def _earlier_calls(self) -> list[Any]:
        """
        The conversation's calls that returned something read, not a model's own words.
        """
        agent = self.agent
        if agent is None:
            return []
        calls = [call for answer in agent.history if answer.thread == agent.thread for call in answer.calls]
        calls += list(agent._run.calls) if agent._run is not None else []
        return [call for call in {call.ref: call for call in calls}.values() if call.result is not None and not call.is_own_words]
