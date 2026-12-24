"""
How far one file got on its way from S3 into the index, and in a sentence what stopped it or what's wrong with what's
there. Pure, on a KBFile and its data source.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..models import KBFile

STORED, READ, INDEXED = 1, 2, 4
_READING_WORDS = ("parse", "scanned", "text", "encrypt", "read", "corrupt")


@dataclass
class FileTrace:
    """
    How far a file got: `reached` counts the steps it finished (1 stored in S3, 2 read and cut, 3 made into vectors,
    4 stored in the index; 0 when it isn't in S3 and never was). `headline` and `says` are what to know about it, with
    their tone, and `needs_sync` whether a sync is what puts it right.
    """

    reached: int
    headline: str
    says: str
    tone: str
    needs_sync: bool = False


def _failed(f: KBFile) -> FileTrace:
    was_reading = any(word in f.reason.lower() for word in _READING_WORDS)
    where = "It stopped at reading" if was_reading else "It didn't reach the index"
    reason = f.reason.rstrip(".") or "Bedrock doesn't say why"
    return FileTrace(STORED, f"{where}.", f"{reason}. No question can find it until a sync gets past this.", "bad")


def file_trace(f: KBFile) -> FileTrace:
    """
    How far a file got and what to know about it, from its state.
    """
    if f.state == "failed":
        return _failed(f)
    told = {
        "new": FileTrace(STORED, "It's still only in S3.",
                         "It was added after the last sync, so Bedrock hasn't seen it. One sync brings it in.", "warn",
                         True),
        "changed": FileTrace(INDEXED, "It got all the way, but this is the old version.",
                             "The file changed in S3 after the last sync, so answers still quote what's shown here.",
                             "warn", True),
        "deleted": FileTrace(INDEXED, "It's gone from S3, but still in the index.",
                             "Answers can still quote it until a sync takes its chunks out.", "warn", True),
        "indexing": FileTrace(STORED, "A sync is working on it.", "Look again in a few minutes.", ""),
        "partial": FileTrace(INDEXED, "Only part of it got there.", f.reason or f.note, "warn"),
        "indexed": FileTrace(INDEXED, "It got all the way.", "Its chunks are in the index, and a question can find "
                             "them.", "ok"),
    }
    if f.state in told:
        return told[f.state]
    return FileTrace(INDEXED if f.searchable else STORED, "", f.note or f.reason, "")
