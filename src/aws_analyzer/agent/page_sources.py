"""
Where the lines of a page's `code` pieces come from: what the agent's tools read, never what the model typed. The
model names a file and a range; with_code() puts those lines in the piece's `source` from the newest read of the
conversation that covers them, so code shown as the user's is exactly theirs. Pure.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Iterable, Sequence

from .answers import ToolCall
from .page_kit import PieceError
from .page_kit.code import MOST_CODE_LINES, line_range
from .page_kit.reading import needed_text, text_of

SOURCE_TOOLS = ("function_source", "read_notebook_file")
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


def _filled(piece: dict[str, Any], reads: list[ReadLines]) -> dict[str, Any]:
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


def with_code(pieces: Any, reads: list[ReadLines], *, kept: Sequence[dict[str, Any]] = ()) -> Any:
    """
    The pieces with each `code` piece's lines filled in from `reads`, the newest first; whatever `source` the model
    sent is dropped. PieceError when a piece names lines nothing read. The `kept` ones, a page's own from before a
    change, stay as they are, and a changed one can show lines they show.
    """
    if not isinstance(pieces, list):
        return pieces
    already = {id(piece) for piece in kept}
    reads = [*map(_shown_lines, (piece for piece in kept if piece.get("piece") == "code")), *reads]
    filled = []
    for at, piece in enumerate(pieces, start=1):
        if not isinstance(piece, dict) or piece.get("piece") != "code" or id(piece) in already:
            filled.append(piece)
            continue
        try:
            filled.append(_filled(piece, reads))
        except PieceError as error:
            raise PieceError(f"Piece {at} (code): {error}") from None
    return filled
