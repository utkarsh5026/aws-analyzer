"""
How acme's API Gateway is set up, on top of fake_apigateway's six APIs: what moto doesn't keep or answer (a stage's
export, taken when it was deployed; an HTTP API's export and deployments), and a story for the page's Why, Test,
Check-up and What changed tabs. `tell_story(core, now)` puts it in an analyzer:

    orders-api   prod serves what was deployed 5 days ago; since then GET /orders/{id}/items (orders-items, which nobody
                 let API Gateway run) and a body check on POST /orders were added, which only dev has. Server errors
                 began 3 days ago, right after orders-etl changed.
    legacy-v1    its usage plan covers prod and not v1

`Caller` answers the test calls the page sends as the gates would (no token 401, no route 403, a function that lets
nobody in 500), writing each one's line in the stage's access log and its Lambda run's.
"""

from __future__ import annotations

import base64
import io
import json
import time
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any
from urllib.parse import parse_qs, urlsplit

import boto3

from fake_apigateway import ACCOUNT, REGION, _lambda_proxy, _put, _rest_method, _zip

INTEGRATION = "x-amazon-apigateway-integration"

VALIDATOR = "x-amazon-apigateway-request-validator"

COLD_SECONDS = 0.45

USUAL_SECONDS = 0.09

REFUSED_SECONDS = 0.008

LATE = {"orders-api": [310, 290, 305, 8_900, 18_400, 19_600, 13_399]}


def _schemes(authorizers: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """
    A REST API's authorizers as its export's security schemes, by authorizer ID, each under the authorizer's name.
    """
    kinds = {"COGNITO_USER_POOLS": "cognito_user_pools"}
    return {item["id"]: {"name": item["name"], "scheme": {
        "type": "apiKey", "name": "Authorization", "in": "header",
        "x-amazon-apigateway-authtype": kinds.get(item["type"], "custom"),
        "x-amazon-apigateway-authorizer": {"type": item["type"].lower()}}} for item in authorizers}


def _operation(method: dict[str, Any], schemes: dict[str, dict[str, Any]]) -> dict[str, Any]:
    operation: dict[str, Any] = {"responses": {}}
    needs: dict[str, list[str]] = {}
    if method.get("authorizerId") in schemes:
        needs[schemes[method["authorizerId"]]["name"]] = list(method.get("authorizationScopes") or [])
    if method.get("authorizationType") == "AWS_IAM":
        needs["sigv4"] = []
    if method.get("apiKeyRequired"):
        needs["api_key"] = []
    if needs:
        operation["security"] = [needs]
    integration = method.get("methodIntegration")
    if integration:
        kept = ("uri", "timeoutInMillis", "credentials", "connectionType")
        operation[INTEGRATION] = {"type": integration["type"].lower(),
                                  **{key: integration[key] for key in kept if integration.get(key)}}
    if method.get("requestValidatorId"):
        operation[VALIDATOR] = "body"
    return operation


def export_rest(ag: Any, api: str) -> dict[str, Any]:
    """
    A REST API as it is now, as GetExport writes it (OpenAPI 3 with API Gateway's extensions).
    """
    schemes = _schemes(ag.get_authorizers(restApiId=api).get("items", []))
    paths: dict[str, Any] = {}
    for resource in ag.get_resources(restApiId=api, embed=["methods"], limit=500)["items"]:
        for verb, method in (resource.get("resourceMethods") or {}).items():
            key = "x-amazon-apigateway-any-method" if verb == "ANY" else verb.lower()
            paths.setdefault(resource["path"], {})[key] = _operation(method, schemes)
    named = {each["name"]: each["scheme"] for each in schemes.values()}
    named |= {"sigv4": {"type": "apiKey", "name": "Authorization", "in": "header",
                        "x-amazon-apigateway-authtype": "awsSigv4"},
              "api_key": {"type": "apiKey", "name": "x-api-key", "in": "header"}}
    return {"openapi": "3.0.1", "paths": paths, "components": {"securitySchemes": named}}


def export_http(v2: Any, api: str) -> dict[str, Any]:
    """
    An HTTP API as it is now, as ExportApi writes it.
    """
    names = {}
    for route in v2.get_routes(ApiId=api)["Items"]:
        guard = route.get("AuthorizerId")
        if guard and guard not in names:
            names[guard] = v2.get_authorizer(ApiId=api, AuthorizerId=guard)["Name"]
    targets = {each["IntegrationId"]: each for each in v2.get_integrations(ApiId=api)["Items"]}
    paths: dict[str, Any] = {}
    for route in v2.get_routes(ApiId=api)["Items"]:
        verb, _, path = route["RouteKey"].partition(" ")
        target = targets[route["Target"].split("/")[1]]
        operation = {"responses": {}, INTEGRATION: {
            "type": target["IntegrationType"].lower(), "uri": target.get("IntegrationUri", ""),
            "timeoutInMillis": target.get("TimeoutInMillis", 30_000)}}
        if route.get("AuthorizerId"):
            operation["security"] = [{names[route["AuthorizerId"]]: []}]
        key = "x-amazon-apigateway-any-method" if verb == "ANY" else verb.lower()
        paths.setdefault(path or f"/{verb}", {})[key] = operation
    schemes = {name: {"type": "oauth2", "x-amazon-apigateway-authorizer": {"type": "jwt"}} for name in names.values()}
    return {"openapi": "3.0.1", "paths": paths, "components": {"securitySchemes": schemes}}


class _Beside:
    """
    moto's client with some of its operations answered here.
    """

    def __init__(self, client: Any):
        self._client = client

    def __getattr__(self, name: str) -> Any:
        return getattr(self._client, name)


class SetupRest(_Beside):
    """
    moto's apigateway client, whose exports are what each stage was deployed with (`served`: (API, stage) -> document,
    the API as it is now for one not there) and whose deployments have the dates and words in `dated` (ID -> both).
    """

    def __init__(self, client: Any):
        super().__init__(client)
        self.served: dict[tuple[str, str], dict[str, Any]] = {}
        self.dated: dict[str, tuple[datetime, str]] = {}

    def get_export(self, restApiId: str, stageName: str, **_params: Any) -> dict[str, Any]:
        document = self.served.get((restApiId, stageName)) or export_rest(self._client, restApiId)
        return {"body": io.BytesIO(json.dumps(document).encode())}

    def get_deployments(self, **params: Any) -> dict[str, Any]:
        answer = self._client.get_deployments(**params)
        for item in answer.get("items", []):
            if item["id"] in self.dated:
                item["createdDate"], item["description"] = self.dated[item["id"]]
        return answer


class SetupV2(_Beside):
    """
    moto's apigatewayv2 client with what it lacks: ExportApi, GetDeployments (none kept).
    """

    def export_api(self, ApiId: str, **_params: Any) -> dict[str, Any]:
        return {"body": io.BytesIO(json.dumps(export_http(self._client, ApiId)).encode())}

    def get_deployments(self, **_params: Any) -> dict[str, Any]:
        return {"Items": []}


class Backends(_Beside):
    """
    A LambdaAnalyzer that also knows the functions behind acme's other APIs (moto has only orders-api's), each with
    `seconds` to run and a policy that lets its API in.
    """

    def __init__(self, core: Any, seconds: dict[str, int], changed: datetime):
        super().__init__(core)
        self._seconds = seconds
        self._changed = changed

    def function(self, ref: str, region: str | None = None) -> Any:
        if ref not in self._seconds:
            return self._client.function(ref, region=region)
        return SimpleNamespace(timeout=self._seconds[ref], memory=256, last_modified=self._changed)

    def policy(self, name: str, region: str | None = None, qualifier: str | None = None) -> dict[str, Any] | None:
        if name not in self._seconds:
            return self._client.policy(name, region, qualifier=qualifier)
        return {"Statement": [{"Effect": "Allow", "Principal": {"Service": "apigateway.amazonaws.com"},
                               "Action": "lambda:InvokeFunction"}]}

    def versions(self, name: str, region: str | None = None) -> list[Any]:
        return [] if name in self._seconds else self._client.versions(name, region)


OTHERS = {"search-q": 10, "partners-list": 10, "partners-get": 10, "partners-put": 15, "partners-admin": 30,
          "chat-auth": 5, "chat-connect": 5, "chat-msg": 10, "reports": 25}


def add_clients(core: Any) -> SetupRest:
    """
    An analyzer's API Gateway clients, with what moto lacks.
    """
    rest = SetupRest(core.client)
    core._clients["apigateway"] = rest
    core._clients["apigatewayv2"] = SetupV2(core._v2())
    return rest


def _resource(ag: Any, api: str, path: str) -> str:
    items = ag.get_resources(restApiId=api, limit=500)["items"]
    return next(item["id"] for item in items if item["path"] == path)


def _made_function(name: str) -> None:
    role = boto3.client("iam", region_name=REGION).get_role(RoleName="apigw-fns")["Role"]["Arn"]
    boto3.client("lambda", region_name=REGION).create_function(
        FunctionName=name, Runtime="python3.13", Role=role, Handler="app.handler", Code={"ZipFile": _zip()}, Timeout=10)


def _changed_at(name: str, when: datetime, version: str = "$LATEST") -> None:
    """
    moto stamps a function with the time it's made; this one (or one of its versions) was last changed at `when`.
    """
    from moto.awslambda.models import lambda_backends

    lambda_backends[ACCOUNT][REGION].get_function(name, version).last_modified = (
        when.strftime("%Y-%m-%dT%H:%M:%S.000+0000"))


def let_in(function: str, api: str, end: str) -> None:
    """
    Lets an API run a function, for the methods and paths in `end` ('POST/orders').
    """
    boto3.client("lambda", region_name=REGION).add_permission(
        FunctionName=function, StatementId=f"api-{uuid.uuid4().hex[:8]}", Action="lambda:InvokeFunction",
        Principal="apigateway.amazonaws.com", SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{api}/*/{end}")


def edit_orders(ag: Any, api: str) -> None:
    """
    The edits made to orders-api since prod was deployed: a route for an order's items, whose function lets nobody in,
    and a check of the body on POST /orders.
    """
    guard = ag.get_authorizers(restApiId=api)["items"][0]["id"]
    cognito = {"authorizationType": "COGNITO_USER_POOLS", "authorizerId": guard}
    items = ag.create_resource(restApiId=api, parentId=_resource(ag, api, "/orders/{id}"), pathPart="items")["id"]
    _rest_method(ag, api, items, "GET", _lambda_proxy("orders-items"), **cognito)
    checks = ag.create_request_validator(restApiId=api, name="body", validateRequestBody=True)["id"]
    _rest_method(ag, api, _resource(ag, api, "/orders"), "POST", _lambda_proxy("orders-etl"),
                 requestValidatorId=checks, **cognito)


def tell_story(core: Any, now: datetime) -> None:
    """
    Puts the story in an analyzer over fake_apigateway's APIs (see the module's docstring).
    """
    ag = boto3.client("apigateway", region_name=REGION)
    ids = {item["name"]: item["id"] for item in ag.get_rest_apis(limit=500)["items"]}
    orders = ids["orders-api"]
    rest = add_clients(core)
    _rest_method(ag, orders, _resource(ag, orders, "/orders"), "OPTIONS", {"type": "MOCK"})
    rest.served[(orders, "prod")] = export_rest(ag, orders)
    edit_orders(ag, orders)
    _made_function("orders-items")
    _changed_at("orders-items", now - timedelta(hours=7))
    _changed_at("orders-read", now - timedelta(days=41))
    for version in core.lambda_core.versions("orders-etl", None):
        _changed_at("orders-etl", now - timedelta(days=30), version.version)
    for function, end in (("orders-read", "GET/orders*"), ("orders-etl", "POST/orders")):
        let_in(function, orders, end)
    stages = {item["stageName"]: item["deploymentId"] for item in ag.get_stages(restApiId=orders)["item"]}
    rest.dated = {stages["prod"]: (now - timedelta(days=5, hours=2), "Let web pages call /orders"),
                  stages["dev"]: (now - timedelta(hours=6), "Order items, not on prod yet")}
    plan = ag.create_usage_plan(name="partners", throttle={"rateLimit": 20.0, "burstLimit": 40},
                                quota={"limit": 100_000, "period": "MONTH"},
                                apiStages=[{"apiId": ids["legacy-v1"], "stage": "prod"}])
    assert plan["id"]
    core._clients["cloudwatch"].numbers["orders-api"].daily_5xx = LATE["orders-api"]
    core._lambda_core = Backends(core.lambda_core, OTHERS, now - timedelta(days=60))
    core.api_transport = Caller(core)


def _ends(token: str) -> float | None:
    parts = token.rsplit(" ", 1)[-1].split(".")
    if len(parts) != 3:
        return None
    try:
        return json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4))).get("exp")
    except ValueError:
        return None


ANSWERS = {
    "/health": {"status": "ok"},
    "/orders": {"orders": [{"id": "A-10293", "status": "packed", "total": 84.5},
                           {"id": "A-10294", "status": "shipped", "total": 19.0}], "next": None},
    "/orders/{id}": {"id": "A-10293", "status": "packed", "total": 84.5, "lines": 3},
    "/search": {"results": [{"id": "sku-118", "name": "Rain jacket"}], "took_ms": 41},
}


class Caller:
    """
    Answers a test call as acme's APIs would, in place of the internet (ApiCaller sends through it): the gates in order,
    then a canned answer. The first call to a function is slow, as a cold start is. Each call is a line in its stage's
    access log, and a run in its function's.
    """

    def __init__(self, core: Any):
        self.core = core
        self.warm: set[str] = set()
        self.sent: list[Any] = []

    def __call__(self, request: Any) -> Any:
        from aws_analyzer.apigateway.analysis.testing import TestAnswer

        self.sent.append(request)
        started = time.perf_counter()
        api, stage, route, params = self._place(request.url)
        status, body, error_type = self._gates(api, stage, route, request, params)
        function = route.integration.function if route is not None and route.integration is not None else ""
        time.sleep(REFUSED_SECONDS)
        if status < 400 or "error" in body:
            time.sleep(USUAL_SECONDS if function in self.warm or not function else COLD_SECONDS)
            self.warm.add(function)
        call, run = str(uuid.uuid4()), str(uuid.uuid4())
        took = (time.perf_counter() - started) * 1000
        self._record(stage, route, {"status": status, "took": took, "call": call, "run": run, "body": body})
        text = json.dumps(body)
        headers = {"content-type": "application/json", "x-amzn-requestid": call, "content-length": str(len(text))}
        if error_type:
            headers["x-amzn-errortype"] = error_type
        elif request.headers.get("origin"):
            headers["access-control-allow-origin"] = request.headers["origin"]
        return TestAnswer(status, took, headers, text, len(text))

    def _place(self, url: str) -> tuple[Any, Any, Any, dict[str, list[str]]]:
        from aws_analyzer.apigateway.analysis.setup import match_route

        parts = urlsplit(url)
        api = self.core.api((parts.hostname or "").split(".")[0])
        first, _, rest = parts.path.lstrip("/").partition("/")
        stage = next((each for each in api.stages if each.name == first), None)
        path = f"/{rest}" if stage is not None else parts.path
        stage = stage or api.stages[0]
        return api, stage, match_route(self.core.deployed_routes(api, stage), "GET", path), parse_qs(parts.query)

    def _gates(self, api: Any, stage: Any, route: Any, request: Any, params: dict[str, Any]) -> tuple[int, Any, str]:
        from aws_analyzer.apigateway.analysis.setup import may_run

        if route is None:
            return (403, {"message": "Missing Authentication Token"}, "MissingAuthenticationTokenException"
                    ) if api.kind == "REST" else (404, {"message": "Not Found"}, "")
        token = request.headers.get("authorization") or "".join(params.get("token", []))
        if route.auth_type not in ("NONE", "AWS_IAM") and not token:
            return 401, {"message": "Unauthorized"}, "UnauthorizedException"
        ends = _ends(token) if token else None
        if ends is not None and ends < time.time():
            return 401, {"message": "The incoming token has expired"}, "ExpiredTokenException"
        if route.api_key_required and not request.headers.get("x-api-key"):
            return 403, {"message": "Forbidden"}, "ForbiddenException"
        function = route.integration.function
        if api.kind == "REST" and function and not may_run(self.core.lambda_core.policy(function, REGION), api, ACCOUNT,
                                                           stage.name, route):
            return 500, {"message": "Internal server error"}, "InternalServerErrorException"
        if urlsplit(request.url).path.endswith("404"):
            return 404, {"error": "There's no order with that id"}, ""
        return 200, ANSWERS.get(route.path, {"ok": True}), ""

    def _record(self, stage: Any, route: Any, seen: dict[str, Any]) -> None:
        if not stage.has_access_log:
            return
        now = datetime.now(timezone.utc)
        ran = seen["status"] in (200, 404) and route is not None
        function = route.integration.function if ran and route.integration is not None else ""
        message = seen["body"].get("message", "-") if isinstance(seen["body"], dict) else "-"
        values = {"$context.requestId": seen["call"], "$context.status": str(seen["status"]),
                  "$context.httpMethod": "GET", "$context.responseLatency": str(round(seen["took"])),
                  "$context.resourcePath": route.path if route is not None else "-",
                  "$context.routeKey": route.key if route is not None else "-",
                  "$context.integration.latency": str(round(seen["took"] * 0.9)) if ran else "-",
                  "$context.integration.requestId": seen["run"] if function else "-", "$context.error.message": message}
        line = {key: values.get(name, "-") for key, name in json.loads(stage.access_log_format).items()}
        _put(stage.access_log_group, [(now, json.dumps(line, separators=(",", ":")))], stream=f"test-{seen['call'][:8]}")
        if function:
            self._record_run(function, seen, now)

    def _record_run(self, function: str, seen: dict[str, Any], now: datetime) -> None:
        rid, took = seen["run"], seen["took"] * 0.88
        began = now - timedelta(milliseconds=took)
        _put(f"/aws/lambda/{function}", [
            (began, f"START RequestId: {rid} Version: $LATEST"),
            (began + timedelta(milliseconds=took / 2), f"[INFO]\t{began.isoformat()}\t{rid}\tread 2 rows from orders"),
            (now, f"END RequestId: {rid}"),
            (now, f"REPORT RequestId: {rid}\tDuration: {took:.2f} ms\tBilled Duration: {round(took) + 1} ms\t"
                  "Memory Size: 128 MB\tMax Memory Used: 64 MB")], stream=f"2026/12/01/[$LATEST]{seen['call'][:12]}")

