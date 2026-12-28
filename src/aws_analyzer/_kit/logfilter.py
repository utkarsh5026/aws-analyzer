"""
What CloudWatch Logs is asked for when someone searches a log for text (pure). A quoted filter pattern matches upper
and lower case exactly, so text is sent as a regular expression that takes either (any_case_pattern). It holds at most
LONGEST_PATTERN characters, so a long phrase is sent cut short: check the lines that come back for the whole of it.
"""

from __future__ import annotations

import re
from typing import Iterable

LONGEST_PATTERN = 1024

_PLAIN_CHARACTERS = frozenset(":_#=@/;,-")
_ASCII_RUN_RE = re.compile(r"[\x20-\x7e]+")
_LONGEST_PIECE = 4
_SHORTEST_SHARE = 4 * _LONGEST_PIECE


def _any_case_piece(char: str) -> str:
    if char.isalpha():
        return f"[{char.upper()}{char.lower()}]"
    if char.isdigit() or char in _PLAIN_CHARACTERS:
        return char
    return f"\\x{ord(char):02X}"


def any_case(word: str) -> str:
    """
    ASCII text as a CloudWatch regular expression that takes either case: 'key.x' -> '[Kk][Ee][Yy]\\x2E[Xx]'.
    Characters it doesn't allow as they are go by their code.
    """
    return "".join(_any_case_piece(char) for char in word)


def quoted_term(text: str) -> str:
    """
    Text as a filter pattern that matches it exactly, in its own case: 'say "x"' -> '"say \\"x\\""'.
    """
    escaped = text.replace('"', '\\"')
    return f'"{escaped}"'


def _exact_pattern(phrases: list[str]) -> str:
    if len(phrases) == 1:
        return quoted_term(phrases[0])
    return " ".join(f"?{quoted_term(phrase)}" for phrase in phrases)


def _ascii_part(phrase: str) -> str:
    """
    The longest stretch of a phrase that a regular expression can hold: 'café closed' -> ' closed'.
    """
    return max(_ASCII_RUN_RE.findall(phrase), key=len, default="")


def any_case_pattern(phrases: Iterable[str]) -> str:
    """
    The filter pattern for the lines that hold any of these phrases, in any case: 'KeyError' ->
    '%[Kk][Ee][Yy][Ee][Rr][Rr][Oo][Rr]%'. '' for no phrases. Each gets an equal share of what CloudWatch takes, cut
    to it. With a phrase that has no ASCII text, or too many to share it, they're asked for as written instead.
    """
    asked = [phrase for phrase in dict.fromkeys(phrases) if phrase]
    if not asked:
        return ""
    share = (LONGEST_PATTERN - len("%%")) // len(asked) - len("|")
    parts = [_ascii_part(phrase) for phrase in asked]
    if share < _SHORTEST_SHARE or not all(part.strip() for part in parts):
        return _exact_pattern(asked)
    sent = [any_case(part[:share // _LONGEST_PIECE]) for part in parts]
    return f"%{'|'.join(dict.fromkeys(sent))}%"


def holds_text(text: str, phrase: str) -> bool:
    """
    Whether a log line holds a phrase, in any case: the check on the lines CloudWatch returns for any_case_pattern().
    """
    return phrase.lower() in text.lower()
