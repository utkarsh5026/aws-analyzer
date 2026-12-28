"""
Errands: what the page's user started and may walk away from, a Lambda call, a Step Functions execution, a question to
the agent, a copy in S3. Each is under way in the notification centre from the moment it starts, and becomes a
notification when it ends, whatever page is open by then. Work that stops when its page is left (a whole table read, a
folder's listing) is no errand.

Most errands are jobs (server/jobs.py): the job carries its Errand, whoever runs it sets its Outcome, and the ErrandDesk
the board was given hears it start and end. An execution or a sync isn't a job of ours, so follower.py asks how it stands.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING

from ..._kit.fmt import _duration, _utcnow
from ..._kit.text import _clip
from .center import BAD_NEWS, GOOD_NEWS, Notification, NotificationCenter, UnderWay

if TYPE_CHECKING:
    from ..jobs import Job

INVOKE = "invoke"
EXECUTION = "execution"
AGENT = "agent"
CHAT = "chat"
COPY = "copy"
UPLOAD = "upload"

MORE_MOST = 300
QUESTION_CHARS = 70
_MARKDOWN_MARKS = re.compile(r"^[ \t]*(?:#{1,6}|[-*+]|\d+\.|>)[ \t]+|\*\*|`+", re.MULTILINE)
_CITED = re.compile(r"\s*\[\d+(?:,\s*\d+)*\]")


@dataclass(frozen=True)
class Errand:
    """
    What was started: where the news of it is from (`source`: INVOKE, EXECUTION ...), its service, what it is in a few
    words ("Call to orders-etl"), the page to go back to, and what it's about as a watched thing's ID names it
    ('function|orders-etl'; '' for nothing in particular).
    """

    source: str
    service: str
    title: str
    href: str
    thing: str = ""


@dataclass(frozen=True)
class Outcome:
    """
    How an errand ended: whether it went well, the sentence that says so, what's behind it, and, when another page than
    the errand's shows it better, that page and what its link says.
    """

    is_bad: bool
    title: str
    more: str = ""
    href: str = ""
    action: str = "Open it"


def quoted(question: str) -> str:
    """
    A question as a title has it: on one line, cut short, in quotes.
    """
    return f'"{_clip(" ".join(question.split()), QUESTION_CHARS)}"'


def first_words(markdown: str) -> str:
    """
    An answer's first paragraph, without the marks its headings, lists, emphasis, code and citations are written with.
    """
    paragraph = markdown.strip().split("\n\n", 1)[0]
    return " ".join(_CITED.sub("", _MARKDOWN_MARKS.sub("", paragraph)).split())


def errand_id(source: str, name: str) -> str:
    """
    The ID an errand has in the centre, the same while it's under way and once it's a notification.
    """
    return f"{source}|{name}"


def ended_notification(notification_id: str, errand: Errand, outcome: Outcome) -> Notification:
    """
    What the centre keeps of an errand that ended.
    """
    return Notification(id=notification_id, source=errand.source, service=errand.service,
                        tone=BAD_NEWS if outcome.is_bad else GOOD_NEWS, title=outcome.title,
                        more=_clip(outcome.more, MORE_MOST), href=outcome.href or errand.href, at=_utcnow(),
                        action=outcome.action, thing=errand.thing)


def _last_warning(job: Job) -> str:
    notes = [event.data for event in job.events_after(0) if event.kind == "note"]
    return next((note["text"] for note in reversed(notes) if note.get("level") == "warn"), "")


def _plain_outcome(job: Job, errand: Errand) -> Outcome:
    """
    How a job ended when whoever ran it didn't say: by its state, with the last warning it gave.
    """
    if job.state == "failed":
        return Outcome(True, f"{errand.title} stopped with an error", _last_warning(job), action="See why")
    return Outcome(False, f"{errand.title} is done", f"Took {_duration(job.seconds)}")


class ErrandDesk:
    """
    Tells the notification centre about the jobs that are errands. One the user stopped, which has no Outcome,
    is no news.
    """

    def __init__(self, center: Callable[[], NotificationCenter]) -> None:
        self._center = center

    def started(self, job: Job) -> None:
        errand = job.errand
        if errand is None:
            return
        self._center().begin(UnderWay(id=errand_id(errand.source, job.id), source=errand.source,
                                      service=errand.service, title=errand.title, href=errand.href, at=_utcnow()))

    def ended(self, job: Job) -> None:
        errand = job.errand
        if errand is None:
            return
        news_id = errand_id(errand.source, job.id)
        if job.state == "stopped" and job.outcome is None:
            self._center().end(news_id)
            return
        outcome = job.outcome or _plain_outcome(job, errand)
        self._center().end(news_id, ended_notification(news_id, errand, outcome))
