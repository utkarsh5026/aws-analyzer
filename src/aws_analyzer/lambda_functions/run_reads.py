"""
What LambdaAnalyzer reads about one run, for the page a run has: the run itself by its request ID, the code it ran
beside its log (its own version's package, the function's wiring and what changed since the version before), and the
other runs around it. The same reads the reports make (GetFunction, FilterLogEvents, the wiring's), nothing new; a part
that can't be read comes back with a note saying why, and the rest still does.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.errors import _error_code
from .._kit.fmt import _utcnow

from .analysis.codemap.marks import line_marks
from .analysis.codemap.model import CodeMap
from .analysis.logs import LogRun
from .analysis.run_code import CodeNotes, RunCodeLine, code_lines, logged_lines, run_paths
from .analysis.run_compare import RunComparison, compare_run
from .analysis.run_story import RunStory, StoryFacts, added_lines, failing_spot, run_frames, run_story
from .analysis.runs import RunRow, run_table
from .helpers import stream_version
from .models import CodePackage, Function, FunctionDetail

SEARCHED_BACK = "7d"

COMPARED_HOURS = 24

COMPARED_LINES = 10_000

_MARGIN_SECONDS = 10

_LATEST = "$LATEST"


@dataclass
class RunCode:
    """
    The code beside a run's log: the file shown and its lines, whether they came from the version that ran (`changed`:
    $LATEST was updated after the run, so they may differ), the published version compared with (`since_version`, ''
    without one), the line that matters most, and a note when there's no code to show.
    """

    file: str = ""
    line: int = 0
    lines: list[RunCodeLine] = field(default_factory=list)
    version: str = ""
    changed: bool = False
    since_version: str = ""
    note: str = ""


@dataclass
class RunSide:
    """
    One run beside its code: its story and the code it ran.
    """

    story: RunStory
    code: RunCode


@dataclass
class RunsAround:
    """
    One run against the others from `since` to `until`, how many runs were read, whether the read stopped early, and
    the failed runs on either side of it (request ID and start), '' without one.
    """

    comparison: RunComparison
    since: datetime
    until: datetime
    runs: int
    truncated: bool
    failed_before: str = ""
    failed_after: str = ""


@dataclass
class _CodeRead:
    """
    What was read of the code a run ran: its map, the text of the files that matter, the lines each has that the version
    before hadn't, that version, and why there's nothing to show.
    """

    cmap: CodeMap | None = None
    sources: dict[str, str] = field(default_factory=dict)
    added: dict[str, set[int]] = field(default_factory=dict)
    since_version: str = ""
    file: str = ""
    note: str = ""


def _try(read: Callable[[], Any]) -> tuple[Any, str]:
    """
    (what a read returned, '') or (None, why it couldn't be read).
    """
    try:
        return read(), ""
    except ClientError as exc:
        return None, f"AWS refused to show it ({_error_code(exc)})."
    except BotoCoreError as exc:
        return None, f"AWS couldn't be reached ({type(exc).__name__})."
    except ValueError as exc:
        return None, str(exc)


def compared_window(start: datetime, now: datetime) -> tuple[datetime, datetime]:
    """
    The COMPARED_HOURS around a run: half before it and half after, or more before it when it's recent.
    """
    until = min(now, start + timedelta(hours=COMPARED_HOURS / 2))
    return until - timedelta(hours=COMPARED_HOURS), until


def _failed_beside(rows: list[RunRow], run: LogRun) -> tuple[str, str]:
    """
    The request IDs of the failed runs just before and just after this one, '' without one.
    """
    failed = sorted((row.run for row in rows if row.run.status in ("failed", "timeout") and row.run.request_id
                     and row.run.request_id != run.request_id), key=lambda each: each.start)
    before = [each for each in failed if each.start <= run.start]
    after = [each for each in failed if each.start > run.start]
    return (before[-1].request_id or "" if before else "", after[0].request_id or "" if after else "")


def _handler_start(read: _CodeRead) -> int:
    functions = read.cmap.functions if read.cmap is not None else []
    return next((each.line for each in functions if each.depth == 0 and each.file == read.file), 1)


class _RunReads:
    """
    one_run(), run_side() and runs_around(); a mixin of LambdaAnalyzer, which gives it the reads they're made of.
    """

    function: Callable[..., Function]
    describe: Callable[..., FunctionDetail]
    code: Callable[..., CodePackage]
    code_map: Callable[..., CodeMap]
    diff: Callable[..., Any]
    time_range: Callable[..., tuple[datetime, datetime]]
    _log_runs: Callable[..., Any]
    _map: Callable[..., list[Any]]

    def one_run(self, ref: str, request_id: str, *, at: datetime | None = None,
                region: str | None = None) -> tuple[Function, LogRun | None]:
        """
        A function and its run with a request ID, whole: looked for around `at` when that's known, else over the last
        SEARCHED_BACK. Lambda retries an asynchronous call under the same request ID, so of several runs it's the one
        nearest `at`, else the newest. The run is None when its lines aren't there.
        """
        fn = self.function(ref, region=region)
        around = self._around_time(fn, request_id, at) if at is not None else None
        if around is not None:
            return fn, around
        start, end = self.time_range(SEARCHED_BACK, None)
        runs = self._runs_named(fn, request_id, start, end)
        return fn, max(runs, key=lambda run: run.start, default=None)

    def _around_time(self, fn: Function, request_id: str, at: datetime) -> LogRun | None:
        pad = timedelta(seconds=fn.timeout + _MARGIN_SECONDS)
        runs = self._runs_named(fn, request_id, at - pad, at + pad)
        return min(runs, key=lambda run: abs(run.start - at), default=None)

    def _runs_named(self, fn: Function, request_id: str, start: datetime, end: datetime) -> list[LogRun]:
        """
        The runs with a request ID between two moments, their lines unmarked: the ID was searched for, not a word.
        """
        page = self._log_runs(fn, start, end, search=request_id)
        if page.errors:
            raise ValueError(f"Its log couldn't be read ({page.errors['logs']}).")
        for event in page.events:
            event.matched = False
        return [run for run in page.runs if run.request_id == request_id]

    def run_side(self, fn: Function, run: LogRun) -> RunSide:
        """
        A run's story and its code: how it's wired, and its own version's package with what changed since the version
        published before it.
        """
        (detail, _), read = self._map(lambda job: job(), [
            lambda: _try(lambda: self.describe(fn.name, region=fn.region, metrics=False)),
            lambda: self._code_of(fn, run),
        ])
        paths = run_paths(run, read.cmap, read.sources)
        spot = failing_spot(run, read.cmap)
        fails_on_new = spot is not None and spot.line in read.added.get(spot.path, set())
        facts = StoryFacts(fn, detail, read.cmap, paths, read.since_version if fails_on_new else "")
        return RunSide(run_story(run, facts), self._shown_code(fn, run, read, paths))

    def _code_of(self, fn: Function, run: LogRun) -> _CodeRead:
        """
        The code a run ran, one download at a time so each package is fetched once.
        """
        ref = f"{fn.name}:{stream_version(run.stream) or _LATEST}"
        cmap, note = _try(lambda: self.code_map(ref, region=fn.region))
        read = _CodeRead(cmap=cmap, note=note)
        spot = failing_spot(run, cmap)
        frames = run_frames(run) or ([spot] if spot is not None else [])
        own = list(dict.fromkeys(frame.path for frame in frames))
        for file in own or [None]:
            package, note = _try(lambda file=file: self.code(ref, file=file, region=fn.region))
            if package is None or package.source is None:
                read.note = note or (package.note if package is not None else "") or "Its code has no text to show."
                continue
            name = package.shown_file or file or ""
            read.sources[name] = package.source
            read.file = read.file or name
        if read.sources:
            read.note = ""
            self._read_changes(read, ref, fn)
        return read

    def _read_changes(self, read: _CodeRead, ref: str, fn: Function) -> None:
        change, _ = _try(lambda: self.diff(ref, region=fn.region))
        if change is None or change.old is None or change.same_code:
            return
        read.since_version = change.old.version
        read.added = {each.path: added_lines(each) for each in change.files if each.path in read.sources}

    def _shown_code(self, fn: Function, run: LogRun, read: _CodeRead, paths: dict[str, Any]) -> RunCode:
        """
        The code to show beside a run's log: the function it stopped in, else its handler.
        """
        if not read.file:
            return RunCode(note=read.note)
        source = read.sources[read.file]
        path = next(iter(paths.get(read.file, [])), None)
        spot = failing_spot(run, read.cmap)
        failing = spot.line if spot is not None and spot.path == read.file else 0
        version = stream_version(run.stream) or _LATEST
        changed = version == _LATEST and fn.last_modified is not None and fn.last_modified > run.start
        shown = RunCode(read.file, failing, [], version, changed, read.since_version)
        if failing > len(source.splitlines()):
            shown.note = (f"Line {failing} isn't in {read.file} as it is now: "
                          + ("the code was changed after this run." if changed else "it may be built from other files."))
            return shown
        line = failing or (path.start if path is not None else _handler_start(read))
        marks = [mark for mark in (line_marks(read.cmap) if read.cmap is not None else []) if mark.file == read.file]
        notes = CodeNotes(line, read.added.get(read.file, set()), marks, logged_lines(run, source, line))
        shown.lines = code_lines(source, path, notes)
        return shown

    def runs_around(self, fn: Function, run: LogRun) -> RunsAround:
        """
        A run against the others of the COMPARED_HOURS around it.
        """
        since, until = compared_window(run.start, _utcnow())
        page = self._log_runs(fn, since, until, limit=COMPARED_LINES)
        if page.errors:
            raise ValueError(f"The other runs' logs couldn't be read ({page.errors['logs']}).")
        rows = run_table(page).rows
        if not any(row.run.request_id == run.request_id for row in rows):
            rows.append(RunRow(run, {}))
        before, after = _failed_beside(rows, run)
        return RunsAround(compare_run(rows, run, timeout=fn.timeout), since, until, len(rows), page.truncated,
                          before, after)
