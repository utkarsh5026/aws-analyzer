"""
The pieces of a page that are charts, each drawn from the numbers the model sends: `columns` (an amount per hour, day
or name, with the highest called out and, under it, a lane of dots per cause on the same clock), `bars` (things
ranked) and `whole` (what a total is made of, a square per item).
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Any

from ..._kit.fmt import _in_zone, _tz_label
from ..._kit.text import _esc
from .reading import (PieceError, inline, items_of, moment_of, needed_text, number_of, number_text, numbers_of, plain,
                      section, text_of, tone_of)

MOST_COLUMNS = 96
MOST_LANES = 6
MOST_BARS = 12
MOST_PARTS = 5
MOST_SQUARES = 180
AXIS_LABELS = 5
MINUTES_IN_DAY = 1440
SMALLEST_DOT = 6
LARGEST_DOT = 15
TALLEST_PCT = 84


def _clock_labels(start: datetime, step_minutes: float, count: int) -> list[str]:
    """
    Each column's start in the reports' time zone: '14:15' for columns under a day, 'Nov 3' for days.
    """
    moments = [_in_zone(start + timedelta(minutes=step_minutes * i)) for i in range(count)]
    if step_minutes >= MINUTES_IN_DAY:
        return [f"{moment:%b} {moment.day}" for moment in moments]
    return [f"{moment:%H:%M}" for moment in moments]


def _column_labels(piece: dict[str, Any], count: int) -> tuple[list[str], bool]:
    """
    What each column is called, and whether they're times: `labels` as given, else worked out from `start` and
    `step_minutes`.
    """
    labels = piece.get("labels")
    if isinstance(labels, list) and labels:
        if len(labels) != count:
            raise PieceError(f"columns has {count} values but {len(labels)} labels: send one label per value")
        return [str(label) for label in labels], False
    start = moment_of(text_of(piece, "start"))
    if start is None:
        raise PieceError("columns needs 'start' (the ISO time of the first column) and 'step_minutes', or 'labels'")
    step = number_of(piece.get("step_minutes", 60), "columns' step_minutes")
    if not step:
        raise PieceError("columns' step_minutes must be over 0: 60 for hours, 1440 for days")
    return _clock_labels(start, step, count), True


def _totals_of(piece: dict[str, Any], count: int) -> list[float] | None:
    if not piece.get("of"):
        return None
    totals = numbers_of(piece, "of", "columns")
    if len(totals) != count:
        raise PieceError(f"columns has {count} values but {len(totals)} in 'of': send one per value")
    return totals


def _reading(label: str, value: float, total: float | None, piece: dict[str, Any]) -> str:
    """
    What a column says when it's pointed at: '14:15: 35 failed calls of 604 calls, 5.8%'.
    """
    said = f"{label}: {number_text(value)} {text_of(piece, 'what')}".strip()
    if total is None:
        return said
    share = f", {100 * value / total:.1f}%" if total else ""
    return f"{said} of {number_text(total)} {text_of(piece, 'of_what')}".strip() + share


def _axis(labels: list[str], is_clock: bool) -> str:
    """
    A few of the columns' labels under the chart, evenly spaced; every one when there are few.
    """
    count = len(labels)
    shown = range(count) if count <= AXIS_LABELS + 2 else [round(i * (count - 1) / (AXIS_LABELS - 1))
                                                         for i in range(AXIS_LABELS)]
    zone = f'<i class="aa-zone">{_esc(_tz_label())}</i>' if is_clock else ""
    marks = "".join(f'<span style="left:{100 * (at + 0.5) / count:.2f}%">{_esc(labels[at])}</span>' for at in shown)
    return f'<div class="aa-axis">{marks}</div>{zone}'


def _lane(lane: dict[str, Any], count: int, busiest: float) -> str:
    """
    One cause's dots on the chart's clock, a dot per column it happened in, larger the more it did.
    """
    name = needed_text(lane, "name", "Each of columns' lanes")
    values = numbers_of(lane, "values", f"The lane {name!r}")
    if len(values) != count:
        raise PieceError(f"The lane {name!r} has {len(values)} values: send {count}, one per column")
    dots = []
    for at, value in enumerate(values):
        if value:
            size = SMALLEST_DOT + (LARGEST_DOT - SMALLEST_DOT) * math.sqrt(value / busiest)
            dots.append(f'<i style="left:{100 * (at + 0.5) / count:.2f}%;width:{size:.1f}px;height:{size:.1f}px"></i>')
    total = number_text(sum(values))
    return (f'<div class="aa-lane"><span>{inline(name)}</span><b>{total}</b>'
            f'<div role="img" aria-label="{plain(name)}: {total}">{"".join(dots)}</div></div>')


def _lanes(piece: dict[str, Any], count: int) -> str:
    if not piece.get("lanes"):
        return ""
    lanes = items_of(piece, "lanes", "columns", most=MOST_LANES)
    busiest = max((value for lane in lanes for value in numbers_of(lane, "values", "Each of columns' lanes")), default=0)
    return f'<div class="aa-lanes">{"".join(_lane(lane, count, busiest or 1) for lane in lanes)}</div>'


def chart_html(piece: dict[str, Any]) -> str:
    """
    The columns themselves, without a section around them (a hero draws them on its own ground).
    """
    values = numbers_of(piece, "values", "columns")
    if len(values) > MOST_COLUMNS:
        raise PieceError(f"columns takes at most {MOST_COLUMNS} values, not {len(values)}: use longer steps")
    labels, is_clock = _column_labels(piece, len(values))
    totals = _totals_of(piece, len(values))
    top = max(values)
    peak = len(values) - 1 - values[::-1].index(top) if top else -1
    columns = []
    for at, value in enumerate(values):
        said = _esc(_reading(labels[at], value, totals[at] if totals else None, piece))
        tall = f"{TALLEST_PCT * value / top:.1f}" if top else "0"
        flag = f"<em>{number_text(value)}</em>" if at == peak else ""
        columns.append(f'<button type="button" class="{"aa-peak" if at == peak else ""}" data-aa-says="{said}" '
                       f'aria-label="{said}">{flag}<i style="height:{tall}%"></i></button>')
    rest = _esc(_reading(labels[peak], top, totals[peak] if totals else None, piece)) if top else "Nothing in this window"
    return (f'<div class="aa-chart"><div class="aa-columns" style="--n:{len(values)}">{"".join(columns)}</div>'
            f'{_axis(labels, is_clock)}<p class="aa-says" aria-live="polite">{rest}</p>{_lanes(piece, len(values))}</div>')


def draw_columns(piece: dict[str, Any]) -> str:
    return section(piece, chart_html(piece), kind="columns")


def draw_bars(piece: dict[str, Any]) -> str:
    """
    Things ranked by an amount, as long as they are large.
    """
    items = items_of(piece, "items", "bars", most=MOST_BARS)
    values = [number_of(item.get("value"), "Each of bars' items") for item in items]
    top = max(values) or 1
    rows = []
    for item, value in zip(items, values):
        shown = text_of(item, "shown") or number_text(value)
        note = text_of(item, "note")
        rows.append(f'<li class="{tone_of(item)}"><span>{inline(needed_text(item, "name", "Each of bars items"))}</span>'
                    f'<b>{_esc(shown)}</b><i style="width:{max(0.6, 100 * value / top) if value else 0:.1f}%"></i>'
                    + (f"<small>{inline(note)}</small>" if note else "") + "</li>")
    return section(piece, f'<ol class="aa-bars">{"".join(rows)}</ol>', kind="bars")


def _squares(counts: list[float], tones: list[str], each: int) -> str:
    """
    A square per `each` items, part by part; a part that has any gets at least one.
    """
    return "".join(f'<i class="{tone}"></i>' * max(1, round(count / each)) for count, tone in zip(counts, tones) if count)


def draw_whole(piece: dict[str, Any]) -> str:
    """
    What a total is made of: a square per item (or per so many, when there are more), then each part's number and
    what it means.
    """
    parts = items_of(piece, "parts", "whole", most=MOST_PARTS)
    counts = [number_of(part.get("count"), "Each of whole's parts") for part in parts]
    tones = [tone_of(part) for part in parts]
    names = [needed_text(part, "name", "Each of whole's parts") for part in parts]
    each = max(1, math.ceil(sum(counts) / MOST_SQUARES))
    said = ", ".join(f"{number_text(count)} {name}" for count, name in zip(counts, names))
    key = f'<p class="aa-each">One square is about {each:,}.</p>' if each > 1 else ""
    figures = []
    for part, count, tone, name in zip(parts, counts, tones, names):
        note = text_of(part, "note")
        figures.append(f'<div class="{tone}"><strong>{number_text(count)}</strong><b>{inline(name)}</b>'
                       + (f"<p>{inline(note)}</p>" if note else "") + "</div>")
    body = (f'<div class="aa-squares" role="img" aria-label="{plain(said)}">{_squares(counts, tones, each)}</div>{key}'
            f'<div class="aa-parts" style="--n:{len(parts)}">{"".join(figures)}</div>')
    return section(piece, body, kind="whole")
