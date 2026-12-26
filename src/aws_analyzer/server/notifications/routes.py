"""
The notification centre's routes: GET /api/notifications everything kept, newest first, and what's under way; POST /api/notifications/command
{job} keeps that a command finished while its tab wasn't the one shown, and POST /api/notifications/upload {upload}
that an upload did, which only the page knows; POST
/api/notifications/read {ids} marks some as looked at (all of them without ids) and DELETE /api/notifications forgets
them. Each answers the whole list, and nothing here reads AWS.
"""

from __future__ import annotations

import re
from typing import Any, Callable

from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, Field

from ..._kit.fmt import _duration, _utcnow
from ..page_parts import page_json
from .center import BAD_NEWS, COMMAND, GOOD_NEWS, Notification, NotificationCenter
from .errands import UPLOAD, Errand, ended_notification, errand_id
from .transfers import folder_page, transfer_outcome

_MOST_TEXT = 2000
_PAGE_ADDRESS = re.compile(r"#/[^\s]*")


class CommandEnded(BaseModel):
    """
    A command that finished on another tab: its job, the call it ran, the page's address that shows it, and how it went.
    """

    job: str = Field(max_length=_MOST_TEXT)
    service: str = Field(max_length=_MOST_TEXT)
    call: str = Field(max_length=_MOST_TEXT)
    href: str = Field(max_length=_MOST_TEXT)
    seconds: float = Field(ge=0)
    is_failed: bool = False


class UploadEnded(BaseModel):
    """
    An upload the page has done: its own ID for it, the s3:// folder it went to, how many files got there and how many
    didn't, and why the first of those didn't.
    """

    upload: str = Field(max_length=_MOST_TEXT)
    folder: str = Field(max_length=_MOST_TEXT, pattern="^s3://")
    landed: int = Field(ge=0)
    missing: int = Field(ge=0)
    why: str = Field(default="", max_length=_MOST_TEXT)


class ReadAsked(BaseModel):
    """
    The notifications looked at, by ID; None for every one.
    """

    ids: list[str] | None = None


def command_notification(ended: CommandEnded) -> Notification:
    """
    What a finished command says; a ValueError when its address isn't one of the page's own.
    """
    if not _PAGE_ADDRESS.fullmatch(ended.href):
        raise ValueError("That isn't an address of this page.")
    took = _duration(ended.seconds)
    if ended.is_failed:
        tone, title, more, action = BAD_NEWS, "A command failed", f"Stopped with an error after {took}", "See why"
    else:
        tone, title, more, action = GOOD_NEWS, "A report is ready", f"Took {took}", "Open it"
    return Notification(id=f"{COMMAND}|{ended.job}", source=COMMAND, service=ended.service, tone=tone, title=title,
                        more=f"{ended.call} · {more}", href=ended.href, at=_utcnow(), action=action)


def upload_notification(ended: UploadEnded) -> Notification:
    """
    What a finished upload says.
    """
    outcome = transfer_outcome("uploaded", ended.folder, ended.landed, ended.missing, ended.why)
    errand = Errand(UPLOAD, "s3", outcome.title, folder_page(ended.folder))
    return ended_notification(errand_id(UPLOAD, ended.upload), errand, outcome)


def add_notification_routes(app: FastAPI, center: Callable[[], NotificationCenter],
                            check_token: Callable[..., None]) -> None:
    """
    The list, adding a finished command to it, and marking and clearing it.
    """

    @app.get("/api/notifications", dependencies=[Depends(check_token)])
    def notifications() -> dict[str, Any]:
        return page_json(center().shown())

    @app.post("/api/notifications/command", dependencies=[Depends(check_token)])
    def command_ended(ended: CommandEnded) -> dict[str, Any]:
        try:
            center().add(command_notification(ended))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return page_json(center().shown())

    @app.post("/api/notifications/upload", dependencies=[Depends(check_token)])
    def upload_ended(ended: UploadEnded) -> dict[str, Any]:
        center().add(upload_notification(ended))
        return page_json(center().shown())

    @app.post("/api/notifications/read", dependencies=[Depends(check_token)])
    def read(asked: ReadAsked) -> dict[str, Any]:
        center().read(asked.ids)
        return page_json(center().shown())

    @app.delete("/api/notifications", dependencies=[Depends(check_token)])
    def clear() -> dict[str, Any]:
        center().clear()
        return page_json(center().shown())
