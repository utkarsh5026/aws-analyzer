"""
What the scripted investigations share (fake_investigator.py's Lambda ones, fake_vpc_investigator.py's VPC ones): reading
what the page sent and what the tools answered, and building the case shown.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any

_PAGE = re.compile(r"<page>\n(.*?)\n</page>", re.S)
_CLICKED = re.compile(r"clicked Investigate on problem (\d+)")


@dataclass
class CaseMove:
    """
    What the model does next: the tools it calls, or, with none, its answer.
    """

    text: str = ""
    calls: list[tuple[str, dict[str, Any]]] = field(default_factory=list)
    answer: str = ""


@dataclass
class Told:
    """
    What the page sent (the kind of thing, its name and region, its problems and the one clicked) and what the tools have
    answered so far, each by its tool's name.
    """

    kind: str
    name: str
    region: str
    problems: list[str]
    clicked: int
    results: dict[str, dict[str, Any]]

    def ref(self, tool: str) -> int:
        return int(self.results.get(tool, {}).get("ref") or 0)

    @property
    def subject(self) -> str:
        """
        The problem that was clicked, or all of them.
        """
        return self.problems[self.clicked - 1] if self.clicked else " ".join(self.problems)

    def explained(self, pattern: str) -> list[int]:
        """
        The numbers of the page's problems whose words match.
        """
        return [number for number, text in enumerate(self.problems, 1) if re.search(pattern, text)]


def told_results(messages: list[Any]) -> dict[str, dict[str, Any]]:
    """
    What the tools answered in these messages, each by its tool's name.
    """
    return {message.name: json.loads(message.content) for message in messages if message.type == "tool"}


def told_in(messages: list[Any]) -> Told | None:
    """
    The investigation asked for last, or None when the last question is another.
    """
    start = max(i for i, message in enumerate(messages) if message.type == "human")
    asked = str(messages[start].content)
    page = _PAGE.search(asked)
    if page is None:
        return None
    shown = json.loads(page.group(1))
    clicked = _CLICKED.search(asked)
    results = told_results(messages[start + 1:])
    problems = [problem["says"] for problem in shown["problems"]]
    return Told(shown["kind"], shown["name"], shown.get("region") or "", problems,
                int(clicked.group(1)) if clicked else 0, results)


def show_case(**case: Any) -> tuple[str, dict[str, Any]]:
    return "show_case", case


def step(key: str, title: str, detail: str, role: str, *evidence: int, **more: Any) -> dict[str, Any]:
    return {"id": key, "title": title, "detail": detail, "role": role, "evidence": list(evidence), **more}


def chain(*keys: str) -> list[dict[str, str]]:
    return [{"from": start, "to": end} for start, end in zip(keys, keys[1:])]
