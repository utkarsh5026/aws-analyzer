"""
The region the server reads: --region, else the one boto3 finds (AWS_DEFAULT_REGION, the profile's, the notebook's own
on SageMaker). When there is none, almost nothing can be read, so the page asks for it before anything else (GET
/api/catalog's `region` is empty) and POST /api/region sets it for as long as the server runs. It's only ever set
once: every page keeps what it read, so moving a running server to another region would mix the two.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any, Callable

import boto3
from botocore.exceptions import BotoCoreError
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel

if TYPE_CHECKING:
    from .runner import ReportRunner, Settings

_REGION_CODE = re.compile(r"[a-z]{2}(-[a-z]+)+-\d+")
NO_REGION = "No AWS region is set, so there's nowhere to look. Reload the page and pick one."


class RegionAsked(BaseModel):
    """
    The region the page picked, as its code ('eu-west-1').
    """

    region: str


def region_in_use(settings: Settings) -> str:
    """
    The region the Views will read, '' when boto3 finds none. Nothing is asked of AWS. A profile that isn't there
    raises botocore's ProfileNotFound.
    """
    return settings.region or boto3.Session(profile_name=settings.profile).region_name or ""


def region_shown(settings: Settings) -> str:
    """
    region_in_use(), or '' when the profile can't be read either.
    """
    try:
        return region_in_use(settings)
    except BotoCoreError:
        return ""


def add_region_route(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    POST /api/region: sets the region of a server that has none. 400 for text that isn't a region's code, 409 when
    the server reads one already.
    """
    @app.post("/api/region", dependencies=[Depends(check_token)])
    def pick_region(asked: RegionAsked) -> dict[str, Any]:
        region = asked.region.strip().lower()
        if not _REGION_CODE.fullmatch(region):
            raise HTTPException(status_code=400, detail=f"{asked.region!r} isn't a region's code: they look like "
                                                        "us-east-1.")
        current = region_shown(runner.settings)
        if current:
            raise HTTPException(status_code=409, detail=f"This server reads {current} already. To read another, "
                                                        f"start it with aws-analyzer serve --region {region}.")
        runner.read_region(region)
        return {"region": region}
