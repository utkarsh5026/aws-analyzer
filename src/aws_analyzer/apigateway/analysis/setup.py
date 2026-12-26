"""
Reading how an API is set up, pure: a stage's export (the routes it really serves) as Routes, API Gateway's own error
answers, usage plans, custom domains and policies as setup_models' dataclasses, which route a path matches, and whether
a Lambda function's policy lets a route run it.
"""

from __future__ import annotations

import json
import re
from dataclasses import replace
from fnmatch import fnmatchcase
from typing import Any

from ..helpers import DEFAULT_STAGE
from ..models import Api, Authorizer, Route
from ..setup_models import ApiSetup, Cors, DomainMapping, GatewayResponse, UsagePlan
from .parsing import parse_rest_integration

ANY_METHOD = "x-amazon-apigateway-any-method"
INTEGRATION = "x-amazon-apigateway-integration"
VALIDATOR = "x-amazon-apigateway-request-validator"
AUTH = "x-amazon-apigateway-auth"
AUTHORIZER = "x-amazon-apigateway-authorizer"
AUTH_TYPE = "x-amazon-apigateway-authtype"
OPERATIONS = ("get", "post", "put", "patch", "delete", "head", "options", ANY_METHOD)
API_KEY_HEADER = "x-api-key"
RESPONSE_HEADER = "gatewayresponse.header."
API_GATEWAY = "apigateway.amazonaws.com"
INVOKE = "lambda:InvokeFunction"
SAMPLE_VALUE = "x"

_ACCOUNT_RE = re.compile(r"arn:aws[\w-]*:lambda:[\w-]+:(\d{12}):function:")
_QUALIFIER_RE = re.compile(r":function:[^:/]+:([^/]+)/invocations")
_PARAMETER_RE = re.compile(r"\{([^}+]+)(\+?)\}")
_ARN_CONDITIONS = ("arnlike", "arnequals", "stringlike", "stringequals")


def _schemes(document: dict[str, Any]) -> dict[str, Any]:
    components = document.get("components") or {}
    return components.get("securitySchemes") or document.get("securityDefinitions") or {}


def _scheme_auth(name: str, scheme: dict[str, Any]) -> tuple[str, Authorizer | None]:
    """
    How one security scheme of an export lets a caller in: an authorization type as the API's own methods write it,
    and the authorizer it names.
    """
    kind = str(scheme.get(AUTH_TYPE) or "").lower()
    details = scheme.get(AUTHORIZER) or {}
    if kind == "awssigv4" or name == "sigv4":
        return "AWS_IAM", None
    if kind == "cognito_user_pools":
        return "COGNITO_USER_POOLS", Authorizer(name, name, "COGNITO_USER_POOLS")
    if details.get("type") == "jwt" or scheme.get("type") in ("oauth2", "openIdConnect"):
        return "JWT", Authorizer(name, name, "JWT")
    return "CUSTOM", Authorizer(name, name, str(details.get("type") or "TOKEN").upper())


def _is_api_key(scheme: dict[str, Any]) -> bool:
    is_plain = not scheme.get(AUTH_TYPE) and not scheme.get(AUTHORIZER)
    return scheme.get("type") == "apiKey" and is_plain and str(scheme.get("name", "")).lower() == API_KEY_HEADER


def _exported_route(document: dict[str, Any], path: str, method: str, operation: dict[str, Any]) -> Route:
    route = Route("ANY" if method == ANY_METHOD else method.upper(), path)
    if path == f"/{DEFAULT_STAGE}":
        route.method, route.path = "", DEFAULT_STAGE
    schemes = _schemes(document)
    for needed in operation.get("security") or []:
        for name, scopes in needed.items():
            scheme = schemes.get(name) or {}
            if _is_api_key(scheme) or name == "api_key":
                route.api_key_required = True
                continue
            route.auth_type, route.authorizer = _scheme_auth(name, scheme)
            route.scopes = list(scopes or [])
    if str((operation.get(AUTH) or {}).get("type", "")).upper() == "AWS_IAM":
        route.auth_type = "AWS_IAM"
    integration = operation.get(INTEGRATION)
    if integration:
        route.integration = parse_rest_integration({**integration, "type": str(integration.get("type", "")).upper()})
    route.validator = str(operation.get(VALIDATOR) or document.get(VALIDATOR) or "")
    return route


def parse_export(document: dict[str, Any]) -> list[Route]:
    """
    The routes in an OpenAPI export of a stage (GetExport or ExportApi with API Gateway's extensions): what that stage
    really serves, each with its sign-in, integration and body check.
    """
    routes = []
    for path, operations in (document.get("paths") or {}).items():
        for method in OPERATIONS:
            if isinstance(operations.get(method), dict):
                routes.append(_exported_route(document, path, method, operations[method]))
    return routes


def parse_gateway_responses(items: list[dict[str, Any]]) -> list[GatewayResponse]:
    """
    GetGatewayResponses' items: each kind of error with the headers its answer carries.
    """
    responses = []
    for item in items:
        parameters = item.get("responseParameters") or {}
        headers = {key[len(RESPONSE_HEADER):].lower(): str(value).strip("'") for key, value in parameters.items()
                   if key.startswith(RESPONSE_HEADER)}
        responses.append(GatewayResponse(item.get("responseType", ""), headers))
    return responses


def parse_usage_plans(items: list[dict[str, Any]], api_id: str) -> list[UsagePlan]:
    """
    GetUsagePlans' items that cover an API, each with the stages of it that it covers.
    """
    plans = []
    for item in items:
        stages = [each.get("stage", "") for each in item.get("apiStages") or [] if each.get("apiId") == api_id]
        throttle, quota = item.get("throttle") or {}, item.get("quota") or {}
        if stages:
            plans.append(UsagePlan(item.get("id", ""), item.get("name", ""), stages, throttle.get("rateLimit"),
                                   throttle.get("burstLimit"), quota.get("limit"), quota.get("period", "")))
    return plans


def parse_cors(settings: dict[str, Any] | None) -> Cors | None:
    """
    An HTTP API's CorsConfiguration, or None when it has none.
    """
    if not settings:
        return None
    return Cors(list(settings.get("AllowOrigins") or []), list(settings.get("AllowMethods") or []),
                list(settings.get("AllowHeaders") or []))


def parse_mappings(domain: str, items: list[dict[str, Any]], api_id: str) -> list[DomainMapping]:
    """
    A custom domain's API mappings that lead to one API.
    """
    return [DomainMapping(domain, item.get("ApiMappingKey") or "", item.get("Stage", "")) for item in items
            if item.get("ApiId") == api_id]


def parse_document(text: str | None) -> dict[str, Any] | None:
    """
    A policy as API Gateway returns it: JSON, whose quotes GetRestApi escapes once more than it should.
    """
    if not text:
        return None
    for written in (text, text.replace('\\"', '"').replace("\\/", "/")):
        try:
            return json.loads(written)
        except ValueError:
            continue
    return None


def account_of(api: Api) -> str:
    """
    The account the API's functions are in, from the first one's ARN; '' when it calls none.
    """
    for route in api.routes:
        found = _ACCOUNT_RE.search(route.integration.uri if route.integration is not None else "")
        if found:
            return found.group(1)
    return ""


def qualifier_of(route: Route) -> str:
    """
    The alias or version a route calls ('live' in ...:function:orders-etl:live/invocations), '' for none.
    """
    found = _QUALIFIER_RE.search(route.integration.uri if route.integration is not None else "")
    return found.group(1) if found else ""


def is_same_route(one: Route, other: Route) -> bool:
    return (one.method, one.path) == (other.method, other.path)


def live_route(setup: ApiSetup, route: Route) -> Route | None:
    """
    A route as the stage serves it, which edits since its deployment don't change; None when it isn't served, and the
    API's own when what the stage serves isn't known. An export says little about an authorizer, so the API's is kept
    when it's the same one.
    """
    if setup.deployed is None:
        return route
    served = next((each for each in setup.deployed if is_same_route(route, each)), None)
    if served is None or served.auth_type != route.auth_type or route.authorizer is None:
        return served
    is_same = served.authorizer is not None and served.authorizer.name == route.authorizer.name
    return replace(served, authorizer=route.authorizer) if is_same else served


def _path_pattern(path: str) -> re.Pattern[str]:
    parts, position = [], 0
    for found in _PARAMETER_RE.finditer(path):
        parts.append(re.escape(path[position:found.start()]))
        parts.append(".+" if found.group(2) else "[^/]+")
        position = found.end()
    return re.compile("".join([*parts, re.escape(path[position:]), "/?"]))


def _is_match(route: Route, path: str) -> bool:
    return route.path == DEFAULT_STAGE or _path_pattern(route.path).fullmatch(path or "/") is not None


def _precision(route: Route) -> tuple[bool, int, int]:
    """
    How API Gateway chooses among routes that match: a path with no {parameters} first, {proxy+} and $default last.
    """
    is_catch_all = route.path == DEFAULT_STAGE or "+}" in route.path
    return is_catch_all, len(_PARAMETER_RE.findall(route.path)), -len(route.path)


def routes_at(routes: list[Route], path: str) -> list[Route]:
    """
    The routes a path matches, whatever their method, the most precise first.
    """
    return sorted((route for route in routes if _is_match(route, path)), key=_precision)


def match_route(routes: list[Route], method: str, path: str) -> Route | None:
    """
    The route a call goes to: the most precise path that has its method (or ANY). A call without a method known takes
    the most precise path's first route.
    """
    found = routes_at(routes, path)
    if not method:
        return found[0] if found else None
    return next((route for route in found if route.method in (method.upper(), "ANY", "")), None)


def _source_arns(api: Api, account: str, stage: str, route: Route) -> list[str]:
    """
    The ARNs API Gateway may name itself by when it runs a route's function, as a policy's condition is checked against.
    """
    base = f"arn:aws:execute-api:{api.region}:{account}:{api.id}/{stage}"
    if route.path == DEFAULT_STAGE:
        return [f"{base}/{DEFAULT_STAGE}"]
    method = "*" if route.method == "ANY" else route.method
    filled = _PARAMETER_RE.sub(SAMPLE_VALUE, route.path)
    ends = [f"{base}/{method}{filled}", f"{base}/{method}{route.path}"]
    return ends if api.kind == "REST" else [*ends, f"{base}{route.path}", f"{base}{filled}"]


def _as_list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else [value] if value is not None else []


def _names_api_gateway(statement: dict[str, Any]) -> bool:
    principal = statement.get("Principal")
    if principal == "*":
        return True
    named = principal if isinstance(principal, dict) else {}
    return API_GATEWAY in _as_list(named.get("Service")) or "*" in _as_list(named.get("AWS"))


def _allows_source(statement: dict[str, Any], arns: list[str]) -> bool:
    """
    Whether a statement's condition on the caller's ARN lets one of `arns` in; a condition on something else counts as
    met, since it can't be judged from here.
    """
    for operator, tests in (statement.get("Condition") or {}).items():
        if operator.lower().removesuffix("ifexists") not in _ARN_CONDITIONS:
            continue
        for key, wanted in tests.items():
            if key.lower() != "aws:sourcearn":
                continue
            patterns = [str(each).replace("[", "[[]") for each in _as_list(wanted)]
            if not any(fnmatchcase(arn, pattern) for arn in arns for pattern in patterns):
                return False
    return True


def may_run(policy: dict[str, Any] | None, api: Api, account: str, stage: str, route: Route) -> bool:
    """
    Whether a Lambda function's own policy lets this API's route run it.
    """
    arns = _source_arns(api, account, stage, route)
    for statement in _as_list((policy or {}).get("Statement")):
        actions = [str(action).lower() for action in _as_list(statement.get("Action"))]
        is_invoke = any(fnmatchcase(INVOKE.lower(), action) for action in actions)
        if statement.get("Effect") == "Allow" and is_invoke and _names_api_gateway(statement):
            if _allows_source(statement, arns):
                return True
    return False


def permission_command(api: Api, account: str, route: Route) -> str:
    """
    The AWS CLI command that lets this route run its function, on every stage (shown, never run).
    """
    integration = route.integration
    function = integration.function if integration is not None else ""
    method = "*" if route.method in ("ANY", "") else route.method
    path = _PARAMETER_RE.sub("*", route.path) if route.path != DEFAULT_STAGE else f"/{DEFAULT_STAGE}"
    end = path if route.path == DEFAULT_STAGE else f"/{method}{path}"
    qualifier = qualifier_of(route)
    name = re.sub(r"[^A-Za-z0-9]+", "-", f"{api.name}-{route.key}").strip("-").lower()
    return (f"aws lambda add-permission --function-name {function}{f' --qualifier {qualifier}' if qualifier else ''} "
            f"--statement-id {name} --action {INVOKE} --principal {API_GATEWAY} --source-arn "
            f"'arn:aws:execute-api:{api.region}:{account or '<account>'}:{api.id}/*{end}' --region {api.region}")


def deploy_command(api: Api, stage: str) -> str:
    """
    The AWS CLI command that puts the API as it is now on a stage (shown, never run).
    """
    if api.kind == "REST":
        return f"aws apigateway create-deployment --rest-api-id {api.id} --stage-name {stage} --region {api.region}"
    return f"aws apigatewayv2 create-deployment --api-id {api.id} --stage-name '{stage}' --region {api.region}"


def error_headers_command(api: Api, response_type: str) -> str:
    """
    The AWS CLI command that lets web pages read one of API Gateway's own errors (shown, never run).
    """
    value = """'{"gatewayresponse.header.Access-Control-Allow-Origin":"'"'"'*'"'"'"}'"""
    return (f"aws apigateway put-gateway-response --rest-api-id {api.id} --response-type {response_type} "
            f"--response-parameters {value} --region {api.region}")
