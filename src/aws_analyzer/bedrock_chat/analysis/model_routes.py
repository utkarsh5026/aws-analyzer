"""
Every way to call each model, grouped by the company that makes it: on demand in this region, through each
cross-region inference profile that serves it (this region's geography, Global, ...) and through the application
profiles your account made, each with where it sends requests and what it costs. models() picks one of them per model;
this keeps them all, so a page can show the choice.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..._bedrock.models import InferenceProfile, ModelInfo

ON_DEMAND = "on demand"
CROSS_REGION = "cross-region"
YOURS = "yours"
PROVISIONED_ONLY = "provisioned only"
YOUR_PROFILES = "your inference profile"
GLOBAL = "Global"
THIS_REGION = "This region"

_ROUTE_ORDER = {ON_DEMAND: 0, CROSS_REGION: 1, YOURS: 3}
_NUMBER = re.compile(r"(\d+)")
_AFTER_EVERY_WORD = "\uffff"


@dataclass
class ModelRoute:
    """
    One way to call a model: what to pass as model=, whether it's on demand, a cross-region profile or one of yours,
    its short label ('This region', 'Global', 'Asia Pacific', or your profile's name), the regions requests go to,
    $ per 1M tokens in and out (None when the price table hasn't got it), whether models() calls the model this way
    and whether it's the model in use.
    """

    invoke_id: str
    kind: str
    label: str
    sends_to: str
    price_in: float | None = None
    price_out: float | None = None
    is_default: bool = False
    in_use: bool = False


@dataclass
class ModelEntry:
    """
    A model and every way to call it here, the way models() calls it first.
    """

    id: str
    name: str
    provider: str
    status: str
    routes: list[ModelRoute] = field(default_factory=list)

    @property
    def in_use(self) -> bool:
        """
        Whether one of its routes is the model in use.
        """
        return any(route.in_use for route in self.routes)


@dataclass
class ProviderModels:
    """
    One company's models, the newest of each family first.
    """

    provider: str
    models: list[ModelEntry] = field(default_factory=list)


def _profile_route(profile: InferenceProfile) -> ModelRoute:
    """
    A cross-region or application inference profile as a way to call a model.
    """
    if profile.is_yours:
        return ModelRoute(invoke_id=profile.invoke_id, kind=YOURS, label=profile.name or profile.id,
                          sends_to=profile.sends_to, price_in=profile.price_in, price_out=profile.price_out)
    geography = profile.geography or profile.id.split(".", 1)[0]
    return ModelRoute(invoke_id=profile.invoke_id, kind=CROSS_REGION, label=geography, sends_to=profile.sends_to,
                      price_in=profile.price_in, price_out=profile.price_out)


def _route_rank(route: ModelRoute, geography: str) -> tuple[int, int, str]:
    """
    How routes sort: on demand, this region's geography, Global, other geographies, then yours.
    """
    if route.kind != CROSS_REGION:
        return _ROUTE_ORDER[route.kind], 0, route.label
    place = 0 if route.label == geography else 1 if route.label == GLOBAL else 2
    return _ROUTE_ORDER[CROSS_REGION], place, route.label


def model_routes(model: ModelInfo, profiles: list[InferenceProfile], *, region: str = "",
                 in_use: tuple[str, ...] = ()) -> list[ModelRoute]:
    """
    Every way to call a model: on demand in `region` when models() calls it so, then each inference profile that
    serves it. `in_use` holds what the model in use is called by (its ID and ARN), so its route is marked.
    """
    routes: list[ModelRoute] = []
    if model.via == "on-demand":
        routes.append(ModelRoute(invoke_id=model.id, kind=ON_DEMAND, label=THIS_REGION,
                                 sends_to=region or THIS_REGION.lower(), price_in=model.price_in,
                                 price_out=model.price_out))
    routes += [_profile_route(profile) for profile in profiles if model.id in profile.models]
    geography = next((route.label for route in routes if route.invoke_id == model.invoke_id), "")
    routes.sort(key=lambda route: _route_rank(route, geography))
    for route in routes:
        route.is_default = route.invoke_id == model.invoke_id
        route.in_use = route.invoke_id in in_use
    return routes


def _newest_first(name: str) -> tuple[object, ...]:
    """
    A sort key that keeps families in A to Z order and puts each one's newest version first: 'Claude Haiku 4.5'
    before 'Claude Opus 4.8', 'Claude Opus 4.8' before 4.7, and 'Claude Fable 5.2' before 'Claude Fable 5'.
    """
    parts = _NUMBER.split(name.lower())
    return tuple(-int(part) if part.isdigit() else part or _AFTER_EVERY_WORD for part in parts)


def _model_order(entry: ModelEntry) -> tuple[bool, tuple[object, ...]]:
    return entry.status != "ACTIVE", _newest_first(entry.name)


def _is_your_profile(model: ModelInfo) -> bool:
    return model.provider == YOUR_PROFILES


def models_by_provider(models: list[ModelInfo], profiles: list[InferenceProfile], *, region: str = "",
                       in_use: tuple[str, ...] = ()) -> list[ProviderModels]:
    """
    The models you can call here, each with every way to call it, grouped by company: the company of the model in
    use first, then by name. Models only provisioned throughput can serve are left out, as in models(). Your
    application profiles show as routes of the model they serve, and as a group of their own only when that model
    isn't listed.
    """
    entries: list[ModelEntry] = []
    routed: set[str] = set()
    for model in models:
        if model.via == PROVISIONED_ONLY or _is_your_profile(model):
            continue
        routes = model_routes(model, profiles, region=region, in_use=in_use)
        routed.update(route.invoke_id for route in routes)
        entries.append(ModelEntry(id=model.id, name=model.name or model.id, provider=model.provider,
                                  status=model.status, routes=routes))
    for model in models:
        if _is_your_profile(model) and model.invoke_id not in routed:
            route = ModelRoute(invoke_id=model.invoke_id, kind=YOURS, label=model.name, sends_to="",
                               price_in=model.price_in, price_out=model.price_out, is_default=True,
                               in_use=model.invoke_id in in_use)
            entries.append(ModelEntry(id=model.id, name=model.name, provider="Your inference profiles",
                                      status=model.status, routes=[route]))

    groups: dict[str, ProviderModels] = {}
    for entry in entries:
        groups.setdefault(entry.provider, ProviderModels(entry.provider)).models.append(entry)
    for group in groups.values():
        group.models.sort(key=_model_order)
    return sorted(groups.values(), key=lambda group: (not any(m.in_use for m in group.models),
                                                      group.provider.lower()))
