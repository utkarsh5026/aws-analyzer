"""
The `calculator` piece: what Lambda functions cost a month, and what they would cost with fewer logs, more calls or
other memory, worked out as the sliders move. The model only names the functions: page_sources.py puts what was
measured and the prices in the piece's `source` from function_details' results, and the sums are done here, so nothing
in it is the model's arithmetic. kit.js does the same sums as monthly_cost(), which writes them out for a page on paper.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from typing import Any

from ..._kit.text import _esc
from .reading import PieceError, section

MOST_FUNCTIONS = 4
CALL_STOPS = (0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100)
LOG_STOPS = (0, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 5)
MEMORY_STOPS = (128, 256, 512, 768, 1024, 1536, 2048, 3008, 4096, 6144, 8192, 10240)
_NOT_FILLED = "calculator needs 'functions': the names of functions you've read with function_details"
_NOTE = ("An estimate from the last 30 days, before the free tier. It keeps each run as long as it is now: less memory "
         "often makes code slower, and too little makes it fail. Logs already kept cost the same whatever you move.")


@dataclass(frozen=True)
class FunctionUse:
    """
    What a function did in a month and what it's charged by: calls, seconds of runs, memory, MB logged (None when that
    wasn't read), prices in USD, and what its extra /tmp (`tmp`), copies kept ready (`ready`) and stored logs (`kept`)
    cost now.
    """

    name: str
    memory_mb: int
    calls: float
    run_seconds: float
    logged_mb: float | None
    prices: dict[str, float]
    tmp: float = 0.0
    ready: float = 0.0
    kept: float = 0.0


@dataclass(frozen=True)
class MonthlyCost:
    """
    A month's cost in whole cents, so the parts always add up to the total shown.
    """

    running: float
    logs: float
    kept: float
    total: float = field(init=False)

    def __post_init__(self) -> None:
        object.__setattr__(self, "total", round(self.running + self.logs + self.kept, 2))


def _cents(amount: float) -> float:
    """
    Rounded to the cent, a half going up as in kit.js, so both show the same.
    """
    return math.floor(amount * 100 + 0.5) / 100


def monthly_cost(use: FunctionUse, *, calls: float = 1, logs: float = 1, memory_mb: int = 0) -> MonthlyCost:
    """
    What a function costs a month with `calls` times the calls, `logs` times what each call logs and other memory (0
    for what it has).
    """
    more_memory = (memory_mb or use.memory_mb) / use.memory_mb
    compute = use.run_seconds * use.memory_mb / 1024 * use.prices["million_gb_seconds"] / 1e6
    requests = use.calls * use.prices["million_calls"] / 1e6
    running = _cents(calls * compute * more_memory) + _cents(calls * requests) + calls * use.tmp + use.ready * more_memory
    logged = calls * logs * (use.logged_mb or 0) / 1024 * use.prices["log_gb"]
    return MonthlyCost(_cents(running), _cents(logged), _cents(use.kept))


def _tries(use: FunctionUse) -> list[tuple[str, dict[str, Any]]]:
    """
    The changes offered as a click each, in words.
    """
    tries: list[tuple[str, dict[str, Any]]] = [("As it is now", {})]
    if use.logged_mb:
        tries.append(("A tenth of the logs", {"logs": 0.1}))
    tries.append(("10 times the calls", {"calls": 10}))
    smaller = max((stop for stop in MEMORY_STOPS if stop <= use.memory_mb / 2), default=0)
    if smaller:
        tries.append((f"{smaller:,} MB of memory", {"memory_mb": smaller}))
    return tries


def _dollars(amount: float) -> str:
    return f"${amount:,.2f}"


def _slider(key: str, label: str, stops: int) -> str:
    return (f'<label class="aa-slider"><span>{label}</span><b></b>'
            f'<input type="range" min="0" max="{stops - 1}" step="1" data-aa-slider="{key}"></label>')


def _facts(use: FunctionUse) -> dict[str, Any]:
    """
    What the page's script works with: the function's use, and the memory sizes its slider stops at.
    """
    return {"name": use.name, "memory": use.memory_mb, "calls": use.calls, "seconds": use.run_seconds,
            "logged": use.logged_mb, "prices": use.prices, "tmp": use.tmp, "ready": use.ready, "kept": use.kept,
            "sizes": sorted({*MEMORY_STOPS, use.memory_mb}), "tries": [change for _, change in _tries(use)]}


def _written_out(uses: list[FunctionUse]) -> str:
    """
    Each try as a row of a table, for paper and for a page without its script.
    """
    rows = []
    for use in uses:
        for label, change in _tries(use):
            cost = monthly_cost(use, **change)
            name = f"{_esc(use.name)}: {label[0].lower()}{label[1:]}" if len(uses) > 1 else label
            cells = "".join(f"<td>{_dollars(amount)}</td>" for amount in (cost.running, cost.logs, cost.kept, cost.total))
            rows.append(f"<tr><th>{name}</th>{cells}</tr>")
    head = "".join(f"<th>{name}</th>" for name in ("", "Running it", "Writing logs", "Keeping logs", "A month"))
    return (f'<div class="aa-table aa-calc-table"><table><thead><tr>{head}</tr></thead>'
            f'<tbody>{"".join(rows)}</tbody></table></div>')


def _controls(uses: list[FunctionUse]) -> str:
    """
    Which function, the changes to try, and a slider for each thing that can change.
    """
    picks = "".join(f'<button type="button" data-aa-use="{at}">{_esc(use.name)}</button>' for at, use in enumerate(uses))
    switch = f'<div class="aa-switch" role="group" aria-label="Function">{picks}</div>' if len(uses) > 1 else ""
    tries = "".join(
        '<div class="aa-tries" role="group" aria-label="Try">'
        + "".join(f'<button type="button" data-aa-try="{at}">{label}</button>' for at, (label, _) in enumerate(_tries(use)))
        + "</div>" for use in uses)
    sliders = (_slider("logs", "What each call logs", len(LOG_STOPS)) + _slider("calls", "Calls", len(CALL_STOPS))
               + _slider("memory", "Memory", len(MEMORY_STOPS)))
    return f'<div class="aa-calc-set">{switch}{tries}{sliders}</div>'


def draw_calculator(piece: dict[str, Any]) -> str:
    """
    The sliders beside what a month comes to. Without its script, a table of the same tries.
    """
    source = piece.get("source")
    uses = [FunctionUse(**use) for use in source["functions"]] if isinstance(source, dict) else []
    if not uses:
        raise PieceError(_NOT_FILLED)
    facts = json.dumps({"uses": [_facts(use) for use in uses], "calls": CALL_STOPS, "logs": LOG_STOPS})
    whose = f"<span>a month for all {len(uses)}</span>" if len(uses) > 1 else "<span>a month</span>"
    parts = "".join(f'<li data-aa-part="{key}"><span>{name}</span> <b></b></li>' for key, name in (
        ("running", "Running it"), ("logs", "Writing logs"), ("kept", "Keeping logs")))
    body = (f'<div class="aa-calc" data-aa-calc="{_esc(facts)}">{_controls(uses)}'
            f'<div class="aa-calc-sum" aria-live="polite"><strong></strong>{whose}<em></em>'
            f'<div class="aa-calc-bar" aria-hidden="true"><i></i><i></i><i></i></div><ul>{parts}</ul></div>'
            f'{_written_out(uses)}</div><p class="aa-calc-note">{_NOTE}</p>')
    return section(piece, body, kind="calculator")
