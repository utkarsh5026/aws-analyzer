"""
The pieces that set things beside each other: `map` (what's connected to what, left to right, a line as wide as what it
carries) and `compare` (two or three ways to go, what each gives and costs).
"""

from __future__ import annotations

from typing import Any

from ..._kit.text import _esc
from .reading import PieceError, copied, inline, items_of, needed_text, number_of, section, text_of, tone_of
from .stories import service_mark

MOST_COLUMNS = 4
MOST_IN_COLUMN = 7
MOST_LINKS = 24
MOST_OPTIONS = 3
MOST_POINTS = 5


def _things_of(piece: dict[str, Any]) -> dict[str, int]:
    """
    Each thing's column by its name, from the left. PieceError for a map without columns, or two things of one name.
    """
    columns = piece.get("columns")
    if not isinstance(columns, list) or not 2 <= len(columns) <= MOST_COLUMNS:
        raise PieceError(f"map needs 'columns': 2 to {MOST_COLUMNS} lists of things, left to right")
    places: dict[str, int] = {}
    for at in range(len(columns)):
        for thing in items_of({"things": columns[at]}, "things", "Each of map's columns", most=MOST_IN_COLUMN):
            name = needed_text(thing, "name", "Each thing on a map")
            if name in places:
                raise PieceError(f"map has {name!r} twice: give each thing a name of its own")
            places[name] = at
    return places


def _thing(thing: dict[str, Any]) -> str:
    name, note = text_of(thing, "name"), text_of(thing, "note") or text_of(thing, "kind")
    return (f'<button type="button" class="aa-thing {tone_of(thing)}" data-aa-thing="{_esc(name)}" aria-pressed="false">'
            f"{service_mark(text_of(thing, 'service'), name)}<span><b>{inline(name)}</b>"
            + (f"<small>{inline(note)}</small>" if note else "") + "</span></button>")


def _link(link: dict[str, Any], places: dict[str, int]) -> str:
    """
    One line of the map in words, with what the page's script needs to draw it.
    """
    start, end = (needed_text(link, key, "Each of map's links") for key in ("from", "to"))
    unknown = next((name for name in (start, end) if name not in places), None)
    if unknown is not None:
        raise PieceError(f"a link names {unknown!r}, which is in none of the columns")
    if places[start] >= places[end]:
        raise PieceError(f"the link from {start!r} to {end!r} doesn't go left to right: put {end!r} in a later column")
    has_amount = link.get("amount") is not None
    amount = number_of(link["amount"], "A link's amount") if has_amount else 0
    shown = text_of(link, "shown") or (text_of(link, "amount") if has_amount else "")
    said = ", ".join(part for part in (shown, text_of(link, "text")) if part)
    return (f'<li class="{tone_of(link)}" data-from="{_esc(start)}" data-to="{_esc(end)}" data-amount="{amount:g}">'
            f"<b>{inline(start)}</b> to <b>{inline(end)}</b>{f': {inline(said)}' if said else ''}</li>")


def draw_map(piece: dict[str, Any]) -> str:
    """
    Things in columns with lines between them. Without its script, or where it's narrow, the lines are said in words.
    """
    places = _things_of(piece)
    links = items_of(piece, "links", "map", most=MOST_LINKS)
    columns = "".join(f'<div class="aa-map-column">{"".join(_thing(thing) for thing in column)}</div>'
                      for column in piece["columns"])
    what = text_of(piece, "what")
    hint = f"A line is as wide as its {inline(what)}. " if what else ""
    body = (f'<div class="aa-map" data-aa-map><div class="aa-map-stage" style="--n:{len(piece["columns"])}">'
            f'<svg aria-hidden="true"></svg>{columns}</div>'
            f'<p class="aa-map-says">{hint}Pick a thing to see only its lines.</p>'
            f'<ul class="aa-links" aria-live="polite">{"".join(_link(link, places) for link in links)}</ul></div>')
    return section(piece, body, kind="map")


def _option(option: dict[str, Any]) -> str:
    name = needed_text(option, "name", "Each of compare's options")
    big, what, text, command = (text_of(option, key) for key in ("big", "what", "text", "command"))
    points = items_of(option, "points", f"compare's {name!r}", most=MOST_POINTS) if option.get("points") else []
    rows = "".join(f"<dt>{inline(needed_text(point, 'label', 'Each point of an option'))}</dt>"
                   f"<dd>{inline(needed_text(point, 'text', 'Each point of an option'))}</dd>" for point in points)
    best = '<em class="aa-best">Do this first</em>' if option.get("best") is True else ""
    return (f'<div class="aa-option {tone_of(option)}{" aa-is-best" if best else ""}">{best}<h3>{inline(name)}</h3>'
            + (f"<strong>{_esc(big)}</strong>" if big else "") + (f"<p>{inline(what)}</p>" if what else "")
            + (f"<p>{inline(text)}</p>" if text else "") + (f"<dl>{rows}</dl>" if rows else "")
            + (copied(command) if command else "") + "</div>")


def draw_compare(piece: dict[str, Any]) -> str:
    """
    Two or three ways to go, side by side.
    """
    options = items_of(piece, "options", "compare", most=MOST_OPTIONS)
    if len(options) < 2:
        raise PieceError("compare needs at least 2 options: one alone is a text piece")
    if sum(option.get("best") is True for option in options) > 1:
        raise PieceError("compare takes one option with best: true, the one to do first")
    drawn = "".join(_option(option) for option in options)
    return section(piece, f'<div class="aa-options" style="--n:{len(options)}">{drawn}</div>', kind="compare")
