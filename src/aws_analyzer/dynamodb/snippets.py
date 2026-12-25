"""
A read of a table as code to copy into a program, pure: Python (boto3), the AWS CLI and JavaScript (AWS SDK v3), from
the same boto3 conditions the page's own read is made with, so the code asks for exactly what the page showed.

    read_snippets  a Query or a Scan, with every page read (or, with `limit`, only the first items)
    get_snippets   a GetItem by the item's whole key

Attribute names go through placeholders (#status) in the CLI's and JavaScript's expressions, since many everyday names
(status, name, date) are reserved words there; boto3's condition objects do that by themselves.
"""

from __future__ import annotations

import base64
import json
import re
import shlex
from dataclasses import dataclass, field, replace
from decimal import Decimal
from typing import Any

from boto3.dynamodb.conditions import And, ConditionBase, Key, Not, Or

from .helpers import to_dynamo

QUERY = "query"
SCAN = "scan"
LARGEST_EXACT = 2**53

_PATH_PART_RE = re.compile(r"([^.\[\]]+)((?:\[\d+\])*)")
_METHODS = {
    "=": "eq", "<>": "ne", "<": "lt", "<=": "lte", ">": "gt", ">=": "gte", "begins_with": "begins_with",
    "contains": "contains", "attribute_exists": "exists", "attribute_not_exists": "not_exists",
    "attribute_type": "attribute_type", "BETWEEN": "between", "IN": "is_in",
}
_FUNCTIONS = {"begins_with", "contains", "attribute_exists", "attribute_not_exists", "attribute_type"}


@dataclass
class Snippet:
    """
    One way to write a read: `language` colours it ('python', 'shell' or 'javascript'), `label` names it.
    """

    language: str
    label: str
    code: str


@dataclass
class ReadRequest:
    """
    A Query (with a `key` condition) or a Scan of a table or an index. `limit` 0 reads every page.
    """

    table: str
    region: str = ""
    index: str = ""
    key: ConditionBase | None = None
    where: ConditionBase | None = None
    descending: bool = False
    limit: int = 0

    @property
    def operation(self) -> str:
        return SCAN if self.key is None else QUERY


def _parts_of(condition: ConditionBase) -> tuple[str, tuple[Any, ...]]:
    """
    A boto3 condition's operator and what it's applied to: And -> ('AND', (left, right)), Attr('a').eq(1) -> ('=',
    (Attr('a'), 1)).
    """
    built = condition.get_expression()
    return built["operator"], built["values"]


def _python_value(value: Any) -> str:
    """
    A value as boto3's Table takes it: floats as Decimal, since it refuses them.
    """
    if isinstance(value, float):
        return f'Decimal("{Decimal(str(value))}")'
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    return repr(bytes(value)) if isinstance(value, (bytes, bytearray)) else repr(value)


def _python_operand(condition: ConditionBase) -> str:
    text = _python_condition(condition)
    return f"({text})" if isinstance(condition, (And, Or)) else text


def _python_condition(condition: ConditionBase) -> str:
    """
    A condition as the code that makes it: Key("pk").eq("USER#1") & Key("sk").begins_with("ORDER#").
    """
    operator, values = _parts_of(condition)
    if isinstance(condition, Not):
        return f"~{_python_operand(values[0])}"
    if isinstance(condition, (And, Or)):
        sign = " & " if isinstance(condition, And) else " | "
        same = type(condition)
        return sign.join(_python_condition(each) if isinstance(each, same) else _python_operand(each)
                         for each in values)
    attribute, *arguments = values
    maker = "Key" if isinstance(attribute, Key) else "Attr"
    given = ", ".join(_python_value(each) for each in arguments)
    return f"{maker}({_python_value(attribute.name)}).{_METHODS[operator]}({given})"


def _python_arguments(request: ReadRequest) -> dict[str, str]:
    arguments = {}
    if request.index:
        arguments["IndexName"] = _python_value(request.index)
    if request.key is not None:
        arguments["KeyConditionExpression"] = _python_condition(request.key)
    if request.where is not None:
        arguments["FilterExpression"] = _python_condition(request.where)
    if request.descending:
        arguments["ScanIndexForward"] = "False"
    if request.limit:
        arguments["Limit"] = str(request.limit)
    return arguments


def _python_start(table: str, region: str, body: str) -> str:
    """
    The imports `body` needs, and the table it reads.
    """
    conditions = [name for name in ("Attr", "Key") if f"{name}(" in body]
    imports = ["import boto3"]
    if conditions:
        imports.append(f"from boto3.dynamodb.conditions import {', '.join(conditions)}")
    if "Decimal(" in body:
        imports.insert(0, "from decimal import Decimal\n")
    where = f", region_name={_python_value(region)}" if region else ""
    made = f'table = boto3.resource("dynamodb"{where}).Table({_python_value(table)})'
    return "\n".join([*imports, "", made])


def _python_read(request: ReadRequest) -> str:
    arguments = _python_arguments(request)
    if request.limit:
        lines = [f"    {name}={value}," for name, value in arguments.items()]
        body = "\n".join([f"page = table.{request.operation}(", *lines, ")", 'items = page["Items"]'])
    else:
        lines = [f'    "{name}": {value},' for name, value in arguments.items()]
        asked = "\n".join(["request = {", *lines, "}"]) if lines else "request = {}"
        body = "\n".join([
            asked, "items = []", "while True:", f"    page = table.{request.operation}(**request)",
            '    items += page["Items"]', '    if "LastEvaluatedKey" not in page:', "        break",
            '    request["ExclusiveStartKey"] = page["LastEvaluatedKey"]',
        ])
    return f"{_python_start(request.table, request.region, body)}\n\n{body}"


@dataclass
class _Expression:
    """
    Expressions being written with readable placeholders: #status for the attribute, :status for its value.
    """

    names: dict[str, str] = field(default_factory=dict)
    values: dict[str, Any] = field(default_factory=dict)

    def _name(self, part: str) -> str:
        for placeholder, name in self.names.items():
            if name == part:
                return placeholder
        placeholder = _unused(f"#{_word(part)}", self.names)
        self.names[placeholder] = part
        return placeholder

    def path(self, path: str) -> str:
        """
        'address.city' -> '#address.#city', each part a placeholder.
        """
        written = []
        for part in path.split("."):
            match = _PATH_PART_RE.fullmatch(part)
            written.append(self._name(match.group(1)) + match.group(2) if match else self._name(part))
        return ".".join(written)

    def value(self, path: str, value: Any) -> str:
        placeholder = _unused(f":{_word(path)}", self.values)
        self.values[placeholder] = value
        return placeholder

    def write(self, condition: ConditionBase) -> str:
        """
        A condition as an expression: '#pk = :pk AND begins_with(#sk, :sk)'.
        """
        operator, values = _parts_of(condition)
        if isinstance(condition, Not):
            return f"NOT ({self.write(values[0])})"
        if isinstance(condition, (And, Or)):
            return f" {operator} ".join(self._operand(each, type(condition)) for each in values)
        return self._comparison(operator, values)

    def _operand(self, condition: ConditionBase, joined_by: type) -> str:
        text = self.write(condition)
        is_other_join = isinstance(condition, (And, Or)) and not isinstance(condition, joined_by)
        return f"({text})" if is_other_join else text

    def _comparison(self, operator: str, values: tuple[Any, ...]) -> str:
        attribute, *arguments = values
        path = self.path(attribute.name)
        if operator == "IN":
            return f"{path} IN ({', '.join(self.value(attribute.name, each) for each in arguments[0])})"
        given = [self.value(attribute.name, each) for each in arguments]
        if operator in _FUNCTIONS:
            return f"{operator}({', '.join([path, *given])})"
        return f"{path} BETWEEN {given[0]} AND {given[1]}" if operator == "BETWEEN" else f"{path} {operator} {given[0]}"


def _word(text: str) -> str:
    """
    A name as a placeholder can hold it: 'order-id' -> 'order_id'.
    """
    return re.sub(r"\W", "_", text, flags=re.ASCII)


def _unused(placeholder: str, taken: dict[str, Any]) -> str:
    if placeholder not in taken:
        return placeholder
    number = 2
    while f"{placeholder}_{number}" in taken:
        number += 1
    return f"{placeholder}_{number}"


def _expressions(request: ReadRequest) -> tuple[_Expression, str, str]:
    """
    The placeholders a request needs, its key condition and its filter ('' without one).
    """
    expression = _Expression()
    key = expression.write(request.key) if request.key is not None else ""
    where = expression.write(request.where) if request.where is not None else ""
    return expression, key, where


def _dynamo_json(value: Any) -> dict[str, Any]:
    """
    A value as DynamoDB JSON the CLI reads, binary ones as base64.
    """
    [(kind, raw)] = to_dynamo(value).items()
    return {kind: base64.b64encode(bytes(raw)).decode() if kind == "B" else raw}


def _cli(command: str, options: list[tuple[str, str]], region: str) -> str:
    """
    An `aws dynamodb` command, an option a line.
    """
    written = [f"{name} {shlex.quote(value)}" if value else name for name, value in options]
    if region:
        written.append(f"--region {region}")
    return " \\\n  ".join([f"aws dynamodb {command}", *written])


def _cli_json(values: dict[str, Any]) -> str:
    return json.dumps(values, ensure_ascii=False)


def _cli_read(request: ReadRequest) -> str:
    """
    The CLI reads every page by itself; `limit` asks for one page of that many.
    """
    expression, key, where = _expressions(request)
    options = [("--table-name", request.table)]
    if request.index:
        options.append(("--index-name", request.index))
    if key:
        options.append(("--key-condition-expression", key))
    if where:
        options.append(("--filter-expression", where))
    if expression.names:
        options.append(("--expression-attribute-names", _cli_json(expression.names)))
    if expression.values:
        typed = {name: _dynamo_json(value) for name, value in expression.values.items()}
        options.append(("--expression-attribute-values", _cli_json(typed)))
    if request.descending:
        options.append(("--no-scan-index-forward", ""))
    if request.limit:
        options += [("--limit", str(request.limit)), ("--no-paginate", "")]
    return _cli(request.operation, options, request.region)


def _js_value(value: Any) -> str:
    """
    A value as the document client takes it; a whole number JavaScript would round is a BigInt.
    """
    if isinstance(value, (bytes, bytearray)):
        return f'Buffer.from("{base64.b64encode(bytes(value)).decode()}", "base64")'
    if isinstance(value, Decimal):
        return str(value)
    is_too_large = isinstance(value, int) and not isinstance(value, bool) and abs(value) > LARGEST_EXACT
    return f"{value}n" if is_too_large else json.dumps(value, ensure_ascii=False)


def _js_object(values: dict[str, Any]) -> str:
    return "{ " + ", ".join(f'"{name}": {_js_value(value)}' for name, value in values.items()) + " }"


def _js_arguments(request: ReadRequest) -> list[str]:
    expression, key, where = _expressions(request)
    lines = [f"  TableName: {_js_value(request.table)},"]
    if request.index:
        lines.append(f"  IndexName: {_js_value(request.index)},")
    if key:
        lines.append(f"  KeyConditionExpression: {_js_value(key)},")
    if where:
        lines.append(f"  FilterExpression: {_js_value(where)},")
    if expression.names:
        lines.append(f"  ExpressionAttributeNames: {_js_object(expression.names)},")
    if expression.values:
        lines.append(f"  ExpressionAttributeValues: {_js_object(expression.values)},")
    if request.descending:
        lines.append("  ScanIndexForward: false,")
    if request.limit:
        lines.append(f"  Limit: {request.limit},")
    return lines


def _js_start(names: str, region: str) -> str:
    settings = f"{{ region: {_js_value(region)} }}" if region else "{}"
    return "\n".join([
        'import { DynamoDBClient } from "@aws-sdk/client-dynamodb";',
        f'import {{ DynamoDBDocumentClient, {names} }} from "@aws-sdk/lib-dynamodb";', "",
        f"const client = DynamoDBDocumentClient.from(new DynamoDBClient({settings}));",
    ])


def _js_read(request: ReadRequest) -> str:
    name = request.operation.capitalize()
    asked = "\n".join(["const request = {", *_js_arguments(request), "};"])
    if request.limit:
        body = f"const {{ Items: items }} = await client.send(new {name}Command(request));"
        return f"{_js_start(f'{name}Command', request.region)}\n\n{asked}\n{body}"
    body = "\n".join(["const items = [];", f"for await (const page of paginate{name}({{ client }}, request)) {{",
                      "  items.push(...(page.Items ?? []));", "}"])
    return f"{_js_start(f'paginate{name}', request.region)}\n\n{asked}\n{body}"


def _in_every_language(python: str, shell: str, javascript: str) -> list[Snippet]:
    return [Snippet("python", "Python", python), Snippet("shell", "AWS CLI", shell),
            Snippet("javascript", "JavaScript", javascript)]


def read_snippets(request: ReadRequest) -> list[Snippet]:
    """
    A Query or a Scan as code to copy, in each language. A filtered read ignores `limit`, because DynamoDB counts it
    before it filters: it would come back with fewer items than asked for.
    """
    if request.where is not None:
        request = replace(request, limit=0)
    return _in_every_language(_python_read(request), _cli_read(request), _js_read(request))


def get_snippets(table: str, key: dict[str, Any], region: str = "") -> list[Snippet]:
    """
    Reading one item by its whole key ({'pk': 'USER#1', 'sk': 'PROFILE'}) as code to copy, in each language.
    """
    written = ", ".join(f"{_python_value(name)}: {_python_value(value)}" for name, value in key.items())
    body = f'item = table.get_item(Key={{{written}}}).get("Item")'
    python = f"{_python_start(table, region, body)}\n\n{body}"
    typed = {name: _dynamo_json(value) for name, value in key.items()}
    shell = _cli("get-item", [("--table-name", table), ("--key", _cli_json(typed))], region)
    javascript = "\n".join([
        _js_start("GetCommand", region), "",
        "const { Item: item } = await client.send(",
        f"  new GetCommand({{ TableName: {_js_value(table)}, Key: {_js_object(key)} }}),", ");",
    ])
    return _in_every_language(python, shell, javascript)
