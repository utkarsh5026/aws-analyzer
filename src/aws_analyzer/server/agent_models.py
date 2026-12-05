"""
The Amazon Bedrock models the agent can answer with, for the Agent page's model picker: GET /api/agent/models
[?refresh=true] answers the region's text models grouped by the company that makes them, each with every way to call
it (on demand, each cross-region inference profile that serves it, and your application profiles, each naming the
model it points to), where each sends requests and what each costs, whether the model can call tools (the agent needs
them), which one the agent answers with now, and the three worth offering first (agent/model_picks.py's
quick_picks). The routes are bedrock_chat's models_by_provider, the same as the Models page's.

It reads through the agent's own session (AgentAnalyzer._bedrock_listing: ListFoundationModels and
ListInferenceProfiles), keeps what it read for MODELS_KEPT, and changes nothing; the agent and bedrock_chat are
imported on first use, so the app alone loads neither.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from starlette.concurrency import run_in_threadpool

from .bedrock_models import PROFILES_PERMISSION, CantListModels, PageRoute, _refusal
from .page_parts import page_json

MODELS_KEPT = 600
BEDROCK = "bedrock"


@dataclass
class AgentModel:
    """
    A model the picker lists: its foundation model ID (an application profile's ARN when its model isn't listed),
    name, status, whether the agent answers with it now, whether it can call tools, and every way to call it.
    """

    id: str
    name: str
    status: str
    in_use: bool
    calls_tools: bool
    routes: list[PageRoute]


@dataclass
class AgentCompany:
    """
    One company's models, the newest of each family first and the ones that can't call tools last.
    """

    provider: str
    models: list[AgentModel]


@dataclass
class Pick:
    """
    A model offered first: its kind ('fast', 'balanced', 'capable'), its card's title and why, and its model ID.
    """

    kind: str
    title: str
    why: str
    model_id: str


@dataclass
class AgentModelsPage:
    """
    What the picker shows: the region, when Bedrock was read, the route the agent answers with now ('' when it isn't
    a Bedrock model listed here), the models worth offering first, the companies with their models, and what couldn't
    be read.
    """

    region: str
    read_at: datetime
    in_use: str
    picks: list[Pick]
    providers: list[AgentCompany]
    problems: list[str] = field(default_factory=list)


@dataclass
class _Kept:
    """
    A listing read from Bedrock and when it was read (on the monotonic clock, for MODELS_KEPT).
    """

    listing: Any
    read_at: datetime
    read_when: float


def _route(route: Any) -> PageRoute:
    return PageRoute(route.invoke_id, route.kind, route.label, route.sends_to, route.price_in, route.price_out,
                     route.is_default, route.in_use)


def _model(entry: Any) -> AgentModel:
    from ..agent.model_picks import calls_tools

    return AgentModel(entry.id, entry.name, entry.status, entry.in_use, calls_tools(entry.id),
                      [_route(route) for route in entry.routes])


def _companies(groups: list[Any]) -> list[AgentCompany]:
    """
    The companies as the picker lists them: each model with a way to call it (one that needs an inference profile
    has none when the profiles couldn't be listed), newest first, the ones that can't call tools last, and no company
    left empty.
    """
    from ..agent.model_picks import newness

    companies = []
    for group in groups:
        callable_models = [entry for entry in group.models if entry.routes]
        listed = sorted(callable_models, key=lambda entry: newness(entry.id), reverse=True)
        models = [_model(entry) for entry in listed]
        models.sort(key=lambda model: not model.calls_tools)
        if models:
            companies.append(AgentCompany(group.provider, models))
    return companies


def _in_use_ids(core: Any, models: list[Any]) -> tuple[str, ...]:
    """
    What the agent's Bedrock model is called by, worked out from the listing already read (no other read): its ID
    or profile as given, else what its short name finds; none for another provider or a name the listing hasn't got.
    """
    from .._kit.errors import _Hint
    from ..agent.llm import bedrock_model_id, is_bedrock_profile

    wanted = core.model_id or ""
    if core.provider != BEDROCK or not wanted:
        return ()
    if is_bedrock_profile(wanted):
        return (wanted,)
    try:
        return (bedrock_model_id(wanted, models),)
    except _Hint:
        return ()


def models_page(core: Any, kept: _Kept) -> AgentModelsPage:
    """
    The picker's page from a listing: the routes as the Models page groups them, each model marked for tool use and
    the one in use, and the quick picks. Pure but for the agent's settings it reads.
    """
    from ..agent.model_picks import quick_picks
    from ..bedrock_chat import parse_profiles
    from ..bedrock_chat.analysis.model_routes import models_by_provider

    listing = kept.listing
    profiles = parse_profiles(listing.profiles or [], listing.region)
    in_use = _in_use_ids(core, listing.models)
    groups = models_by_provider(listing.models, profiles, region=listing.region, in_use=in_use)
    companies = _companies(groups)
    picks = [Pick(pick.kind, pick.title, pick.why, pick.model_id) for pick in quick_picks(listing.models)]
    problems = []
    if listing.profiles is None:
        problems.append(f"Couldn't list the inference profiles (it takes {PROFILES_PERMISSION}), so models that need "
                        "one, and your own profiles, aren't listed.")
    in_use_route = next((route.invoke_id for company in companies for model in company.models
                         for route in model.routes if route.in_use), "")
    return AgentModelsPage(listing.region, kept.read_at, in_use_route, picks, companies, problems)


class AgentModels:
    """
    Reads the agent's Bedrock models through the page's AgentView (AgentChats.view), keeping each listing for
    MODELS_KEPT so the picker opens at once the second time.
    """

    def __init__(self, view_of: Callable[[], Any]) -> None:
        self._view_of = view_of
        self._lock = threading.Lock()
        self._kept: _Kept | None = None

    def page(self, *, refresh: bool = False) -> AgentModelsPage:
        """
        The picker's page, read afresh when asked to or when what's kept is older than MODELS_KEPT.
        """
        core = self._view_of().core
        with self._lock:
            kept = self._kept
            is_stale = kept is None or time.monotonic() - kept.read_when > MODELS_KEPT
            if refresh or is_stale:
                kept = _Kept(core._bedrock_listing(), datetime.now(timezone.utc), time.monotonic())
                self._kept = kept
        return models_page(core, kept)


def add_agent_models_route(app: FastAPI, models: AgentModels, check_token: Callable[..., None]) -> None:
    """
    GET /api/agent/models (see the module's docstring): 403 when Bedrock's model list isn't allowed, 502 when
    Bedrock can't be reached.
    """

    @app.get("/api/agent/models", dependencies=[Depends(check_token)])
    async def agent_models(refresh: bool = False) -> dict[str, Any]:
        try:
            return page_json(await run_in_threadpool(models.page, refresh=refresh))
        except (ClientError, BotoCoreError) as exc:
            problem: CantListModels = _refusal(exc)
            raise HTTPException(status_code=problem.status, detail=str(problem)) from exc
