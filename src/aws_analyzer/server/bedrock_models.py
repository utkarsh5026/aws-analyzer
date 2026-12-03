"""
Bedrock chat's models as data, for the page's own drawing of models(): GET /api/bedrock_chat/models[?match=&refresh=]
answers the text models you can call in the region, grouped by the company that makes them, each with every way to
call it (on demand, each cross-region inference profile that serves it, your application profiles), where each sends
requests and what each costs, and which one is in use. It reads the analyzer's cached ListFoundationModels and
ListInferenceProfiles and changes nothing; the analyzer is imported on first use, so the app alone loads none.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from starlette.concurrency import run_in_threadpool

from .._kit.errors import _error_code, _why
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "bedrock_chat"
PROFILES_PERMISSION = "bedrock:ListInferenceProfiles"
STATUS_OF_CODE = {"AccessDeniedException": 403, "UnrecognizedClientException": 403, "ValidationException": 400}


@dataclass
class PageRoute:
    """
    One way to call a model, as the page draws it.
    """

    invoke_id: str
    kind: str
    label: str
    sends_to: str
    price_in: float | None
    price_out: float | None
    is_default: bool
    in_use: bool


@dataclass
class PageModel:
    """
    A model and every way to call it, the way models() calls it first.
    """

    id: str
    name: str
    status: str
    in_use: bool
    routes: list[PageRoute]


@dataclass
class PageProvider:
    """
    One company's models, the newest of each family first.
    """

    provider: str
    models: list[PageModel]


@dataclass
class ModelsPage:
    """
    The models page: the region, when it was read, the model in use, the companies with their models, the prices'
    basis and what couldn't be read.
    """

    region: str
    read_at: datetime
    match: str
    count: int
    in_use: str
    in_use_name: str
    price_basis: str
    providers: list[PageProvider]
    problems: list[str] = field(default_factory=list)


class CantListModels(Exception):
    """
    A model list Bedrock wouldn't give, in words, with the status the page gets.
    """

    def __init__(self, message: str, status: int) -> None:
        super().__init__(message)
        self.status = status


def _page_model(entry: Any) -> PageModel:
    routes = [PageRoute(route.invoke_id, route.kind, route.label, route.sends_to, route.price_in, route.price_out,
                        route.is_default, route.in_use) for route in entry.routes]
    return PageModel(entry.id, entry.name, entry.status, entry.in_use, routes)


def _in_use_name(providers: list[PageProvider]) -> str:
    for provider in providers:
        for model in provider.models:
            if model.in_use:
                return model.name
    return ""


def _in_use_ids(core: Any) -> tuple[str, ...]:
    """
    What the model in use is called by (its ID and ARN); none when the default can't be resolved here.
    """
    try:
        return tuple(name for name in core.resolve_model() if name)
    except (ValueError, ClientError, BotoCoreError):
        return ()


def _refusal(exc: ClientError | BotoCoreError) -> CantListModels:
    if isinstance(exc, BotoCoreError):
        return CantListModels(f"Bedrock couldn't be reached: {exc}", 502)
    code = _error_code(exc)
    words = _why(code, "bedrock:ListFoundationModels")
    return CantListModels(f"Couldn't list the models ({words}).", STATUS_OF_CODE.get(code, 502))


class BedrockModels:
    """
    Reads the models through the runner's BedrockChatAnalyzer.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner

    def page(self, match: str = "", *, refresh: bool = False) -> ModelsPage:
        from ..bedrock_chat.analysis.model_routes import models_by_provider

        core = self.runner.core(SERVICE)
        view = self.runner.view_beside(SERVICE)
        models = core.models(match or None, refresh=refresh)
        profiles = [] if "profiles" in core.model_errors else core.inference_profiles()
        groups = models_by_provider(models, profiles, region=view._region(), in_use=_in_use_ids(core))
        providers = [PageProvider(group.provider, [_page_model(entry) for entry in group.models]) for group in groups]
        problems = []
        if "profiles" in core.model_errors:
            why = _why(core.model_errors["profiles"], PROFILES_PERMISSION)
            problems.append(f"Couldn't list inference profiles ({why}), so models that need one show no way to "
                            "call them.")
        in_use = next((route.invoke_id for provider in providers for model in provider.models
                       for route in model.routes if route.in_use), "")
        return ModelsPage(
            region=view._region(),
            read_at=datetime.now(timezone.utc),
            match=match,
            count=sum(len(provider.models) for provider in providers),
            in_use=in_use,
            in_use_name=_in_use_name(providers),
            price_basis=view._price_basis(models=True),
            providers=providers,
            problems=problems,
        )


def add_models_route(app: FastAPI, models: BedrockModels, check_token: Callable[..., None]) -> None:
    """
    GET /api/bedrock_chat/models (see the module's docstring).
    """

    @app.get("/api/bedrock_chat/models", dependencies=[Depends(check_token)])
    async def model_list(match: str = "", refresh: bool = False) -> dict[str, Any]:
        try:
            return page_json(await run_in_threadpool(models.page, match, refresh=refresh))
        except (ClientError, BotoCoreError) as exc:
            problem = _refusal(exc)
            raise HTTPException(status_code=problem.status, detail=str(problem)) from exc

