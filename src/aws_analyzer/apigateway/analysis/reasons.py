"""
Every reason API Gateway can have for an error, held against how the API is really set up, pure. A builder per kind of
error (said.py's ERRORS_KNOWN, in `BUILDERS`) lists its reasons as `Reason`s, each 'it' (the settings or the log prove it),
'likely' (they point to it), 'no' (they rule it out) or 'unknown' (nothing read can tell, with what would), with the
evidence in a sentence, the gate it's at and the command that fixes it.
"""

from __future__ import annotations

import difflib
from collections import Counter
from dataclasses import dataclass
from typing import Callable

from ..._kit.fmt import _duration, _plural
from ..helpers import ACCOUNT_RATE_LIMIT, AUTH_LABELS
from ..models import Api, ApiReport, Call, Route, Stage
from ..setup_models import ApiSetup, BackendFunction
from . import said as kinds
from .access_log import read_format
from .findings import _waits_ms, access_log_command
from .gates import ADDRESS, ANSWER, BACKEND, FIREWALL, LIMITS, SIGN_IN
from .said import CalledPlace, SaidError
from .setup import (
    deploy_command, error_headers_command, is_same_route, may_run, permission_command, qualifier_of, routes_at,
)

IT, LIKELY, NO, UNKNOWN = "it", "likely", "no", "unknown"
CLOSE_ROUTES = 3
NEAR_LIMIT = 0.8
_LAMBDA_AUTHORIZERS = ("CUSTOM", "REQUEST", "TOKEN")
_WAF_VARIABLES = {"$context.waf.status", "$context.wafResponseCode"}


@dataclass
class Reason:
    """
    One reason for an error: whether it's this one (IT, LIKELY, NO, UNKNOWN), the gate it's at, what it is, the
    evidence, and for one that isn't ruled out the command that fixes it and the page's tab that shows more. `headline`
    is what the verdict says when this is the reason.
    """

    state: str
    gate: str
    title: str
    why: str
    command: str = ""
    tab: str = ""
    headline: str = ""


@dataclass
class WhyFacts:
    """
    What a failure is judged from: the API's report and setup, what the caller saw and where that leads, the API's
    route for it as the stage serves it (None when no route matches or none was named), whether the stage serves it
    (None when it isn't known), the calls in the window's access log, and whether the route was worked out from that log,
    because the paste names none.
    """

    report: ApiReport
    setup: ApiSetup
    said: SaidError
    place: CalledPlace
    route: Route | None
    is_served: bool | None
    calls: list[Call]
    is_from_log: bool = False

    @property
    def api(self) -> Api:
        return self.report.api

    @property
    def stage(self) -> Stage | None:
        return self.report.stage

    @property
    def stage_name(self) -> str:
        return self.stage.name if self.stage is not None else "the stage"

    @property
    def route_calls(self) -> list[Call]:
        """
        The log's calls to this route, or every call when none was named.
        """
        if self.route is None:
            return self.calls
        return [call for call in self.calls if call.route_key == self.route.key]

    @property
    def function(self) -> BackendFunction | None:
        return self.setup.function_of(self.route) if self.route is not None else None

    def answered(self, status: int) -> list[Call]:
        return [call for call in self.route_calls if call.status == status]


def not_deployed(setup: ApiSetup) -> list[Route]:
    """
    The API's routes its stage doesn't serve yet; [] when what it serves isn't known.
    """
    if setup.deployed is None:
        return []
    return [route for route in setup.api.routes
            if not any(is_same_route(route, served) for served in setup.deployed)]


def _undeployed_reason(facts: WhyFacts) -> Reason:
    title = f"The route exists but was never deployed to {facts.stage_name}"
    command = deploy_command(facts.api, facts.stage_name)
    if facts.route is not None and facts.is_served is False:
        return Reason(IT, ADDRESS, title,
                      f"{facts.route.key} is in the API, but not in what {facts.stage_name} serves: an edit reaches callers "
                      "only once it's deployed. Deploying ships every other waiting edit too, so read What changed first.",
                      command, "changes", f"It isn't about a token: {facts.route.key} isn't on {facts.stage_name} yet")
    waiting = not_deployed(facts.setup)
    if facts.setup.deployed is None and not facts.setup.is_always_live:
        return Reason(UNKNOWN, ADDRESS, title, f"What {facts.stage_name} serves couldn't be read, so this can't be checked.")
    if facts.said.path or not waiting:
        return Reason(NO, ADDRESS, title, f"{facts.stage_name} serves every route the API has." if not waiting else
                      "That isn't the route this call asked for.")
    names = ", ".join(route.key for route in waiting[:CLOSE_ROUTES])
    return Reason(LIKELY, ADDRESS, title, f"{names} {'is' if len(waiting) == 1 else 'are'} in the API but not on "
                  f"{facts.stage_name}. Paste the address that was called to be sure.", command, "changes",
                  f"Probably a route that isn't on {facts.stage_name} yet")


def _closest(api: Api, path: str) -> list[str]:
    paths = list(dict.fromkeys(route.path for route in api.routes))
    close = difflib.get_close_matches(path, paths, n=CLOSE_ROUTES, cutoff=0.5)
    return [route.key for route in api.routes if route.path in close][:CLOSE_ROUTES]


def _typo_reason(facts: WhyFacts) -> Reason:
    title = "A typo in the path, or the wrong method"
    if not facts.said.path:
        return Reason(UNKNOWN, ADDRESS, title, "I don't know which address was called. Paste it, with its method, and I'll compare.")
    if facts.route is not None:
        return Reason(NO, ADDRESS, title, f"The address matches the route {facts.route.key}.")
    asked = f"{facts.said.method} {facts.place.path}".strip()
    others = sorted({route.method or "ANY" for route in routes_at(facts.api.routes, facts.place.path)})
    if others:
        return Reason(IT, ADDRESS, title, f"This path takes {', '.join(others)}, not {facts.said.method}.", "", "routes",
                      f"That path has no {facts.said.method}: it takes {', '.join(others)}")
    close = _closest(facts.api, facts.place.path)
    hint = f" The closest: {', '.join(close)}." if close else ""
    return Reason(IT, ADDRESS, title, f"No route of {facts.api.name} matches {asked}.{hint} Paths are exact, capital "
                  "letters included.", "", "routes", f"{facts.api.name} has no route for {asked}")


def _stage_reason(facts: WhyFacts) -> Reason:
    title = "The stage's name is where it doesn't belong"
    if facts.place.repeats_stage:
        return Reason(IT, ADDRESS, title, f"{facts.said.host} already leads to the stage {facts.place.stage}, so the path "
                      f"shouldn't start with /{facts.place.stage}.", "", "stages",
                      f"Take /{facts.place.stage} out of the address: the custom domain already adds it")
    if facts.said.is_custom_domain:
        return Reason(NO, ADDRESS, title, "The custom domain's path is right.")
    return Reason(NO if facts.said.api_id else UNKNOWN, ADDRESS, title,
                  "The call used the API's own address." if facts.said.api_id else
                  "It happens with a custom domain, which already leads to a stage. I don't know which address was called.")


def _unsigned_reason(facts: WhyFacts) -> Reason:
    title = "A route that needs an AWS signature was called without one"
    if facts.route is None:
        signed = [route.key for route in facts.api.routes if route.auth_type == "AWS_IAM"]
        if not signed:
            return Reason(NO, SIGN_IN, title, "No route of this API asks for one.")
        return Reason(UNKNOWN, SIGN_IN, title, f"{', '.join(signed[:CLOSE_ROUTES])} asks for one. Was it one of these?")
    if facts.route.auth_type != "AWS_IAM":
        return Reason(NO, SIGN_IN, title, f"{facts.route.key} doesn't ask for one.")
    if facts.is_served is False:
        return Reason(NO, SIGN_IN, title, "The call never got as far as the sign-in.")
    return Reason(IT, SIGN_IN, title, f"{facts.route.key} takes only calls signed with AWS credentials (SigV4). A browser "
                  "or a plain curl doesn't sign; the Test tab's curl command does.", "", "test",
                  f"{facts.route.key} wants an AWS signature, and this call had none")


def _missing_route(facts: WhyFacts) -> list[Reason]:
    return [_undeployed_reason(facts), _typo_reason(facts), _stage_reason(facts), _unsigned_reason(facts)]


def _key_reason(facts: WhyFacts) -> Reason:
    title = "The API key is missing, off, or in no usage plan for this stage"
    keyed = [route.key for route in facts.api.routes if route.api_key_required]
    if facts.route is not None and not facts.route.api_key_required:
        return Reason(NO, SIGN_IN, title, f"{facts.route.key} doesn't ask for an API key.")
    if not keyed:
        return Reason(NO, SIGN_IN, title, "No route of this API asks for an API key.")
    if not facts.setup.could_read("usage plans"):
        return Reason(UNKNOWN, SIGN_IN, title, "Its usage plans couldn't be read.")
    plans = [plan for plan in facts.setup.plans if facts.stage_name in plan.stages]
    if not plans:
        return Reason(IT, SIGN_IN, title, f"No usage plan covers {facts.stage_name}, so no key can work on it: a key counts "
                      "only through a plan that lists the stage.",
                      f"aws apigateway update-usage-plan --usage-plan-id <plan> --patch-operations "
                      f"op=add,path=/apiStages,value={facts.api.id}:{facts.stage_name} --region {facts.api.region}", "",
                      f"No API key works on {facts.stage_name}: no usage plan covers it")
    names = ", ".join(plan.name for plan in plans)
    return Reason(LIKELY, SIGN_IN, title, f"{facts.stage_name} is covered by {names}. Check that the caller sends its key in "
                  "x-api-key, that the key is on, and that it's in that plan.", "", "test",
                  "Most likely the API key: missing, turned off, or not in the plan")


def _firewall_reason(facts: WhyFacts) -> Reason:
    title = "The firewall (AWS WAF) blocked it"
    if facts.stage is not None and not facts.stage.waf:
        return Reason(NO, FIREWALL, title, f"{facts.stage_name} has no firewall attached.")
    if facts.stage is None:
        return Reason(UNKNOWN, FIREWALL, title, "The API has no stage to check.")
    logged = read_format(facts.stage.access_log_format).fields & _WAF_VARIABLES if facts.stage.has_access_log else set()
    blocked = [call for call in facts.route_calls if call.firewall == "403"]
    if blocked:
        return Reason(IT, FIREWALL, title, f"The log says {facts.stage.waf} blocked {_plural(len(blocked), 'call')}. Its "
                      "sampled requests in the WAF console name the rule.", "", "calls",
                      f"The firewall {facts.stage.waf} blocked it")
    if logged:
        return Reason(NO, FIREWALL, title, f"{facts.stage.waf} is attached, and the log shows it blocked nothing.")
    return Reason(UNKNOWN, FIREWALL, title, f"{facts.stage.waf} is attached, but the access log doesn't record what it "
                  "decides. This format adds it, for next time.", access_log_command(facts.api, facts.stage))


def _wrong_stage_reason(facts: WhyFacts) -> Reason:
    title = "The stage in the address doesn't exist, or the API's own address is turned off"
    if not facts.said.host:
        return Reason(UNKNOWN, ADDRESS, title, "I don't know which address was called.that was called.")
    if facts.said.api_id and facts.api.default_endpoint_disabled:
        return Reason(IT, ADDRESS, title, f"{facts.api.name}'s execute-api address is turned off: callers have to use its "
                      "custom domain.", "", "stages", "The API's own address is turned off: use the custom domain")
    names = [stage.name for stage in facts.api.stages]
    if facts.said.api_id and facts.place.stage and facts.place.stage not in names:
        return Reason(IT, ADDRESS, title, f"The address asks for the stage {facts.place.stage}. {facts.api.name} has "
                      f"{', '.join(names) or 'none'}.", "", "stages",
                      f"There's no stage called {facts.place.stage}")
    return Reason(NO, ADDRESS, title, f"{facts.place.stage or facts.stage_name} is there, and its address is on.")


def _domain_reason(facts: WhyFacts) -> Reason:
    title = "The custom domain doesn't lead here, or wants a client certificate"
    if not facts.said.host:
        return Reason(UNKNOWN, ADDRESS, title, "I don't know which address was called.that was called.")
    if not facts.said.is_custom_domain:
        return Reason(NO, ADDRESS, title, "The call used the API's own address.")
    if any(mapping.domain.lower() == facts.said.host for mapping in facts.setup.domains):
        if facts.place.stage:
            return Reason(UNKNOWN, ADDRESS, title, f"{facts.said.host} leads to {facts.place.stage}. If it uses mutual TLS, "
                          "check the caller's certificate.")
        paths = ", ".join(f"/{mapping.base_path}" for mapping in facts.setup.domains if mapping.domain.lower() == facts.said.host)
        return Reason(IT, ADDRESS, title, f"{facts.said.host} leads to this API only under {paths}.", "", "",
                      "The custom domain has no mapping for this path")
    if not facts.setup.could_read("custom domains"):
        return Reason(UNKNOWN, ADDRESS, title, "The custom domains couldn't be read.")
    return Reason(IT, ADDRESS, title, f"{facts.said.host} has no mapping to {facts.api.name}.", "", "",
                  f"{facts.said.host} doesn't lead to {facts.api.name}")


def _private_reason(facts: WhyFacts) -> Reason:
    title = "A private API was called from outside its VPC"
    if facts.api.endpoint_type != "PRIVATE":
        return Reason(NO, ADDRESS, title, f"This API is {(facts.api.endpoint_type or 'public').lower()}, not private.")
    return Reason(LIKELY, ADDRESS, title, "This API answers only calls that come through a VPC endpoint its policy names. "
                  "Call it from inside the VPC, by the endpoint's address.", "", "",
                  "Most likely called from outside its VPC: this API is private")


def _forbidden(facts: WhyFacts) -> list[Reason]:
    return [_key_reason(facts), _firewall_reason(facts), _wrong_stage_reason(facts), _domain_reason(facts),
            _private_reason(facts)]


def _api_policy_reason(facts: WhyFacts) -> Reason:
    title = "The API's own policy turns this caller away"
    if facts.api.kind != "REST":
        return Reason(NO, SIGN_IN, title, "Only REST APIs have a policy of their own.")
    if not facts.setup.could_read("policy"):
        return Reason(UNKNOWN, SIGN_IN, title, "The API's policy couldn't be read.")
    if not facts.setup.policy:
        return Reason(NO, SIGN_IN, title, "The API has no policy of its own.")
    denies = [each for each in facts.setup.policy.get("Statement") or [] if isinstance(each, dict)
              and each.get("Effect") == "Deny"]
    detail = (f"It has {_plural(len(denies), 'Deny rule')}, often on the caller's network or VPC." if denies else
              "It lets in only the callers it lists.")
    return Reason(LIKELY, SIGN_IN, title, f"{detail} An edit to it counts only after a deployment.",
                  f"aws apigateway get-rest-api --rest-api-id {facts.api.id} --query policy --output text "
                  f"--region {facts.api.region}", "", "Most likely the API's own policy, which limits who may call it")


def _role_reason(facts: WhyFacts) -> Reason:
    title = "The caller's AWS role may not call this route"
    if facts.route is None:
        return Reason(UNKNOWN, SIGN_IN, title, "I don't know which route was called.")
    if facts.route.auth_type != "AWS_IAM":
        return Reason(NO, SIGN_IN, title, f"{facts.route.key} doesn't check AWS roles.")
    account = facts.setup.account or "<account>"
    method = "*" if facts.route.method == "ANY" else facts.route.method
    arn = f"arn:aws:execute-api:{facts.api.region}:{account}:{facts.api.id}/{facts.stage_name}/{method}{facts.route.path}"
    return Reason(LIKELY, SIGN_IN, title, "The caller's role needs execute-api:Invoke on this route. This asks IAM whether "
                  "it has it.", f"aws iam simulate-principal-policy --policy-source-arn <the caller's role> "
                  f"--action-names execute-api:Invoke --resource-arns '{arn}'", "",
                  "Most likely the caller's role lacks execute-api:Invoke")


def _authorizer_denied_reason(facts: WhyFacts) -> Reason:
    title = "The Lambda authorizer said no"
    if facts.route is None:
        return Reason(UNKNOWN, SIGN_IN, title, "I don't know which route was called.")
    if facts.route.auth_type not in _LAMBDA_AUTHORIZERS:
        return Reason(NO, SIGN_IN, title, f"{facts.route.key} has no Lambda authorizer.")
    name = facts.route.authorizer.function or facts.route.authorizer.name if facts.route.authorizer else "its authorizer"
    return Reason(LIKELY, SIGN_IN, title, f"{name} answered with a policy that doesn't allow this route. If the same token "
                  "works on another route, it returns a policy for one route only, and API Gateway reuses that answer for "
                  "the next: have it allow every route the caller may use.", "", "",
                  f"Most likely {name}, the Lambda authorizer, said no")


def _scope_reason(facts: WhyFacts) -> Reason:
    title = "The token lacks a scope the route asks for"
    if facts.route is None or not facts.route.scopes:
        return Reason(NO, SIGN_IN, title, "No scope is asked for on it.")
    return Reason(LIKELY, SIGN_IN, title, f"{facts.route.key} asks for {', '.join(facts.route.scopes)}. Paste the token in "
                  "the Test tab to see what it carries.", "", "test", "Most likely the token lacks a scope")


def _denied(facts: WhyFacts) -> list[Reason]:
    return [_api_policy_reason(facts), _role_reason(facts), _authorizer_denied_reason(facts), _scope_reason(facts)]


def _signature_reasons(facts: WhyFacts) -> list[Reason]:
    is_iam = facts.route is not None and facts.route.auth_type == "AWS_IAM"
    title = "The signature is old, or was made for another region, service or address"
    signed = (Reason(LIKELY, SIGN_IN, title, "Check the caller's clock (a signature lasts 5 minutes), and that it signs for "
                     f"execute-api in {facts.api.region} with the exact path and body it sends.", "", "test",
                     "Most likely the signature: its clock, region or path is off") if is_iam else
              Reason(UNKNOWN if facts.route is None else NO, SIGN_IN, title,
                     "I don't know which route was called." if facts.route is None else
                     f"{facts.route.key} doesn't ask for a signature."))
    return [_undeployed_reason(facts), _typo_reason(facts), signed]


def _header_reason(facts: WhyFacts) -> Reason:
    title = "The token wasn't sent, or not where the API looks for it"
    guards = [facts.route] if facts.route is not None else facts.api.routes
    sources = [route.authorizer.identity_source for route in guards if route.authorizer is not None]
    if not sources:
        return Reason(NO, SIGN_IN, title, "No token is asked for on it.")
    header = sources[0].rsplit(".", 1)[-1] or "Authorization"
    return Reason(LIKELY, SIGN_IN, title, f"It reads {header}. A call without it is refused before anything checks it.", "",
                  "test")


def _expired_reason(facts: WhyFacts) -> Reason:
    title = "The token has expired"
    refused = facts.answered(401)
    let_in = [call for call in facts.route_calls if not call.failed]
    if any("expire" in f"{call.error} {call.auth_error}".lower() for call in refused):
        return Reason(IT, SIGN_IN, title, "The access log says so. Sign in again for a new one.", "", "test",
                      "The token has expired: sign in again")
    if refused and let_in:
        return Reason(LIKELY, SIGN_IN, title, f"{_plural(len(refused), 'call')} got a 401 while {len(let_in):,} others got in "
                      "through the same sign-in. That's what expiring tokens look like. Paste one in the Test tab to read "
                      "when it ends.", "", "test", "Only some callers are refused, so look at their tokens")
    return Reason(UNKNOWN, SIGN_IN, title, "Paste the token in the Test tab: it says when it ends, and who it's from.", "",
                  "test")


def _broken_guard_reason(facts: WhyFacts) -> Reason:
    title = "The sign-in itself is broken, for everyone"
    refused = facts.answered(401)
    guarded = [call for call in facts.route_calls if call.status is not None]
    if any(not call.failed for call in guarded):
        return Reason(NO, SIGN_IN, title, "It let other callers in.")
    if refused and len(refused) == len(guarded):
        return Reason(LIKELY, SIGN_IN, title, f"All {len(refused):,} calls in the log got a 401. Check the authorizer's user "
                      "pool or issuer and audience.", "", "routes", "Nobody gets in: check the authorizer itself")
    return Reason(UNKNOWN, SIGN_IN, title, "The access log has no calls to tell by.")


def _unauthorized(facts: WhyFacts) -> list[Reason]:
    return [_expired_reason(facts), _header_reason(facts), _broken_guard_reason(facts)]


def busiest_second(calls: list[Call]) -> int:
    """
    The most calls that came in one second.
    """
    counts = Counter(call.time.replace(microsecond=0) for call in calls)
    return max(counts.values(), default=0)


def _stage_limit_reason(facts: WhyFacts) -> Reason:
    title = f"{facts.stage_name}'s own limit was used up"
    if facts.stage is None or not facts.stage.is_throttled:
        return Reason(NO, LIMITS, title, "The stage has no limit of its own.")
    refused = facts.answered(429)
    seen = f"{_plural(len(refused), 'call')} got a 429 in the log. " if refused else ""
    return Reason(LIKELY, LIMITS, title, f"{seen}It allows {facts.stage.throttle_rate:,.0f} calls a second, with bursts of "
                  f"{facts.stage.throttle_burst or 0:,}. Have callers wait and try again before raising it.", "", "stages",
                  f"Most likely {facts.stage_name}'s own limit, not AWS's")


def _plan_reason(facts: WhyFacts) -> Reason:
    title = "The caller's usage plan ran out"
    if not facts.setup.could_read("usage plans"):
        return Reason(UNKNOWN, LIMITS, title, "Its usage plans couldn't be read.")
    plans = [plan for plan in facts.setup.plans if facts.stage_name in plan.stages]
    needs_key = facts.route.api_key_required if facts.route is not None else any(r.api_key_required for r in facts.api.routes)
    if not plans or not needs_key:
        return Reason(NO, LIMITS, title, "No API key is asked for, so no plan counts these calls.")
    plan = plans[0]
    quota = f"{plan.quota:,} calls a {plan.period.lower()}" if plan.quota else "no quota"
    rate = f"{plan.rate:,.0f} a second" if plan.rate else "no rate"
    return Reason(LIKELY, LIMITS, title, f"The plan {plan.name} allows {rate} and {quota}. A 429 that says Limit Exceeded is "
                  "the quota.", f"aws apigateway get-usage --usage-plan-id {plan.id} --start-date <day> --end-date <day> "
                  f"--region {facts.api.region}", "", f"Most likely the usage plan {plan.name}")


def _account_reason(facts: WhyFacts) -> Reason:
    title = "The account's own limit was reached"
    peak = busiest_second(facts.calls)
    shares = f"All its APIs in a region share {ACCOUNT_RATE_LIMIT:,} calls a second."
    if peak and peak < ACCOUNT_RATE_LIMIT / 10:
        return Reason(NO, LIMITS, title, f"{shares} This API's busiest second had {peak:,}.")
    return Reason(UNKNOWN, LIMITS, title, f"{shares} Other APIs count towards it too.")


def _throttled(facts: WhyFacts) -> list[Reason]:
    return [_stage_limit_reason(facts), _plan_reason(facts), _account_reason(facts)]


def _too_slow_reason(facts: WhyFacts) -> Reason:
    title = "The backend takes longer than API Gateway waits"
    if facts.route is None:
        return Reason(UNKNOWN, BACKEND, title, "I don't know which route was called.")
    waits = _waits_ms(facts.api, facts.route) / 1000
    target = facts.route.integration.function or facts.route.integration.target if facts.route.integration else "its backend"
    failed = facts.answered(504)
    function = facts.function
    limit = (f" {target} may run for {_duration(function.timeout_s)}." if function is not None and function.timeout_s
             and function.timeout_s > waits else "")
    count = f"{_plural(len(failed), 'call')} to it got a 504 in the log. " if failed else ""
    state = IT if failed or limit else LIKELY
    return Reason(state, BACKEND, title, f"{count}API Gateway waits {_duration(waits)}, then gives up.{limit} The work goes on "
                  "after that, but nobody gets its answer. Answer 202 at once and finish from a queue, or make it faster.", "",
                  "performance", f"{target} takes longer than the {_duration(waits)} API Gateway waits")


def _raise_limit_reason(facts: WhyFacts) -> Reason:
    title = "The route gives up sooner than it has to"
    if facts.route is None:
        return Reason(UNKNOWN, BACKEND, title, "I don't know which route was called.")
    waits = _waits_ms(facts.api, facts.route)
    if waits >= facts.api.max_timeout_ms:
        more = (" A regional REST API can have it raised, at some cost to the account's rate."
                if facts.api.kind == "REST" and facts.api.endpoint_type == "REGIONAL" else "")
        return Reason(NO, BACKEND, title, f"It already waits the usual most, {_duration(waits / 1000)}.{more}")
    return Reason(LIKELY, BACKEND, title, f"Its own limit is {_duration(waits / 1000)}; it may be up to "
                  f"{_duration(facts.api.max_timeout_ms / 1000)}.", "", "routes")


def _timeout(facts: WhyFacts) -> list[Reason]:
    return [_too_slow_reason(facts), _raise_limit_reason(facts)]


def _shape_reason(facts: WhyFacts) -> Reason:
    title = "The function's answer isn't in the shape API Gateway needs, or it raised an error"
    if facts.route is None:
        return Reason(UNKNOWN, BACKEND, title, "I don't know which route was called.")
    if facts.function is None:
        return Reason(NO, BACKEND, title, "No Lambda function is behind it.")
    failed = facts.answered(502)
    said = next((call.integration_error or call.error for call in failed if call.why), "")
    return Reason(IT if failed else LIKELY, BACKEND, title,
                  f"{f'The log says: {said}. ' if said else ''}It must return a statusCode and a body that's text, on every "
                  "path, errors included. Its run's log shows what it did.", "", "errors",
                  f"API Gateway couldn't use what {facts.function.name} sent back")


def _permission_reason(facts: WhyFacts) -> Reason:
    title = "The function doesn't let this API run it"
    function, route = facts.function, facts.route
    if route is None:
        return Reason(UNKNOWN, BACKEND, title, "I don't know which route was called.")
    if function is None:
        return Reason(NO, BACKEND, title, "No Lambda function is behind it.")
    if function.exists is False:
        return Reason(IT, BACKEND, title, f"{function.name} isn't there any more: it was deleted or renamed.", "", "routes",
                      f"{function.name} doesn't exist")
    if route.integration is not None and route.integration.role:
        return Reason(UNKNOWN, BACKEND, title, f"API Gateway runs it with the role {route.integration.role.rsplit('/', 1)[-1]}, "
                      "which needs lambda:InvokeFunction.")
    if "policy" in function.errors or function.exists is None:
        return Reason(UNKNOWN, BACKEND, title, f"{function.name}'s policy couldn't be read.")
    if may_run(function.policy, facts.api, facts.setup.account, facts.stage_name, route):
        return Reason(NO, BACKEND, title, f"{function.name}'s policy lets this API in.")
    return Reason(IT, BACKEND, title, f"{function.name}'s policy has no line that lets {facts.api.name} run it for "
                  f"{route.key}. It never starts, so its own logs stay empty.",
                  permission_command(facts.api, facts.setup.account, route), "checkup",
                  f"API Gateway isn't allowed to run {function.name}")


def _guard_error_reason(facts: WhyFacts) -> Reason:
    title = "The Lambda authorizer failed"
    route = facts.route
    if route is None or route.auth_type not in _LAMBDA_AUTHORIZERS:
        return Reason(UNKNOWN if route is None else NO, SIGN_IN, title,
                      "I don't know which route was called." if route is None else
                      f"{route.key} uses {AUTH_LABELS.get(route.auth_type, route.auth_type)}, not a Lambda authorizer.")
    name = route.authorizer.function if route.authorizer is not None else ""
    return Reason(LIKELY, SIGN_IN, title, f"When {name or 'it'} raises an error or answers in the wrong shape, the caller gets "
                  "a 500, not a 401. Its log says which.")


def _alias_reason(facts: WhyFacts) -> Reason | None:
    qualifier = qualifier_of(facts.route) if facts.route is not None else ""
    if not qualifier or qualifier.startswith("$"):
        return None
    return Reason(UNKNOWN, BACKEND, "The alias it calls has a policy of its own",
                  f"The route runs the alias {qualifier}, whose permissions are its own, apart from the function's.")


def _raised_reason(facts: WhyFacts) -> Reason:
    title = "The backend itself answered with a 500"
    seen = [call for call in facts.answered(500) if call.integration_status.startswith("5") or call.lambda_request]
    if seen:
        return Reason(LIKELY, BACKEND, title, f"The log shows {_plural(len(seen), 'call')} that reached the backend and got a "
                      "500 back. Read the run behind the newest.", "", "errors", "The backend itself answered with a 500")
    return Reason(UNKNOWN, BACKEND, title, "Then its own log has the error. If nothing ran at that time, it isn't this one.",
                  "", "errors")


def _server_error(facts: WhyFacts) -> list[Reason]:
    found = [_permission_reason(facts), _alias_reason(facts), _guard_error_reason(facts), _raised_reason(facts)]
    return [reason for reason in found if reason is not None]


def _bad_answer(facts: WhyFacts) -> list[Reason]:
    return [_shape_reason(facts), _permission_reason(facts)]


def _unavailable(facts: WhyFacts) -> list[Reason]:
    target = facts.route.integration if facts.route is not None else None
    is_link = target is not None and target.connection == "VPC_LINK"
    title = "The VPC link, or the load balancer behind it, has nothing healthy to send to"
    link = Reason(LIKELY if is_link else UNKNOWN if facts.route is None else NO, BACKEND, title,
                  "Check that its targets are healthy and its security group lets API Gateway in." if is_link else
                  "I don't know which route was called." if facts.route is None else "It doesn't use a VPC link.",
                  "", "", "Most likely nothing healthy is behind the VPC link")
    return [link, _raised_reason(facts)]


def _not_found(facts: WhyFacts) -> list[Reason]:
    title = "The route is right, and the backend says there's no such thing"
    own = [call for call in facts.answered(404) if call.integration_ms is not None or call.integration_status]
    state = IT if own else UNKNOWN if facts.route is None else LIKELY
    backend = Reason(state, ANSWER, title, "The call got through every gate, and the backend answered 404: the id asked for "
                     "probably isn't there." if state != UNKNOWN else "I don't know which route was called.", "", "test",
                     "The API works: its backend says there's no such thing")
    return [_undeployed_reason(facts), _typo_reason(facts), backend]


def _bad_request(facts: WhyFacts) -> list[Reason]:
    title = "The request doesn't fit the route's own rules"
    validator = facts.route.validator if facts.route is not None else ""
    checks = Reason(IT if validator else UNKNOWN if facts.route is None else NO, LIMITS, title,
                    "The route checks the body and parameters before the backend runs, and this one lacks something it asks "
                    "for." if validator else "I don't know which route was called." if facts.route is None else
                    "The route checks nothing itself.", "", "routes", "The request lacks something the route asks for")
    backend = Reason(NO if validator else LIKELY, ANSWER, "The backend refused the request",
                     "The route's own check comes first." if validator else "Then the reason is in the backend's answer or log.",
                     "", "errors", "The backend refused the request")
    return [checks, backend]


def has_preflight(api: Api, path: str) -> bool:
    """
    Whether a path answers a browser's preflight: an OPTIONS (or ANY) route, or an HTTP API's own CORS settings.
    """
    return any(route.method in ("OPTIONS", "ANY") for route in routes_at(api.routes, path))


def error_answers(setup: ApiSetup) -> list[str]:
    """
    Which of API Gateway's own errors a web page can't read: DEFAULT_4XX and DEFAULT_5XX when they carry no CORS header.
    """
    allowed = {response.type for response in setup.responses if response.allows_browsers}
    return [each for each in ("DEFAULT_4XX", "DEFAULT_5XX") if each not in allowed]


def _hidden_error_reason(facts: WhyFacts) -> Reason:
    title = "The call failed, and API Gateway's own errors carry no CORS header"
    if facts.api.kind == "HTTP":
        return Reason(NO, ANSWER, title, "An HTTP API adds its CORS headers to its own errors too.")
    if not facts.setup.could_read("error answers"):
        return Reason(UNKNOWN, ANSWER, title, "The API's error answers couldn't be read.")
    hidden = error_answers(facts.setup)
    if not hidden:
        return Reason(NO, ANSWER, title, "They carry one, for 4xx and 5xx alike.")
    failed = [call for call in facts.route_calls if call.failed]
    newest = max(failed, key=lambda call: call.time, default=None)
    if newest is None:
        return Reason(LIKELY, ANSWER, title, f"{' and '.join(hidden)} have none, so a web page sees a CORS error in place of "
                      "any 401, 429 or 504.", error_headers_command(facts.api, hidden[0]), "errors",
                      "CORS may be hiding another error")
    response = "DEFAULT_5XX" if (newest.status or 0) >= 500 else "DEFAULT_4XX"
    return Reason(IT, ANSWER, title, f"The newest failed call to it got a {newest.status}. {response} has no "
                  "Access-Control-Allow-Origin, so the browser reports CORS and hides the real error. Fix that error first; "
                  "this makes the next one readable, once it's deployed.", error_headers_command(facts.api, response),
                  "errors", f"CORS is hiding the real error: a {newest.status}")


def _preflight_reason(facts: WhyFacts) -> Reason:
    title = "The preflight isn't answered"
    if facts.setup.cors is not None:
        return _http_cors_reason(facts, title)
    if facts.api.kind == "HTTP":
        return Reason(LIKELY, ADDRESS, title, "This API has no CORS settings, so nothing tells a browser it may call it.",
                      f"aws apigatewayv2 update-api --api-id {facts.api.id} --cors-configuration "
                      f"AllowOrigins='{facts.said.origin or '<origin>'}',AllowMethods='*',AllowHeaders='authorization,content-type' "
                      f"--region {facts.api.region}", "", "This API has no CORS settings")
    if facts.route is None:
        return Reason(UNKNOWN, ADDRESS, title, "I don't know which route was called.")
    if has_preflight(facts.api, facts.place.path or facts.route.path):
        return Reason(NO, ADDRESS, title, "The path answers OPTIONS.")
    return Reason(IT, ADDRESS, title, f"Before a call with a token or a JSON body, a browser asks permission with OPTIONS "
                  f"{facts.route.path}, and this path has no OPTIONS route. In the console: Enable CORS on it, then deploy.",
                  "", "routes", f"{facts.route.path} doesn't answer the browser's first question (OPTIONS)")


def _allows(patterns: list[str], value: str) -> bool:
    return any(pattern == "*" or pattern.lower() == value.lower() or
               ("*" in pattern and value.lower().endswith(pattern.lower().rsplit("*", 1)[-1])) for pattern in patterns)


def _http_cors_reason(facts: WhyFacts, title: str) -> Reason:
    cors, origin = facts.setup.cors, facts.said.origin
    if origin and not _allows(cors.origins, origin):
        return Reason(IT, ADDRESS, title, f"Its CORS settings allow {', '.join(cors.origins) or 'no origin'}, not {origin}.",
                      f"aws apigatewayv2 update-api --api-id {facts.api.id} --cors-configuration "
                      f"AllowOrigins='{','.join([*cors.origins, origin])}' --region {facts.api.region}", "",
                      f"The API doesn't allow calls from {origin}")
    return Reason(NO if origin else UNKNOWN, ADDRESS, title, f"{origin} is allowed." if origin else
                  f"It allows {', '.join(cors.origins) or 'no origin'}. The paste doesn't name the page's address.")


def _forgotten_header_reason(facts: WhyFacts) -> Reason:
    title = "The backend leaves the header out of its answer"
    if facts.api.kind == "HTTP" and facts.setup.cors is not None:
        return Reason(NO, ANSWER, title, "This API adds the headers itself.")
    return Reason(UNKNOWN, ANSWER, title, "With a proxy integration the backend sends Access-Control-Allow-Origin itself, on "
                  "every answer. Send the call in the Test tab: it shows the headers that came back.", "", "test")


def _cors(facts: WhyFacts) -> list[Reason]:
    return [_hidden_error_reason(facts), _preflight_reason(facts), _forgotten_header_reason(facts)]


BUILDERS: dict[str, Callable[[WhyFacts], list[Reason]]] = {
    kinds.MISSING_ROUTE: _missing_route, kinds.FORBIDDEN: _forbidden, kinds.DENIED: _denied, kinds.SIGNATURE: _signature_reasons,
    kinds.UNAUTHORIZED: _unauthorized, kinds.THROTTLED: _throttled, kinds.TIMEOUT: _timeout,
    kinds.BAD_ANSWER: _bad_answer, kinds.SERVER_ERROR: _server_error, kinds.UNAVAILABLE: _unavailable,
    kinds.NOT_FOUND: _not_found, kinds.BAD_REQUEST: _bad_request, kinds.CORS: _cors,
}
_ORDER = {IT: 0, LIKELY: 1, UNKNOWN: 2, NO: 3}


def reasons_for(facts: WhyFacts) -> list[Reason]:
    """
    Every reason for the error, held against the facts, the one it is first; [] when it isn't an error it knows.
    """
    build = BUILDERS.get(facts.said.kind)
    return sorted(build(facts), key=lambda reason: _ORDER[reason.state]) if build is not None else []
