"""
Searching many functions' code at once, the part that makes no AWS calls: which functions were asked for
(chosen_functions), which hold the very same code, so it's read once (code_groups), which packages to read within the limits,
the smallest first (plan_reads), and a package cut down to its own source files (own_sources), small enough to keep one
for every function.
"""

from __future__ import annotations

import io
import zipfile
from collections import Counter
from dataclasses import dataclass, field
from typing import Iterable

from ..._kit.fmt import human_size
from ..._kit.names import close_names, matches_name, name_words

from ..helpers import runtime_family
from ..models import Function, UnreadCode
from .package import read_package
from .source import SourceIndex, read_sources, source_files

_FASTEST = 1
_OFFERED = 3


@dataclass
class CodeGroup:
    """
    Functions deployed from the very same package: `function` is the one that's read, `others` those that share its
    code.
    """

    function: Function
    others: list[Function] = field(default_factory=list)

    @property
    def functions(self) -> list[Function]:
        return [self.function, *self.others]

    def unread(self, why: str) -> list[UnreadCode]:
        """
        Each of its functions, as not read for one reason.
        """
        return [UnreadCode(fn.name, fn.region, why) for fn in self.functions]


def code_hash(fn: Function) -> str:
    """
    The SHA-256 of a function's package as Lambda writes it, '' when it didn't say.
    """
    return fn.raw.get("CodeSha256") or ""


def chosen_functions(functions: list[Function], match: str | None) -> tuple[list[Function], dict[str, list[str]]]:
    """
    The functions that were asked for, in any case, by globs or names separated by commas ('orders-*, billing'): a
    name is that function when there is one, else every function with it in its name. Nothing asked for is every
    function. Then each part that none has, with the closest names there are.
    """
    wanted = [part.strip() for part in (match or "").split(",") if part.strip()]
    if not wanted:
        return functions, {}
    names = list(dict.fromkeys(fn.name for fn in functions))
    chosen: set[str] = set()
    missing: dict[str, list[str]] = {}
    for part in wanted:
        exact = [name for name in names if name.lower() == part.lower()]
        found = exact or [name for name in names if matches_name(name, part)]
        chosen.update(found)
        if not found:
            missing[part] = close_names(part, names)
    return [fn for fn in functions if fn.name in chosen], missing


def code_groups(functions: Iterable[Function]) -> list[CodeGroup]:
    """
    The functions grouped by the package they run, in order of the first one's place: forty functions deployed from
    one package are one group, and its code is read once.
    """
    groups: dict[tuple[str, str], CodeGroup] = {}
    for fn in functions:
        key = (code_hash(fn) or fn.arn, runtime_family(fn.runtime))
        if key in groups:
            groups[key].others.append(fn)
        else:
            groups[key] = CodeGroup(fn)
    return list(groups.values())


def plan_reads(groups: list[CodeGroup], kept: set[str], *, max_size: int,
               max_total: int) -> tuple[list[CodeGroup], list[UnreadCode]]:
    """
    The groups to read, in order, and the functions left out with why: container images, packages over max_size, and
    what's past max_total bytes of downloads in all. Code in `kept` (by its hash) comes first and downloads nothing,
    then the smallest packages, so a limit leaves out as few functions as it can.
    """
    unread: list[UnreadCode] = []
    ready, to_download = [], []
    for group in groups:
        size = group.function.code_size
        if group.function.package_type == "Image":
            unread += group.unread("a container image: its code is in the image, which isn't pulled")
        elif code_hash(group.function) in kept:
            ready.append(group)
        elif size > max_size:
            unread += group.unread(f"its package is over {human_size(max_size)}")
        else:
            to_download.append(group)

    total = 0
    for group in sorted(to_download, key=lambda each: each.function.code_size):
        total += group.function.code_size
        if total > max_total:
            unread += group.unread(f"past the {human_size(max_total)} one search downloads")
        else:
            ready.append(group)
    return ready, unread


def own_sources(fn: Function, data: bytes) -> bytes:
    """
    A deployment package with only its own source files (source_files()) in it, as a .zip: what a search reads,
    without the libraries that make up most of a package. One that holds none (a compiled binary) gives an empty .zip.
    """
    own = source_files(read_package(fn, data))
    small = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as package, \
            zipfile.ZipFile(small, "w", zipfile.ZIP_DEFLATED, compresslevel=_FASTEST) as out:
        for path in own:
            out.writestr(path, package.read(path))
    return small.getvalue()


def words_without(fn: Function, index: SourceIndex, name: str) -> list[str] | None:
    """
    None when a function's own Python files mention a name (its last part, in any case), so they're worth parsing;
    else the words they hold, for the closest one to a typo.
    """
    texts = read_sources(fn, index, files=None).texts
    code = [text for path, text in texts.items() if path.endswith(".py")]
    word = name.rsplit(".", 1)[-1].lower()
    if any(word in text.lower() for text in code):
        return None
    return name_words(code)


def commonest(names: Iterable[str]) -> list[str]:
    """
    The few names offered most often, for the closest ones many functions' code gave.
    """
    return [name for name, _ in Counter(names).most_common(_OFFERED)]
