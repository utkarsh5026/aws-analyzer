"""
An API's stages side by side, for its page's Stages tab, pure: each setting a row with every stage's value in words
and whether they differ (`stage_rows`), the fixes for each stage with the command that makes them (`stage_fixes`,
shown, never run), what a stage's access log records in words (`log_fields`), the tab's verdict and the checks the
stages passed.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.fmt import _plural
from ..helpers import ACCOUNT_RATE_LIMIT
from ..models import Api, Stage
from .access_log import WANTED_VARIABLES, read_format
from .findings import access_log_command, format_findings

STARTING_RATE = 100
STARTING_BURST = 200

VARIABLE_WORDS = {
    "$context.requestId": "the request's ID",
    "$context.extendedRequestId": "the request's extended ID",
    "$context.identity.sourceIp": "the caller's IP address",
    "$context.identity.userAgent": "the caller's user agent",
    "$context.identity.caller": "the IAM caller",
    "$context.identity.user": "the IAM user",
    "$context.httpMethod": "the method",
    "$context.path": "the path asked for",
    "$context.resourcePath": "the route it matched",
    "$context.routeKey": "the route it matched",
    "$context.protocol": "the protocol",
    "$context.requestTime": "when it came in",
    "$context.requestTimeEpoch": "when it came in",
    "$context.status": "the status it got",
    "$context.responseLength": "how big the answer was",
    "$context.responseLatency": "how long the whole call took",
    "$context.integration.latency": "how long the backend took",
    "$context.integrationLatency": "how long the backend took",
    "$context.integration.status": "what the backend answered",
    "$context.integrationStatus": "what the backend answered",
    "$context.integration.requestId": "the Lambda run behind it",
    "$context.awsEndpointRequestId": "the backend's request ID",
    "$context.error.message": "API Gateway's error",
    "$context.error.messageString": "API Gateway's error",
    "$context.integrationErrorMessage": "the backend's error",
    "$context.integration.error": "the backend's error",
    "$context.authorizer.latency": "how long the authorizer took",
    "$context.authorizer.claims.sub": "who signed in",
    "$context.authorizer.principalId": "who the authorizer let in",
}


@dataclass
class StageValue:
    """
    One stage's value for a setting, in words, with its tone ('warn' when it's a risk, 'ok', '').
    """

    text: str
    tone: str = ""


@dataclass
class StageRow:
    """
    One setting across the stages: its name, a value per stage in the order of the stages, whether they differ.
    """

    setting: str
    values: list[StageValue]
    differs: bool


@dataclass
class StageFix:
    """
    One thing to change on a stage: the stage, how much it matters ('warn' or 'info'), what's wrong and why in a
    sentence, and the command that changes it ('' when it's done in the console).
    """

    stage: str
    level: str
    title: str
    why: str
    command: str


@dataclass
class LogField:
    """
    One thing a stage's access log could record: the $context variable, what it is in words, whether the log records
    it, and whether the page's Errors and Calls tabs need it.
    """

    variable: str
    words: str
    logged: bool
    wanted: bool


@dataclass
class StageLog:
    """
    What one stage's access log records: its log group, JSON or text, and its fields (the wanted missing ones last).
    """

    stage: str
    group: str
    is_json: bool
    fields: list[LogField] = field(default_factory=list)


@dataclass
class StagesVerdict:
    """
    The tab's answer in one sentence, the facts behind it and its tone.
    """

    headline: str
    detail: str
    tone: str


def _throttle_value(stage: Stage) -> StageValue:
    if not stage.is_throttled:
        return StageValue(f"none: shares the account's {ACCOUNT_RATE_LIMIT:,} a second", "warn")
    rate = f"{stage.throttle_rate:,.0f} a second" if stage.throttle_rate is not None else "no rate"
    burst = f"burst {stage.throttle_burst:,}" if stage.throttle_burst is not None else "no burst"
    return StageValue(f"{rate}, {burst}", "ok")


def _access_log(stage: Stage) -> StageValue:
    if not stage.has_access_log:
        return StageValue("none", "warn")
    return StageValue(stage.access_log_group.rsplit(":", 1)[-1] or "on", "ok")


def _execution_log(stage: Stage) -> StageValue:
    level = stage.logging.lower() if stage.logging and stage.logging != "OFF" else "off"
    if stage.data_trace:
        return StageValue(f"{level}, with whole requests and answers", "warn")
    return StageValue(level)


def _yes_no(value: bool, *, yes: str = "on", no: str = "off", risky: bool = False) -> StageValue:
    if value:
        return StageValue(yes, "ok")
    return StageValue(no, "warn" if risky else "")


def _web_acl(arn: str) -> str:
    """
    A web ACL's name from its ARN ('arn:aws:wafv2:...:regional/webacl/acme-edge/1a2b' -> 'acme-edge'), 'none' without.
    """
    parts = arn.split("/")
    return parts[-2] if len(parts) >= 3 else (arn or "none")


def _settings(api: Api, stage: Stage) -> list[tuple[str, StageValue]]:
    rows = [
        ("Deployed", StageValue(stage.updated.strftime("%Y-%m-%d") if stage.updated else
                                (stage.created.strftime("%Y-%m-%d") if stage.created else "-"))),
        ("Throttle", _throttle_value(stage)),
        ("Access log", _access_log(stage)),
        ("Execution log", _execution_log(stage)),
        ("X-Ray tracing", _yes_no(stage.tracing, risky=api.kind == "REST")),
        ("Per-route metrics", _yes_no(stage.detailed_metrics)),
    ]
    if api.kind == "REST":
        rows.append(("Cache", StageValue(f"{stage.cache_size} GB" if stage.cache_enabled else "off")))
        rows.append(("Firewall (WAF)", StageValue(_web_acl(stage.waf))))
    else:
        rows.append(("Deploys by itself", _yes_no(stage.auto_deploy, yes="yes", no="no")))
    rows.append(("Variables", StageValue(", ".join(stage.variables) or "none")))
    return rows


def stage_rows(api: Api) -> list[StageRow]:
    """
    Each setting a row with every stage's value (see StageRow), in the order of api.stages.
    """
    columns = [_settings(api, stage) for stage in api.stages]
    if not columns:
        return []
    rows = []
    for index, (setting, _) in enumerate(columns[0]):
        values = [column[index][1] for column in columns]
        rows.append(StageRow(setting, values, len({value.text for value in values}) > 1))
    return rows


def _throttled_like(api: Api, stage: Stage) -> tuple[float, int, str]:
    """
    The rate and burst to suggest for a stage: another stage's of this API when one has them, else a start.
    """
    model = next((other for other in api.stages if other.is_throttled and other.name != stage.name
                  and other.throttle_rate is not None and other.throttle_burst is not None), None)
    if model is not None:
        return model.throttle_rate or STARTING_RATE, model.throttle_burst or STARTING_BURST, f"as {model.name} has"
    return STARTING_RATE, STARTING_BURST, "a start; raise it to what its callers need"


def throttle_command(api: Api, stage: Stage, rate: float, burst: int) -> str:
    """
    The AWS CLI command that gives a stage a default throttle (shown, never run).
    """
    if api.kind == "REST":
        return (f"aws apigateway update-stage --rest-api-id {api.id} --stage-name {stage.name} --region {api.region} "
                f"--patch-operations op=replace,path=/*/*/throttling/rateLimit,value={rate:g} "
                f"op=replace,path=/*/*/throttling/burstLimit,value={burst}")
    return (f"aws apigatewayv2 update-stage --api-id {api.id} --stage-name {stage.name} --region {api.region} "
            f"--default-route-settings ThrottlingRateLimit={rate:g},ThrottlingBurstLimit={burst}")


def tracing_command(api: Api, stage: Stage) -> str:
    """
    The AWS CLI command that turns X-Ray tracing on for a REST API's stage (shown, never run).
    """
    return (f"aws apigateway update-stage --rest-api-id {api.id} --stage-name {stage.name} --region {api.region} "
            "--patch-operations op=replace,path=/tracingEnabled,value=true")


def data_trace_command(api: Api, stage: Stage) -> str:
    """
    The AWS CLI command that stops a REST API's stage writing whole requests and answers to its execution log.
    """
    return (f"aws apigateway update-stage --rest-api-id {api.id} --stage-name {stage.name} --region {api.region} "
            "--patch-operations op=replace,path=/*/*/logging/dataTrace,value=false")


def _stage_fixes(api: Api, stage: Stage) -> list[StageFix]:
    fixes = []
    if stage.data_trace:
        command = data_trace_command(api, stage) if api.kind == "REST" else ""
        fixes.append(StageFix(stage.name, "warn", "Writes whole requests and answers to its log",
                              "Tokens and personal data in them end up in CloudWatch, and it costs per GB.", command))
    if not stage.has_access_log:
        fixes.append(StageFix(stage.name, "info", "Keeps no access log",
                              "A failed call can't be traced, and the Errors and Calls tabs have nothing to read. "
                              "The log group must exist first.", access_log_command(api, stage)))
    if not stage.is_throttled:
        rate, burst, basis = _throttled_like(api, stage)
        fixes.append(StageFix(stage.name, "info", "Has no throttle of its own",
                              f"One busy caller can use the account's {ACCOUNT_RATE_LIMIT:,} requests a second, which "
                              f"every API in the region shares. {rate:,.0f} a second, burst {burst:,}: {basis}.",
                              throttle_command(api, stage, rate, burst)))
    if api.kind == "REST" and not stage.tracing:
        fixes.append(StageFix(stage.name, "info", "Isn't traced with X-Ray",
                              "Without a trace, a slow call can't say whether the time went in API Gateway or "
                              "behind it.", tracing_command(api, stage)))
    for _, message in format_findings(api, stage):
        fixes.append(StageFix(stage.name, "info", "Its access log leaves out what the Errors tab reads",
                              message.split(": ", 1)[-1], ""))
    return fixes


def stage_fixes(api: Api) -> list[StageFix]:
    """
    What to change on each stage, warnings first (see StageFix).
    """
    fixes = [fix for stage in api.stages for fix in _stage_fixes(api, stage)]
    return sorted(fixes, key=lambda fix: fix.level != "warn")


def log_fields(stage: Stage) -> StageLog | None:
    """
    What a stage's access log records, in words (None when it keeps none): each field it logs, then the ones the
    Errors and Calls tabs want that it leaves out.
    """
    if not stage.has_access_log:
        return None
    found = read_format(stage.access_log_format)
    logged = sorted(found.fields, key=lambda variable: list(VARIABLE_WORDS).index(variable)
                    if variable in VARIABLE_WORDS else len(VARIABLE_WORDS))
    fields = [LogField(variable, VARIABLE_WORDS.get(variable, variable.removeprefix("$context.")), True,
                       variable in WANTED_VARIABLES) for variable in logged]
    fields += [LogField(variable, VARIABLE_WORDS[variable], False, True)
               for variable in WANTED_VARIABLES if variable not in found.fields]
    return StageLog(stage.name, stage.access_log_group, found.is_json, fields)


def stages_verdict(api: Api, fixes: list[StageFix]) -> StagesVerdict:
    """
    The Stages tab's answer: no stage, every stage set up (ok), or which stages have what to fix (warn when one
    has something to change).
    """
    if not api.stages:
        return StagesVerdict(f"{api.name} has no stage", "Deploy it to a stage to give it a URL.", "")
    names = ", ".join(stage.name for stage in api.stages)
    if not fixes:
        return StagesVerdict(f"{_plural(len(api.stages), 'stage')}, each throttled, logged and traced",
                             f"{names}: nothing to change.", "ok")
    by_stage: dict[str, int] = {}
    for fix in fixes:
        by_stage[fix.stage] = by_stage.get(fix.stage, 0) + 1
    worst = max(by_stage, key=lambda name: by_stage[name])
    clean = [stage.name for stage in api.stages if stage.name not in by_stage]
    head = f"{worst} has {_plural(by_stage[worst], 'setting')} to change"
    if clean:
        head = f"{', '.join(clean)} {'is' if len(clean) == 1 else 'are'} set up; {head}"
    titles = "; ".join(fix.title[:1].lower() + fix.title[1:] for fix in fixes if fix.stage == worst)
    return StagesVerdict(head, f"{worst}: {titles}.", "warn")


def stages_passing(api: Api) -> list[str]:
    """
    The checks the stages passed, as short labels, one per setting every stage has.
    """
    stages = api.stages
    if not stages:
        return []
    checks = [
        ("Every stage throttled", all(stage.is_throttled for stage in stages)),
        ("Every stage keeps an access log", all(stage.has_access_log for stage in stages)),
        ("No stage logs whole requests", not any(stage.data_trace for stage in stages)),
        ("Every stage traced with X-Ray", all(stage.tracing for stage in stages)),
    ]
    passed = [label for label, holds in checks if holds]
    for stage in stages:
        if stage.has_access_log and not format_findings(api, stage):
            passed.append(f"{stage.name}'s access log records what the Errors tab reads")
    return passed
