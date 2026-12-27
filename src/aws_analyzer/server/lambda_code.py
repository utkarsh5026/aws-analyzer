"""
A Lambda function's code for its page's Code tab, as the analyzer's own data rather than a drawn report: what's in its
deployment package (GET /api/lambda_functions/functions/<name>/code: every file with its size and what it is, the
handler's file, the text of one file, and package_findings), the lines of it that hold some text (.../code/search, like
grep -rn) and where a Python name is defined and used (.../code/symbol, like go to definition). The package is
downloaded once and kept by the analyzer, so opening another file or searching reads nothing new from AWS; the page
draws the tree, highlights the code and moves between files itself, and marks the lines .../code/marks names (each AWS
call, and each line a finding is about). A secrets file is listed but its text never sent,
and nothing in the package is run.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from ..lambda_functions.analysis.codemap.marks import LineMark, line_marks
from ..lambda_functions.analysis.package import _SOURCE_LIMIT, package_findings, package_marks
from ..lambda_functions.analysis.source import file_kinds
from ..lambda_functions.analysis.package_layout import PackageLayout, package_layout
from ..lambda_functions.analyzer import LambdaAnalyzer
from ..lambda_functions.models import CodeMatch, CodeSymbol, SymbolUse
from .lambda_pages import FunctionRef, _function_json
from .page_parts import PageFinding, page_findings

MOST_MATCHES = 200
MOST_USES = 100
LONGEST_SEARCH = 200


@dataclass
class PageFile:
    """
    One file in the package: its path, its size unzipped, and what it is ('own', 'library', 'secret' or 'other').
    """

    path: str
    size: int
    kind: str


@dataclass
class CodePage:
    """
    A function's deployment package as its Code tab draws it: its size zipped and unzipped, its layers' size, every
    file, the file Lambda loads the handler from, the file shown and its text (cut at `source_limit` bytes when
    `truncated`), why there's no text (`note`: a container image, a binary or secrets file), what the cards are
    toned by, and the package's findings; `layout`, what the package is made of and the sentence that leads the tab.
    """

    function: dict[str, Any]
    size: int
    unzipped: int
    layer_size: int
    files: list[PageFile]
    handler_file: str | None
    file: str | None
    source: str | None
    truncated: bool
    source_limit: int
    note: str | None
    handler_missing: bool
    too_big: bool
    findings: list[PageFinding] = field(default_factory=list)
    layout: PackageLayout | None = None


@dataclass
class SearchPage:
    """
    The lines of a package's own source files that hold `pattern` (or match it, with `regex`), each with the lines
    around it, how many matched in all and in how many files, how many files were read, and the files left out with
    why (too big, binary). Any case matches unless `match_case`. `did_you_mean` holds the code's closest words when
    nothing matched, and `note` says why nothing could be searched.
    """

    pattern: str
    regex: bool
    match_case: bool
    matches: list[CodeMatch]
    total: int
    files_matched: int
    files_searched: int
    skipped: list[str]
    did_you_mean: list[str]
    note: str | None


@dataclass
class SymbolPage:
    """
    Where a Python name is defined in a function's code and the lines that use it (up to MOST_USES of `total_uses`),
    how many Python files were read and which couldn't be (a syntax error), and `note` when there was nothing to read
    (not Python, a container image).
    """

    name: str
    definitions: list[CodeSymbol]
    uses: list[SymbolUse]
    total_uses: int
    files_read: int
    skipped: list[str]
    did_you_mean: list[str]
    note: str | None


@dataclass
class MarksPage:
    """
    The lines of a function's code worth marking in the editor (each AWS call and each line a finding is about, see
    line_marks()), and `note` when its code couldn't be followed (not Python, a container image, no handler file).
    """

    marks: list[LineMark]
    note: str | None


def code_page(core: LambdaAnalyzer, ref: FunctionRef, *, file: str | None = None) -> CodePage:
    """
    A function's package and the text of `file` (a path, a name or a glob), or of the handler's file without one,
    from code(): downloaded once and kept, so the next file reads nothing from AWS.
    """
    package = core.code(ref.name, file=file, region=ref.region)
    kinds = file_kinds(package)
    files = [PageFile(f.path, f.size, kinds.get(f.path, "other")) for f in package.files]
    marks = package_marks(package)
    return CodePage(
        function=_function_json(package.function), size=package.size, unzipped=package.unzipped,
        layer_size=package.function.layer_size, files=files, handler_file=package.handler_file,
        file=package.shown_file, source=package.source, truncated=package.source_truncated,
        source_limit=_SOURCE_LIMIT, note=package.note, handler_missing=marks.handler_missing, too_big=marks.too_big,
        findings=page_findings(package_findings(package)), layout=package_layout(package),
    )


def search_page(core: LambdaAnalyzer, ref: FunctionRef, pattern: str, *, regex: bool = False,  # noqa: PLR0913
                files: str | None = None, match_case: bool = False) -> SearchPage:
    """
    The lines of a function's code that hold `pattern`, from search_code(): its own source files, or those files=
    names (libraries too). A blank pattern or one over LONGEST_SEARCH characters can't be searched for.
    """
    if not pattern.strip():
        raise ValueError("Type something to search the code for.")
    if len(pattern) > LONGEST_SEARCH:
        raise ValueError(f"A search is at most {LONGEST_SEARCH} characters; this one is {len(pattern)}.")
    search = core.search_code(ref.name, pattern, regex=regex, files=files or None, match_case=match_case,
                              limit=MOST_MATCHES, region=ref.region)
    return SearchPage(search.pattern, search.regex, search.match_case, search.matches, search.total, search.files_matched,
                      search.files_searched, search.skipped, search.did_you_mean, search.note)


def symbol_page(core: LambdaAnalyzer, ref: FunctionRef, name: str) -> SymbolPage:
    """
    Where a Python name ('load_orders', 'Orders.load') is defined in a function's code and the lines that use it,
    from find_symbol().
    """
    if not name.strip():
        raise ValueError("Name a function, class or variable to look for.")
    report = core.find_symbol(ref.name, name.strip(), limit=MOST_USES, region=ref.region)
    return SymbolPage(report.name, report.definitions, report.uses, report.total_uses, report.files_read,
                      report.skipped, report.did_you_mean, report.note)


def marks_page(core: LambdaAnalyzer, ref: FunctionRef) -> MarksPage:
    """
    The lines of a function's code worth marking, from code_map(): the package downloaded once and kept, its .py
    files read with ast, nothing run.
    """
    cmap = core.code_map(ref.name, region=ref.region)
    return MarksPage(line_marks(cmap), cmap.note)
