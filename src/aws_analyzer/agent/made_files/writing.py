"""
A file the agent makes, as bytes, and the check that it says what its source says. made_file() writes the rows a recipe
picked, reads the file back as anyone opening it would, and compares every value with the source's row it came from:
a file with one value that differs is a ValueError, never a file. write_files() is save_files()'s writer, the one place
here that touches the disk; the rest is pure.
"""

from __future__ import annotations

import csv
import io
import json
import os
import re
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ..._kit.fmt import _plural, human_size
from ..._kit.text import _clip
from .recipe import Picked, FileRecipe, follow_recipe, number_of, value_text
from .tables import SourceTable, columns_of, flat_row

FILES_FOLDER = "agent-files"
MAX_FILE_BYTES = 25 * 1024 * 1024
FILE_FORMATS = {"csv": "text/csv", "tsv": "text/tab-separated-values", "json": "application/json",
           "jsonl": "application/x-ndjson"}
_DELIMITERS = {"csv": ",", "tsv": "\t"}
_LARGEST_JSON_INTEGER = 2 ** 53
_PREVIEW_ROWS = 5
_PREVIEW_COLUMNS = 8
_PREVIEW_CHARACTERS = 80
_NAME_CHARACTERS = 80
_NOT_IN_NAME = re.compile(r"[^\w. ()-]+")
_FORMULA_STARTS = ("=", "+", "-", "@")


@dataclass
class AgentFile:
    """
    A file the agent made for an answer (save_file).

        name        what it's called: 'failed-functions.csv'
        data        its bytes
        rows        how many rows it holds, of the `source_rows` its source has
        columns     its columns
        source      where its values are from: 'check [2], its failed list'
        refs        the refs of the checks they're from
        steps       what was kept, renamed and sorted, in words
        notes       what to know before using it
        partial     why its source is only a part of what there is, or ''
        is_computed its rows come from code the agent wrote (its Python workspace), so what was compared is the copy, not
                    the numbers the code worked out
        checked     how many values were read back and compared with the source, all of them the same
        preview     its first rows, as text, for a look before downloading
        id          what the server serves it by
    """

    name: str
    data: bytes = field(repr=False)
    rows: int = 0
    source_rows: int = 0
    columns: list[str] = field(default_factory=list)
    source: str = ""
    refs: list[int] = field(default_factory=list)
    steps: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    partial: str = ""
    is_computed: bool = False
    checked: int = 0
    preview: list[list[str]] = field(default_factory=list, repr=False)
    id: str = field(default_factory=lambda: uuid.uuid4().hex)

    @property
    def kind(self) -> str:
        return self.name.rpartition(".")[2].lower()

    @property
    def mime(self) -> str:
        return FILE_FORMATS.get(self.kind, "application/octet-stream")

    @property
    def size(self) -> str:
        return human_size(len(self.data))


def file_name(name: str) -> str:
    """
    The name the model gave a file, safe on any computer: 'reports/Failed: today.csv' -> 'Failed today.csv'. ValueError
    when it doesn't end in one of FILE_FORMATS.
    """
    last = str(name or "").replace("\\", "/").rpartition("/")[2]
    stem, _, ending = last.rpartition(".")
    if ending.lower() not in FILE_FORMATS:
        endings = ", ".join("." + kind for kind in FILE_FORMATS)
        raise ValueError(f"name={name!r} must end in {endings}: that's the format it's written in")
    clean = " ".join(_NOT_IN_NAME.sub(" ", stem).split()).strip(". ")[:_NAME_CHARACTERS].strip()
    return f"{clean or 'data'}.{ending.lower()}"


def _as_number(text: str) -> int | float | None:
    """
    CSV text as the number it is, when writing that number gives the same text back: '42' and '3.5', but not '007',
    '1.50' or an ID too long for a JSON reader to keep.
    """
    for convert in (int, float):
        try:
            number = convert(text)
        except ValueError:
            continue
        is_kept = str(number) == text and abs(number) < _LARGEST_JSON_INTEGER
        return number if is_kept else None
    return None


def _with_numbers(rows: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[str]]:
    """
    (CSV's rows with the columns of numbers as numbers and their empty cells as null, those columns). A column becomes
    numbers only when every value in it is one and none would change; an ID column with one '007' stays text.
    """
    numeric = []
    for name in columns_of(rows):
        filled = [row[name] for row in rows if row.get(name)]
        if filled and all(isinstance(text, str) and _as_number(text) is not None for text in filled):
            numeric.append(name)
    typed = [{name: (_as_number(value) if value else None) if name in numeric else value
              for name, value in row.items()} for row in rows]
    return typed, numeric


def _delimited_text(rows: list[dict[str, Any]], names: list[str], delimiter: str) -> str:
    out = io.StringIO(newline="")
    writer = csv.writer(out, delimiter=delimiter, lineterminator="\n")
    writer.writerow(names)
    writer.writerows([value_text(row.get(name)) for name in names] for row in rows)
    return out.getvalue()


def _type_notes(rows: list[dict[str, Any]], numeric: list[str]) -> list[str]:
    """
    How CSV's text became JSON's types: the columns written as numbers, and the ones of numbers left as text because
    writing one as a number would drop digits (1.50, a version 1.10).
    """
    as_text = [name for name in columns_of(rows) if name not in numeric and (
        filled := [row[name] for row in rows if row.get(name)]) and all(number_of(text) is not None for text in filled)]
    said = [f"Numbers in {', '.join(numeric)} are written as numbers; everything else is text, as it was."
            ] if numeric else []
    if as_text:
        said.append(f"{', '.join(as_text)} stayed text, since writing it as a number would drop digits (1.50 -> 1.5).")
    return said


def _written(rows: list[dict[str, Any]], names: list[str], kind: str) -> bytes:
    """
    The rows as a file of this kind.
    """
    if kind in _DELIMITERS:
        text = _delimited_text(rows, names, _DELIMITERS[kind])
    elif kind == "json":
        text = json.dumps(rows, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    else:
        text = "".join(json.dumps(row, ensure_ascii=False, allow_nan=False) + "\n" for row in rows)
    return text.encode("utf-8")


def _read_back(data: bytes, kind: str) -> list[dict[str, Any]]:
    """
    The rows a file holds, read from its bytes as any reader would.
    """
    text = data.decode("utf-8")
    if kind == "json":
        return json.loads(text)
    if kind == "jsonl":
        return [json.loads(line) for line in text.split("\n") if line]
    names, *lines = csv.reader(io.StringIO(text, newline=""), delimiter=_DELIMITERS[kind], strict=True)
    return [dict(zip(names, line, strict=True)) for line in lines]


def _source_cells(table: SourceTable, picked: Picked, place: int) -> dict[str, Any]:
    """
    What a row of the file must hold, looked up again in the source rather than taken from the rows that were written:
    each of its columns' values in the source's row at `place`.
    """
    source = flat_row(table.rows[place])
    if not picked.names:
        return source
    return {new: source[old] if old in source else table.around[place].get(old) for new, old in picked.picks.items()}


def _is_same(held: Any, meant: Any, *, is_text: bool) -> bool:
    """
    Whether a value read back from the file is the source's. Text formats, and CSV's text turned into JSON numbers, are
    compared as text; otherwise the value and its type must match (1 isn't true).
    """
    if is_text:
        return value_text(held) == value_text(meant)
    return held == meant and isinstance(held, bool) == isinstance(meant, bool)


def check_file(data: bytes, kind: str, table: SourceTable, picked: Picked) -> int:
    """
    Reads the file back and compares each value with the source's row it came from. How many it compared; ValueError at
    the first difference, or when it holds another number of rows or columns.
    """
    held = _read_back(data, kind)
    if len(held) != len(picked.places):
        raise ValueError(f"The file wasn't made: it holds {_plural(len(held), 'row')}, not the {len(picked.places):,} picked")
    is_text = kind in _DELIMITERS or table.is_text
    compared = 0
    for number, (row, place) in enumerate(zip(held, picked.places), 1):
        cells, meant = flat_row(row), _source_cells(table, picked, place)
        if cells.keys() != meant.keys():
            raise ValueError(f"The file wasn't made: row {number:,} hasn't got the source's columns")
        for name, value in meant.items():
            if not _is_same(cells[name], value, is_text=is_text):
                raise ValueError(f"The file wasn't made: {name} in row {number:,} isn't what the source holds")
        compared += len(meant)
    return compared


def _formula_note(rows: list[dict[str, Any]], kind: str) -> list[str]:
    """
    A warning about text cells a spreadsheet would run as a formula: the data may hold what anyone wrote.
    """
    if kind not in _DELIMITERS:
        return []
    count = sum(1 for row in rows for value in row.values() if isinstance(value, str)
                and value.startswith(_FORMULA_STARTS) and _as_number(value) is None and value != "-")
    if not count:
        return []
    said = "One cell starts" if count == 1 else f"{count:,} cells start"
    return [f"{said} with =, +, - or @, which a spreadsheet can run as a formula: import those columns as text."]


def _preview(rows: list[dict[str, Any]], names: list[str]) -> list[list[str]]:
    shown = names[:_PREVIEW_COLUMNS]
    return [[_clip(value_text(row.get(name)), _PREVIEW_CHARACTERS) for name in shown] for row in rows[:_PREVIEW_ROWS]]


def made_file(name: str, table: SourceTable, recipe: FileRecipe) -> AgentFile:
    """
    The file `name` (its ending says the format) with the part of the table the recipe picks, checked value by value
    against the table. ValueError when no row is left, it would be too big, or a value isn't what the source holds.
    """
    name = file_name(name)
    kind = name.rpartition(".")[2]
    picked = follow_recipe(table, recipe, is_flat=kind in _DELIMITERS)
    if not picked.rows:
        why = f" after it {'; '.join(picked.steps)}" if picked.steps else ""
        raise ValueError(f"No file was made: there are no rows to put in it{why} ({table.origin})")
    rows, notes = picked.rows, [*table.notes, *picked.notes]
    if table.is_text and kind not in _DELIMITERS:
        rows, numeric = _with_numbers(rows)
        notes += _type_notes(rows, numeric)
    names = picked.names or columns_of(flat_row(row) for row in rows)
    data = _written(rows, names, kind)
    if len(data) > MAX_FILE_BYTES:
        raise ValueError(f"The file would be {human_size(len(data))}, more than the {human_size(MAX_FILE_BYTES)} one may "
                         "be: keep fewer columns or rows (columns=, where=, limit=)")
    checked = check_file(data, kind, table, picked)
    flat = rows if picked.names else [flat_row(row) for row in rows]
    return AgentFile(name, data, rows=len(rows), source_rows=len(table.rows), columns=names, source=table.origin,
                     steps=picked.steps, notes=notes + _formula_note(rows, kind), partial=table.partial, checked=checked,
                     preview=_preview(flat, names))


def _free_name(name: str, taken: set[str]) -> str:
    """
    `name`, or with a number when it's taken: 'errors.csv', 'errors-2.csv'.
    """
    stem, _, ending = name.rpartition(".")
    free, number = name, 1
    while free.lower() in taken:
        number += 1
        free = f"{stem}-{number}.{ending}"
    return free


def write_files(files: list[AgentFile], folder: str | os.PathLike) -> list[Path]:
    """
    Writes each file into `folder` (made when it isn't there) and returns their paths. A name that's taken gets a
    number, so no file is ever replaced; each is written to <name>.part, then renamed.
    """
    target = Path(folder).expanduser()
    target.mkdir(parents=True, exist_ok=True)
    taken = {entry.name.lower() for entry in target.iterdir()}
    written = []
    for file in files:
        path = target / _free_name(file.name, taken)
        taken.add(path.name.lower())
        part = path.with_name(f"{path.name}.part")
        part.write_bytes(file.data)
        os.replace(part, path)
        written.append(path)
    return written
