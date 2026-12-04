"""
Commands: ready-made questions for the agent, typed as /name, the way a chat tool's slash commands work.
`ask("/why-failing orders-etl")` is "why is orders-etl failing", asked the way an expert would ask it: which tools to
start with, what to compare, which runbook to follow, and what the answer must hold. Each one only reads (the agent's
guard refuses any write anyway): where a fix changes something, the answer gives the setting or the AWS CLI command
for you to run.

The commands come from what people most need to know about each service: is it healthy and what needs attention
first, what it is and what it's wired to, what it costs and how to pay less, whether it's exposed, and what changed or
looks unusual. Those five are SHARED: one name for every service, each worded for the service it's run on
(SHARED_FOCUS), or across every service the agent reads when it's run on none. The rest are a service's own
(`/why-failing` and `/slow` for Lambda, `/where-space-goes` for S3, `/why-wrong-answer` for a knowledge base, ...).

A command may take a target, the thing it's about (a function, a bucket, a knowledge base, ...): the first word after
its name, `/slow orders-etl`, else the one the page passes (`target=`, what you have open). The words after the
target are told to the model as what to look at more closely: `/why-failing orders-etl since yesterday's deploy`.
`-- words` gives only those words, keeping the page's target. Everything here is pure: COMMANDS is the catalog,
`offered_commands` what an agent with given toolkits offers, `parse_command` reads typed text and `expand_command`
turns it into the message the model is sent.

Your own commands are markdown files (command_files.py reads them): each becomes an AgentCommand with its request in
`body`, passed to these functions as `added`, where one with a built-in one's name takes its place.
"""

from __future__ import annotations

import difflib
import re
from dataclasses import dataclass, field
from typing import Iterable

from .._kit.errors import _Hint

COMMAND_MARK = "/"
EXTRA_MARK = "--"
_NAME = re.compile(r"^[a-z][a-z0-9-]*$")
_CLOSE_NAMES = 3
_CLOSE_ENOUGH = 0.5

TARGET_KINDS: dict[str, str] = {
    "lambda": "function",
    "s3": "bucket",
    "bedrock_kb": "knowledge base",
    "stepfunctions": "state machine",
    "apigateway": "API",
    "sagemaker": "job or endpoint",
    "dynamodb": "table",
    "opensearch": "index",
}
SERVICE_WORDS: dict[str, str] = {
    "lambda": "Lambda functions",
    "s3": "S3 buckets",
    "bedrock_kb": "Bedrock knowledge bases",
    "stepfunctions": "Step Functions state machines",
    "apigateway": "API Gateway APIs",
    "sagemaker": "SageMaker (the notebook, training jobs, endpoints and pipelines)",
    "dynamodb": "DynamoDB tables",
    "opensearch": "OpenSearch vector indexes",
}

READ_ONLY_RULE = ("This is a read-only review: only read. Where a fix changes a resource, don't do it: give the "
                  "setting to change or the exact AWS CLI command for the user to run, and say what it changes.")
ANSWER_RULE = ("Answer first in one or two sentences, then the evidence (counts, times, names, each cited), then what "
               "to do next, most important first. Say plainly what you couldn't read or what was cut short.")


@dataclass(frozen=True)
class AgentCommand:
    """
    One command: its `name` (typed as /name), `title` and `about` (what you get, one line), the toolkits it needs
    (`toolkits`; empty for a SHARED one, which works on any service in SHARED_FOCUS), whether it's about one thing
    (`target`: '' takes none; 'optional' or 'required', the kind named by the service's TARGET_KINDS), the runbook it
    follows, and the request itself: `about_one` for one target, `about_all` with none. Both may use {target} (the
    target as typed), {kind} (what a target is: 'function') and {service} (SERVICE_WORDS). A command written in
    markdown (command_files.py) has its request in `body` instead, the `source` it came from, its file's `path` and
    the `kind` of thing its target is (its argument-hint).
    """

    name: str
    title: str
    about: str
    about_all: str = ""
    about_one: str = ""
    toolkits: tuple[str, ...] = ()
    target: str = ""
    runbook: str = ""
    body: str = field(default="", repr=False)
    source: str = ""
    path: str = ""
    kind: str = ""

    @property
    def is_shared(self) -> bool:
        return not self.toolkits and not self.source

    @property
    def is_general(self) -> bool:
        """
        Whether it's a command from a file that needs no toolkit, which every agent offers on every service.
        """
        return not self.toolkits and bool(self.source)

    @property
    def needs_target(self) -> bool:
        return self.target == "required"


@dataclass(frozen=True)
class CommandAsked:
    """
    A command as typed and what it becomes: the `command`, the `service` it ran on (a toolkit's name; '' for every
    service), its `target` and `extra` words, the `label` the conversation shows (`/slow orders-etl`) and the
    `prompt` the model is sent.
    """

    command: AgentCommand
    service: str
    target: str
    extra: str
    label: str
    prompt: str = field(repr=False)


def _shared(name: str, title: str, about: str, *, about_one: str, about_all: str) -> AgentCommand:
    """
    A shared command: one name for every service, about one thing of the service it's run on or all of them.
    """
    return AgentCommand(name, title, about, about_all=about_all, about_one=about_one, target="optional")


SHARED_COMMANDS = (
    _shared("health", "Health check", "What needs attention now, worst first, and what to do about each.",
            about_one="Check the health of the {kind} `{target}`: is it working as it should right now, and what needs "
                "attention?",
            about_all="Check the health of my {service}: which need attention now, worst first, and why?"),
    _shared("explain", "Explain it", "What it is, what it does, what it's wired to and how it's set up, in plain "
                                     "words.",
            about_one="Explain the {kind} `{target}` to someone new to it: what it is for, what it does, what calls it "
                "and what it calls, how it's set up, and anything surprising about it.",
            about_all="Give me a map of my {service}: what's there, what each one seems to be for, how they connect, "
                  "and which matter most."),
    _shared("cost", "Cost review", "What it costs, what drives the cost, and the cheapest safe changes.",
            about_one="What does the {kind} `{target}` cost, what drives that cost, and what could make it cheaper "
                "without breaking anything?",
            about_all="Where does the money go in my {service}? Rank what costs most, what drives it, and the cheapest "
                  "safe savings, each with its estimate."),
    _shared("security", "Security review", "Exposure, permissions and settings worth tightening, read-only.",
            about_one="Review the security of the {kind} `{target}`: who and what can reach it, whether anything is "
                "public or broader than it needs to be, secrets in the wrong place, and encryption.",
            about_all="Review the security of my {service}: anything public or exposed, permissions broader than "
                  "needed, secrets in the wrong place, encryption and logging gaps. Worst first."),
    _shared("unusual", "What's unusual", "Numbers off their normal against yesterday and last week, and alarms "
                                         "firing.",
            about_one="Is anything about the {kind} `{target}` unusual right now? Compare its numbers with the same hour "
                "yesterday and last week (compare_metric), check its alarms (find_alarms), and say what's off and "
                "since when.",
            about_all="Is anything unusual in my {service} right now? Start with the alarms firing (find_alarms), then "
                  "compare the busiest or most important resources' numbers with yesterday and last week "
                  "(compare_metric)."),
)

SHARED_FOCUS: dict[tuple[str, str], str] = {
    ("health", "lambda"): "Start with function_health over the last 24 hours: failures, throttles, runs near their "
                          "timeout and runtimes near end of support; then function_errors for the worst one.",
    ("health", "s3"): "Use bucket_details for each bucket: public access, encryption, versioning without lifecycle "
                      "rules, unfinished multipart uploads and notifications that point nowhere.",
    ("health", "bedrock_kb"): "Use kb_health and kb_syncs: failed or stale syncs, files that failed to index or "
                              "changed since the last sync.",
    ("health", "stepfunctions"): "Use find_state_machines and state_machine_failures over the last 24 hours: what "
                                 "fails, where, and the Lambda run behind a failed step.",
    ("health", "apigateway"): "Use find_apis and api_errors over the last 24 hours: 4xx and 5xx rates, latency near "
                              "the 29 s limit, stages without access logs.",
    ("health", "sagemaker"): "Use sagemaker_running, training_jobs (failed ones) and sagemaker_endpoints (errors, "
                             "idle ones still billed).",
    ("health", "dynamodb"): "Use find_tables and table_details: throttling, capacity mode against traffic, "
                            "backups and point-in-time recovery.",
    ("health", "opensearch"): "Use find_vector_stores, store_indexes and index_details: cluster health, replicas, "
                              "and indexes whose vectors look wrong (check_vectors).",
    ("explain", "lambda"): "Use function_details for settings and triggers, function_code / function_source for "
                           "what the handler does, and caller_limits for what calls it.",
    ("explain", "s3"): "Use bucket_details and folder_summary: what's stored where, file types, how it's laid out, "
                       "and s3_triggers for what reacts to uploads.",
    ("explain", "bedrock_kb"): "Use kb_health, kb_files and kb_syncs: its data sources, how files are chunked and "
                               "indexed, the model and vector store behind it.",
    ("explain", "stepfunctions"): "Use state_machine_details: its states in order, the services each calls, "
                                  "retries, catches and timeouts.",
    ("explain", "apigateway"): "Use api_details: its routes, what each integrates with, authorizers and stages.",
    ("explain", "sagemaker"): "Use sagemaker_running, training_jobs, sagemaker_endpoints and sagemaker_pipelines.",
    ("explain", "dynamodb"): "Use table_details and table_shape: keys, indexes and the query each serves, item "
                             "shapes and sizes.",
    ("explain", "opensearch"): "Use store_indexes and index_details: mappings, vector fields, dimensions and "
                               "engine.",
    ("cost", "lambda"): "Use function_health and function_performance: memory against what runs use, duration, "
                        "provisioned concurrency, log volume and retention.",
    ("cost", "s3"): "Use bucket_details and folder_summary: storage classes, old data in Standard, noncurrent "
                    "versions, unfinished multipart uploads and missing lifecycle rules.",
    ("cost", "bedrock_kb"): "Use kb_health: the vector store behind it, how often it syncs and how much it holds.",
    ("cost", "stepfunctions"): "Use find_state_machines and state_machine_details: Standard against Express, state "
                               "transitions per execution, retries that loop.",
    ("cost", "apigateway"): "Use find_apis and api_details: REST against HTTP APIs, caches, request volume.",
    ("cost", "sagemaker"): "Use sagemaker_running and sagemaker_endpoints: what's running now, its hourly price, "
                           "idle endpoints and oversized instances.",
    ("cost", "dynamodb"): "Use table_details: capacity mode against traffic, unused indexes, item size, backups.",
    ("cost", "opensearch"): "Use find_vector_stores and index_details: instance types, replicas, OCUs and storage.",
    ("security", "lambda"): "Use function_details: resource policies open to everyone, function URLs without auth, "
                            "secrets in environment variable names, the execution role; search_code for hard-coded "
                            "keys.",
    ("security", "s3"): "Use bucket_details: Block Public Access, bucket policy and ACLs, encryption, versioning, "
                        "access logging.",
    ("security", "bedrock_kb"): "Use kb_health and kb_files: what the data sources hold and who the role lets read "
                                "them.",
    ("security", "stepfunctions"): "Use state_machine_details: its role, logging, and inputs passed on to other "
                                   "services.",
    ("security", "apigateway"): "Use api_details: routes without an authorizer, API keys, throttling, access logs.",
    ("security", "sagemaker"): "Use sagemaker_running and sagemaker_endpoints: network isolation, root access, "
                               "internet access, encryption; search_notebook_files for keys in notebooks.",
    ("security", "dynamodb"): "Use table_details: encryption key, point-in-time recovery, deletion protection.",
    ("security", "opensearch"): "Use find_vector_stores: access policies, network and encryption settings.",
}
_UNUSUAL_SERVICES = ("lambda", "s3", "bedrock_kb", "stepfunctions", "apigateway", "sagemaker", "dynamodb",
                     "opensearch")
SHARED_NEEDS: dict[str, tuple[str, ...]] = {"unusual": ("cloudwatch",)}


SERVICE_COMMANDS = (
    AgentCommand(toolkits=("lambda",), name="why-failing", title="Why is it failing?",
         about="The failing functions, the cause behind each with its line of code, since when, and the fix.",
         about_one="Why is the function `{target}` failing? Name the cause with the most failed calls, the line of code "
             "behind it, when it started, what happened to the failed events, and the fix.",
         about_all="Which Lambda functions are failing, and why? For each, the cause with its line of code, how many "
               "calls failed, since when, and the fix.",
         target="optional", runbook="lambda-failing"),
    AgentCommand(toolkits=("lambda",), name="slow", title="Why is it slow?",
         about="Timeouts, cold starts and memory: where the time goes and the memory size worth trying.",
         about_one="Why is the function `{target}` slow or timing out? Use function_performance: run times against the "
             "timeout, cold starts against warm, memory used against memory set, runs that hang, and whether it "
             "got slower after a deploy. Say what the slow runs wait on (search_code) and the memory and timeout "
             "worth trying, with the cost of each.",
         about_all="Which Lambda functions are slow or close to their timeout? Rank them, and for the worst say where "
               "the time goes (cold starts, memory, a slow call) and what to change.",
         target="optional"),
    AgentCommand(toolkits=("lambda",), name="explain-code", title="Explain the code",
         about="What the handler does from start to end: inputs, AWS calls, environment variables and risky spots.",
         about_one="Walk me through the code of the function `{target}` (function_code, function_source, find_symbol): "
             "what the handler does step by step, what it reads from the event, every AWS call it makes, the "
             "environment variables it needs, the libraries it packs, and code that could fail (no timeouts, "
             "swallowed errors, clients made per call).",
         target="required"),
    AgentCommand(toolkits=("lambda",), name="what-changed", title="What changed?",
         about="What changed between its versions (code, libraries, settings) and whether errors followed.",
         about_one="What changed in the function `{target}` recently? Use diff_versions between its latest versions: "
             "code, libraries and settings, and whether failures or run times changed after (function_errors, "
             "function_performance).",
         target="required"),
    AgentCommand(toolkits=("lambda",), name="throttles", title="Throttles and limits",
         about="Throttled calls, concurrency limits and callers that give up or retry before the function is done.",
         about_one="Is the function `{target}` throttled or limited? Check its throttles, reserved and account "
             "concurrency (function_details) and what its callers do when it's slow (caller_limits).",
         about_all="Which Lambda functions are throttled or limited by concurrency, and what should change? Include "
               "the account's concurrency headroom.",
         target="optional"),
    AgentCommand(toolkits=("s3",), name="where-space-goes", title="Where does the space go?",
         about="Size by folder, file type and storage class, stale data and what a lifecycle rule would save.",
         about_one="Where does the space go in `{target}`? Use folder_summary: the biggest folders and file types, "
             "storage classes, data not touched in months still in Standard, and the lifecycle rule worth adding "
             "with what it would save.",
         about_all="Which buckets hold the most data and cost the most? For the biggest, where the space goes and what "
               "a lifecycle rule would save.",
         target="optional"),
    AgentCommand(toolkits=("s3",), name="recent-uploads", title="What arrived recently?",
         about="Files that landed in the last day: how many, how big, where, and anything odd about them.",
         about_one="What landed in `{target}` in the last 24 hours? Use find_files with since='24h': how many files, how "
             "big, which folders and types, any gaps or unusually large or empty files, and preview one if it "
             "helps (preview_file).",
         target="required"),
    AgentCommand(toolkits=("s3", "lambda"), name="trigger-check", title="Did my upload start the function?",
         about="Whether the bucket's notifications reach their functions, and what broke the link if not.",
         about_one="Do uploads to `{target}` start the functions they should? Use s3_triggers: each notification, the "
             "files it covered in the last 24 hours, whether the function ran and what broke the link.",
         about_all="Which bucket notifications invoke Lambda functions, and is any of them broken?",
         target="optional", runbook="s3-trigger-not-firing"),
    AgentCommand(toolkits=("bedrock_kb",), name="sync-status", title="Is it in sync?",
         about="Its syncs, files that failed or changed since, and what's missing from the index.",
         about_one="Is the knowledge base `{target}` in sync with its data? Use kb_syncs and kb_files: the last syncs, "
             "files that failed, were skipped or changed since, and the sync to start.",
         about_all="Are my knowledge bases in sync with their data? Which have failed or stale syncs, and which files "
               "are missing from the index?",
         target="optional"),
    AgentCommand(toolkits=("bedrock_kb",), name="why-wrong-answer", title="Why a wrong answer?",
         about="Why a question gets a wrong or empty answer: what's retrieved, what's missing, what to change.",
         about_one="The knowledge base `{target}` gives a wrong or empty answer. Search it with the question I give "
             "(search_kb), check whether the right file is indexed and how it's chunked (kb_files, file_chunks), "
             "and say why the answer is wrong and what to change.",
         target="required", runbook="kb-answer-wrong"),
    AgentCommand(toolkits=("stepfunctions",), name="failed-runs", title="Why did it fail?",
         about="Failed executions grouped by where and why, with the Lambda run behind a failed step.",
         about_one="Why do executions of `{target}` fail? Use state_machine_failures: group them by state and error, "
             "read the newest of each (execution_details) and the Lambda run behind a failed step, and say the fix.",
         about_all="Which state machines failed recently, at which state, and why?",
         target="optional"),
    AgentCommand(toolkits=("stepfunctions",), name="compare-run", title="Compare with a good run",
         about="The newest failed execution beside the last one that succeeded: what differs.",
         about_one="Compare the newest failed execution of `{target}` with the last one that succeeded "
             "(compare_with_success): which states differ, their inputs, retries and times, and what that says "
             "about the cause.",
         target="required"),
    AgentCommand(toolkits=("apigateway",), name="api-errors", title="Why are calls failing?",
         about="4xx and 5xx by route, the Lambda behind a failed call, and the fix.",
         about_one="Why do calls to the API `{target}` fail? Use api_errors and api_calls: 4xx and 5xx by route, "
             "the newest failed calls and the Lambda run behind them, and the fix.",
         about_all="Which APIs return errors, on which routes, and why?",
         target="optional"),
    AgentCommand(toolkits=("apigateway",), name="slow-routes", title="Which routes are slow?",
         about="Latency by route, where the time goes, and calls near the 29-second limit.",
         about_one="Which routes of the API `{target}` are slow? Use api_calls: latency by route, the integration's "
             "share of it, and calls close to API Gateway's 29-second limit.",
         target="required"),
    AgentCommand(toolkits=("sagemaker",), name="running-now", title="What's running and costing?",
         about="Everything running now (notebook, apps, jobs, endpoints) with its hourly price.",
         about_all="What's running in SageMaker right now and what is it costing per hour and per month? Use "
               "sagemaker_running and sagemaker_endpoints, and flag anything idle."),
    AgentCommand(toolkits=("sagemaker",), name="training-failed", title="Why did training fail?",
         about="The failed training jobs, the error in their logs, and what to change.",
         about_one="Why did the training job `{target}` fail? Use training_job: the error in its log, what it means and "
             "what to change.",
         about_all="Which training jobs failed recently, and why? For each, the error from its log and the fix.",
         target="optional"),
    AgentCommand(toolkits=("sagemaker",), name="idle-endpoints", title="Idle endpoints",
         about="Endpoints billed by the hour that get little or no traffic.",
         about_all="Which SageMaker endpoints get little or no traffic but are still billed? Use sagemaker_endpoints: "
               "invocations, errors, instance type and the monthly cost of each."),
    AgentCommand(toolkits=("dynamodb",), name="table-review", title="Review the table design",
         about="Keys, indexes, item shapes and whether the design fits how it's used.",
         about_one="Review the design of the DynamoDB table `{target}`: table_details for keys, indexes and capacity, "
             "table_shape for its items (attributes, types, sizes, key shapes). Say what fits, what's risky (hot "
             "keys, large items, unused indexes) and what to change.",
         target="required"),
    AgentCommand(toolkits=("dynamodb",), name="capacity", title="Capacity and throttling",
         about="Throttling, capacity mode against traffic, and whether on-demand or provisioned is cheaper.",
         about_one="Is the table `{target}` throttled or over-provisioned? Use table_details: throttles, consumed against "
             "provisioned capacity, and whether on-demand or provisioned would be cheaper.",
         about_all="Which DynamoDB tables are throttled or paying for capacity they don't use?",
         target="optional"),
    AgentCommand(toolkits=("opensearch",), name="vector-check", title="Are the vectors right?",
         about="Dimensions, missing, zero or repeated vectors, and index settings for k-NN.",
         about_one="Are the vectors in the index `{target}` right? Use index_details and check_vectors: dimensions, "
             "normalisation, missing, zero or repeated vectors, and k-NN settings.",
         about_all="Which vector indexes have problems with their vectors or settings?",
         target="optional"),
)

COMMANDS: tuple[AgentCommand, ...] = (*SHARED_COMMANDS, *SERVICE_COMMANDS)
ARGUMENTS_WORD = "$ARGUMENTS"


def with_added(added: Iterable[AgentCommand] = ()) -> list[AgentCommand]:
    """
    The built-in commands with the ones added (from files): one of the same name takes the built-in one's place,
    the others follow.
    """
    yours = {command.name: command for command in added}
    merged = [yours.pop(command.name, command) for command in COMMANDS]
    return [*merged, *yours.values()]


def find_command(name: str, added: Iterable[AgentCommand] = ()) -> AgentCommand | None:
    """
    The command called `name` (with or without its /), or None; `added` are commands from files.
    """
    wanted = name.strip().lstrip(COMMAND_MARK).lower()
    return next((command for command in with_added(added) if command.name == wanted), None)


def _shared_services(command: AgentCommand, toolkits: Iterable[str]) -> list[str]:
    """
    The services among `toolkits` a shared command works on, in TARGET_KINDS' order.
    """
    names = set(toolkits)
    if not set(SHARED_NEEDS.get(command.name, ())) <= names:
        return []
    if command.name == "unusual":
        return [service for service in _UNUSUAL_SERVICES if service in names]
    return [service for service in TARGET_KINDS if service in names and (command.name, service) in SHARED_FOCUS]


def is_offered(command: AgentCommand, toolkits: Iterable[str], service: str = "") -> bool:
    """
    Whether an agent with these toolkits can run the command, on `service` when one is given (a toolkit's name).
    """
    names = set(toolkits)
    if command.is_general:
        return True
    if command.is_shared:
        services = _shared_services(command, names)
        return service in services if service else bool(services)
    if service and command.toolkits[0] != service:
        return False
    return set(command.toolkits) <= names


def offered_commands(toolkits: Iterable[str], service: str = "",
                     added: Iterable[AgentCommand] = ()) -> list[AgentCommand]:
    """
    The commands an agent with these toolkits can run, on `service` when one is given: the shared ones first, then
    the services' own, then the ones `added` from files that replace none.
    """
    names = list(toolkits)
    return [command for command in with_added(added) if is_offered(command, names, service)]


def usage(command: AgentCommand, service: str = "") -> str:
    """
    How the command is typed: '/slow [function]', '/explain-code function', '/running-now'.
    """
    kind = command.kind or TARGET_KINDS.get(service or (command.toolkits[0] if command.toolkits else ""), "name")
    if command.needs_target:
        return f"/{command.name} {kind}"
    if command.target:
        return f"/{command.name} [{kind}]"
    return f"/{command.name}"


def _close_names(name: str, offered: list[AgentCommand]) -> str:
    names = [command.name for command in offered]
    close = difflib.get_close_matches(name, names, n=_CLOSE_NAMES, cutoff=_CLOSE_ENOUGH)
    return ", ".join(f"/{each}" for each in (close or names))


def parse_command(text: str) -> tuple[str, str] | None:
    """
    Typed text as a command: '/slow orders-etl after 2pm' -> ('slow', 'orders-etl after 2pm'); the words are split
    into target and extra by `expand_command`, which knows whether the command takes a target. None when the text
    isn't a command (doesn't start with a / and a name).
    """
    stripped = text.strip()
    if not stripped.startswith(COMMAND_MARK):
        return None
    name, _, rest = stripped[len(COMMAND_MARK):].partition(" ")
    if not _NAME.match(name.lower()):
        return None
    return name.lower(), rest.strip()


def _split_words(command: AgentCommand, words: str, target: str) -> tuple[str, str]:
    """
    The target and the extra words a command's typed words give: the first word is the target when the command
    takes one, unless the words start with `--`, which keeps the target given (the page's) and makes them all extra.
    """
    if words.startswith(EXTRA_MARK):
        return target, words[len(EXTRA_MARK):].strip()
    if not command.target or not words:
        return target, words
    first, _, rest = words.partition(" ")
    rest = rest.strip()
    return first, rest[len(EXTRA_MARK):].strip() if rest.startswith(EXTRA_MARK) else rest


def _service_of(command: AgentCommand, service: str, toolkits: list[str]) -> str:
    """
    The service a command runs on: a service command's own, else the one asked for.
    """
    if command.toolkits:
        return command.toolkits[0]
    if command.is_general:
        return service
    if service and service not in _shared_services(command, toolkits):
        words = SERVICE_WORDS.get(service, service)
        raise _Hint(f"/{command.name} can't run on {words} with this agent's tools.")
    return service


def _focus_lines(command: AgentCommand, services: list[str]) -> list[str]:
    """
    What a shared command looks at on each service: one sentence for one service, a line per service for several.
    """
    focus = {each: SHARED_FOCUS[(command.name, each)] for each in services if (command.name, each) in SHARED_FOCUS}
    if len(focus) == 1:
        return list(focus.values())
    return [f"- {SERVICE_WORDS[each]}: {said}" for each, said in focus.items()]


def _typed_label(command: AgentCommand, target: str, extra: str) -> str:
    """
    How the conversation shows a command run, typed so it would run the same again: '/slow orders-etl',
    '/health orders-etl -- look at prod', '/running-now idle ones'.
    """
    parts = [f"{COMMAND_MARK}{command.name}"]
    if target:
        parts.append(target)
    if extra:
        parts.append(f"{EXTRA_MARK} {extra}" if command.target else extra)
    return " ".join(parts)


def _filled_body(command: AgentCommand, *, target: str, typed: str, kind: str, service: str) -> str:
    """
    A markdown command's request with its words filled in: $TARGET the target (or 'every table' without one),
    $ARGUMENTS every word typed after the name, $KIND what a target is, $SERVICE the service in words.
    """
    shown_target = f"`{target}`" if target else f"every {kind}"
    filled = command.body.replace(ARGUMENTS_WORD, typed).replace("$TARGET", shown_target)
    return filled.replace("$KIND", kind).replace("$SERVICE", service)


def _request(command: AgentCommand, service: str, target: str, toolkits: list[str], *, typed: str = "") -> list[str]:
    """
    What the command asks (a markdown command's body, `typed` being the words after its name), its focus per
    service (a shared command), and the runbook to follow.
    """
    kind = command.kind or TARGET_KINDS.get(service, "resource")
    words = SERVICE_WORDS.get(service, "AWS resources (every service you have tools for)")
    if command.body:
        lines = [_filled_body(command, target=target, typed=typed, kind=kind, service=words)]
    else:
        template = command.about_one if target and command.about_one else command.about_all or command.about_one
        lines = [template.format(target=target, kind=kind, service=words)]
    if command.is_shared:
        services = [service] if service else _shared_services(command, toolkits)
        lines.extend(_focus_lines(command, services))
    if command.runbook and "runbooks" in toolkits:
        lines.append(f"Read the runbook '{command.runbook}' first (read_runbook) and follow it.")
    return lines


def expand_command(text: str, toolkits: Iterable[str], *, service: str = "", target: str = "",
                   added: Iterable[AgentCommand] = ()) -> CommandAsked | None:
    """
    Typed text as the request the model is sent, when it's a command (None when it isn't): its request with the
    target filled in, its focus for the service, the runbook to follow, the user's extra words, and the rules every
    command keeps (read-only; the answer first). `service` is the toolkit the page is about ('lambda'), `target` the
    thing it has open; a target typed after the name wins; `added` are the commands from files. _Hint for a command the agent doesn't have, or one that
    needs a target and got none, saying what to type.
    """
    parsed = parse_command(text)
    if parsed is None:
        return None
    name, words = parsed
    names = list(toolkits)
    offered = offered_commands(names, added=added)
    command = next((each for each in offered if each.name == name), None)
    if command is None:
        raise _Hint(f"There's no command /{name} for this agent. Try {_close_names(name, offered)}.")
    on = _service_of(command, service, names)
    picked_target, extra = _split_words(command, words, target.strip())
    if command.needs_target and not picked_target:
        kind = command.kind or TARGET_KINDS.get(on, "resource")
        raise _Hint(f"/{command.name} is about one {kind}: type {usage(command, on)}, or run it from that {kind}'s "
                    "page.")
    if not command.target:
        picked_target = ""
    label = _typed_label(command, picked_target, extra)
    lines = [f"Command: {label}", *_request(command, on, picked_target, names,
                                                       typed=words.removeprefix(EXTRA_MARK).strip())]
    if extra and ARGUMENTS_WORD not in command.body:
        lines.append(f"Look closely at this too: {extra}")
    lines.extend([READ_ONLY_RULE, ANSWER_RULE])
    return CommandAsked(command=command, service=on, target=picked_target, extra=extra, label=label,
                        prompt="\n".join(lines))
