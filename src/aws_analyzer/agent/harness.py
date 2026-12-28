"""
The agent loop: LangChain's deepagents, built once with the model, the tools and the system prompt, and one
question streamed through it (stream_turn), counting the model's calls and tokens and stopping when asked or out of
time. What changes how the agent works rather than what it can read (a subagent, a middleware, another memory)
goes in build_graph(); everything about LangGraph's messages stays in this file.

HIDDEN_TOOLS are deepagents' tools the model never sees (see _hide_tools). PLAN_TOOL is LangChain's write_todos (its
TodoListMiddleware, which deepagents doesn't add by itself): the model writes a short plan before it reads anything
(_PlanFirst makes the first model call of each question call it) and ticks it off as it goes, and _RecordPlan keeps
each version on the question and tells its listener, so the chat window and the report show it. _PLAN_PROMPT and _PLAN_TOOL_TEXT replace the middleware's own instructions, which
are written for coding tasks and run to about a thousand tokens. FILE_TOOLS are deepagents' file tools (with
the parameter a call's line names first): with a Python workspace they work on its files (workspace/files.py), and
_RecordFileTools counts each call against the question's budget and records it like the toolkits' tools.

A question pauses when a tool asks the user about a big read (pause_for: LangGraph's interrupt, kept with the
conversation by the checkpointer): the stream ends, pauses() lists what's waiting, and resume_turn() goes on with the
user's choices.

An investigator (build_investigator, investigate) is a second, smaller loop the investigate tool runs for one task:
LangChain's create_agent with one service's tools and instructions of its own, no plan, no file tools and no memory of
the conversation (it keeps no checkpoints), so what it reads stays out of the main model's context and only its
conclusion goes back. Its model messages are counted on the question like the main loop's (_Run.count_model).

A conversation too long for the model's window is summarized by deepagents, with a model call of its own inside the
agent's next one. Its reply never reaches the stream's updates, so _SummaryCounter, a callback on every stream, counts
it on the question it was made for: without it a summary would cost nothing and pass the dollar limit unseen.

A question ends with the model's reply (reply=True): LangChain's ToolStrategy with REPLY_SCHEMA, which makes the model
call final_answer (REPLY_TOOL) with the answer's markdown and its findings, read from the stream by _stream() into
the answer. ToolStrategy makes the model call a tool on every turn (tool_choice "any"), which a few models can't
(some on Amazon Bedrock): for them _reply_when_able drops it, and they answer in a message as before, without
findings. So does a model that writes its answer as a message anyway.
"""

from __future__ import annotations

import functools
import inspect
import time
from dataclasses import dataclass
from typing import Any, Callable, Iterable
from uuid import UUID

from deepagents import create_deep_agent
from langchain.agents import create_agent
from langchain.agents.middleware import TodoListMiddleware
from langchain.agents.middleware.types import AgentMiddleware
from langchain.agents.structured_output import OutputToolBinding, ToolStrategy
from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.messages import ToolMessage
from langchain_core.tools import StructuredTool
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command, interrupt

from .._kit.text import _clip
from .answers import REPLY_TOOL, AgentAnswer, AgentStep, ToolCall, parse_plan, parse_reply
from .follow_ups import parse_follow_ups, reply_schema
from .budget import _REFUSED, _Refused, _Run, check_budget
from .llm import answer_cost, explain_model_error
from .memory import memory_middleware, with_memory

HIDDEN_TOOLS = frozenset({"task", "execute"})
PLAN_TOOL = "write_todos"
_PLAN_PROMPT = """## Your plan (`write_todos`)

Start every question by writing a short plan with `write_todos`, before any other tool: one to six steps, each a few
plain words saying what you'll check ("check every function's health", "read orders-etl's errors", "read the code
where it fails"); a question one tool call answers gets a one-step plan. The user sees it as a checklist that ticks
off as you work. Mark a step in_progress when you start it and completed as soon as it's done, add or drop steps when
what you find changes the plan, and never call `write_todos` twice in one turn. The plan isn't the answer: give the
answer after your last `write_todos` call."""
_PLAN_TOOL_TEXT = ("Writes your plan for the question as a checklist the user sees: the whole list each time, every "
                   "step with its status (pending, in_progress or completed). Call it first for every question, "
                   "then again as steps finish.")
FILE_TOOLS = {"ls": "path", "read_file": "file_path", "write_file": "file_path", "edit_file": "file_path",
              "glob": "pattern", "grep": "pattern", "delete": "file_path"}
_FILE_SUMMARY_CHARACTERS = 80
_FILE_RESULT_CHARACTERS = 4000
_OVERTIME_SECONDS = 60
_WRAP_UP_STEPS = 8
_CACHE_WRITE_KEYS = ("cache_creation", "ephemeral_5m_input_tokens", "ephemeral_1h_input_tokens")
_WRAP_UP_SECONDS = 90
_WRAP_UP = ("[The user pressed stop before you finished. Don't read anything more: your tools won't run. Answer the "
            "question now from what your tools already returned, and say what you didn't get to check.]")
_REPLIED = "Your answer is with the user."
_FORCED_CHOICE = "any"
_NAMED_CHOICE = "tool"
_INVESTIGATION_STEPS = 40
_HUMAN_MESSAGES = ("HumanMessage", "HumanMessageChunk")
_AI_MESSAGES = ("AIMessage", "AIMessageChunk")
_SUMMARY_SOURCE = "summarization"


def new_checkpointer() -> Any:
    """
    Where the conversations are kept: LangGraph's InMemorySaver, for as long as the kernel runs.
    """
    return InMemorySaver()


def build_graph(model: Any, tools: list[Callable[..., Any]], system_prompt: str, *,  # noqa: PLR0913
                hidden: Iterable[str] = HIDDEN_TOOLS, backend: Any = None, notes: Any = None,
                current_run: Callable[[], _Run] | None = None, plan: bool = True, checkpointer: Any = None,
                reply: bool = True, follow_ups: bool = True) -> Any:
    """
    The deepagents agent: the model, the tools, the instructions and a memory of each conversation (`checkpointer`,
    by default a new InMemorySaver, keyed by the thread ID each question is asked in). `hidden` are deepagents' own
    tools the model is never shown. `backend` is where its file tools keep their files (the Python workspace's, from
    workspace/files.py; by default deepagents' own in-memory files). `notes` is the agent's memory between
    conversations (memory.py's backend, or None): its file tools reach it at MEMORY_FOLDER, and its notes go in the
    prompt when a conversation starts. With a backend or notes and `current_run` (the question being answered),
    each file tool call is recorded on it and counted against its budget. With `plan`, the model has write_todos
    (PLAN_TOOL) to write its plan, and with `current_run` it writes one first for every question (_PlanFirst),
    which is kept on the run. With `reply`, it answers by
    calling final_answer (REPLY_SCHEMA: the answer and its findings, and with `follow_ups` the questions to ask next)
    when it can.
    """
    if notes is not None:
        backend = with_memory(backend, notes)
    middleware = [_hide_tools(set(hidden))]
    if notes is not None:
        middleware.append(memory_middleware(backend))
    if plan:
        middleware.append(_planning())
        if current_run is not None:
            middleware.append(_PlanFirst(current_run))
            middleware.append(_RecordPlan(current_run))
    if current_run is not None and backend is not None:
        middleware.append(_RecordFileTools(current_run))
    extra: dict[str, Any] = {"backend": backend} if backend is not None else {}
    if reply:
        middleware.append(_reply_when_able())
        extra["response_format"] = _reply_format(follow_ups)
    return create_deep_agent(
        model=model,
        tools=_langchain_tools(tools),
        system_prompt=system_prompt,
        middleware=middleware,
        checkpointer=checkpointer if checkpointer is not None else new_checkpointer(),
        name="aws-analyzer",
        **extra,
    )


@dataclass
class Investigation:
    """
    How an investigator's loop ended: the conclusion it wrote ('' when it wrote none), why it stopped early
    ('stopped', 'time' or 'steps'; '' when it finished) and what went wrong with the model, when something did.
    """

    text: str = ""
    stopped: str = ""
    error: str = ""


def build_investigator(model: Any, tools: list[Callable[..., Any]], system_prompt: str, *, name: str) -> Any:
    """
    An investigator's loop: the model with one service's tools and its own instructions (LangChain's create_agent, so
    it has no plan, file tools or subagents of its own), keeping no checkpoints: each task starts from nothing.
    """
    return create_agent(model=model, tools=_langchain_tools(tools), system_prompt=system_prompt, checkpointer=False,
                        name=f"aws-analyzer-{name}")


def investigate(graph: Any, task: str, *, run: _Run, provider: str = "") -> Investigation:
    """
    Runs one task through an investigator's loop (build_investigator) for the question `run`, from inside the tool
    call that handed it over, and returns how it ended. Each model message is counted on the question
    (run.count_model), and the loop ends early when the question was stopped or is out of time, or after
    _INVESTIGATION_STEPS steps. A model that fails gives its error (what it means with this `provider`) rather
    than raising.
    """
    found = Investigation()
    config = {"configurable": {"thread_id": f"investigation-{time.monotonic_ns()}"},
              "recursion_limit": _INVESTIGATION_STEPS}
    try:
        for update in graph.stream({"messages": [{"role": "user", "content": task}]}, config=config,
                                   stream_mode="updates"):
            for msg in _model_messages(update):
                _count_for(run, msg)
                if not _calls_tools(msg):
                    found.text = _message_text(msg) or found.text
            found.stopped = _stop_reason(run)
            if found.stopped:
                break
    except Exception as exc:  # noqa: BLE001
        if is_pause(exc):
            raise
        if type(exc).__name__ == "GraphRecursionError":
            found.stopped = "steps"
        else:
            found.error = explain_model_error(exc, provider)
    return found


def _count_for(run: _Run, message: Any) -> None:
    """
    Counts a model message made outside the main loop's stream (an investigator's, a summary's) on its question, one
    at a time: investigations run side by side, each on its own thread.
    """
    if run.count_model is None:
        return
    with run.counting:
        run.count_model(message)


def _object_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """
    A tool's JSON schema as every provider takes it: an object, with properties (an MCP server may leave them out).
    """
    return {**schema, "type": "object", "properties": schema.get("properties") or {}}


def _langchain_tools(tools: list[Callable[..., Any]]) -> list[Any]:
    """
    The tools as deepagents takes them: functions as they are, and an MCP server's tool (one with `mcp_schema`) as a
    StructuredTool with that JSON schema, so the model sees every detail of its arguments (enums, nested objects,
    descriptions) rather than what a Python signature can say.
    """
    if not any(hasattr(fn, "mcp_schema") for fn in tools):
        return tools
    made: list[Any] = []
    for fn in tools:
        schema = getattr(fn, "mcp_schema", None)
        if schema is None:
            made.append(fn)
            continue
        made.append(StructuredTool(name=fn.__name__, description=inspect.getdoc(fn) or fn.__name__,
                               args_schema=_object_schema(schema), func=fn))
    return made


class _SummaryCounter(BaseCallbackHandler):
    """
    Counts the model calls that summarize a long conversation on the question `run`. deepagents and LangChain mark
    each with lc_source 'summarization' in its metadata; every other call reaches the stream's updates, or an
    investigator's, and is counted there.
    """

    def __init__(self, run: _Run) -> None:
        self._run = run
        self._summaries: set[UUID] = set()

    def on_chat_model_start(self, serialized: dict[str, Any], messages: list[list[Any]], *, run_id: UUID,
                            metadata: dict[str, Any] | None = None, **_: Any) -> None:
        """
        Remembers a call that writes a summary, until it ends.
        """
        if (metadata or {}).get("lc_source") == _SUMMARY_SOURCE:
            self._summaries.add(run_id)

    def on_llm_end(self, response: Any, *, run_id: UUID, **_: Any) -> None:
        """
        Counts a summary's reply once it's whole.
        """
        if run_id not in self._summaries:
            return
        self._summaries.discard(run_id)
        for generation in response.generations[0]:
            _count_for(self._run, generation.message)

    def on_llm_error(self, error: BaseException, *, run_id: UUID, **_: Any) -> None:
        """
        Forgets a summary that failed: it returned no tokens to count.
        """
        self._summaries.discard(run_id)


def stream_turn(graph: Any, content: str, *, thread: str, run: _Run, answer: AgentAnswer,  # noqa: PLR0913
                model_prices: dict[str, tuple[float, ...]] | None = None,
                progress: Callable[..., None] | None = None, provider: str = "") -> str:
    """
    Streams one question (`content`) through the graph in the conversation `thread`, and returns the answer's
    text. Fills `answer` as it goes (model calls, tokens, the model that served it) and keeps `run.cost` current
    for the tools' cost budget, at model_prices= or, for a `provider` with list prices (Amazon Bedrock), those.
    The run's listener is told what the model says before calling tools (the tools tell it their own steps). Each step comes whole: the model isn't streamed token by token, which on Bedrock would
    need another permission (InvokeModelWithResponseStream).
    Stops when `run.stop` is set, the kernel is interrupted (the notebook's stop button: it keeps what it found) or
    the time budget is well past. Stopped by `run.stop` before it wrote an answer, it asks the model for one
    (_wrap_up). A model or loop that fails, whatever it raises, sets answer.error (what it means with this provider)
    and answer.exception instead of raising. A tool that asks the user about a big read ends the stream with no text
    yet: pauses() says what's waiting.
    """
    message = {"role": "user", "content": content}
    return _stream(graph, {"messages": [message]}, thread=thread, run=run, answer=answer, model_prices=model_prices,
                   progress=progress, provider=provider)


def resume_turn(graph: Any, choices: dict[str, str], *, thread: str, run: _Run,  # noqa: PLR0913
                answer: AgentAnswer, model_prices: dict[str, tuple[float, ...]] | None = None,
                progress: Callable[..., None] | None = None, provider: str = "") -> str:
    """
    Goes on with a paused question once the user has chosen: `choices` is each pause's ID (from pauses()) -> 'go',
    'smaller' or 'skip'. Streams the rest of the question like stream_turn(), and returns the answer's text.
    """
    command = Command(resume=choices)
    return _stream(graph, command, thread=thread, run=run, answer=answer, model_prices=model_prices,
                   progress=progress, provider=provider)


def pauses(graph: Any, thread: str) -> dict[str, dict[str, Any]]:
    """
    The pauses a question in the conversation `thread` waits on: each one's ID -> what its tool asked (a
    BigRead.as_value() dict). Empty when nothing waits.
    """
    state = graph.get_state({"configurable": {"thread_id": thread}})
    return {pause.id: dict(pause.value) for pause in getattr(state, "interrupts", ()) or ()
            if isinstance(pause.value, dict)}


def pause_for(value: dict[str, Any]) -> Any:
    """
    Pauses the question to ask the user (LangGraph's interrupt, with `value` kept with the conversation), from a tool
    while it runs; returns their choice once they've made it.
    """
    return interrupt(value)


def is_pause(exc: BaseException) -> bool:
    """
    Whether an exception is LangGraph leaving a tool to pause the question (its GraphBubbleUp), which must reach
    the agent loop rather than become the tool's error.
    """
    return any(cls.__name__ == "GraphBubbleUp" for cls in type(exc).__mro__)


def _stream(graph: Any, start: Any, *, thread: str, run: _Run, answer: AgentAnswer,  # noqa: PLR0913
            model_prices: dict[str, tuple[float, ...]] | None, progress: Callable[..., None] | None,
            provider: str) -> str:
    """
    Streams the graph from `start` (a question's message, or a Command going on after a pause): see stream_turn().
    """
    cost_of = functools.partial(answer_cost, model_prices=model_prices, provider=provider)
    count = functools.partial(_count_usage, answer=answer, base=answer.model, run=run, cost_of=cost_of)
    run.count_model = count
    steps = 0
    text = ""
    config = {"configurable": {"thread_id": thread}, "recursion_limit": run.budget.steps,
              "callbacks": [_SummaryCounter(run)]}
    try:
        for update in graph.stream(start, config=config, stream_mode="updates"):
            for msg in _model_messages(update):
                count(msg)
                if _calls_tools(msg):
                    _tell_thinking(msg, run)
                else:
                    text = _message_text(msg) or text
            text = _take_reply(update, answer) or text
            steps += 1
            if progress:
                progress(steps)
            reason = _stop_reason(run)
            if reason:
                answer.stopped = reason
                break
    except KeyboardInterrupt:
        answer.stopped = "stopped"
    except Exception as exc:  # noqa: BLE001
        answer.stopped = "steps" if type(exc).__name__ == "GraphRecursionError" else "error"
        answer.error = explain_model_error(exc, provider)
        answer.exception = exc
    asked_to_stop = answer.stopped == "stopped" and run.stop.is_set()
    if asked_to_stop and not text:
        text = _wrap_up(graph, config, count, answer)
    return text


def _wrap_up(graph: Any, config: dict[str, Any], count: Callable[[Any], None], answer: AgentAnswer) -> str:
    """
    The answer to a question the user stopped: one more turn in the same conversation, telling the model to answer
    from what its tools returned, each model message counted like the question's own (`count`) and its reply's
    findings put on `answer`. Every tool it calls anyway is refused (run.stop is set, so check_budget says
    so), and the turn ends after _WRAP_UP_STEPS steps or _WRAP_UP_SECONDS. A tool call the stop cut off is closed
    by deepagents before the model sees it. A wrap-up that fails, or is interrupted, leaves the answer without text
    and the stop as the reason, rather than an error the user didn't cause.
    """
    message = {"role": "user", "content": _WRAP_UP}
    deadline = time.monotonic() + _WRAP_UP_SECONDS
    text = ""
    try:
        for update in graph.stream({"messages": [message]}, config={**config, "recursion_limit": _WRAP_UP_STEPS},
                                   stream_mode="updates"):
            for msg in _model_messages(update):
                count(msg)
                if not _calls_tools(msg):
                    text = _message_text(msg) or text
            text = _take_reply(update, answer) or text
            if text or time.monotonic() > deadline:
                break
    except (KeyboardInterrupt, Exception):  # noqa: BLE001
        return text
    return text


def _calls_tools(message: Any) -> bool:
    """
    Whether a model message calls tools to read with: a call of final_answer alone is its reply, not a step.
    """
    return any(call.get("name") != REPLY_TOOL for call in getattr(message, "tool_calls", None) or [])


def _take_reply(update: Any, answer: AgentAnswer) -> str:
    """
    The answer's text from the model's reply when one LangGraph stream update carries it (final_answer's arguments,
    LangChain's structured_response), with its findings and follow-ups put on `answer`; '' when the update has none.
    A reply with no text leaves the text to the model's message, if it wrote one.
    """
    for node in (update or {}).values():
        reply = node.get("structured_response") if isinstance(node, dict) else None
        if reply is not None:
            text, answer.findings = parse_reply(reply)
            answer.follow_ups = parse_follow_ups(reply)
            return text
    return ""


def _model_messages(update: Any) -> list[Any]:
    """
    The model's messages in one LangGraph stream update, from every node in it.
    """
    return [msg for node in (update or {}).values() for msg in _update_messages(node)
            if type(msg).__name__ in _AI_MESSAGES]


def _cache_tokens(usage: dict[str, Any]) -> tuple[int, int]:
    """
    The input tokens a model message read from the prompt cache and wrote to it, from LangChain's usage_metadata:
    cache_read (OpenAI's priority_cache_read and flex_cache_read too), and cache_creation or, when the provider says
    how long each is kept, its ephemeral_5m and ephemeral_1h tokens (it sets cache_creation to 0 then).
    """
    details = usage.get("input_token_details") or {}
    read = sum(int(count or 0) for key, count in details.items() if key.endswith("cache_read"))
    write = sum(int(details.get(key) or 0) for key in _CACHE_WRITE_KEYS)
    return read, write


def _count_usage(message: Any, answer: AgentAnswer, base: str, run: _Run,
                 cost_of: Callable[..., float | None]) -> None:
    """
    Adds one model message to the answer: a model call, its tokens (and how many of its input tokens came from the
    prompt cache or went into it), and the model that served it, which for a deployment reads 'prod-gpt-4o
    (gpt-4o-2024-11-20)'. Keeps run.cost current for the tools' cost budget, at what cost_of(model, input_tokens,
    output_tokens, cache_read=, cache_write=) says the tokens so far cost.
    """
    answer.model_calls += 1
    usage = getattr(message, "usage_metadata", None) or {}
    answer.input_tokens += int(usage.get("input_tokens") or 0)
    answer.output_tokens += int(usage.get("output_tokens") or 0)
    read, write = _cache_tokens(usage)
    answer.cache_read_tokens += read
    answer.cache_write_tokens += write
    served = (getattr(message, "response_metadata", None) or {}).get("model_name")
    if served:
        answer.model = served if base in ("", served) else f"{base} ({served})"
    cost = cost_of(answer.model, answer.input_tokens, answer.output_tokens, cache_read=answer.cache_read_tokens,
                   cache_write=answer.cache_write_tokens)
    with run.lock:
        run.cost = cost or 0.0


def _tell_thinking(message: Any, run: _Run) -> None:
    """
    Tells the run's listener what the model said before the tools it's calling ("I'll check last night's errors
    first"), when it said anything.
    """
    thought = _message_text(message)
    if thought:
        run.tell(AgentStep("thinking", text=thought))


def _stop_reason(run: _Run) -> str:
    """
    Why the loop stops now: 'stopped' when run.stop is set, 'time' once the time budget is _OVERTIME_SECONDS past
    (the tools stopped at the budget, but the model kept going); '' to go on.
    """
    if run.stop.is_set():
        return "stopped"
    if run.elapsed > run.budget.seconds + _OVERTIME_SECONDS:
        return "time"
    return ""


def _update_messages(node: Any) -> list[Any]:
    """
    The messages a LangGraph stream update carries for one node (a list, or an Overwrite wrapping one).
    """
    if not isinstance(node, dict):
        return []
    messages = node.get("messages") or []
    messages = getattr(messages, "value", messages)
    return list(messages) if isinstance(messages, (list, tuple)) else [messages]


def _message_text(message: Any) -> str:
    """
    The text of a model message: its content when that's a string, else its text blocks joined.
    """
    content = getattr(message, "content", "")
    if isinstance(content, str):
        return content.strip()
    parts = [block.get("text", "") if isinstance(block, dict) else str(block)
             for block in content or [] if not isinstance(block, dict) or block.get("type") in ("text", None)]
    return "".join(parts).strip()


def _tool_name(tool: Any) -> str | None:
    """
    The name of a tool in a model request: a dict's "name", or a tool object's name.
    """
    if isinstance(tool, dict):
        return tool.get("name")
    return getattr(tool, "name", None)


def _hide_tools(names: set[str]) -> Any:
    """
    A deepagents middleware that keeps these tools away from the model (and refuses a call to one anyway):
    'task' (deepagents' general-purpose subagent, which the agent doesn't need) and 'execute' (shell commands, which
    the in-memory files deepagents uses can't run anyway).

    deepagents' HarnessProfile (excluded_tools, GeneralPurposeSubagentProfile(enabled=False)) does the same, but only
    through register_harness_profile, a registry for the whole Python process keyed by the model: registering one
    would also take these tools from any other deepagents agent the user builds on that model in the same kernel.
    This middleware applies to this agent only.
    """

    def visible(request: Any) -> Any:
        tools = [tool for tool in request.tools if _tool_name(tool) not in names]
        return request.override(tools=tools)

    def refused(request: Any) -> Any:
        name = request.tool_call.get("name")
        if name not in names:
            return None
        return ToolMessage(content=f"Error: {name} isn't available.",
                                    tool_call_id=request.tool_call.get("id") or "", name=name, status="error")

    class HideTools(AgentMiddleware):
        def wrap_model_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
            return handler(visible(request))

        async def awrap_model_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
            return await handler(visible(request))

        def wrap_tool_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
            return refused(request) or handler(request)

        async def awrap_tool_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
            return refused(request) or await handler(request)

    return HideTools()


def _tool_text(result: Any) -> str:
    """
    What a deepagents tool handed the model, as text: its ToolMessage's content, or the last message a Command adds.
    """
    content = getattr(result, "content", None)
    if content is None:
        added = (getattr(result, "update", None) or {}).get("messages") or []
        content = getattr(added[-1], "content", "") if added else ""
    return content if isinstance(content, str) else str(content)


def _begin_file_call(run: _Run, tool_call: dict[str, Any]) -> tuple[ToolCall, str | None]:
    """
    Records a file tool call on the question and tells its listener, then checks the budget: (the call, the refusal
    to hand the model instead of running it, or None).
    """
    name = tool_call.get("name") or ""
    call = ToolCall(name, dict(tool_call.get("args") or {}), first=FILE_TOOLS.get(name))
    run.record(call)
    with run.lock:
        used = sum(1 for c in run.calls if c.refused is None) - 1
    run.tell(AgentStep("tool", call=call))
    try:
        check_budget(run, used)
    except _Refused as exc:
        call.refused, call.summary = exc.reason, _REFUSED.get(exc.reason, "not run")
        run.tell(AgentStep("tool_done", call=call))
        return call, exc.message
    return call, None


def _end_file_call(run: _Run, call: ToolCall, result: Any, started: float) -> None:
    """
    Fills in a finished file tool call from what it handed the model, and tells the question's listener.
    """
    text = _tool_text(result)
    failed = getattr(result, "status", None) == "error" or text.lstrip().lower().startswith("error")
    call.seconds = time.monotonic() - started
    call.summary = _clip(text.strip().splitlines()[0] if text.strip() else "done", _FILE_SUMMARY_CHARACTERS)
    call.error = call.summary if failed else None
    call.result = {"output": _clip(text, _FILE_RESULT_CHARACTERS)}
    run.tell(AgentStep("tool_done", call=call))


class _RecordFileTools(AgentMiddleware):
    """
    A deepagents middleware that records each call of its file tools (FILE_TOOLS) on the question being answered
    (`current()`), as the toolkits' tools are (runtime.as_tool): counted against its budget (a call past it isn't run:
    the model is told why), told to its listener (the chat window) and listed in its report.

    It holds `current` on itself, as the ones below do, rather than being a class made for each agent around it:
    Python and LangGraph keep the classes they've looked at, and one made around an agent would keep that agent, and
    its AWS clients, for as long as the process runs.
    """

    def __init__(self, current: Callable[[], _Run]) -> None:
        super().__init__()
        self.current = current

    @staticmethod
    def _refusal(request: Any, message: str) -> Any:
        return ToolMessage(content=f"Error: {message}", tool_call_id=request.tool_call.get("id") or "",
                                    name=request.tool_call.get("name"), status="error")

    def wrap_tool_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
        if request.tool_call.get("name") not in FILE_TOOLS:
            return handler(request)
        run = self.current()
        call, refused = _begin_file_call(run, request.tool_call)
        if refused is not None:
            return self._refusal(request, refused)
        started = time.monotonic()
        result = handler(request)
        _end_file_call(run, call, result, started)
        return result

    async def awrap_tool_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
        if request.tool_call.get("name") not in FILE_TOOLS:
            return await handler(request)
        run = self.current()
        call, refused = _begin_file_call(run, request.tool_call)
        if refused is not None:
            return self._refusal(request, refused)
        started = time.monotonic()
        result = await handler(request)
        _end_file_call(run, call, result, started)
        return result


def _planning() -> Any:
    """
    LangChain's TodoListMiddleware, which gives the model write_todos, with instructions for this agent's questions
    (_PLAN_PROMPT, _PLAN_TOOL_TEXT). Its name replaces the one a deepagents model profile may add (OpenAI's Codex).
    """
    return TodoListMiddleware(system_prompt=_PLAN_PROMPT, tool_description=_PLAN_TOOL_TEXT)


def _keep_plan(run: _Run, tool_call: dict[str, Any]) -> None:
    """
    Keeps the plan a write_todos call wrote on the question, and tells its listener (the chat window) the whole list.
    """
    plan = parse_plan((tool_call.get("args") or {}).get("todos"))
    with run.lock:
        run.plan = plan
    run.tell(AgentStep("plan", plan=list(plan)))


def _can_name_tool(model: Any) -> bool:
    """
    Whether a chat model can be told which tool to call (tool_choice by name): only Amazon Bedrock's model class says
    it can't (supports_tool_choice_values without "tool").
    """
    choices = getattr(model, "supports_tool_choice_values", None)
    return choices is None or _NAMED_CHOICE in choices


def _is_first_call(messages: list[Any]) -> bool:
    """
    Whether no model message follows the conversation's last question: this model call starts the question's turn.
    """
    for message in reversed(messages):
        kind = type(message).__name__
        if kind in _HUMAN_MESSAGES:
            return True
        if kind in _AI_MESSAGES:
            return False
    return True


class _PlanFirst(AgentMiddleware):
    """
    A deepagents middleware that makes the first model call of each question call write_todos (PLAN_TOOL), so every
    answer has a plan the user sees, whichever model is asked. It leaves alone a question that has a plan already
    (the recheck turn), one being wrapped up after stop (_WRAP_UP), a later call of the turn (so a plan the tool
    refused isn't asked for again and again) and a model that can't be told which tool to call, which still has
    _PLAN_PROMPT. For that one call the reply's set shape (response_format) is left out, since ToolStrategy would
    replace the choice with "any", and its tool (final_answer) is offered as a plain tool in the place ToolStrategy
    puts it, so every call of the question sends the same tools (and Bedrock's prompt cache holds).
    """

    def __init__(self, current: Callable[[], _Run]) -> None:
        super().__init__()
        self.current = current

    def _must_plan(self, request: Any) -> bool:
        run = self.current()
        offers_plan = any(_tool_name(tool) == PLAN_TOOL for tool in request.tools)
        is_fresh = not run.plan and not run.stop.is_set() and _is_first_call(request.messages)
        return offers_plan and is_fresh and _can_name_tool(request.model)

    @staticmethod
    def _reply_tools(request: Any) -> list[Any]:
        reply_format = request.response_format
        if not isinstance(reply_format, ToolStrategy) or not _can_force_tools(request.model):
            return []
        return [OutputToolBinding.from_schema_spec(spec).tool for spec in reply_format.schema_specs]

    def _planned(self, request: Any) -> Any:
        if not self._must_plan(request):
            return request
        tools = [*request.tools, *self._reply_tools(request)]
        return request.override(tools=tools, tool_choice=PLAN_TOOL, response_format=None)

    def wrap_model_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
        return handler(self._planned(request))

    async def awrap_model_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
        return await handler(self._planned(request))


class _RecordPlan(AgentMiddleware):
    """
    A deepagents middleware that keeps each plan the model writes (PLAN_TOOL) on the question being answered
    (`current()`), once the tool has taken it. Writing a plan reads nothing from AWS, so it isn't a tool call of the
    question's: it isn't counted against the budget or listed with the tools.
    """

    def __init__(self, current: Callable[[], _Run]) -> None:
        super().__init__()
        self.current = current

    def _keep(self, request: Any, result: Any) -> None:
        was_taken = getattr(result, "status", None) != "error"
        if request.tool_call.get("name") == PLAN_TOOL and was_taken:
            _keep_plan(self.current(), request.tool_call)

    def wrap_tool_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
        result = handler(request)
        self._keep(request, result)
        return result

    async def awrap_tool_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
        result = await handler(request)
        self._keep(request, result)
        return result


def _reply_format(follow_ups: bool = True) -> Any:
    """
    The shape the model answers in: LangChain's ToolStrategy with REPLY_SCHEMA (reply_schema(), with `follow_ups`), so
    the model calls final_answer with the answer, its findings and the questions to ask next. The tool's result tells the model its answer is with the user (_REPLIED), so a
    follow-up question sees no long echo of it.
    """
    return ToolStrategy(schema=reply_schema(follow_ups), tool_message_content=_REPLIED)


def _can_force_tools(model: Any) -> bool:
    """
    Whether a chat model can be made to call a tool (tool_choice "any"), which ToolStrategy asks of it: only Amazon
    Bedrock's model class says it can't (supports_tool_choice_values: some models there only choose for themselves).
    """
    choices = getattr(model, "supports_tool_choice_values", None)
    return choices is None or _FORCED_CHOICE in choices


def _reply_when_able() -> Any:
    """
    A deepagents middleware that leaves out the reply's set shape (response_format) for a model that can't be made to
    call a tool (_can_force_tools), which then answers in a message, without findings, instead of failing.
    """

    def able(request: Any) -> Any:
        if request.response_format is None or _can_force_tools(request.model):
            return request
        return request.override(response_format=None)

    class ReplyWhenAble(AgentMiddleware):
        def wrap_model_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
            return handler(able(request))

        async def awrap_model_call(self, request: Any, handler: Callable[[Any], Any]) -> Any:
            return await handler(able(request))

    return ReplyWhenAble()
