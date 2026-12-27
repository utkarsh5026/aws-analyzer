"""
The pieces a page the agent makes is built from: the model says what each holds, as data, and they're drawn here, so a
page looks designed whichever model wrote it. pieces_html() checks and draws a list of them:

- words.py: hero, numbers, causes, todo, table, text, html, source
- charts.py: columns, bars, whole
- stories.py: walkthrough, timeline
- code.py: code, whose lines page_sources.py fills in from what the tools read
- maps.py: map, compare
- calculator.py: calculator, whose numbers page_sources.py fills in the same way
- reading.py: how their fields are read, and PieceError, what to send instead
- kit.css, code.css, map.css, calculator.css, styles.css and kit.js: how they look, in each style (page_styles.py), and
  what a click does (pick a cause, step through, copy)
- pick.js: Change this on each piece, in the app's frame

Pure but for reading its own files. Everything the model sends is escaped but an `html` piece, which only the page's
sandbox holds (pages.py's PAGE_POLICY). PIECES_GUIDE is what the model is told about them.
"""

from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable, Iterator

from .calculator import draw_calculator
from .charts import draw_bars, draw_columns, draw_whole
from .code import draw_code
from .maps import draw_compare, draw_map
from .reading import PieceError as PieceError
from .stories import draw_timeline, draw_walkthrough
from .words import draw_causes, draw_hero, draw_html, draw_numbers, draw_source, draw_table, draw_text, draw_todo

MOST_PIECES = 14
PIECES: dict[str, Callable[[dict[str, Any]], str]] = {
    "hero": draw_hero, "numbers": draw_numbers, "columns": draw_columns, "bars": draw_bars, "whole": draw_whole,
    "causes": draw_causes, "walkthrough": draw_walkthrough, "timeline": draw_timeline, "table": draw_table,
    "code": draw_code,
    "map": draw_map, "compare": draw_compare, "calculator": draw_calculator,
    "text": draw_text, "todo": draw_todo, "html": draw_html, "source": draw_source,
}
PIECES_GUIDE = """\
- Every piece is an object with "piece" and its fields; all but hero and source also take "title" (say what it shows
  or means, not "Overview") and "text" (one line under it). Texts take `code` and **bold**, nothing else.
  hero {headline, text, chart?}: the finding itself as the headline ("orders-etl failed 35 times in the last hour");
    chart takes the fields of columns. Start with one.
  columns {start, step_minutes, values, what, of?, of_what?, lanes?} or {labels, values, what}: an amount over time.
  bars {items: [{name, value, shown?, note?, tone?}]}: things ranked; shown is the value as written ("$12.40").
  whole {parts: [{name, count, note?, tone?}]}: what a total is made of, a square per item.
  numbers {items: [{value, label, note?, tone?}]}: at most 4.
  causes {causes: [{count, name, error?, fix, why?, code?, command?, after?}]}: each cause beside its fix.
  walkthrough {stops: [{name, kind?, service?}], steps: [{at, title, text, tone?}], thing?}, or {paths: [{name, stops,
    steps, thing?}]} for ways it can go: something moving from stop to stop (at counts stops from 1; service is
    lambda, s3, sqs...; thing is a short label for what moves, "file").
  code {file, function?, lines: "13-25", notes?: [{lines, title, text, tone?}], failed?: {line, text}}: lines of a file
    you read, as they are, with notes that say what they do in plain words; failed pins an error under its line. You
    never send the code itself: the lines are put in from what function_source returned, so read them first.
    With changes: [{lines: "22" or after: 20, with: "new lines"}] instead of notes and failed, it shows a change you
    suggest (lines are replaced, after adds under one; keep the indentation), marked as suggested and not run.
  map {columns: [[{name, service?, kind?, note?, tone?}]], links: [{from, to, amount?, shown?, text?, tone?}], what?}:
    what's connected to what, 2 to 4 columns left to right; a link names two things and goes to a later column. Give
    amount when you know it (all in one unit, what says which: "cost a month"): the line is as wide as it.
  compare {options: [{name, big?, what?, text?, points?: [{label, text}], command?, best?}]}: 2 or 3 ways to go, side by
    side; big is what one gives ("$15"), what says it in words, points are the same labels in each (Work, Risk), and
    best: true marks the one to do first.
  calculator {functions: ["orders-etl"]}: up to 4 Lambda functions you've read with function_details, with sliders for
    their logs, calls and memory and what a month would come to. Its numbers and sums aren't yours to send.
  timeline {events: [{when, title, text?, tone?}]}. table {columns, rows}. text {text}.
  todo {steps: [{do, gain?, how?, command?}]}: what to do, most useful first.
  source {text}: the window, region and what couldn't be read. End with one.
  html {html}: a drawing of your own, only when no piece fits.
- tone is "bad", "warn" or "ok"."""
_FOLDER = Path(__file__).parent
_STYLE_FILES = ("kit.css", "code.css", "map.css", "calculator.css", "styles.css")
_FIRST_TAG = re.compile(r"^<([a-z]+)")


@lru_cache(maxsize=1)
def kit_style() -> str:
    """
    How the pieces look, as a <style>.
    """
    return "<style>" + "\n".join((_FOLDER / name).read_text(encoding="utf-8") for name in _STYLE_FILES) + "</style>"


@lru_cache(maxsize=1)
def kit_script() -> str:
    """
    What the pieces do when they're clicked, as a <script>.
    """
    return f"<script>{(_FOLDER / 'kit.js').read_text(encoding='utf-8')}</script>"


@lru_cache(maxsize=1)
def pick_script() -> str:
    """
    The Change this button on each piece, as a <script>, for the app's own frame only.
    """
    return f"<script>{(_FOLDER / 'pick.js').read_text(encoding='utf-8')}</script>"


def _drawn(piece: Any, at: int) -> str:
    """
    One piece drawn, its element marked with its number (#aa-piece-2, data-aa-piece); PieceError says which one can't
    be, and why.
    """
    if not isinstance(piece, dict):
        raise PieceError(f"Piece {at} isn't an object: send {{\"piece\": \"hero\", \"headline\": ...}}")
    kind = str(piece.get("piece") or "")
    if kind not in PIECES:
        raise PieceError(f"Piece {at} is {kind!r}, which isn't one: use {', '.join(PIECES)}")
    try:
        html = PIECES[kind](piece)
    except PieceError as error:
        raise PieceError(f"Piece {at} ({kind}): {error}") from None
    return _FIRST_TAG.sub(rf'<\1 id="aa-piece-{at}" data-aa-piece="{at}"', html, count=1)


def pieces_html(pieces: Any) -> str:
    """
    The body of a page made of `pieces`, in their order. PieceError when one can't be drawn.
    """
    if not isinstance(pieces, list) or not pieces:
        raise PieceError("pieces is a list of objects, each with its \"piece\"")
    if len(pieces) > MOST_PIECES:
        raise PieceError(f"A page takes at most {MOST_PIECES} pieces, not {len(pieces)}: keep what helps decide")
    return f'<main class="aa-art">{"".join(_drawn(piece, at) for at, piece in enumerate(pieces, start=1))}</main>'


def _texts_in(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, list):
        for each in value:
            yield from _texts_in(each)
    elif isinstance(value, dict):
        for key, each in value.items():
            if key == _READ_CODE:
                continue
            if key in _SENTENCES or isinstance(each, (list, dict)):
                yield from _texts_in(each)


_READ_CODE = "source"
_SENTENCES = frozenset({"headline", "title", "text", "note", "name", "label", "fix", "why", "after", "do", "gain", "how", "shown",
                        "big", "what"})


def pieces_words(pieces: list[dict[str, Any]]) -> str:
    """
    Every sentence the pieces show, one to a line, for checking what they say against what was read (code, commands,
    times and the charts' own numbers are left out).
    """
    return "\n".join(text for piece in pieces if piece.get("piece") != "html" for text in _texts_in(piece))
