"""
The Pages toolkit: show_page, which puts a page beside the answer, made of pieces the model fills with data
(page_kit/) or, when none fits, HTML of its own, for when a picture of the answer helps the user understand it more than markdown does: how a request flows, an
incident's timeline, where the cost goes, a side-by-side comparison. It reads nothing from AWS; the page holds what
the other tools returned. The web page (aws-analyzer serve) shows it in a sandboxed frame (pages.py says what the
page can and can't do); a notebook names it and says where to see it.
"""

from __future__ import annotations

import json
from typing import Any, Callable

import boto3

from ..._kit.fmt import _plural, human_size
from ..answers import AgentAnswer
from ..budget import Budget, _Refused
from ..grounding import unsaid_in
from ..page_kit import PIECES, PIECES_GUIDE, pieces_words
from ..pages import PAGE_CDNS, PAGE_DESIGN, AgentPage, page_of, pieces_page
from ..results import without_secrets
from .base import Toolkit

MOST_UNSAID = 12
PAGE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {"type": "string", "description": "What the page shows, in a few words."},
        "pieces": {"type": "array", "description": "The page's pieces, top to bottom.", "items": {
            "type": "object", "properties": {"piece": {"type": "string", "enum": list(PIECES)}},
            "required": ["piece"], "additionalProperties": True}},
        "html": {"type": "string", "description": "A whole HTML document instead of pieces, only when none fits."},
    },
    "required": ["title"],
}


def _as_pieces(pieces: Any) -> Any:
    """
    The pieces as a list, also when the model sent them as JSON text. ValueError when that isn't JSON.
    """
    if not isinstance(pieces, str) or not pieces.strip():
        return pieces or []
    try:
        return json.loads(pieces)
    except json.JSONDecodeError as error:
        raise ValueError(f"pieces isn't valid JSON ({error}): send a list of objects") from None


class PageToolkit(Toolkit):
    """
    show_page, added to every agent unless AgentAnalyzer(pages=False). No analyzer and no AWS reads.
    """

    name = "pages"
    title = "Pages"
    reads = {"show_page": ()}
    view = "AgentView"

    def make_analyzer(self, session: Any) -> None:
        return None

    @property
    def region(self) -> str:
        """
        The agent's session's region: a page has none of its own.
        """
        session = getattr(self.agent, "session", None) or boto3.session.Session()
        return session.region_name or ""

    @property
    def client(self) -> None:
        return None

    def regions(self, which: Any = None) -> list[str]:
        return [self.region]

    @property
    def privacy(self) -> str:  # type: ignore[override]
        return ("Pages the agent writes are shown in a sandboxed frame that can't reach this app, your AWS account or "
                "the network, apart from loading libraries from public CDNs.")

    def instructions(self, budget: Budget) -> str:
        cdns = ", ".join(PAGE_CDNS)
        return f"""\
Pages
- show_page(title, pieces) makes a page beside your answer, an artifact the user can keep and share, from pieces you
  fill with data; they're drawn for you, designed. Use it when the user asks for a page, a report or an artifact, asks to
  see, visualize, explain or understand something, or when a picture says it better than text. Not for a short factual
  answer. One page per answer unless they ask for more; at most {budget.pages}.
- It's there to help the user decide what to do: tell one story, understood at a glance by someone who isn't an AWS
  expert. Lead with the finding, then the picture that proves it, the causes or how it works, and what to do. Four to
  seven pieces is usually right. Don't say the same thing twice.
{PIECES_GUIDE}
- Every number, name and line in it comes from what your tools returned, never invented. The result lists what it
  couldn't find there: correct it or take it out, and show the page again with the same title.
- show_page(title, html=...) takes a whole HTML document instead, for something the pieces can't tell at all (an
  architecture drawn your way, a simulation). It can't fetch anything (no fetch, no XHR, no images from the web), but
  it can load libraries (D3, Chart.js, Mermaid...) with <script src> from {cdns}, never a CSS framework.
{PAGE_DESIGN}
- Your answer's text still answers the question in a few sentences and names the page by its title; don't repeat
  the page's content in it, and don't paste HTML into the text."""

    def tools(self) -> list[Callable[..., dict[str, Any]]]:
        return [self.show_page]

    def show_page(self, title: str, pieces: Any = None, html: str = "") -> dict[str, Any]:
        """
        Shows the user a page beside your answer: title says what it shows ("Why orders-etl is failing"), pieces is the
        list of pieces it's made of, top to bottom, or html a whole HTML document of your own. Showing a page with the
        same title again replaces it. The result lists what in the pieces no tool returned.
        """
        shown = without_secrets(_as_pieces(pieces))
        page = pieces_page(title, shown) if shown else page_of(title, html)
        count = self._add_page(page)
        out = {"shown": page.title, "size": human_size(page.size), "pages_in_answer": count,
               "note": "It's shown beside your answer's text: refer to it by its title, and don't repeat it.",
               "_summary": f"{page.title} ({_plural(len(shown), 'piece') if shown else human_size(page.size)})"}
        unsaid = self._unsaid(pieces_words(shown)) if shown else []
        if unsaid:
            out["not_in_your_results"] = unsaid[:MOST_UNSAID]
        return out

    show_page.mcp_schema = PAGE_SCHEMA  # type: ignore[attr-defined]

    def _unsaid(self, text: str) -> list[str]:
        """
        The names, IDs and numbers in `text` that no tool of the conversation returned.
        """
        agent = self.agent
        run = agent._run if agent is not None else None
        if agent is None or run is None:
            return []
        with run.lock:
            calls = list(run.calls)
        now = AgentAnswer(question=run.asked, calls=calls, thread=agent.thread)
        return unsaid_in(now, [answer for answer in agent.history if answer.thread == agent.thread])(text)

    def _add_page(self, page: AgentPage) -> int:
        """
        Adds `page` to the question's answer, in place of an earlier page of the same title, and returns how many the
        answer has. _Refused when the answer already has the budget's pages.
        """
        run = self.agent._run if self.agent is not None else None
        if run is None:
            return 1
        limit = self.budget.pages
        with run.lock:
            earlier = [i for i, shown in enumerate(run.pages) if shown.title == page.title]
            if earlier:
                page.id = run.pages[earlier[0]].id
                run.pages[earlier[0]] = page
                return len(run.pages)
            if len(run.pages) >= limit:
                raise _Refused("pages", f"The answer already has {_plural(limit, 'page')}, as many as the budget allows: "
                                        "answer with those, or show one again with its title to replace it.")
            run.pages.append(page)
            return len(run.pages)
