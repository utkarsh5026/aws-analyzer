"""
The S3 browser's search language, read on the server for a search below a folder or across a bucket; the page reads
the same language for what's listed (web/src/lib/nameQuery.ts), so a search finds the same names either way.

A search is terms separated by spaces, every one of which an entry must meet:

    report            the name holds the word (any case)
    "q3 report"       the name holds the phrase
    part-0*           the whole name matches the pattern (* any run, ? one character, [ab] one of)
    /part-\\d{4}/      the name matches the regular expression (any case)
    .csv  ext:csv     a file of that type (several: any of them; '.csv' also finds .csv.gz)
    is:file is:folder only files, or only folders
    >100MB  <=1KB     a file larger or smaller than that (size:>100MB too; B, KB, MB, GB, TB, binary)
    newer:7d          changed in the last 7 days (s, m, h, d, w, mo, y; or a date: newer:2026-01-01, and a time of
                      day in UTC: newer:2026-01-01T14:00)
    older:30d         changed longer ago than that (after: and before: take a date)
    class:glacier     stored in that storage class (several: any of them); is:archived needs a restore first
    in:2026/          the folder the entry is in holds that text
    has:.csv          folders holding a file that fits the term (several: one file that fits them all)
    only:older:30d    folders whose every file fits the term
    files:>100        folders holding that many files (files:0, files:<=5)
    -tmp              a term with '-' before it leaves out what it finds

A folder's date is its newest file's and its size is what its files add up to, so `is:folder newer:4h` finds the folders
something was written to in the last 4 hours, and `is:folder >10GB` the big ones. S3 keeps neither, so a search about
what folders hold (NameQuery.is_about_folders) reads every file below them first (folder_contents.py).

A term that can't be read (a broken regular expression, a date that isn't one) is kept as a problem and finds
everything, so the rest of the search still works; the page says what's wrong with it.
"""

from __future__ import annotations

import fnmatch
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Protocol

SEPARATORS = " \t\n,"
SAME_TYPE = {"jpeg": "jpg", "yml": "yaml", "tif": "tiff", "htm": "html"}
UNIT_BYTES = {"": 1, "k": 1024, "m": 1024**2, "g": 1024**3, "t": 1024**4, "p": 1024**5}
UNIT_SECONDS = {"s": 1, "m": 60, "h": 3600, "d": 86400, "w": 7 * 86400, "mo": 30 * 86400, "y": 365 * 86400}
DAYS_BACK = {"today": 0, "yesterday": 1}
FILE_WORDS = {"file", "files"}
FOLDER_WORDS = {"folder", "folders", "dir", "dirs", "directory"}
ARCHIVED_WORDS = {"archived", "archive"}
STORAGE_ALIASES = {"ia": "STANDARD_IA", "deep": "DEEP_ARCHIVE", "ir": "GLACIER_IR", "rr": "REDUCED_REDUNDANCY"}

_TYPE_WORD = re.compile(r"^(?:\*?\.|(?:ext|type):\.?)(\w[\w+-]*(?:\.[\w+-]+)*)$")
_SIZE = re.compile(r"^(?:size:)?(>=|<=|>|<)(\d+(?:\.\d+)?)([kmgtp]?)(?:i?b)?$")
_DATE_TERM = re.compile(r"^(newer|older|after|before|since|changed|modified):(.*)$")
_DURATION = re.compile(r"^(\d+(?:\.\d+)?)(mo|[smhdwy])$")
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}(?:t\d{2}:\d{2}(?::\d{2})?z?)?$")
_CONTENTS_TERM = re.compile(r"^(has|only):(.*)$", re.IGNORECASE | re.DOTALL)
_CONTENTS_PREFIX = re.compile(r"(?:has|only):-?", re.IGNORECASE)
_FILES_TERM = re.compile(r"^files:(>=|<=|>|<|=)?(\d+)$")
_PATTERN_CHARS = re.compile(r"[*?\[]")

KIND_WORD = "word"
KIND_PHRASE = "phrase"
KIND_PATTERN = "pattern"
KIND_REGEX = "regex"
KIND_TYPE = "type"
KIND_SHOW = "show"
KIND_SIZE = "size"
KIND_DATE = "date"
KIND_STORAGE = "storage"
KIND_FOLDER = "folder"
KIND_HAS = "has"
KIND_ONLY = "only"
KIND_FILES = "files"
KIND_PROBLEM = "problem"

EITHER_KINDS = (KIND_TYPE, KIND_STORAGE)
CONTENTS_KINDS = (KIND_HAS, KIND_ONLY)
FILE_KINDS = (KIND_WORD, KIND_PHRASE, KIND_PATTERN, KIND_REGEX, KIND_TYPE, KIND_SIZE, KIND_DATE, KIND_STORAGE)


class Searched(Protocol):
    """
    What a search looks at in an entry: the browser's BrowsedEntry has all of it. A folder has a size, a date and a
    number of files only once what it holds was read (folder_contents.py).
    """

    kind: str
    name: str
    key: str
    size: int | None
    modified: Any
    storage_class: str
    archived: bool
    types: list[str]
    files: int | None


@dataclass
class QueryTerm:
    """
    One term of a search: what kind it is (KIND_*), its value as matched (lowercased words, a type, a storage class,
    bytes, a moment, a number of files, or for has: and only: the QueryTerm a folder's files are held to), how it
    compares ('>', '>=', '<', '<=' for sizes and dates, '=' too for files), whether '-' leaves out what it finds, and
    for a problem, what's wrong.
    """

    raw: str
    kind: str
    value: Any = None
    compare: str = ""
    negated: bool = False
    problem: str = ""


@dataclass
class NameQuery:
    """
    A whole search: its terms, met by an entry when each is (types and storage classes asked for: any one of them).
    """

    terms: list[QueryTerm] = field(default_factory=list)

    def __bool__(self) -> bool:
        return any(term.kind != KIND_PROBLEM for term in self.terms)

    @property
    def is_about_folders(self) -> bool:
        """
        Whether it asks for folders by what they hold, which takes reading every file below them: has:, only: or
        files:, or is:folder beside a date, a size, a type or a storage class.
        """
        if any(term.kind in (*CONTENTS_KINDS, KIND_FILES) for term in self.terms):
            return True
        wants_folders = any(term.kind == KIND_SHOW and (term.value == "folder") != term.negated for term in self.terms)
        return wants_folders and any(term.kind in (KIND_DATE, KIND_SIZE) or _is_either(term) for term in self.terms)

    def held_terms(self) -> list[QueryTerm]:
        """
        What a search about folders asks of one file they hold: its has: terms, and its types and storage classes,
        which no folder has itself (`is:folder .csv` is `has:.csv`).
        """
        held = [term.value for term in self.terms if term.kind == KIND_HAS and not term.negated]
        return held + [term for term in self.terms if _is_either(term)]

    def matches(self, entry: Searched) -> bool:
        """
        Whether the entry meets every term of the search. In a search about folders, what their files must be
        (held_terms, only:) is judged as the files are read (folder_contents.py), not here.
        """
        if not self.is_about_folders:
            for kind in EITHER_KINDS:
                wanted = [term for term in self.terms if term.kind == kind and not term.negated]
                if wanted and not any(_holds(term, entry) for term in wanted):
                    return False
        for term in self.terms:
            if _is_either(term) or term.kind in (*CONTENTS_KINDS, KIND_PROBLEM):
                continue
            if _holds(term, entry) == term.negated:
                return False
        return True


def _is_either(term: QueryTerm) -> bool:
    """
    A type or storage class asked for, any one of which will do.
    """
    return term.kind in EITHER_KINDS and not term.negated


def split_terms(text: str) -> list[str]:
    """
    'report "q3 sales" /a b/ .csv' -> ['report', '"q3 sales"', '/a b/', '.csv']: spaces and commas separate terms,
    except inside a quoted phrase or a regular expression between slashes (each may have '-', has: or only: before it).
    """
    tokens: list[str] = []
    position, length = 0, len(text)
    while position < length:
        if text[position] in SEPARATORS:
            position += 1
            continue
        start = position
        body = position + 1 if text[position] == "-" and position + 1 < length else position
        end = _token_end(text, body)
        tokens.append(text[start:end])
        position = end
    return tokens


def _token_end(text: str, body: int) -> int:
    """
    Where the term whose body starts at `body` ends: after its closing quote, after the slash that closes a regular
    expression (one followed by a separator or the end), else at the next separator.
    """
    length = len(text)
    prefix = _CONTENTS_PREFIX.match(text, body)
    if prefix:
        body = prefix.end()
    if body == length:
        return length
    if text[body] == '"':
        closing = text.find('"', body + 1)
        return length if closing < 0 else closing + 1
    if text[body] == "/":
        position = body + 1
        while position < length:
            is_closing = text[position] == "/" and text[position - 1] != "\\"
            if is_closing and (position + 1 == length or text[position + 1] in SEPARATORS):
                return position + 1
            position += 1
    position = body
    while position < length and text[position] not in SEPARATORS:
        position += 1
    return position


def _type_of(word: str) -> str:
    found = _TYPE_WORD.match(word)
    kind = found.group(1) if found else ""
    return SAME_TYPE.get(kind, kind)


def _moment(value: str, now: datetime) -> datetime | None:
    """
    '7d' -> 7 days before now, '2026-01-01' -> that day's start (UTC), '2026-01-01t14:00' -> that time (UTC), 'today' /
    'yesterday' -> its start; else None.
    """
    duration = _DURATION.match(value)
    if duration:
        return now - timedelta(seconds=float(duration.group(1)) * UNIT_SECONDS[duration.group(2)])
    if value in DAYS_BACK:
        day = (now - timedelta(days=DAYS_BACK[value])).date()
        return datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
    if _DAY.match(value):
        try:
            return datetime.fromisoformat(value.upper()).replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def _date_compare(prefix: str, value: str) -> str:
    """
    How a date term compares an entry's time with its moment: newer and after keep what changed since (>=), older and
    before what changed earlier (<); changed:<7d is newer, changed:>7d older, and with a date the other way round.
    """
    if prefix in ("newer", "after", "since"):
        return ">="
    if prefix in ("older", "before"):
        return "<"
    is_age = bool(_DURATION.match(value.lstrip("<>")))
    is_less = value.startswith("<")
    return ">=" if is_less == is_age else "<"


def _date_term(raw: str, negated: bool, body: str, now: datetime) -> QueryTerm | None:
    found = _DATE_TERM.match(body)
    if not found:
        return None
    prefix, value = found.groups()
    compare = _date_compare(prefix, value)
    moment = _moment(value.lstrip("<>="), now)
    if moment is None:
        return QueryTerm(raw, KIND_PROBLEM, problem=f"'{value}' isn't a time: try 7d, 12h or 2026-01-01")
    return QueryTerm(raw, KIND_DATE, moment, compare, negated)


def _regex_term(raw: str, negated: bool, body: str) -> QueryTerm:
    try:
        return QueryTerm(raw, KIND_REGEX, re.compile(body[1:-1], re.IGNORECASE), negated=negated)
    except re.error as exc:
        return QueryTerm(raw, KIND_PROBLEM, problem=f"not a regular expression: {exc}")


def _contents_term(raw: str, negated: bool, body: str, now: datetime) -> QueryTerm | None:
    """
    has:... and only:..., each holding the term a folder's files are held to; None for anything else.
    """
    found = _CONTENTS_TERM.match(body)
    if not found:
        return None
    kind = found.group(1).lower()
    held = read_term(found.group(2), now) if found.group(2) else None
    if held is not None and held.kind == KIND_PROBLEM:
        return QueryTerm(raw, KIND_PROBLEM, problem=held.problem)
    if held is None or held.kind not in FILE_KINDS:
        return QueryTerm(raw, KIND_PROBLEM, problem=f"{kind}: takes a term about files: {kind}:.csv or {kind}:newer:4h")
    return QueryTerm(raw, kind, held, negated=negated)


def _files_term(raw: str, negated: bool, lower: str) -> QueryTerm | None:
    if not lower.startswith("files:"):
        return None
    found = _FILES_TERM.match(lower)
    if not found:
        return QueryTerm(raw, KIND_PROBLEM, problem="files: takes a number: files:>100 or files:0")
    return QueryTerm(raw, KIND_FILES, int(found.group(2)), found.group(1) or "=", negated)


def _named_term(raw: str, negated: bool, body: str) -> QueryTerm | None:
    """
    is:..., class:..., in:... and file types; None for anything else.
    """
    lower = body.lower()
    if lower.startswith("is:"):
        word = lower[3:]
        if word in FILE_WORDS or word in FOLDER_WORDS:
            return QueryTerm(raw, KIND_SHOW, "file" if word in FILE_WORDS else "folder", negated=negated)
        if word in ARCHIVED_WORDS:
            return QueryTerm(raw, KIND_STORAGE, "archived", negated=negated)
        return QueryTerm(raw, KIND_PROBLEM, problem="is: takes file, folder or archived")
    if lower.startswith(("class:", "storage:")):
        wanted = lower.split(":", 1)[1].replace("-", "_").upper()
        return QueryTerm(raw, KIND_STORAGE, STORAGE_ALIASES.get(wanted.lower(), wanted), negated=negated)
    if lower.startswith(("in:", "path:")):
        return QueryTerm(raw, KIND_FOLDER, lower.split(":", 1)[1], negated=negated)
    kind = _type_of(lower)
    return QueryTerm(raw, KIND_TYPE, kind, negated=negated) if kind else None


def read_term(raw: str, now: datetime) -> QueryTerm | None:
    """
    One term as typed -> what it asks for (see the module's docstring); None for a lone '-' or empty quotes.
    """
    negated = raw.startswith("-") and len(raw) > 1
    body = raw[1:] if negated else raw
    if body.startswith('"'):
        phrase = body.strip('"').lower()
        return QueryTerm(raw, KIND_PHRASE, phrase, negated=negated) if phrase else None
    if len(body) > 2 and body.startswith("/") and body.endswith("/"):
        return _regex_term(raw, negated, body)
    lower = body.lower()
    about_contents = _contents_term(raw, negated, body, now) or _files_term(raw, negated, lower)
    if about_contents:
        return about_contents
    size = _SIZE.match(lower)
    if size:
        compare, number, unit = size.groups()
        return QueryTerm(raw, KIND_SIZE, float(number) * UNIT_BYTES[unit], compare, negated)
    named = _named_term(raw, negated, body) or _date_term(raw, negated, lower, now)
    if named:
        return named
    if _PATTERN_CHARS.search(lower):
        return QueryTerm(raw, KIND_PATTERN, lower, negated=negated)
    return QueryTerm(raw, KIND_WORD, lower, negated=negated) if lower != "-" else None


def parse_name_query(text: str | None, now: datetime | None = None) -> NameQuery:
    """
    A search box's text -> the NameQuery it asks for, its dates counted back from `now` (this moment, UTC).
    """
    moment = now or datetime.now(timezone.utc)
    terms = [read_term(raw, moment) for raw in split_terms(text or "")]
    return NameQuery([term for term in terms if term is not None])


def _compared(left: float, compare: str, right: float) -> bool:
    if compare == ">":
        return left > right
    if compare == ">=":
        return left >= right
    if compare == "<":
        return left < right
    return left == right if compare == "=" else left <= right


def _modified(entry: Searched) -> datetime | None:
    value = entry.modified
    if value is None or isinstance(value, datetime):
        return value
    return datetime.fromisoformat(str(value).replace("Z", "+00:00"))


def _folder_of(key: str) -> str:
    """
    'raw/2026/a.csv' -> 'raw/2026/', 'raw/2026/' -> 'raw/', 'a.csv' -> ''.
    """
    bare = key.rstrip("/")
    return bare.rsplit("/", 1)[0] + "/" if "/" in bare else ""


def _has_text(term: QueryTerm, entry: Searched) -> bool:
    return term.value in entry.name.lower()


def _fits_pattern(term: QueryTerm, entry: Searched) -> bool:
    return fnmatch.fnmatchcase(entry.name.lower(), term.value)


def _fits_regex(term: QueryTerm, entry: Searched) -> bool:
    return term.value.search(entry.name) is not None


def _is_type(term: QueryTerm, entry: Searched) -> bool:
    return entry.kind == "file" and term.value in entry.types


def _is_shown(term: QueryTerm, entry: Searched) -> bool:
    return (entry.kind == "file") == (term.value == "file")


def _is_sized(term: QueryTerm, entry: Searched) -> bool:
    return entry.size is not None and _compared(entry.size, term.compare, term.value)


def _is_dated(term: QueryTerm, entry: Searched) -> bool:
    modified = _modified(entry)
    return modified is not None and _compared(modified.timestamp(), term.compare, term.value.timestamp())


def _is_stored(term: QueryTerm, entry: Searched) -> bool:
    if entry.kind != "file":
        return False
    if term.value == "archived":
        return entry.archived
    return (entry.storage_class or "STANDARD").upper() == term.value


def _is_in_folder(term: QueryTerm, entry: Searched) -> bool:
    return term.value in _folder_of(entry.key).lower()


def _holds_files(term: QueryTerm, entry: Searched) -> bool:
    return entry.files is not None and _compared(entry.files, term.compare, term.value)


_MATCHERS = {
    KIND_WORD: _has_text,
    KIND_PHRASE: _has_text,
    KIND_PATTERN: _fits_pattern,
    KIND_REGEX: _fits_regex,
    KIND_TYPE: _is_type,
    KIND_SHOW: _is_shown,
    KIND_SIZE: _is_sized,
    KIND_DATE: _is_dated,
    KIND_STORAGE: _is_stored,
    KIND_FOLDER: _is_in_folder,
    KIND_FILES: _holds_files,
}


def _holds(term: QueryTerm, entry: Searched) -> bool:
    """
    Whether one term finds the entry, '-' aside.
    """
    return _MATCHERS[term.kind](term, entry)
