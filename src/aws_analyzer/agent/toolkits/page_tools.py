"""
The Pages toolkit: show_page, which puts a page the model designs (any HTML, CSS and JavaScript) under its answer,
for when a picture of the answer helps the user understand it more than markdown does: how a request flows, an
incident's timeline, where the cost goes, a side-by-side comparison. It reads nothing from AWS; the page holds what
the other tools returned. The web page (aws-analyzer serve) shows it in a sandboxed frame (pages.py says what the
page can and can't do); a notebook names it and says where to see it.
"""

from __future__ import annotations

from typing import Any, Callable

import boto3

from ..._kit.fmt import _plural, human_size
from ..budget import Budget, _Refused
from ..pages import PAGE_CDNS, PAGE_DESIGN, AgentPage, page_of
from .base import Toolkit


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
- show_page(title, html) puts a page you design under your answer: a whole HTML document, with any CSS and
  JavaScript you like. Use it when the user asks to see, visualize, explain or understand something, or when a picture
  says it better than text: how a request or event flows through their services, an incident's timeline, where the
  time or the money goes, a comparison, an architecture, a step-by-step walkthrough. Don't use it for a short factual
  answer. At most {budget.pages} per answer.
- A page is there to help the user decide what to do, not to show off data: design it to be understood at a glance,
  by someone who isn't an AWS expert, with every term explained in plain words. Interaction (tabs, hover details, a
  step-through) is welcome when it helps understanding.
{PAGE_DESIGN}
- Put the data in the page itself: every number, name and line in it comes from what your tools returned, never
  invented. The page can't fetch anything (no fetch, no XHR, no images from the web), but it can load libraries
  (D3, Chart.js, Mermaid...) with <script src> from {cdns}; give a chart library the page's colours
  (getComputedStyle(document.documentElement).getPropertyValue('--aa-chart-1')), and no CSS framework, which would
  undo the shared look.
- Your answer's text still answers the question in a few sentences and names the page by its title; don't repeat
  the page's content in it, and don't paste the HTML into the text."""

    def tools(self) -> list[Callable[..., dict[str, Any]]]:
        return [self.show_page]

    def show_page(self, title: str, html: str) -> dict[str, Any]:
        """
        Shows the user a page you designed, under your answer: html is a whole HTML document (CSS and JavaScript
        inline, libraries from a CDN), title what the page shows ("How an order reaches orders-etl, and where it
        fails"). Showing a page with the same title again replaces it.
        """
        page = page_of(title, html)
        count = self._add_page(page)
        return {"shown": page.title, "size": human_size(page.size), "pages_in_answer": count,
                "note": "It's shown under your answer's text: refer to it by its title, and don't repeat it.",
                "_summary": f"{page.title} ({human_size(page.size)})"}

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
