"""
The pieces of a page that are mostly words: `hero` (the finding as the headline, on a dark ground, over the chart that
shows it), `numbers`, `causes` (each beside its fix and the code to copy), `todo`, `table`, `text`, `html` (a drawing
of the model's own) and `source` (what the page covers).
"""

from __future__ import annotations

from typing import Any

from ..._kit.text import _esc
from .charts import chart_html
from .reading import (PieceError, copied, inline, items_of, needed_text, number_of, number_text, section, text_of,
                      tone_of)

MOST_NUMBERS = 4
MOST_CAUSES = 8
MOST_TO_DO = 8
MOST_ROWS = 50
MOST_CELLS = 8


def draw_hero(piece: dict[str, Any]) -> str:
    """
    The top of the page: what was found, said as a headline, and its chart.
    """
    headline = needed_text(piece, "headline", "hero")
    text = text_of(piece, "text")
    chart = piece.get("chart")
    if chart is not None and not isinstance(chart, dict):
        raise PieceError("hero's 'chart' is an object with the same fields as a columns piece")
    return (f'<header class="aa-hero"><h1>{inline(headline)}</h1>' + (f"<p>{inline(text)}</p>" if text else "")
            + (chart_html(chart) if chart else "") + "</header>")


def draw_numbers(piece: dict[str, Any]) -> str:
    cells = []
    for item in items_of(piece, "items", "numbers", most=MOST_NUMBERS):
        value = needed_text(item, "value", "Each of numbers' items")
        note = text_of(item, "note")
        cells.append(f'<div class="{tone_of(item)}"><strong>{_esc(value)}</strong>'
                     f"<b>{inline(needed_text(item, 'label', 'Each of numbers items'))}</b>"
                     + (f"<p>{inline(note)}</p>" if note else "") + "</div>")
    return section(piece, f'<div class="aa-parts" style="--n:{len(cells)}">{"".join(cells)}</div>', kind="numbers")


def _fix(cause: dict[str, Any], at: int) -> str:
    """
    What to do about a cause: the fix as a heading, why, the code or command to copy, and what to do after.
    """
    parts = [f"<h3>{inline(text_of(cause, 'fix') or text_of(cause, 'name'))}</h3>"]
    if text_of(cause, "why"):
        parts.append(f"<p>{inline(text_of(cause, 'why'))}</p>")
    parts += [copied(text_of(cause, key)) for key in ("code", "command") if text_of(cause, key)]
    if text_of(cause, "after"):
        parts.append(f"<p>{inline(text_of(cause, 'after'))}</p>")
    return f'<div class="aa-fix" data-aa-fix="{at}">{"".join(parts)}</div>'


def draw_causes(piece: dict[str, Any]) -> str:
    """
    The causes, most frequent first as sent, beside the fix of the one picked. Without its script every fix shows.
    """
    causes = items_of(piece, "causes", "causes", most=MOST_CAUSES)
    picks = []
    for at, cause in enumerate(causes):
        count = number_text(number_of(cause["count"], "A cause's count")) if cause.get("count") is not None else ""
        error = text_of(cause, "error")
        picks.append(f'<button type="button" data-aa-cause="{at}" aria-pressed="{str(not at).lower()}">'
                     f"<strong>{count}</strong><b>{inline(needed_text(cause, 'name', 'Each of the causes'))}</b>"
                     + (f"<span>{_esc(error)}</span>" if error else "") + "</button>")
    fixes = "".join(_fix(cause, at) for at, cause in enumerate(causes))
    return section(piece, f'<div class="aa-causes" data-aa-causes><div>{"".join(picks)}</div><div>{fixes}</div></div>',
                   kind="causes")


def draw_todo(piece: dict[str, Any]) -> str:
    """
    What to do, in order, each with what it gains and its command.
    """
    rows = []
    for step in items_of(piece, "steps", "todo", most=MOST_TO_DO):
        gain, how, command = (text_of(step, key) for key in ("gain", "how", "command"))
        rows.append(f"<li><b>{inline(needed_text(step, 'do', 'Each of the todo steps'))}</b>"
                    + (f"<em>{inline(gain)}</em>" if gain else "") + (f"<p>{inline(how)}</p>" if how else "")
                    + (copied(command) if command else "") + "</li>")
    titled = piece if text_of(piece, "title") else {**piece, "title": "What to do, in order"}
    return section(titled, f'<ol class="aa-todo">{"".join(rows)}</ol>', kind="todo")


def draw_table(piece: dict[str, Any]) -> str:
    columns, rows = piece.get("columns"), piece.get("rows")
    if not isinstance(columns, list) or not columns or len(columns) > MOST_CELLS:
        raise PieceError(f"table needs 'columns': 1 to {MOST_CELLS} headings")
    if not isinstance(rows, list) or not rows or not all(isinstance(row, list) for row in rows):
        raise PieceError("table needs 'rows': a list of rows, each a list of cells")
    if len(rows) > MOST_ROWS or any(len(row) != len(columns) for row in rows):
        raise PieceError(f"table takes at most {MOST_ROWS} rows, each with {len(columns)} cells, one per column")
    head = "".join(f"<th>{inline(str(cell))}</th>" for cell in columns)
    body = "".join("<tr>" + "".join(f"<td>{inline('' if cell is None else str(cell))}</td>" for cell in row) + "</tr>"
                   for row in rows)
    return section(piece, f'<div class="aa-table"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>',
                   kind="table")


def draw_text(piece: dict[str, Any]) -> str:
    """
    A title and its paragraphs (blank lines between them).
    """
    paragraphs = [part for part in needed_text(piece, "text", "text").split("\n\n") if part.strip()]
    body = "".join(f"<p>{inline(part.strip())}</p>" for part in paragraphs)
    return section({"title": piece.get("title")}, f'<div class="aa-prose">{body}</div>', kind="text")


def draw_html(piece: dict[str, Any]) -> str:
    """
    A drawing the other pieces can't make, as the model wrote it: the page it's in is sandboxed, whatever it holds.
    """
    markup = piece.get("html")
    if not isinstance(markup, str) or not markup.strip():
        raise PieceError("html needs 'html': the markup to draw")
    return section(piece, markup, kind="html")


def draw_source(piece: dict[str, Any]) -> str:
    return f'<footer class="aa-source">{inline(needed_text(piece, "text", "source"))}</footer>'
