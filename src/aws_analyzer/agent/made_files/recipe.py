"""
What a file keeps of its source: which columns (and what they're called in the file), which rows, in what order. The
model writes the recipe as words ('failed calls = errors', 'errors > 10'); follow_recipe() runs it, so the model picks
values but never writes one. All pure.
"""

from __future__ import annotations

import difflib
import json
import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Any

from ..._kit.fmt import _plural
from .tables import SourceTable, columns_of

_CONDITION = re.compile(r"^\s*(.+?)\s*(!=|>=|<=|==|=|>|<|\bcontains\b)\s*(.*?)\s*$", re.S)
_DATE = re.compile(r"\d{4}-\d\d-\d\d")
_LEADING_ZEROS = re.compile(r"[-+]?0\d")
_COLUMNS_NAMED = 30


@dataclass(frozen=True)
class FileRecipe:
    """
    Which part of the source a file holds: `columns` as 'name' or 'new name = name' (none: all of them), `where`
    conditions a row must all meet ('errors > 10'), the column it's sorted by, and the most rows it takes (0: all).
    """

    columns: tuple[str, ...] = ()
    where: tuple[str, ...] = ()
    sort_by: str = ""
    descending: bool = False
    limit: int = 0


@dataclass
class Picked:
    """
    The rows a recipe picked: `rows` as the file holds them, `names` the file's columns ([] when each row is kept as
    it was, nested values and all), `places` each row's place in the source, `picks` the source's column behind each
    name, and `steps` what was done, in words.
    """

    rows: list[dict[str, Any]]
    names: list[str]
    places: list[int]
    picks: dict[str, str]
    steps: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


def value_text(value: Any) -> str:
    """
    A value as a CSV cell holds it: nothing for None, true / false, a list or object as JSON, else its own text.
    """
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False)
    return str(value)


def number_of(value: Any) -> Decimal | None:
    """
    A value as a number, every digit kept: a number, or text that is one ('42'). None for anything else, and for text
    with leading zeros ('007'), which is an ID.
    """
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    text = str(value).strip()
    if _LEADING_ZEROS.match(text):
        return None
    try:
        number = Decimal(text)
    except InvalidOperation:
        return None
    return number if number.is_finite() else None


def _no_column(name: str, known: list[str]) -> ValueError:
    """
    What to say about a column that isn't there: the closest name, and the ones there are.
    """
    close = difflib.get_close_matches(name, known, n=1)
    hint = f" Did you mean {close[0]!r}?" if close else ""
    more = f" and {len(known) - _COLUMNS_NAMED} more" if len(known) > _COLUMNS_NAMED else ""
    return ValueError(f"The data has no {name!r} column.{hint} It has: {', '.join(known[:_COLUMNS_NAMED])}{more}. "
                      "A file holds only values that were read, so a column can't be written by hand.")


def _column_picks(columns: tuple[str, ...], known: list[str]) -> dict[str, str]:
    """
    The file's columns -> the source's, from 'name' or 'new name = name'. ValueError for one the source hasn't got, or
    a name used twice.
    """
    picks: dict[str, str] = {}
    for column in columns:
        new, equals, old = column.partition("=")
        new, old = new.strip(), old.strip()
        if column.strip() in known or not equals:
            new = old = column.strip()
        if old not in known:
            raise _no_column(old, known)
        if not new or new in picks:
            raise ValueError(f"Two columns would be named {new!r}: give each its own name ('new name = {old}')")
        picks[new] = old
    return picks


def _compared(value: Any, operator: str, wanted: str) -> bool | None:
    """
    Whether a value meets a condition; None when the two can't be compared (a word with '>').
    """
    text = value_text(value)
    if operator == "contains":
        return wanted.casefold() in text.casefold()
    left, right = number_of(value), number_of(wanted)
    is_same = left == right if left is not None and right is not None else text == wanted
    if operator in ("=", "==", "!="):
        return is_same if operator != "!=" else not is_same
    if left is None or right is None:
        if not (_DATE.match(text) and _DATE.match(wanted)):
            return None
        left, right = text, wanted
    return {">": left > right, "<": left < right, ">=": left >= right, "<=": left <= right}[operator]


def _meeting(cells: list[dict[str, Any]], places: list[int], condition: str,
             known: list[str]) -> tuple[list[int], list[str]]:
    """
    (the places of the rows that meet a condition, what to know about the ones it couldn't judge). ValueError for a
    condition that can't be read, or that no row can be compared with.
    """
    match = _CONDITION.match(condition)
    if match is None:
        raise ValueError(f"where={condition!r} isn't a condition: write one like 'errors > 10', 'state = Failed' or "
                         "'name contains etl'")
    column, operator, wanted = match.groups()
    if column not in known:
        raise _no_column(column, known)
    wanted = wanted[1:-1] if len(wanted) > 1 and wanted[0] == wanted[-1] and wanted[0] in "'\"" else wanted
    answers = {place: _compared(cells[place].get(column), operator, wanted) for place in places}
    unknown = sum(1 for answer in answers.values() if answer is None)
    if unknown and unknown == len(places):
        raise ValueError(f"where={condition!r} can't be told of any row: {column} and {wanted!r} aren't both numbers "
                         "or both dates like 2026-10-31")
    notes = [f"{_plural(unknown, 'row')} left out because {column} there can't be compared with {wanted}."
             ] if unknown else []
    return [place for place in places if answers[place]], notes


def _sorted(cells: list[dict[str, Any]], places: list[int], column: str, descending: bool) -> list[int]:
    """
    The places by a column's values: numbers by size when every value is one, else as text; rows without a value last.
    """
    filled = [place for place in places if value_text(cells[place].get(column))]
    empty = [place for place in places if not value_text(cells[place].get(column))]
    numbers = {place: number_of(cells[place][column]) for place in filled}
    if all(number is not None for number in numbers.values()):
        return sorted(filled, key=lambda place: numbers[place], reverse=descending) + empty
    return sorted(filled, key=lambda place: value_text(cells[place][column]).casefold(), reverse=descending) + empty


def follow_recipe(table: SourceTable, recipe: FileRecipe, *, is_flat: bool) -> Picked:
    """
    The rows and columns of the table a recipe picks. A column can also name a value beside the list in the source (the
    function whose errors they are). `is_flat` is a file without nesting (CSV): every column is then a flat one; else,
    with no columns named, each row is kept as it was.
    """
    flat = table.cells()
    own = columns_of(flat)
    beside = [name for name in columns_of(table.around) if name not in own]
    known = own + beside
    cells = [{**{name: around[name] for name in beside if name in around}, **row}
             for row, around in zip(flat, table.around)]
    places, steps, notes = list(range(len(cells))), [], []
    for condition in recipe.where:
        places, said = _meeting(cells, places, condition, known)
        steps.append(f"kept the {_plural(len(places), 'row')} where {condition.strip()}")
        notes += said
    if recipe.sort_by:
        if recipe.sort_by not in known:
            raise _no_column(recipe.sort_by, known)
        places = _sorted(cells, places, recipe.sort_by, recipe.descending)
        steps.append(f"sorted by {recipe.sort_by}, {'highest' if recipe.descending else 'lowest'} first")
    if 0 < recipe.limit < len(places):
        steps.append(f"took the first {recipe.limit:,} of those {len(places):,} rows")
        places = places[:recipe.limit]
    if not recipe.columns and not is_flat:
        return Picked([table.rows[place] for place in places], [], places, {}, steps, notes)
    picks = _column_picks(recipe.columns, known) if recipe.columns else {name: name for name in own}
    renamed = [f"{new} is its {old}" for new, old in picks.items() if new != old]
    if renamed:
        steps.append(f"renamed columns: {', '.join(renamed)}")
    rows = [{new: cells[place].get(old) for new, old in picks.items()} for place in places]
    return Picked(rows, list(picks), places, picks, steps, notes)
