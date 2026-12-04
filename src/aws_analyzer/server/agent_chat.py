"""
The agent in a browser tab (the Agent page, #/agent): ask a question about the account in plain English and watch
the agent work, each step as it happens. What the notebook's chat window (AgentView().chat()) does through
ipywidgets, the page does with what this module serves:

- GET /api/agent/setup: the model it answers with (or why there's none, and how to give it one), the services it
  has tools for, the questions worth starting with, the conversation so far and whether a question waits for a
  choice on a big read.
- POST /api/agent/ask: a question, as a job (jobs.py) whose events are 'step' (what the agent does as it does it:
  its words, its plan, each tool call as it starts, asks and ends), 'turn' (the answer as the page draws it:
  `turn_json`), 'note' and 'done'. DELETE /api/jobs/<id> stops it: the tools stop, and the model writes its answer
  from what it read.
- POST /api/agent/resume: the user's choice on a big read ('go', 'smaller' or 'skip'), as a job of the same kind.
- POST /api/agent/new: a new conversation (follow-ups stop seeing the questions before it).
- POST /api/agent/model: another model to answer with (provider, model and what it needs), made at once, so a
  missing key or package is said before any question is asked.
- POST /api/agent/unlock and /api/agent/lock: the passphrase lock (agent/model_lock.py). When the agent has a
  passphrase, each browser unlocks it for itself: a right passphrase gives that browser an unlock of its own (a random
  ID in an HttpOnly, SameSite=Strict cookie named after the page's, `<cookie>_agent`), which lasts while it's used
  within the agent's unlock_minutes. Without one, every route but setup and unlock answers 423, setup says only that
  it's locked (no conversation, no question running), and the agent's jobs are hidden from the jobs' routes
  (`lets_see`). A wrong passphrase is 401, too many in a row 429 with Retry-After. When the last browser's unlock
  ends, the agent locks itself again, its keys forgotten.

There's one agent per server, its AgentView made from the server's region and profile the first time the page asks
(or the one create_app was given), and one question at a time, as in a notebook. Everything the page draws is built
here from the AgentAnswer and its ToolCalls, as plain JSON: the answer's markdown as _markdown_tree's nodes (each [n]
a marker the page links to the tool call it cites), findings in parts, and each call a View command names as the
page's own command page (`call_link`). Nothing here writes to AWS: the agent only calls read-only tools, behind its
guard.
"""

from __future__ import annotations

import base64
import json
import logging
import secrets
import threading
import time
import traceback
from typing import Any, Callable, Mapping

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from pydantic import BaseModel

from .catalog import SERVICES, served_names
from .jobs import DONE, FAILED, STOPPED, Job

log = logging.getLogger("aws_analyzer.server")
SERVICE = "agent"
QUESTION_MOST = 4_000
RESULT_CHARACTERS = 6_000
STEP_TEXT_CHARACTERS = 1_200
SUGGESTIONS_SHOWN = 6
_CHOICES = ("go", "smaller", "skip")
_CONFLICT = 409
_LOCKED = 423
_WRONG_PASSPHRASE = 401
_TOO_MANY_TRIES = 429
_UNLOCK_ID_BYTES = 32
_SECONDS_PER_MINUTE = 60
PASSPHRASE_MOST = 1_000
LOCKED_TEXT = "The agent is locked: type its passphrase on the Agent page first."
_VIEW_CALL_END = "()."


class CantAsk(LookupError):
    """
    A question that can't be asked: none given, one still answering, or a choice when nothing waits for one. The
    message says which, in words for the page.
    """


class AgentBusy(CantAsk):
    """
    The agent is still answering a question.
    """


def call_link(call: str) -> dict[str, Any] | None:
    """
    A View call an answer names, as the page's command it opens: "LambdaView().errors('orders-etl', since='24h')" ->
    {'service': 'lambda_functions', 'command': 'errors', 'args': {'name': 'orders-etl', 'since': '24h'}}. None for a
    call the page doesn't run (another View, a command that writes, one that isn't plain literals).
    """
    from .._kit.view import _commands, _parse_call
    from .runner import _form_texts

    receiver, found, rest = call.partition(_VIEW_CALL_END)
    service = next((each for each in SERVICES if each.view_name == receiver.strip()), None)
    parsed = _parse_call(rest) if found and service is not None else None
    if parsed is None:
        return None
    view_class = getattr(service.module(), service.view_name)
    if parsed.name not in served_names(view_class):
        return None
    texts = _form_texts(_commands(view_class)[parsed.name], tuple(parsed.args), parsed.kwargs)
    return {"service": service.key, "command": parsed.name, "args": texts, "call": call}


def _clipped_result(result: dict[str, Any] | None) -> tuple[Any, bool]:
    """
    What a tool handed the model, for the page's data view: as it is, or, when its JSON is longer than
    RESULT_CHARACTERS, None and that it was cut (the notebook's transcript() keeps the whole of it).
    """
    if result is None:
        return None, False
    from .._kit.datasets import json_value

    value = json_value(result)
    return (None, True) if len(json.dumps(value, default=str)) > RESULT_CHARACTERS else (value, False)


def big_read_json(read: Any) -> dict[str, Any] | None:
    """
    A big read a call waits on, as the page's question box shows it: what it would read, what each choice does, what
    Go costs, and whether it's a limit of the budget rather than a read.
    """
    if read is None:
        return None
    return {"what": read.what, "go": read.go, "smaller": read.smaller, "cost": read.cost, "limit": read.limit,
            "choice": read.choice}


def call_json(call: Any, *, running: bool = False) -> dict[str, Any]:
    """
    One tool call as the page draws it: its ref (what an answer cites it as), the investigate call it ran inside,
    the call as written, what it does in plain words (while it runs, or once it's done), the services and AWS
    operations it reads, how it went (run, ok, err, off, ask), what it found, what it covered, the View calls to look
    closer (each with its link) and the data it handed the model.
    """
    from ..agent.view import _coverage_text
    from ..agent.window.chat import _tool_words

    state = "run" if running else ("off" if call.refused else ("err" if call.error else "ok"))
    if call.waiting is not None:
        state = "ask"
    result, cut = _clipped_result(call.result)
    covered = _coverage_text(call)
    return {"key": call.key, "ref": call.ref, "within": call.within, "name": call.name, "call": call.brief,
            "code": call.code, "words": _tool_words(call, running=running and call.waiting is None),
            "services": list(call.services), "reads": list(call.reads), "state": state, "seconds": round(call.seconds, 2),
            "summary": call.summary, "error": call.error, "refused": call.refused,
            "covered": "" if covered == "-" else covered,
            "next": [{"call": command, "shows": what, "link": call_link(command)} for command, what in call.next],
            "result": result, "result_cut": cut, "waiting": big_read_json(call.waiting)}


def plan_json(plan: list[Any]) -> list[dict[str, str]]:
    """
    The agent's plan as a checklist: each step's words and whether it's 'pending', 'in_progress' or 'completed'.
    """
    return [{"text": step.text, "status": step.status} for step in plan]


def step_json(step: Any) -> dict[str, Any]:
    """
    What the agent just did (an AgentStep), for the page's live view: its words, its plan, or a tool call as it
    starts, asks or ends.
    """
    from .._kit.text import _clip

    shown: dict[str, Any] = {"kind": step.kind}
    if step.text:
        shown["text"] = _clip(step.text, STEP_TEXT_CHARACTERS)
    if step.plan:
        shown["plan"] = plan_json(step.plan)
    if step.call is not None:
        shown["call"] = call_json(step.call, running=step.kind in ("tool", "asking"))
    return shown


def _turn_findings(view: Any, answer: Any) -> list[dict[str, Any]]:
    """
    What the agent found that needs the user (its reply's findings, each with the command that shows more and the
    tool calls it comes from), then what to know about how the answer was reached (answer_findings), in parts.
    """
    from .._kit.blockjson import _finding_json
    from ..agent.answers import answer_findings

    found = []
    for finding in answer.findings:
        shown = _finding_json(finding.level, finding.message)
        shown.update({"from_agent": True, "evidence": list(finding.evidence), "shows": finding.shows,
                      "link": call_link(finding.call) if finding.call else None, "call": finding.call})
        found.append(shown)
    earlier = view.core.earlier(answer)
    for level, message in answer_findings(answer, view.core.budget, earlier=earlier):
        shown = _finding_json(level, message)
        shown.update({"from_agent": False, "evidence": [], "shows": "", "link": None, "call": ""})
        found.append(shown)
    return found


def _charts_json(answer: Any) -> list[dict[str, str]]:
    """
    The charts it drew to show with the answer, each a data: URL the page puts in an <img> (so an SVG's scripts never
    run), with its title.
    """
    return [{"title": chart.title, "src": f"data:{chart.mime};base64,{base64.b64encode(chart.data).decode()}"}
            for chart in answer.charts]


def _numbers_json(answer: Any) -> dict[str, Any]:
    """
    The numbers under an answer: tool calls (and how many failed), AWS reads (and how many the guard refused),
    tokens, the model's estimated cost and the AWS reads' cost, and seconds.
    """
    return {"calls": len(answer.calls), "failed": sum(1 for call in answer.calls if call.error),
            "aws_reads": sum(answer.aws_calls.values()), "blocked": len(answer.blocked),
            "tokens": answer.input_tokens + answer.output_tokens, "model_calls": answer.model_calls,
            "cost": answer.cost, "aws_cost": round(answer.aws_cost, 6), "seconds": round(answer.seconds, 2),
            "operations": dict(sorted(answer.aws_calls.items(), key=lambda kv: (-kv[1], kv[0])))}


def turn_json(view: Any, answer: Any, number: int) -> dict[str, Any]:
    """
    One question and its answer as the page draws it: the question, who answered, the answer's markdown as nodes
    (its [n] markers the refs of the calls it cites), the findings, the plan as it left it, every tool call, the
    charts, the numbers, what's worth running next (each as the page's command) and, when it paused, the calls
    waiting for a choice.
    """
    from ..agent.answers import answer_next
    from ..agent.view import answer_tree

    next_calls = [{"call": call, "shows": what, "link": call_link(call)} for call, what in answer_next(answer)]
    return {"number": number, "question": answer.question, "thread": answer.thread,
            "asked": answer.asked.isoformat() if answer.asked else None, "model": answer.model,
            "provider": answer.provider, "text": answer.text,
            "answer": answer_tree(answer.text) if answer.text else [],
            "findings": _turn_findings(view, answer), "plan": plan_json(answer.plan),
            "calls": [call_json(call) for call in answer.calls], "charts": _charts_json(answer),
            "numbers": _numbers_json(answer), "next": next_calls, "stopped": answer.stopped, "error": answer.error,
            "runbooks": answer.runbooks, "investigated": answer.investigated,
            "rechecked": answer.recheck is not None,
            "waiting": [call_json(call) for call in answer.waiting]}


def _toolkit_json(toolkit: Any) -> dict[str, Any]:
    """
    A toolkit as the page lists what the agent can read: its name and title, how many tools it has, and the AWS
    services those tools read.
    """
    from ..agent.answers import services_of

    reads = [read for each in toolkit.reads.values() for read in each]
    return {"name": toolkit.name, "title": toolkit.title or toolkit.name, "tools": len(toolkit.reads),
            "services": list(services_of(reads))}


def _model_json(core: Any) -> dict[str, Any]:
    """
    The model the agent answers with: its provider's title, the model, where what it sends goes, how its tokens are
    priced, and, when there's none set up, the hint that says how to give it one.
    """
    from ..agent.llm import PROVIDERS, model_place, no_model_hint, provider_info
    from ..agent.window.model_panel import price_text, shown_model

    is_ready = bool(core.provider) or core.chat_model is not None
    model = shown_model(core.provider, core.model or core.model_id or "")
    info = provider_info(core.provider)
    return {"ready": is_ready, "provider": core.provider, "title": info.title, "model": model,
            "place": model_place(core.provider, model, core.endpoint) if is_ready else "",
            "price": price_text(core.provider, core.model_id or "", core.prices) if core.provider else "",
            "hint": "" if is_ready else no_model_hint(core.model_id or ""),
            "providers": [{"name": name, "title": each.title, "default": each.default, "example": each.example,
                           "key_env": each.key_env} for name, each in PROVIDERS.items()]}


def _suggestions(core: Any) -> list[dict[str, Any]]:
    """
    The questions worth starting with, the ones its toolkits can answer, each with the services it reads.
    """
    from ..agent.window.chat import _SUGGESTIONS

    names = {toolkit.name for toolkit in core.toolkits}
    usable = [suggestion for suggestion in _SUGGESTIONS if suggestion.needs <= names]
    return [{"question": each.question, "services": list(each.services)} for each in usable][:SUGGESTIONS_SHOWN]


class AgentLockedOut(CantAsk):
    """
    The agent has a passphrase and this browser hasn't unlocked it.
    """


class WrongPassphraseGiven(CantAsk):
    """
    The passphrase typed isn't the agent's; `wait` is how many seconds until the next one is heard (0: now).
    """

    def __init__(self, message: str, wait: int = 0):
        super().__init__(message)
        self.wait = wait


class AgentChats:
    """
    The page's agent: one AgentView (made from the server's settings when first asked for, or the one given), its
    questions run as jobs on the runner's board, one at a time. `cookie` names the cookie each browser's unlock is
    kept in, when the agent has a passphrase.
    """

    def __init__(self, runner: Any, view: Any = None, *, cookie: str = "aws_analyzer_agent"):
        self.runner = runner
        self._view = view
        self._making = threading.Lock()
        self._asking = threading.Lock()
        self._unlocking = threading.Lock()
        self._unlocks: dict[str, float] = {}
        self.cookie = cookie
        self.running: Job | None = None

    @property
    def view(self) -> Any:
        """
        The AgentView, made the first time it's needed, in the server's region and profile.
        """
        with self._making:
            if self._view is None:
                from ..agent import AgentView

                settings = self.runner.settings
                options = {"region": settings.region, "profile": settings.profile}
                self._view = AgentView(mode="html", progress="off", max_rows=settings.max_rows,
                                       **{name: value for name, value in options.items() if value})
            return self._view

    def opens(self, unlock_id: str | None) -> bool:
        """
        Whether a browser may use the agent: it has no passphrase, or `unlock_id` (the browser's cookie) is an
        unlock that hasn't ended. Unlocks that ended are dropped here, and when that leaves none the agent locks again.
        """
        core = self.view.core
        if not core.has_passphrase:
            return True
        now = time.monotonic()
        with self._unlocking:
            ongoing = {each: until for each, until in self._unlocks.items() if until > now}
            some_ended = len(ongoing) < len(self._unlocks)
            self._unlocks = ongoing
            if not ongoing:
                if some_ended:
                    core.lock()
                return False
            known = next((each for each in self._unlocks if secrets.compare_digest(each, unlock_id or "")), None)
            if known is None or core.is_locked:
                return False
            self._unlocks[known] = now + core.unlock_minutes * _SECONDS_PER_MINUTE
            return True

    def check_open(self, unlock_id: str | None) -> None:
        """
        AgentLockedOut unless this browser may use the agent.
        """
        if not self.opens(unlock_id):
            raise AgentLockedOut(LOCKED_TEXT)

    def lets_see(self, job: Job, cookies: Mapping[str, str]) -> bool:
        """
        Whether a browser with these cookies may see a job: any but the agent's, which only a browser that may use
        the agent sees.
        """
        return job.service != SERVICE or self.opens(cookies.get(self.cookie))

    def unlock(self, passphrase: str) -> str:
        """
        Unlocks the agent for one browser and returns the ID its cookie keeps; WrongPassphraseGiven when the
        passphrase is wrong (or must wait after several wrong ones), CantAsk when there's no passphrase to unlock.
        """
        from ..agent.model_lock import TooManyTries
        from ..agent.passphrase import WrongPassphrase

        core = self.view.core
        if not core.has_passphrase:
            raise CantAsk("The agent has no passphrase, so there's nothing to unlock.")
        if len(passphrase) > PASSPHRASE_MOST:
            raise WrongPassphraseGiven("That isn't the agent's passphrase.")
        try:
            core.unlock(passphrase)
        except TooManyTries as exc:
            raise WrongPassphraseGiven(str(exc), wait=exc.seconds) from exc
        except WrongPassphrase as exc:
            wait = core.lock_state().wait_seconds
            raise WrongPassphraseGiven(str(exc), wait=wait) from exc
        unlock_id = secrets.token_urlsafe(_UNLOCK_ID_BYTES)
        with self._unlocking:
            self._unlocks[unlock_id] = time.monotonic() + core.unlock_minutes * _SECONDS_PER_MINUTE
        return unlock_id

    def lock(self, unlock_id: str | None) -> None:
        """
        Ends one browser's unlock; the agent locks again (its keys forgotten) when no other browser has one.
        """
        with self._unlocking:
            was_unlocked = self._unlocks.pop(unlock_id or "", None) is not None
            if was_unlocked and not self._unlocks:
                self.view.core.lock()

    def lock_json(self, unlock_id: str | None) -> dict[str, Any]:
        """
        Where the lock stands for this browser: whether the agent has a passphrase, whether this browser may use it,
        how many minutes its unlock lasts unused, and how long until a passphrase is heard after wrong ones.
        """
        core = self.view.core
        state = core.lock_state()
        return {"has_passphrase": state.has_passphrase, "open": self.opens(unlock_id),
                "minutes": core.unlock_minutes, "wait": state.wait_seconds}

    def setup(self, unlock_id: str | None = None) -> dict[str, Any]:
        """
        What the page opens with: the model, the services it reads, the questions to start with, the region, the
        conversation so far, whether it's busy, and the lock. A browser that hasn't unlocked a locked agent gets no
        conversation and no question running.
        """
        core = self.view.core
        lock = self.lock_json(unlock_id)
        shared = {"model": _model_json(core), "toolkits": [_toolkit_json(each) for each in core.toolkits
                                                            if each.reads],
                  "suggestions": _suggestions(core), "region": core.region, "lock": lock}
        if not lock["open"]:
            return {**shared, "thread": "", "turns": [], "waiting": False, "busy": None}
        return {**shared, **self.conversation(),
                "busy": self.running.summary() if self.running is not None and self.running.is_running else None}

    def conversation(self) -> dict[str, Any]:
        """
        The questions asked in the conversation so far, oldest first, and whether the last one waits for a choice.
        """
        view = self.view
        core = view.core
        asked = [answer for answer in core.history if answer.thread == core.thread]
        turns = [turn_json(view, answer, number) for number, answer in enumerate(asked, 1)]
        return {"thread": core.thread, "turns": turns, "waiting": bool(core.waiting)}

    def ask(self, question: str, *, new: bool = False) -> Job:
        """
        Starts a question as a job and returns it at once; CantAsk first when it can't be asked.
        """
        text = (question or "").strip()
        if not text:
            raise CantAsk("Type a question first.")
        if len(text) > QUESTION_MOST:
            raise CantAsk(f"That question is {len(text):,} characters long: ask it in at most {QUESTION_MOST:,}.")
        if self.view.core.waiting and not new:
            raise CantAsk("The agent is waiting for your choice on a big read: pick Go, Smaller or Skip first, or "
                          "start a new conversation.")
        return self._start("ask", text, lambda job: self.view.core.ask(
            text, new=new, stop=job.stop, on_step=self._teller(job)))

    def resume(self, choice: str) -> Job:
        """
        Goes on with the question waiting for a choice on a big read, as a job.
        """
        if choice not in _CHOICES:
            raise CantAsk(f"Pick one of {', '.join(_CHOICES)}.")
        if not self.view.core.waiting:
            raise CantAsk("Nothing is waiting for a choice.")
        question = self._paused_question()
        return self._start("resume", question, lambda job: self.view.core.resume(
            choice, stop=job.stop, on_step=self._teller(job)))

    def new_conversation(self) -> dict[str, Any]:
        """
        Starts a new conversation; refused while a question is being answered.
        """
        if self._asking.locked():
            raise AgentBusy("The agent is still answering: stop it first.")
        self.view.core.new_conversation()
        return self.conversation()

    def use_model(self, provider: str, model: str, unlock_id: str | None = None, **given: str) -> dict[str, Any]:
        """
        Switches the model (made at once, so a missing key or package says so here) and starts a new conversation.
        """
        if self._asking.locked():
            raise AgentBusy("The agent is still answering: stop it first.")
        settings = {name: value for name, value in given.items() if value}
        from .._kit.errors import _Hint

        try:
            self.view.core.use_model(provider or None, model or None, **settings)
        except (_Hint, ImportError, ValueError) as exc:
            raise CantAsk(str(exc)) from exc
        return self.setup(unlock_id)

    @staticmethod
    def _teller(job: Job) -> Callable[[Any], None]:
        """
        What the agent's on_step becomes: each step sent as a 'step' event, from whichever thread it happens on.
        """
        return lambda step: job.add("step", step_json(step))

    def _paused_question(self) -> str:
        """
        The question that waits for a choice: the last one asked in the conversation.
        """
        core = self.view.core
        asked = [answer for answer in core.history if answer.thread == core.thread]
        return asked[-1].question if asked else ""

    def _start(self, command: str, question: str, work: Callable[[Job], Any]) -> Job:
        """
        Runs a question's work as a job (its call as the bar's list of running commands shows it, the question kept
        in its arguments so a page that reloads while it runs can say what it's answering), one at a time.
        """
        if not self._asking.acquire(blocking=False):
            raise AgentBusy("The agent is still answering: wait for it, or press Stop.")
        call = f"ask({question!r})" if command == "ask" else "resume()"
        job = Job(SERVICE, command, call, {"question": question})
        self.running = job
        try:
            self.runner.jobs.start(job, lambda started: self._answer(started, work))
        except BaseException:
            self._asking.release()
            raise
        return job

    def _answer(self, job: Job, work: Callable[[Job], Any]) -> None:
        """
        A question's work, on a job's worker thread: the steps sent as they happen, then the turn; a note instead
        when it couldn't be asked.
        """
        from .._kit.errors import _Hint

        state = DONE
        try:
            answer = work(job)
            core = self.view.core
            number = sum(1 for each in core.history if each.thread == answer.thread)
            job.add("turn", {"turn": turn_json(self.view, answer, number)})
            state = STOPPED if job.stop.is_set() else (FAILED if answer.error else DONE)
        except _Hint as hint:
            state = FAILED
            job.add("note", {"text": str(hint), "level": "warn"})
        except Exception as exc:  # noqa: BLE001 - the server's guard: the page gets a note, the log the traceback
            state = FAILED
            log.error("agent question failed:\n%s", traceback.format_exc())
            job.add("note", {"text": f"The question stopped with {type(exc).__name__}: {exc}. The details are in the "
                                     "terminal running aws-analyzer serve.", "level": "warn"})
        finally:
            self._asking.release()
            job.finish(state)


class AskRequest(BaseModel):
    """
    POST /api/agent/ask's body: the question, and whether it starts a new conversation.
    """

    question: str
    new: bool = False


class ResumeRequest(BaseModel):
    """
    POST /api/agent/resume's body: the choice on the big read that waits ('go', 'smaller' or 'skip').
    """

    choice: str


class ModelRequest(BaseModel):
    """
    POST /api/agent/model's body: the provider and model, and what some providers need (an endpoint, a key, Azure's
    deployment and API version); empty ones are left to the environment.
    """

    provider: str = ""
    model: str = ""
    endpoint: str = ""
    api_key: str = ""
    deployment: str = ""
    api_version: str = ""


class UnlockRequest(BaseModel):
    """
    POST /api/agent/unlock's body: the passphrase.
    """

    passphrase: str


def _refused(exc: CantAsk) -> HTTPException:
    if isinstance(exc, AgentLockedOut):
        return HTTPException(status_code=_LOCKED, detail=str(exc))
    if isinstance(exc, WrongPassphraseGiven):
        status = _TOO_MANY_TRIES if exc.wait else _WRONG_PASSPHRASE
        headers = {"Retry-After": str(exc.wait)} if exc.wait else None
        return HTTPException(status_code=status, detail=str(exc), headers=headers)
    return HTTPException(status_code=_CONFLICT if isinstance(exc, AgentBusy) else 400, detail=str(exc))


def _or_refused(work: Callable[[], dict[str, Any]]) -> dict[str, Any]:
    """
    What a route answers: the work's result, or the refusal its CantAsk says (400, or 409 while it's answering).
    """
    try:
        return work()
    except CantAsk as exc:
        raise _refused(exc) from exc


def _add_lock_routes(app: FastAPI, chats: AgentChats, check_token: Callable[..., None]) -> None:
    """
    GET /api/agent/setup (what every browser may see, locked or not), POST /api/agent/unlock (the passphrase: this
    browser's unlock in a cookie) and POST /api/agent/lock (this browser's unlock ended).
    """

    @app.get("/api/agent/setup", dependencies=[Depends(check_token)])
    def setup(request: Request) -> dict[str, Any]:
        return chats.setup(request.cookies.get(chats.cookie))

    @app.post("/api/agent/unlock", dependencies=[Depends(check_token)])
    def unlock(asked: UnlockRequest, response: Response) -> dict[str, Any]:
        try:
            unlock_id = chats.unlock(asked.passphrase)
        except CantAsk as exc:
            raise _refused(exc) from exc
        response.set_cookie(chats.cookie, unlock_id, httponly=True, samesite="strict")
        return chats.setup(unlock_id)

    @app.post("/api/agent/lock", dependencies=[Depends(check_token)])
    def lock(request: Request, response: Response) -> dict[str, Any]:
        chats.lock(request.cookies.get(chats.cookie))
        response.delete_cookie(chats.cookie, httponly=True, samesite="strict")
        return chats.setup(None)


def add_agent_routes(app: FastAPI, chats: AgentChats, check_token: Callable[..., None]) -> None:
    """
    GET /api/agent/setup, GET /api/agent/conversation, POST /api/agent/ask, /api/agent/resume, /api/agent/new,
    /api/agent/model, /api/agent/unlock and /api/agent/lock (see the module's docstring). 400 for what can't be
    asked, 409 while it's answering, 423 while it's locked for this browser.
    """

    def check_open(request: Request) -> None:
        try:
            chats.check_open(request.cookies.get(chats.cookie))
        except CantAsk as exc:
            raise _refused(exc) from exc

    opened = [Depends(check_token), Depends(check_open)]
    _add_lock_routes(app, chats, check_token)

    @app.get("/api/agent/conversation", dependencies=opened)
    def conversation() -> dict[str, Any]:
        return chats.conversation()

    @app.post("/api/agent/ask", dependencies=opened)
    def ask(asked: AskRequest) -> dict[str, Any]:
        return _or_refused(lambda: {"job": chats.ask(asked.question, new=asked.new).summary()})

    @app.post("/api/agent/resume", dependencies=opened)
    def resume(asked: ResumeRequest) -> dict[str, Any]:
        return _or_refused(lambda: {"job": chats.resume(asked.choice).summary()})

    @app.post("/api/agent/new", dependencies=opened)
    def new() -> dict[str, Any]:
        return _or_refused(chats.new_conversation)

    @app.post("/api/agent/model", dependencies=opened)
    def model(asked: ModelRequest, request: Request) -> dict[str, Any]:
        return _or_refused(lambda: chats.use_model(
            asked.provider, asked.model, request.cookies.get(chats.cookie), endpoint=asked.endpoint,
            api_key=asked.api_key, deployment=asked.deployment, api_version=asked.api_version))
