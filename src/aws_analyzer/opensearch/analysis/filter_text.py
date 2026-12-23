"""
Filters typed as text, for the web page's Documents and Search tabs: 'lang = en; year >= 2024; embedding is missing' ->
the where= dict that build_filter() takes, and which of an index's fields a filter can use, each with an example.
"""

from __future__ import annotations

import ast
import re
from dataclasses import dataclass
from typing import Any

from ..models import IndexInfo
from .parsing import _TEXT_TYPES

SEPARATOR = ";"
_NOT_FILTERED = ("object", "nested", "knn_vector", "")
_WORDS_KINDS = ("text", "match_only_text")
_PRESENCE = re.compile(r"^(?P<field>\S+)\s+is\s+(?P<state>missing|set)$", re.IGNORECASE)
_WORD_CONDITION = re.compile(r"^(?P<field>\S+)\s+(?P<op>contains|starts with|in)\s+(?P<value>.+)$", re.IGNORECASE)
_CONDITION = re.compile(r"^(?P<field>[^\s=<>!]+)\s*(?P<op>>=|<=|!=|==|=|>|<)\s*(?P<value>.+)$")
_WORD_OPS = {"contains": "contains", "starts with": "prefix", "in": "in"}
_EXAMPLES = {
    "keyword": "{path} = value",
    "constant_keyword": "{path} = value",
    "text": "{path} contains some words",
    "match_only_text": "{path} contains some words",
    "date": "{path} >= 2024-01-01",
    "date_nanos": "{path} >= 2024-01-01",
    "boolean": "{path} = true",
    "ip": "{path} = 10.0.0.1",
    **dict.fromkeys(("integer", "long", "short", "byte", "unsigned_long"), "{path} >= 10"),
    **dict.fromkeys(("float", "double", "half_float", "scaled_float"), "{path} >= 0.5"),
}


@dataclass
class FilterField:
    """
    A field a filter can use: its path, its mapping type, whether a text field also keeps its exact value
    (`has_exact`, a .keyword sub-field), and a condition on it as the page takes it.
    """

    path: str
    kind: str
    has_exact: bool
    example: str


def filterable_fields(info: IndexInfo) -> list[FilterField]:
    """
    The fields a filter can use: not the vectors, nor objects, nor sub-fields (title.keyword is used through title),
    nor what the mapping keeps without indexing it.
    """
    vectors = {vf.path for vf in info.vectors}
    found = []
    for path, kind in info.fields.items():
        parent = path.rsplit(".", 1)[0] if "." in path else ""
        is_subfield = info.fields.get(parent) in _TEXT_TYPES
        if path in vectors or kind in _NOT_FILTERED or is_subfield or path in info.unindexed:
            continue
        example = _EXAMPLES.get(kind)
        if example is None:
            continue
        has_exact = kind in _WORDS_KINDS and info.fields.get(f"{path}.keyword") == "keyword"
        found.append(FilterField(path, kind, has_exact, example.format(path=path)))
    return found


def _value(text: str) -> Any:
    """
    '2024' -> 2024, 'true' -> True, "'42'" -> '42' (quotes keep it text), anything else as typed.
    """
    text = text.strip()
    if text.lower() in ("true", "false"):
        return text.lower() == "true"
    if re.fullmatch(r"[+-]?\d+(\.\d+)?", text):
        return float(text) if "." in text else int(text)
    is_quoted = len(text) > 1 and text[0] == text[-1] and text[0] in "'\""
    return text[1:-1] if is_quoted else text


def _condition(text: str) -> tuple[str, Any]:
    presence = _PRESENCE.match(text)
    if presence:
        return presence["field"], ("missing" if presence["state"].lower() == "missing" else "exists",)
    in_words = _WORD_CONDITION.match(text)
    if in_words:
        op = _WORD_OPS[in_words["op"].lower()]
        if op == "in":
            return in_words["field"], [_value(part) for part in in_words["value"].split(",") if part.strip()]
        return in_words["field"], (op, str(_value(in_words["value"])))
    compared = _CONDITION.match(text)
    if not compared:
        raise ValueError(f"Can't read the condition {text!r}. Write a field, a comparison and a value, like "
                         "lang = en, year >= 2024, title contains refund or embedding is missing.")
    value = _value(compared["value"])
    return compared["field"], value if compared["op"] in ("=", "==") else (compared["op"], value)


def _python_filter(text: str) -> dict[str, Any]:
    try:
        read = ast.literal_eval(text)
    except (ValueError, SyntaxError) as exc:
        raise ValueError(f"Can't read the filter {text!r}: write it like {{'lang': 'en', 'year': ('>=', 2024)}}, or "
                         "as lang = en; year >= 2024.") from exc
    if not isinstance(read, dict):
        raise ValueError(f"Can't read the filter {text!r}: it needs a field and a value.")
    return read


def parse_where(text: str) -> dict[str, Any] | None:
    """
    'lang = en; year >= 2024' -> {'lang': 'en', 'year': ('>=', 2024)}: conditions parted by ; that must all hold, each
    a comparison (= != > >= < <=), 'contains', 'starts with', 'in a, b', 'is set' or 'is missing'. A notebook's
    where= dict, written out, is read too. None for no text; ValueError, in words, for a condition it can't read.
    """
    text = text.strip()
    if not text:
        return None
    if text.startswith("{"):
        return _python_filter(text)
    where: dict[str, Any] = {}
    for part in filter(None, (each.strip() for each in text.split(SEPARATOR))):
        name, spec = _condition(part)
        if name in where:
            raise ValueError(f"There are two conditions on {name!r}: a filter takes one per field.")
        where[name] = spec
    return where or None
