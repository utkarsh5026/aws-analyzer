"""
Searches through functions' code (_CodeReads, a part of LambdaAnalyzer): one function's (search_code, find_symbol), or
every function's at once (search_all_code, find_symbol_everywhere), which downloads several packages side by side, reads
code that functions share once, and keeps each package's own source files, so the next search downloads nothing.
"""

from __future__ import annotations

import base64
import hashlib
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Callable, Iterable, Iterator, TypeVar

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.errors import _error_code
from .._kit.fmt import parse_size
from .._kit.names import near_words

from .helpers import MB, runtime_family
from .models import CodeSearch, FleetSearch, FleetSymbol, FoundCode, FoundSymbol, SymbolReport
from .analysis.code_search import CONTEXT_LINES, check_pattern, search_words
from .analysis.fleet_code import CodeGroup, chosen_functions, code_groups, code_hash, commonest, own_sources, plan_reads, words_without
from .analysis.source import SourceIndex, check_symbol, find_symbol_in

if TYPE_CHECKING:
    import threading

    from .models import Function

SWEEP_SECONDS = 120.0
SWEEP_DOWNLOADS = "1GB"
_SWEEP_PACKAGE = "50MB"
_KEPT_SOURCE_BYTES = 200 * MB
_MATCHES_A_FUNCTION = 50
_USES_A_FUNCTION = 20
_NO_SOURCE = "it holds no source files to read: compiled code, or only libraries"

Found = TypeVar("Found")
Progress = Callable[..., None]


def is_the_code(data: bytes, sha: str | None) -> bool:
    """
    Whether a downloaded package is the one Lambda describes: its SHA-256 is the function's CodeSha256.
    """
    return bool(sha) and base64.b64encode(hashlib.sha256(data).digest()).decode() == sha


@dataclass
class _Reach:
    """
    How far one search through many functions goes, and how it tells how far it has got.
    """

    max_size: int
    max_total: int
    seconds: float
    progress: Progress | None

    @classmethod
    def of(cls, max_size: Any, max_total: Any, seconds: float, progress: Progress | None) -> _Reach:
        return cls(parse_size(max_size), parse_size(max_total), float(seconds), progress)


class _CodeReads:
    """
    What LambdaAnalyzer finds in functions' code: a text, a regular expression, or a Python name.
    """

    if TYPE_CHECKING:
        max_workers: int
        _lock: threading.Lock
        _sources_kept: dict[str, bytes]
        function: Callable[..., Function]
        list_functions: Callable[..., list[Function]]
        regions: Callable[..., list[str]]
        _package: Callable[..., bytes | None]
        _download: Callable[..., bytes]
        _map: Callable[..., list[Any]]

    def search_code(  # noqa: PLR0913
        self, ref: str, pattern: str, *, regex: bool = False, files: str | None = None, match_case: bool = False,
        context: int = CONTEXT_LINES, start: int = 1, limit: int = 50, max_size: Any = "50MB",
        region: str | None = None,
    ) -> CodeSearch:
        """
        The lines of a function's code that contain `pattern`, or match it as a regular expression with regex=True,
        across its package's own source files (or the files files= names, libraries too), like grep -rn (see
        search_package()): in any case unless match_case=True, each with the function it's in and `context` lines
        around it. Gives `limit` matches from match number `start` on, and how many there are in all and in each file.
        Downloads the package like code(); nothing in it is run, and secrets files aren't read. search_all_code()
        searches every function's code.
        """
        fn = self.function(ref, region=region)
        search, words = search_words(fn, self._package(fn, max_size), pattern, regex=regex, files=files,
                                     match_case=match_case, context=context)
        if not search.total:
            search.did_you_mean = near_words(pattern, words)
        search.start = max(1, int(start))
        search.matches = search.matches[search.start - 1:][:limit]
        return search

    def find_symbol(
        self, ref: str, name: str, *, limit: int = 40, max_size: Any = "50MB", region: str | None = None
    ) -> SymbolReport:
        """
        Where a Python name ('load_orders', 'Orders.load') is defined in a function's code and the lines that use it,
        like go to definition and find references (see find_symbol_in()). Downloads the package like code() and
        reads its .py files with Python's ast module; nothing in it is run. find_symbol_everywhere() looks in every
        function's code.
        """
        fn = self.function(ref, region=region)
        data = self._package(fn, max_size) if runtime_family(fn.runtime) == "python" else None
        return find_symbol_in(fn, data, name, limit=limit)

    def search_all_code(  # noqa: PLR0913
        self, pattern: str, *, match: str | None = None, regex: bool = False, files: str | None = None,
        match_case: bool = False, context: int = CONTEXT_LINES, limit: int = _MATCHES_A_FUNCTION,
        regions: str | Iterable[str] | None = None, max_size: Any = _SWEEP_PACKAGE, max_total: Any = SWEEP_DOWNLOADS,
        seconds: float = SWEEP_SECONDS, progress: Progress | None = None,
    ) -> FleetSearch:
        """
        search_code() through every function's code at once: the functions whose code holds `pattern`, the most
        matches first, each with its first `limit` matches and how many there are in all. match= keeps to some
        functions ('orders-*, billing'), and regions= reads others than the analyzer's ('all' for every one).
        Functions deployed from the same package are searched once and named together. It stops at max_total of
        downloads or after `seconds`, and `unread` names each function it didn't read and why. Each package's own
        source files are kept in memory, so searching again downloads only new code and what wasn't reached; with
        files=, which can name libraries, whole packages are downloaded again.
        """
        check_pattern(pattern, regex=regex, match_case=match_case)
        words: set[str] = set()

        def read(fn: Function, index: SourceIndex) -> CodeSearch:
            search, spoken = search_words(fn, index, pattern, regex=regex, files=files, match_case=match_case,
                                          context=context, most=limit)
            if not search.total:
                words.update(spoken)
            return search

        sweep = FleetSearch(pattern, regex=regex, files=files, match_case=match_case)
        groups = self._groups(sweep, match, regions)
        for group, search in self._sweep(sweep, groups, read, _Reach.of(max_size, max_total, seconds, progress),
                                         has_libraries=bool(files)):
            if search.total:
                sweep.found.append(FoundCode(search, [fn.name for fn in group.others]))
        sweep.found.sort(key=lambda each: (-each.search.total, each.search.function.name))
        if not sweep.found:
            sweep.did_you_mean = near_words(pattern, sorted(words))
        return sweep

    def find_symbol_everywhere(  # noqa: PLR0913
        self, name: str, *, match: str | None = None, limit: int = _USES_A_FUNCTION,
        regions: str | Iterable[str] | None = None, max_size: Any = _SWEEP_PACKAGE, max_total: Any = SWEEP_DOWNLOADS,
        seconds: float = SWEEP_SECONDS, progress: Progress | None = None,
    ) -> FleetSymbol:
        """
        find_symbol() through every Python function's code at once: the functions that define or use `name`, those
        that define it first, each with its definitions and first `limit` uses. The rest is as search_all_code() has
        it; functions on other runtimes are counted in `other_runtimes`, not read.
        """
        check_symbol(name)
        sweep = FleetSymbol(name.strip())
        groups = self._groups(sweep, match, regions)
        in_python = [group for group in groups if runtime_family(group.function.runtime) == "python"
                     or group.function.package_type == "Image"]
        sweep.other_runtimes = sum(len(group.functions) for group in groups) - sum(
            len(group.functions) for group in in_python)
        close: list[str] = []
        words: set[str] = set()

        def read(fn: Function, index: SourceIndex) -> SymbolReport:
            others = words_without(fn, index, sweep.name)
            if others is None:
                return find_symbol_in(fn, index, name, limit=limit)
            words.update(others)
            return SymbolReport(fn, sweep.name)

        for group, report in self._sweep(sweep, in_python, read, _Reach.of(max_size, max_total, seconds, progress)):
            if report.definitions or report.total_uses:
                sweep.found.append(FoundSymbol(report, [fn.name for fn in group.others]))
            close += report.did_you_mean
        sweep.found.sort(key=lambda each: (not each.report.definitions, -each.report.total_uses,
                                           each.report.function.name))
        if not sweep.found:
            sweep.did_you_mean = commonest(close) or near_words(sweep.name.rsplit(".", 1)[-1], sorted(words))
        return sweep

    def _groups(self, sweep: FleetSearch | FleetSymbol, match: str | None,
                regions: str | Iterable[str] | None) -> list[CodeGroup]:
        """
        The functions a search reads, grouped by the code they share, with the regions it covers and those whose
        functions couldn't be listed said on `sweep`.
        """
        sweep.regions = self.regions(regions)
        functions: list[Function] = []
        for region, (listed, error) in zip(sweep.regions, self._map(self._listed, sweep.regions)):
            functions += listed
            if error:
                sweep.errors[f"{region}:list"] = error
        functions, sweep.missing = chosen_functions(functions, match)
        sweep.functions = len(functions)
        return code_groups(functions)

    def _listed(self, region: str) -> tuple[list[Function], str]:
        try:
            return self.list_functions(region), ""
        except ClientError as exc:
            return [], _error_code(exc)
        except BotoCoreError as exc:
            return [], type(exc).__name__

    def _sweep(self, sweep: FleetSearch | FleetSymbol, groups: list[CodeGroup],
               read: Callable[[Function, SourceIndex], Found], reach: _Reach, *,
               has_libraries: bool = False) -> Iterator[tuple[CodeGroup, Found]]:
        """
        read() over each group's code, side by side, giving what it found as it comes back; what couldn't be read is
        named in sweep.unread, and sweep.searched counts the functions whose code was.
        """
        with self._lock:
            kept = set() if has_libraries else set(self._sources_kept)
        ready, sweep.unread = plan_reads(groups, kept, max_size=reach.max_size, max_total=reach.max_total)
        give_up = time.monotonic() + reach.seconds

        def job(group: CodeGroup) -> Found | str:
            if time.monotonic() > give_up:
                return f"not reached in {reach.seconds:g} seconds: search again to go on, what was read is kept"
            return self._read_code(group.function, read, reach.max_size, has_libraries=has_libraries)

        with ThreadPoolExecutor(max_workers=max(1, self.max_workers), thread_name_prefix="lambda-code") as pool:
            jobs = {pool.submit(job, group): group for group in ready}
            for done, each in enumerate(as_completed(jobs), 1):
                group, result = jobs[each], each.result()
                if reach.progress is not None:
                    reach.progress(done, len(jobs))
                if isinstance(result, str):
                    sweep.unread += group.unread(result)
                    continue
                sweep.searched += len(group.functions)
                yield group, result
        sweep.unread.sort(key=lambda unread: (unread.why, unread.name))

    def _read_code(self, fn: Function, read: Callable[[Function, SourceIndex], Found], max_size: int, *,
                   has_libraries: bool) -> Found | str:
        """
        read() on one function's code, or why its code couldn't be read.
        """
        try:
            data = self._whole_package(fn, max_size)[1] if has_libraries else self._own_code(fn, max_size)
            if data is None:
                return "Lambda gave no link to download its code"
            index = SourceIndex(data)
            return read(fn, index) if index.has_files else _NO_SOURCE
        except ClientError as exc:
            return _error_code(exc)
        except BotoCoreError as exc:
            return type(exc).__name__
        except (ValueError, OSError) as exc:
            return str(exc)

    def _own_code(self, fn: Function, max_size: int) -> bytes | None:
        """
        A function's own source files as a .zip, as kept from an earlier search of the same code, else downloaded.
        """
        with self._lock:
            kept = self._sources_kept.get(code_hash(fn))
        if kept is not None:
            return kept
        now, data = self._whole_package(fn, max_size)
        if data is None:
            return None
        small = own_sources(now, data)
        if is_the_code(data, code_hash(now)):
            self._keep_sources(code_hash(now), small)
        return small

    def _whole_package(self, fn: Function, max_size: int) -> tuple[Function, bytes | None]:
        """
        A listed function as it is now, with its whole package. It isn't kept: a search through many functions
        mustn't push out the packages the user is reading.
        """
        now = self.function(fn.name, region=fn.region)
        if not now.code_location:
            return now, None
        return now, self._download(now.code_location, max_size)

    def _keep_sources(self, sha: str, small: bytes) -> None:
        """
        Keeps a package's own source files by its hash, dropping the oldest past _KEPT_SOURCE_BYTES in all.
        """
        with self._lock:
            self._sources_kept.pop(sha, None)
            self._sources_kept[sha] = small
            total = sum(map(len, self._sources_kept.values()))
            while total > _KEPT_SOURCE_BYTES and len(self._sources_kept) > 1:
                total -= len(self._sources_kept.pop(next(iter(self._sources_kept))))
