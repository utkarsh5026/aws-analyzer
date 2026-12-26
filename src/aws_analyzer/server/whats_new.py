"""
What's new, for the page: CHANGELOG.md read into releases, each change as its headline and points in parts the page
draws, and which releases came after the version someone used last. GET /api/whats-new[?since=0.83.0][&count=5].

The wheel ships the changelog beside this file (pyproject.toml's force-include); a checkout reads the one at its root,
so the notes are written once. Nothing is read from AWS or the internet, and this module imports no analyzer.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import asdict, dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable

from fastapi import Depends, FastAPI

from .. import __version__

INSTALLED_CHANGELOG = Path(__file__).with_name("CHANGELOG.md")
CHECKOUT_CHANGELOG = Path(__file__).resolve().parents[3] / "CHANGELOG.md"
RELEASES_SHOWN = 5
AGENT = "agent"
SERVICE_BY_EMOJI = {
    "🪣": "s3", "🧭": "s3", "📊": "dynamodb", "🗂️": "dynamodb", "📚": "bedrock_kb", "💬": "bedrock_chat",
    "🧪": "sagemaker_env", "🔎": "opensearch", "⚡": "lambda_functions", "🔀": "stepfunctions", "🚪": "apigateway",
    "🏛️": "athena", "📨": "messaging", "🛜": "vpc", "🪵": "cloudwatch_logs", "🚢": "ecs", "🧩": "glue", "🔑": "iam",
    "🏬": "redshift", "🛢️": "rds",
    "🤖": AGENT,
}

_RELEASE = re.compile(r"## \[(?P<version>[^\]]+)\](?: - (?P<date>\d{4}-\d{2}-\d{2}))?\s*$")
_GROUP = re.compile(r"### (?P<title>.+?)\s*$")
_LINK_TARGET = re.compile(r"\[[^\]]+\]: ")
_VERSION = re.compile(r"\d+(?:\.\d+)*")
_EMOJI = re.compile(r"(?P<emoji>[^\w\s`*\[(\"'<]+) (?=\*\*)")
_LINK = re.compile(r"\[(?P<label>[^\]]+)\]\((?P<href>https://[^\s)]+)\)")
_PULLS = re.compile(r"\s*\((?P<links>\[#\d+\]\([^)]+\)(?:,? (?:and )?\[#\d+\]\([^)]+\))*)\)\.?$")
_MARKED = re.compile(r"`(?P<code>[^`]+)`"
                     r"|\*\*(?P<bold>.+?)\*\*"
                     r"|\*(?P<italic>[^*\s](?:[^*]*[^*\s])?)\*"
                     r"|\[(?P<label>[^\]]+)\]\((?P<href>https://[^\s)]+)\)")


@dataclass(frozen=True)
class Part:
    """
    A run of words drawn one way: plain, code, bold, italic, or a link when it has an address.
    """

    text: str
    code: bool = False
    bold: bool = False
    italic: bool = False
    href: str = ""


@dataclass(frozen=True)
class PullRequest:
    """
    The pull request a change came in: '#457' and its address.
    """

    label: str
    href: str


@dataclass(frozen=True)
class Change:
    """
    One change: the service it's about ('' for the whole tool, 'agent' for the agent), its headline and its points,
    each as parts, and its pull requests.
    """

    service: str
    headline: list[Part]
    points: list[list[Part]]
    pulls: list[PullRequest]


@dataclass
class Group:
    """
    A release's changes of one kind: Added, Changed, Fixed or Removed.
    """

    title: str
    changes: list[Change] = field(default_factory=list)


@dataclass
class Release:
    """
    One version's changes; its version and date are '' for the ones not released yet, which only a checkout has.
    """

    version: str
    date: str
    groups: list[Group] = field(default_factory=list)


@dataclass(frozen=True)
class ShownRelease:
    """
    A release as the page shows it, and whether it came after the version asked about.
    """

    version: str
    date: str
    groups: list[Group]
    is_new: bool


@dataclass(frozen=True)
class WhatsNew:
    """
    The page's answer: the version running, the version asked about ('' when none was, or it isn't an older one), the
    releases newest first and how many earlier ones there are.
    """

    version: str
    since: str
    releases: list[ShownRelease]
    earlier: int


def version_key(version: str) -> tuple[int, ...]:
    """
    '0.10.2' -> (0, 10, 2), so versions compare as numbers; () for text that isn't a version.
    """
    found = _VERSION.match(version)
    return tuple(int(number) for number in found.group().split(".")) if found else ()


def _marked_parts(text: str, *, is_bold: bool) -> Iterable[Part]:
    at = 0
    for found in _MARKED.finditer(text):
        if found.start() > at:
            yield Part(text[at:found.start()], bold=is_bold)
        if found["code"]:
            yield Part(found["code"], code=True, bold=is_bold)
        elif found["bold"]:
            yield from _marked_parts(found["bold"], is_bold=True)
        elif found["italic"]:
            yield Part(found["italic"], italic=True, bold=is_bold)
        else:
            yield Part(found["label"].strip("`"), bold=is_bold, href=found["href"])
        at = found.end()
    if at < len(text):
        yield Part(text[at:], bold=is_bold)


def text_parts(text: str) -> list[Part]:
    """
    A line of the changelog's Markdown (code, bold, italic and https links) as parts; anything else stays text.
    """
    return list(_marked_parts(text, is_bold=False))


def _change(lines: list[str]) -> Change:
    """
    A bullet's lines as a change: the first its headline, the others its points.
    """
    headline, *points = lines
    pulls: list[PullRequest] = []
    ending = _PULLS.search(headline)
    if ending:
        pulls = [PullRequest(link["label"], link["href"]) for link in _LINK.finditer(ending["links"])]
        headline = headline[:ending.start()]
    marked = _EMOJI.match(headline)
    emoji = marked["emoji"] if marked else ""
    words = headline[marked.end():] if marked else headline
    return Change(SERVICE_BY_EMOJI.get(emoji, ""), text_parts(words), [text_parts(point) for point in points], pulls)


def _bullets(lines: list[str]) -> list[list[str]]:
    """
    A group's lines as its bullets, each its headline then its points, with wrapped lines joined back together.
    """
    bullets: list[list[str]] = []
    for line in lines:
        words = line.strip()
        if line.startswith("- "):
            bullets.append([words[2:]])
        elif not bullets or not words:
            continue
        elif line.startswith("  - "):
            bullets[-1].append(words[2:])
        else:
            bullets[-1][-1] += f" {words}"
    return bullets


def read_changelog(text: str) -> list[Release]:
    """
    The changelog's releases in its order, newest first, without the ones that hold no change.
    """
    releases: list[Release] = []
    lines_of_group: list[tuple[Group, list[str]]] = []
    for line in text.splitlines():
        release = _RELEASE.match(line)
        group = _GROUP.match(line)
        if release:
            is_released = release["date"] is not None
            releases.append(Release(release["version"] if is_released else "", release["date"] or ""))
        elif group and releases:
            releases[-1].groups.append(Group(group["title"]))
            lines_of_group.append((releases[-1].groups[-1], []))
        elif lines_of_group and not _LINK_TARGET.match(line):
            lines_of_group[-1][1].append(line)
    for group, lines in lines_of_group:
        group.changes = [_change(bullet) for bullet in _bullets(lines)]
    return [release for release in releases if any(group.changes for group in release.groups)]


@lru_cache(maxsize=1)
def releases() -> tuple[Release, ...]:
    """
    Every release this copy of aws-analyzer knows of, read once; none when it was copied without its changelog.
    """
    for path in (INSTALLED_CHANGELOG, CHECKOUT_CHANGELOG):
        if path.is_file():
            return tuple(read_changelog(path.read_text(encoding="utf-8")))
    return ()


def whats_new(known: Iterable[Release], *, version: str, since: str = "", count: int = RELEASES_SHOWN) -> WhatsNew:
    """
    The newest `count` releases, and past them every one newer than `since`, however many that is.
    """
    known = list(known)
    since_key = version_key(since)
    is_older = bool(since_key) and since_key < version_key(version)
    shown = [ShownRelease(each.version, each.date, each.groups,
                          is_new=is_older and (not each.version or version_key(each.version) > since_key))
             for each in known]
    new = sum(each.is_new for each in shown)
    kept = shown[:max(count, new, 1)]
    return WhatsNew(version, since if is_older else "", kept, earlier=len(shown) - len(kept))


def add_whats_new_route(app: FastAPI, check_token: Callable[..., None]) -> None:
    """
    GET /api/whats-new[?since=<version>][&count=<releases>]: the releases as WhatsNew.
    """

    @app.get("/api/whats-new", dependencies=[Depends(check_token)])
    def news(since: str = "", count: int = RELEASES_SHOWN) -> dict[str, Any]:
        return asdict(whats_new(releases(), version=__version__, since=since, count=count))
