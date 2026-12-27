"""
The rows a file is made from, found in data that was read: a tool's result, an S3 file's contents or what the user
pasted. parse_text() reads CSV, TSV, JSON and JSON Lines, find_table() finds the list of rows in the data, and
join_tables() puts the rows of several alike results under each other. All pure.

Values are kept exactly as the source has them. Text that can't be placed for certain (a CSV line with more cells than
the header) is a ValueError that says where, never a guess, and a JSON number a float would round is kept as its text.
"""

from __future__ import annotations

import csv
import io
import json
import math
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, time
from decimal import Decimal, InvalidOperation
from typing import Any, Iterable

from ..._kit.fmt import _plural

VALUE_COLUMN = "value"
MOST_CELL_CHARACTERS = 25 * 1024 * 1024
_SEPARATORS = {"csv": ",", "tsv": "\t", "psv": "|"}
_SNIFFED = ",\t;|"
_SNIFFED_LINES = 20
_SEARCH_DEPTH = 4
_NAMED_LISTS = 8
_NAMED_COLUMNS = 8
_MIN_PASTED_LINES = 2
_JSON_START = re.compile(r"\{\s*[\"'}]|\[\s*\{")
_BETWEEN_VALUES = re.compile(r"[\s,]*")
_SEVERAL_PASTED = ("The message holds several pieces of data, so which one is meant can't be told: ask for the one to use "
                   "between ``` marks")
_YEAR = re.compile(r"(?:19|20)\d\d")
_MARKDOWN_RULE = re.compile(r"\|(?:\s*:?-+:?\s*\|)+")
_FENCED = re.compile(r"```[\w-]*\n(.*?)```", re.S)


@dataclass
class SourceTable:
    """
    Rows to make a file from.

        rows        each row as the source holds it (a row's own values may be nested)
        around      for each row, the single values beside its list in the source (a result's function, region, ...),
                    which a column can name too
        origin      where it's from, in words: 'check [2], its failed list'
        notes       what to know about how it was read (no header line, a sheet, ...)
        partial     why it holds only a part of what there is, or ''
        is_text     whether every value is text because the source has no types (CSV)
    """

    rows: list[dict[str, Any]]
    around: list[dict[str, Any]]
    origin: str
    notes: list[str] = field(default_factory=list)
    partial: str = ""
    is_text: bool = False

    def cells(self) -> list[dict[str, Any]]:
        """
        Each row flat: a nested value under its dotted name ('usage.max_mb'), a list as it is.
        """
        return [flat_row(row) for row in self.rows]


def columns_of(cells: Iterable[dict[str, Any]]) -> list[str]:
    """
    Every column the flat rows have, in the order they first show.
    """
    return list(dict.fromkeys(name for row in cells for name in row))


def flat_row(row: dict[str, Any], prefix: str = "") -> dict[str, Any]:
    """
    {'name': 'etl', 'usage': {'mb': 3}} -> {'name': 'etl', 'usage.mb': 3}. ValueError when two values would share a name.
    """
    flat: dict[str, Any] = {}
    for key, value in row.items():
        name = f"{prefix}{key}"
        nested = flat_row(value, f"{name}.") if isinstance(value, dict) and value else {name: value}
        shared = flat.keys() & nested.keys()
        if shared:
            raise ValueError(f"Two values of a row are both named {sorted(shared)[0]!r}, so neither can be placed")
        flat.update(nested)
    return flat


def plain_value(value: Any) -> Any:
    """
    A value as JSON can hold it, without losing any of it: times as ISO text, decimals as their digits, a missing number
    (NaN) as None. ValueError for bytes that aren't text.
    """
    if isinstance(value, dict):
        return {str(key): plain_value(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [plain_value(item) for item in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None if math.isnan(value) else str(value)
    if value is None or isinstance(value, (str, bool, int, float)):
        return value
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, bytes):
        try:
            return value.decode("utf-8")
        except UnicodeDecodeError:
            raise ValueError("It holds binary values, which a text file can't keep: leave that column out") from None
    return str(value)


def _exact_float(text: str) -> float | str:
    """
    A JSON number with a fraction as a float when that keeps every digit, else as its text.
    """
    number = float(text)
    try:
        is_exact = Decimal(repr(number)) == Decimal(text)
    except InvalidOperation:
        is_exact = False
    return number if is_exact else text


def _no_repeats(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    """
    A JSON object, refused when it names a key twice: Python would silently keep only the last value.
    """
    repeated = [name for name, count in Counter(name for name, _ in pairs).items() if count > 1]
    if repeated:
        raise ValueError(f"A JSON object in it has {repeated[0]!r} twice, so which value is meant can't be told")
    return dict(pairs)


_DECODER = json.JSONDecoder(parse_float=_exact_float, object_pairs_hook=_no_repeats)


def _json_lines(text: str) -> list[Any]:
    """
    JSON Lines as a list of its lines' values. ValueError names the first line that isn't JSON.
    """
    values = []
    for number, line in enumerate(text.split("\n"), 1):
        if not line.strip():
            continue
        try:
            values.append(_DECODER.decode(line))
        except json.JSONDecodeError:
            raise ValueError(f"Line {number} isn't JSON, so the file can't be read whole") from None
    return values


def _separator(text: str, usual: str) -> str:
    """
    What parts a line's cells: the usual one for the file's kind, unless its first line hasn't got it and has another.
    """
    first = next((line for line in text.split("\n")[:_SNIFFED_LINES] if line.strip()), "")
    if usual in first:
        return usual
    counts = {mark: first.count(mark) for mark in _SNIFFED}
    best = max(counts, key=lambda mark: counts[mark])
    return best if counts[best] else usual


def _reads_as_number(text: str) -> bool:
    try:
        return math.isfinite(float(text))
    except ValueError:
        return False


def _is_header(line: list[str]) -> bool:
    """
    Whether a CSV's first line names its columns: it holds no numbers, or only years (region,2025,2026).
    """
    return all(_YEAR.fullmatch(cell.strip()) for cell in line if _reads_as_number(cell))


def _column_names(line: list[str]) -> list[str]:
    """
    The columns' names from a header line: an empty one is numbered, and a repeated one gets its place.
    """
    names: list[str] = []
    for place, cell in enumerate(line, 1):
        name = cell.strip() or f"column {place}"
        names.append(f"{name} ({place})" if name in names else name)
    return names


def _csv_lines(text: str, separator: str) -> list[tuple[int, list[str]]]:
    """
    Each line of CSV text that isn't blank, as (where it ends, its cells). ValueError when one can't be read.
    """
    csv.field_size_limit(max(csv.field_size_limit(), MOST_CELL_CHARACTERS))
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=separator, strict=True)
    try:
        return [(reader.line_num, line) for line in reader if line]
    except csv.Error as exc:
        raise ValueError(f"Line {reader.line_num} can't be read as a table ({exc})") from None


def _text_table(text: str, separator: str) -> tuple[list[dict[str, str]], list[str]]:
    """
    (rows, notes) of CSV text. A line with more cells than the header is a ValueError; one with fewer leaves the rest
    empty, and says so.
    """
    lines = _csv_lines(text, separator)
    if not lines:
        return [], []
    first, notes = lines[0][1], []
    if _is_header(first):
        names, body = _column_names(first), lines[1:]
        if names != [cell.strip() for cell in first]:
            notes.append("Some columns had no name of their own: they got their place in the line.")
    else:
        names, body = [f"column {place}" for place in range(1, len(first) + 1)], lines
        notes.append("Its first line holds numbers, so it was read as data: the columns are numbered.")
    rows = []
    for number, line in body:
        if len(line) > len(names):
            raise ValueError(f"Line {number} has {len(line)} cells and the first line has {len(names)}, so which "
                             "column each belongs to can't be told")
        rows.append(dict(zip(names, line + [""] * (len(names) - len(line)))))
    short = sum(1 for _, line in body if len(line) < len(names))
    if short:
        notes.append(f"{_plural(short, 'line')} had fewer cells than the first: the missing ones are empty.")
    return rows, notes


def parse_text(text: str, kind: str) -> tuple[Any, list[str]]:
    """
    (the data, what to know about how it was read) from a text file's contents: 'json', 'jsonl', 'csv', 'tsv' or 'psv'.
    CSV values stay text. ValueError when it can't be read whole.
    """
    text = text.removeprefix("\ufeff")
    if kind == "jsonl":
        return _json_lines(text), []
    if kind == "json":
        try:
            return _DECODER.decode(text.strip()), []
        except json.JSONDecodeError as exc:
            if exc.msg == "Extra data":
                return _json_lines(text), []
            raise ValueError(f"It isn't valid JSON (line {exc.lineno}: {exc.msg})") from None
    if kind not in _SEPARATORS:
        raise ValueError(f"{kind or 'That'} can't be read as a table: csv, tsv, psv, json and jsonl can")
    return _text_table(text, _separator(text, _SEPARATORS[kind]))


def _pasted_json(text: str) -> Any:
    """
    The JSON written in a message: its object or list of objects, with the ones right after it (JSON Lines) as one list;
    None when it has none. ValueError when it can't be read, or there's more of it further on, so none is left out
    without a word.
    """
    opening = _JSON_START.search(text)
    if opening is None:
        return None
    values, place = [], opening.start()
    while place < len(text) and text[place] in "{[":
        try:
            value, place = _DECODER.raw_decode(text, place)
        except json.JSONDecodeError as exc:
            raise ValueError(f"The JSON in the message isn't valid (line {exc.lineno}: {exc.msg})") from None
        values.append(value)
        place = _BETWEEN_VALUES.match(text, place).end()
    if _JSON_START.search(text, place):
        raise ValueError(_SEVERAL_PASTED)
    return values if len(values) > 1 else values[0]


def _table_blocks(text: str, separator: str) -> list[list[str]]:
    """
    The runs of lines holding `separator`, two lines at least. A blank line or one ending in ':' (what introduces the
    table) ends a run.
    """
    blocks: list[list[str]] = [[]]
    for line in text.splitlines():
        if separator in line and not line.rstrip().endswith(":"):
            blocks[-1].append(line)
        elif blocks[-1]:
            blocks.append([])
    return [block for block in blocks if len(block) >= _MIN_PASTED_LINES]


def _without_borders(table: str) -> str:
    """
    A markdown table's text as plain cells between |: its outer bars, the padding and the |---|---| line taken out. Any
    other table as it was.
    """
    lines = [line.strip() for line in table.splitlines() if line.strip()]
    if not all(line.startswith("|") and line.endswith("|") and len(line) > 1 for line in lines):
        return table
    return "\n".join("|".join(cell.strip() for cell in line[1:-1].split("|")) for line in lines
                     if not _MARKDOWN_RULE.fullmatch(line))


def _pasted_lines(text: str) -> str:
    """
    The table written in a message, by the separator that gives the longest one; '' when there's none. ValueError when
    it holds several, so none is left out without a word.
    """
    by_separator = [_table_blocks(text, separator) for separator in _SNIFFED]
    blocks = max(by_separator, key=lambda found: sum(map(len, found)))
    if len(blocks) > 1:
        raise ValueError(_SEVERAL_PASTED)
    return "\n".join(blocks[0]) if blocks else ""


def pasted_data(message: str) -> tuple[Any, list[str], bool] | None:
    """
    (the data, notes, whether it's CSV text) the user pasted in a message: what's between ``` marks when there are
    some, else the JSON or the table in it. None when it holds neither.
    """
    fenced = _FENCED.search(message)
    text = fenced.group(1) if fenced else message
    value = _pasted_json(text)
    if value is not None:
        return value, [], False
    table = text if fenced else _pasted_lines(text)
    if not table.strip():
        return None
    rows, notes = parse_text(_without_borders(table), "csv")
    return (rows, notes, True) if rows else None


@dataclass
class _Found:
    """
    A list of rows inside the data: its path, the list, the single values beside it on the way down, and how many more
    rows than it holds the data counts.
    """

    path: str
    items: list[Any]
    around: dict[str, Any]
    more: int = 0


def _more_than(data: dict[str, Any], name: str) -> int:
    """
    How many more rows than its `name` list holds a dict counts, as the tools write it beside a list they cut short:
    '<name>_more', 'more_<name>' or 'not_listed', or any 'more_...' when it's the only list there.
    """
    is_only_list = sum(1 for value in data.values() if isinstance(value, list)) == 1
    for key, value in data.items():
        is_count = isinstance(value, int) and not isinstance(value, bool) and value > 0
        names_it = key in (f"{name}_more", f"more_{name}", "not_listed")
        if is_count and (names_it or (is_only_list and (key.startswith("more_") or key.endswith("_more")))):
            return value
    return 0


def _beside(value: dict[str, Any], around: dict[str, Any]) -> dict[str, Any]:
    """
    `around` with the single values of `value`, the nearer ones winning.
    """
    return {**around, **{key: item for key, item in value.items() if not isinstance(item, (dict, list))}}


def _lists_in(data: Any, path: str = "", around: dict[str, Any] | None = None, depth: int = 0) -> list[_Found]:
    """
    Every list that isn't empty in the data, by path, without looking inside a list's own rows.
    """
    around = around or {}
    if isinstance(data, list):
        return [_Found(path, data, around)] if data else []
    if not isinstance(data, dict) or depth > _SEARCH_DEPTH:
        return []
    beside = _beside(data, around)
    found = []
    for key, value in data.items():
        inside = _lists_in(value, f"{path}.{key}" if path else str(key), beside, depth + 1)
        if isinstance(value, list) and inside:
            inside[0].more = _more_than(data, str(key))
        found += inside
    return found


def _steps_to(data: Any, path: str, around: dict[str, Any]) -> list[_Found]:
    """
    What the data holds at a path, for each row on the way when the path goes through a list ('functions.causes').
    """
    if not path:
        items = data if isinstance(data, list) else [data]
        return [_Found("", items, around)]
    if isinstance(data, list):
        return [found for item in data for found in _steps_to(item, path, around)]
    if not isinstance(data, dict):
        return []
    beside = _beside(data, around)
    for key, value in data.items():
        if path == key:
            return [_Found("", value if isinstance(value, list) else [value], beside, _more_than(data, key))]
        if path.startswith(f"{key}."):
            return _steps_to(value, path[len(key) + 1:], beside)
    return []


def _is_rows(found: _Found) -> bool:
    return any(isinstance(item, dict) for item in found.items)


def _described(found: list[_Found]) -> str:
    """
    The lists a path can name, each with its size and columns: 'failed (2 rows: name, errors), not_called (1 row)'.
    """
    parts = []
    for each in found[:_NAMED_LISTS]:
        named = columns_of(item for item in each.items if isinstance(item, dict))
        columns = f": {', '.join(named[:_NAMED_COLUMNS])}" if named else ""
        parts.append(f"{each.path or 'the whole of it'} ({_plural(len(each.items), 'row')}{columns})")
    return ", ".join(parts)


def _pick(data: Any, path: str) -> list[_Found]:
    """
    The rows a path names, or without one the data's only list of rows (the data itself as one row when it has no
    list of them). ValueError, naming the lists there are, when the path isn't there or there are several.
    """
    lists = _lists_in(data)
    if path:
        found = _steps_to(data, path, {})
        if not found:
            has = f"it has {_described(lists)}" if lists else "it holds no list"
            raise ValueError(f"There's nothing at path={path!r}: {has}")
        return found
    of_rows = [found for found in lists if _is_rows(found)]
    if len(of_rows) > 1:
        raise ValueError(f"It holds several lists: say which with path=. It has {_described(of_rows)}")
    if of_rows:
        return of_rows
    return [_Found("", data if isinstance(data, list) else [data], {})]


def find_table(data: Any, origin: str, *, path: str = "", notes: Iterable[str] = (), partial: str = "",  # noqa: PLR0913
               is_text: bool = False) -> SourceTable:
    """
    The rows at `path` in data that was read ('failed', 'items.lines'; '' for its only list of rows), as a SourceTable.
    A list of single values is one column, 'value'. ValueError, naming what's there, when no one list can be told.
    """
    data = plain_value(data)
    found = _pick(data, path.strip())
    where = path.strip() or found[0].path
    rows, around = [], []
    for each in found:
        rows += [item if isinstance(item, dict) else {VALUE_COLUMN: item} for item in each.items]
        around += [each.around] * len(each.items)
    more = sum(each.more for each in found)
    if more and not partial:
        partial = f"it lists {len(rows):,} rows and counts {more:,} more"
    return SourceTable(rows, around, f"{origin}, its {where} list" if where else origin, list(notes), partial, is_text)


def join_tables(tables: list[SourceTable]) -> SourceTable:
    """
    The rows of several tables one under the other, for alike results (each function's errors).
    """
    if len(tables) == 1:
        return tables[0]
    return SourceTable(
        rows=[row for table in tables for row in table.rows],
        around=[beside for table in tables for beside in table.around],
        origin=" and ".join(table.origin for table in tables),
        notes=list(dict.fromkeys(note for table in tables for note in table.notes)),
        partial="; ".join(table.partial for table in tables if table.partial),
        is_text=all(table.is_text for table in tables))
