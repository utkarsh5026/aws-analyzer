"""
Reading how an API is set up, for the browser's Why, Test, Check-up and What changed tabs: `_SetupReads`, a mixin of
APIGatewayAnalyzer. `setup()` reads the parts side by side (what the stage serves, from its export; deployments; API
Gateway's own error answers; the API's policy; usage plans; custom domains; each Lambda function behind it with its own
policy), and a part that can't be read is named in the result's `errors` rather than failing the rest. Every read is a
Get: nothing is changed, and no API key's value is ever asked for.
"""

from __future__ import annotations

import json
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.errors import _error_code
from .._kit.preflight import (
    JobAccess, _PermissionAsker, cant_ask_words, cant_tell_who, check_permission, job_access, preflight_of, unasked,
)
from .._kit.resource_policy import policy_says, with_resource_policy

from .analysis.setup import (
    account_of, parse_cors, parse_document, parse_export, parse_gateway_responses, parse_mappings, parse_usage_plans,
    qualifier_of,
)
from .analysis.call_access import call_need
from .models import Api, Route, Stage
from .setup_models import ApiSetup, BackendFunction, Deployment

_MOST_DOMAINS = 20
_MOST_BACKENDS = 20
_MISSING = "ResourceNotFoundException"
_FROM_A_VARIABLE = "$"
NOT_EXPORTED = "NotExported"


def _code(exc: Exception) -> str:
    return _error_code(exc) if isinstance(exc, ClientError) else type(exc).__name__


class _SetupReads(_PermissionAsker):
    """
    An API's setup as one ApiSetup (see the module's docstring).
    """

    client: Any
    lambda_core: Any
    _v2: Callable[[], Any]
    _pages: Callable[..., list[dict[str, Any]]]
    _map: Callable[..., list[Any]]

    def setup(self, api: Api, stage: Stage | None) -> ApiSetup:
        """
        How an API's stage is set up, its parts read side by side.
        """
        found = ApiSetup(api, stage, account=account_of(api), is_always_live=bool(stage and stage.auto_deploy))
        parts = self._rest_parts(found) if api.kind == "REST" else self._v2_parts(found)
        parts.append(("custom domains", lambda: self._read_domains(found)))

        def read(part: tuple[str, Callable[[], None]]) -> None:
            name, fill = part
            try:
                fill()
            except (ClientError, BotoCoreError) as exc:
                found.errors[name] = _code(exc)

        self._map(read, parts)
        self._read_backends(found)
        return found

    def deployed_routes(self, api: Api, stage: Stage) -> list[Route]:
        """
        The routes a stage serves: the API's own when every edit goes live by itself, else the ones in its export.
        """
        if stage.auto_deploy:
            return list(api.routes)
        if api.kind == "REST":
            answer = self.client.get_export(restApiId=api.id, stageName=stage.name, exportType="oas30",
                                            parameters={"extensions": "apigateway"}, accepts="application/json")
        else:
            answer = self._v2().export_api(  # read-only: ExportApi writes the API's own description, as OpenAPI
                ApiId=api.id, StageName=stage.name, Specification="OAS30", OutputType="JSON")
        return parse_export(json.loads(answer["body"].read()))

    def call_access(self, setup: ApiSetup, route: Route, stage: str) -> JobAccess:
        """
        Whether a call to an IAM-guarded route, signed with the credentials this runs on, would be let in: what IAM's
        simulator says of them, put together with the API's own policy. Nothing is called.
        """
        try:
            caller = self._policy_reader().caller()
        except (ClientError, BotoCoreError) as exc:
            need = call_need(setup.api, route, stage, setup.account)
            return job_access(preflight_of(None, unasked([need]), cant_tell_who(exc)))
        need = call_need(setup.api, route, stage, setup.account or caller.account)
        arn = need.resources[0]
        try:
            own = self._simulate(caller.principal, [need.action], arn)[need.action]
        except (ClientError, BotoCoreError) as exc:
            return job_access(preflight_of(caller, unasked([need]), cant_ask_words(exc)))
        says = policy_says(setup.policy, caller.principal, need.action, arn)
        answer = with_resource_policy(own, says, "API", is_read=setup.could_read("policy"))
        return job_access(preflight_of(caller, [check_permission(need, [answer])]))

    def _rest_parts(self, found: ApiSetup) -> list[tuple[str, Callable[[], None]]]:
        api = found.api

        def deployments() -> None:
            items = self._pages(self.client, "get_deployments", "items", restApiId=api.id, limit=500)
            found.deployments = _deployments(api, [
                Deployment(item["id"], item.get("createdDate"), item.get("description") or "") for item in items])

        def responses() -> None:
            items = self._pages(self.client, "get_gateway_responses", "items", restApiId=api.id, limit=500)
            found.responses = parse_gateway_responses(items)

        def policy() -> None:
            found.policy = parse_document(self.client.get_rest_api(restApiId=api.id).get("policy"))

        def plans() -> None:
            found.plans = parse_usage_plans(self._pages(self.client, "get_usage_plans", "items", limit=500), api.id)

        return [("deployed routes", lambda: self._read_deployed(found)), ("deployments", deployments),
                ("error answers", responses), ("policy", policy), ("usage plans", plans)]

    def _v2_parts(self, found: ApiSetup) -> list[tuple[str, Callable[[], None]]]:
        api = found.api

        def deployments() -> None:
            items = self._pages(self._v2(), "get_deployments", "Items", ApiId=api.id)
            found.deployments = _deployments(api, [
                Deployment(item["DeploymentId"], item.get("CreatedDate"), item.get("Description") or "")
                for item in items])

        def cors() -> None:
            found.cors = parse_cors(self._v2().get_api(ApiId=api.id).get("CorsConfiguration"))

        parts = [("deployed routes", lambda: self._read_deployed(found)), ("deployments", deployments)]
        return [*parts, ("CORS settings", cors)] if api.kind == "HTTP" else parts

    def _read_deployed(self, found: ApiSetup) -> None:
        if found.stage is None:
            return
        if found.api.kind == "WEBSOCKET" and not found.is_always_live:
            found.errors["deployed routes"] = NOT_EXPORTED
            return
        found.deployed = self.deployed_routes(found.api, found.stage)

    def _read_domains(self, found: ApiSetup) -> None:
        v2 = self._v2()
        for item in self._pages(v2, "get_domain_names", "Items")[:_MOST_DOMAINS]:
            name = item["DomainName"]
            mappings = self._pages(v2, "get_api_mappings", "Items", DomainName=name)
            found.domains += parse_mappings(name, mappings, found.api.id)

    def _read_backends(self, found: ApiSetup) -> None:
        wanted: dict[str, BackendFunction] = {}
        for route in [*found.api.routes, *(found.deployed or [])]:
            integration = route.integration
            if integration is None or not integration.function or _FROM_A_VARIABLE in integration.function:
                continue
            wanted.setdefault(integration.function, BackendFunction(
                integration.function, integration.function_region, qualifier_of(route)))
        functions = list(wanted.values())[:_MOST_BACKENDS]
        self._map(self._read_backend, functions)
        found.functions = {function.name: function for function in functions}

    def _read_backend(self, function: BackendFunction) -> None:
        """
        One function through the Lambda analyzer: its settings, its policy and when its versions were published.
        """
        region = function.region or None
        try:
            settings = self.lambda_core.function(function.name, region=region)
        except (ClientError, BotoCoreError) as exc:
            function.errors["function"] = _code(exc)
            function.exists = False if _code(exc) == _MISSING else None
            return
        function.exists, function.timeout_s = True, settings.timeout
        function.memory_mb, function.modified = settings.memory, settings.last_modified
        qualifier = None if _FROM_A_VARIABLE in function.qualifier else function.qualifier or None
        try:
            function.policy = self.lambda_core.policy(function.name, region, qualifier=qualifier)
        except (ClientError, BotoCoreError) as exc:
            function.errors["policy"] = _code(exc)
        try:
            versions = self.lambda_core.versions(function.name, region)
            function.published = [(each.version, each.last_modified) for each in versions if each.last_modified]
        except (ClientError, BotoCoreError) as exc:
            function.errors["versions"] = _code(exc)


def _deployments(api: Api, found: list[Deployment]) -> list[Deployment]:
    """
    Deployments newest first, each with the stages it's live on.
    """
    for deployment in found:
        deployment.stages = [stage.name for stage in api.stages if stage.deployment_id == deployment.id]
    dated = [deployment for deployment in found if deployment.created is not None]
    return sorted(dated, key=lambda deployment: deployment.created, reverse=True)
