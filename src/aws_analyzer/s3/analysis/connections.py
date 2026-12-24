"""
What a bucket is connected to by its own settings, as a map: the AWS services its policy lets write to it or read from
it, the bucket, the functions, queues, topics and EventBridge rules its events go to, and the buckets its copies and
access logs go to. A target that's gone, or that doesn't let the bucket in, loses its events without an error anywhere,
so each one says how it stands and how to fix it. Pure: the bucket's settings (BucketLinks) and what was found out about
each target (TargetCheck) are read elsewhere.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from fnmatch import fnmatchcase
from typing import Any, Iterable

from ..._kit.connections import ConnectionNode, ConnectionWire, ConnectionFact, Opening
from ..._kit.fmt import _plural

from ..helpers import parse_s3_uri
from .notifications import EventNotification
from .policy import _as_list

WRITES, READS, HERE, TARGETS, RULES = "in", "readers", "here", "out", "rules"
HERE_KEY, EVENTS_KEY = "here", "eventbridge"
OK, MISSING, REFUSED, LOCKED, ELSEWHERE, UNKNOWN = "ok", "missing", "refused", "locked", "elsewhere", "unknown"
S3_PRINCIPAL = "s3.amazonaws.com"
S3_EVENT_SOURCE = "aws.s3"
_S3_EVENT_TYPE = "Object "
_BUCKET_ARN = "arn:aws:s3:::"
_BROKEN = (MISSING, REFUSED, LOCKED)
_TARGET_ICONS = {"Lambda function": "lambda", "SQS queue": "messaging", "SNS topic": "messaging"}
_NOTES = {MISSING: "Isn't there any more", REFUSED: "Doesn't let this bucket in",
          LOCKED: "Its encryption key keeps S3 out", ELSEWHERE: "Not checked: it's in another region or account",
          UNKNOWN: "Couldn't be checked"}
_SERVICES = {
    "cloudtrail": ("CloudTrail", "The account's record of API calls."),
    "logging.s3": ("S3 access logs", "Another bucket's record of the requests it got."),
    "delivery.logs": ("AWS log delivery", "Logs AWS writes for you: VPC flow logs, load balancers, Route 53 and more."),
    "logdelivery.elasticloadbalancing": ("Load balancer logs", "The requests a load balancer got."),
    "cloudfront": ("CloudFront", "A website or download address that serves this bucket's files."),
    "config": ("AWS Config", "The history of your resources' settings."),
    "ses": ("Amazon SES", "Emails received, saved as files."),
    "s3": ("S3 itself", "Inventory lists, storage reports or batch job results from a bucket."),
    "guardduty": ("GuardDuty", "Security findings, exported."),
}
_SETTINGS_WORDS = {"notifications": ("event notifications", "s3:GetBucketNotification"),
                   "policy": ("bucket policy", "s3:GetBucketPolicy"),
                   "replication": ("replication rules", "s3:GetReplicationConfiguration"),
                   "logging": ("access log setting", "s3:GetBucketLogging")}


@dataclass
class BucketLinks:
    """
    A bucket's own settings that connect it to something: its event notifications, policy, replication rules and the
    s3:// place its access logs go ('' when they're off). `errors` has the settings that couldn't be read.
    """

    bucket: str
    region: str = ""
    notifications: list[EventNotification] = field(default_factory=list)
    policy: dict[str, Any] | None = None
    replication: list[dict[str, Any]] = field(default_factory=list)
    logging: str = ""
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class TargetCheck:
    """
    How a function, queue or topic the bucket notifies stands: 'ok', 'missing', 'refused' (its policy leaves the bucket
    out), 'locked' (its encryption key does), 'elsewhere' (this can't read there) or 'unknown' (`why` it couldn't be
    checked). `fix` is the command that lets the bucket in, `is_unheard` a topic nobody is subscribed to.
    """

    state: str = UNKNOWN
    why: str = ""
    fix: str = ""
    facts: list[ConnectionFact] = field(default_factory=list)
    opens: list[Opening] = field(default_factory=list)
    is_unheard: bool = False


@dataclass
class EventRule:
    """
    An EventBridge rule on the account's default bus: the events it picks, whether it's on, and its targets' names.
    """

    name: str
    pattern: dict[str, Any] | None
    is_enabled: bool = True
    targets: list[str] = field(default_factory=list)


@dataclass
class BucketMap:
    """
    The map: its things, wires, findings, a sentence on top, and notes on what couldn't be read or isn't shown.
    """

    headline: str
    nodes: list[ConnectionNode]
    wires: list[ConnectionWire]
    findings: list[tuple[str, str]]
    notes: list[str]


def bucket_arn(bucket: str) -> str:
    """
    'acme-raw' -> 'arn:aws:s3:::acme-raw'.
    """
    return f"{_BUCKET_ARN}{bucket}"


def _allowed_ways(statement: dict[str, Any]) -> set[str]:
    """
    Whether a policy statement's actions write files, read them, or neither (GetBucketAcl on its own is a check a
    service makes before it writes).
    """
    actions = [str(action).lower() for action in _as_list(statement.get("Action"))]
    ways = set()
    if any(fnmatchcase("s3:putobject", action) for action in actions):
        ways.add(WRITES)
    if any(fnmatchcase("s3:getobject", action) for action in actions):
        ways.add(READS)
    return ways


def _source_arns(statement: dict[str, Any]) -> list[str]:
    clauses = [each for each in (statement.get("Condition") or {}).values() if isinstance(each, dict)]
    return [str(arn) for clause in clauses for key, value in clause.items() if key.lower() == "aws:sourcearn"
            for arn in _as_list(value)]


def _service_node(principal: str, sources: list[str], lane: str) -> ConnectionNode:
    short = principal.removesuffix(".amazonaws.com")
    name, says = _SERVICES.get(short, (short, ""))
    does = "write files here" if lane == WRITES else "read its files"
    buckets = [arn.removeprefix(_BUCKET_ARN) for arn in sources if arn.startswith(_BUCKET_ARN) and "*" not in arn]
    return ConnectionNode(
        key=f"service:{short}", lane=lane, icon="cloud", name=name, kind="AWS service",
        says=f"{says} The bucket policy lets it {does}.".strip(),
        facts=[ConnectionFact("Allowed as", principal, code=True),
               *(ConnectionFact("Only for", arn, code=True) for arn in sources)],
        opens=[Opening(f"Open {each}", "bucket_page", each) for each in buckets],
    )


def policy_services(policy: dict[str, Any] | None) -> list[ConnectionNode]:
    """
    The AWS services a bucket policy lets write to the bucket or read from it, a service once.
    """
    ways: dict[str, set[str]] = {}
    sources: dict[str, list[str]] = {}
    for statement in _as_list((policy or {}).get("Statement") or []):
        principal = statement.get("Principal")
        allowed = _allowed_ways(statement)
        if statement.get("Effect") != "Allow" or not isinstance(principal, dict) or not allowed:
            continue
        for service in _as_list(principal.get("Service") or []):
            ways.setdefault(service, set()).update(allowed)
            sources.setdefault(service, []).extend(_source_arns(statement))
    return [_service_node(service, list(dict.fromkeys(sources[service])), WRITES if WRITES in found else READS)
            for service, found in ways.items()]


def _value_matches(wanted: Any, value: str) -> bool:
    """
    Whether one value of an EventBridge pattern takes `value`: the text itself, a prefix, a suffix or a wildcard. A
    filter this doesn't know counts as taking it.
    """
    if not isinstance(wanted, dict):
        return wanted == value
    if isinstance(wanted.get("prefix"), str):
        return value.startswith(wanted["prefix"])
    if isinstance(wanted.get("suffix"), str):
        return value.endswith(wanted["suffix"])
    if isinstance(wanted.get("wildcard"), str):
        return fnmatchcase(value, wanted["wildcard"])
    if "anything-but" in wanted and not isinstance(wanted["anything-but"], dict):
        return value not in _as_list(wanted["anything-but"])
    return True


def _is_object_event(wanted: Any) -> bool:
    return not isinstance(wanted, str) or wanted.startswith(_S3_EVENT_TYPE)


def rule_takes(pattern: dict[str, Any] | None, bucket: str) -> bool:
    """
    Whether an EventBridge rule's pattern picks events this bucket sends ('Object Created', ...). One for S3's API calls
    recorded by CloudTrail doesn't: those don't come from the bucket's setting. A schedule has no pattern.
    """
    if not pattern:
        return False
    if "source" in pattern and not any(_value_matches(each, S3_EVENT_SOURCE) for each in _as_list(pattern["source"])):
        return False
    if "detail-type" in pattern and not any(_is_object_event(each) for each in _as_list(pattern["detail-type"])):
        return False
    detail = pattern.get("detail")
    about = detail.get("bucket") if isinstance(detail, dict) else None
    names = _as_list(about.get("name") or []) if isinstance(about, dict) else []
    return not names or any(_value_matches(each, bucket) for each in names)


def _rule_node(rule: EventRule) -> ConnectionNode:
    sends = ", ".join(rule.targets) or "nothing"
    return ConnectionNode(
        key=f"rule:{rule.name}", lane=RULES, icon="messaging", name=rule.name, kind="EventBridge rule",
        says="Picks this bucket's events off the event bus and passes them on.",
        note="" if rule.is_enabled else "Turned off", tone="" if rule.is_enabled else "warn",
        facts=[ConnectionFact("Sends them to", sends)], opens=[Opening("Open the rule", "rule", rule.name)],
        gone=f"the bucket's events stop reaching {sends}." if rule.targets else "",
    )


def _what_is_sent(sent: list[EventNotification]) -> str:
    """
    "new objects under 'raw/' and deletions", the target left out.
    """
    return " and ".join(dict.fromkeys(each.describe().rsplit(" -> ", 1)[0] for each in sent))


def _target_node(sent: list[EventNotification], check: TargetCheck) -> ConnectionNode:
    first = sent[0]
    says = {"Lambda function": "Runs each time", "SQS queue": "Holds a message each time",
            "SNS topic": "Tells its subscribers each time"}[first.target]
    stops = {"Lambda function": "its files stop being processed.", "SQS queue": "whatever reads the queue hears nothing.",
             "SNS topic": "its subscribers hear nothing."}[first.target]
    is_broken = check.state in _BROKEN
    note = "Nobody is subscribed" if check.is_unheard and check.state == OK else _NOTES.get(check.state, "")
    return ConnectionNode(
        key=f"target:{first.arn}", lane=TARGETS, icon=_TARGET_ICONS[first.target], name=first.name, kind=first.target,
        says=f"{says} the bucket has {_what_is_sent(sent)}.",
        note=f"{note} ({check.why})" if check.state == UNKNOWN and check.why else note,
        tone="bad" if is_broken else "warn" if check.is_unheard else "",
        facts=[*check.facts, ConnectionFact("ARN", first.arn or "", code=True)],
        opens=[] if check.state == MISSING else check.opens, gone="" if check.state == MISSING else stops,
    )


def _target_finding(bucket: str, sent: list[EventNotification], check: TargetCheck) -> tuple[str, str] | None:
    """
    What's wrong with a target and what to do about it, None when nothing is.
    """
    name, what, kind = sent[0].name, _what_is_sent(sent), sent[0].target
    if check.state == MISSING:
        return ("warn", f"{kind} {name} isn't there any more: the bucket still sends it {what}, and those events are "
                        "lost. Point the notification at what should get them, or remove it (aws s3api "
                        f"get-bucket-notification-configuration --bucket {bucket} shows it).")
    if check.state == REFUSED:
        return ("warn", f"{name} doesn't let this bucket in: S3 can't deliver {what}, and nothing says so. "
                        f"Allow it: {check.fix}")
    if check.state == LOCKED:
        then = f"Use a key SQS manages instead: {check.fix}" if check.fix else (
            "Give it a customer managed key whose policy lets s3.amazonaws.com use it.")
        return ("warn", f"{name} is encrypted with a key S3 can't use: AWS's own key can't be shared with S3, so "
                        f"{what} never arrive. {then}")
    if check.is_unheard and check.state == OK:
        return ("info", f"Nobody is subscribed to {name}: the bucket tells it about {what}, and the messages go "
                        "nowhere. Subscribe what should hear them, or remove the notification.")
    return None


def _bus_node(rules: list[EventRule] | None) -> ConnectionNode:
    note, tone = "", ""
    if rules is None:
        note = "Its rules couldn't be read"
    elif not rules:
        note, tone = "No rule picks these events", "warn"
    return ConnectionNode(
        key=EVENTS_KEY, lane=TARGETS, icon="messaging", name="EventBridge", kind="The account's event bus", note=note,
        tone=tone, says="Gets every event of this bucket. Its rules decide which go on, and where.",
        opens=[Opening("See its rules", "bus", "default")], gone="every rule for this bucket's events goes quiet.",
    )


def _copied(rule: dict[str, Any]) -> str:
    """
    What a replication rule copies: 'files under raw/' or 'every file'.
    """
    chosen = rule.get("Filter") or {}
    prefix = chosen.get("Prefix") or (chosen.get("And") or {}).get("Prefix") or rule.get("Prefix") or ""
    return f"files under {prefix}" if prefix else "every file"


def _copy_nodes(rules: list[dict[str, Any]]) -> list[ConnectionNode]:
    by_bucket: dict[str, list[dict[str, Any]]] = {}
    for rule in rules:
        name = str((rule.get("Destination") or {}).get("Bucket", "")).removeprefix(_BUCKET_ARN)
        by_bucket.setdefault(name, []).append(rule)
    nodes = []
    for name, own in by_bucket.items():
        is_on = any(rule.get("Status") == "Enabled" for rule in own)
        what = " and ".join(dict.fromkeys(_copied(rule) for rule in own))
        nodes.append(ConnectionNode(
            key=f"copy:{name}", lane=TARGETS, icon="s3", name=name, kind="S3 bucket, its copy",
            says=f"Replication copies {what} to it as they're written.",
            note="" if is_on else "Replication is turned off", tone="" if is_on else "warn",
            opens=[Opening("Open the bucket", "bucket_page", name)], gone="new files stop being copied."))
    return nodes


def _log_node(place: str) -> ConnectionNode:
    name, prefix = parse_s3_uri(place)
    return ConnectionNode(
        key="logs", lane=TARGETS, icon="s3", name=name, kind="S3 bucket, its access logs",
        says="Every request to this bucket is written there, for you to look back at.",
        facts=[ConnectionFact("Under", prefix, code=True)] if prefix else [],
        opens=[Opening("Browse the logs", "bucket", place), Opening("Open the bucket", "bucket_page", name)],
        gone="requests are no longer recorded.")


def notified_targets(notifications: Iterable[EventNotification]) -> dict[str, list[EventNotification]]:
    """
    The functions, queues and topics notified, each ARN with every notification that goes to it.
    """
    by_arn: dict[str, list[EventNotification]] = {}
    for each in notifications:
        if each.arn:
            by_arn.setdefault(each.arn, []).append(each)
    return by_arn


def _headline(links: BucketLinks, nodes: list[ConnectionNode]) -> str:
    broken = [node for node in nodes if node.tone == "bad"]
    sent_to = [node for node in nodes if node.lane == TARGETS]
    if len(broken) == 1:
        return f"{broken[0].name} isn't getting this bucket's events"
    if broken:
        return f"{len(broken)} of the places it sends events to aren't getting them"
    if len(nodes) == 1:
        return "Not every connection could be read" if links.errors else "Nothing is connected to it by its settings"
    if not sent_to:
        return "It sends its events, copies and logs nowhere"
    return f"What happens here reaches {_plural(len(sent_to), 'other place')}"


def _wires(nodes: list[ConnectionNode]) -> list[ConnectionWire]:
    wires = []
    for node in nodes:
        if node.lane == WRITES:
            wires.append(ConnectionWire(node.key, HERE_KEY, node.tone))
        elif node.lane in (TARGETS, READS):
            wires.append(ConnectionWire(HERE_KEY, node.key, node.tone))
        elif node.lane == RULES:
            wires.append(ConnectionWire(EVENTS_KEY, node.key, node.tone))
    return wires


def _notes(errors: dict[str, str]) -> list[str]:
    unread = [f"Its {_SETTINGS_WORDS[section][0]} couldn't be read ({code}), so what it connects to is missing here: "
              f"it needs {_SETTINGS_WORDS[section][1]}." for section, code in errors.items()]
    return [*unread, "This is what the bucket's own settings name. Code, jobs and people that read or write its files "
                     "with their own permissions don't show here."]


def bucket_map(links: BucketLinks, checks: dict[str, TargetCheck], rules: list[EventRule] | None) -> BucketMap:
    """
    The bucket's map. `checks` holds how each notified target stands, by ARN; `rules` the rules of the account's default
    event bus (None when they couldn't be read), of which the ones that take this bucket's events are drawn.
    """
    here = ConnectionNode(key=HERE_KEY, lane=HERE, icon="s3", name=links.bucket, kind="This bucket", says="",
                          facts=[ConnectionFact("Region", links.region)] if links.region else [],
                          opens=[Opening("Browse its files", "bucket", f"s3://{links.bucket}/")])
    nodes = [*policy_services(links.policy), here]
    findings: list[tuple[str, str]] = []
    for arn, sent in notified_targets(links.notifications).items():
        check = checks.get(arn, TargetCheck())
        nodes.append(_target_node(sent, check))
        finding = _target_finding(links.bucket, sent, check)
        findings += [finding] if finding else []
    if any(each.target == "EventBridge" for each in links.notifications):
        taking = None if rules is None else [rule for rule in rules if rule_takes(rule.pattern, links.bucket)]
        nodes += [_bus_node(taking), *(_rule_node(rule) for rule in taking or [])]
        if taking == []:
            findings.append(("info", "No EventBridge rule picks this bucket's events: it sends them all, and they stop "
                                     "at the event bus. Add a rule for source aws.s3, or turn the setting off."))
    nodes += _copy_nodes(links.replication)
    nodes += [_log_node(links.logging)] if links.logging else []
    findings.sort(key=lambda finding: finding[0] != "warn")
    return BucketMap(_headline(links, nodes), nodes, _wires(nodes), findings, _notes(links.errors))
