"""
A read written in DynamoDB's own expressions ('#status = :status AND #created >= :from'), pure: what the page's Query
writer makes, since it can say things the conditions of query() and scan() can't.

    read_problems    what's wrong with one before it's sent, each in a sentence that says why and what to do
    read_notes       what trying one showed: a Scan, a filter that throws most of what it reads away
    native_params    the request boto3's client takes
    in_plain_words   an expression with its placeholders filled in: status = "failed" AND created >= "2026-01-01"
    native_snippets  the same read as code to copy, in Python, the AWS CLI and JavaScript
    program_problems why a Python program can't be shown as one that only reads

DynamoDB's rules are what the checks are made of: a Query needs one exact value for the partition key, takes at most one
condition on the sort key, and refuses a filter on either; every placeholder that's named is declared, and the other way
round; and everyday words such as status and name are reserved, so names go through placeholders.
"""

from __future__ import annotations

import ast
import json
import re
from dataclasses import dataclass, field
from typing import Any

from .._kit.fmt import _plural
from .helpers import TYPE_NAMES, dynamo_type, to_dynamo
from .models import IndexInfo, ReadStats, TableInfo
from .snippets import (
    Snippet, _cli, _cli_json, _dynamo_json, _in_every_language, _js_object, _js_start, _js_value, _python_start,
    _python_value, get_snippets,
)

QUERY, SCAN, GET = "query", "scan", "get"
OPERATIONS = (QUERY, SCAN, GET)
MOST_EXPRESSION = 4_096
MOST_PROGRAM = 12_000

_PLACEHOLDER_RE = re.compile(r"[#:][A-Za-z0-9_]+")
_TOKEN_RE = re.compile(r"[#:]?[A-Za-z_][A-Za-z0-9_]*|[#:][A-Za-z0-9_]+|<=|>=|<>|[=<>(),.\[\]]|\d+")
_BETWEEN_RE = re.compile(r"\bBETWEEN\b(.+?)\bAND\b", re.IGNORECASE | re.DOTALL)
_AND_RE = re.compile(r"\bAND\b", re.IGNORECASE)
_WORDS = {"and", "or", "not", "between", "in", "begins_with", "contains", "attribute_exists", "attribute_not_exists",
          "attribute_type", "size"}
_READS = (QUERY, SCAN, "get_", "list_", "describe_", "batch_get_", "transact_get_")
_HELD = "\0"
_WASTEFUL = 10


@dataclass(frozen=True)
class NativeRead:
    """
    A Query, a Scan or a GetItem as DynamoDB takes it. `names` and `values` are the placeholders its expressions use
    ({'#status': 'status'}, {':status': 'failed'}, values as plain Python); `key` is a GetItem's whole key. `limit` is
    how many items to stop at, 0 for all of them.
    """

    operation: str
    table: str
    index: str = ""
    key_condition: str = ""
    filter: str = ""
    projection: str = ""
    names: dict[str, str] = field(default_factory=dict)
    values: dict[str, Any] = field(default_factory=dict)
    key: dict[str, Any] = field(default_factory=dict)
    descending: bool = False
    limit: int = 0

    @property
    def expressions(self) -> tuple[str, ...]:
        """
        Its expressions, the ones it has.
        """
        return tuple(text for text in (self.key_condition, self.filter, self.projection) if text)


def _source(info: TableInfo, read: NativeRead) -> TableInfo | IndexInfo:
    return info.index(read.index) if read.index else info


def _attributes_in(expression: str, names: dict[str, str]) -> list[str]:
    """
    The attributes an expression starts its paths with, placeholders resolved: '#a.#city = :c' -> ['address'].
    """
    found, before = [], ""
    for token in _TOKEN_RE.findall(expression):
        is_name = token[0] not in ":=<>(),.[]" and not token[0].isdigit() and token.lower() not in _WORDS
        if is_name and before != ".":
            found.append(names.get(token, token))
        before = token
    return found


def _placeholder_problems(read: NativeRead) -> list[str]:
    used = {each for text in read.expressions for each in _PLACEHOLDER_RE.findall(text)}
    declared = {*read.names, *read.values}
    problems = [f"{each} is used in an expression but never given a {'name' if each[0] == '#' else 'value'}: add it to "
                f"{'names' if each[0] == '#' else 'values'}." for each in sorted(used - declared)]
    problems += [f"{each} is given but no expression uses it, which DynamoDB refuses: take it out."
                 for each in sorted(declared - used)]
    return problems


def _key_conditions(expression: str) -> list[str]:
    """
    A key condition's parts, split at each AND that isn't a BETWEEN's.
    """
    held = _BETWEEN_RE.sub(lambda found: f"BETWEEN{found.group(1)}{_HELD}", expression)
    return [part.strip(" ()").replace(_HELD, "AND") for part in _AND_RE.split(held) if part.strip(" ()")]


def _partition_problem(condition: str, key: str) -> str:
    if not re.search(r"(?<![<>])=", condition):
        return (f"{key} is the partition key, and a Query needs one exact value for it (=): DynamoDB keeps items in "
                "groups by that value, and it can only go straight to a group it knows the name of.")
    return ""


def _key_condition_problems(info: TableInfo, read: NativeRead) -> list[str]:
    source = _source(info, read)
    where = f"the index {read.index}" if read.index else "the table"
    if not read.key_condition:
        return [f"A Query needs a key condition with an exact {source.partition_key} for {where}."]
    by_key: dict[str, list[str]] = {}
    for part in _key_conditions(read.key_condition):
        for name in _attributes_in(part, read.names)[:1]:
            by_key.setdefault(name, []).append(part)

    problems = [f"{name} isn't a key of {where} (its keys are {' and '.join(source.keys)}), so it can't be in the key "
                "condition: put it in the filter, or query an index that has it as a key."
                for name in by_key if name not in source.keys]
    if source.partition_key not in by_key:
        problems.append(f"The key condition doesn't give {source.partition_key}, the partition key of {where}: a Query "
                        "needs one exact value for it.")
    else:
        problems.append(_partition_problem(by_key[source.partition_key][0], source.partition_key))
    problems += [f"{name} has {len(parts)} conditions, and a key takes one: use BETWEEN for a range."
                 for name, parts in by_key.items() if len(parts) > 1]
    return [problem for problem in problems if problem]


def _filter_problems(info: TableInfo, read: NativeRead) -> list[str]:
    """
    A Query can't filter on the keys it queries by.
    """
    if read.operation != QUERY:
        return []
    keys = _source(info, read).keys
    filtered = dict.fromkeys(name for name in _attributes_in(read.filter, read.names) if name in keys)
    return [f"{name} is a key of what this Query reads, so DynamoDB refuses it in the filter: put it in the key "
            "condition." for name in filtered]


def _held_by(info: TableInfo, index: IndexInfo) -> set[str] | None:
    """
    The attributes a global index holds, or None when it holds them all (or is local, which can reach the table's).
    """
    if index.projection == "ALL" or index.kind != "global":
        return None
    return {*index.keys, *info.keys, *index.projected}


def _missing_from_index(info: TableInfo, read: NativeRead) -> list[str]:
    """
    Attributes asked of a global index that holds only some of them.
    """
    held = _held_by(info, info.index(read.index)) if read.index else None
    if held is None:
        return []
    asked = dict.fromkeys(_attributes_in(f"{read.filter} , {read.projection}", read.names))
    return [f"The index {read.index} doesn't hold {name} (it holds {', '.join(sorted(held))}), so a filter on it matches "
            "nothing and it can't be returned: get each item from the table by its key after, or use another index."
            for name in asked if name not in held]


def _type_problems(info: TableInfo, read: NativeRead) -> list[str]:
    """
    Key values of another type than the key's, which DynamoDB refuses rather than converts.
    """
    given = list(read.key.items())
    for part in _key_conditions(read.key_condition):
        for name in _attributes_in(part, read.names)[:1]:
            given += [(name, read.values[each]) for each in _PLACEHOLDER_RE.findall(part) if each in read.values]
    problems = []
    for name, value in given:
        declared, kind = info.attribute_types.get(name, ""), dynamo_type(value)
        if declared and kind != declared:
            problems.append(f"{name} is a {TYPE_NAMES[declared]} key, and {json.dumps(value, default=str)} is a "
                            f"{TYPE_NAMES.get(kind, kind)}: DynamoDB never converts one to the other.")
    return problems


def _get_problems(info: TableInfo, read: NativeRead) -> list[str]:
    if read.index:
        return ["GetItem reads the table only: use a Query for an index."]
    if set(read.key) != set(info.keys):
        return [f"GetItem needs the whole key and nothing else: {' and '.join(info.keys)}."]
    return []


def read_problems(info: TableInfo, read: NativeRead) -> list[str]:
    """
    What DynamoDB would refuse, or silently get wrong, in a read of the table `info`; [] when nothing's wrong.
    """
    if read.operation not in OPERATIONS:
        return [f"There's no {read.operation!r} read here: use {', '.join(OPERATIONS)}."]
    if read.index and read.index not in {index.name for index in info.indexes}:
        names = ", ".join(index.name for index in info.indexes) or "none"
        return [f"{info.name} has no index {read.index!r} (its indexes: {names})."]
    if any(len(text) > MOST_EXPRESSION for text in read.expressions):
        return [f"An expression can hold at most {MOST_EXPRESSION:,} characters."]
    if read.operation == GET:
        return _get_problems(info, read) + _type_problems(info, read)
    problems = _placeholder_problems(read)
    if read.operation == QUERY:
        problems += _key_condition_problems(info, read)
    elif read.key_condition:
        problems.append("A Scan takes no key condition: it reads everything. Make it a Query.")
    return problems + _filter_problems(info, read) + _missing_from_index(info, read) + _type_problems(info, read)


def read_notes(read: NativeRead, stats: ReadStats) -> list[str]:
    """
    What trying a read showed that its author should know, each in a sentence.
    """
    notes = []
    if read.operation == SCAN:
        notes.append("It's a Scan: it reads every item, and costs the same however few it returns.")
    if stats.scanned and not stats.matched:
        notes.append(f"It examined {_plural(stats.scanned, 'item')} and none matched: check how the values are written.")
    elif read.operation == QUERY and not stats.scanned:
        notes.append("No item has these keys: check the values are written exactly as the table holds them.")
    elif stats.matched and stats.scanned >= _WASTEFUL * stats.matched:
        notes.append(f"It examined {_plural(stats.scanned, 'item')} to return {stats.matched:,}: a filter runs after the "
                     "read, so you pay for all of them.")
    if stats.truncated and not read.limit:
        notes.append("Only the start of it was tried, so the whole read takes more.")
    return notes


def native_params(read: NativeRead) -> dict[str, Any]:
    """
    A Query's or a Scan's request, as boto3's client takes it, without a page size.
    """
    params: dict[str, Any] = {"TableName": read.table}
    if read.index:
        params["IndexName"] = read.index
    if read.key_condition:
        params["KeyConditionExpression"] = read.key_condition
    if read.filter:
        params["FilterExpression"] = read.filter
    if read.projection:
        params["ProjectionExpression"] = read.projection
    if read.names:
        params["ExpressionAttributeNames"] = dict(read.names)
    if read.values:
        params["ExpressionAttributeValues"] = {name: to_dynamo(value) for name, value in read.values.items()}
    if read.operation == QUERY and read.descending:
        params["ScanIndexForward"] = False
    return params


def in_plain_words(expression: str, read: NativeRead) -> str:
    """
    An expression as a person reads it, each placeholder replaced by what it stands for.
    """

    def filled(found: re.Match[str]) -> str:
        placeholder = found.group()
        if placeholder in read.values:
            return json.dumps(read.values[placeholder], ensure_ascii=False, default=str)
        return read.names.get(placeholder, placeholder)

    return " ".join(_PLACEHOLDER_RE.sub(filled, expression).split())


def _python_dict(values: dict[str, Any]) -> str:
    return "{" + ", ".join(f"{_python_value(name)}: {_python_value(value)}" for name, value in values.items()) + "}"


def _python_native(read: NativeRead, region: str) -> str:
    """
    The read with boto3's Table, a page at a time: it stops once it has `limit` items, which DynamoDB's own Limit
    can't promise with a filter.
    """
    asked: dict[str, str] = {}
    for name, text in (("IndexName", read.index), ("KeyConditionExpression", read.key_condition),
                       ("FilterExpression", read.filter), ("ProjectionExpression", read.projection)):
        if text:
            asked[name] = _python_value(text)
    if read.names:
        asked["ExpressionAttributeNames"] = _python_dict(read.names)
    if read.values:
        asked["ExpressionAttributeValues"] = _python_dict(read.values)
    if read.operation == QUERY and read.descending:
        asked["ScanIndexForward"] = "False"
    if read.limit and not read.filter:
        asked["Limit"] = str(read.limit)
    lines = [f'    "{name}": {value},' for name, value in asked.items()]
    is_done = f'"LastEvaluatedKey" not in page or len(items) >= {read.limit}' if read.limit else (
        '"LastEvaluatedKey" not in page')
    body = "\n".join([
        *(["request = {", *lines, "}"] if lines else ["request = {}"]), "items = []", "while True:",
        f"    page = table.{read.operation}(**request)", '    items += page["Items"]', f"    if {is_done}:",
        "        break", '    request["ExclusiveStartKey"] = page["LastEvaluatedKey"]',
        *([f"items = items[:{read.limit}]"] if read.limit else []),
    ])
    return f"{_python_start(read.table, region, body)}\n\n{body}"


def _cli_native(read: NativeRead, region: str) -> str:
    options = [("--table-name", read.table)]
    for option, text in (("--index-name", read.index), ("--key-condition-expression", read.key_condition),
                         ("--filter-expression", read.filter), ("--projection-expression", read.projection)):
        if text:
            options.append((option, text))
    if read.names:
        options.append(("--expression-attribute-names", _cli_json(read.names)))
    if read.values:
        typed = {name: _dynamo_json(value) for name, value in read.values.items()}
        options.append(("--expression-attribute-values", _cli_json(typed)))
    if read.operation == QUERY and read.descending:
        options.append(("--no-scan-index-forward", ""))
    if read.limit:
        options.append(("--max-items", str(read.limit)))
    return _cli(read.operation, options, region)


def _js_native(read: NativeRead, region: str) -> str:
    lines = [f"  TableName: {_js_value(read.table)},"]
    for name, text in (("IndexName", read.index), ("KeyConditionExpression", read.key_condition),
                       ("FilterExpression", read.filter), ("ProjectionExpression", read.projection)):
        if text:
            lines.append(f"  {name}: {_js_value(text)},")
    if read.names:
        lines.append(f"  ExpressionAttributeNames: {_js_object(read.names)},")
    if read.values:
        lines.append(f"  ExpressionAttributeValues: {_js_object(read.values)},")
    if read.operation == QUERY and read.descending:
        lines.append("  ScanIndexForward: false,")
    if read.limit and not read.filter:
        lines.append(f"  Limit: {read.limit},")
    paginate = f"paginate{read.operation.capitalize()}"
    stop = [f"  if (items.length >= {read.limit}) break;"] if read.limit else []
    cut = [f"items.length = Math.min(items.length, {read.limit});"] if read.limit else []
    body = "\n".join(["const request = {", *lines, "};", "const items = [];",
                      f"for await (const page of {paginate}({{ client }}, request)) {{",
                      "  items.push(...(page.Items ?? []));", *stop, "}", *cut])
    return f"{_js_start(paginate, region)}\n\n{body}"


def native_snippets(read: NativeRead, region: str = "") -> list[Snippet]:
    """
    The read as code to copy, in each language, with exactly the expressions it was tried with.
    """
    if read.operation == GET:
        return get_snippets(read.table, read.key, region)
    return _in_every_language(_python_native(read, region), _cli_native(read, region), _js_native(read, region))


def _dynamodb_calls() -> set[str]:
    """
    Every DynamoDB operation, as boto3 names it, from the service model boto3 installs (no AWS call).
    """
    from botocore import xform_name
    from botocore.loaders import Loader

    model = Loader().load_service_model("dynamodb", "service-2")
    return {xform_name(name) for name in model["operations"]}


def program_problems(program: str) -> list[str]:
    """
    Why a Python program can't be shown as one that only reads the table: it isn't Python, or it calls an operation
    that isn't a read. It's only looked at, never run.
    """
    if len(program) > MOST_PROGRAM:
        return [f"The program is over {MOST_PROGRAM:,} characters: keep it to what the reads need."]
    try:
        tree = ast.parse(program)
    except SyntaxError as exc:
        return [f"The program isn't valid Python: {exc.msg} on line {exc.lineno}."]
    called = {node.func.attr for node in ast.walk(tree)
              if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)}
    changing = {name for name in called & (_dynamodb_calls() | {"batch_writer"}) if not name.startswith(_READS)}
    return [f"The program calls {name}(), which isn't a read: only reads are written here." for name in sorted(changing)]
