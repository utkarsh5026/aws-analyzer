"""
The files a command line reads: a Tree of ShellFolders ('/lambda', '/logs', ...), each serving FileSets (one function's
package, one window of its logs), read when a command first needs them. Tree finds a path in any case, offers the
closest names for one that isn't there, expands globs and walks folders, and hides anything that looks like a secret
in a file's text before any command sees it, since cut or sed could take one apart and hide it from a later look.
"""

from __future__ import annotations

import fnmatch
import re
from dataclasses import dataclass, field
from typing import Callable, Iterable

from ..._kit.fmt import _plural
from ..._kit.names import close_names, did_you_mean, same_name
from ..results import hide_secrets
from .reading import ShellError

LIBRARY = "library"
SECRET = "secret"
OTHER = "other"
_LEFT_OUT = {SECRET: ("secrets file", " (never read)"), LIBRARY: ("library file", " (name their folder to read them)"),
             OTHER: ("other file", " (pictures, data, binaries: name one to read it)")}
_MOST_GLOBBED = 2000
_PEM = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S)


def hidden_text(text: str) -> str:
    """
    A file's text with anything that looks like a secret hidden, each line still on its own number.
    """
    return hide_secrets(_PEM.sub(lambda found: "[private key hidden]" + "\n" * found[0].count("\n"), text))


def lines_of(text: str) -> list[str]:
    """
    A text's lines, without the empty one after its last line end.
    """
    lines = text.replace("\r\n", "\n").split("\n")
    return lines[:-1] if lines[-1] == "" else lines


@dataclass(frozen=True)
class FileInfo:
    """
    A file of a FileSet: its size in bytes (None when it isn't known before it's read), its kind ('' for one a search
    reads, else LIBRARY, SECRET or OTHER) and what it holds, for ls.
    """

    size: int | None = None
    kind: str = ""
    about: str = ""


@dataclass
class FileSet:
    """
    Files that are read together, by path, and how to read one. `cut_short` says what's missing when it isn't whole,
    and `is_clean` that its secrets are hidden already.
    """

    files: dict[str, FileInfo]
    read: Callable[[str], str]
    cut_short: str = ""
    is_clean: bool = False
    texts: dict[str, str] = field(default_factory=dict)

    def text(self, path: str) -> str:
        """
        A file's text, secrets hidden, read once.
        """
        if path not in self.texts:
            text = self.read(path)
            self.texts[path] = text if self.is_clean else hidden_text(text)
        return self.texts[path]

    def folders(self) -> set[str]:
        """
        Every folder that holds a file, as a path ('support', 'support/models').
        """
        found = set()
        for path in self.files:
            parts = path.split("/")[:-1]
            found.update("/".join(parts[:end]) for end in range(1, len(parts) + 1))
        return found


class ShellFolder:
    """
    A folder at the top of the tree. A subclass sets `name`, `about` (a line for ls /) and `depth` (how many names below
    it open a FileSet: 1 for /lambda/<function>), and defines names() and open().
    """

    name = ""
    about = ""
    depth = 0
    is_walked = True

    def names(self, above: tuple[str, ...]) -> dict[str, str]:
        """
        The names under `above` (fewer than `depth` of them), each with what ls says of it.
        """
        raise NotImplementedError

    def open(self, names: tuple[str, ...]) -> tuple[tuple[str, ...], FileSet]:
        """
        (the names as they're really spelled, their files). ShellError for one that isn't there.
        """
        raise NotImplementedError


@dataclass(frozen=True)
class Found:
    """
    Where a path leads: its place (None for the top), the names that open its files as they're really spelled, their
    FileSet (None above them) and the path inside it ('' for its top). `path` is the whole path, really spelled.
    """

    place: ShellFolder | None = None
    names: tuple[str, ...] = ()
    files: FileSet | None = None
    inside: str = ""

    @property
    def path(self) -> str:
        parts = [*([self.place.name] if self.place else []), *self.names, *([self.inside] if self.inside else [])]
        return "/" + "/".join(parts)

    @property
    def info(self) -> FileInfo | None:
        return self.files.files.get(self.inside) if self.files is not None else None

    @property
    def is_file(self) -> bool:
        return self.info is not None


@dataclass(frozen=True)
class Listed:
    """
    One line of a folder.
    """

    name: str
    is_folder: bool
    info: FileInfo = FileInfo()


@dataclass
class Walked:
    """
    The files below a folder, each as (its path from there, where it is), what was left out on purpose, and a sentence
    for each part that couldn't be read.
    """

    files: list[tuple[str, Found]] = field(default_factory=list)
    left_out: str = ""
    unread: list[str] = field(default_factory=list)


def clean_parts(path: str, folder: str) -> list[str]:
    """
    A path's parts from the top, '.' and '..' worked out: '../x' in '/lambda/etl' -> ['lambda', 'x'].
    """
    parts: list[str] = [] if path.startswith("/") else [part for part in folder.split("/") if part]
    for part in path.split("/"):
        if part == "..":
            parts = parts[:-1]
        elif part not in ("", "."):
            parts.append(part)
    return parts


class Tree:
    """
    The places a command line reads from, one tree.
    """

    def __init__(self, places: Iterable[ShellFolder]):
        self.places = {place.name: place for place in places}

    def find(self, path: str, folder: str = "/") -> Found:
        """
        Where a path leads, from `folder`. ShellError with the closest names when it leads nowhere.
        """
        parts = clean_parts(path, folder)
        if not parts:
            return Found()
        name = same_name(parts[0], self.places)
        if name is None:
            raise ShellError(f"there's no /{parts[0]}: the top folders are {', '.join('/' + each for each in self.places)}")
        place = self.places[name]
        names = tuple(parts[1:1 + place.depth])
        if len(names) < place.depth:
            return self._above(place, names)
        names, files = place.open(names)
        return self._inside(Found(place, names, files), "/".join(parts[1 + place.depth:]))

    def _above(self, place: ShellFolder, names: tuple[str, ...]) -> Found:
        """
        A folder above a place's FileSets: '/lambda', '/logs/orders-etl'.
        """
        real: tuple[str, ...] = ()
        for name in names:
            known = place.names(real)
            found = same_name(name, known)
            if found is None:
                raise ShellError(f"there's no /{'/'.join([place.name, *real, name])}." + did_you_mean(close_names(name, known)))
            real += (found,)
        return Found(place, real)

    def _inside(self, top: Found, inside: str) -> Found:
        files = top.files
        if not inside or files is None:
            return top
        known = [*files.files, *files.folders()]
        real = same_name(inside, known)
        if real is None:
            offered = [f"{top.path}/{name}" for name in close_names(inside, known) or self._named_alike(inside, known)]
            raise ShellError(f"there's no {inside} in {top.path}." + did_you_mean(offered))
        return Found(top.place, top.names, files, real)

    @staticmethod
    def _named_alike(inside: str, known: list[str]) -> list[str]:
        """
        The paths whose file is named like the one asked for, wherever they are: 'orders.py' -> 'support/orders.py'.
        """
        by_name: dict[str, str] = {}
        for path in known:
            by_name.setdefault(path.rsplit("/", 1)[-1], path)
        return [by_name[name] for name in close_names(inside.rsplit("/", 1)[-1], by_name)]

    def listing(self, found: Found) -> list[Listed]:
        """
        What a folder holds, folders first.
        """
        if found.place is None:
            return [Listed(name, True, FileInfo(about=place.about)) for name, place in self.places.items()]
        if found.files is None:
            return [Listed(name, True, FileInfo(about=about)) for name, about in found.place.names(found.names).items()]
        start = found.inside + "/" if found.inside else ""
        folders: dict[str, None] = {}
        files = []
        for path, info in found.files.files.items():
            if not path.startswith(start):
                continue
            name, slash, _ = path[len(start):].partition("/")
            if slash:
                folders[name] = None
            else:
                files.append(Listed(name, False, info))
        return [Listed(name, True) for name in sorted(folders)] + sorted(files, key=lambda each: each.name)

    def text(self, found: Found) -> str:
        """
        A file's text. ShellError for a folder or a secrets file.
        """
        info = found.info
        if info is None or found.files is None:
            raise ShellError(f"{found.path} is a folder")
        if info.kind == SECRET:
            raise ShellError(f"{found.path} looks like it holds secrets, so it's never read")
        return found.files.text(found.inside)

    def walk(self, found: Found) -> Walked:
        """
        Every file below a folder. Libraries packed with a function's code are left out unless the folder is inside
        one, and secrets files always are.
        """
        if found.is_file:
            return Walked([("", found)])
        walked = Walked()
        left_out: dict[str, int] = {}
        for top in self._tops(found, walked.unread):
            self._walk_set(found, top, walked.files, left_out)
        said = [_plural(left_out[kind], what) + why for kind, (what, why) in _LEFT_OUT.items() if kind in left_out]
        walked.left_out = f"left out {', '.join(said)}" if said else ""
        return walked

    def _walk_set(self, found: Found, top: Found, files: list[tuple[str, Found]], left_out: dict[str, int]) -> None:
        assert top.files is not None
        start = top.inside + "/" if top.inside else ""
        below = {path: info for path, info in top.files.files.items() if path.startswith(start)}
        is_in_library = bool(start) and all(info.kind == LIBRARY for info in below.values())
        prefix = top.path[len(found.path.rstrip("/")) + 1:]
        for path, info in below.items():
            if info.kind and not (info.kind == LIBRARY and is_in_library):
                left_out[info.kind] = left_out.get(info.kind, 0) + 1
                continue
            rest = path[len(start):]
            files.append((f"{prefix}/{rest}" if prefix else rest, Found(top.place, top.names, top.files, path)))

    def _tops(self, found: Found, unread: list[str]) -> list[Found]:
        """
        The FileSets at or below a folder. Why one of several can't be read is added to `unread`.
        """
        if found.files is not None:
            return [found]
        if found.place is None:
            raise ShellError("name one of the top folders: " + ", ".join("/" + name for name in self.places))
        place = found.place
        if not place.is_walked:
            raise ShellError(f"there's too much below {found.path} to read at once: name {place.about}")
        tops = []
        failed: dict[str, list[str]] = {}
        for name in place.names(found.names):
            try:
                tops.append(Found(place, *place.open((*found.names, name))))
            except ShellError as exc:
                failed.setdefault(str(exc), []).append(name)
        unread += [f"couldn't read {', '.join(names)} ({why.rstrip('.')})" for why, names in failed.items()]
        return tops

    def expand(self, glob: str, folder: str) -> list[str]:
        """
        The paths a glob names, in any case and as the glob is written (from `folder` or from the top), [] for none.
        """
        is_absolute = glob.startswith("/")
        found = ["" if is_absolute else "."]
        for part in [part for part in glob.split("/") if part and part != "."]:
            found = [path for base in found for path in self._expand_part(base, part, folder)]
            if len(found) > _MOST_GLOBBED:
                raise ShellError(f"{glob} names more than {_MOST_GLOBBED:,} files: narrow it, or use grep -r")
        if found in ([""], ["."]):
            return []
        return [path.removeprefix("./") for path in found]

    def _expand_part(self, base: str, part: str, folder: str) -> list[str]:
        if not any(mark in part for mark in "*?["):
            return [f"{base}/{part}"] if part == ".." or self._is_there(f"{base}/{part}", folder) else []
        try:
            here = self.find(base or "/", folder)
        except ShellError:
            return []
        if here.is_file:
            return []
        entries = self.listing(here)
        if part == "**":
            below = [f"{base}/{entry.name}" for entry in entries if entry.is_folder]
            return [base, *(path for each in below for path in self._expand_part(each, part, folder))]
        return [f"{base}/{entry.name}" for entry in entries if fnmatch.fnmatchcase(entry.name.lower(), part.lower())]

    def _is_there(self, path: str, folder: str) -> bool:
        try:
            self.find(path, folder)
        except ShellError:
            return False
        return True
