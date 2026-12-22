"""
A function's settings read as sentences, for the web page's Settings tab: each setting in one of a few groups (what it
runs; memory, time and room; network; who may do what; environment; when it fails; logs and tracing; versions and
tags), with its value, what that means for the function, a tone when a finding is about it, the command that changes
it and the page's tab that shows more. Pure: it reads what describe() returned and nothing else, and environment
variable values are never in it (only their names).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

from ..._kit.fmt import _count, _fmt_dt, human_size

from ..helpers import MB, MEMORY_PER_VCPU
from ..models import Function, FunctionDetail, RuntimeStatus, Trigger
from .fates import keep_failed_command
from .findings import ENVIRONMENT_LIMIT, ENVIRONMENT_NEARLY_FULL, ESSENTIALS_CLASSES, secret_like
from .health import HealthMarks
from .text import _cli, _region_flag
from .causes import Verdict

LOGS_WORTH_A_RETENTION = 100 * MB
LOOP_STOPS_AFTER = 16
PACKAGE_UNZIPPED_LIMIT = 250 * MB
AWS_LAYER_ACCOUNTS = ("177933569100", "580247275435", "017000801446", "770693421928")
ENDED_RUNTIMES = ("deprecated", "blocked")


@dataclass
class SettingMeter:
    """
    How full a setting with a limit is, drawn as a bar under its value: the share used (0 to 1), how it reads
    ('1.1 KB of 4 KB') and 'warn' when it's nearly full.
    """

    share: float
    label: str
    tone: str = ""


@dataclass
class SettingRow:
    """
    One setting: its label, its value as it reads ('1,024 MB', 'not in a VPC'), whether the value is code (a name
    or ARN to show in a code face), what it means for the function, its tone ('bad', 'warn' or '' when no finding is
    about it) and the problem in a few words for the verdict, the command that changes it, a list under it (layers,
    subnets, callers), names shown as chips (`marked` the ones a finding is about), the page's tab that shows
    more (`tab`, with `link` what its link says), and how full it is when it has a limit (`meter`).
    """

    key: str
    label: str
    value: str
    means: str = ""
    is_code: bool = False
    tone: str = ""
    problem: str = ""
    command: str = ""
    items: list[str] = field(default_factory=list)
    chips: list[str] = field(default_factory=list)
    marked: list[str] = field(default_factory=list)
    tab: str = ""
    link: str = ""
    meter: SettingMeter | None = None


@dataclass
class SettingGroup:
    """
    A group of settings under its title ('Network'), with its key for the page's address.
    """

    key: str
    title: str
    rows: list[SettingRow]


@dataclass
class FunctionSettings:
    """
    A function's settings as the Settings tab shows them: its verdict (what it is in one sentence, and how many
    settings are worth changing) and the groups.
    """

    verdict: Verdict
    groups: list[SettingGroup]


def _day_words(moment: date) -> str:
    """
    date(2027, 3, 3) -> '3 Mar 2027'.
    """
    return f"{moment.day} {moment:%b %Y}"


def _runtime_row(fn: Function, status: RuntimeStatus) -> SettingRow:
    if fn.package_type == "Image":
        return SettingRow("runtime", "Runtime", "container image", is_code=False,
                          means="It runs the image's own runtime, so AWS doesn't patch it: rebuild the image to update.")
    row = SettingRow("runtime", "Runtime", fn.runtime or "-", is_code=True)
    if status.state in ENDED_RUNTIMES:
        row.tone, row.problem = "bad", "its runtime is out of support"
        ended = f" on {_day_words(status.deprecated)}" if status.deprecated else ""
        blocked = f", and blocks updates to it from {_day_words(status.block_update)}" if status.block_update else ""
        move = f" Move to {status.upgrade}." if status.upgrade else ""
        row.means = f"AWS stopped patching {fn.runtime}{ended}{blocked}.{move}"
    elif status.state == "ending":
        row.tone, row.problem = "warn", "its runtime's support ends soon"
        row.means = f"AWS stops patching it {status.label.split('(')[-1].rstrip(')')}."
        row.means += f" Move to {status.upgrade}." if status.upgrade else ""
    else:
        row.means = "Supported: AWS still patches it."
    if row.tone and status.upgrade:
        row.command = f"aws lambda update-function-configuration {_cli(fn)} --runtime {status.upgrade}"
    return row


def _package_row(fn: Function) -> SettingRow:
    if fn.package_type == "Image":
        return SettingRow("package", "Package", fn.image_uri or "a container image", is_code=bool(fn.image_uri),
                          means="Lambda pulls this image from ECR when it starts a new container.")
    return SettingRow("package", "Package", f"Zip, {human_size(fn.code_size)}",
                      means="Its code and the libraries it ships, zipped.", tab="code", link="See what's in it")


def _layer_item(layer_arn: str, size: int | None) -> str:
    account = layer_arn.split(":")[4] if layer_arn.count(":") >= 5 else ""
    owner = "published by AWS" if account in AWS_LAYER_ACCOUNTS else f"account {account}" if account else ""
    parts = [human_size(size) if size else "", owner]
    return " · ".join(part for part in parts if part)


def _layers_row(fn: Function) -> SettingRow:
    if not fn.layers:
        return SettingRow("layers", "Layers", "none", means="Everything it imports is in its own package.")
    noun = "layer" if len(fn.layers) == 1 else "layers"
    items = [f"{layer.name} · {_layer_item(layer.arn, layer.code_size)}".rstrip(" ·") for layer in fn.layers]
    return SettingRow(
        "layers", "Layers", f"{len(fn.layers)} {noun}, {human_size(fn.layer_size)}", items=items,
        means=("Unzipped into /opt before its code starts. The package and its layers together may be at most "
               f"{human_size(PACKAGE_UNZIPPED_LIMIT)} unzipped."),
    )


def _runtime_updates_row(fn: Function, detail: FunctionDetail) -> SettingRow | None:
    mode = detail.runtime_updates
    if mode is None:
        return None
    if mode == "Manual":
        return SettingRow("runtime_updates", "Runtime updates", "Manual", tone="warn",
                          problem="runtime updates are pinned",
                          means="It stays on one runtime version, so it doesn't get AWS's security patches.",
                          command=f"aws lambda put-runtime-management-config {_cli(fn)} --update-runtime-on Auto")
    if mode == "FunctionUpdate":
        return SettingRow("runtime_updates", "Runtime updates", "on each deploy",
                          means="It gets AWS's runtime patches only when its code or settings change.")
    return SettingRow("runtime_updates", "Runtime updates", "Auto",
                      means="Lambda moves it to each new patch of its runtime on its own.")


def _runs_group(fn: Function, detail: FunctionDetail, status: RuntimeStatus) -> SettingGroup:
    rows = [_runtime_row(fn, status)]
    if fn.handler:
        module = fn.handler.rsplit(".", 1)[0]
        rows.append(SettingRow("handler", "Handler", fn.handler, is_code=True, tab="code", link="Open in Code",
                               means=f"Lambda calls this for each event, from {module}."))
    arm = "Graviton: 20% less per GB-second than x86_64." if fn.arm else (
        "Intel or AMD. arm64 (Graviton) costs 20% less per GB-second, if its libraries have arm builds.")
    rows += [SettingRow("architecture", "Architecture", fn.architecture, is_code=True, means=arm),
             _package_row(fn), _layers_row(fn)]
    updates = _runtime_updates_row(fn, detail)
    return SettingGroup("runs", "What it runs", rows + ([updates] if updates else []))


def _timeout_row(fn: Function, marks: HealthMarks | None) -> SettingRow:
    row = SettingRow("timeout", "Timeout", f"{fn.timeout:,} s", tab="performance", link="See its runs",
                     means="A run that takes longer is stopped and counts as failed.")
    if marks is not None and marks.near_timeout:
        row.tone, row.problem = "warn", "its runs come close to the timeout"
        row.means = "Its longest run came within a tenth of this, so a slower day would cut runs off."
    elif marks is not None and marks.caller_gives_up:
        row.tone, row.problem = "warn", "a caller gives up before the timeout"
        row.means = "A caller stops waiting before this, so a slow run is retried while it still runs."
    return row


def _concurrency_row(fn: Function, detail: FunctionDetail) -> SettingRow:
    ready = sum(pc.requested for pc in detail.provisioned)
    warm = f" {_count(ready)} copies are kept started and ready (provisioned)." if ready else (
        " Each new container starts cold.")
    if fn.reserved_concurrency == 0:
        return SettingRow("concurrency", "Concurrency", "0 reserved", tone="bad", problem="it's switched off",
                          means="Every call is throttled: the function is switched off.",
                          command=f"aws lambda delete-function-concurrency {_cli(fn)}")
    if fn.reserved_concurrency is not None:
        return SettingRow("concurrency", "Concurrency", f"{_count(fn.reserved_concurrency)} reserved",
                          means=f"At most {_count(fn.reserved_concurrency)} run at once, and that many are kept "
                                f"for it alone.{warm}")
    return SettingRow("concurrency", "Concurrency", "shares the region's pool",
                      means=f"Nothing reserved: under load it competes with the region's other functions.{warm}")


def _resources_group(fn: Function, detail: FunctionDetail, marks: HealthMarks | None) -> SettingGroup:
    memory = SettingRow(
        "memory", "Memory", f"{fn.memory:,} MB", tab="cost", link="What other sizes would cost",
        means=(f"Also sets its CPU: {fn.vcpus:.2f} of a vCPU (a whole one at {MEMORY_PER_VCPU:,} MB). "
               "It's billed for this much for every second it runs."),
    )
    room = SettingRow("ephemeral_storage", "/tmp", f"{fn.ephemeral_storage:,} MB",
                      means="Scratch space for files; they last while the container does.")
    rows = [memory, _timeout_row(fn, marks), room, _concurrency_row(fn, detail)]
    if fn.file_systems:
        rows.append(SettingRow("file_systems", "File systems", f"{len(fn.file_systems)} mounted",
                               items=list(fn.file_systems), means="EFS folders it reads and writes like local ones."))
    return SettingGroup("resources", "Memory, time and room", rows)


def _url_row(fn: Function, detail: FunctionDetail) -> SettingRow:
    url = detail.url
    if url is None:
        return SettingRow("url", "Function URL", "none", means="No HTTPS address of its own.")
    if url.auth_type == "NONE":
        return SettingRow("url", "Function URL", url.url, is_code=True, tone="bad", problem="its URL needs no sign-in",
                          means="Anyone who has the URL can run it, and you pay for every call.",
                          command=f"aws lambda update-function-url-config {_cli(fn)} --auth-type AWS_IAM")
    return SettingRow("url", "Function URL", url.url, is_code=True,
                      means="Its own HTTPS address; callers sign their requests (AWS_IAM).")


def _network_group(fn: Function, detail: FunctionDetail) -> SettingGroup:
    if fn.vpc_id:
        items = [f"Subnet {subnet}" for subnet in fn.subnets]
        items += [f"Security group {group}" for group in fn.security_groups]
        zones = "" if len(fn.subnets) > 1 else " With one subnet, one zone going down stops it."
        vpc = SettingRow("vpc", "VPC", fn.vpc_id, is_code=True, items=items, means=(
            "It can reach what's inside the VPC (a database, a cache), and the internet and AWS's public endpoints "
            f"only through a NAT gateway or VPC endpoints there.{zones}"))
    else:
        vpc = SettingRow("vpc", "VPC", "not in a VPC", means=(
            "It reaches the internet and AWS services directly, and nothing private inside a VPC (an RDS database, a "
            "cache)."))
    return SettingGroup("network", "Network", [vpc, _url_row(fn, detail)])


def _caller_item(trigger: Trigger) -> str:
    extra = f", {trigger.detail}" if trigger.detail else ""
    return f"{trigger.kind} {trigger.source} · {trigger.via}{extra}".replace("  ", " ")


def _callers_row(fn: Function, detail: FunctionDetail) -> SettingRow:
    if "triggers" in detail.errors or "policy" in detail.errors:
        return SettingRow("callers", "Called by", "couldn't be read", means="Its triggers or policy weren't readable.")
    if not detail.triggers:
        return SettingRow("callers", "Called by", "nothing", means="No trigger or policy lets anything call it.")
    noun = "caller" if len(detail.triggers) == 1 else "callers"
    row = SettingRow("callers", "Called by", f"{len(detail.triggers)} {noun}",
                     items=[_caller_item(trigger) for trigger in detail.triggers])
    public = [trigger for trigger in detail.triggers if trigger.public and trigger.via == "resource policy"]
    if public:
        statement = public[0].statement or "<id>"
        row.tone, row.problem = "bad", "its policy lets anyone call it"
        row.means = "Its resource policy lets any AWS account run it, and you pay for every call."
        row.command = f"aws lambda remove-permission {_cli(fn)} --statement-id {statement}"
    else:
        row.means = "Nothing else may call it."
    return row


def _access_group(fn: Function, detail: FunctionDetail) -> SettingGroup:
    role_name = (fn.role or "").rsplit("/", 1)[-1]
    role = SettingRow("role", "Runs as", role_name or "-", is_code=bool(role_name), means=(
        "Its execution role: everything its code may do in AWS."))
    if role_name:
        role.command = f"aws iam list-attached-role-policies --role-name {role_name}"
    return SettingGroup("access", "Who may do what", [role, _callers_row(fn, detail)])


def _environment_meter(fn: Function) -> SettingMeter:
    """
    How much of Lambda's 4 KB for environment variables (names and values together) the function uses.
    """
    share = fn.env_bytes / ENVIRONMENT_LIMIT
    tone = "warn" if share >= ENVIRONMENT_NEARLY_FULL else ""
    return SettingMeter(share, f"{human_size(fn.env_bytes)} of {human_size(ENVIRONMENT_LIMIT)}", tone)


def _variables_row(fn: Function) -> SettingRow:
    if not fn.env_names:
        return SettingRow("variables", "Variables", "none", means="No environment variables.")
    row = SettingRow("variables", "Variables", f"{len(fn.env_names)} names", chips=list(fn.env_names),
                     means="Their values are never read here.", meter=_environment_meter(fn))
    secrets = secret_like(fn.env_names)
    if secrets:
        row.tone, row.problem = "warn", "a secret sits in its environment"
        row.marked = secrets
        row.means = (f"{', '.join(secrets)} {'look' if len(secrets) > 1 else 'looks'} like a secret: anyone "
                     "allowed lambda:GetFunction can read it. Keep it in Secrets Manager. "
                     "Values are never read here.")
    elif row.meter is not None and row.meter.tone:
        row.tone, row.problem = "warn", "its environment is nearly full"
        row.means = ("Lambda allows 4 KB of names and values together, and a deploy that goes over fails. Move "
                     "large values (lists, JSON) to Parameter Store or a file in the package. "
                     "Values are never read here.")
    return row


def _env_group(fn: Function) -> SettingGroup:
    names = _variables_row(fn)
    key = SettingRow("kms_key", "Encrypted with", fn.kms_key or "AWS's own key", is_code=bool(fn.kms_key),
                     means="A key of your own." if fn.kms_key else "Lambda's default key.")
    if fn.env_error:
        key.tone, key.problem = "bad", "it can't decrypt its environment"
        key.means = f"Lambda can't decrypt the variables ({fn.env_error.rstrip('.')}): calls fail until it can."
    return SettingGroup("env", "Environment", [names, key])


def _async_rows(fn: Function, detail: FunctionDetail) -> list[SettingRow]:
    config = detail.async_config
    if config is None:
        return []
    hours = config.max_age / 3600
    retries = SettingRow("retries", "Retries", f"{config.retries} more tries, for up to {hours:g} h",
                         means="For events sent to it without waiting (S3's, SNS's, EventBridge's).")
    kept = config.on_failure or fn.dead_letter
    if kept:
        return [retries, SettingRow("on_failure", "Then", kept.rsplit(":", 1)[-1], is_code=True,
                                    means="Events that still fail are kept there.")]
    asynchronous = [trigger for trigger in detail.triggers if trigger.asynchronous]
    dropped = SettingRow("on_failure", "Then", "dropped", tab="errors", link="Where failed events went",
                         means="No on-failure destination or dead-letter queue: events that still fail are lost.")
    if asynchronous:
        dropped.tone, dropped.problem = "bad", "failed events are dropped"
        dropped.command = keep_failed_command(fn)
    return [retries, dropped]


def _queue_rows(detail: FunctionDetail) -> list[SettingRow]:
    rows = []
    for queue in detail.queues.values():
        if queue.dead_letter_arn:
            value = f"to {queue.dead_letter_arn.rsplit(':', 1)[-1]} after {queue.max_receives} tries"
            means = "Messages that keep failing are moved there."
        else:
            value = "no dead-letter queue"
            means = f"Messages that keep failing are retried until the queue drops them ({queue.retention // 86400} d)."
        rows.append(SettingRow(f"queue:{queue.name}", queue.name, value, means=means))
    return rows


def _recursion_rows(fn: Function, detail: FunctionDetail) -> list[SettingRow]:
    """
    What Lambda does when the function's calls loop back to it through SQS, SNS, S3 or EventBridge: stop the loop
    (Terminate, the default) or let it run (Allow). No row when it couldn't be read.
    """
    if detail.recursion is None:
        return []
    if detail.recursion != "Allow":
        return [SettingRow("recursion", "Recursive loops", "stopped", means=(
            f"If its calls come back to it through SQS, SNS, S3 or EventBridge, Lambda stops the loop after about "
            f"{LOOP_STOPS_AFTER} calls."))]
    return [SettingRow(
        "recursion", "Recursive loops", "allowed", tone="warn", problem="recursive loops aren't stopped",
        means=("If its calls come back to it through SQS, SNS, S3 or EventBridge, the loop runs until something "
               "else stops it, and every call is billed. Allow only a loop that is meant to happen."),
        command=f"aws lambda put-function-recursion-config {_cli(fn)} --recursive-loop Terminate",
    )]


def _failure_group(fn: Function, detail: FunctionDetail) -> SettingGroup:
    rows = _async_rows(fn, detail) + _queue_rows(detail) + _recursion_rows(fn, detail)
    return SettingGroup("fail", "When it fails", rows)


def _log_group_row(fn: Function, detail: FunctionDetail) -> SettingRow:
    group = detail.log_group
    if group is None:
        return SettingRow("log_group", "Log group", fn.log_group or "-", is_code=bool(fn.log_group),
                          means="Not read.")
    stored = f", {human_size(group.stored_bytes)} stored" if group.stored_bytes is not None else ""
    if group.retention_days is not None:
        return SettingRow("log_group", "Log group", group.name, is_code=True, tab="logs", link="Read its logs",
                          means=f"Kept {group.retention_days} days{stored}.")
    row = SettingRow("log_group", "Log group", group.name, is_code=True, tab="logs", link="Read its logs",
                     means=f"Kept forever{stored}.")
    if (group.stored_bytes or 0) >= LOGS_WORTH_A_RETENTION:
        row.tone, row.problem = "warn", "its logs are kept forever"
        row.command = (f"aws logs put-retention-policy --log-group-name {group.name} --retention-in-days 30"
                       f"{_region_flag(fn)}")
    return row


def _log_class_row(fn: Function, detail: FunctionDetail) -> SettingRow | None:
    """
    The log group's class: Standard can be read line by line; Essentials (Infrequent Access until December 2026)
    only through Logs Insights, so the Logs and Errors tabs can't read it; Delivery is kept two days, to pass the
    logs on to S3 or Firehose. None when the class wasn't read.
    """
    group = detail.log_group
    if group is None or not group.log_class:
        return None
    if group.log_class in ESSENTIALS_CLASSES:
        return SettingRow("log_class", "Log class", "Essentials", tone="warn", problem="its logs can't be read run by run",
                          means=("Cheaper to store, but its lines can't be read one by one: the Logs and Errors tabs "
                                 "find nothing there. CloudWatch Logs Insights can query them. To read them here, "
                                 "point its logging at a Standard log group."),
                          command=(f"aws logs create-log-group --log-group-name {group.name}-standard"
                                   f"{_region_flag(fn)} && aws lambda update-function-configuration {_cli(fn)} "
                                   f"--logging-config LogGroup={group.name}-standard"))
    if group.log_class == "DELIVERY":
        return SettingRow("log_class", "Log class", "Delivery", means=(
            "For passing its logs on to S3 or Firehose: CloudWatch keeps them two days, and Logs Insights can't "
            "query them."))
    return SettingRow("log_class", "Log class", "Standard", means="Its lines can be read and searched run by run.")


def _logs_group(fn: Function, detail: FunctionDetail) -> SettingGroup:
    is_json = fn.log_format == "JSON"
    log_format = SettingRow("log_format", "Format", fn.log_format or "Text", means=(
        f"JSON lines, at level {fn.log_level or 'INFO'} and up." if is_json
        else "Plain lines. JSON lines can be searched by field in the Logs tab."))
    tracing = SettingRow("tracing", "X-Ray", "on" if fn.tracing == "Active" else "off", means=(
        "Each run is traced: what it calls and how long each call takes." if fn.tracing == "Active"
        else "No traces of what each run calls and how long each call takes."))
    log_class = _log_class_row(fn, detail)
    rows = [_log_group_row(fn, detail)] + ([log_class] if log_class else []) + [log_format, tracing]
    return SettingGroup("logs", "Logs and tracing", rows)


def _versions_row(detail: FunctionDetail) -> SettingRow:
    versions = detail.versions
    if not versions:
        return SettingRow("versions", "Versions", "$LATEST only", means="No version published: callers run $LATEST.")
    items = [f"v{v.version} · {_fmt_dt(v.last_modified)}" + (f" · {v.description}" if v.description else "")
             for v in versions[-5:]]
    aliases = ", ".join(f"{alias.name} → v{alias.version}" for alias in detail.aliases)
    means = f"Aliases: {aliases}." if aliases else "No aliases: callers run $LATEST, so a change goes live at once."
    return SettingRow("versions", "Versions", f"$LATEST and {len(versions)} published", items=items, means=means)


def _versions_group(fn: Function, detail: FunctionDetail) -> SettingGroup:
    tags = SettingRow("tags", "Tags", f"{len(fn.tags)}" if fn.tags else "none",
                      chips=[f"{key} = {value}" for key, value in fn.tags.items()])
    return SettingGroup("versions", "Versions and tags", [_versions_row(detail), tags])


def _state_group(fn: Function) -> SettingGroup | None:
    rows = []
    if fn.state in ("Failed", "Inactive", "Pending"):
        tone = "bad" if fn.state == "Failed" else ""
        rows.append(SettingRow("state", "State", fn.state, tone=tone, problem="it's in the Failed state" if tone else "",
                               means=fn.state_reason or ""))
    if fn.last_update == "Failed":
        rows.append(SettingRow("last_update", "Last update", "failed", tone="bad", problem="its last update failed",
                               means=f"{fn.last_update_reason or ''} It still runs what it ran before.".strip()))
    return SettingGroup("state", "State", rows) if rows else None


def _describe(fn: Function) -> str:
    runtime = "container-image" if fn.package_type == "Image" else (fn.runtime or "")
    memory = f"{fn.memory / 1024:g} GB" if fn.memory % 1024 == 0 else f"{fn.memory:,} MB"
    network = f"inside {fn.vpc_id}" if fn.vpc_id else "outside any VPC"
    role = (fn.role or "").rsplit("/", 1)[-1]
    article = "An" if runtime[:1].lower() in "aeiou" else "A"
    running_as = f", running as {role}" if role else ""
    return f"{article} {runtime} function with {memory} and a {fn.timeout:,} s timeout, {network}{running_as}"


def settings_verdict(fn: Function, groups: list[SettingGroup]) -> Verdict:
    """
    How many settings are worth changing and what's wrong with each ('3 settings worth changing', then 'Its runtime
    is out of support, ...'), toned by the worst of them, then what the function is in one sentence.
    """
    toned = [row for group in groups for row in group.rows if row.tone]
    if not toned:
        return Verdict("Nothing in its settings to change", f"{_describe(fn)}.", "ok")
    noun = "setting" if len(toned) == 1 else "settings"
    problems = ", ".join(row.problem for row in toned)
    tone = "bad" if any(row.tone == "bad" for row in toned) else "warn"
    detail = f"{problems[:1].upper()}{problems[1:]}. {_describe(fn)}."
    return Verdict(f"{len(toned)} {noun} worth changing", detail, tone)


def function_settings(detail: FunctionDetail, status: RuntimeStatus,
                      marks: HealthMarks | None = None) -> FunctionSettings:
    """
    A function's settings for the Settings tab, from what describe() read: each group of settings in plain words,
    toned where a finding is about one, and the verdict over them. `marks` (health_marks) tones the timeout.
    """
    fn = detail.function
    state = _state_group(fn)
    groups = [
        _runs_group(fn, detail, status), _resources_group(fn, detail, marks), _network_group(fn, detail),
        _access_group(fn, detail), _env_group(fn), _failure_group(fn, detail), _logs_group(fn, detail),
        _versions_group(fn, detail),
    ]
    groups = ([state] if state else []) + [group for group in groups if group.rows]
    return FunctionSettings(settings_verdict(fn, groups), groups)
