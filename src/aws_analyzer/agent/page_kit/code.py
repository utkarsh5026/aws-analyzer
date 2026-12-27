"""
The `code` piece: lines of a file as they are, numbered and in colour, with notes beside them (a click lights the lines
a note is about) and the error a line failed with pinned under it; or, with `changes`, what a suggested change would add
and take out. The lines themselves aren't the model's to write: page_sources.py puts them in the piece's `source` from
what the agent's tools read, and what the model did write (the change) is marked as suggested.
"""

from __future__ import annotations

import ast
import re
import textwrap
from dataclasses import dataclass
from typing import Any

from ..._kit.highlight import _json_source_html, _python_html
from ..._kit.text import _esc
from .reading import PieceError, inline, items_of, needed_text, section, text_of, tone_of

MOST_CODE_LINES = 80
MOST_NOTES = 10
MOST_CODE_CHANGES = 12
LONGEST_LINE = 299
_LINE_RANGE = re.compile(r"^\s*(\d+)(?:\s*[-,–]\s*(\d+))?\s*$")
_NEAR_A_CHANGE = 2
_CUT_LINE = "…"
_HIDDEN = re.compile(r"\[(?:[a-z ]+ )?hidden\]")
_GAP = '<div class="aa-gap">⋯</div>'


@dataclass(frozen=True)
class _DiffLine:
    """
    A line of a changed file: `mark` is '+' for one that's added, '-' for one taken out, ' ' for one that stays;
    `number` is its place in the file as it would be, None for a line taken out.
    """

    mark: str
    text: str
    number: int | None


def line_range(value: Any, what: str) -> tuple[int, int]:
    """
    '13-25' or 22 as (first, last). PieceError for anything else.
    """
    match = None if isinstance(value, bool) else _LINE_RANGE.match(str(value))
    if match is None:
        raise PieceError(f"{what} is a line or a range of the file ('22' or '13-25'), not {value!r}")
    first = int(match[1])
    last = int(match[2] or first)
    if not 1 <= first <= last:
        raise PieceError(f"{what} counts lines from 1, the first before the last, not {value!r}")
    return first, last


def _coloured_whole(code: str, file: str) -> str:
    if file.endswith(".py"):
        return _python_html(code)
    return _json_source_html(code) if file.endswith(".json") else _esc(code)


def coloured_lines(lines: list[str], file: str) -> list[str]:
    """
    Lines of a file as HTML, one each: Python and JSON in colour, anything else plain. A part of a file that doesn't
    read as Python by itself (it starts inside a block) is coloured line by line.
    """
    code = "\n".join(lines)
    whole = _coloured_whole(code, file)
    if whole != _esc(code) or not file.endswith(".py"):
        return whole.split("\n")
    drawn = []
    for line in lines:
        text = line.lstrip()
        drawn.append(line[:len(line) - len(text)] + _python_html(text))
    return drawn


def _source_of(piece: dict[str, Any]) -> tuple[int, list[str]]:
    source = piece.get("source")
    if not isinstance(source, dict) or not isinstance(source.get("lines"), list) or not source["lines"]:
        raise PieceError("code shows lines your tools read: give the 'file' and its 'lines' ('13-25')")
    lines = [str(line) for line in source["lines"]]
    if len(lines) > MOST_CODE_LINES:
        raise PieceError(f"code takes at most {MOST_CODE_LINES} lines, not {len(lines)}: show the ones that matter")
    return int(source.get("start") or 1), lines


def _inside(value: Any, what: str, start: int, count: int) -> tuple[int, int]:
    """
    A range within the lines shown; PieceError when it reaches outside them.
    """
    first, last = line_range(value, what)
    end = start + count - 1
    if first < start or last > end:
        raise PieceError(f"{what} is {value!r}, but the piece shows lines {start}-{end}")
    return first, last


def _lines_title(first: int, last: int) -> str:
    return f"Line {first}" if first == last else f"Lines {first} to {last}"


def _figure(piece: dict[str, Any], note: str, body: str, *, tail: str = "", button: str = "") -> str:
    file = needed_text(piece, "file", "code")
    return (f'<figure class="aa-file"><figcaption><b>{_esc(file)}</b><span>{note}</span>{button}</figcaption>'
            f'<div class="aa-lines" tabindex="0" role="region" aria-label="{_esc(file)}">{body}</div>{tail}</figure>')


def _code_notes(piece: dict[str, Any], start: int, count: int) -> list[tuple[int, int, dict[str, Any]]]:
    if not piece.get("notes"):
        return []
    notes = []
    for note in items_of(piece, "notes", "code", most=MOST_NOTES):
        title = needed_text(note, "title", "Each of code's notes")
        notes.append((*_inside(note.get("lines"), f"The note {title!r}: 'lines'", start, count), note))
    return notes


def _failure_of(piece: dict[str, Any], start: int, count: int) -> tuple[int, str]:
    """
    The line that failed and what it said, (0, '') when the piece has none.
    """
    failed = piece.get("failed")
    if not failed:
        return 0, ""
    if not isinstance(failed, dict):
        raise PieceError("code's 'failed' is {\"line\": 22, \"text\": \"KeyError: 'id', 8 times\"}")
    line, _last = _inside(failed.get("line"), "failed's 'line'", start, count)
    return line, needed_text(failed, "text", "code's failed")


def _as_it_is(piece: dict[str, Any], start: int, lines: list[str]) -> str:
    """
    The lines as they are, with their notes and the line that failed.
    """
    notes = _code_notes(piece, start, len(lines))
    failed_at, failed_text = _failure_of(piece, start, len(lines))
    body = []
    for number, html in enumerate(coloured_lines(lines, text_of(piece, "file")), start=start):
        css = "aa-ln bad" if number == failed_at else "aa-ln"
        body.append(f'<div class="{css}" data-n="{number}"><i>{number}</i><code>{html or " "}</code></div>')
        if number == failed_at:
            body.append(f'<p class="aa-pin">{inline(failed_text)}</p>')
    of = text_of(piece, "function")
    figure = _figure(piece, f"from {_esc(of)}" if of else "", "".join(body))
    if not notes:
        return figure
    told = "".join(
        f'<li class="{tone_of(note)}"><button type="button" data-from="{first}" data-to="{last}">'
        f"<small>{_lines_title(first, last)}</small><b>{inline(text_of(note, 'title'))}</b></button>"
        f"<p>{inline(text_of(note, 'text'))}</p></li>" for first, last, note in notes)
    return (f'<div class="aa-read" data-aa-read>{figure}<div class="aa-notes"><ol>{told}</ol>'
            '<div class="aa-controls"><span class="aa-where" aria-live="polite"></span>'
            '<button type="button" data-aa-back>Back</button>'
            '<button type="button" class="aa-go" data-aa-next>Next</button></div></div></div>')


def _edits_of(piece: dict[str, Any], start: int, count: int) -> tuple[dict[int, list[str]], dict[int, list[str]]]:
    """
    What the changes do: the lines they take out, each with what goes in its place (under the last of its range, [] for
    the rest), and the text added under a line.
    """
    replaced: dict[int, list[str]] = {}
    added: dict[int, list[str]] = {}
    for change in items_of(piece, "changes", "code", most=MOST_CODE_CHANGES):
        if not isinstance(change.get("with"), str):
            raise PieceError("each of code's changes needs 'with': the new lines as text, '' to take lines out")
        new = change["with"].strip("\n").split("\n") if change["with"].strip() else []
        if "after" in change:
            at, _last = _inside(change["after"], "A change's 'after'", start, count)
            added.setdefault(at, []).extend(new)
            continue
        first, last = _inside(change.get("lines"), "A change's 'lines'", start, count)
        if any(line in replaced for line in range(first, last + 1)):
            raise PieceError(f"two changes replace line {first}: send them as one")
        replaced.update({line: [] for line in range(first, last + 1)})
        replaced[last] = new
    return replaced, added


def _changed(piece: dict[str, Any], start: int, lines: list[str]) -> list[_DiffLine]:
    """
    The lines with the changes made, those taken out just before what takes their place.
    """
    replaced, added = _edits_of(piece, start, len(lines))
    out: list[tuple[str, str]] = []
    for number, text in enumerate(lines, start=start):
        out.append(("-" if number in replaced else " ", text))
        out += [("+", new) for new in replaced.get(number, []) + added.get(number, [])]

    diff = []
    at = start
    for mark, text in out:
        diff.append(_DiffLine(mark, text, None if mark == "-" else at))
        at += mark != "-"
    return diff


def _check_python(before: list[str], after: list[str]) -> None:
    """
    PieceError when the lines were whole Python and the change leaves something that isn't.
    """
    try:
        ast.parse(textwrap.dedent("\n".join(before)))
    except (SyntaxError, ValueError):
        return
    try:
        ast.parse(textwrap.dedent("\n".join(after)))
    except SyntaxError as error:
        raise PieceError(f"with the changes made, the code isn't valid Python any more: {error.msg}, at "
                         f"{(error.text or '').strip()!r}. Keep the indentation of the lines around it") from None


def _is_unbroken(lines: list[str]) -> bool:
    """
    Whether the lines are the file's own, all of each: false when one was cut or had a secret hidden, since copying that
    into a file would break it.
    """
    is_cut = any(len(line) >= LONGEST_LINE and line.endswith(_CUT_LINE) for line in lines)
    return not is_cut and not any(_HIDDEN.search(line) for line in lines)


def _as_changed(piece: dict[str, Any], start: int, lines: list[str]) -> str:
    """
    What the change adds and takes out, with the lines near it, and a button that copies the lines as they'd be.
    """
    file = text_of(piece, "file")
    diff = _changed(piece, start, lines)
    after = [line.text for line in diff if line.mark != "-"]
    if file.endswith(".py"):
        _check_python(lines, after)
    new_html = iter(coloured_lines(after, file))
    old_html = iter(coloured_lines(lines, file))
    near = {at + step for at, line in enumerate(diff) if line.mark != " "
            for step in range(-_NEAR_A_CHANGE, _NEAR_A_CHANGE + 1)}
    body = []
    for at, line in enumerate(diff):
        before = next(old_html) if line.mark != "+" else ""
        html = before if line.mark == "-" else next(new_html)
        if at not in near:
            if not body or body[-1] != _GAP:
                body.append(_GAP)
            continue
        css = {"+": "aa-ln aa-added", "-": "aa-ln aa-taken"}.get(line.mark, "aa-ln")
        body.append(f'<div class="{css}"><i>{line.number or ""}</i><u>{line.mark.strip()}</u>'
                    f"<code>{html or ' '}</code></div>")
    new = "\n".join(after)
    can_copy = _is_unbroken(after)
    button = '<button type="button" data-aa-copy-new>Copy the new lines</button>' if can_copy else ""
    tail = f"<template>{_esc(new)}</template>" if can_copy else ""
    return _figure(piece, '<span class="aa-suggested">Suggested by the agent, not run</span>', "".join(body),
                   button=button, tail=tail)


def draw_code(piece: dict[str, Any]) -> str:
    """
    Lines of a file with notes beside them, or with `changes`, what a suggested change does to them.
    """
    start, lines = _source_of(piece)
    if piece.get("changes") and (piece.get("notes") or piece.get("failed")):
        raise PieceError("code shows either the lines with 'notes' and 'failed', or 'changes' to them: send two pieces")
    body = _as_changed(piece, start, lines) if piece.get("changes") else _as_it_is(piece, start, lines)
    return section(piece, body, kind="code")
