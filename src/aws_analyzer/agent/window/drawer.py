"""
The ✦ Ask drawer's own pieces: the questions it offers for what an explorer window shows (focus_questions), its
Looking at line (_focus_html), and the places in the window an answer's calls point at (target_for: a finding's
LambdaView().logs(..., request_id=...) is "Run 8f5ce35b in the Logs tab", a button that opens it). The drawer itself
is the chat window, _AgentChat, made with focus_from= the explorer (AgentView._ask_drawer_), so it asks every
question with focus= what the window shows.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass, field
from typing import Any

from ..._kit.focus import Focus
from ..._kit.text import _clip, _esc

_MOST_QUESTIONS = 3

_QUESTIONS: dict[tuple[str, str], tuple[str, ...]] = {
    ("lambda", "functions"): ("Which of these functions need attention first?",
                              "Which of them failed in the last 24 hours, and why?"),
    ("lambda", "live"): ("Is anything stuck or close to its timeout right now?",
                         "Is {function} running normally right now?"),
    ("lambda", "function"): ("How is {function} doing, and what should I fix first?",
                             "What does {function} cost, and can it cost less?"),
    ("lambda", "logs"): ("What happened in these runs?", "Which of these runs failed, and why?"),
    ("lambda", "run"): ("What happened in this run?", "Is this run different from the ones that succeeded?"),
    ("lambda", "errors"): ("Why does {function} fail, and what should I change?",
                           "When did these errors start, and what changed then?"),
    ("lambda", "performance"): ("Why is {function} slow, and how can it be faster?",
                                "Are {function}'s memory and timeout set right?"),
    ("lambda", "code"): ("What does {file} do?", "Which AWS services does {function} call, and how?"),
    ("lambda", "changes"): ("What changed in {function}, and could it be why it fails?",
                            "Does {function}'s role allow what the new code calls?"),
    ("s3", "buckets"): ("Which buckets do I have, and how big are they?",
                        "Which buckets are public, or cost the most?"),
    ("s3", "folder"): ("What's in {folder}, and what changed lately?", "Were the files that arrived here processed?"),
    ("s3", "file"): ("What's in {file}, and is anything wrong with it?", "Did {file} trigger its Lambda?"),
    ("bedrock_kb", "knowledge_base"): ("Is {knowledge_base} up to date?", "Which files can't be searched, and why?"),
    ("bedrock_kb", "files"): ("Which of these files can't be searched, and why?",
                              "Which files changed since the last sync?"),
    ("bedrock_kb", "file"): ("Why does {file} show as {state}, and how do I fix it?", "Does a search find {file}?"),
    ("bedrock_kb", "syncs"): ("How did the recent syncs go, and why did any fail?",),
    ("bedrock_kb", "search"): ("Why did this search find these passages?",
                               "Which file should answer this, and does it?"),
    ("bedrock_chat", "chat"): ("Is {knowledge_base} up to date, and can every file be searched?",
                               "Which files can't be searched, and why?"),
    ("bedrock_chat", "answer"): ("Why did this answer cite these files, and not the one that should answer it?",
                                 "Is the file that should answer this indexed, and does a search find it?"),
    ("bedrock_chat", "test_run"): ("Why did these questions miss their expected files?",
                                   "Are the missed files indexed, and does a search find them?"),
    ("stepfunctions", "machines"): ("Which of these state machines need attention first?",
                                    "Which of them failed in the last 24 hours, and why?"),
    ("stepfunctions", "machine"): ("How is {state_machine} doing, and what should I fix first?",
                                   "What does {state_machine} cost, and can it cost less?"),
    ("stepfunctions", "executions"): ("Which of these executions failed, and why?",
                                      "Are {state_machine}'s executions slower than usual?"),
    ("stepfunctions", "execution"): ("What happened in {execution}?", "Which step took the longest, and why?"),
    ("stepfunctions", "graph"): ("Where do {state_machine}'s executions fail?",
                                 "Which states retry, and could a retry hide a failure?"),
    ("stepfunctions", "state"): ("What does the {state} do, and how can it go wrong?",
                                 "Do executions fail at the {state}, and why?"),
    ("stepfunctions", "failures"): ("Why does {state_machine} fail, and what should I change?",
                                    "When did these failures start, and what changed then?"),
    ("stepfunctions", "definition"): ("What does {state_machine} do, step by step?",
                                      "What in {state_machine}'s definition could break, and how do I fix it?"),
    ("apigateway", "apis"): ("Which of these APIs need attention first?",
                             "Which of them returned errors in the last 24 hours, and why?"),
    ("apigateway", "api"): ("How is {api} doing, and what should I fix first?",
                            "Which of {api}'s routes are slow or failing?"),
    ("apigateway", "errors"): ("Why do {api}'s calls fail, and what should I change?",
                               "When did these errors start, and what changed then?"),
    ("apigateway", "performance"): ("Why is {api} slow, and which route is the slowest?",
                                    "Is any route close to its time limit?"),
    ("apigateway", "calls"): ("Which of these calls failed, and why?",
                              "What does the Lambda function behind the failed calls say?"),
    ("dynamodb", "tables"): ("Which of these tables need attention first?",
                             "Which tables turned requests away, and why?", "Which tables have no backups?"),
    ("dynamodb", "table"): ("How is {table} doing, and what should I fix first?",
                            "Is {table}'s capacity set right for its traffic?", "What does {table} cost, and why?"),
    ("dynamodb", "schema"): ("What kinds of items does {table} hold?",
                             "Do {table}'s keys and indexes fit how it's used?"),
    ("messaging", "overview"): ("Which queues, topics and rules need attention first?",
                                "Is anything losing messages, and why?"),
    ("messaging", "queues"): ("Which of these queues are falling behind, and why?",
                              "Which queues have no dead-letter queue?"),
    ("messaging", "topics"): ("Do these topics' messages reach their subscribers?",
                              "Which deliveries fail, and why?"),
    ("messaging", "rules"): ("Which of these rules match nothing, or fail to reach their targets?",
                             "What does each rule do, in plain words?"),
    ("messaging", "dead_letters"): ("Why did these messages fail, and which should I look at first?",
                                    "How long until the oldest is lost?"),
    ("messaging", "queue"): ("Where do {queue}'s messages come from, and who reads them?",
                             "Is {queue} keeping up?"),
    ("messaging", "topic"): ("Where do {topic}'s messages go, and do they all arrive?",
                             "Which of {topic}'s deliveries fail, and why?"),
    ("messaging", "rule"): ("What does {rule} match, and where does it send events?",
                            "Do {rule}'s events reach their targets?"),
    ("opensearch", "stores"): ("Which of these need attention first?", "What do these cost, and can it be less?"),
    ("opensearch", "store"): ("How is {store} doing, and what should I fix first?",
                              "Which of {store}'s indexes need a look?"),
    ("opensearch", "indexes"): ("Which of these indexes need a look, and why?", "Are any vectors missing or broken?"),
    ("opensearch", "documents"): ("Do these documents all have a good vector?",
                                  "Why would a document here not be found by a search?"),
    ("opensearch", "search"): ("Why did this search find these documents?",
                               "Are the documents that should match missing a vector?"),
    ("sagemaker", "machine"): ("Is anything running that I'm paying for and not using?",
                               "Is this machine the right size?"),
    ("sagemaker", "running"): ("What here costs money, and what can I stop?", "Is anything idle?"),
    ("sagemaker", "training"): ("Which training jobs failed, and why?", "Which jobs cost the most?"),
    ("sagemaker", "training_job"): ("How did {training_job} go, and what should I change?",
                                    "What did {training_job} cost, and could it cost less?"),
    ("sagemaker", "endpoints"): ("Which endpoints are failing or idle?", "What do these endpoints cost?"),
    ("sagemaker", "pipelines"): ("Which pipeline runs failed, and at which step?", "Which step takes the longest?"),
    ("vpc", "vpcs"): ("Which of these VPCs need attention first?", "Is anything stranded with no way out?",
                      "What do the NAT gateways cost, and can it be less?"),
    ("vpc", "vpc"): ("What's wrong in {vpc}, and how do I fix it?", "Can everything in {vpc} get out?",
                     "Is anything in {vpc} open to the internet?"),
}

_ABOUT_THE_PAGE = ("What does this page tell me, and what should I do first?",)

_UNNAMED = {"function": "this function", "file": "this file", "folder": "this folder",
            "knowledge_base": "this knowledge base", "state": "it does", "state_machine": "this state machine",
            "execution": "this execution", "api": "this API", "table": "this table", "queue": "this queue",
            "topic": "this topic", "rule": "this rule", "store": "this cluster", "vpc": "this VPC",
            "training_job": "this training job"}

_FIRST_INSTEAD = {
    ("lambda", "run", "error"): "Why did this run fail, and what should I change?",
    ("stepfunctions", "execution", "error"): "Why did {execution} fail, and what should I change?",
    ("stepfunctions", "failures", "error"): "Why does {failed_state} fail with {error}, and what should I change?",
    ("bedrock_kb", "file", "indexed"): "What questions does {file} answer?",
}

_WHEN_BAD = {
    ("lambda", "function"): "Why does {function} fail, and what should I change?",
    ("lambda", "run"): "Why did this run fail, and what should I change?",
    ("stepfunctions", "machine"): "Why does {state_machine} fail, and what should I change?",
    ("stepfunctions", "execution"): "Why did {execution} fail, and what should I change?",
    ("apigateway", "api"): "What's wrong with {api}, and how do I fix it?",
    ("dynamodb", "table"): "What's wrong with {table}, and how do I fix it?",
    ("messaging", "queue"): "Why do {queue}'s messages fail or wait, and how do I fix it?",
    ("messaging", "topic"): "Why don't all of {topic}'s messages arrive, and how do I fix it?",
    ("messaging", "rule"): "Why don't {rule}'s events arrive, and how do I fix it?",
    ("opensearch", "store"): "What's wrong with {store}, and how do I fix it?",
    ("sagemaker", "training_job"): "Why did {training_job} fail, and what should I change?",
}


class _Names(dict):
    """
    A focus's parts by key, as a chip reads them, for str.format_map: a part the focus hasn't got reads as 'this
    function', 'this file', ...
    """

    def __missing__(self, key: str) -> str:
        return _UNNAMED.get(key, "this")


_CITED_NOTHING = "Why did this answer cite nothing, and which file should it have found?"


def _cited_nothing(focus: Focus) -> bool:
    """
    Whether the focus is a chat answer that cited no file (its 'cited' part is there, and empty).
    """
    return any(part.key == "cited" and not part.value for part in focus.parts)


def _first_instead(focus: Focus) -> str:
    """
    The question that leads instead of the usual first one, when the focus says it should: a run that failed is
    asked why, a file that's indexed what it answers, a chat answer that cited nothing why. '' when the usual one
    stands.
    """
    if _cited_nothing(focus):
        return _CITED_NOTHING
    if focus.value("error"):
        return _FIRST_INSTEAD.get((focus.service, focus.kind, "error"), "")
    return _FIRST_INSTEAD.get((focus.service, focus.kind, focus.value("state")), "")


def focus_questions(focus: Focus | None, *, is_bad: bool = False) -> list[str]:
    """
    Questions worth asking about what an explorer window shows, worked out by rules from its focus, so offering them
    costs nothing: on a function's Errors tab "Why does orders-etl fail, and what should I change?", on a failed run
    "Why did this run fail, and what should I change?", on a file that failed to index "Why does scanned.pdf show as
    Failed, and how do I fix it?". is_bad is a page that says something is wrong, which the first question then asks
    about. At most three; none without a focus or for a window it doesn't know, unless the page says something about
    itself, which can always be asked about.
    """
    if focus is None:
        return []
    place = (focus.service, focus.kind)
    templates = list(_QUESTIONS.get(place, _ABOUT_THE_PAGE if focus.says else ()))
    first = _first_instead(focus) or (_WHEN_BAD.get(place, "") if is_bad else "")
    if first and templates:
        templates[0] = first
    names = _Names({part.key: part.text for part in focus.parts})
    return [template.format_map(names) for template in templates[:_MOST_QUESTIONS]]


def _focus_html(focus: Focus | None, *, used: bool) -> str:
    """
    The drawer's Looking at line: what the window shows, as chips, which every question is asked about; or that
    questions are about the whole account (unticked, or nothing to look at yet).
    """
    if focus is None or not focus.parts:
        return '<div class="ag-focus ag-dim">Nothing open yet: questions are about your whole account.</div>'
    chips = "".join(f'<span class="ag-chip" title="{_esc(part.value)}">{_esc(part.text)}</span>'
                    for part in focus.parts)
    if not used:
        return (f'<div class="ag-focus ag-off"><span class="ag-k">not using</span>{chips}'
                '<span class="ag-dim">questions are about your whole account</span></div>')
    return f'<div class="ag-focus"><span class="ag-k">looking at</span>{chips}</div>'


_DRAWER_CSS = (
    ".agc-app .ag-focus{display:flex;flex-wrap:wrap;gap:4px;align-items:center;font-size:12px;line-height:1.5}"
    ".agc-app .ag-focus .ag-k{margin-right:4px}"
    ".agc-app .ag-chip{border:1px solid var(--ag-line,#d0d4dc);border-radius:6px;padding:0 6px;white-space:nowrap;"
    "max-width:100%;overflow:hidden;text-overflow:ellipsis}"
    ".agc-app .ag-off .ag-chip{opacity:.5;text-decoration:line-through}"
    ".agc-app .agc-focus{padding:6px 10px;border-bottom:1px solid var(--ag-line,#d0d4dc);gap:6px}"
    ".agc-app .ag-about{display:block;font-size:11px;opacity:.7;margin-top:2px}"
    ".agc-app.agc-app.agc-drawer{height:100%;box-sizing:border-box}"
    ".agc-app.agc-app.agc-drawer>*{flex:0 0 auto}"
    ".agc-app.agc-app.agc-drawer>.agc-log{flex:1 1 auto;height:auto;min-height:220px}"
    ".agc-app.agc-app.agc-drawer .ag-head .ag-ct{max-width:100%}"
    ".agc-app .agc-places{flex-wrap:wrap;gap:6px;margin:6px 0 0 30px}"
    ".agc-app.agc-app button.agc-place{height:auto;min-height:26px;padding:2px 10px;font-size:12px;"
    "white-space:normal;text-align:left;border-radius:7px;color:var(--ag-accent);border:1px solid var(--ag-line);"
    "background:transparent}"
    ".agc-app.agc-app button.agc-place:hover:enabled{border-color:var(--ag-accent)}"
)


@dataclass(frozen=True)
class ViewCall:
    """
    A View call as an answer names it (LambdaView().logs('etl', request_id='8f5c...')), read: the View's class, the
    command, and its arguments.
    """

    view: str
    command: str
    args: tuple[Any, ...] = ()
    kwargs: dict[str, Any] = field(default_factory=dict)


def parse_call(call: str) -> ViewCall | None:
    """
    A call like "LambdaView().logs('etl', since='24h')" read with ast, its arguments only literals (strings, numbers,
    lists...), so nothing in it ever runs. None for anything else: another shape, or an argument that isn't a literal.
    """
    try:
        tree = ast.parse(str(call).strip(), mode="eval").body
    except SyntaxError:
        return None
    is_view_command = (isinstance(tree, ast.Call) and isinstance(tree.func, ast.Attribute)
                       and isinstance(tree.func.value, ast.Call) and isinstance(tree.func.value.func, ast.Name))
    if not is_view_command:
        return None
    try:
        args = tuple(ast.literal_eval(arg) for arg in tree.args)
        kwargs = {kw.arg: ast.literal_eval(kw.value) for kw in tree.keywords if kw.arg}
    except (ValueError, TypeError, SyntaxError):
        return None
    return ViewCall(tree.func.value.func.id, tree.func.attr, args, kwargs)


@dataclass(frozen=True)
class Target:
    """
    Where an explorer window shows what a call does: a label for its button ("Run 8f5ce35b in the Logs tab") and the
    window's command that goes there, with its arguments (x.logs('etl', search='8f5c...', since='24h')).
    """

    label: str
    command: str
    args: tuple[Any, ...] = ()
    kwargs: dict[str, Any] = field(default_factory=dict)


_SHORT_ID = 8
_LABEL_CHARS = 48
_LAMBDA_TABS = {"errors": "errors", "performance": "performance", "runs": "logs", "code": "code",
                "how_it_works": "code", "function_info": None}
_TAB_TITLES = {"errors": "Errors tab", "performance": "Performance tab", "logs": "Logs tab", "code": "Code tab"}
_S3_PATH_COMMANDS = frozenset({"ls", "tree", "find", "summary", "overview", "preview", "head", "bucket_info", "policy",
                               "file_details", "largest", "newest", "oldest", "versions", "deleted"})


def _lambda_logs_target(name: str, call: ViewCall) -> Target:
    """
    A LambdaView().logs(...) call as the Logs tab: one run by its request ID, or the logs searched for some text.
    """
    request_id = str(call.kwargs.get("request_id") or "")
    if request_id:
        return Target(f"Run {request_id[:_SHORT_ID]} in the Logs tab", "logs", (name,),
                     {"search": request_id, "since": call.kwargs.get("since") or "24h"})
    search = str(call.kwargs.get("search") or "")
    since = call.kwargs.get("since")
    kwargs = {key: value for key, value in (("search", search), ("since", since)) if value}
    label = f"{name}'s logs, searched for {_clip(search, _LABEL_CHARS)}" if search else f"{name}'s logs"
    return Target(label, "logs", (name,), kwargs)


def _lambda_target(call: ViewCall) -> Target | None:
    """
    A LambdaView call as a place in the Lambda explorer: its logs, a run, or one of a function's tabs.
    """
    if not call.args or not isinstance(call.args[0], str):
        return None
    name = call.args[0]
    if call.command == "logs":
        return _lambda_logs_target(name, call)
    if call.command not in _LAMBDA_TABS:
        return None
    tab = _LAMBDA_TABS[call.command]
    if tab is None:
        return Target(f"{name}'s Overview tab", "open", (name,))
    return Target(f"{name}'s {_TAB_TITLES[tab]}", "open", (name,), {"tab": tab})


def _s3_target(call: ViewCall) -> Target | None:
    """
    An S3View call about a path as that file or folder in the S3 explorer.
    """
    if call.command not in _S3_PATH_COMMANDS or not call.args or not isinstance(call.args[0], str):
        return None
    path = call.args[0]
    shown = path.removeprefix("s3://").rstrip("/").rsplit("/", 1)[-1] or path
    return Target(f"{_clip(shown, _LABEL_CHARS)} in the explorer", "open", (path,))


def _kb_target(call: ViewCall) -> Target | None:
    """
    A BedrockKBView call as the knowledge base explorer's Files or Search tab.
    """
    first = call.args[0] if call.args and isinstance(call.args[0], str) else ""
    if call.command in ("file", "search_file") and first:
        name = first.rstrip("/").rsplit("/", 1)[-1]
        return Target(f"{_clip(name, _LABEL_CHARS)} in the Files tab", "file", (first,))
    if call.command == "search" and first:
        return Target(f"Search: {_clip(first, _LABEL_CHARS)}", "search", (first,))
    return None


_SFN_TABS = {"state_machine": ("overview", "Overview tab"), "executions": ("executions", "Executions tab"),
             "graph": ("graph", "Graph tab"), "failures": ("failures", "Failures tab")}


def _execution_ref(call: ViewCall) -> str:
    """
    The execution a StepFunctionsView().execution(...) call names, as the explorer's execution() takes it: its ARN,
    or 'machine/name' when the call names the state machine apart.
    """
    ref = call.args[0]
    machine = call.kwargs.get("machine")
    if isinstance(machine, str) and machine and "/" not in ref and not ref.startswith("arn:"):
        return f"{machine}/{ref}"
    return ref


def _stepfunctions_target(call: ViewCall) -> Target | None:
    """
    A StepFunctionsView call as a place in the Step Functions explorer: an execution in the Executions tab, one beside
    a success (compare), or one of a state machine's tabs.
    """
    if not call.args or not isinstance(call.args[0], str):
        return None
    first = call.args[0]
    if call.command in ("execution", "compare"):
        ref = _execution_ref(call)
        name = ref.rsplit(":", 1)[-1].rsplit("/", 1)[-1]
        if call.command == "compare":
            other = call.kwargs.get("other")
            kwargs = {"other": other} if isinstance(other, str) and other else {}
            return Target(f"Compare {_clip(name, _LABEL_CHARS)} with a success", "compare", (ref,), kwargs)
        return Target(f"Execution {_clip(name, _LABEL_CHARS)} in the Executions tab", "execution", (ref,))
    if call.command not in _SFN_TABS:
        return None
    tab, title = _SFN_TABS[call.command]
    name = first.rsplit(":", 1)[-1]
    return Target(f"{_clip(name, _LABEL_CHARS)}'s {title}", "open", (first,), {"tab": tab})


_TARGETS = {("lambda", "LambdaView"): _lambda_target, ("s3", "S3View"): _s3_target,
           ("bedrock_kb", "BedrockKBView"): _kb_target,
           ("stepfunctions", "StepFunctionsView"): _stepfunctions_target}


def target_for(call: str, service: str) -> Target | None:
    """
    Where a window of `service` ('lambda', 's3', 'bedrock_kb', 'stepfunctions') shows what a View call an answer names does, as a
    button's label and the window's command; None when the call is another service's, or the window can't show it.
    """
    read = parse_call(call)
    if read is None:
        return None
    target = _TARGETS.get((service, read.view))
    return target(read) if target is not None else None
