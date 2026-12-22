"""
A report's blocks as JSON, for the web page: the third drawing beside HTML and text (@_draws(kind, "json")).

Each block becomes a dict with its "kind" ('title', 'cards', 'table', ...) and its parts as plain JSON: the page draws
them with its own components. A block that has no JSON drawing (a service's own: _Wiring, _Passage, ...) goes as
{"kind": "html", "html": ...}, drawn by its HTML drawer without the report's stylesheet, so a page always shows every
block, and with its fields as plain JSON in "data" (_block_fields), so the page can draw it with a component of its own
instead, block by block, without a change here; the stylesheet comes once per service (_look_css), and the rules a report's blocks add (a table's filters) in
the report's "rules". Text the tool wrote (notes, findings, a title's sub) stays as written, and the calls in it
come beside it as actions ({call, command, args, kwargs}, or {call, cli} for an AWS CLI command), and as parts
(_prose_parts: text, calls and amounts of money, a note's lead and a finding's headline and points split off as the
notebook splits them), so the page needn't read Python. A chart also sends its HTML, which the page draws until it has
charts of its own. A table's cells also come with what each sorts by ("sort_values") and each column's kind
("sort_kinds"), the same keys the notebook's CSS sorting uses, so the page sorts '2.1 GB' as bytes.
"""

from __future__ import annotations

import base64
import enum
import html
import re
from dataclasses import asdict, fields, is_dataclass
from typing import Any

from .blocks import (
    _CELL_JSON,
    _CELLS,
    _JSON,
    _Cards,
    _Findings,
    _NamedCell,
    _Next,
    _Note,
    _Report,
    _Table,
    _Tabs,
    _Text,
    _Title,
    _Tone,
    _Verdict,
    _drawer,
    _draws,
)
from .charts import _Bars, _Dots, _Meter, _Split, _Treemap
from .datasets import json_value
from .render import (
    _CALL_RE,
    _MONEY_RE,
    _block_html,
    _finding_parts,
    _Look,
    _ordered,
    _sort_key,
    _sort_kind,
    _split_lead,
    _tone,
)
from .themes import _theme_class, _theme_css
from .view import _parse_call

_STYLE_TAG = re.compile(r"</?style[^>]*>")
_HEADING = re.compile(r"<(?:h[1-6]|summary)\b[^>]*>(.*?)</(?:h[1-6]|summary)>", re.S)
_TAG = re.compile(r"<[^>]+>")
_DEEPEST = 12
_CLI_PREFIX = "aws "
_CHARTS = {_Meter: "meter", _Split: "split", _Bars: "bars", _Treemap: "treemap", _Dots: "dots"}
_PAGE_CHARTS = (_Treemap,)


def _action(call: str) -> dict[str, Any]:
    """
    A call a report names, as the page acts on it: {call, command, args, kwargs} for a Python call with literal
    arguments ("errors('etl', since='7d')", a leading "ui." or "." dropped), {call, cli: True} for an AWS CLI command
    (to copy, never run), and {call} alone for anything else.
    """
    text = call.strip()
    if text.startswith(_CLI_PREFIX):
        return {"call": text, "cli": True}
    parsed = _parse_call(text.removeprefix("ui.").removeprefix("."))
    if parsed is None:
        return {"call": text}
    return {"call": text, "command": parsed.name, "args": json_value(parsed.args),
            "kwargs": json_value(parsed.kwargs)}


def _actions_in(text: str) -> list[dict[str, Any]]:
    """
    Every call a sentence the tool wrote names (what _prose shows as code), as _action.
    """
    return [_action(match.group(0)) for match in _CALL_RE.finditer(text or "")]


def _money_parts(text: str) -> list[dict[str, str]]:
    """
    Text with its amounts of money split off: [{"text": "costing "}, {"money": "$12.40/month"}].
    """
    pieces = _MONEY_RE.split(text)
    return [{"money": piece} if i % 2 else {"text": piece} for i, piece in enumerate(pieces) if piece]


def _prose_parts(text: Any) -> list[dict[str, Any]]:
    """
    A sentence this tool wrote as the pieces the page draws, the way _prose marks them: {"text"}, {"money"} for an
    amount to stress, and {"call", "action"} for a call it names (a Python call or an AWS CLI command, with its
    _action), so the page shows each call as code to run or copy and never reads Python.
    """
    parts: list[dict[str, Any]] = []
    for i, piece in enumerate(_CALL_RE.split("" if text is None else str(text))):
        if not piece:
            continue
        if i % 2:
            parts.append({"call": piece, "action": _action(piece)})
        else:
            parts.extend(_money_parts(piece))
    return parts


def _lead_parts(text: str) -> dict[str, list[dict[str, Any]]]:
    """
    A note's sentence as its lead, in bold on the page ('Versioning is on:'), and the rest, each as _prose_parts;
    the lead is empty when the sentence has none.
    """
    head, mark, rest = _split_lead(text or "")
    if not head:
        return {"lead": [], "body": _prose_parts(text)}
    return {"lead": _prose_parts(head + mark), "body": _prose_parts(rest)}


def _finding_json(level: str, message: str) -> dict[str, Any]:
    """
    One finding: its level and message, the calls it names, and its headline and the points of its detail as
    _prose_parts, split as the notebook's findings panel splits them.
    """
    headline, points = _finding_parts(message)
    return {"level": level, "message": message, "actions": _actions_in(message),
            "headline": _prose_parts(headline), "points": [_prose_parts(point) for point in points]}


def _block_fields(value: Any, depth: int = 0) -> Any:
    """
    A block's field as plain JSON: a dataclass as its fields (its private ones left out), bytes as base64, an enum
    as its value, a set sorted when it can be, the rest as json_value has it. Past _DEEPEST levels a value is its
    text, so a block that holds itself can't loop.
    """
    if depth > _DEEPEST:
        return str(value)
    if is_dataclass(value) and not isinstance(value, type):
        return {field.name: _block_fields(getattr(value, field.name), depth + 1)
                for field in fields(value) if not field.name.startswith("_")}
    if isinstance(value, (bytes, bytearray)):
        return base64.b64encode(bytes(value)).decode("ascii")
    if isinstance(value, enum.Enum):
        return _block_fields(value.value, depth + 1)
    if isinstance(value, dict):
        return {str(key): _block_fields(item, depth + 1) for key, item in value.items()}
    if isinstance(value, (set, frozenset)):
        items = [_block_fields(item, depth + 1) for item in value]
        return sorted(items, key=str)
    if isinstance(value, (list, tuple)):
        return [_block_fields(item, depth + 1) for item in value]
    return json_value(value)


@_draws(_Title, "json")
def _title_json(block: _Title, report: _Report) -> dict[str, Any]:
    return {"kind": "title", "text": block.text, "sub": block.sub, "sub_parts": _prose_parts(block.sub),
            "badge": report.badge}


@_draws(_Cards, "json")
def _cards_json(block: _Cards, report: _Report) -> dict[str, Any]:
    """
    Each card as {label, value, tone}, the tone '' when the card has none.
    """
    cards = [{"label": str(item[0]), "value": str(item[1]), "tone": _tone(item)} for item in block.items]
    return {"kind": "cards", "items": cards}


@_draws(_Note, "json")
def _note_json(block: _Note, report: _Report) -> dict[str, Any]:
    return {"kind": "note", "text": block.text, "level": block.level, "actions": _actions_in(block.text),
            **_lead_parts(block.text)}


@_draws(_Text, "json")
def _text_json(block: _Text, report: _Report) -> dict[str, Any]:
    return {"kind": "text", "text": block.text, "title": block.title, "wrap": block.wrap, "code": block.code,
            "collapsed": block.collapsed}


@_draws(_Findings, "json")
def _findings_json(block: _Findings, report: _Report) -> dict[str, Any]:
    """
    The findings, warnings first (as the panel shows them), and what to say when there are none.
    """
    items = [_finding_json(level, message) for level, message in _ordered(block.items)]
    return {"kind": "findings", "items": items, "empty": block.empty}


@_draws(_Verdict, "json")
def _verdict_json(block: _Verdict, report: _Report) -> dict[str, Any]:
    return {"kind": "verdict", "headline": block.headline, "detail": block.detail, "tone": block.tone,
            "headline_parts": _prose_parts(block.headline), "detail_parts": _prose_parts(block.detail)}


@_draws(_Next, "json")
def _next_json(block: _Next, report: _Report) -> dict[str, Any]:
    steps = [{"call": call, "why": why, "why_parts": _prose_parts(why), "action": _action(call)}
             for call, why in block.items]
    return {"kind": "next", "title": block.title, "items": steps, "numbered": block.numbered, "hint": block.hint}


def _cell_json(cell: Any) -> Any:
    """
    A table cell as JSON: its value as it is (text, a number), a _Tone as {text, tone}, a _NamedCell as {text, action}, a
    cell of a type with a JSON drawing (bedrock_kb's _Link) as {text, ...} with what that adds ({"link": url}), and one
    with only its own HTML (Lambda's _Spark) as {text, html}.
    """
    if isinstance(cell, _Tone):
        return {"text": cell.text, "tone": cell.tone}
    if isinstance(cell, _NamedCell):
        return {"text": cell.text, "action": _action(cell.call)}
    as_json = _drawer(_CELL_JSON, cell)
    if as_json is not None:
        text = str(cell)
        return {"text": text, **as_json(cell, text)}
    draw = _drawer(_CELLS, cell)
    if draw is not None:
        text = str(cell)
        return {"text": text, "html": draw(cell, text)}
    return json_value(cell)


def _sort_values(rows: list[list[Any]]) -> list[list[Any]]:
    """
    What each cell sorts by, as the notebook's table sorts it: a number for sizes, money, counts, shares and ages
    (in bytes, dollars, seconds), the text for a date, None for the rest (the page sorts those as text) and for an
    empty cell.
    """
    sorted_rows = []
    for row in rows:
        keys = [_sort_key(str(cell)) for cell in row]
        sorted_rows.append([key[1] if key is not None and key[0] < 2 else None for key in keys])
    return sorted_rows


def _sort_kinds(rows: list[list[Any]], width: int) -> list[str]:
    """
    Each column's kind ('number', 'age', 'date' or 'text'), which says which way its first sort goes.
    """
    kinds = []
    for column in range(width):
        values = [str(row[column]) for row in rows if column < len(row)]
        keys = [key for key in map(_sort_key, values) if key is not None]
        kinds.append(_sort_kind(values, keys) if keys else "text")
    return kinds


def _prose_columns(block: _Table) -> dict[str, list[list[dict[str, Any]]]]:
    """
    The cells of a table's prose columns (sentences this tool wrote) as _prose_parts, by column number.
    """
    columns = {}
    for column in block.prose_cols:
        columns[str(column)] = [_prose_parts(row[column] if column < len(row) else "") for row in block.rows]
    return columns


@_draws(_Table, "json")
def _table_json(block: _Table, report: _Report) -> dict[str, Any]:
    """
    Every row (the page decides how many to show), with what the table says about its columns, and max_rows, the
    cap the notebook would show (0: none).
    """
    rows = [[_cell_json(cell) for cell in row] for row in block.rows]
    cap = report.max_rows if block.max_rows is None else block.max_rows
    return {"kind": "table", "title": block.title, "title_parts": _prose_parts(block.title),
            "headers": list(block.headers), "rows": rows, "prose": _prose_columns(block),
            "bars": block.bars, "bar_label": block.bar_label, "tree": block.tree, "max_rows": cap,
            "code_cols": list(block.code_cols), "prose_cols": list(block.prose_cols), "collapsed": block.collapsed,
            "path_cols": list(block.path_cols), "sortable": block.sortable,
            "sort_values": _sort_values(block.rows), "sort_kinds": _sort_kinds(block.rows, len(block.headers))}


@_draws(_Tabs, "json")
def _tabs_json(block: _Tabs, report: _Report) -> dict[str, Any]:
    tabs = [{"name": name, "blocks": [_block_json(each, report) for each in blocks]} for name, blocks in block.tabs]
    return {"kind": "tabs", "tabs": tabs}


def _label(block: Any, drawn: str) -> str:
    """
    What a block drawn as HTML is about, in words, for the page's list of a report's parts: its title, else the text
    of the first heading (or fold's summary) it draws, else ''.
    """
    title = getattr(block, "title", "")
    if isinstance(title, str) and title.strip():
        return title.strip()
    heading = _HEADING.search(drawn)
    if heading is None:
        return ""
    return " ".join(html.unescape(_TAG.sub(" ", heading.group(1))).split())


def _chart_json(block: Any, report: _Report) -> dict[str, Any]:
    """
    A chart as its fields (parts, values, texts, limit...), for the page's own charts, with its label. A chart the
    page draws itself (_PAGE_CHARTS: the treemap) comes without HTML; the others also send theirs, which the page
    draws until it has them.
    """
    fields_json = json_value(asdict(block))
    if isinstance(block, _PAGE_CHARTS):
        return {"kind": _CHARTS[type(block)], **fields_json, "label": block.title or "Treemap"}
    drawn = _block_html(block, report)
    return {"kind": _CHARTS[type(block)], **fields_json, "html": drawn, "label": _label(block, drawn)}


for _chart in _CHARTS:
    _draws(_chart, "json")(_chart_json)


def _block_json(block: Any, report: _Report) -> dict[str, Any]:
    """
    One block as JSON: its own drawing, or {"kind": "html"} with its HTML when it has none, its label (_label) and
    its fields in "data" for a page component to draw it from.
    """
    draw = _drawer(_JSON, block)
    if draw is not None:
        return draw(block, report)
    drawn_html = _block_html(block, report)
    drawn = {"kind": "html", "block": type(block).__name__.lstrip("_"), "html": drawn_html,
             "label": _label(block, drawn_html)}
    if is_dataclass(block):
        drawn["data"] = _block_fields(block)
    return drawn


def _report_json(blocks: list[Any], max_rows: int, look: _Look, *, theme: str = "") -> dict[str, Any]:
    """
    A report as JSON: its blocks (each _block_json), the class of the box they go in (the service's root class, and
    the theme's when it has rules: _look_css's are scoped to it), the badge, and the CSS rules its blocks added (a
    table's filters and columns), which go after the stylesheet.
    """
    report = _Report(max_rows, look.badge, look.root, tuple(blocks))
    drawn = [_block_json(block, report) for block in blocks]
    box_class = f"{look.root} {_theme_class(theme)}" if _theme_css(look.root, theme) else look.root
    return {"box_class": box_class, "badge": look.badge, "rules": sorted(report.rules), "blocks": drawn}


def _look_css(look: _Look, theme: str = "") -> str:
    """
    A service's stylesheet and its theme's rules as plain CSS (the rules of the <style> elements a notebook report
    starts with): the page puts them in once for every report of the service.
    """
    return _STYLE_TAG.sub("", look.css + _theme_css(look.root, theme)).strip()
