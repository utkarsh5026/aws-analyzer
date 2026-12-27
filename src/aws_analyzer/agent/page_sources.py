"""
Where the lines of a page's `code` pieces and the numbers of its `calculator` come from: what the agent's tools read,
never what the model typed. The model names a file and a range, or the functions; with_sources() puts those lines, or
what the functions did and are charged by, in the piece's `source` from the newest read of the conversation that has
them, so code shown as the user's is exactly theirs and a sum starts from what was measured. Pure.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Iterable, Sequence

from .answers import ToolCall
from .page_kit import PieceError
from .page_kit.calculator import MOST_FUNCTIONS
from .page_kit.code import MOST_CODE_LINES, line_range
from .page_kit.reading import needed_text, text_of

SOURCE_TOOLS = ("function_source", "read_notebook_file")
DETAILS_TOOL = "function_details"
_READ_LINE = re.compile(r"^(?:>> )?(\d+): ?(.*)$", re.DOTALL)
_FILES_NAMED = 6


@dataclass(frozen=True)
class ReadLines:
    """
    Lines of one file a tool returned, by number. `function` is the Lambda function whose code it is, '' for a file
    of the notebook's.
    """

    function: str
    file: str
    lines: dict[int, str]

    def is_of(self, function: str, file: str) -> bool:
        """
        Whether this is the file meant: its path or the end of it, in the function named (any when none is).
        """
        is_file = self.file == file or self.file.endswith("/" + file.lstrip("/"))
        return is_file and (not function or function == self.function)


def read_lines(calls: Iterable[ToolCall]) -> list[ReadLines]:
    """
    The files the calls read, in their order.
    """
    found = []
    for call in calls:
        result = call.result if call.name in SOURCE_TOOLS else None
        if not isinstance(result, dict) or not isinstance(result.get("lines"), list):
            continue
        matches = [_READ_LINE.match(str(line)) for line in result["lines"]]
        lines = {int(match[1]): match[2] for match in matches if match}
        found.append(ReadLines(str(result.get("function") or ""), str(result.get("file") or ""), lines))
    return found


def _shown_lines(piece: dict[str, Any]) -> ReadLines:
    """
    The lines a page's own `code` piece shows, which were read when it was made.
    """
    source = piece["source"]
    return ReadLines(text_of(piece, "function"), text_of(piece, "file"),
                     dict(enumerate(source["lines"], start=source["start"])))


def _with_lines(piece: dict[str, Any], reads: list[ReadLines]) -> dict[str, Any]:
    file, function = needed_text(piece, "file", "code"), text_of(piece, "function")
    first, last = line_range(piece.get("lines"), "code's 'lines'")
    if last - first >= MOST_CODE_LINES:
        raise PieceError(f"code takes at most {MOST_CODE_LINES} lines: show the ones that matter")
    wanted = range(first, last + 1)
    read = next((read for read in reversed(reads)
                 if read.is_of(function, file) and all(line in read.lines for line in wanted)), None)
    if read is None:
        there = ", ".join(dict.fromkeys(f"{each.file} {min(each.lines)}-{max(each.lines)}"
                                        for each in reversed(reads) if each.lines))
        raise PieceError(f"lines {first}-{last} of {file} aren't in what you read"
                         + (f" (you read {', '.join(there.split(', ')[:_FILES_NAMED])})" if there else "")
                         + ". Read them first (function_source), then show the page")
    return {**piece, "function": read.function, "file": read.file,
            "source": {"start": first, "lines": [read.lines[line] for line in wanted]}}


def _use_of(result: dict[str, Any]) -> dict[str, Any]:
    """
    A function_details result as the calculator's FunctionUse, field by field. PieceError for one that never ran, or
    whose numbers weren't read.
    """
    function, use, cost = result["function"], result.get("monthly_use"), result.get("monthly_cost_usd") or {}
    if not use or not use.get("calls"):
        raise PieceError(f"{function['name']} has no calls in the last 30 days to work a cost out from: leave it out")
    return {"name": function["name"], "memory_mb": function["memory_mb"], "calls": use["calls"],
            "run_seconds": use["run_seconds"], "logged_mb": use["logged_mb"], "prices": use["prices_usd"],
            "tmp": cost.get("storage", 0.0), "ready": cost.get("provisioned", 0.0), "kept": cost.get("log_storage", 0.0)}


def _with_uses(piece: dict[str, Any], details: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """
    A `calculator` piece with what its functions did, by name.
    """
    names = piece.get("functions")
    names = [names] if isinstance(names, str) else names
    if not isinstance(names, list) or not 1 <= len(names) <= MOST_FUNCTIONS:
        raise PieceError(f"calculator needs 'functions': the names of 1 to {MOST_FUNCTIONS} functions")
    unread = [str(name) for name in names if str(name) not in details]
    if unread:
        raise PieceError(f"read {', '.join(unread)} with function_details first, then show the page")
    return {**piece, "functions": names, "source": {"functions": [_use_of(details[str(name)]) for name in names]}}


def _details_read(calls: Iterable[ToolCall]) -> dict[str, dict[str, Any]]:
    """
    The newest function_details result of each function.
    """
    results = [call.result for call in calls if call.name == DETAILS_TOOL and not call.error]
    return {result["function"]["name"]: result for result in results
            if isinstance(result, dict) and isinstance(result.get("function"), dict)}


def with_sources(pieces: Any, calls: Sequence[ToolCall], *, kept: Sequence[dict[str, Any]] = ()) -> Any:
    """
    The pieces with each `code` piece's lines and each `calculator`'s numbers filled in from the conversation's `calls`,
    the newest first; whatever `source` the model sent is dropped. PieceError when a piece names something nothing read.
    The `kept` ones, a page's own from before a change, stay as they are, and a changed one can show lines they show.
    """
    if not isinstance(pieces, list):
        return pieces
    already = {id(piece) for piece in kept}
    reads = [*map(_shown_lines, (piece for piece in kept if piece.get("piece") == "code")), *read_lines(calls)]
    details = _details_read(calls)
    fillers = {"code": lambda piece: _with_lines(piece, reads), "calculator": lambda piece: _with_uses(piece, details)}
    filled = []
    for at, piece in enumerate(pieces, start=1):
        fill = fillers.get(str(piece.get("piece"))) if isinstance(piece, dict) else None
        if fill is None or id(piece) in already:
            filled.append(piece)
            continue
        try:
            filled.append(fill(piece))
        except PieceError as error:
            raise PieceError(f"Piece {at} ({piece['piece']}): {error}") from None
    return filled
