"""
The notification centre's routes: GET /api/notifications everything kept, newest first, and what's under way; POST /api/notifications/command
{job} keeps that a command finished while its tab wasn't the one shown, and POST /api/notifications/upload {upload}
that an upload did, which only the page knows; POST
/api/notifications/follow {kind, parts} follows something that runs in AWS to its end (follower.py) and DELETE of the
same path ?id= calls that off; POST /api/notifications/read {ids} marks some as looked at (all of them without ids) and DELETE /api/notifications forgets
them. Each answers the whole list, and only following something reads AWS.
"""

from __future__ import annotations

import re
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, Field

from ..._kit.errors import _aws_refusal
from ..._kit.fmt import _duration, _utcnow
from ..page_parts import page_json
from .center import BAD_NEWS, COMMAND, GOOD_NEWS, Notification, NotificationCenter
from .errands import UPLOAD, Errand, ended_notification, errand_id
from .follower import Follower
from .transfers import folder_page, transfer_outcome

_MOST_TEXT = 2000
_MOST_PARTS = 4
_AWS_REFUSED = 502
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


class FollowAsked(BaseModel):
    """
    Something running to be told the end of: its kind and what names it, as endings.py has them.
    """

    kind: str = Field(max_length=_MOST_TEXT)
    parts: list[str] = Field(min_length=1, max_length=_MOST_PARTS)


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


def _follow(follower: Follower, asked: FollowAsked) -> None:
    """
    Follows what was asked for, a refusal answered in words.
    """
    try:
        follower.follow(asked.kind, *asked.parts)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except (ClientError, BotoCoreError) as exc:
        words = _aws_refusal(exc) if isinstance(exc, ClientError) else str(exc)
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_notification_routes(app: FastAPI, center: Callable[[], NotificationCenter], follower: Follower,
                            check_token: Callable[..., None]) -> None:
    """
    The list, adding to it what only the page knows, following something to its end, and marking and clearing it.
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

    @app.post("/api/notifications/follow", dependencies=[Depends(check_token)])
    def follow(asked: FollowAsked) -> dict[str, Any]:
        _follow(follower, asked)
        return page_json(center().shown())

    @app.delete("/api/notifications/follow", dependencies=[Depends(check_token)])
    def forget_follow(id: str) -> dict[str, Any]:  # noqa: A002
        follower.forget(id)
        return page_json(center().shown())

    @app.post("/api/notifications/read", dependencies=[Depends(check_token)])
    def read(asked: ReadAsked) -> dict[str, Any]:
        center().read(asked.ids)
        return page_json(center().shown())

    @app.delete("/api/notifications", dependencies=[Depends(check_token)])
    def clear() -> dict[str, Any]:
        center().clear()
        return page_json(center().shown())
