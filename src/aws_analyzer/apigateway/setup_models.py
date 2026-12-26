"""
How an API is set up beyond its routes, for the browser's Why, Test, Check-up and What changed tabs: what a stage
serves (its deployed routes, which can differ from the API's own), its deployments, the headers API Gateway puts on its
own errors, who the API's policy lets in, its usage plans, its custom domains, and the Lambda functions behind it with
who may run them. SetupReads (setup_reads.py) fills an ApiSetup; analysis/ reads it.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from .models import Api, Route, Stage


@dataclass
class Deployment:
    """
    One deployment of an API: when, its description, and the stages it's live on now ([] for an older one: API Gateway
    doesn't keep which stage it went to).
    """

    id: str
    created: datetime | None = None
    description: str = ""
    stages: list[str] = field(default_factory=list)


@dataclass
class GatewayResponse:
    """
    What API Gateway answers by itself for one kind of error (DEFAULT_4XX, UNAUTHORIZED, INTEGRATION_TIMEOUT, ...):
    the headers it adds, by lowercase name.
    """

    type: str
    headers: dict[str, str] = field(default_factory=dict)

    @property
    def allows_browsers(self) -> bool:
        """
        Whether a web page can read this answer: it carries Access-Control-Allow-Origin.
        """
        return "access-control-allow-origin" in self.headers


@dataclass
class UsagePlan:
    """
    A usage plan that covers this API: the stages of it, its rate, burst and quota (None when it sets none), and how
    many API keys it has. The keys' values are never read.
    """

    id: str
    name: str
    stages: list[str] = field(default_factory=list)
    rate: float | None = None
    burst: int | None = None
    quota: int | None = None
    period: str = ""


@dataclass
class Cors:
    """
    An HTTP API's CORS settings: the origins, methods and headers it tells a browser it allows.
    """

    origins: list[str] = field(default_factory=list)
    methods: list[str] = field(default_factory=list)
    headers: list[str] = field(default_factory=list)


@dataclass
class DomainMapping:
    """
    A custom domain that leads to this API: the path under it ('' for its root) and the stage it opens.
    """

    domain: str
    base_path: str
    stage: str


@dataclass
class BackendFunction:
    """
    A Lambda function behind a route: whether it's there, how long it may run, when it was last changed and its
    versions published, and its own policy (who may run it: None when it has none). `errors` names what couldn't be
    read ('function', 'policy', 'versions' -> error code).
    """

    name: str
    region: str = ""
    qualifier: str = ""
    exists: bool | None = None
    timeout_s: int | None = None
    memory_mb: int | None = None
    modified: datetime | None = None
    policy: dict[str, Any] | None = None
    published: list[tuple[str, datetime]] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class ApiSetup:
    """
    Everything read about how an API's stage is set up. `deployed` is the routes the stage serves, None when that
    couldn't be read; `is_always_live` is true when every edit goes live by itself (auto-deploy). `errors` names what
    couldn't be read (part -> error code).
    """

    api: Api
    stage: Stage | None
    deployed: list[Route] | None = None
    is_always_live: bool = False
    deployments: list[Deployment] = field(default_factory=list)
    responses: list[GatewayResponse] = field(default_factory=list)
    policy: dict[str, Any] | None = None
    plans: list[UsagePlan] = field(default_factory=list)
    cors: Cors | None = None
    domains: list[DomainMapping] = field(default_factory=list)
    functions: dict[str, BackendFunction] = field(default_factory=dict)
    account: str = ""
    errors: dict[str, str] = field(default_factory=dict)

    def function_of(self, route: Route) -> BackendFunction | None:
        """
        The Lambda function behind a route, as read; None when it calls none, or one that wasn't read.
        """
        integration = route.integration
        return self.functions.get(integration.function) if integration is not None else None

    def could_read(self, part: str) -> bool:
        """
        Whether a part ('deployed routes', 'usage plans', ...) was read.
        """
        return part not in self.errors
