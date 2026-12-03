"""
A bucket policy read the way people ask about it: each statement as one sentence, with who grouped by account, what
it allows split into reading and changing, and where, leaving out the entries another entry already covers
(summarize_statements); and every statement merged into one grid of who can do what (access_grid).
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from fnmatch import fnmatchcase

from ..._kit.fmt import _plural
from ..models import AccessGrid, AccessRow, PolicyPrincipal, PolicyStatement, StatementSummary, WhoGroup
from .policy import _POLICY_ACTIONS, _describe_resource


ACTION_KINDS: dict[str, tuple[str, ...]] = {
    "Read": (
        "s3:GetObject", "s3:GetObjectVersion", "s3:GetObjectAttributes", "s3:GetObjectAcl", "s3:GetObjectTagging",
        "s3:GetBucketLocation", "s3:GetBucketPolicy", "s3:GetBucketAcl",
    ),
    "List": (
        "s3:ListBucket", "s3:ListBucketVersions", "s3:ListBucketMultipartUploads", "s3:ListMultipartUploadParts",
    ),
    "Write": (
        "s3:PutObject", "s3:RestoreObject", "s3:ReplicateObject", "s3:AbortMultipartUpload", "s3:PutObjectRetention",
        "s3:PutObjectLegalHold",
    ),
    "Delete": ("s3:DeleteObject", "s3:DeleteObjectVersion", "s3:DeleteBucket", "s3:ReplicateDelete"),
    "Permissions": (
        "s3:PutObjectAcl", "s3:PutObjectVersionAcl", "s3:PutBucketAcl", "s3:PutBucketPolicy", "s3:DeleteBucketPolicy",
        "s3:PutBucketPublicAccessBlock", "s3:PutBucketOwnershipControls", "s3:BypassGovernanceRetention",
    ),
    "Tags": (
        "s3:PutObjectTagging", "s3:PutObjectVersionTagging", "s3:DeleteObjectTagging", "s3:PutBucketTagging",
    ),
    "Settings": (
        "s3:PutLifecycleConfiguration", "s3:PutBucketVersioning", "s3:PutEncryptionConfiguration",
        "s3:PutBucketCORS", "s3:PutBucketNotification", "s3:PutReplicationConfiguration", "s3:PutBucketLogging",
        "s3:PutBucketWebsite",
    ),
}

OTHER_KIND = "Other"

READING_KINDS = ("Read", "List")

KIND_TITLES = {
    "Read": "Read", "List": "List", "Write": "Write", "Delete": "Delete", "Permissions": "ACLs & policy",
    "Tags": "Tags", "Settings": "Settings", OTHER_KIND: "Other",
}

GRID_KINDS = ("Read", "List", "Write", "Delete", "Permissions", "Tags", "Settings")

_FILE_VERBS = {"Read": "read", "List": "list", "Write": "write", "Delete": "delete"}

_CHANGED_THINGS = {"Permissions": "permissions (ACLs, the policy)", "Tags": "tags", "Settings": "bucket settings"}

_EXAMPLES = 3

_CELL_RANK = {"": 0, "if": 1, "allow": 2, "deny": 3}

OWN_ACCOUNT = "this account"
OTHER_ACCOUNT = "another account"
SOME_ACCOUNT = "account"
SERVICES = "AWS services"
EVERYONE = "everyone"

_GROUP_ORDER = {OWN_ACCOUNT: 0, OTHER_ACCOUNT: 1, SOME_ACCOUNT: 1, SERVICES: 2, EVERYONE: 3}

_KIND_NOUNS = {
    "role": "role", "user": "user", "role session": "role session", "account": "whole account",
    "service": "AWS service", "cloudfront": "CloudFront identity", "federated": "federated sign-in",
    "canonical user": "canonical user",
}




def action_kinds(action: str) -> set[str]:
    """
    's3:Put*' -> {'Write', 'Permissions', 'Tags', 'Settings'}: the kinds of action an action, or a wildcard, allows,
    by the ACTION_KINDS actions it matches.
    An action outside S3, or one the kinds don't list, is 'Other'.
    """
    pattern = action.lower()
    if pattern in ("*", "s3:*"):
        return set(GRID_KINDS)
    kinds = set()
    for kind, names in ACTION_KINDS.items():
        if any(fnmatchcase(name.lower(), pattern) for name in names):
            kinds.add(kind)
    return kinds or {OTHER_KIND}


def statement_kinds(statement: PolicyStatement) -> set[str]:
    """
    The kinds of action a statement covers (every kind for NotAction, which allows all but a few actions).
    """
    if statement.except_actions:
        return set(GRID_KINDS)
    kinds: set[str] = set()
    for action in statement.action_names:
        kinds |= action_kinds(action)
    return kinds


def _is_covered(entry: str, others: list[str]) -> bool:
    """
    Whether another entry's wildcard already matches this one ('s3:GetObject' by 's3:Get*', 'arn:...:b/x/*' by
    'arn:...:b/*'), so it changes nothing.
    """
    lowered = entry.lower()
    return any(other.lower() != lowered and fnmatchcase(lowered, other.lower()) for other in others)


def _kept_and_covered(entries: list[str]) -> tuple[list[str], list[str]]:
    """
    Entries split into the ones that count and the ones another entry covers, each in the order written.
    """
    kept, covered = [], []
    for entry in dict.fromkeys(entries):
        (covered if _is_covered(entry, entries) else kept).append(entry)
    return kept, covered


def _action_text(action: str) -> str:
    return _POLICY_ACTIONS.get(action.lower(), action)




def _group_label(principal: PolicyPrincipal, own_account: str | None) -> str:
    if principal.kind == "anyone":
        return EVERYONE
    if not principal.account:
        return SERVICES
    if own_account is None:
        return SOME_ACCOUNT
    return OWN_ACCOUNT if principal.account == own_account else OTHER_ACCOUNT


def _principal_name(principal: PolicyPrincipal) -> str:
    """
    How a principal reads in its account's group: its name, or what it is when it's the whole account.
    """
    if principal.kind == "account":
        return "the whole account"
    if principal.kind == "anyone":
        return principal.text
    if principal.kind in ("role", "service"):
        return principal.name
    return f"{principal.kind} {principal.name}"


def _and_list(words: list[str]) -> str:
    """
    ['a', 'b', 'c'] -> 'a, b and c'.
    """
    if len(words) <= 1:
        return "".join(words)
    return f"{', '.join(words[:-1])} and {words[-1]}"


def kinds_text(kinds: list[str]) -> str:
    """
    ['role', 'role', 'account'] -> '2 roles and 1 whole account': how many principals of each kind.
    """
    nouns = Counter(_KIND_NOUNS.get(kind, kind) for kind in kinds)
    return _and_list([_plural(count, noun) for noun, count in nouns.items()])


def where_summary(places: list[str]) -> str:
    """
    ['bucket b', 'all files in b'] -> 'every file in b'; a few folders by name, then '+N more'.
    """
    whole = [place for place in places if place.startswith("all files in ")]
    if whole:
        return f"every file in {whole[0].removeprefix('all files in ')}"
    if len(places) <= _EXAMPLES:
        return ", ".join(places)
    return f"{', '.join(places[:_EXAMPLES])} +{len(places) - _EXAMPLES:,} more"


@dataclass
class _GroupDraft:
    label: str
    account: str
    names: list[str] = field(default_factory=list)
    kinds: list[str] = field(default_factory=list)


def who_groups(
    principals: list[PolicyPrincipal], own_account: str | None, *, changes: bool = False, public: bool = False
) -> list[WhoGroup]:
    """
    Principals grouped by account: this account first, then other accounts (the largest first), AWS services and
    everyone. Another account's group is 'warn' when the statement lets it change data, everyone's 'bad' when public.
    """
    drafts: dict[tuple[str, str], _GroupDraft] = {}
    for principal in principals:
        label = _group_label(principal, own_account)
        key = (label, principal.account or "")
        draft = drafts.setdefault(key, _GroupDraft(label, principal.account or ""))
        name = _principal_name(principal)
        if name not in draft.names:
            draft.names.append(name)
            draft.kinds.append(principal.kind)
    ordered = sorted(drafts.values(), key=lambda draft: (_GROUP_ORDER[draft.label], -len(draft.names)))
    return [WhoGroup(draft.label, draft.account, draft.names, _group_tone(draft.label, changes, public),
                     _group_count(draft))
            for draft in ordered]


def _group_count(draft: _GroupDraft) -> str:
    """
    '6 roles' for an account's group or the services, '' for everyone (it has no count).
    """
    return "" if draft.label == EVERYONE else kinds_text(draft.kinds)


def _group_tone(label: str, changes: bool, public: bool) -> str:
    if label == EVERYONE and public:
        return "bad"
    if label == OTHER_ACCOUNT and changes:
        return "warn"
    return ""




def _who_phrase(statement: PolicyStatement, own_account: str | None) -> str:
    """
    '14 roles in 3 accounts', '1 role in account 999988887777', 'Anyone on the internet', 'No one'.
    """
    principals = statement.principals
    if statement.anyone:
        if statement.effect == "Deny":
            return "No one"
        if len(principals) == 1 and principals[0].text.startswith("everyone except"):
            return principals[0].text[0].upper() + principals[0].text[1:]
        return "Anyone on the internet" if statement.public else "Anyone"
    counted = kinds_text([principal.kind for principal in principals])
    accounts = sorted({principal.account for principal in principals if principal.account})
    only_accounts = {principal.kind for principal in principals} == {"account"}
    if not accounts or only_accounts:
        return counted
    if len(accounts) > 1:
        return f"{counted} in {_plural(len(accounts), 'account')}"
    return f"{counted} in this account" if accounts[0] == own_account else f"{counted} in account {accounts[0]}"


def _verb_phrase(statement: PolicyStatement, kinds: set[str]) -> str:
    """
    'read, list and write files and change permissions (ACLs, the policy) and tags', or 'do anything'.
    """
    if statement.except_actions:
        return f"do anything except {', '.join(_action_text(name) for name in statement.action_names)}"
    if set(GRID_KINDS) <= kinds:
        return "do anything"
    file_verbs = [verb for kind, verb in _FILE_VERBS.items() if kind in kinds]
    changed = [thing for kind, thing in _CHANGED_THINGS.items() if kind in kinds]
    phrases = [f"{_and_list(file_verbs)} files"] if file_verbs else []
    if changed:
        phrases.append(f"change {_and_list(changed)}")
    if OTHER_KIND in kinds:
        phrases.append("use other actions")
    if not phrases:
        return "do nothing"
    return _and_list(phrases)


def _where_phrase(statement: PolicyStatement, arns: list[str]) -> str:
    """
    ' in all of acme-data', ' in s3://acme-data/raw/*', ' in 3 folders of acme-data', ' on the bucket itself'.
    """
    if statement.except_resources:
        return f" on {statement.resources[0]}" if statement.resources else ""
    if "*" in arns:
        return " on any resource"
    bucket_names = {arn.split(":::", 1)[1].split("/", 1)[0] for arn in arns if ":s3:::" in arn}
    if len(bucket_names) != 1:
        return f" on {_plural(len(arns), 'resource')}" if arns else ""
    bucket = bucket_names.pop()
    keys = [arn.split(":::", 1)[1].partition("/")[2] for arn in arns if ":s3:::" in arn]
    files = [key for key in keys if key]
    if "*" in files:
        return f" in all of {bucket}"
    if not files:
        return f" on the bucket {bucket} itself"
    if len(files) == 1:
        return f" in s3://{bucket}/{files[0]}"
    return f" in {len(files)} folders of {bucket}"


def _when_phrase(statement: PolicyStatement) -> str:
    if not statement.conditions:
        return ""
    joined = "; ".join(statement.conditions)
    return f" when {joined}" if statement.effect == "Deny" else f", only when {joined}"


def statement_sentence(statement: PolicyStatement, own_account: str | None = None) -> str:
    """
    One statement as one sentence: '14 roles in 3 accounts can read, list and write files and change tags in all of
    acme-data.'
    """
    kept_arns, _ = _kept_and_covered(statement.resource_arns)
    kinds = statement_kinds(statement)
    can = "can't" if statement.effect == "Deny" and not statement.anyone else "can"
    who = _who_phrase(statement, own_account)
    return f"{who} {can} {_verb_phrase(statement, kinds)}{_where_phrase(statement, kept_arns)}{_when_phrase(statement)}."




def _statement_tone(statement: PolicyStatement, changes: bool) -> str:
    if statement.public:
        return "bad"
    if statement.effect == "Allow" and statement.other_accounts and changes:
        return "warn"
    return ""


def summarize_statement(statement: PolicyStatement, own_account: str | None = None) -> StatementSummary:
    """
    One explained statement as its sentence and parts: who grouped by account, the actions that read and the ones
    that change, the resources that count, and the actions and resources another entry already covers.
    """
    kept_actions, covered_actions = _kept_and_covered(statement.action_names)
    reads = [action for action in kept_actions if action_kinds(action) <= set(READING_KINDS)]
    changes = [action for action in kept_actions if action not in reads]
    kept_arns, covered_arns = _kept_and_covered(statement.resource_arns)
    has_changes = statement.except_actions or bool(changes)
    if statement.except_actions:
        reads, changes = [], [statement.actions[0]]
    else:
        reads, changes = [_action_text(name) for name in reads], [_action_text(name) for name in changes]
    where = statement.resources if statement.except_resources else [_describe_resource(arn) for arn in kept_arns]
    groups = who_groups(statement.principals, own_account, changes=has_changes, public=statement.public)
    return StatementSummary(
        sid=statement.sid,
        effect=statement.effect,
        sentence=statement_sentence(statement, own_account),
        groups=groups,
        reads=reads,
        changes=changes,
        where=where,
        conditions=statement.conditions,
        covered_actions=[_action_text(name) for name in covered_actions],
        covered_resources=[_describe_resource(arn) for arn in covered_arns],
        tone=_statement_tone(statement, has_changes),
    )


def summarize_statements(
    statements: list[PolicyStatement], own_account: str | None = None
) -> list[StatementSummary]:
    """
    Every explained statement of a bucket policy as a StatementSummary, in order.
    """
    return [summarize_statement(statement, own_account) for statement in statements]




@dataclass
class _RowDraft:
    principal: PolicyPrincipal
    group: str
    cells: dict[str, str] = field(default_factory=dict)
    where: list[str] = field(default_factory=list)
    sids: list[str] = field(default_factory=list)
    changes: bool = False


def _mark(draft: _RowDraft, kinds: set[str], cell: str) -> None:
    """
    Sets the row's cells for these kinds, a stronger cell winning (_CELL_RANK: a Deny over an Allow, an Allow over one
    with conditions).
    """
    for kind in kinds:
        if _CELL_RANK[cell] > _CELL_RANK[draft.cells.get(kind, "")]:
            draft.cells[kind] = cell


def _grid_cell(statement: PolicyStatement) -> str:
    if statement.effect == "Deny":
        return "deny"
    return "if" if statement.conditions else "allow"


def _row_draft(drafts: dict[str, _RowDraft], principal: PolicyPrincipal, own_account: str | None) -> _RowDraft:
    return drafts.setdefault(principal.text, _RowDraft(principal, _group_label(principal, own_account)))


def _add_statement(drafts: dict[str, _RowDraft], statement: PolicyStatement, own_account: str | None) -> None:
    kinds = statement_kinds(statement)
    kept_arns, _ = _kept_and_covered(statement.resource_arns)
    where = statement.resources if statement.except_resources else [_describe_resource(arn) for arn in kept_arns]
    targets = statement.principals
    if statement.effect == "Deny" and statement.anyone:
        targets = [draft.principal for draft in drafts.values()]
    for principal in targets:
        draft = _row_draft(drafts, principal, own_account)
        _mark(draft, kinds, _grid_cell(statement))
        draft.sids.append(statement.sid)
        if statement.effect == "Allow":
            draft.where += [place for place in where if place not in draft.where]
            draft.changes = draft.changes or bool(kinds - set(READING_KINDS))


def _row_tone(draft: _RowDraft) -> str:
    allowed = any(cell == "allow" for cell in draft.cells.values())
    if draft.group == EVERYONE and allowed:
        return "bad"
    if draft.group == OTHER_ACCOUNT and draft.changes:
        return "warn"
    return ""


def access_grid(statements: list[PolicyStatement], own_account: str | None = None) -> AccessGrid:
    """
    Every statement of a bucket policy merged into one grid: a row per principal (grouped by account like the
    summary), a column per kind of action, each cell 'allow', 'if' (only under a condition), 'deny' or ''. A Deny
    that applies only under a condition (HTTPS only) can't be a cell, so it's a note instead.
    """
    drafts: dict[str, _RowDraft] = {}
    notes = []
    allows = [statement for statement in statements if statement.effect == "Allow"]
    denies = [statement for statement in statements if statement.effect == "Deny"]
    for statement in allows + [deny for deny in denies if not deny.conditions]:
        _add_statement(drafts, statement, own_account)
    for statement in denies:
        if statement.conditions:
            notes.append(f"Statement {statement.sid}: {statement_sentence(statement, own_account)}")
    used = {kind for draft in drafts.values() for kind in draft.cells}
    columns = list(GRID_KINDS) + ([OTHER_KIND] if OTHER_KIND in used else [])
    ordered = sorted(drafts.values(), key=lambda draft: (_GROUP_ORDER[draft.group], draft.principal.account or "",
                                                         draft.principal.name.lower()))
    rows = [
        AccessRow(
            group=draft.group,
            account=draft.principal.account or "",
            name=_principal_name(draft.principal),
            text=draft.principal.text,
            kind=draft.principal.kind,
            cells=[draft.cells.get(kind, "") for kind in columns],
            where=draft.where,
            sids=list(dict.fromkeys(draft.sids)),
            tone=_row_tone(draft),
        )
        for draft in ordered
    ]
    return AccessGrid(columns=columns, rows=rows, notes=notes)


def covered_findings(summaries: list[StatementSummary]) -> list[tuple[str, str]]:
    """
    Entries a statement lists that another of its entries already covers: they change nothing, and reading the
    policy is easier without them.
    """
    found = []
    for summary in summaries:
        covered = summary.covered_resources + summary.covered_actions
        if not covered:
            continue
        examples = ", ".join(covered[:_EXAMPLES])
        if len(covered) > _EXAMPLES:
            examples += f" and {len(covered) - _EXAMPLES:,} more"
        entries = "1 entry" if len(covered) == 1 else f"{len(covered):,} entries"
        found.append((
            "info",
            f"Statement {summary.sid} lists {entries} that change nothing: another of its entries already covers "
            f"them ({examples}). Taking them out makes the policy shorter and easier to check.",
        ))
    return found
