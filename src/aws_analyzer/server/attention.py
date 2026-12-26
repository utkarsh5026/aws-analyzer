"""
What needs attention in one service: the page runs the service's own overview (Lambda's functions(), S3's
overview(), DynamoDB's tables(), ...) when its page opens, the same report a notebook draws, and reads its answer
out of the blocks it drew: the verdict, the cards, and every finding as a `Concern` (what's wrong, the rest of the
sentence, the resources it names, how bad), worst first. Only the service opened is read; the runner keeps what it
found for ATTENTION_KEPT, so Home's "Checked so far" and the quick look reuse it without asking AWS again.

The blocks are the Views' own (_Findings, a "Warnings" _Table, Lambda's _Todo, S3's _Fixes), so a finding a
service adds shows here with no change.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import TYPE_CHECKING, Any, Callable, Iterable

from .._kit.blockjson import _prose_parts
from .._kit.blocks import _Cards, _Findings, _Note, _Table, _Tone, _Verdict
from .._kit.render import _prose_sentences, _split_lead

if TYPE_CHECKING:
    from .visits.changes import SinceThen

ATTENTION_KEPT = 900
_LEVEL_ORDER = {"bad": 0, "warn": 1, "info": 2}
_WARNINGS_TITLE = "warnings"
_SHORTEST_NAME = 3
_ACCOUNT_KIND = "account"
_NOTHING_CARD = re.compile(r"(none|-|\$?0(\.0+)?)( .*)?")


@dataclass(frozen=True)
class Check:
    """
    How a service is checked: the command whose report says what needs attention, what to say when the report has
    nothing in it ('No Lambda functions'), its arguments, the command and parameter that open one of the resources a
    finding names (a bucket's bucket_info(bucket=...)), and whether another region may hold some.
    """

    command: str
    nothing: str
    kwargs: dict[str, Any] = field(default_factory=dict)
    opens: tuple[str, str] = ("", "")
    is_regional: bool = True


CHECKS: dict[str, Check] = {
    "s3": Check("overview", "No buckets", opens=("bucket_info", "bucket"), is_regional=False),
    "lambda_functions": Check("functions", "No Lambda functions", opens=("function_info", "name")),
    "dynamodb": Check("tables", "No DynamoDB tables", opens=("table_info", "table")),
    "stepfunctions": Check("overview", "No state machines", opens=("state_machine", "name")),
    "apigateway": Check("apis", "No APIs", opens=("api_info", "name")),
    "messaging": Check("overview", "No queues, topics or rules"),
    "athena": Check("overview", "No Athena queries in 7 days, and no tables or crawlers", opens=("table_info", "table")),
    "bedrock_kb": Check("kbs", "No knowledge bases", opens=("kb_info", "kb")),
    "bedrock_chat": Check("kbs", "No knowledge bases"),
    "opensearch": Check("overview", "No domains or collections", opens=("indexes", "target")),
    "sagemaker_env": Check("running", "Nothing running"),
    "vpc": Check("vpcs", "No VPCs", opens=("vpc_info", "vpc")),
}


@dataclass(frozen=True)
class Target:
    """
    A resource a concern names, and the command (with its arguments, as form texts) that opens it.
    """

    name: str
    command: str = ""
    arguments: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class ConcernCase:
    """
    What a concern says about one of its resources alone: its name ('' when the concern has a single case), the
    sentences only it has, as _prose_parts, and the AWS CLI commands that fix it, whole.
    """

    name: str
    parts: list[dict[str, Any]]
    commands: list[str]


@dataclass(frozen=True)
class Concern:
    """
    One thing that needs attention: how bad ('bad', 'warn' or 'info'), what's wrong (the sentence's lead), the
    rest (why it matters, what to do), and the resources it's about. `parts` is the detail as _prose_parts, only what
    holds for every resource, and `cases` what differs between them (a price, each one's command).
    """

    level: str
    headline: str
    detail: str
    targets: list[Target] = field(default_factory=list)
    parts: list[dict[str, Any]] = field(default_factory=list)
    cases: list[ConcernCase] = field(default_factory=list)


@dataclass(frozen=True)
class Attention:
    """
    What one check of a service found: the call it ran, the report's verdict and cards, the concerns worst first,
    a note when the report couldn't be read (a missing permission), when, how long it took, whether it came
    from what the server kept, and, when the service has nothing in it, that ('No Lambda functions') and whether
    another region may hold some. `since` is what changed since the last visit, None on a first one.
    """

    service: str
    call: str
    command: str
    verdict: str
    tone: str
    cards: list[list[str]]
    concerns: list[Concern]
    note: str
    checked_at: datetime
    seconds: float
    from_memory: bool = False
    nothing: str = ""
    is_regional: bool = True
    since: SinceThen | None = None


def check_for(key: str) -> Check | None:
    """
    How a service is checked, or None when it has no overview to check yet.
    """
    return CHECKS.get(key)


def _concern(level: str, message: str, names: Iterable[str]) -> Concern:
    lead, _, rest = _split_lead(message)
    targets = [Target(name) for name in dict.fromkeys(names) if name]
    if not lead:
        return Concern(level, message, "", targets)
    return Concern(level, lead, rest, targets)


def _cell_text(cell: Any) -> str:
    return cell.text if isinstance(cell, _Tone) else str(cell)


def _is_warnings_table(block: _Table) -> bool:
    return block.title.lower().startswith(_WARNINGS_TITLE) and len(block.headers) >= 2


def _table_concerns(block: _Table) -> list[Concern]:
    """
    A "Warnings" table's rows, (resource, warning): DynamoDB's, OpenSearch's and the knowledge bases' overviews.
    """
    return [_concern("warn", _cell_text(row[-1]), [_cell_text(row[0])]) for row in block.rows if len(row) >= 2]


def _without_region(label: str) -> str:
    """
    'orders-etl (eu-west-1)' -> 'orders-etl': a function's label in a report that covers several regions.
    """
    return re.sub(r"\s+\([a-z]{2}(-[a-z]+)+-\d\)$", "", label)


def _todo_concerns(block: Any) -> list[Concern]:
    """
    Lambda's problems to fix: one concern per kind, its heading and why, with each function that has it.
    """
    found = []
    for issue in [*block.first, *block.rest]:
        is_about_the_account = issue.kind.key == _ACCOUNT_KIND
        names = [] if is_about_the_account else [_without_region(label) for label in issue.who]
        detail = issue.kind.why or (issue.hits[0][1] if issue.hits else "")
        found.append(Concern(issue.level, issue.kind.title, detail, [Target(name) for name in names]))
    return found


def _fixes_concerns(block: Any) -> list[Concern]:
    """
    S3's fixes: each change that clears warnings, why, and the buckets it covers.
    """
    return [Concern(fix.severity if fix.severity in _LEVEL_ORDER else "warn", fix.title, fix.why,
                    [Target(bucket) for bucket in fix.buckets]) for fix in block.fixes]


def _service_readers() -> dict[type, Callable[[Any], list[Concern]]]:
    """
    The blocks a service draws its findings with, other than the shared ones. Imported here, when a check runs,
    so the server loads a service only once its page is opened.
    """
    from ..lambda_functions.blocks.fleet import _Todo
    from ..s3.blocks import _Fixes

    return {_Todo: _todo_concerns, _Fixes: _fixes_concerns}


def _block_concerns(block: Any, readers: dict[type, Callable[[Any], list[Concern]]]) -> list[Concern]:
    if isinstance(block, _Findings):
        return [_concern(level, message, []) for level, message in block.items]
    if isinstance(block, _Table) and _is_warnings_table(block):
        return _table_concerns(block)
    reader = readers.get(type(block))
    return reader(block) if reader else []


def _mentioned(message: str, names: Iterable[str]) -> list[str]:
    """
    The names a sentence mentions, as whole words ('orders' isn't found in 'orders-etl').
    """
    found = []
    for name in names:
        if len(name) < _SHORTEST_NAME:
            continue
        if re.search(rf"(?<![\w.-]){re.escape(name)}(?![\w-])", message):
            found.append(name)
    return found


def _with_names(concern: Concern, names: list[str]) -> Concern:
    """
    A concern that named no resource, with the ones its sentence mentions out of the service's names.
    """
    if concern.targets or not names:
        return concern
    mentioned = _mentioned(f"{concern.headline} {concern.detail}", names)
    return replace(concern, targets=[Target(name) for name in mentioned])


def _cli_commands(parts: list[dict[str, Any]]) -> list[str]:
    return [part["call"] for part in parts if "call" in part and part["action"].get("cli")]


def _without_arguments(parts: list[dict[str, Any]]) -> str:
    """
    A sentence with each AWS CLI command cut to its first three words, as the page shows it: the same for two
    resources when only their commands' arguments differ.
    """
    pieces = []
    for part in parts:
        text = str(part.get("text") or part.get("money") or part.get("call"))
        is_command = "call" in part and part["action"].get("cli")
        pieces.append(" ".join(text.split()[:3]) if is_command else text)
    return "".join(pieces)


def _joined(sentences: list[list[dict[str, Any]]]) -> list[dict[str, Any]]:
    parts: list[dict[str, Any]] = []
    for sentence in sentences:
        parts += [{"text": " "}, *sentence] if parts else sentence
    return parts


def _capitalised(concern: Concern) -> str:
    """
    A finding's rest, written to follow its lead's colon, as a sentence of its own. One that starts with a name, a
    call or a command keeps it as it's typed.
    """
    detail = concern.detail
    first_word = re.match(r"([a-z']+)[ ,]", detail)
    is_name = first_word and first_word[1] in {"aws", *(target.name for target in concern.targets)}
    return detail[:1].upper() + detail[1:] if first_word and not is_name else detail


def _grouped(alike: list[Concern]) -> Concern:
    """
    Concerns with the same headline as one, naming all their resources: the sentences they share once, and a case per
    resource for the rest and for its own commands.
    """
    sentences = [[_prose_parts(each) for each in _prose_sentences(_capitalised(concern))] for concern in alike]
    said = [{_without_arguments(sentence) for sentence in each} for each in sentences]
    shared = set.intersection(*said)
    cases = []
    for concern, own in zip(alike, sentences):
        name = ", ".join(target.name for target in concern.targets) if len(alike) > 1 else ""
        differs = [sentence for sentence in own if _without_arguments(sentence) not in shared]
        commands = [command for sentence in own for command in _cli_commands(sentence)]
        if differs or commands:
            cases.append(ConcernCase(name, _joined(differs), list(dict.fromkeys(commands))))
    common = [sentence for sentence in sentences[0] if _without_arguments(sentence) in shared]
    targets = {target.name: target for concern in alike for target in concern.targets}
    return replace(alike[0], targets=list(targets.values()), parts=_joined(common), cases=cases)


def _same_merged(concerns: list[Concern]) -> list[Concern]:
    """
    The same finding for several resources as one concern naming them all, worst first, in the report's order.
    """
    alike: dict[tuple[str, str], list[Concern]] = {}
    for concern in concerns:
        alike.setdefault((concern.level, concern.headline), []).append(concern)
    merged = [_grouped(group) for group in alike.values()]
    return sorted(merged, key=lambda concern: _LEVEL_ORDER.get(concern.level, len(_LEVEL_ORDER)))


def concerns_of(reports: list[list[Any]], names: list[str] | None = None) -> list[Concern]:
    """
    Every finding in a check's reports as Concerns, worst first, the same finding for several resources merged.
    `names` (the service's resources, when the search has read them) lets a sentence that names one point at it.
    """
    readers = _service_readers()
    found = [concern for blocks in reports for block in blocks for concern in _block_concerns(block, readers)]
    return _same_merged([_with_names(concern, names or []) for concern in found])


def verdict_of(reports: list[list[Any]]) -> tuple[str, str]:
    """
    The report's answer in a sentence and its tone, when it has one.
    """
    for blocks in reports:
        for block in blocks:
            if isinstance(block, _Verdict):
                return block.headline, block.tone
    return "", ""


def cards_of(reports: list[list[Any]]) -> list[list[str]]:
    """
    The report's cards as [label, value, tone]: the few numbers it leads with.
    """
    cards = []
    for blocks in reports:
        for block in blocks:
            if isinstance(block, _Cards):
                cards += [[str(part) for part in (*card, "")[:3]] for card in block.items]
    return cards


def note_of(reports: list[list[Any]]) -> str:
    """
    When the check couldn't read the service (only notes came back: a missing permission, a wrong region), what
    the first warning note says; else ''.
    """
    blocks = [block for report in reports for block in report]
    if any(not isinstance(block, _Note) for block in blocks):
        return ""
    warnings = [block.text for block in blocks if isinstance(block, _Note) and block.level == "warn"]
    notes = warnings or [block.text for block in blocks if isinstance(block, _Note)]
    return notes[0] if notes else ""


def has_warning_note(reports: list[list[Any]]) -> bool:
    """
    Whether the check says a part of the service couldn't be read.
    """
    return any(isinstance(block, _Note) and block.level == "warn" for report in reports for block in report)


def _holds_nothing(block: Any) -> bool:
    """
    Whether a block shows nothing of the service's: a card of zeros, a table without a row, an ordinary note.
    """
    if isinstance(block, _Cards):
        return all(_NOTHING_CARD.fullmatch(_cell_text(card[1])) for card in block.items)
    if isinstance(block, _Table):
        return not block.rows
    return not (isinstance(block, _Note) and block.level == "warn")


def nothing_of(reports: list[list[Any]], concerns: list[Concern], check: Check) -> str:
    """
    What to say when the service has nothing in it ('No Lambda functions'), rather than that every check passed; ''
    when it has something, or when part of it couldn't be read.
    """
    blocks = [block for report in reports for block in report]
    if concerns or not blocks or not all(_holds_nothing(block) for block in blocks):
        return ""
    return check.nothing


def opened(concerns: list[Concern], check: Check, kept: dict[str, Any]) -> list[Concern]:
    """
    The concerns with each resource's opening command: the one its search entry names when the search has read it
    (a queue's queue_info, a topic's topic_info), else the service's own (`check.opens`), else none.
    """
    command, parameter = check.opens
    result = []
    for concern in concerns:
        targets = []
        for target in concern.targets:
            resource = kept.get(target.name)
            if resource is not None:
                targets.append(Target(target.name, resource.command, dict(resource.arguments)))
            elif command:
                targets.append(Target(target.name, command, {parameter: target.name}))
            else:
                targets.append(target)
        result.append(replace(concern, targets=targets))
    return result
