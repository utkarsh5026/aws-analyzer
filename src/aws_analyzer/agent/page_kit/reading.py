"""
Reading what the model sent for a piece of a page (pieces.py): its texts, numbers, lists and clock, forgiving about
how they're written ('1,204', '3.7%'), and a PieceError that says what to send instead when one can't be used. Text
is only ever put into a page through inline(), which escapes it: it can come from a log line anyone wrote.
"""

from __future__ import annotations

import math
import re
from datetime import datetime, timezone
from typing import Any

from ..._kit.text import _esc

PIECE_TONES = ("bad", "warn", "ok")
_CODE_OR_BOLD = re.compile(r"`([^`]+)`|\*\*([^*]+)\*\*")
_NUMBER = re.compile(r"-?\d+(?:\.\d+)?")


class PieceError(ValueError):
    """
    A piece that can't be drawn, saying what to send instead.
    """


def text_of(piece: dict[str, Any], key: str) -> str:
    """
    A text field on one line's ends trimmed, '' when it isn't there. A number is taken as its text.
    """
    value = piece.get(key)
    if value is None or isinstance(value, (dict, list)):
        return ""
    return str(value).strip()


def needed_text(piece: dict[str, Any], key: str, what: str) -> str:
    """
    A text field a piece can't do without; PieceError naming it when it's missing.
    """
    text = text_of(piece, key)
    if not text:
        raise PieceError(f"{what} needs {key!r}")
    return text


def inline(text: str) -> str:
    """
    A sentence as HTML: everything escaped, `code` and **bold** the only marks it understands.
    """
    out, at = [], 0
    for match in _CODE_OR_BOLD.finditer(text):
        out.append(_esc(text[at:match.start()]))
        code, bold = match.groups()
        out.append(f"<code>{_esc(code)}</code>" if code else f"<b>{_esc(bold)}</b>")
        at = match.end()
    out.append(_esc(text[at:]))
    return "".join(out)


def plain(text: str) -> str:
    """
    A sentence without its marks, escaped for an attribute.
    """
    return _esc(_CODE_OR_BOLD.sub(lambda match: match.group(1) or match.group(2), text))


def number_of(value: Any, what: str) -> float:
    """
    A count or amount, also written '1,204' or '3.7%'. PieceError for anything else, or below zero.
    """
    if isinstance(value, bool) or value is None:
        raise PieceError(f"{what} needs a number, not {value!r}")
    found = value if isinstance(value, (int, float)) else _NUMBER.search(str(value).replace(",", ""))
    if found is None:
        raise PieceError(f"{what} needs a number, not {value!r}")
    number = float(found if isinstance(found, (int, float)) else found.group())
    if not math.isfinite(number) or number < 0:
        raise PieceError(f"{what} needs a number from 0 up, not {value!r}")
    return number


def numbers_of(piece: dict[str, Any], key: str, what: str) -> list[float]:
    """
    A list of numbers; an empty place (null) counts as 0.
    """
    values = piece.get(key)
    if not isinstance(values, list) or not values:
        raise PieceError(f"{what} needs {key!r}: a list of numbers")
    return [number_of(0 if value is None else value, f"{what}'s {key}") for value in values]


def items_of(piece: dict[str, Any], key: str, what: str, *, most: int) -> list[dict[str, Any]]:
    """
    A list of objects, from 1 to `most` of them.
    """
    items = piece.get(key)
    if not isinstance(items, list) or not items or not all(isinstance(item, dict) for item in items):
        raise PieceError(f"{what} needs {key!r}: a list of objects")
    if len(items) > most:
        raise PieceError(f"{what} takes at most {most} {key}, not {len(items)}: keep the ones that matter")
    return items


def tone_of(piece: dict[str, Any]) -> str:
    """
    A piece's tone ('bad', 'warn', 'ok'), '' for none or one it doesn't know.
    """
    tone = text_of(piece, "tone").lower()
    return tone if tone in PIECE_TONES else ""


def moment_of(text: str) -> datetime | None:
    """
    An ISO time as the tools give them (UTC when it names no zone), None for other text.
    """
    try:
        moment = datetime.fromisoformat(text)
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def number_text(number: float) -> str:
    """
    1204.0 -> '1,204', 3.72 -> '3.72'.
    """
    return f"{number:,.0f}" if number == int(number) else f"{number:,.2f}".rstrip("0")


def section(piece: dict[str, Any], body: str, *, kind: str) -> str:
    """
    A part of the page: its title, the line under it (`text`), then its picture.
    """
    title, text = text_of(piece, "title"), text_of(piece, "text")
    heading = f"<h2>{inline(title)}</h2>" if title else ""
    lede = f'<p class="aa-lede">{inline(text)}</p>' if text else ""
    return f'<section class="aa-sec aa-is-{kind}">{heading}{lede}{body}</section>'


def copied(text: str, *, label: str = "Copy") -> str:
    """
    A command or a piece of code, in a box with a button that copies it.
    """
    return (f'<div class="aa-copy"><pre><code>{_esc(text.strip())}</code></pre>'
            f'<button type="button" data-aa-copy>{label}</button></div>')
