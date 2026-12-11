"""
Server-Sent Events, the way the page gets what the server pushes: a job's events (jobs.py) and the live streams
(live.py). Each message is `id:` (a job's event number, so an EventSource that reconnects asks for what it missed with
Last-Event-ID), `event:` (its kind) and `data:` (JSON); a comment line every HEARTBEAT_SECONDS keeps the notebook's
proxy and the browser from closing a quiet stream.

The notebook's proxy (jupyter-server-proxy) streams a response only when the request's Accept header is exactly
text/event-stream, which an EventSource sends by itself; anything else arrives in one piece when it ends. A stream
ends with a message the page reads as the end ('done'), never only a closed connection, which an EventSource would
open again. An EventSource can't send a header, so a stream takes the page's token as ?token= too.

A SageMaker notebook instance's proxy holds Server-Sent Events back until they end but passes WebSockets as they
come, so a job's events also go over a WebSocket (socket_message, socket_token): the token is its first message
rather than in the address, and the end is a 'done' message, since that proxy drops the close code.
"""

from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass
from typing import Any

from fastapi import WebSocket

HEARTBEAT_SECONDS = 15.0
STREAM_TYPE = "text/event-stream"
STREAM_HEADERS = {"X-Accel-Buffering": "no", "Cache-Control": "no-store"}
HEARTBEAT = ": still here\n\n"
TOKEN_WAIT_SECONDS = 10.0
WRONG_TOKEN = 1008


@dataclass
class Said:
    """
    One message to the page: its kind, its data and its number (None for a message that isn't one of a job's events).
    """

    kind: str
    data: dict[str, Any]
    number: int | None = None


def socket_message(said: Said | None) -> dict[str, Any]:
    """
    A message as a WebSocket sends it: {number, kind, data}, or {kind: 'heartbeat'} for None.
    """
    if said is None:
        return {"kind": "heartbeat"}
    return {"number": said.number, "kind": said.kind, "data": said.data}


async def socket_hello(socket: WebSocket, is_token: Any) -> dict[str, Any] | None:
    """
    A WebSocket's first message, {"token": ..., ...}, when it comes within TOKEN_WAIT_SECONDS and carries the page's
    token; else None. What else it holds is the page's to say (a live stream's parameters: some proxies drop a
    WebSocket's query string, so the page sends them here too).
    """
    try:
        first = await asyncio.wait_for(socket.receive_text(), timeout=TOKEN_WAIT_SECONDS)
    except TimeoutError:
        return None
    try:
        hello = json.loads(first)
        given = hello.get("token")
    except (ValueError, AttributeError):
        return None
    return hello if isinstance(given, str) and is_token(given) else None


async def socket_token(socket: WebSocket, is_token: Any) -> bool:
    """
    Whether a WebSocket's first message, {"token": ...}, carries the page's token, within TOKEN_WAIT_SECONDS.
    """
    return await socket_hello(socket, is_token) is not None


def sse_message(kind: str, data: dict[str, Any], number: int | None = None) -> str:
    """
    One message: its number (when it has one), its kind and its data as one line of JSON.
    """
    head = f"id: {number}\n" if number is not None else ""
    return f"{head}event: {kind}\ndata: {json.dumps(data, separators=(',', ':'))}\n\n"


def last_seen(header: str | None, after: int | None) -> int:
    """
    The number of the last event the page has (Last-Event-ID when the browser reconnects, else ?after=), 0 for none.
    """
    for given in (header, after):
        if given is None:
            continue
        try:
            return max(0, int(given))
        except ValueError:
            continue
    return 0
