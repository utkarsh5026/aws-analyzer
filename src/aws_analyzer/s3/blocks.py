"""
The render blocks only S3's reports draw (frames, pictures, links, media, PDF pages, Word documents, and the
overview's fixes and grid of checks), each with its HTML and text drawings, and its JSON for the web page, which
draws every one with its own components (no HTML from here).
"""

from __future__ import annotations

import base64
import os
import textwrap
from dataclasses import dataclass
from typing import Any

from .._kit.blockjson import _block_json, _prose_parts
from .._kit.blocks import _TEXT, _Report, _Table, _draws
from .._kit.deps import _require
from .._kit.datasets import json_value
from .._kit.fmt import human_size
from .._kit.render import _prose
from .._kit.text import _esc

from .models import AccessGrid, AccessRow, Check, Fix, Picture, StatementSummary, WhoGroup
from .readers.media import _image_info
from .analysis.access_map import EVERYONE, KIND_TITLES, READING_KINDS, kinds_text, where_summary
from .analysis.documents import _LIST_NUMBER


@dataclass
class _Frame:
    df: Any
    title: str = ""


@dataclass
class _Image:
    data: bytes
    mime: str


@dataclass
class _Link:
    url: str
    label: str


@dataclass
class _Media:
    url: str
    kind: str  # 'audio' | 'video'
    mime: str


@dataclass
class _Pages:
    pictures: list[Picture]  # PDF pages drawn as pictures, side by side like a document viewer
    title: str = ""


@dataclass
class _Flow:
    """
    A document in reading order: ('title' | 'h1'.. | 'p' | 'li', text), ('table', rows), ('picture', Picture),
    ('missing', a line about something that isn't shown) and, in a PDF's text (pdf_flow), ('page', number) where
    each page starts. A 'p' keeps its line breaks, and an 'li' that starts with its own number ('2. ', 'b) ')
    shows no bullet.
    """

    items: list[tuple[str, Any]]
    title: str = ""


def _data_img(data: bytes, mime: str, alt: str = "") -> str:
    """
    An <img> that holds the picture itself (a data: URL), so it stays in the saved notebook.
    """
    return f'<img src="data:{_esc(mime)};base64,{base64.b64encode(data).decode()}" alt="{_esc(alt)}">'


class _Zoom:
    """
    The full-size view of a report's PDF pages, with CSS only (so it still works in a saved notebook). Each page
    has a hidden radio button, and its picture is a <label> that checks it; a checked radio turns the page into a
    fixed overlay. In the overlay, ‹ and › are labels for the radios of the pages before and after it (across all
    the report's _Pages blocks), and ✕ or a click on the page checks the group's "none" radio, which closes it.
    A random group name keeps two reports in one notebook apart.
    """

    def __init__(self, blocks: list[Any]):
        self.group = "z" + os.urandom(5).hex()
        self.total = sum(len(block.pictures) for block in blocks if isinstance(block, _Pages))
        self.count = 0
        self.started = False

    def start(self) -> str:
        """
        The "none" radio (checked: no page open), once per report.
        """
        if self.started:
            return ""
        self.started = True
        return f'<input type="radio" class="zr" name="{self.group}" id="{self.group}-0">'

    def page(self, picture: Picture) -> str:
        """
        One page: its picture, which opens it full size, and the overlay's buttons. aspect-ratio keeps the page's
        place in the report while it's open, so the pages behind the overlay don't move.
        """
        self.count += 1
        n, group = self.count, self.group
        info = _image_info(picture.data) or {}
        ratio = f' style="aspect-ratio:{info["width"]}/{info["height"]}"' if info.get("width") and info.get("height") else ""
        prev = f'<label class="zn zprev" for="{group}-{n - 1}" title="Previous page">‹</label>' if n > 1 else ""
        after = f'<label class="zn znext" for="{group}-{n + 1}" title="Next page">›</label>' if n < self.total else ""
        where = f" · {n} of {self.total}" if self.total > 1 else ""
        return (f'<div class="zw"{ratio}><input type="radio" class="zr" name="{group}" id="{group}-{n}">'
                f'<div class="zp"><label class="zo" for="{group}-{n}" title="Click to see it full size">'
                f"{_data_img(picture.data, picture.mime, picture.label)}</label>"
                f'<label class="zx" for="{group}-0" title="Back to the report"></label>'
                f'<label class="zc" for="{group}-0" title="Back to the report">✕</label>{prev}{after}'
                f'<span class="zh">{_esc(picture.label)}{where} · click the page or ✕ to go back</span></div></div>')


def _flow_html(items: list[tuple[str, Any]]) -> str:
    """
    A document's _Flow items as HTML. Every piece of its text is escaped; headings are styled divs, not
    <h1>.. tags, so they don't land in the notebook's table of contents.
    """
    out: list[str] = []
    for i, (role, value) in enumerate(items):
        if role == "li":
            opens = i == 0 or items[i - 1][0] != "li"
            closes = i == len(items) - 1 or items[i + 1][0] != "li"
            numbered = ' class="n"' if _LIST_NUMBER.match(value) else ""
            out.append(("<ul>" if opens else "") + f"<li{numbered}>{_esc(value)}</li>" + ("</ul>" if closes else ""))
        elif role == "page":
            out.append(f'<div class="pg">Page {_esc(value)}</div>')
        elif role == "title" or role.startswith("h"):
            level = 0 if role == "title" else min(int(role[1:]), 3)
            out.append(f'<div class="dh d{level}">{_esc(value)}</div>')
        elif role == "table":
            rows = [[f"<td>{_esc(cell)}</td>" for cell in row] for row in value]
            head = "".join(f"<th>{_esc(cell)}</th>" for cell in value[0]) if len(value) > 1 else ""
            body = "".join(f"<tr>{''.join(cells)}</tr>" for cells in (rows[1:] if head else rows))
            out.append(f'<div class="tw"><table class="t">{f"<thead><tr>{head}</tr></thead>" if head else ""}'
                       f"<tbody>{body}</tbody></table></div>")
        elif role == "picture":
            out.append(f"<figure>{_data_img(value.data, value.mime, value.alt or value.label)}</figure>")
        elif role == "missing":
            out.append(f'<div class="pm">{_esc(value)}</div>')
        else:
            out.append(f"<p>{_esc(value)}</p>")
    return "".join(out)


def _flow_text(items: list[tuple[str, Any]]) -> str:
    """
    A document's _Flow items as plain text: '#' headings, '- ' list items, ' | ' tables, '-- Page 2 --'.
    """
    out: list[str] = []
    for i, (role, value) in enumerate(items):
        if role == "li":
            text = value if _LIST_NUMBER.match(value) else f"- {value}"
        elif role == "page":
            text = f"-- Page {value} --"
        elif role == "title" or role.startswith("h"):
            text = "#" * (1 if role == "title" else min(int(role[1:]) + 1, 6)) + f" {value}"
        elif role == "table":
            text = "\n".join(" | ".join(row) for row in value)
        elif role == "picture":
            alt = f": {value.alt}" if value.alt else ""
            text = f"[Picture {value.label}, {human_size(len(value.data))}{alt}]"
        elif role == "missing":
            text = f"[{value}]"
        else:
            text = value
        out.append(("\n" if role == "li" and i and items[i - 1][0] == "li" else "\n\n" if i else "") + text)
    return "".join(out)


@_draws(_Frame, "html")
def _frame_html(block: _Frame, report: _Report) -> str:
    title = f"<h4>{_prose(block.title)}</h4>" if block.title else ""
    pd = _require("pandas", "Table rendering")
    with pd.option_context("display.max_colwidth", 120):
        frame = block.df.to_html(max_rows=report.max_rows or None, max_cols=40, border=0, classes="t")
    return f'{title}<div class="tw">{frame}</div>'


@_draws(_Frame, "text")
def _frame_lines(block: _Frame, report: _Report) -> list[str]:
    return (["", f"-- {block.title} --"] if block.title else []) + [
        block.df.to_string(max_rows=report.max_rows or None, max_cols=20)]


@_draws(_Image, "html")
def _image_html(block: _Image, report: _Report) -> str:
    return _data_img(block.data, block.mime)


@_draws(_Image, "text")
def _image_lines(block: _Image, report: _Report) -> list[str]:
    return [f"(image, {human_size(len(block.data))} - open in a notebook to see it)"]


@_draws(_Pages, "html")
def _pages_html(block: _Pages, report: _Report) -> str:
    """
    PDF pages side by side; a click on one shows it full size, and ‹ › step through every page in the report
    (the _Zoom its _Pages blocks share).
    """
    title = f"<h4>{_prose(block.title)}</h4>" if block.title else ""
    captioned = len(block.pictures) > 1
    zoom = report.shared(_Zoom, lambda: _Zoom(list(report.blocks)))
    figures = "".join(
        f"<figure>{zoom.page(pic)}"
        + (f"<figcaption>{_esc(pic.label)}</figcaption>" if captioned else "")
        + "</figure>"
        for pic in block.pictures
    )
    return f'{title}<div class="pages{"" if captioned else " one"}">{zoom.start()}{figures}</div>'


@_draws(_Pages, "text")
def _pages_lines(block: _Pages, report: _Report) -> list[str]:
    return (["", f"-- {block.title} --"] if block.title else []) + [
        f"[{pic.label}: a picture ({human_size(len(pic.data))}) - open this in a notebook to see it]"
        for pic in block.pictures]


@_draws(_Flow, "html")
def _flow_block_html(block: _Flow, report: _Report) -> str:
    title = f"<h4>{_prose(block.title)}</h4>" if block.title else ""
    return f'{title}<div class="flow">{_flow_html(block.items)}</div>'


@_draws(_Flow, "text")
def _flow_lines(block: _Flow, report: _Report) -> list[str]:
    return (["", f"-- {block.title} --"] if block.title else []) + [_flow_text(block.items)]


@_draws(_Link, "html")
def _link_block_html(block: _Link, report: _Report) -> str:
    return f'<a href="{_esc(block.url)}" target="_blank" rel="noopener">{_esc(block.label)}</a>'


@_draws(_Link, "text")
def _link_block_lines(block: _Link, report: _Report) -> list[str]:
    return [block.label, block.url]


@_draws(_Media, "html")
def _media_html(block: _Media, report: _Report) -> str:
    size = ' style="max-width:100%;max-height:480px"' if block.kind == "video" else ""
    return (f'<{block.kind} controls preload="metadata"{size}><source src="{_esc(block.url)}" '
            f'type="{_esc(block.mime)}"></{block.kind}>')


@_draws(_Media, "text")
def _media_lines(block: _Media, report: _Report) -> list[str]:
    return [f"({block.kind}: open this link in a browser to play it)", block.url]


_FIX_BUCKETS = 3

_FIX_TEXT_WIDTH = 96

_TEXT_MARKS = {"bad": " (!)", "warn": " (!)"}

_GRID_COLUMNS = "minmax(150px,1.6fr) repeat({checks},minmax(84px,1fr)) minmax(120px,1fr)"


@dataclass
class _Fixes:
    """
    The overview's warnings as the changes that clear them, numbered, most urgent first: each with why, the call or
    command to copy, how many warnings it clears and the buckets it covers.
    """

    fixes: list[Fix]
    title: str = ""


@dataclass
class _GridRow:
    """
    One bucket in the overview's grid: its checks (cells), its size and cost as text, and its share of the
    account's size (0..1) for the bar.
    """

    bucket: str
    region: str
    checks: list[Check]
    size: str
    cost: str
    share: float = 0.0


@dataclass
class _CheckGrid:
    """
    Buckets against checks: a coloured cell per check (bad, warn, unknown or ok, the reason on hover), worst
    buckets first, with each one's size and cost. `passing` (every check ok) fold under one line; `more` counts
    buckets with problems left out.
    """

    columns: tuple[str, ...]
    rows: list[_GridRow]
    passing: list[_GridRow]
    title: str = ""
    more: int = 0


def _bucket_list(buckets: list[str]) -> list[str]:
    """
    The first _FIX_BUCKETS bucket names, and '+N more' for the rest.
    """
    shown = buckets[:_FIX_BUCKETS]
    left = len(buckets) - len(shown)
    return shown + ([f"+{left} more"] if left else [])


def _clears(fix: Fix) -> str:
    """
    'clears 3 warnings in 3 buckets'.
    """
    warnings = f"{fix.clears} warning{'' if fix.clears == 1 else 's'}"
    buckets = f"{len(fix.buckets)} bucket{'' if len(fix.buckets) == 1 else 's'}"
    return f"clears {warnings} in {buckets}"


def _fix_html(number: int, fix: Fix) -> str:
    names = "".join(f'<span class="fx-k">{_esc(name)}</span>' for name in _bucket_list(fix.buckets))
    return (
        f'<li class="{_esc(fix.severity)}"><span class="fx-n">{number}</span>'
        f'<div><b class="fx-t">{_esc(fix.title)}</b><div class="fx-w">{_prose(fix.why)}</div>'
        f'<div class="fx-c">{_prose(fix.call)}</div></div>'
        f'<div class="fx-s">{_esc(_clears(fix))}<br>{names}</div></li>'
    )


@_draws(_Fixes, "html")
def _fixes_html(block: _Fixes, report: _Report) -> str:
    title = f"<h4>{_prose(block.title)}</h4>" if block.title else ""
    items = "".join(_fix_html(number, fix) for number, fix in enumerate(block.fixes, 1))
    return f'<div class="fx">{title}<ol>{items}</ol></div>'


@_draws(_Fixes, "text")
def _fixes_lines(block: _Fixes, report: _Report) -> list[str]:
    lines = ["", f"-- {block.title} --"] if block.title else [""]
    for number, fix in enumerate(block.fixes, 1):
        mark = " (!)" if fix.severity == "bad" else ""
        lines.append(f"{number:>3}  {fix.title}{mark}")
        lines.append(f"     {_clears(fix)}: {', '.join(_bucket_list(fix.buckets))}")
        lines += textwrap.wrap(fix.why, _FIX_TEXT_WIDTH, initial_indent="     ", subsequent_indent="     ",
                               break_long_words=False, break_on_hyphens=False)
        lines.append(f"     -> {fix.call}")
    return lines


def _share_bar(share: float) -> str:
    """
    A bucket's share of the account's size as a bar: at least a sliver when it holds anything.
    """
    percent = max(share * 100, 1.0) if share > 0 else 0.0
    return f'<span class="bar"><b style="width:{percent:.1f}%"></b></span>'


def _grid_cells(row: _GridRow) -> str:
    cells = [f'<div class="cgb"><b title="{_esc(row.bucket)}">{_esc(row.bucket)}</b><span>{_esc(row.region)}</span></div>']
    for check in row.checks:
        tip = f' title="{_esc(check.reason)}"' if check.reason else ""
        cells.append(f'<div class="cgc {_esc(check.state)}"{tip}>{_esc(check.word)}</div>')
    cells.append(f'<div class="cgs">{_share_bar(row.share)}<span>{_esc(row.size)} · {_esc(row.cost)}</span></div>')
    return "".join(cells)


def _grid_html(columns: tuple[str, ...], rows: list[_GridRow], *, headers: bool) -> str:
    template = _GRID_COLUMNS.format(checks=len(columns))
    head = ""
    if headers:
        names = ["Bucket", *columns, "Size · $/month"]
        head = "".join(f'<div class="cgh">{_esc(name)}</div>' for name in names)
    body = "".join(_grid_cells(row) for row in rows)
    return f'<div class="cg" style="grid-template-columns:{template}">{head}{body}</div>'


def _passing_line(passing: list[_GridRow]) -> str:
    """
    '1 bucket passes every check: acme-logs'.
    """
    names = ", ".join(_bucket_list([row.bucket for row in passing]))
    verb = "passes" if len(passing) == 1 else "pass"
    return f"{len(passing)} bucket{'' if len(passing) == 1 else 's'} {verb} every check: {names}"


@_draws(_CheckGrid, "html")
def _check_grid_html(block: _CheckGrid, report: _Report) -> str:
    title = f"<h4>{_prose(block.title)}</h4>" if block.title else ""
    grid = _grid_html(block.columns, block.rows, headers=True) if block.rows else ""
    more = f'<div class="more">and {block.more:,} more with problems</div>' if block.more else ""
    passing = ""
    if block.passing:
        folded = _grid_html(block.columns, block.passing, headers=not block.rows)
        passing = f'<details class="cgp"><summary>{_esc(_passing_line(block.passing))}</summary>{folded}</details>'
    return f"{title}{grid}{more}{passing}"


def _grid_table(block: _CheckGrid) -> _Table:
    """
    The grid as a plain table for text mode, a problem marked (!).
    """
    rows = []
    for row in block.rows:
        words = [f"{check.word}{_TEXT_MARKS.get(check.state, '')}" for check in row.checks]
        rows.append([row.bucket, row.region, *words, row.size, row.cost])
    headers = ["Bucket", "Region", *block.columns, "Size", "$/month"]
    return _Table(headers, rows, title=block.title, max_rows=0, sortable=False)


@_draws(_CheckGrid, "text")
def _check_grid_lines(block: _CheckGrid, report: _Report) -> list[str]:
    lines = _TEXT[_Table](_grid_table(block), report) if block.rows else ["", f"-- {block.title} --"]
    if block.more:
        lines.append(f"and {block.more:,} more with problems")
    if block.passing:
        lines.append(f"✓ {_passing_line(block.passing)}")
    return lines


_FRAME_COLUMNS = 40

_FRAME_CELL_CHARS = 120

_PLAIN_CELLS = (bool, int, float, str)


def _frame_cell(value: Any) -> Any:
    """
    A DataFrame's cell as a table cell on the page: a number, text or flag as it is (a missing value as null),
    anything else (a time, a list, a nested record) as the text pandas would show, cut to _FRAME_CELL_CHARS.
    """
    if hasattr(value, "item"):
        try:
            value = value.item()
        except (TypeError, ValueError):
            pass
    if value is None or isinstance(value, _PLAIN_CELLS):
        return json_value(value)
    text = str(value)
    return text if len(text) <= _FRAME_CELL_CHARS else text[:_FRAME_CELL_CHARS - 1] + "…"


def _frame_table(block: _Frame, report: _Report) -> _Table:
    """
    A _Frame as the table the page draws: its first _FRAME_COLUMNS columns and the rows the report shows.
    """
    frame = block.df.iloc[:, :_FRAME_COLUMNS]
    if report.max_rows:
        frame = frame.head(report.max_rows)
    headers = [str(column) for column in frame.columns]
    rows = [[_frame_cell(value) for value in row] for row in frame.itertuples(index=False, name=None)]
    return _Table(headers, rows, title=block.title, max_rows=0)


@_draws(_Frame, "json")
def _frame_json(block: _Frame, report: _Report) -> dict[str, Any]:
    return {**_block_json(_frame_table(block, report), report), "label": block.title}


def _picture_json(picture: Picture) -> dict[str, Any]:
    """
    A picture as the page draws it: its bytes in base64, its type ('' when a browser can't show it), its label and
    description, and its size in pixels when it could be read (0 otherwise), so its place is kept while it loads.
    """
    info = _image_info(picture.data) or {}
    return {"label": picture.label, "alt": picture.alt, "mime": picture.mime,
            "data": base64.b64encode(picture.data).decode("ascii") if picture.mime else "",
            "size": human_size(len(picture.data)), "width": info.get("width") or 0, "height": info.get("height") or 0}


@_draws(_Image, "json")
def _image_json(block: _Image, report: _Report) -> dict[str, Any]:
    return {"kind": "image", "mime": block.mime, "data": base64.b64encode(block.data).decode("ascii"),
            "size": human_size(len(block.data)), "label": "Picture"}


@_draws(_Link, "json")
def _link_json(block: _Link, report: _Report) -> dict[str, Any]:
    return {"kind": "link", "url": block.url, "text": block.label, "label": block.label}


@_draws(_Media, "json")
def _media_json(block: _Media, report: _Report) -> dict[str, Any]:
    return {"kind": "media", "media": block.kind, "url": block.url, "mime": block.mime,
            "label": "Video" if block.kind == "video" else "Sound"}


@_draws(_Pages, "json")
def _pages_json(block: _Pages, report: _Report) -> dict[str, Any]:
    return {"kind": "pages", "title": block.title, "pictures": [_picture_json(each) for each in block.pictures],
            "label": block.title}


def _flow_item_json(role: str, value: Any) -> dict[str, Any]:
    """
    One _Flow item as the page draws it: {role, text} for a heading, paragraph, list item, page start or a line about
    what isn't shown (a list item that starts with its own number says so, numbered), {role: 'table', rows} and
    {role: 'picture', picture}.
    """
    if role == "table":
        return {"role": role, "rows": [[str(cell) for cell in row] for row in value]}
    if role == "picture":
        return {"role": role, "picture": _picture_json(value)}
    item = {"role": role, "text": str(value)}
    if role == "li":
        item["numbered"] = bool(_LIST_NUMBER.match(str(value)))
    return item


@_draws(_Flow, "json")
def _flow_json(block: _Flow, report: _Report) -> dict[str, Any]:
    return {"kind": "flow", "title": block.title, "items": [_flow_item_json(role, value) for role, value in block.items],
            "label": block.title or "Document"}


def _fix_json(number: int, fix: Fix) -> dict[str, Any]:
    return {"number": number, "key": fix.key, "title": fix.title, "severity": fix.severity,
            "why_parts": _prose_parts(fix.why), "call_parts": _prose_parts(fix.call), "clears": _clears(fix),
            "warnings": fix.clears, "bucket_count": len(fix.buckets),
            "buckets": _bucket_list(fix.buckets)}


@_draws(_Fixes, "json")
def _fixes_json(block: _Fixes, report: _Report) -> dict[str, Any]:
    return {"kind": "fixes", "title": block.title, "title_parts": _prose_parts(block.title),
            "items": [_fix_json(number, fix) for number, fix in enumerate(block.fixes, 1)], "label": block.title}


def _grid_row_json(row: _GridRow) -> dict[str, Any]:
    checks = [{"column": check.column, "state": check.state, "word": check.word, "reason": check.reason}
              for check in row.checks]
    return {"bucket": row.bucket, "region": row.region, "checks": checks, "size": row.size, "cost": row.cost,
            "share": row.share}


@_draws(_CheckGrid, "json")
def _check_grid_json(block: _CheckGrid, report: _Report) -> dict[str, Any]:
    passing = [_grid_row_json(row) for row in block.passing]
    return {"kind": "check_grid", "title": block.title, "title_parts": _prose_parts(block.title),
            "columns": list(block.columns), "rows": [_grid_row_json(row) for row in block.rows],
            "passing": passing, "passing_line": _passing_line(block.passing) if block.passing else "",
            "more": block.more, "label": block.title}




@dataclass
class _PolicyStatements:
    """
    A bucket policy's statements, each as its sentence, then who (grouped by account), what it lets them read and
    change, and where (see summarize_statements).
    """

    statements: list[StatementSummary]
    title: str = ""


@dataclass
class _AccessGrid:
    """
    Every statement merged into one grid: a row per principal under its account, a dot per kind of action it may
    use, and where (see access_grid).
    """

    grid: AccessGrid
    title: str = ""


_OPEN_GROUP_NAMES = 8

_CELL_WORDS = {"allow": "allowed", "if": "allowed only when its conditions hold", "deny": "denied", "": "not allowed"}

_CELL_TEXT = {"allow": "yes", "if": "if", "deny": "DENY", "": ""}

_POLICY_TEXT_WIDTH = 100


def _group_head(group: WhoGroup) -> str:
    """
    'another account 999988887777 · 6 roles'.
    """
    account = f" {group.account}" if group.account else ""
    counted = f" · {group.counted}" if group.counted else ""
    return f"{group.label}{account}{counted}"


def _group_html(group: WhoGroup) -> str:
    if group.label == EVERYONE:
        names = _esc(", ".join(group.names))
        return f'<div class="pol-g {group.tone}"><b>{names}</b><i class="pol-tag">{_esc(group.label)}</i></div>'
    is_open = " open" if len(group.names) <= _OPEN_GROUP_NAMES or group.tone else ""
    account = f"<code>{_esc(group.account)}</code>" if group.account else ""
    names = "".join(f"<span>{_esc(name)}</span>" for name in group.names)
    return (f'<details class="pol-g {group.tone}"{is_open}><summary><b>{_esc(group.counted)}</b>{account}'
            f'<i class="pol-tag">{_esc(group.label)}</i></summary><div class="pol-names">{names}</div></details>')


def _can_labels(summary: StatementSummary) -> tuple[str, str]:
    """
    What the two lists of actions are called: what a Deny takes away, or what an Allow lets read and change.
    """
    if summary.effect == "Deny":
        return "Can't read", "Can't change"
    return "Read", "Change"


def _can_html(summary: StatementSummary) -> str:
    reading, changing = _can_labels(summary)
    parts = []
    if summary.reads:
        parts.append(f'<div class="pol-can"><small>{reading}</small>{_esc(", ".join(summary.reads))}</div>')
    if summary.changes:
        parts.append(f'<div class="pol-can chg"><small>{changing}</small>{_esc(", ".join(summary.changes))}</div>')
    if summary.covered_actions:
        parts.append(f'<p class="pol-q">Also listed, already covered: {_esc(", ".join(summary.covered_actions))}</p>')
    return "".join(parts)


def _where_html(summary: StatementSummary) -> str:
    places = "".join(f"<li>{_esc(place)}</li>" for place in summary.where)
    covered = ""
    if summary.covered_resources:
        listed = "".join(f"<li>{_esc(place)}</li>" for place in summary.covered_resources)
        count = len(summary.covered_resources)
        covered = (f'<details class="pol-q"><summary>{count:,} more already covered, so they change nothing'
                   f"</summary><ul>{listed}</ul></details>")
    return f'<ul class="pol-on">{places}</ul>{covered}'


def _statement_html(summary: StatementSummary) -> str:
    effect = summary.effect.lower()
    when = "only when " + "; ".join(summary.conditions) if summary.conditions else "no conditions"
    groups = "".join(_group_html(group) for group in summary.groups)
    return (f'<section class="pol-s {summary.tone}"><div class="pol-h"><span class="pol-e {effect}">'
            f'{_esc(summary.effect)}</span><span>Statement {_esc(summary.sid)} · {_esc(when)}</span></div>'
            f'<p class="pol-say">{_esc(summary.sentence)}</p><div class="pol-cols">'
            f"<div><h5>Who</h5>{groups}</div><div><h5>Can</h5>{_can_html(summary)}</div>"
            f"<div><h5>On</h5>{_where_html(summary)}</div></div></section>")


@_draws(_PolicyStatements, "html")
def _policy_statements_html(block: _PolicyStatements, report: _Report) -> str:
    title = f"<h4>{_prose(block.title)}</h4>" if block.title else ""
    return f'{title}<div class="pol">{"".join(_statement_html(each) for each in block.statements)}</div>'


def _wrapped(label: str, text: str) -> list[str]:
    """
    '  Who:  a, b, c ...' wrapped under its label, so a long list stays readable in a terminal.
    """
    lead = f"  {label:<14}"
    wrapped = textwrap.wrap(text, _POLICY_TEXT_WIDTH, initial_indent=lead, subsequent_indent=" " * len(lead),
                            break_on_hyphens=False)
    return wrapped or [lead]


def _statement_lines(summary: StatementSummary) -> list[str]:
    mark = _TEXT_MARKS.get(summary.tone, "")
    lines = ["", f"Statement {summary.sid} · {summary.effect}{mark}"]
    lines += textwrap.wrap(summary.sentence, _POLICY_TEXT_WIDTH, initial_indent="  ", subsequent_indent="  ",
                           break_on_hyphens=False)
    for number, group in enumerate(summary.groups):
        warned = _TEXT_MARKS.get(group.tone, "")
        lines += _wrapped("Who:" if number == 0 else "", f"{_group_head(group)}{warned}: {', '.join(group.names)}")
    reading, changing = _can_labels(summary)
    if summary.reads:
        lines += _wrapped(f"{reading}:", ", ".join(summary.reads))
    if summary.changes:
        lines += _wrapped(f"{changing}:", ", ".join(summary.changes))
    lines += _wrapped("On:", ", ".join(summary.where))
    if summary.conditions:
        lines += _wrapped("Only when:", "; ".join(summary.conditions))
    covered = summary.covered_actions + summary.covered_resources
    if covered:
        lines += _wrapped("Also listed:", f"{', '.join(covered)} (already covered by another entry)")
    return lines


@_draws(_PolicyStatements, "text")
def _policy_statements_lines(block: _PolicyStatements, report: _Report) -> list[str]:
    lines = ["", f"-- {block.title} --"] if block.title else []
    for summary in block.statements:
        lines += _statement_lines(summary)
    return lines


def _summary_json(summary: StatementSummary) -> dict[str, Any]:
    groups = [{"label": group.label, "account": group.account, "names": group.names, "tone": group.tone,
               "counted": group.counted} for group in summary.groups]
    return {"sid": summary.sid, "effect": summary.effect, "sentence": summary.sentence, "groups": groups,
            "reads": summary.reads, "changes": summary.changes, "where": summary.where,
            "conditions": summary.conditions, "covered_actions": summary.covered_actions,
            "covered_resources": summary.covered_resources, "tone": summary.tone}


@_draws(_PolicyStatements, "json")
def _policy_statements_json(block: _PolicyStatements, report: _Report) -> dict[str, Any]:
    return {"kind": "policy_statements", "title": block.title, "title_parts": _prose_parts(block.title),
            "statements": [_summary_json(summary) for summary in block.statements],
            "label": block.title or "Bucket policy"}


def _grid_groups(grid: AccessGrid) -> list[tuple[str, str, list[AccessRow]]]:
    """
    The grid's rows in runs that share a group and account: (group, account, rows).
    """
    runs: list[tuple[str, str, list[AccessRow]]] = []
    for row in grid.rows:
        if runs and runs[-1][0] == row.group and runs[-1][1] == row.account:
            runs[-1][2].append(row)
        else:
            runs.append((row.group, row.account, [row]))
    return runs


def _access_dot_html(cell: str, column: str, row: AccessRow) -> str:
    changes = " chg" if column not in READING_KINDS and cell == "allow" else ""
    words = f"{KIND_TITLES.get(column, column)}: {_CELL_WORDS[cell]} ({', '.join(row.sids)})" if cell else ""
    title = f' title="{_esc(words)}"' if words else ""
    return f'<span class="acc-c"><i class="acd {cell or "no"}{changes}"{title}></i></span>'


def _access_row_html(grid: AccessGrid, row: AccessRow) -> str:
    dots = "".join(_access_dot_html(cell, column, row) for cell, column in zip(row.cells, grid.columns))
    return (f'<span class="acc-n {row.tone}" title="{_esc(row.text)}">{_esc(row.name)}</span>{dots}'
            f'<span class="acc-w">{_esc(where_summary(row.where))}</span>')


def _access_group_html(grid: AccessGrid, group: str, account: str, rows: list[AccessRow]) -> str:
    code = f"<code>{_esc(account)}</code>" if account else ""
    counted = kinds_text([row.kind for row in rows])
    count = f"<small>{_esc(counted)}</small>" if group != EVERYONE else ""
    head = f'<span class="acc-g">{code}<i class="pol-tag">{_esc(group)}</i>{count}</span>'
    return head + "".join(_access_row_html(grid, row) for row in rows)


_LEGEND_HTML = ('<div class="acc-key"><span><i class="acd allow"></i>allowed</span>'
                '<span><i class="acd allow chg"></i>allowed, changes data</span>'
                '<span><i class="acd if"></i>only under a condition</span><span><i class="acd deny"></i>denied</span>'
                '<span><i class="acd no"></i>not allowed</span></div>')


@_draws(_AccessGrid, "html")
def _access_grid_html(block: _AccessGrid, report: _Report) -> str:
    grid = block.grid
    title = f"<h4>{_prose(block.title)}</h4>" if block.title else ""
    template = f"minmax(170px,1.5fr) repeat({len(grid.columns)},minmax(52px,64px)) minmax(140px,1.2fr)"
    heads = ["Who", *[KIND_TITLES.get(column, column) for column in grid.columns], "Where"]
    head = "".join(f'<span class="acc-h{" acc-l" if name in ("Who", "Where") else ""}">{_esc(name)}</span>'
                   for name in heads)
    body = "".join(_access_group_html(grid, *run) for run in _grid_groups(grid))
    notes = "".join(f'<p class="pol-q">{_prose(note)}</p>' for note in grid.notes)
    return (f'{title}<div class="acc" style="grid-template-columns:{template}">{head}{body}</div>'
            f"{_LEGEND_HTML}{notes}")


@_draws(_AccessGrid, "text")
def _access_grid_lines(block: _AccessGrid, report: _Report) -> list[str]:
    grid = block.grid
    headers = ["Who", "Account", *[KIND_TITLES.get(column, column) for column in grid.columns], "Where"]
    rows = []
    for row in grid.rows:
        cells = [_CELL_TEXT[cell] for cell in row.cells]
        rows.append([f"{row.name}{_TEXT_MARKS.get(row.tone, '')}", row.account or row.group, *cells,
                     where_summary(row.where)])
    table = _Table(headers, rows, title=block.title, max_rows=0, sortable=False)
    return _TEXT[_Table](table, report) + grid.notes


def _access_row_json(row: AccessRow) -> dict[str, Any]:
    return {"group": row.group, "account": row.account, "name": row.name, "text": row.text, "kind": row.kind,
            "cells": row.cells, "where": row.where, "where_text": where_summary(row.where), "sids": row.sids,
            "tone": row.tone}


@_draws(_AccessGrid, "json")
def _access_grid_json(block: _AccessGrid, report: _Report) -> dict[str, Any]:
    columns = [{"key": column, "title": KIND_TITLES.get(column, column), "changes": column not in READING_KINDS}
               for column in block.grid.columns]
    groups = [{"group": group, "account": account,
               "counted": "" if group == EVERYONE else kinds_text([row.kind for row in rows]),
               "rows": [_access_row_json(row) for row in rows]} for group, account, rows in _grid_groups(block.grid)]
    return {"kind": "access_grid", "title": block.title, "title_parts": _prose_parts(block.title),
            "columns": columns, "groups": groups, "notes": [_prose_parts(note) for note in block.grid.notes],
            "label": block.title or "Access by principal"}
