"""
The agent's sessions in a browser tab: several conversations at once, each with an agent of its own
(agent/sessions/), all in one list the page asks for again while any is at work.

- GET /api/agent/sessions: every session (`SessionLine`: its state, what it's doing now or how its last answer begins,
  its time and cost), the one that changed last first, with what today's questions cost and the limits.
- POST /api/agent/sessions: a question that starts a session (or a command, '/slow', with the page's service and the
  thing it has open as `service` and `target`), what the page shows as `focus`, and the page's own name for what it's
  about (`about`, so the Ask drawer finds the session about a function again): the session, and the question's job.
- POST /api/agent/investigations: an investigation of what a page shows wrong (agent_cases.py), a session of its own.
- GET /api/agent/sessions/<id>: one session, its answers as the page draws them (agent_chat.turn_json), the model it
  answers with, and the job of the question at work, if any. PATCH renames it, DELETE forgets it, stopping it first.
- POST /api/agent/sessions/<id>/ask, /resume ({"choice": "go" | "smaller" | "skip"}, on a big read) and /stop.
- POST /api/agent/sessions/<id>/change ({"page", "piece", "words"}): changes a page one of its answers made, or one
  part of it (0 for the whole page): a question like any other, whose answer has the page's next version.
- POST /api/agent/limits: what a day's questions may cost, in USD.
- GET /api/agent/pages/<id>[?download=1][?change=1][?style=][?accent=]: a page the agent designed for an answer (show_page), with
  agent/pages.py's PAGE_POLICY as its Content-Security-Policy: sandboxed, so it can't reach this app, the token or
  the network. The page draws it in an <iframe>, which can't add a header, so this takes the page's cookie (never a
  ?token=, which the page's own scripts could read from its address).
- GET /api/agent/files/<id>: a file the agent made (save_file), always as a download, with the page's cookie: a link
  can't add a header either.

A question is a Job (jobs.py), so it's followed, stopped and told in the notification centre like any other. Its events
are 'state' (it waits for a turn, or has started), 'step' (what the agent does as it does it), 'turn' (the answer),
'note' and 'done'. It runs on the board's threads, not the jobs': a question may take minutes, and a few would keep
every other page waiting. Nothing here writes to AWS: the agents only call read-only tools, each behind its own guard.
"""

from __future__ import annotations

import math
import threading
from dataclasses import asdict, dataclass
from typing import Any, Callable
from urllib.parse import quote

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from pydantic import BaseModel

from .agent_chat import (AGENT_PAGE, SERVICE, AgentChats, CantAsk, FocusRequest, _model_json, _or_refused, page_focus,
                         step_json, turn_json)
from .agent_cases import add_case_routes, case_outcome
from .jobs import DONE, FAILED, STOPPED, Job
from .notifications.errands import AGENT, Errand, Outcome, first_words, quoted

_CHOICES = ("go", "smaller", "skip")
_GONE = 404
GIST_CHARACTERS = 160
ABOUT_MOST = 600


@dataclass(frozen=True)
class SessionLine:
    """
    A session as the list shows it. `more` is what goes under its title: what the agent is doing, what it waits for,
    why it failed, or how its last answer begins. `ahead` is how many questions start before a queued one, `job` the
    question at work ('' for none) and `seconds` how long it has been at it, else how long the last one took. `cost` is
    None when its model's price isn't known. `helpers` is how many helper agents it has at work.
    """

    id: str
    title: str
    about: str
    state: str
    more: str
    questions: int
    ahead: int
    job: str
    seconds: float
    cost: float | None
    updated: str
    helpers: int = 0


def session_address(session_id: str) -> str:
    """
    A session's page.
    """
    return f"{AGENT_PAGE}/{quote(session_id)}"


def answer_outcome(answer: Any, page: str = "") -> Outcome:
    """
    How a question to the agent ended, as its notification says it: it waits for a choice, it couldn't answer, or how
    its answer begins. An investigation opens the `page` it was asked from.
    """
    asked = quoted(answer.question)
    if answer.waiting:
        return Outcome(True, f"The agent needs your choice on {asked}", "It wants to read a lot: Go, Smaller or Skip.",
                       action="Choose")
    if answer.error:
        return Outcome(True, f"The agent couldn't answer {asked}", answer.error, action="See why")
    if answer.case is not None:
        return case_outcome(answer.case, asked, page)
    return Outcome(False, f"The agent answered {asked}", first_words(answer.text), action="Read it")


def _asked_about(agent: Any, focus: Any) -> Any:
    """
    The agent ready for what a question is about: one about lines picked in the code editor can suggest a change to them.
    """
    from ..agent.toolkits.code_tools import for_code, is_about_code

    return for_code(agent) if is_about_code(focus) else agent


THINKING = "Thinking over what it found"


def doing_words(step: Any) -> str:
    """
    What a step says the agent is doing now, in a few words: the call it runs, or its plan's current step. '' when the
    step says nothing of the kind (a call that ended, its words between calls, a helper starting:
    the line counts those).
    """
    from ..agent.window.chat import _tool_words

    if step.kind == "tool" and step.call is not None and not step.call.is_investigation:
        words = _tool_words(step.call, running=True)
        return words[:1].upper() + words[1:]
    if step.kind == "plan":
        return next((each.text for each in step.plan if each.status == "in_progress"), "")
    return ""


def _session_cost(answers: list[Any]) -> float | None:
    if any(answer.cost is None for answer in answers):
        return None
    return round(sum(answer.cost + answer.aws_cost for answer in answers), 6)


def _under_title(session: Any, answers: list[Any]) -> str:
    """
    What a session's line says under its title (see SessionLine.more).
    """
    from .._kit.text import _clip

    if session.turn is not None:
        return session.doing
    if session.problem:
        return _clip(session.problem, GIST_CHARACTERS)
    if not answers:
        return ""
    last = answers[-1]
    if last.waiting:
        return _clip(last.waiting[0].waiting.what, GIST_CHARACTERS)
    return _clip(last.error or first_words(last.text), GIST_CHARACTERS)


class _JobTurn:
    """
    Follows one question for the page (a TurnListener): its job, kept once the question is taken, gets what happens as
    events, and ends with it.
    """

    def __init__(self, jobs: Any, job: Job, session: Any, page: str = ""):
        self.jobs = jobs
        self.job = job
        self.session = session
        self.page = page
        self.running: set[int] = set()
        self.helping: set[int] = set()

    def accepted(self, turn: Any) -> None:
        self.jobs.keep(self.job)
        self.job.add("state", {"state": str(turn.state)})

    def started(self, turn: Any) -> None:
        self.job.add("state", {"state": str(turn.state)})

    def step(self, step: Any) -> None:
        """
        What the agent's on_step is told, from whichever thread it happens on.
        """
        if step.kind == "tool":
            self.running.add(id(step.call))
            if step.call.is_investigation:
                self.helping.add(id(step.call))
        if step.kind == "tool_done":
            self.running.discard(id(step.call))
            self.helping.discard(id(step.call))
            self.session.doing = self.session.doing if self.running else THINKING
        self.session.doing = doing_words(step) or self.session.doing
        self.job.add("step", step_json(step))

    def ended(self, turn: Any) -> None:
        """
        Sends the answer, or why there's none, and ends the job: 'done' always comes, or the page would wait for ever.
        """
        state = STOPPED if turn.stop.is_set() else (FAILED if turn.state == FAILED else DONE)
        try:
            if turn.answer is not None:
                self.job.add("turn", {"turn": turn_json(self.session.view, turn.answer, len(self.session.answers))})
                if state != STOPPED:
                    self.job.outcome = answer_outcome(turn.answer, self.page)
            elif turn.problem:
                self.job.add("note", {"text": turn.problem, "level": "warn"})
        finally:
            self.job.finish(state)


class AgentSessions:
    """
    What the page asks of the sessions, over a SessionBoard whose sessions answer as `chats`' agent is set up to.
    """

    def __init__(self, runner: Any, chats: AgentChats):
        self.runner = runner
        self.chats = chats
        self._board: Any = None
        self._making = threading.Lock()

    @property
    def board(self) -> Any:
        """
        The SessionBoard, made when first needed: the agent's packages are loaded then, not with the server.
        """
        with self._making:
            if self._board is None:
                from ..agent.sessions import SessionBoard

                self._board = SessionBoard(self.chats.view_beside)
            return self._board

    def line(self, session: Any) -> SessionLine:
        """
        A session as the list shows it.
        """
        answers, turn = session.answers, session.turn
        job = turn.listener.job if turn is not None else None
        seconds = job.summary()["seconds"] if job is not None else (answers[-1].seconds if answers else 0.0)
        return SessionLine(
            id=session.id, title=session.title, about=session.about, state=str(session.state),
            more=_under_title(session, answers), questions=len(answers), ahead=self.board.ahead_of(session),
            job=job.id if job is not None else "", seconds=round(seconds, 2), cost=_session_cost(answers),
            updated=session.updated_at.isoformat(),
            helpers=len(turn.listener.helping) if turn is not None else 0)

    def all(self) -> dict[str, Any]:
        """
        Every session, and the day's spending (None before the first session: every page asks this, and one that never
        opens the agent shouldn't load its packages).
        """
        if self._board is None:
            return {"sessions": [], "day": None}
        return {"sessions": [asdict(self.line(session)) for session in self.board.all()], "day": self.day()}

    def day(self) -> dict[str, Any]:
        """
        What today's questions cost, and the limits.
        """
        spent, limits = self.board.spent, self.board.limits
        return {"usd": round(spent.usd, 6), "usd_limit": limits.usd_per_day, "unpriced_tokens": spent.unpriced_tokens,
                "tokens_limit": limits.tokens_per_day, "at_once": limits.at_once}

    def one(self, session_id: str) -> dict[str, Any]:
        """
        A session as its page opens it.
        """
        session = self.board.get(session_id)
        turn = session.turn
        view = session.view or self.chats.view
        return {"session": asdict(self.line(session)), "model": _model_json(view.core),
                "turns": [turn_json(view, answer, number) for number, answer in enumerate(session.answers, 1)],
                "busy": turn.listener.job.summary() if turn is not None else None,
                "unanswered": session.unanswered, "problem": session.problem}

    def start(self, question: str, *, about: str = "", **asked: Any) -> dict[str, Any]:
        """
        Starts a session with a question.
        """
        text = self.chats.checked_question(question)
        return self._ask(self.board.new_session(text, about=about[:ABOUT_MOST]), text, **asked)

    def ask(self, session_id: str, question: str, **asked: Any) -> dict[str, Any]:
        """
        Asks a session something more.
        """
        return self._ask(self.board.get(session_id), self.chats.checked_question(question), **asked)

    def _ask(self, session: Any, text: str, *, service: str = "", target: str = "", focus: Any = None) -> dict[str, Any]:
        scope = self.chats.checked_command(text, service, target)
        return self._submit(session, text, lambda view, stop, on_step: _asked_about(view.core, focus).ask(
            text, stop=stop, on_step=on_step, focus=focus, **scope))

    def change(self, session_id: str, page_id: str, piece: int, words: str) -> dict[str, Any]:
        """
        Asks a session to change a page of its own: one piece of it, or all of it (0).
        """
        from ..agent.page_changes import PageChange

        session = self.board.get(session_id)
        page = next((page for answer in session.answers for page in answer.pages if page.id == page_id), None)
        if page is None:
            raise CantAsk("This conversation has no such page any more: ask for it again.")
        try:
            change = PageChange(page, piece, words)
        except ValueError as error:
            raise CantAsk(str(error)) from None
        return self._submit(session, self.chats.checked_question(change.label), lambda view, stop, on_step: view.core.ask(
            change.label, prompt=change.prompt, stop=stop, on_step=on_step))

    def investigate(self, request: Any, *, about: str = "", focus: Any = None, page: str = "") -> dict[str, Any]:
        """
        Starts a session that investigates what a `page` shows wrong (a CaseRequest), its agent with show_case, which it
        keeps for whatever is asked next.
        """
        from ..agent.cases import case_label, case_prompt
        from ..agent.toolkits.case_tools import for_cases

        label, prompt = case_label(request), case_prompt(request)
        issues = [issue.text for issue in request.issues]
        session = self.board.new_session(label, about=about[:ABOUT_MOST])
        return self._submit(session, label, lambda view, stop, on_step: for_cases(view.core, issues).ask(
            label, prompt=prompt, stop=stop, on_step=on_step, focus=focus), page=page)

    def resume(self, session_id: str, choice: str) -> dict[str, Any]:
        """
        Goes on with a session's question that waits for a choice on a big read.
        """
        if choice not in _CHOICES:
            raise CantAsk(f"Pick one of {', '.join(_CHOICES)}.")
        session = self.board.get(session_id)
        question = session.answers[-1].question if session.answers else ""
        return self._submit(session, question, lambda view, stop, on_step: view.core.resume(
            choice, stop=stop, on_step=on_step), is_resuming=True)

    def _submit(self, session: Any, question: str, work: Callable[..., Any], *,
                is_resuming: bool = False, page: str = "") -> dict[str, Any]:
        """
        Hands a question to the board with the job the page follows it by (the question in its arguments, so a page
        opened while it runs can say what it's answering).
        """
        from ..agent.sessions import Turn

        call = "resume()" if is_resuming else f"ask({question!r})"
        job = Job(SERVICE, "resume" if is_resuming else "ask", call, {"question": question, "session": session.id},
                  errand=Errand(AGENT, SERVICE, f"The agent on {quoted(question)}", session_address(session.id)))
        listener = _JobTurn(self.runner.jobs, job, session, page)
        turn = Turn(session, question, lambda view: work(view, job.stop, listener.step), listener, stop=job.stop,
                    is_resuming=is_resuming)
        job.on_stop = lambda: self.board.stop_turn(turn)
        self.board.submit(turn)
        return {"session": asdict(self.line(session)), "job": job.summary()}

    def stop(self, session_id: str) -> dict[str, Any]:
        """
        Stops a session's question, as Stop on its job does.
        """
        session = self.board.get(session_id)
        turn = session.turn
        if turn is not None:
            self.runner.jobs.stop(turn.listener.job.id)
        return {"session": asdict(self.line(session))}

    def rename(self, session_id: str, title: str) -> dict[str, Any]:
        """
        Gives a session a title.
        """
        return {"session": asdict(self.line(self.board.rename(session_id, title)))}

    def delete(self, session_id: str) -> dict[str, Any]:
        """
        Forgets a session.
        """
        self.board.delete(session_id)
        return self.all()

    def set_day_limit(self, usd: float) -> dict[str, Any]:
        """
        Changes what a day's questions may cost.
        """
        if not math.isfinite(usd):
            raise CantAsk("The day's limit is an amount of dollars, such as 10.")
        self.board.set_day_limit(usd)
        return self.day()

    def page(self, page_id: str) -> Any:
        """
        The page with this ID from any session's answers (an AgentPage), or None.
        """
        pages = (page for session in self.board.all() for answer in session.answers for page in answer.pages)
        return next((page for page in pages if page.id == page_id), None)

    def file(self, file_id: str) -> Any:
        """
        The file with this ID from any session's answers (an AgentFile), or None.
        """
        files = (file for session in self.board.all() for answer in session.answers for file in answer.files)
        return next((file for file in files if file.id == file_id), None)


class AskRequest(BaseModel):
    """
    A question: for a command, the page's service (a catalog key) and the thing it has open, what the page shows (its
    focus, or none) and, for the question that starts a session, the page's name for what it's about.
    """

    question: str
    service: str = ""
    target: str = ""
    focus: FocusRequest | None = None
    about: str = ""


class ChangeRequest(BaseModel):
    """
    A change to a page: its id, the piece picked (from 1; 0 for the whole page) and what the user said.
    """

    page: str
    piece: int = 0
    words: str


class ResumeRequest(BaseModel):
    """
    The choice on the big read that waits ('go', 'smaller' or 'skip').
    """

    choice: str


class TitleRequest(BaseModel):
    """
    A session's new title.
    """

    title: str


class LimitRequest(BaseModel):
    """
    What a day's questions may cost, in USD.
    """

    usd: float


def page_response(page: Any, *, download: bool = False, can_change: bool = False, design: Any = None) -> Response:
    """
    A page the agent designed, as the server sends it: framed_html (with the look and script its pieces share)
    under PAGE_POLICY, never cached; with `download`, as a file named after its title (page_file_name); with `can_change`, with Change this
    on each of its pieces; drawn in `design` (page_styles.py's PageDesign).
    """
    from ..agent.page_styles import PageDesign
    from ..agent.pages import PAGE_POLICY, framed_html, page_file_name

    headers = {"Content-Security-Policy": PAGE_POLICY, "Cache-Control": "no-store"}
    if download:
        headers["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(page_file_name(page))}"
    html = framed_html(page, can_change=can_change and not download, design=design or PageDesign())
    return Response(html, media_type="text/html; charset=utf-8", headers=headers)


def _add_page_routes(app: FastAPI, sessions: AgentSessions, check_token: Callable[..., None],
                     has_cookie: Callable[[Request], bool]) -> None:
    """
    GET /api/agent/pages/<id>[?download=1][?change=1][?style=print][?accent=0a7480], for a request with the page's cookie: 403 without it, 404 for a page no
    answer has. POST /api/agent/sessions/<id>/change asks for its next version.
    """

    @app.post("/api/agent/sessions/{session_id}/change", dependencies=[Depends(check_token)])
    def change(session_id: str, asked: ChangeRequest) -> dict[str, Any]:
        return _or_refused(lambda: sessions.change(session_id, asked.page, asked.piece, asked.words))

    @app.get("/api/agent/pages/{page_id}")
    def page(  # noqa: PLR0913
        request: Request, page_id: str, download: bool = False, change: bool = False, style: str = "", accent: str = "",
    ) -> Response:
        from ..agent.page_styles import design_of

        if not has_cookie(request):
            raise HTTPException(status_code=403, detail="Open the agent's page from the app: this needs its cookie.")
        found = sessions.page(page_id)
        if found is None:
            raise HTTPException(status_code=_GONE, detail="There's no such page: ask the question again.")
        return page_response(found, download=download, can_change=change, design=design_of(style, accent))


def _add_file_route(app: FastAPI, sessions: AgentSessions, has_cookie: Callable[[Request], bool]) -> None:
    """
    GET /api/agent/files/<id>, for a request with the page's cookie: 403 without it, 404 for a file no answer has.
    Never shown in place: it holds data anyone could have written.
    """

    @app.get("/api/agent/files/{file_id}")
    def file(request: Request, file_id: str) -> Response:
        if not has_cookie(request):
            raise HTTPException(status_code=403, detail="Open the agent's page from the app: this needs its cookie.")
        found = sessions.file(file_id)
        if found is None:
            raise HTTPException(status_code=_GONE, detail="There's no such file: ask the question again.")
        headers = {"Content-Disposition": f"attachment; filename*=UTF-8''{quote(found.name)}",
                   "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
        return Response(found.data, media_type=found.mime, headers=headers)


def add_session_routes(app: FastAPI, sessions: AgentSessions, check_token: Callable[..., None],
                       has_cookie: Callable[[Request], bool]) -> None:
    """
    The routes the module's docstring lists. 400 for what can't be asked, 404 for a session there isn't, 409 while it's
    answering. `has_cookie` says whether a request carries the page's cookie, which a page's frame sends.
    """
    needs_token = [Depends(check_token)]
    _add_page_routes(app, sessions, check_token, has_cookie)
    _add_file_route(app, sessions, has_cookie)
    add_case_routes(app, sessions, check_token)

    @app.get("/api/agent/sessions", dependencies=needs_token)
    def every_session() -> dict[str, Any]:
        return sessions.all()

    @app.post("/api/agent/sessions", dependencies=needs_token)
    def start(asked: AskRequest) -> dict[str, Any]:
        return _or_refused(lambda: sessions.start(asked.question, about=asked.about, service=asked.service,
                                                  target=asked.target, focus=page_focus(asked.focus)))

    @app.get("/api/agent/sessions/{session_id}", dependencies=needs_token)
    def one_session(session_id: str) -> dict[str, Any]:
        return _or_refused(lambda: sessions.one(session_id))

    @app.patch("/api/agent/sessions/{session_id}", dependencies=needs_token)
    def rename(session_id: str, asked: TitleRequest) -> dict[str, Any]:
        return _or_refused(lambda: sessions.rename(session_id, asked.title))

    @app.delete("/api/agent/sessions/{session_id}", dependencies=needs_token)
    def delete(session_id: str) -> dict[str, Any]:
        return _or_refused(lambda: sessions.delete(session_id))

    @app.post("/api/agent/sessions/{session_id}/ask", dependencies=needs_token)
    def ask(session_id: str, asked: AskRequest) -> dict[str, Any]:
        return _or_refused(lambda: sessions.ask(session_id, asked.question, service=asked.service,
                                                target=asked.target, focus=page_focus(asked.focus)))

    @app.post("/api/agent/sessions/{session_id}/resume", dependencies=needs_token)
    def resume(session_id: str, asked: ResumeRequest) -> dict[str, Any]:
        return _or_refused(lambda: sessions.resume(session_id, asked.choice))

    @app.post("/api/agent/sessions/{session_id}/stop", dependencies=needs_token)
    def stop(session_id: str) -> dict[str, Any]:
        return _or_refused(lambda: sessions.stop(session_id))

    @app.post("/api/agent/limits", dependencies=needs_token)
    def limits(asked: LimitRequest) -> dict[str, Any]:
        return _or_refused(lambda: sessions.set_day_limit(asked.usd))
