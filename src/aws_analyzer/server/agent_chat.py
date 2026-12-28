"""
The agent in a browser tab (the Agent page, #/agent), as it's set up and as the page draws its answers. What the
notebook's chat window (AgentView().chat()) does through ipywidgets, the page does with what this module and
agent_sessions.py, the conversations themselves, serve:

- GET /api/agent/setup: the model new sessions answer with (or why there's none, and how to give it one), the services
  it has tools for, and the questions and commands worth starting with.
- POST /api/agent/focus: a page's focus read back, with the questions worth asking about it (the drawer's
  starting rows, from agent/window/drawer.py's rules: no model call).
- GET /api/agent/commands: the commands it can run (/health, /why-failing, ...: agent/commands.py), each with the
  page's services it runs on, so a service's side offers its own and the question box lists them after a /.
- POST /api/agent/model: another model for new sessions (provider, model and what it needs), made at once, so a
  missing key or package is said before any question is asked. The Bedrock models to pick it from are
  agent_models.py's GET /api/agent/models.

There's one agent set up per server, its AgentView made from the server's region and profile the first time the page
asks (or the one create_app was given); each session answers with a twin of it (`AgentChats.view_beside`). Everything
the page draws is built here from the AgentAnswer and its ToolCalls, as plain JSON: the answer's markdown as
_markdown_tree's nodes (each [n] a marker the page links to the tool call it cites), findings in parts, and each call a
View command names as the page's own command page (`call_link`).
"""

from __future__ import annotations

import base64
import dataclasses
import json
import threading
from typing import Any, Callable

from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel

from .catalog import SERVICES, served_names

SERVICE = "agent"
AGENT_PAGE = "#/agent"
QUESTION_MOST = 4_000
RESULT_CHARACTERS = 6_000
STEP_TEXT_CHARACTERS = 1_200
SUGGESTIONS_SHOWN = 6
_NOT_FOUND = 404
_CONFLICT = 409
_VIEW_CALL_END = "()."


FOCUS_PARTS_MOST = 12
FOCUS_VALUE_MOST = 600
FOCUS_TEXT_MOST = 160
FOCUS_SAYS_MOST = 1200
BAD_TONE = "bad"
FOCUS_NAME = r"^[a-z][a-z0-9_]{0,31}$"

FOCUS_SERVICE_OF: dict[str, str] = {
    "lambda_functions": "lambda",
    "s3": "s3",
    "bedrock_kb": "bedrock_kb",
    "stepfunctions": "stepfunctions",
    "apigateway": "apigateway",
    "sagemaker_env": "sagemaker",
    "dynamodb": "dynamodb",
    "opensearch": "opensearch",
    "messaging": "messaging",
    "vpc": "vpc",
    "athena": "athena",
    "cloudwatch_logs": "cloudwatch_logs",
    "ecs": "ecs",
    "glue": "glue",
    "iam": "iam",
    "rds": "rds",
    "redshift": "redshift",
}

FOCUS_PLACES: dict[str, str] = {
    "lambda": "the Lambda function's page in aws-analyzer's browser tab",
    "s3": "the S3 page in aws-analyzer's browser tab",
    "bedrock_kb": "the knowledge base's page in aws-analyzer's browser tab",
    "stepfunctions": "the Step Functions page in aws-analyzer's browser tab",
    "apigateway": "the API Gateway page in aws-analyzer's browser tab",
    "sagemaker": "the SageMaker page in aws-analyzer's browser tab",
    "dynamodb": "the DynamoDB page in aws-analyzer's browser tab",
    "opensearch": "the OpenSearch page in aws-analyzer's browser tab",
    "messaging": "the SQS, SNS and EventBridge page in aws-analyzer's browser tab",
    "vpc": "the VPC page in aws-analyzer's browser tab",
    "athena": "the Athena and Glue Data Catalog page in aws-analyzer's browser tab",
    "cloudwatch_logs": "the CloudWatch Logs page in aws-analyzer's browser tab",
    "ecs": "the ECS page in aws-analyzer's browser tab",
    "glue": "the Glue jobs page in aws-analyzer's browser tab",
    "iam": "the IAM roles page in aws-analyzer's browser tab",
    "rds": "the RDS and Aurora page in aws-analyzer's browser tab",
    "redshift": "the Redshift page in aws-analyzer's browser tab",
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
    "vpc": "vpc",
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


def helper_json(call: Any) -> dict[str, Any] | None:
    """
    The helper agent a call handed a task to (an investigator), as the page's card names it: what it reads ("Lambda"),
    the AWS services that takes, and its task in the agent's words. None for any other call.
    """
    if not call.is_investigation:
        return None
    from ..agent.answers import services_of
    from ..agent.toolkits import TOOLKITS

    name = str(call.args.get("service") or "").strip().lower()
    toolkit = TOOLKITS.get(name)
    reads = [read for each in toolkit.reads.values() for read in each] if toolkit is not None else []
    return {"title": toolkit.title if toolkit is not None else name, "services": list(services_of(reads))[:1],
            "task": str(call.args.get("task") or "").strip(),
            "conclusion": str((call.result or {}).get("conclusion") or "")}


def call_json(call: Any, *, running: bool = False) -> dict[str, Any]:
    """
    One tool call as the page draws it: its ref (what an answer cites it as), the investigate call it ran inside,
    the call as written, what it does in plain words (while it runs, or once it's done), the services and AWS
    operations it reads, how it went (run, ok, err, off, ask), what it found, what it covered, the View calls to look
    closer (each with its link), the data it handed the model, and the helper agent it started, if it did.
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
            "result": result, "result_cut": cut, "waiting": big_read_json(call.waiting), "helper": helper_json(call)}


def plan_json(plan: list[Any]) -> list[dict[str, str]]:
    """
    The agent's plan as a checklist: each step's words and whether it's 'pending', 'in_progress' or 'completed'.
    """
    return [{"text": step.text, "status": step.status} for step in plan]


def case_json(case: Any) -> dict[str, Any] | None:
    """
    What an investigation has found so far, as the page draws it: each sentence as markdown nodes, each step, note and
    fix with the refs of the calls that show it, and the page's problems it explains. None for any other question.
    """
    from dataclasses import asdict

    from ..agent.view import answer_tree

    if case is None:
        return None
    shown = asdict(case)
    for step in shown["steps"]:
        step["detail"] = answer_tree(step["detail"])
    for fix in shown["fixes"]:
        fix["why"] = answer_tree(fix["why"])
    for note in (*shown["ruled_out"], *shown["unexplained"]):
        note["text"] = answer_tree(note["text"])
    return {**shown, "links": [{"from": link.start, "to": link.end, "says": link.says} for link in case.links]}


def step_json(step: Any) -> dict[str, Any]:
    """
    What the agent just did (an AgentStep), for the page's live view: its words, its plan, an investigation's
    case, or a tool call as it starts, asks or ends.
    """
    from .._kit.text import _clip

    shown: dict[str, Any] = {"kind": step.kind}
    if step.text:
        shown["text"] = _clip(step.text, STEP_TEXT_CHARACTERS)
    if step.plan:
        shown["plan"] = plan_json(step.plan)
    if step.case is not None:
        shown["case"] = case_json(step.case)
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
    size in bytes, which version of its series it is, what that changed and where, the style the agent chose and for which version,
    and what its parts are called (none for a page it wrote as HTML, which can't be restyled).
    """
    from ..agent.page_changes import piece_title

    return [{"id": page.id, "title": page.title, "size": page.size, "series": page.series, "version": page.version,
             "what": page.what, "changed": page.changed, "style": page.style, "styled": page.styled,
             "parts": [piece_title(piece) for piece in page.pieces]}
            for page in getattr(answer, "pages", [])]


def _files_json(answer: Any) -> list[dict[str, Any]]:
    """
    The files it made for the user to download: each one's id (GET /api/agent/files/<id> serves it), what it holds, where
    its values are from, how many were compared with it, what to know before using it, and its first rows. Not its
    bytes.
    """
    return [{"id": file.id, "name": file.name, "size": len(file.data), "rows": file.rows,
             "source_rows": file.source_rows, "columns": file.columns, "source": file.source, "steps": file.steps,
             "notes": file.notes, "partial": file.partial, "is_computed": file.is_computed, "checked": file.checked,
             "preview": file.preview} for file in answer.files]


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


def _suggested_json(answer: Any) -> list[dict[str, Any]]:
    """
    The changes to the code an answer suggests, for the editor to draw in the file.
    """
    return [{"function": change.function, "file": change.file, "start": change.start, "old": list(change.old),
             "new": list(change.new), "why": change.why} for change in answer.suggested]


def turn_json(view: Any, answer: Any, number: int) -> dict[str, Any]:
    """
    One question and its answer as the page draws it: the question, what the page showed when it was asked (the
    focus's chips, [] for none), who answered, the answer's markdown as nodes
    (its [n] markers the refs of the calls it cites), the findings, the plan as it left it, every tool call, the
    charts, the files it made, the case of an investigation, the changes to the code it suggests, the numbers, what's worth running next (each as the page's command), the questions the user may ask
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
            "pages": _pages_json(answer), "files": _files_json(answer), "case": case_json(answer.case),
            "suggested": _suggested_json(answer), "numbers": _numbers_json(answer), "next": next_calls, "stopped": answer.stopped, "error": answer.error,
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
    The page's agent as it's set up: one AgentView (made from the server's settings when first asked for, or the one
    given), whose model, toolkits and commands every session starts with. It answers nothing itself: each session
    (agent_sessions.py) answers with a twin of it.
    """

    def __init__(self, runner: Any, view: Any = None):
        self.runner = runner
        self._view = view
        self._making = threading.Lock()
        self._changing = threading.Lock()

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
                                       subagents=settings.agent_helpers,
                                       **{name: value for name, value in options.items() if value})
            return self._view

    def view_beside(self) -> Any:
        """
        An AgentView for a new session: the same model and toolkits, with a conversation, a guard and clients of its
        own.
        """
        from ..agent import AgentView
        from ..agent.sessions import agent_beside

        view = self.view
        with self._changing:
            twin = agent_beside(view.core)
        return AgentView(twin, mode="html", progress="off", max_rows=view.max_rows)

    def setup(self) -> dict[str, Any]:
        """
        What the page opens with: the model, the services it reads, the questions to start with, the region and the
        commands.
        """
        core = self.view.core
        return {"model": _model_json(core), "toolkits": [_toolkit_json(each) for each in core.toolkits
                                                          if each.reads],
                "suggestions": _suggestions(core), "region": core.region, **commands_json(core)}

    def commands(self) -> dict[str, Any]:
        """
        The commands the agent can run, as the page offers them.
        """
        return commands_json(self.view.core)

    def checked_question(self, question: str) -> str:
        """
        A question's text, tidied; CantAsk for an empty or overlong one.
        """
        text = (question or "").strip()
        if not text:
            raise CantAsk("Type a question first.")
        if len(text) > QUESTION_MOST:
            raise CantAsk(f"That question is {len(text):,} characters long: ask it in at most {QUESTION_MOST:,}.")
        return text

    def checked_command(self, text: str, service: str, target: str) -> dict[str, str]:
        """
        What an agent's ask() is passed for a command on a page's service and thing ({} for a plain question), checked
        before anything starts: CantAsk for a command the agent can't run, or one that needs a target and has none.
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

    def focus(self, focus: Any, *, is_bad: bool = False) -> dict[str, Any]:
        """
        A page's focus as the drawer shows it: its chips, the line the model is told, and the questions worth asking
        about it (worked out by rules, so asking costs nothing), led by what's wrong when the page says something is.
        reads is whether the agent has tools for the page's service: without them it's only asked about what the page
        says, since that's all it has.
        """
        from ..agent.prompt import looking_at
        from ..agent.window.drawer import focus_questions

        reads = any(toolkit.name == focus.service for toolkit in self.view.core.toolkits)
        shown = focus if reads else dataclasses.replace(focus, service="")
        return {"chips": focus.chips(), "told": looking_at(focus), "questions": focus_questions(shown, is_bad=is_bad), "reads": reads}

    def use_model(self, provider: str, model: str, **given: str) -> dict[str, Any]:
        """
        Switches the model new sessions answer with (made at once, so a missing key or package says so here). The ones
        there are keep theirs.
        """
        settings = {name: value for name, value in given.items() if value}
        from .._kit.errors import _Hint

        view = self.view
        try:
            with self._changing:
                view.core.use_model(provider or None, model or None, **settings)
        except (_Hint, ImportError, ValueError) as exc:
            raise CantAsk(str(exc)) from exc
        return self.setup()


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
    'errors', 'code', 'folder', 'file', ...), the region, its parts, and what the page itself says about it (its
    verdict, in its own words) with that verdict's tone ('bad', 'warn', 'ok').
    """

    service: str
    kind: str
    region: str = ""
    parts: list[FocusPartRequest] = []
    says: str = ""
    tone: str = ""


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
                 place=FOCUS_PLACES[service], says=asked.says[:FOCUS_SAYS_MOST])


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
    What a route answers: the work's result, or its refusal in words (400; 409 while a session is answering, 404 for
    one there isn't).
    """
    from ..agent.sessions import SessionBusy, SessionGone, SessionProblem

    try:
        return work()
    except CantAsk as exc:
        raise _refused(exc) from exc
    except SessionProblem as exc:
        status = _CONFLICT if isinstance(exc, SessionBusy) else (_NOT_FOUND if isinstance(exc, SessionGone) else 400)
        raise HTTPException(status_code=status, detail=str(exc)) from exc


def add_agent_routes(app: FastAPI, chats: AgentChats, check_token: Callable[..., None]) -> None:
    """
    GET /api/agent/setup and /api/agent/commands, POST /api/agent/focus and /api/agent/model (see the module's
    docstring); the sessions' own routes are agent_sessions.py's. 400 for what can't be done.
    """

    @app.get("/api/agent/setup", dependencies=[Depends(check_token)])
    def setup() -> dict[str, Any]:
        return chats.setup()

    @app.post("/api/agent/focus", dependencies=[Depends(check_token)])
    def focus(asked: FocusRequest) -> dict[str, Any]:
        return _or_refused(lambda: chats.focus(page_focus(asked), is_bad=asked.tone == BAD_TONE))

    @app.get("/api/agent/commands", dependencies=[Depends(check_token)])
    def commands() -> dict[str, Any]:
        return chats.commands()

    @app.post("/api/agent/model", dependencies=[Depends(check_token)])
    def model(asked: ModelRequest) -> dict[str, Any]:
        return _or_refused(lambda: chats.use_model(
            asked.provider, asked.model, endpoint=asked.endpoint, api_key=asked.api_key,
            deployment=asked.deployment, api_version=asked.api_version))
