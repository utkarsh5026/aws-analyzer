"""
The pieces of a page that tell something in order: `walkthrough` (a thing moving from stop to stop, a step at a time,
with a switch between two ways it can go) and `timeline` (what happened when).
"""

from __future__ import annotations

import base64
from functools import lru_cache
from pathlib import Path
from typing import Any

from ..._kit.fmt import _in_zone, _zone_name
from ..._kit.text import _esc
from .reading import PieceError, inline, items_of, moment_of, needed_text, number_of, section, text_of, tone_of

MOST_STOPS = 5
MOST_STEPS = 10
MOST_PATHS = 3
MOST_EVENTS = 20
_SERVICE_ICONS = Path(__file__).parents[2] / "server" / "static" / "icons"
_ICON_OF = {
    "sqs": "messaging", "sns": "messaging", "eventbridge": "messaging", "bedrock_kb": "bedrock",
    "states": "stepfunctions", "step functions": "stepfunctions", "api gateway": "apigateway", "logs": "cloudwatch",
}
_NOT_A_SERVICE = "favicon"


@lru_cache(maxsize=64)
def _icon(service: str) -> str:
    """
    An AWS service's icon as a data: URL (the page can't load one from anywhere), '' for a service without one.
    """
    name = _ICON_OF.get(service, service)
    known = {path.stem: path for path in _SERVICE_ICONS.glob("*.svg") if path.stem != _NOT_A_SERVICE}
    if name not in known:
        return ""
    return f"data:image/svg+xml;base64,{base64.b64encode(known[name].read_bytes()).decode()}"


def service_mark(service: str, name: str) -> str:
    """
    A thing's picture: its service's AWS icon, else its first letter.
    """
    icon = _icon(service.lower())
    return f'<img src="{icon}" alt="">' if icon else f'<span class="aa-stop-mark">{_esc(name[:1].upper())}</span>'


def _stop(stop: dict[str, Any]) -> str:
    name = needed_text(stop, "name", "Each of a walkthrough's stops")
    mark = service_mark(text_of(stop, "service"), name)
    kind = text_of(stop, "kind")
    return f'<li>{mark}<b>{inline(name)}</b>' + (f"<small>{inline(kind)}</small>" if kind else "") + "</li>"


def _step(step: dict[str, Any], stops: int) -> str:
    """
    A step: the stop it happens at (`at`, counted from 1), its title and what happens.
    """
    title = needed_text(step, "title", "Each of a walkthrough's steps")
    at = int(number_of(step.get("at"), f"The step {title!r}: 'at' (which stop it's at, from 1)"))
    if not 1 <= at <= stops:
        raise PieceError(f"The step {title!r} is at stop {at}, but there are {stops}: count them from 1")
    return (f'<li data-at="{at - 1}" class="{tone_of(step)}"><h3>{inline(title)}</h3>'
            f"<p>{inline(text_of(step, 'text'))}</p></li>")


def _path(path: dict[str, Any], *, is_first: bool) -> str:
    stops = items_of(path, "stops", "walkthrough", most=MOST_STOPS)
    steps = items_of(path, "steps", "walkthrough", most=MOST_STEPS)
    drawn = "".join(_stop(stop) for stop in stops)
    told = "".join(_step(step, len(stops)) for step in steps)
    token = _esc(text_of(path, "thing") or "1")
    return (f'<div class="aa-path"{"" if is_first else " data-aa-later"}><ol class="aa-stage" style="--n:{len(stops)}">'
            f'{drawn}<span class="aa-token" aria-hidden="true">{token}</span></ol>'
            f'<ol class="aa-steps">{told}</ol></div>')


def draw_walkthrough(piece: dict[str, Any]) -> str:
    """
    A step-through. Without its script every path and step shows, one under the other.
    """
    paths = items_of(piece, "paths", "walkthrough", most=MOST_PATHS) if piece.get("paths") else [piece]
    names = [needed_text(path, "name", "Each of a walkthrough's paths") for path in paths] if len(paths) > 1 else []
    switch = "".join(f'<button type="button" data-aa-path="{at}" aria-pressed="{str(not at).lower()}">{inline(name)}'
                     "</button>" for at, name in enumerate(names))
    body = (f'<div class="aa-walk" data-aa-walk>{f"<div class=aa-switch>{switch}</div>" if switch else ""}'
            f'{"".join(_path(path, is_first=not at) for at, path in enumerate(paths))}'
            '<div class="aa-controls"><span class="aa-where" aria-live="polite"></span>'
            '<button type="button" data-aa-back>Back</button>'
            '<button type="button" class="aa-go" data-aa-next>Next</button></div></div>')
    return section(piece, body, kind="walkthrough")


def _when(text: str) -> str:
    """
    An event's time: an ISO one in the reports' time zone, other text as it was sent.
    """
    moment = moment_of(text)
    if moment is None:
        return _esc(text)
    shown = _in_zone(moment)
    return f"{shown:%b} {shown.day}, {shown:%H:%M} <i>{_esc(_zone_name(shown))}</i>"


def draw_timeline(piece: dict[str, Any]) -> str:
    """
    What happened, in the order it was sent.
    """
    rows = []
    for event in items_of(piece, "events", "timeline", most=MOST_EVENTS):
        title = needed_text(event, "title", "Each of a timeline's events")
        text = text_of(event, "text")
        rows.append(f'<li class="{tone_of(event)}"><time>{_when(needed_text(event, "when", f"The event {title!r}"))}</time>'
                    f"<div><b>{inline(title)}</b>" + (f"<p>{inline(text)}</p>" if text else "") + "</div></li>")
    return section(piece, f'<ol class="aa-timeline">{"".join(rows)}</ol>', kind="timeline")
