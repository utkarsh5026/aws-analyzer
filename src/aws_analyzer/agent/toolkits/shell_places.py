"""
What the shell's folders hold (shell/tree.py's ShellFolders), read when a command first opens them: /lambda, each function's
deployment package; /logs, a window of a function's logs; /results, what earlier checks in the conversation returned;
and /workspace, the Python workspace's files. The ones about Lambda read through the agent's Lambda toolkit, so its
analyzer, its read-only guard and its limits hold here too.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any, Callable

from botocore.exceptions import ClientError

from ..._kit.names import did_you_mean
from ..results import _iso, _with_permissions
from ..shell import FileInfo, FileSet, ShellFolder, ShellError
from ..shell.tree import LIBRARY
from ..workspace import Workspace
from .lambda_tools import _PERMISSIONS, LambdaToolkit, _jsonl, _lambda_module, log_lines, run_rows

if TYPE_CHECKING:
    from ...lambda_functions import CodePackage, LogEvent, LogPage
    from ..answers import ToolCall

MOST_PACKAGES = 10
MOST_WINDOWS = 6
LOG_LINES = 50_000
_KEPT_SECONDS = 300.0
_KEPT_WINDOWS = 6
_BETWEEN = ".."
_OWN = "own"
_WINDOWS = {"1h": "the last hour", "24h": "the last day", "7d": "the last week"}
_NAME_A_WINDOW = ("name a window, like /logs/<function>/24h or /logs/<function>/2026-10-01T10:00Z..2026-10-01T12:00Z")
_LINE_END = " ⏎ "


def _reading_function(kit: LambdaToolkit, name: str, region: str, read: Callable[[], Any]) -> Any:
    """
    read()'s result for a function, with one that isn't there as a ShellError that names the closest, and
    a package that can't be downloaded as one that says why.
    """
    try:
        return read()
    except ClientError as exc:
        missing = kit.not_found(exc, {"function": name, "region": region})
        if missing is None:
            raise
        raise ShellError(missing["error"].rstrip(".") + "." + did_you_mean(missing["close_names"])) from None
    except ValueError as exc:
        raise ShellError(str(exc)) from None


def _function_names(kit: LambdaToolkit, region: str) -> list[str]:
    return [fn.name for fn in kit.analyzer.list_functions(region or None)]


@dataclass
class _Package:
    """
    One function's deployment package as the shell reads it: its own source files' text at once, any other file's (a
    library's with the rest of that library) when it's named.
    """

    kit: LambdaToolkit
    ref: str
    region: str
    package: CodePackage
    texts: dict[str, str] = field(default_factory=dict)
    skipped: dict[str, str] = field(default_factory=dict)
    kinds: dict[str, str] = field(default_factory=dict)

    def as_files(self) -> FileSet:
        self.kinds = _lambda_module().file_kinds(self.package)
        handler = self.package.handler_file
        files = {each.path: FileInfo(each.size, self.kinds[each.path].replace(_OWN, ""),
                                     "the handler's file" if each.path == handler else "")
                 for each in self.package.files}
        return FileSet(files, self.read)

    def read(self, path: str) -> str:
        """
        A file's text. ShellError for one that isn't text or is too big.
        """
        if path not in self.texts and path not in self.skipped:
            self._read_with(path)
        if path in self.texts:
            return self.texts[path]
        raise ShellError(self.skipped.get(path) or f"{path} couldn't be read")

    def _read_with(self, path: str) -> None:
        """
        Reads a file, and those likely to be read next with it: every source file, or the file's library.
        """
        kind = self.kinds.get(path)
        together = None if kind == _OWN else path.split("/")[0] if kind == LIBRARY else path
        sources = self.kit.analyzer.sources(self.ref, files=together, region=self.region or None)
        self.texts.update(sources.texts)
        for reason in sources.skipped:
            self.skipped[reason.partition(":")[0]] = reason


class CodePlace(ShellFolder):
    """
    /lambda/<function>/...: each function's deployment package, /lambda/<function>@3 a published version's.
    """

    name = "lambda"
    about = "each function's code: /lambda/<function>/, or /lambda/<function>@3/ for a version"
    depth = 1

    def __init__(self, kit: LambdaToolkit, region: str = ""):
        self.kit = kit
        self.region = region
        self.opened: dict[str, tuple[tuple[str, ...], FileSet]] = {}

    def names(self, above: tuple[str, ...]) -> dict[str, str]:
        return dict.fromkeys(_function_names(self.kit, self.region), "")

    def open(self, names: tuple[str, ...]) -> tuple[tuple[str, ...], FileSet]:
        key = names[0].lower()
        if key not in self.opened:
            if len(self.opened) >= MOST_PACKAGES:
                raise ShellError(f"a command reads at most {MOST_PACKAGES} functions' code: name the ones you need, "
                                 "like /lambda/orders-*/, or use search_code(function='*') to search them all")
            self.opened[key] = self._read(names[0])
        return self.opened[key]

    def _read(self, name: str) -> tuple[tuple[str, ...], FileSet]:
        name, _, version = name.partition("@")
        ref = f"{name}:{version}" if version else name
        package = _reading_function(self.kit, ref, self.region,
                                    lambda: self.kit.analyzer.code(ref, region=self.region or None))
        if not package.files:
            raise ShellError(package.note or f"{name}'s package holds no files")
        real = package.function.name + (f"@{version}" if version else "")
        return (real,), _Package(self.kit, ref, self.region, package).as_files()


def _exact(event: LogEvent) -> str:
    return event.time.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def log_text(page: LogPage) -> str:
    """
    lines.log: a line per log line, oldest first, 'time request_id message', its own line ends shown as ⏎.
    """
    return "".join(f"{_exact(event)} {event.request_id or '-'} {_LINE_END.join(event.message.strip().splitlines())}\n"
                   for event in page.events)


def log_files(page: LogPage) -> dict[str, str]:
    """
    A window of logs as the shell's files: lines.log to grep, lines.jsonl and runs.jsonl for jq.
    """
    rows = [{**row, "time": _exact(event)} for row, event in zip(log_lines(page), page.events)]
    return {"lines.log": log_text(page), "lines.jsonl": _jsonl(rows).decode(), "runs.jsonl": _jsonl(run_rows(page)).decode()}


_LOG_FILES = {"lines.log": "a line each: time, request ID, message", "lines.jsonl": "the same as JSON Lines",
              "runs.jsonl": "a run each: status, duration_ms, memory_used_mb, cold_start, error"}


class LogWindows:
    """
    The log windows read lately, so the next command on one reads the same lines without asking AWS again. They're the
    question's: another question reads its own.
    """

    def __init__(self) -> None:
        self.question: Any = None
        self.kept: dict[tuple[str, ...], tuple[float, tuple[str, ...], FileSet]] = {}

    def of(self, question: Any) -> LogWindows:
        """
        The windows of the question being answered, forgetting an earlier one's.
        """
        if question is not self.question:
            self.question, self.kept = question, {}
        return self

    def get(self, key: tuple[str, ...]) -> tuple[tuple[str, ...], FileSet] | None:
        found = self.kept.get(key)
        if found is None or time.monotonic() - found[0] > _KEPT_SECONDS:
            return None
        return found[1:]

    def keep(self, key: tuple[str, ...], names: tuple[str, ...], files: FileSet) -> None:
        while len(self.kept) >= _KEPT_WINDOWS:
            del self.kept[next(iter(self.kept))]
        self.kept[key] = (time.monotonic(), names, files)


class LogsPlace(ShellFolder):
    """
    /logs/<function>/<window>/: a window of a function's logs, '24h' or '<start>..<end>', as three files.
    """

    name = "logs"
    about = "a window of a function's logs: /logs/<function>/24h/, or /logs/<function>/<start>..<end>/ in ISO UTC"
    depth = 2
    is_walked = False

    def __init__(self, kit: LambdaToolkit, windows: LogWindows, region: str = ""):
        self.kit = kit
        self.windows = windows
        self.region = region
        self.read = 0

    def names(self, above: tuple[str, ...]) -> dict[str, str]:
        if above:
            return dict(_WINDOWS)
        return dict.fromkeys(_function_names(self.kit, self.region), "")

    def open(self, names: tuple[str, ...]) -> tuple[tuple[str, ...], FileSet]:
        key = (self.region, names[0].lower(), names[1].lower())
        kept = self.windows.get(key)
        if kept is None:
            self.read += 1
            if self.read > MOST_WINDOWS:
                raise ShellError(f"a command reads at most {MOST_WINDOWS} windows of logs: name fewer")
            kept = self._read(*names)
            self.windows.keep(key, *kept)
        return kept

    def _read(self, name: str, window: str) -> tuple[tuple[str, ...], FileSet]:
        """
        A window's lines, the newest LOG_LINES of them. One longer than the budget's log_days asks first, as
        function_logs does.
        """
        since, between, until = window.partition(_BETWEEN)
        kit, region = self.kit, self.region or None
        fn = _reading_function(kit, name, self.region, lambda: kit.analyzer.function(name, region=region))
        try:
            start, end = kit._log_window("shell", fn.name, since, until if between else "", region)
        except ValueError:
            raise ShellError(f"{window!r} isn't a window of time: {_NAME_A_WINDOW}") from None
        page = kit.analyzer.log_runs(fn.name, since=start, until=end, limit=LOG_LINES, region=region)
        texts = log_files(page)
        files = {path: FileInfo(len(texts[path]), about=about) for path, about in _LOG_FILES.items()}
        return (fn.name, window), FileSet(files, texts.__getitem__, _logs_cut_short(page, start))


def _logs_cut_short(page: LogPage, start: datetime) -> str:
    """
    What's missing from a window of logs, '' when it's whole.
    """
    if page.errors:
        unread = "; ".join(f"{part}: {why}" for part, why in _with_permissions(page.errors, _PERMISSIONS).items())
        return f"{page.function.name}'s logs couldn't all be read ({unread})"
    if page.truncated:
        return (f"{page.function.name} logged more than {LOG_LINES:,} lines since {_iso(start)}: these are the newest, "
                f"from {_iso(page.covered_from)}; name a shorter window for the rest")
    return ""


class ResultsPlace(ShellFolder):
    """
    /results/<ref>.json: what each earlier check in the conversation handed the model.
    """

    name = "results"
    about = "what your earlier checks returned: /results/<ref>.json, for jq"

    def __init__(self, calls: list[ToolCall]):
        self.calls = {f"{call.ref}.json": call for call in calls}

    def names(self, above: tuple[str, ...]) -> dict[str, str]:
        return {}

    def open(self, names: tuple[str, ...]) -> tuple[tuple[str, ...], FileSet]:
        files = {name: FileInfo(about=call.brief) for name, call in self.calls.items()}
        return (), FileSet(files, self._text, is_clean=True)

    def _text(self, name: str) -> str:
        return json.dumps(self.calls[name].result, ensure_ascii=False, indent=1)


class WorkspacePlace(ShellFolder):
    """
    /workspace/...: the Python workspace's files, as run_python sees them.
    """

    name = "workspace"
    about = "the Python workspace's files"

    def __init__(self, workspace: Workspace):
        self.workspace = workspace

    def names(self, above: tuple[str, ...]) -> dict[str, str]:
        return {}

    def open(self, names: tuple[str, ...]) -> tuple[tuple[str, ...], FileSet]:
        return (), FileSet({each.path: FileInfo(each.size) for each in self.workspace.files()}, self._text)

    def _text(self, path: str) -> str:
        data = self.workspace.read(path)
        if b"\x00" in data[:8192]:
            raise ShellError(f"/workspace/{path} isn't text")
        return data.decode("utf-8", errors="replace")


