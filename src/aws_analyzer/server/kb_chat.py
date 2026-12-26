"""
Bedrock chat for the page (the Chat page, #/bedrock_kb/chat, and the Chat tab of a knowledge base's page): a
conversation with a knowledge base, the answer streamed as it's written. What the notebook's chat window does through ipywidgets, the page does with what this
module serves:

- GET /api/bedrock_chat/choices: the knowledge bases in the region and the text models to answer with, from the
  analyzer's cached ListKnowledgeBases and ListFoundationModels (`choices`).
- GET /api/bedrock_chat/files?kb=: a knowledge base's indexed files, to ask only some of them, from the analyzer's
  cached ListDataSources and ListKnowledgeBaseDocuments (`files`).
- POST /api/bedrock_chat/ask: a question, as a job (jobs.py) whose events are 'text' (the answer so far, while
  RetrieveAndGenerateStream writes it, as text and as its markdown's tree), 'turn' (the answer as the page draws it: `turn_json`), 'note' and 'done'.
  DELETE /api/jobs/<id> stops it, at the next piece of text.
- GET /api/bedrock_chat/chats/<id>: a conversation's turns so far, and the job of the question it's still answering, so a
  reloaded page, or a knowledge base's Chat tab come back to, draws it again and follows the answer.
- GET /api/bedrock_chat/settings: every setting this boto3 can send with RetrieveAndGenerate (the analyzer's
  request_schema(), as the notebook's Settings tab offers them), each with its plain-English help, and the ones a
  question starts with. A question carries the page's settings, checked before it's sent (`settings_of`).

Each conversation is a BedrockChatView of its own beside the service's main one, on the same analyzer (its caches are
shared), keeping its answers and Bedrock's session, so a question follows up on the ones before it, as ask() does in
a notebook. One question at a time per conversation. Conversations are forgotten CHAT_HOURS after their last question,
at most CHATS_HELD of them. Nothing here writes to AWS: RetrieveAndGenerate and Retrieve only read and generate text.
"""

from __future__ import annotations

import logging
import secrets
import threading
import time
import traceback
from dataclasses import dataclass, field
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel

from .._kit.blockjson import _report_json
from .._kit.datasets import json_value
from .._kit.blocks import _Findings, _Note
from .._kit.errors import _error_code, _Hint
from .._kit.themes import _theme_name
from .jobs import DONE, FAILED, STOPPED, Job, JobStopped
from .notifications.errands import CHAT, Errand, Outcome, first_words, quoted

log = logging.getLogger("aws_analyzer.server")
SERVICE = "bedrock_chat"
CHAT_HOME = "bedrock_kb"
CHAT_PAGE = f"#/{CHAT_HOME}/chat"
CHAT_HOURS = 6
CHATS_HELD = 30
TEXT_EVERY = 0.1
QUESTION_MOST = 4_000
_SECONDS_PER_HOUR = 3600


class CantAsk(LookupError):
    """
    A question that can't be asked: none given, a conversation that's gone, or one still answering. The message says
    which, in words for the page.
    """


class ChatGone(CantAsk):
    """
    The conversation isn't kept any more: the server restarted, or it was idle for CHAT_HOURS.
    """


class ChatBusy(CantAsk):
    """
    The conversation is still answering its last question.
    """


@dataclass(frozen=True)
class Question:
    """
    What the page asks: the question, the conversation it follows up on ('' for a new one), the knowledge base and
    model ('' for the View's default), whether to only search (Retrieve) rather than answer, the settings sent with it
    ({name: value}; None keeps the conversation's), and the only files to look in (their s3:// paths; none for all).
    """

    text: str
    chat: str = ""
    kb: str = ""
    model: str = ""
    retrieve_only: bool = False
    settings: dict[str, Any] | None = None
    files: tuple[str, ...] = ()


@dataclass
class Conversation:
    """
    One conversation: its ID, its View (answers, session, settings), the lock that keeps it to one question at a
    time, when it was last asked, and the job answering its question, None between questions.
    """

    view: Any
    id: str = field(default_factory=lambda: secrets.token_urlsafe(9))
    lock: threading.Lock = field(default_factory=threading.Lock)
    used: float = field(default_factory=time.monotonic)
    job: Job | None = None


def answer_outcome(answer: Any, question: str) -> Outcome:
    """
    How a question ended, as its notification says it: how the answer begins, or how many passages a search found.
    """
    if answer.retrieve_only:
        passages = "1 passage" if len(answer.sources) == 1 else f"{len(answer.sources)} passages"
        return Outcome(False, f"Your search for {quoted(question)} found {passages}", action="Read them")
    return Outcome(False, f"Your knowledge base answered {quoted(question)}", first_words(answer.text),
                   action="Read it")


def _asking_json(job: Job | None) -> dict[str, Any] | None:
    """
    The question being answered, for a page that opens its conversation meanwhile: its job to follow, its words and
    whether it only searches; None when nothing is.
    """
    if job is None:
        return None
    return {"job": job.id, "question": job.arguments["question"], "retrieve_only": job.command == "retrieve"}


def _kb_json(kb: Any) -> dict[str, Any]:
    return {"id": kb.id, "name": kb.name or kb.id, "status": kb.status, "description": kb.description}


def _model_json(model: Any) -> dict[str, Any]:
    return {"id": model.invoke_id or model.id, "foundation": model.id, "name": model.name or model.id,
            "provider": model.provider, "via": model.via}


def _file_json(file: Any) -> dict[str, Any]:
    return {"uri": file.uri, "name": file.name, "folder": file.folder, "source": file.source,
            "is_partial": file.is_partial}


def field_json(field_: Any) -> dict[str, Any]:
    """
    A setting as the page's Settings panel offers it: its key, label, help, group, kind and what it takes (choices,
    range), where it goes in the request, the value a new row starts with, and whether it's one of the common ones.
    """
    return {"key": field_.key, "label": field_.label or field_.key, "doc": field_.doc, "group": field_.group,
            "kind": field_.kind, "choices": list(field_.choices), "low": field_.low, "high": field_.high,
            "where": field_.where, "default": json_value(field_.default), "common": field_.common,
            "placeholder": field_.placeholder, "container": field_.container}


def settings_of(core: Any, given: dict[str, Any]) -> dict[str, Any]:
    """
    The settings a question is sent with, each checked and converted as set() does ('0.2' -> 0.2, 'hybrid' ->
    'HYBRID'); CantAsk says every problem at once.
    """
    from ..bedrock_chat.analysis.request import normalize_settings

    try:
        return normalize_settings(given, core.schema())
    except ValueError as exc:
        raise CantAsk(f"Check the settings: {exc}") from exc


def _called_as(core: Any, model: str) -> str:
    """
    What a model is asked with (its ID, or the inference profile that serves it), from a short name such as the
    default's; the name as it is when it can't be resolved.
    """
    try:
        return core.resolve_model(model)[0]
    except (ValueError, ClientError, BotoCoreError):
        return model


def _aws_words(exc: Exception, view: Any) -> str:
    """
    What a failed read or question says on the page: the View's explanation of an AWS error, or the hint's words.
    """
    if isinstance(exc, ClientError):
        message = exc.response.get("Error", {}).get("Message", "")
        return f"{_error_code(exc)}: {view._explain(_error_code(exc), message)}"
    if isinstance(exc, BotoCoreError):
        return f"Couldn't reach AWS: {exc}"
    return str(exc)


def turn_blocks(view: Any, answer: Any) -> list[Any]:
    """
    What the page draws under a question: the answer with its cited spans and [n] markers (none for a search), what
    to look at (findings), and the sources.
    """
    from ..bedrock_chat.blocks import _Answer, _Sources

    blocks: list[Any] = [] if answer.retrieve_only else [_Answer(answer.text, answer.citations)]
    blocks.append(_Findings(view._findings(answer), empty="Nothing to look at: the answer is grounded in what "
                                                         "its sources say."))
    if answer.sources:
        blocks.append(_Sources(answer))
    blocks += [_Note(note) for note in answer.notes]
    return blocks


def turn_json(view: Any, answer: Any, number: int, max_rows: int) -> dict[str, Any]:
    """
    One question and its answer as the page draws it: the question, the knowledge base and model it went to, the
    numbers under it (grounded share, sources cited, estimated cost, seconds), whether it was streamed, the settings
    it was sent with, the only files it looked in (none for all), its markdown as written (`text`) and with its [n]
    citations (`marked`, what a download holds), and the answer's blocks as a report (turn_blocks, drawn by the page's report components).
    """
    from ..bedrock_chat.blocks import marked_text
    from ..bedrock_chat.style import _LOOK

    report = _report_json(turn_blocks(view, answer), max_rows, _LOOK, theme=_theme_name())
    return {"number": number, "question": answer.question, "retrieve_only": answer.retrieve_only,
            "kb": {"id": answer.kb_id, "name": answer.kb_name or answer.kb_id},
            "model": "" if answer.retrieve_only else view._model_label(answer.model),
            "grounded": None if answer.retrieve_only else round(answer.grounded_share, 3),
            "cited": len(answer.cited), "sources": len(answer.sources), "cost": view._cost_text(answer),
            "seconds": round(answer.seconds, 2), "streamed": answer.streamed, "text": answer.text,
            "files": list(answer.files),
            "marked": marked_text(answer),
            "settings": {key: json_value(value) for key, value in answer.settings.items()}, "report": report}


class _TextSender:
    """
    What the analyzer's on_text becomes while a question streams: it checks Stop first (raising JobStopped, which
    ends the stream where it is), then sends the answer so far, at most every TEXT_EVERY seconds.
    """

    def __init__(self, job: Job):
        self.job = job
        self.sent_at = 0.0

    def seen(self, text: str) -> None:
        from ..bedrock_chat.blocks import written_so_far

        if self.job.stop.is_set():
            raise JobStopped
        now = time.monotonic()
        if now - self.sent_at < TEXT_EVERY:
            return
        self.sent_at = now
        self.job.add("text", {"text": text, "blocks": written_so_far(text)})


class KbChats:
    """
    The page's conversations with knowledge bases, each on a View of its own beside the runner's main bedrock_chat
    View, its questions run as jobs on the runner's board.
    """

    def __init__(self, runner: Any):
        self.runner = runner
        self._chats: dict[str, Conversation] = {}
        self._lock = threading.Lock()

    def choices(self, *, refresh: bool = False) -> dict[str, Any]:
        """
        The knowledge bases in the region and the text models to answer with, the default model first, and what
        couldn't be read (as words, so the page can still offer what was).
        """
        from ..bedrock_chat import DEFAULT_MODEL

        core = self.runner.core(SERVICE)
        view = self.runner.view_beside(SERVICE)
        answer: dict[str, Any] = {"region": view._region(), "kbs": [], "models": [], "problems": [],
                                  "default_model": str(core.default_model or DEFAULT_MODEL)}
        try:
            answer["kbs"] = [_kb_json(kb) for kb in core.knowledge_bases(refresh=refresh)]
        except (ClientError, BotoCoreError) as exc:
            answer["problems"].append(f"Couldn't list the knowledge bases: {_aws_words(exc, view)}")
        try:
            answer["models"] = [_model_json(model) for model in core.models(refresh=refresh)]
        except (ClientError, BotoCoreError) as exc:
            answer["problems"].append(f"Couldn't list the models: {_aws_words(exc, view)}")
        if answer["models"]:
            answer["default_model"] = _called_as(core, answer["default_model"])
        return answer

    def files(self, kb: str, *, refresh: bool = False) -> dict[str, Any]:
        """
        A knowledge base's indexed files, by path, to ask only some of them, and what the list leaves out (`note`).
        CantAsk says why when they can't be listed.
        """
        from ..bedrock_chat.analysis.choices import file_choices, unlisted_note

        core = self.runner.core(SERVICE)
        try:
            kb_id = core.resolve(kb)
            listing = core.files(kb_id, refresh=refresh)
            names = core.data_source_names(kb_id)
        except (ClientError, BotoCoreError, _Hint, ValueError) as exc:
            raise CantAsk(f"Couldn't list the files: {_aws_words(exc, self.runner.view_beside(SERVICE))}") from exc
        return {"kb": kb_id, "files": [_file_json(file) for file in file_choices(listing, names)],
                "note": unlisted_note(listing, names)}

    def settings(self) -> dict[str, Any]:
        """
        Every setting a question can be sent with, in the order the notebook's Settings tab shows them, and the ones
        a new conversation starts with.
        """
        from ..bedrock_chat.helpers import DEFAULT_SETTINGS

        core = self.runner.core(SERVICE)
        schema = core.schema()
        starting = settings_of(core, DEFAULT_SETTINGS)
        return {"fields": [field_json(each) for each in schema.fields.values()], "boto": schema.boto,
                "starting": {key: json_value(value) for key, value in starting.items()}}

    def turns(self, chat_id: str) -> dict[str, Any]:
        """
        A conversation's turns so far, oldest first, and the question it's still answering (read first, so an answer
        that comes in meanwhile is in one or the other); CantAsk when it's gone.
        """
        chat = self._chat(chat_id)
        asking = _asking_json(chat.job)
        view = chat.view
        turns = [turn_json(view, answer, number, self.runner.settings.max_rows)
                 for number, answer in enumerate(view.answers, 1)]
        return {"chat": chat.id, "kb": view.kb or "", "model": view.model or "", "turns": turns,
                "asking": asking}

    def ask(self, question: Question) -> tuple[Conversation, Job]:
        """
        Starts a question as a job and returns its conversation (a new one when `chat` is empty or another knowledge
        base is asked) and the job, at once. CantAsk first, before anything starts, when it can't be asked.
        """
        text = question.text.strip()
        if not text:
            raise CantAsk("Type a question first.")
        if len(text) > QUESTION_MOST:
            raise CantAsk(f"That question is {len(text):,} characters long: Bedrock takes at most "
                          f"{QUESTION_MOST:,}, so shorten it.")
        settings = None if question.settings is None else settings_of(self.runner.core(SERVICE), question.settings)
        chat = self._chat(question.chat) if question.chat else self._new_chat()
        if not chat.lock.acquire(blocking=False):
            raise ChatBusy("This conversation is still answering: wait for it, or press Stop.")
        chat.used = time.monotonic()
        job = Job(SERVICE, "retrieve" if question.retrieve_only else "ask", f"ask({text!r})", {"question": text},
                  shown=False, errand=Errand(CHAT, CHAT_HOME, f"Answer to {quoted(text)}", CHAT_PAGE))
        chat.job = job
        try:
            self.runner.jobs.start(job, lambda started: self._answer(started, chat, question, text, settings))
        except BaseException:
            chat.job = None
            chat.lock.release()
            raise
        return chat, job

    def _new_chat(self) -> Conversation:
        chat = Conversation(self.runner.view_beside(SERVICE))
        with self._lock:
            self._forget_old()
            self._chats[chat.id] = chat
        return chat

    def _chat(self, chat_id: str) -> Conversation:
        with self._lock:
            chat = self._chats.get(chat_id)
        if chat is None:
            raise ChatGone("That conversation is gone (the server restarted, or it was idle for hours): start a new "
                          "one.")
        return chat

    def _forget_old(self) -> None:
        cutoff = time.monotonic() - CHAT_HOURS * _SECONDS_PER_HOUR
        idle = [chat_id for chat_id, chat in self._chats.items() if chat.used < cutoff and not chat.lock.locked()]
        for chat_id in idle:
            del self._chats[chat_id]
        oldest = sorted(self._chats.values(), key=lambda chat: chat.used)
        for chat in oldest[:max(0, len(oldest) - CHATS_HELD + 1)]:
            if not chat.lock.locked():
                del self._chats[chat.id]

    def _point_at(self, view: Any, question: Question) -> None:
        """
        Points the conversation's View at the knowledge base, files and model asked for; another knowledge base starts
        the conversation over, since a Bedrock session belongs to one.
        """
        kb_id = view.core.resolve(question.kb) if question.kb else ""
        if kb_id and kb_id != view.kb:
            view._use_kb(kb_id)
        view.picked_files = list(question.files)
        if question.model:
            view.model = question.model

    def _answer(self, job: Job, chat: Conversation, question: Question, text: str,
                settings: dict[str, Any] | None) -> None:
        """
        A question's work, on a job's worker thread: the answer streamed as it's written, then the turn; a note
        instead when it can't be answered; stopped when Stop reached the stream.
        """
        view, state = chat.view, DONE
        try:
            self._point_at(view, question)
            if settings is not None:
                view.values = settings
            sender = _TextSender(job)
            answer = view._turn(text, None if question.retrieve_only else sender.seen,
                                retrieve_only=question.retrieve_only)
            job.outcome = answer_outcome(answer, text)
            job.add("turn", {"chat": chat.id,
                             "turn": turn_json(view, answer, len(view.answers), self.runner.settings.max_rows)})
        except JobStopped:
            state = STOPPED
            job.add("note", {"text": "Stopped: the answer so far isn't kept, and the next question starts from the "
                                     "ones before this one.", "level": "warn"})
        except (ClientError, BotoCoreError, _Hint, ValueError) as exc:
            state = FAILED
            job.add("note", {"text": _aws_words(exc, view), "level": "warn"})
        except Exception as exc:  # noqa: BLE001 - the server's guard: the page gets a note, the log the traceback
            state = FAILED
            log.error("bedrock_chat question failed:\n%s", traceback.format_exc())
            job.add("note", {"text": f"The question stopped with {type(exc).__name__}: {exc}. The details are in the "
                                     "terminal running aws-analyzer serve.", "level": "warn"})
        finally:
            chat.job = None
            chat.lock.release()
            job.finish(state)


class AskRequest(BaseModel):
    """
    POST /api/bedrock_chat/ask's body: the question, the conversation it follows up on, the knowledge base and model,
    whether to only search, the settings to send it with, and the only files to look in.
    """

    question: str
    chat: str = ""
    kb: str = ""
    model: str = ""
    retrieve_only: bool = False
    settings: dict[str, Any] | None = None
    files: list[str] = []


_CONFLICT = 409
_GONE = 404


def _add_files_route(app: FastAPI, chats: KbChats, check_token: Callable[..., None]) -> None:
    """
    GET /api/bedrock_chat/files?kb=[&refresh=true]: 400 when a knowledge base's files can't be listed.
    """

    @app.get("/api/bedrock_chat/files", dependencies=[Depends(check_token)])
    def files(kb: str, refresh: bool = False) -> dict[str, Any]:
        try:
            return chats.files(kb, refresh=refresh)
        except CantAsk as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc


def add_chat_routes(app: FastAPI, chats: KbChats, check_token: Callable[..., None]) -> None:
    """
    GET /api/bedrock_chat/choices[?refresh=true], GET /api/bedrock_chat/files, GET /api/bedrock_chat/settings,
    POST /api/bedrock_chat/ask and GET /api/bedrock_chat/chats/<id> (see the module's docstring). 400
    for a question that can't be asked, 404 for a conversation that's gone, 409 while it's still answering.
    """

    _add_files_route(app, chats, check_token)

    @app.get("/api/bedrock_chat/choices", dependencies=[Depends(check_token)])
    def choices(refresh: bool = False) -> dict[str, Any]:
        return chats.choices(refresh=refresh)

    @app.get("/api/bedrock_chat/settings", dependencies=[Depends(check_token)])
    def settings() -> dict[str, Any]:
        return chats.settings()

    @app.post("/api/bedrock_chat/ask", dependencies=[Depends(check_token)])
    def ask(asked: AskRequest) -> dict[str, Any]:
        question = Question(asked.question, chat=asked.chat, kb=asked.kb, model=asked.model,
                            retrieve_only=asked.retrieve_only, settings=asked.settings, files=tuple(asked.files))
        try:
            chat, job = chats.ask(question)
        except ChatBusy as exc:
            raise HTTPException(status_code=_CONFLICT, detail=str(exc)) from exc
        except ChatGone as exc:
            raise HTTPException(status_code=_GONE, detail=str(exc)) from exc
        except CantAsk as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"chat": chat.id, "job": job.summary()}

    @app.get("/api/bedrock_chat/chats/{chat_id}", dependencies=[Depends(check_token)])
    def turns(chat_id: str) -> dict[str, Any]:
        try:
            return chats.turns(chat_id)
        except ChatGone as exc:
            raise HTTPException(status_code=_GONE, detail=str(exc)) from exc
