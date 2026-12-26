"""
The agent in a browser tab (the Agent page, #/agent): ask a question about the account in plain English and watch
the agent work, each step as it happens. What the notebook's chat window (AgentView().chat()) does through
ipywidgets, the page does with what this module serves:

- GET /api/agent/setup: the model it answers with (or why there's none, and how to give it one), the services it
  has tools for, the questions worth starting with, the conversation so far and whether a question waits for a
  choice on a big read.
- POST /api/agent/ask: a question (or a command, '/slow', with the page's service and the thing it has open as
  `service` and `target`), and what the page shows as `focus` (a function's page and its tab, a file, ...: the
  model is told it, as the notebook's ✦ Ask drawer tells it an explorer window's), as a job (jobs.py) whose events are 'step' (what the agent does as it does it:
  its words, its plan, each tool call as it starts, asks and ends), 'turn' (the answer as the page draws it:
  `turn_json`), 'note' and 'done'. DELETE /api/jobs/<id> stops it: the tools stop, and the model writes its answer
  from what it read.
- POST /api/agent/resume: the user's choice on a big read ('go', 'smaller' or 'skip'), as a job of the same kind.
- POST /api/agent/focus: a page's focus read back, with the questions worth asking about it (the drawer's
  starting rows, from agent/window/drawer.py's rules: no model call).
- GET /api/agent/commands: the commands it can run (/health, /why-failing, ...: agent/commands.py), each with the
  page's services it runs on, so a service's side offers its own and the question box lists them after a /.
- GET /api/agent/pages/<id>[?download=1]: a page the agent designed for an answer (show_page), the HTML it wrote with
  agent/pages.py's PAGE_POLICY as its Content-Security-Policy: sandboxed, so it can't reach this app, the token or
  the network. The page draws it in an <iframe>, which can't add a header, so this takes the page's cookie (never a
  ?token=, which the page's own scripts could read from its address).
- POST /api/agent/new: a new conversation (follow-ups stop seeing the questions before it).
- POST /api/agent/model: another model to answer with (provider, model and what it needs), made at once, so a
  missing key or package is said before any question is asked. The Bedrock models to pick it from are
  agent_models.py's GET /api/agent/models.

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
import threading
import traceback
from typing import Any, Callable
from urllib.parse import quote

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from pydantic import BaseModel

from .catalog import SERVICES, served_names
from .jobs import DONE, FAILED, STOPPED, Job
from .notifications.errands import AGENT, Errand, Outcome, first_words, quoted

log = logging.getLogger("aws_analyzer.server")
SERVICE = "agent"
AGENT_PAGE = "#/agent"
QUESTION_MOST = 4_000
RESULT_CHARACTERS = 6_000
STEP_TEXT_CHARACTERS = 1_200
SUGGESTIONS_SHOWN = 6
_CHOICES = ("go", "smaller", "skip")
_CONFLICT = 409
_VIEW_CALL_END = "()."


FOCUS_PARTS_MOST = 8
FOCUS_VALUE_MOST = 600
FOCUS_TEXT_MOST = 160
FOCUS_NAME = r"^[a-z][a-z0-9_]{0,31}$"

FOCUS_SERVICE_OF: dict[str, str] = {
    "lambda_functions": "lambda",
    "s3": "s3",
    "bedrock_kb": "bedrock_kb",
    "stepfunctions": "stepfunctions",
}

FOCUS_PLACES: dict[str, str] = {
    "lambda": "the Lambda function's page in aws-analyzer's browser tab",
    "s3": "the S3 page in aws-analyzer's browser tab",
    "bedrock_kb": "the knowledge base's page in aws-analyzer's browser tab",
    "stepfunctions": "the Step Functions page in aws-analyzer's browser tab",
}

TOOLKIT_OF: dict[str, str] = {
    "lambda_functions": "lambda",
    "s3": "s3",
    "bedrock_kb": "bedrock_kb",
    "bedrock_chat": "bedrock_kb",
    "stepfunctions": "stepfunctions",
    "apigateway": "apigateway",
    "sagemaker_env": "sagemaker",
    "dynamodb": "dynamodb",
    "opensearch": "opensearch",
    "messaging": "messaging",
}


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


def _pages_json(answer: Any) -> list[dict[str, Any]]:
    """
    The pages it designed to show with the answer: each one's id (GET /api/agent/pages/<id> serves it), title and
    size in bytes.
    """
    return [{"id": page.id, "title": page.title, "size": page.size} for page in getattr(answer, "pages", [])]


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


def answer_outcome(answer: Any) -> Outcome:
    """
    How a question to the agent ended, as its notification says it: it waits for a choice, it couldn't answer, or how
    its answer begins.
    """
    asked = quoted(answer.question)
    if answer.waiting:
        return Outcome(True, f"The agent needs your choice on {asked}", "It wants to read a lot: Go, Smaller or Skip.",
                       action="Choose")
    if answer.error:
        return Outcome(True, f"The agent couldn't answer {asked}", answer.error, action="See why")
    return Outcome(False, f"The agent answered {asked}", first_words(answer.text), action="Read it")


def turn_json(view: Any, answer: Any, number: int) -> dict[str, Any]:
    """
    One question and its answer as the page draws it: the question, what the page showed when it was asked (the
    focus's chips, [] for none), who answered, the answer's markdown as nodes
    (its [n] markers the refs of the calls it cites), the findings, the plan as it left it, every tool call, the
    charts, the numbers, what's worth running next (each as the page's command), the questions the user may ask
    next (follow_ups) and, when it paused, the calls waiting for a choice.
    """
    from ..agent.answers import answer_next
    from ..agent.view import answer_tree

    next_calls = [{"call": call, "shows": what, "link": call_link(call)} for call, what in answer_next(answer)]
    return {"number": number, "question": answer.question, "thread": answer.thread,
            "asked": answer.asked.isoformat() if answer.asked else None, "model": answer.model,
            "provider": answer.provider, "command": answer.command, "text": answer.text,
            "focus": answer.focus.chips() if answer.focus is not None else [],
            "answer": answer_tree(answer.text) if answer.text else [],
            "findings": _turn_findings(view, answer), "plan": plan_json(answer.plan),
            "calls": [call_json(call) for call in answer.calls], "charts": _charts_json(answer),
            "pages": _pages_json(answer),
            "numbers": _numbers_json(answer), "next": next_calls, "stopped": answer.stopped, "error": answer.error,
            "runbooks": answer.runbooks, "investigated": answer.investigated,
            "rechecked": answer.recheck is not None, "follow_ups": list(answer.follow_ups),
            "waiting": [call_json(call) for call in answer.waiting]}


def command_json(command: Any, toolkits: list[str]) -> dict[str, Any]:
    """
    One of the agent's commands as the page offers it: its name, title and what it gives, whether it takes a target
    ('', 'optional' or 'required'), whether it's shared by every service, where it's from ('' for a built-in one, else
    the folder of markdown files), and the page's services it runs on (catalog keys), each with how it's typed there
    ('/health [bucket]').
    """
    from ..agent.commands import is_offered, usage

    services = [key for key, toolkit in TOOLKIT_OF.items() if is_offered(command, toolkits, toolkit)]
    return {"name": command.name, "title": command.title, "about": command.about, "target": command.target,
            "shared": command.is_shared or command.is_general, "runbook": command.runbook, "services": services,
            "source": "" if command.is_built_in else command.source,
            "usage": {key: usage(command, TOOLKIT_OF[key]) for key in services}, "everywhere": usage(command)}


def commands_json(core: Any) -> dict[str, Any]:
    """
    Every command the agent can run, shared ones first, and what a target is on each of the page's services
    ('function' on Lambda's).
    """
    from ..agent.commands import TARGET_KINDS

    toolkits = [toolkit.name for toolkit in core.toolkits]
    return {"commands": [command_json(command, toolkits) for command in core.commands()],
            "kinds": {key: TARGET_KINDS[toolkit] for key, toolkit in TOOLKIT_OF.items()}}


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
    priced, and, when there's none set up, the hint that says how to give it one; and each provider with the model
    names worth suggesting for it (Bedrock's own come from GET /api/agent/models: agent_models.py).
    """
    from ..agent.llm import PROVIDERS, model_place, no_model_hint, provider_info
    from ..agent.model_picks import suggested_models
    from ..agent.window.model_panel import price_text, shown_model

    is_ready = bool(core.provider) or core.chat_model is not None
    model = shown_model(core.provider, core.model or core.model_id or "")
    info = provider_info(core.provider)
    return {"ready": is_ready, "provider": core.provider, "title": info.title, "model": model,
            "place": model_place(core.provider, model, core.endpoint) if is_ready else "",
            "price": price_text(core.provider, core.model_id or "", core.prices) if core.provider else "",
            "hint": "" if is_ready else no_model_hint(core.model_id or ""),
            "providers": [{"name": name, "title": each.title, "default": each.default, "example": each.example,
                           "key_env": each.key_env,
                           "suggestions": suggested_models(name, each.default, each.example)}
                          for name, each in PROVIDERS.items()]}


def _suggestions(core: Any) -> list[dict[str, Any]]:
    """
    The questions worth starting with, the ones its toolkits can answer, each with the services it reads.
    """
    from ..agent.window.chat import _SUGGESTIONS

    names = {toolkit.name for toolkit in core.toolkits}
    usable = [suggestion for suggestion in _SUGGESTIONS if suggestion.needs <= names]
    return [{"question": each.question, "services": list(each.services)} for each in usable][:SUGGESTIONS_SHOWN]


class AgentChats:
    """
    The page's agent: one AgentView (made from the server's settings when first asked for, or the one given), its
    questions run as jobs on the runner's board, one at a time.
    """

    def __init__(self, runner: Any, view: Any = None):
        self.runner = runner
        self._view = view
        self._making = threading.Lock()
        self._asking = threading.Lock()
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

    def setup(self) -> dict[str, Any]:
        """
        What the page opens with: the model, the services it reads, the questions to start with, the region, the
        conversation so far and whether it's busy.
        """
        core = self.view.core
        return {"model": _model_json(core), "toolkits": [_toolkit_json(each) for each in core.toolkits
                                                          if each.reads],
                "suggestions": _suggestions(core), "region": core.region, **commands_json(core),
                **self.conversation(),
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

    def page(self, page_id: str) -> Any:
        """
        The page with this id from any answer the agent has given (an AgentPage), or None.
        """
        for answer in reversed(self.view.core.history):
            for page in getattr(answer, "pages", []):
                if page.id == page_id:
                    return page
        return None

    def commands(self) -> dict[str, Any]:
        """
        The commands the agent can run, as the page offers them.
        """
        return commands_json(self.view.core)

    def _checked_command(self, text: str, service: str, target: str) -> dict[str, str]:
        """
        What ask() passes for a command on a page's service and thing ({} for a plain question), checked before the
        job starts: CantAsk for a command the agent can't run, or one that needs a target and has none.
        """
        from .._kit.errors import _Hint

        toolkit = TOOLKIT_OF.get(service, "")
        if service and not toolkit:
            raise CantAsk(f"The agent has no commands for {service!r}.")
        core = self.view.core
        try:
            asked = core.expand(text, service=toolkit, target=target)
        except _Hint as hint:
            raise CantAsk(str(hint)) from hint
        return {"service": toolkit, "target": target.strip()} if asked is not None else {}

    def ask(self, question: str, *, new: bool = False, service: str = "", target: str = "",
            focus: Any = None) -> Job:
        """
        Starts a question as a job and returns it at once; CantAsk first when it can't be asked. A command
        ('/slow') runs on the page's `service` (a catalog key) and `target` (the thing it has open) when it names
        none itself. `focus` is what the page shows (a Focus, page_focus's), which the model is told with the
        question.
        """
        text = (question or "").strip()
        if not text:
            raise CantAsk("Type a question first.")
        if len(text) > QUESTION_MOST:
            raise CantAsk(f"That question is {len(text):,} characters long: ask it in at most {QUESTION_MOST:,}.")
        if self.view.core.waiting and not new:
            raise CantAsk("The agent is waiting for your choice on a big read: pick Go, Smaller or Skip first, or "
                          "start a new conversation.")
        scope = self._checked_command(text, service, target)
        return self._start("ask", text, lambda job: self.view.core.ask(
            text, new=new, stop=job.stop, on_step=self._teller(job), focus=focus, **scope))

    @staticmethod
    def focus(focus: Any) -> dict[str, Any]:
        """
        A page's focus as the drawer shows it: its chips, the line the model is told, and the questions worth asking
        about it (worked out by rules, so asking costs nothing).
        """
        from ..agent.prompt import looking_at
        from ..agent.window.drawer import focus_questions

        return {"chips": focus.chips(), "told": looking_at(focus), "questions": focus_questions(focus)}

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

    def use_model(self, provider: str, model: str, **given: str) -> dict[str, Any]:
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
        return self.setup()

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
        job = Job(SERVICE, command, call, {"question": question},
                  errand=Errand(AGENT, SERVICE, f"The agent on {quoted(question)}", AGENT_PAGE))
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
            if state != STOPPED:
                job.outcome = answer_outcome(answer)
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


class FocusPartRequest(BaseModel):
    """
    One part of what a page shows: what it is ('function', 'file', 'request_id'), the thing itself (a name, an
    s3:// path) and how a person reads it ('orders-etl', 'run c0ffee00').
    """

    key: str
    value: str
    text: str = ""


class FocusRequest(BaseModel):
    """
    What a page shows, as the agent's Focus has it: the page's service (a catalog key), what it's on ('function',
    'errors', 'code', 'folder', 'file', ...), the region and its parts.
    """

    service: str
    kind: str
    region: str = ""
    parts: list[FocusPartRequest] = []


def page_focus(asked: FocusRequest | None) -> Any:
    """
    A page's focus as the agent's Focus (None for none), checked: a service the agent has a focus for, a kind and
    part keys that are plain names, at most FOCUS_PARTS_MOST parts, and values and texts cut to a sensible length.
    CantAsk says what's wrong.
    """
    import re

    from .._kit.focus import Focus, FocusPart

    if asked is None:
        return None
    service = FOCUS_SERVICE_OF.get(asked.service)
    if service is None:
        raise CantAsk(f"The agent can't look at {asked.service!r} pages yet.")
    names = [asked.kind, *(part.key for part in asked.parts)]
    odd = next((name for name in names if not re.match(FOCUS_NAME, name)), None)
    if odd is not None:
        raise CantAsk(f"{odd!r} isn't a name a page's focus can have.")
    if len(asked.parts) > FOCUS_PARTS_MOST:
        raise CantAsk(f"A page's focus has at most {FOCUS_PARTS_MOST} parts.")
    parts = tuple(FocusPart(part.key, part.value[:FOCUS_VALUE_MOST], (part.text or part.value)[:FOCUS_TEXT_MOST])
                  for part in asked.parts)
    return Focus(service, asked.kind, region=asked.region[:FOCUS_TEXT_MOST], parts=parts,
                 place=FOCUS_PLACES[service])


class AskRequest(BaseModel):
    """
    POST /api/agent/ask's body: the question, whether it starts a new conversation, for a command the page's
    service (a catalog key) and the thing it has open, and what the page shows (its focus, or none).
    """

    question: str
    new: bool = False
    service: str = ""
    target: str = ""
    focus: FocusRequest | None = None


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


def _refused(exc: CantAsk) -> HTTPException:
    return HTTPException(status_code=_CONFLICT if isinstance(exc, AgentBusy) else 400, detail=str(exc))


def _or_refused(work: Callable[[], dict[str, Any]]) -> dict[str, Any]:
    """
    What a route answers: the work's result, or the refusal its CantAsk says (400, or 409 while it's answering).
    """
    try:
        return work()
    except CantAsk as exc:
        raise _refused(exc) from exc


def page_response(page: Any, *, download: bool = False) -> Response:
    """
    A page the agent designed, as the server sends it: framed_html (with the script that tells the frame its height)
    under PAGE_POLICY, never cached; with `download`, as a file named after its title (page_file_name).
    """
    from ..agent.pages import PAGE_POLICY, framed_html, page_file_name

    headers = {"Content-Security-Policy": PAGE_POLICY, "Cache-Control": "no-store"}
    if download:
        headers["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(page_file_name(page))}"
    return Response(framed_html(page), media_type="text/html; charset=utf-8", headers=headers)


def _add_page_route(app: FastAPI, chats: AgentChats, has_cookie: Callable[[Request], bool]) -> None:
    """
    GET /api/agent/pages/<id>[?download=1], for a request with the page's cookie: 403 without it, 404 for a page no
    answer has.
    """

    @app.get("/api/agent/pages/{page_id}")
    def page(request: Request, page_id: str, download: bool = False) -> Response:
        if not has_cookie(request):
            raise HTTPException(status_code=403, detail="Open the agent's page from the app: this needs its cookie.")
        found = chats.page(page_id)
        if found is None:
            raise HTTPException(status_code=404, detail="There's no such page: ask the question again.")
        return page_response(found, download=download)


def add_agent_routes(app: FastAPI, chats: AgentChats, check_token: Callable[..., None],
                     has_cookie: Callable[[Request], bool] = lambda request: False) -> None:
    """
    GET /api/agent/setup, GET /api/agent/conversation, GET /api/agent/commands, POST /api/agent/ask,
    /api/agent/focus, /api/agent/resume, /api/agent/new, /api/agent/model and GET /api/agent/pages/<id> (see the module's docstring). 400 for what can't be asked, 409
    while it's answering. `has_cookie` says whether a request carries the page's cookie, which a page's frame sends.
    """

    _add_page_route(app, chats, has_cookie)

    @app.get("/api/agent/setup", dependencies=[Depends(check_token)])
    def setup() -> dict[str, Any]:
        return chats.setup()

    @app.get("/api/agent/conversation", dependencies=[Depends(check_token)])
    def conversation() -> dict[str, Any]:
        return chats.conversation()

    @app.post("/api/agent/ask", dependencies=[Depends(check_token)])
    def ask(asked: AskRequest) -> dict[str, Any]:
        return _or_refused(lambda: {"job": chats.ask(asked.question, new=asked.new, service=asked.service,
                                                     target=asked.target,
                                                     focus=page_focus(asked.focus)).summary()})

    @app.post("/api/agent/focus", dependencies=[Depends(check_token)])
    def focus(asked: FocusRequest) -> dict[str, Any]:
        return _or_refused(lambda: chats.focus(page_focus(asked)))

    @app.get("/api/agent/commands", dependencies=[Depends(check_token)])
    def commands() -> dict[str, Any]:
        return chats.commands()

    @app.post("/api/agent/resume", dependencies=[Depends(check_token)])
    def resume(asked: ResumeRequest) -> dict[str, Any]:
        return _or_refused(lambda: {"job": chats.resume(asked.choice).summary()})

    @app.post("/api/agent/new", dependencies=[Depends(check_token)])
    def new() -> dict[str, Any]:
        return _or_refused(chats.new_conversation)

    @app.post("/api/agent/model", dependencies=[Depends(check_token)])
    def model(asked: ModelRequest) -> dict[str, Any]:
        return _or_refused(lambda: chats.use_model(
            asked.provider, asked.model, endpoint=asked.endpoint, api_key=asked.api_key,
            deployment=asked.deployment, api_version=asked.api_version))
