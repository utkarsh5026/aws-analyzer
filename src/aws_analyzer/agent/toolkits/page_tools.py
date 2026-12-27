"""
The Pages toolkit: show_page, which puts a page beside the answer, made of pieces the model fills with data
(page_kit/) or, when none fits, HTML of its own, for when a picture of the answer helps the user understand it more
than markdown does (how a request flows, an incident's timeline, where the cost goes), and change_page, which makes a
new version of one with some of its pieces changed (page_changes.py). It reads nothing from AWS; the page holds what
the other tools returned. The web page (aws-analyzer serve) shows it in a sandboxed frame (pages.py says what the
page can and can't do); a notebook names it and says where to see it.
"""

from __future__ import annotations

import json
from typing import Any, Callable

import boto3

from ..._kit.fmt import _plural, human_size
from ..answers import AgentAnswer, ToolCall
from ..budget import Budget, _Refused
from ..grounding import unsaid_in
from ..page_changes import apply_changes, next_version, outline, page_named, series_of
from ..page_kit import PIECES, PIECES_GUIDE, pieces_words
from ..page_sources import read_lines, with_code
from ..page_styles import STYLE_KEYS, STYLES_GUIDE, style_named
from ..pages import PAGE_CDNS, PAGE_DESIGN, AgentPage, page_of, pieces_page
from ..results import without_secrets
from .base import Toolkit

MOST_UNSAID = 12
LAMBDA_ROWS = """
- function_errors' over_time is what columns takes: start, step_minutes, failed (values) and calls (of); each cause's
  own over_time is a lane {name, values}. Copy them."""
STYLE_SCHEMA = {"type": "string", "enum": list(STYLE_KEYS),
                "description": "How it looks, when the user says or implies which; leave it out otherwise."}
PAGE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {"type": "string", "description": "What the page shows, in a few words."},
        "pieces": {"type": "array", "description": "The page's pieces, top to bottom.", "items": {
            "type": "object", "properties": {"piece": {"type": "string", "enum": list(PIECES)}},
            "required": ["piece"], "additionalProperties": True}},
        "style": STYLE_SCHEMA,
        "html": {"type": "string", "description": "A whole HTML document instead of pieces, only when none fits."},
    },
    "required": ["title"],
}
CHANGE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "page": {"type": "string", "description": "The page's title."},
        "what": {"type": "string", "description": "What this version changes, in a few words: 'Shorter causes'."},
        "changes": {"type": "array", "description": "The pieces that change; the others stay as they are.", "items": {
            "type": "object", "properties": {
                "at": {"type": "integer", "description": "The number of the piece to replace or remove, from 1."},
                "after": {"type": "integer", "description": "Adds a piece under this one (0: at the top)."},
                "with": {"type": "object", "description": "The whole piece, as show_page takes it.",
                         "properties": {"piece": {"type": "string", "enum": list(PIECES)}}, "required": ["piece"],
                         "additionalProperties": True},
                "remove": {"type": "boolean", "description": "Takes the piece at `at` out."}}}},
        "title": {"type": "string", "description": "A new title, when the change calls for one."},
        "style": STYLE_SCHEMA,
        "html": {"type": "string", "description": "The whole new document, for a page made with html=."},
        "version": {"type": "integer", "description": "The version to start from; the newest when left out."},
    },
    "required": ["page", "what"],
}


def _as_list(items: Any, name: str) -> Any:
    """
    A list the model sent, also when it sent it as JSON text. ValueError when that isn't JSON.
    """
    if not isinstance(items, str) or not items.strip():
        return items or []
    try:
        return json.loads(items)
    except json.JSONDecodeError as error:
        raise ValueError(f"{name} isn't valid JSON ({error}): send a list of objects") from None


class PageToolkit(Toolkit):
    """
    show_page and change_page, added to every agent unless AgentAnalyzer(pages=False). No analyzer and no AWS reads.
    """

    name = "pages"
    title = "Pages"
    reads = {"show_page": (), "change_page": ()}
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
{PIECES_GUIDE}{self._lambda_rows()}
- Every number, name and line in it comes from what your tools returned, never invented. The result lists what it
  couldn't find there: correct it or take it out, and show the page again with the same title.
- To change a page you've shown, call change_page(page, what, changes): it makes a new version with the pieces you send
  and keeps the rest as they are, and the user can go back to any version. Never show_page the whole page again for it.
- style is how a page of pieces looks: {STYLES_GUIDE}. Leave it out unless they ask for one or say what the page is
  for ("to print", "for Monday's meeting"); the user can switch it themselves. To restyle a page you've shown, call
  change_page(page, what, style=...) with no changes: every piece stays as it is.
- show_page(title, html=...) takes a whole HTML document instead, for something the pieces can't tell at all (an
  architecture drawn your way, a simulation). It can't fetch anything (no fetch, no XHR, no images from the web), but
  it can load libraries (D3, Chart.js, Mermaid...) with <script src> from {cdns}, never a CSS framework.
{PAGE_DESIGN}
- Your answer's text still answers the question in a few sentences and names the page by its title; don't repeat
  the page's content in it, and don't paste HTML into the text."""

    def _lambda_rows(self) -> str:
        """
        Where a columns piece's numbers are in the Lambda tools' results, for an agent that has them.
        """
        return LAMBDA_ROWS if self.peer("lambda") is not None else ""

    def tools(self) -> list[Callable[..., dict[str, Any]]]:
        return [self.show_page, self.change_page]

    def show_page(self, title: str, pieces: Any = None, html: str = "", style: str = "") -> dict[str, Any]:
        """
        Shows the user a page beside your answer: title says what it shows ("Why orders-etl is failing"), pieces is the
        list of pieces it's made of, top to bottom, or html a whole HTML document of your own; style is how it looks, when
        the user says which. The same title again makes a new version of that page. The result lists what in the pieces no tool returned.
        """
        shown = with_code(without_secrets(_as_list(pieces, "pieces")), read_lines(self._calls()))
        page = pieces_page(title, shown) if shown else page_of(title, html)
        self._add_page(page, page_named(self._pages(), page.title), what="Made again", style=style)
        return self._told(page, shown)

    show_page.mcp_schema = PAGE_SCHEMA  # type: ignore[attr-defined]

    def change_page(  # noqa: PLR0913
        self, page: str, what: str, changes: Any = None, title: str = "", html: str = "", version: int = 0,
        style: str = "",
    ) -> dict[str, Any]:
        """
        Changes a page you've shown and keeps the version before it: page is its title, what says what changes in a few
        words ("Shorter causes"), and changes lists the pieces that do: {"at": 2, "with": {...}} replaces piece 2,
        {"after": 2, "with": {...}} adds one under it, {"at": 2, "remove": true} takes it out. Numbers count the pieces
        as they are now, from 1. style draws it all in another style, with or without changes. Everything you
        don't send stays exactly as it is. The result lists the pieces as they now are, and what in the new ones no tool
        returned.
        """
        base = self._page_to_change(page, version)
        edits = without_secrets(_as_list(changes, "changes"))
        if base.pieces and not html:
            pieces, first = apply_changes(base.pieces, edits) if edits or not style else (base.pieces, 0)
            pieces = with_code(pieces, read_lines(self._calls()), kept=base.pieces)
            made = pieces_page(title or base.title, pieces)
            new = [edit["with"] for edit in edits if isinstance(edit.get("with"), dict)]
        elif html:
            made, first, new = page_of(title or base.title, without_secrets(html)), 0, []
        else:
            raise ValueError("That page is HTML of your own, with no pieces: send the whole new document in html=")
        self._add_page(made, base, what=what, changed=first, style=style)
        return self._told(made, new)

    change_page.mcp_schema = CHANGE_SCHEMA  # type: ignore[attr-defined]

    def _told(self, page: AgentPage, new: list[dict[str, Any]]) -> dict[str, Any]:
        """
        What the model is told of a page that's shown: its version, its pieces by number, and what in the `new` ones no
        tool returned.
        """
        size = _plural(len(page.pieces), "piece") if page.pieces else human_size(page.size)
        version = f", version {page.version}" if page.version > 1 else ""
        out = {"shown": page.title, "version": page.version, "size": human_size(page.size),
               "note": "It's shown beside your answer's text: refer to it by its title, and don't repeat it.",
               "_summary": f"{page.title} ({size}{version})"}
        if page.pieces:
            out["pieces"] = outline(page.pieces)
        unsaid = self._unsaid(pieces_words(new)) if new else []
        if unsaid:
            out["not_in_your_results"] = unsaid[:MOST_UNSAID]
        return out

    def _pages(self) -> list[AgentPage]:
        """
        The conversation's pages, oldest first: the earlier answers', then this question's.
        """
        agent = self.agent
        run = agent._run if agent is not None else None
        if agent is None or run is None:
            return []
        with run.lock:
            now = list(run.pages)
        return [page for answer in agent.history if answer.thread == agent.thread for page in answer.pages] + now

    def _calls(self) -> list[ToolCall]:
        """
        The conversation's tool calls, oldest first.
        """
        agent = self.agent
        run = agent._run if agent is not None else None
        if agent is None or run is None:
            return []
        with run.lock:
            now = list(run.calls)
        return [call for answer in agent.history if answer.thread == agent.thread for call in answer.calls] + now

    def _page_to_change(self, title: str, version: int) -> AgentPage:
        """
        The page change_page names: this question's version of it when it has made one (a second change goes on from the
        first), else the version asked for. ValueError naming the pages there are.
        """
        pages = self._pages()
        found = page_named(pages, title, version)
        if found is None:
            there = "; ".join(sorted({f"{page.title} (versions 1 to {series_of(pages, page)[-1].version})"
                                      for page in pages}))
            raise ValueError(f"There's no such page. The conversation has: {there or 'none, so make one with show_page'}")
        run = self.agent._run if self.agent is not None else None
        made = [] if run is None else [page for page in run.pages if page.series == found.series]
        return made[-1] if made else found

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

    def _add_page(self, page: AgentPage, base: AgentPage | None, *, what: str, changed: int = 0,
                  style: str = "") -> None:
        """
        Adds `page` to the question's answer, as the next version of `base` when it's made from one; a page this
        question already made stays one version, replaced. `style` is the one the agent chose for it. _Refused when the answer has the budget's pages.
        """
        chosen = style_named(style)
        if style and not chosen:
            raise ValueError(f"There's no style {style!r}: it's one of {', '.join(STYLE_KEYS)}")
        self._place_page(page, base, what=what, changed=changed)
        if chosen:
            page.style, page.styled = chosen, page.version

    def _place_page(self, page: AgentPage, base: AgentPage | None, *, what: str, changed: int) -> None:
        """
        Puts `page` among the answer's, numbered: _add_page() says how.
        """
        run = self.agent._run if self.agent is not None else None
        if run is None:
            return
        earlier_pages = self._pages()
        limit = self.budget.pages
        with run.lock:
            mine = next((i for i, shown in enumerate(run.pages) if base is not None and shown.series == base.series),
                        None)
            if mine is not None:
                before = run.pages[mine]
                page.id, page.series, page.version, page.what = before.id, before.series, before.version, before.what
                page.changed = changed or min(before.changed, len(page.pieces))
                page.style, page.styled = before.style, before.styled
                run.pages[mine] = page
                return
            if len(run.pages) >= limit:
                raise _Refused("pages", f"The answer already has {_plural(limit, 'page')}, as many as the budget allows: "
                                        "answer with those, or show one again with its title to replace it.")
            run.pages.append(page if base is None else next_version(page, base, earlier_pages, what=what,
                                                                    changed=changed))
