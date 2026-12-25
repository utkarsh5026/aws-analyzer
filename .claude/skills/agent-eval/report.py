"""
An evaluation as one HTML page to open in a browser: the verdict, each model's score, the models by service, and every
question with what each model answered and why it failed. The page is report.html with the results in it as data;
answers are untrusted text, so the page writes them as text, never as markup.
"""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

from bank import CASES
from grading import CaseResult, score_models, verdict

_PAGE = Path(__file__).with_name("report.html")


def _run_data(result: CaseResult) -> dict[str, Any]:
    return {**asdict(result), "passed": result.passed, "reasons": result.reasons()}


def _header_text(header: dict[str, Any], results: list[CaseResult]) -> str:
    """
    'Asked 214 questions on 2026-10-06T09:00:00+00:00 at commit 1a2b3c4, with every service's tools'.
    """
    commit = f" at commit {header['commit']}" if header.get("commit") else ""
    tools = "every service's tools" if header.get("all_tools") else "each case's own services' tools"
    return f"Asked {len(results)} questions on {header.get('when', '?')}{commit}, with {tools}"


def report_page(header: dict[str, Any], results: list[CaseResult]) -> str:
    """
    The whole page. '<' in the data is escaped, so an answer holding '</script>' can't end the data's own tag.
    """
    scores = score_models(results)
    data = {
        "verdict": verdict(scores), "header": _header_text(header, results),
        "scores": [{**asdict(score), "rate": score.rate} for score in scores],
        "about": {case.name: case.about for case in CASES},
        "right": {case.name: case.right for case in CASES}, "results": [_run_data(result) for result in results],
    }
    return _PAGE.read_text(encoding="utf-8").replace("__DATA__", json.dumps(data).replace("<", "\\u003c"))


def write_report(path: Path, header: dict[str, Any], results: list[CaseResult]) -> None:
    """
    Writes the page to `path`.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(report_page(header, results), encoding="utf-8")
