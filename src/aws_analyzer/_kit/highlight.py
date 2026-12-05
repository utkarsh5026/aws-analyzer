"""
Source code as HTML, every piece escaped (or as coloured tokens, for the web page): JSON, Python and shell commands
with their tokens in colour (jk / js / jn / jl for JSON's keys, text, numbers and literals; pk / pf / pa / pc for
Python's keywords, calls, keyword arguments and comments, which a command's program, options, quoted text and
comments reuse). The chat's code to copy, the Lambda explorer's Code tab and the code blocks in a markdown answer
draw with them; each service's stylesheet colours them.
"""

from __future__ import annotations

import io
import keyword
import re
import tokenize

from .text import _esc

_JSON_TOKEN_RE = re.compile(r'("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b')


Token = tuple[str, str]


def _tokens_html(tokens: list[Token]) -> str:
    """
    Coloured tokens as HTML: each piece escaped, in a <span> of its class when it has one.
    """
    return "".join(f'<span class="{css}">{_esc(text)}</span>' if css else _esc(text) for text, css in tokens)


def _json_tokens(text: str) -> list[Token]:
    """
    JSON text as (piece, colour class) pairs covering all of it: keys jk, text js, numbers jn, true / false / null
    jl, and '' for the rest.
    """
    out: list[Token] = []
    last = 0
    for m in _JSON_TOKEN_RE.finditer(text):
        out.append((text[last:m.start()], ""))
        if m.group(1):
            out.append((m.group(1), "jk" if m.group(2) else "js"))
            out.append((m.group(2) or "", ""))
        else:
            out.append((m.group(0), "jn" if m.group(3) else "jl"))
        last = m.end()
    out.append((text[last:], ""))
    return [token for token in out if token[0]]


def _json_source_html(text: str) -> str:
    """
    JSON text with its keys, text, numbers and true / false / null in their own colours (escaped).
    """
    return _tokens_html(_json_tokens(text))


_PY_LITERALS = frozenset({"True", "False", "None"})
_LAYOUT_TOKENS = (tokenize.ENDMARKER, tokenize.INDENT, tokenize.DEDENT)
_NOT_CODE_TOKENS = (tokenize.NL, tokenize.NEWLINE, tokenize.COMMENT)


def _python_css(token: tokenize.TokenInfo, previous: str, following: str) -> str:
    """
    The colour class of one Python token, given the code tokens just before and after it ('' when there's none):
    a string followed by ':' is a dict key, a name followed by '(' a call, and a name followed by '=' inside a
    call's brackets a keyword argument.
    """
    if token.type == tokenize.COMMENT:
        return "pc"
    if token.type == tokenize.STRING:
        return "jk" if following == ":" else "js"
    if token.type == tokenize.NUMBER:
        return "jn"
    if token.type != tokenize.NAME:
        return ""
    if token.string in _PY_LITERALS:
        return "jl"
    if keyword.iskeyword(token.string):
        return "pk"
    if following == "(":
        return "pf"
    if following == "=" and previous in ("(", ","):
        return "pa"
    return ""


def _source_offset(line_starts: list[int], position: tuple[int, int], code: str) -> int:
    """
    Where a token's (line, column) position is in the code, counted in characters.
    """
    line, column = position
    return line_starts[line - 1] + column if line - 1 < len(line_starts) else len(code)


def _python_tokens(code: str) -> list[Token]:
    """
    Python as (piece, colour class) pairs covering all of it: keywords, text, numbers, True / False / None, calls,
    keyword arguments, dict keys and comments in their own classes (_python_css); code that doesn't tokenize is one
    plain piece.
    """
    try:
        tokens = [token for token in tokenize.generate_tokens(io.StringIO(code).readline)
                  if token.type not in _LAYOUT_TOKENS]
    except (tokenize.TokenError, SyntaxError):
        return [(code, "")] if code else []

    line_starts = [0]
    for line in code.splitlines(keepends=True):
        line_starts.append(line_starts[-1] + len(line))
    code_tokens = [token for token in tokens if token.type not in _NOT_CODE_TOKENS]
    following = {id(token): code_tokens[k + 1].string if k + 1 < len(code_tokens) else ""
                 for k, token in enumerate(code_tokens)}
    previous = {id(token): code_tokens[k - 1].string if k else "" for k, token in enumerate(code_tokens)}

    out: list[Token] = []
    last = 0
    for token in tokens:
        start = _source_offset(line_starts, token.start, code)
        end = _source_offset(line_starts, token.end, code)
        if start < last or end <= start:
            continue
        css = _python_css(token, previous.get(id(token), ""), following.get(id(token), ""))
        out.append((code[last:start], ""))
        out.append((code[start:end], css))
        last = end
    out.append((code[last:], ""))
    return [token for token in out if token[0]]


def _python_html(code: str) -> str:
    """
    Python as HTML: keywords, text, numbers, True / False / None, calls, keyword arguments, dict keys and
    comments in their own colours. Every piece is escaped; code that doesn't tokenize is shown plain.
    """
    return _tokens_html(_python_tokens(code))



_SHELL_TOKEN_RE = re.compile(
    r"(?P<comment>(?<!\S)#[^\n]*)|(?P<text>'[^']*'|\"(?:[^\"\\]|\\.)*\")|(?P<option>(?<!\S)--?[A-Za-z][\w-]*)"
    r"|(?P<word>[^\s'\"]+)|(?P<space>\s+)"
)
_SHELL_COLOURS = {"comment": "pc", "text": "js", "option": "pa"}
_LINE_GOES_ON = "\\"


def _shell_tokens(command: str) -> list[Token]:
    """
    A shell command as (piece, colour class) pairs covering all of it: the program each line starts with as a call
    (pf), its options (pa), quoted text (js), the JSON it passes in single quotes as JSON's tokens, and comments (pc).
    A line ending in a backslash goes on, so the line after it starts no program.
    """
    tokens: list[Token] = []
    starts_command = True
    goes_on = False
    for found in _SHELL_TOKEN_RE.finditer(command):
        piece, kind = found.group(), str(found.lastgroup)
        if kind == "space":
            tokens.append((piece, ""))
            starts_command = starts_command or ("\n" in piece and not goes_on)
            continue
        goes_on = piece == _LINE_GOES_ON
        if kind == "text" and piece.startswith("'{") and piece.endswith("}'"):
            tokens += [("'", ""), *_json_tokens(piece[1:-1]), ("'", "")]
            starts_command = False
            continue
        is_program = kind == "word" and starts_command and not goes_on
        tokens.append((piece, "pf" if is_program else _SHELL_COLOURS.get(kind, "")))
        starts_command = False
    return tokens
