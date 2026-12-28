"""
aws_analyzer.agent - ask questions about your AWS account in plain English, from a SageMaker / Jupyter notebook.

Part of aws-analyzer: ``pip install aws-analyzer`` (Python 3.11 or newer), then ``from aws_analyzer import AgentView``.

A question like "Which Lambda failed last night?" goes to a model, which answers it by calling read-only tools built on
the package's analyzers, and every answer says what it checked. The model is yours to pick: one on Amazon Bedrock
(called with the notebook's own AWS credentials, so nothing leaves AWS), OpenAI or any server that speaks its API, an
Azure OpenAI deployment, or any other provider LangChain supports (Anthropic, Google Gemini, Ollama, Mistral, ...).
The agent loop is LangChain's deepagents. It covers AWS Lambda and Amazon S3 for now: which functions failed, threw errors, ran
slow or near their timeout, their logs run by run, their settings and cost, and what their code calls; which buckets
there are, how they're set up, what they hold and which files arrived when; and, joining the two, which bucket events
invoke which functions and whether the files that arrived ran them. Nothing it does changes anything in AWS: the
tools only read, and a guard on every AWS client the tools use refuses any call that isn't a read, whatever asks for
it.

Requirements: boto3, deepagents, langchain-openai, langchain-aws, langgraph-checkpoint-sqlite and mcp, all installed
with aws-analyzer (deepagents brings Anthropic's and Google's LangChain packages too); another provider's LangChain
package (langchain-ollama, ...) for that provider; IPython only for rich HTML output.

What it sends to the model: your question, and what its tools return (function and bucket names, settings, counts, file
names, error messages and log lines, with anything that looks like a key or password hidden). Environment variable
values and what's inside files are never read. That goes to the model's provider: with a model on Amazon Bedrock it
stays in your AWS account; anywhere else, use a provider your organisation allows for that data.

Quick start
-----------
    set_timezone("Asia/Kolkata")                         # (from aws_analyzer) so "last night" means your night
    agent = AgentView(provider="bedrock")                # Claude Haiku 4.5 on Bedrock; model="sonnet" for another
    agent = AgentView(model="openai:gpt-4.1")            # OpenAI, with OPENAI_API_KEY
    agent = AgentView()                                  # Azure OpenAI from AZURE_OPENAI_ENDPOINT, _API_KEY, _DEPLOYMENT
    agent = AgentView(model="anthropic:claude-sonnet-4-5")   # any provider LangChain's init_chat_model knows
    agent.setup("azure")                                 # the cells to copy to set a provider up: install, keys, start
    agent.chat()                                         # a chat window: ask, and watch each tool call as it runs
    agent.ask("Which Lambda failed last night?")
    agent.ask("Why did orders-etl fail?")                # a follow-up: it remembers the conversation
    agent.ask("/why-failing orders-etl")                 # a ready-made command: health, cost, slow, explain-code ...
    agent.ask("Were last night's uploads to acme-raw processed?")   # S3 and Lambda together
    agent.new_conversation()                             # forget it
    agent.tools()                                        # what it can call, its model and its budget
    agent.use_model("openai", "gpt-4.1", api_key=key, name="work gpt")   # saved for the next AgentView()
    agent.saved_models()                                 # every model saved, by name
    agent.use_saved_model("work gpt")                    # switch back to one, key and all
    agent.model_names()                                  # cute names from its words: 'GPT Gecko', 'Gentle GPT'
    agent.forget_model("work gpt")                       # forget one and its key (forget_model(): every one)
    agent.transcript()                                   # every question and answer so far, with their cost
    agent = AgentView(memory=True, notes="AGENTS.md")    # it keeps notes between conversations; yours from a file
    agent.memory()                                       # what it remembers about this account
    agent.forget("orders-etl")                           # clear the notes about it
    agent = AgentView(chats=True)                        # every chat saved on this machine, with a title
    agent.chats()                                        # your earlier chats, newest first
    agent.open_chat(1)                                   # carry on the newest, even after a restart
    agent.rename_chat("Nightly ETL failures")            # a title of your own for the chat going on
    agent = AgentView(python="local")                    # its own Python over files it saves, with Altair charts
    agent.ask("Chart the CSVs in s3://acme-raw/sales/ by month")   # the answer, with the charts it drew
    agent.save_charts()                                  # those charts as files, in agent-charts/
    agent.ask("Show me how an upload reaches orders-etl")   # with a page it designs, in aws-analyzer serve
    agent.add_mcp("npx -y @modelcontextprotocol/server-memory")   # an MCP server's tools, beside the AWS ones
    agent.mcp()                                          # your MCP servers: connected or why not, their tools
    agent.go()                                           # it stopped to ask before a big read: read it all
    agent.smaller()                                      # ... or only the smaller part it named
    agent.skip()                                         # ... or answer without it

    answer = agent.core.ask("Which functions are slow?")  # the same, as data: .text, .findings, .calls, .cost
    agent.core.ask("Which functions are slow?", on_step=print)   # each AgentStep as it happens

How it's built
--------------
One concern per module, so a new service's tools or a new agent capability goes in one place:

    toolkits/        What the agent can read: a Toolkit per AWS service (base.py says what one gives), each with its
                     tools, the AWS reads they make, its part of the system prompt, and the pure summarize_*
                     functions that turn an analyzer's results into what the model reads. lambda_tools.py is
                     Lambda's and s3_tools.py S3's, with s3_triggers, which joins the two when the agent has both;
                     bedrock_kb_tools.py is Bedrock Knowledge Bases'; stepfunctions_tools.py, apigateway_tools.py
                     (both reading the Lambda run behind a failed step or call), sagemaker_tools.py, dynamodb_tools.py,
                     opensearch_tools.py, messaging_tools.py (SQS, SNS, EventBridge) and vpc_tools.py the other services'. cloudwatch_tools.py is about every service's
                     numbers: compare_metric holds one against the same hour yesterday and last week and reads the
                     alarms on it (baselines.py works it out, pure; cloudwatch_reads.py reads CloudWatch). TOOLKITS
                     (toolkits/__init__.py) names them.
    runtime.py       How any tool runs: the budget checked first, the call recorded, errors turned into its result,
                     and a pause to ask the user before a big read (ask_user; interrupt_on=).
    query_writer.py  QueryWriter: an agent of its own, on the same model, that writes and checks DynamoDB queries for
                     one table (the browser's Query writer tab), with toolkits/query_tools.py's tools: each read tried
                     before it's shown, its code made from the read, not by the model.
    guard.py         The read-only guard every toolkit's AWS clients go through.
    budget.py        How far a question may go (Budget) and the question being answered (_Run).
    results.py       What tools hand the model: JSON-ready values, UTC windows, secrets hidden, permissions named.
    prompt.py        The system prompt (shared rules, then each toolkit's section) and each question's time line.
    llm.py           The model: which provider and model (pick_provider), a maker for each (Azure OpenAI, OpenAI,
                     Bedrock, any other through init_chat_model), its name, cost and errors.
    model_setup.py   How to set up each provider, as cells to copy (AgentView.setup()): its packages, the
                     environment variables it reads (keys asked for with getpass), the call that starts it.
    harness.py       The agent loop: deepagents built once, and one question streamed through it, ending in the
                     model's reply (its final_answer: the answer and its findings).
    memory.py        What it remembers between conversations (memory=True): its notes about the account, on a
                     deepagents StoreBackend in a local SQLite file, secrets hidden, one set per AWS account.
    saved_model.py   The models it has answered with (remember_model=True), by name: provider, model, endpoint and
                     the key given, in a JSON file readable by its owner only, so the next AgentView() needs no
                     set-up; model_names.py suggests names from a model's words ('Haiku Hummingbird').
    chats.py         The saved chats (chats=True): every conversation kept with a title in a local SQLite file, its
                     answers as JSON and LangGraph's checkpoints, so a chat opened again carries on.
    commands.py      Ready-made questions typed as /name (/health, /cost, /why-failing orders-etl): the catalog, read
                     by service, and each expanded into the request the model is sent.
    command_files.py Your own /commands written in markdown (commands=): a .md file per command, its front matter
                     and its request, read from a folder at each question.
    runbooks/        Step-by-step guides for common problems (runbooks=): each a folder with a SKILL.md, the
                     built-in ones beside its __init__.py (which reads them), offered to the model by name and
                     description and read whole through toolkits/runbook_tools.py's read_runbook.
    toolkits/investigator_tools.py
                     Subagents (subagents=True): investigate(service, task) hands a task to an investigator, a
                     second loop of the model with one service toolkit's tools (harness.build_investigator,
                     prompt.investigator_prompt), and only its conclusion goes back to the main conversation. Its
                     calls are the question's own (ToolCall.within), budgeted, guarded and checked like the rest.
    answers.py       AgentAnswer, ToolCall, PlanStep (the plan it writes and ticks off), AgentStep (what the agent
                     does, told as it happens), BigRead (what a tool asks before a big read) and AgentFinding (what
                     the model found, from its reply: REPLY_SCHEMA, parse_reply, checked_call), and the pure findings
                     and next steps a report shows about them.
    follow_ups.py    The questions it offers to ask next (follow_ups=True): the model writes them in its reply
                     (reply_schema, parse_follow_ups), and next_questions keeps the ones not already asked.
    grounding.py     Whether an answer says only what its tools returned: names, IDs and numbers no tool gave,
                     regions it didn't read, and claims of none over an incomplete read (check_grounding), as
                     findings the report shows (grounding_findings), and the message that sends a draft that
                     doesn't check out back to the model once (recheck_request, verify=True; answer.recheck).
                     A root cause must show the chain of cited rows from it to the failure and one cited check
                     ruling out another cause, or it's reworded as a possible one (unbacked_causes,
                     hedge_root_causes; answer.hedged).
                     Citations: each tool result starts with its ref (ToolCall.ref), the answer cites it ("[2]")
                     and a finding names its evidence; check_citations checks each against the call it names.
    analyzer.py      AgentAnalyzer: the settings, and the parts put together. Returns data; never prints.
    view.py          AgentView: the notebook UI, each answer as a report.
    workspace/       The Python workspace (AgentAnalyzer(python=...)): the Workspace interface every sandbox gives,
                     where the model's code runs over files the tools save (__init__.py); toolkits/python_tools.py
                     gives the model run_python over it, and each service's toolkit a save_* tool.
                     files.py     deepagents' file tools on the workspace's files.
                     charts.py    The charts an answer shows: Altair (Vega-Lite) charts the model's code saves in the
                                  workspace, which the sandbox draws as SVG, or pictures it drew itself; show_chart (the
                                  Python toolkit's) puts them in the answer and save_charts() writes them to files.
                     sandboxes/   The built-in workspaces: LocalSandbox, Python in Pyodide on Deno on this machine
                                  (AgentAnalyzer(python="local")).
    mcp_servers/     The MCP servers the agent can use (mcp=): McpServer read from a command, a URL or an mcp.json
                     (config.py), the mcp.json they're kept in and the ones editors keep (files.py), McpHub's
                     connections on a loop of their own (client.py) and what's worth knowing (findings.py). Their tools
                     are toolkits/mcp_tools.py's McpToolkit; they're the servers', outside the read-only guard, so one
                     that doesn't say it only reads asks the user first.
    window/          The chat window (AgentView.chat()): the agent's steps drawn as they happen, then the answer
                     (chat.py), its 🗂 chats panel (chats_panel.py), ⚙ model panel (model_panel.py), 🧠 memory panel
                     (memory_panel.py) and 🔌 mcp panel (mcp_panel.py).
"""

from __future__ import annotations

from .analyzer import AgentAnalyzer
from .answers import (
    CHOICES,
    REPLY_SCHEMA,
    AgentAnswer,
    AgentFinding,
    AgentStep,
    BigRead,
    PlanStep,
    ToolCall,
    answer_findings,
    answer_next,
    checked_call,
    choice_of,
    limit_read,
    parse_plan,
    parse_reply,
    refs_in,
    reply_findings,
)
from .budget import Budget
from .follow_ups import parse_follow_ups, reply_schema, next_questions
from .command_files import AgentCommand, CommandProblem, CommandShelf, command_from_text, load_commands
from .commands import COMMANDS, CommandAsked, expand_command, offered_commands, parse_command
from .grounding import (
    Grounding,
    Recheck,
    UnbackedCause,
    UnbackedNone,
    calls_by_ref,
    check_citations,
    check_grounding,
    cited_refs,
    grounding_findings,
    hedge_root_causes,
    recheck_request,
    unbacked_causes,
)
from .guard import READ_PREFIXES, SEARCHES, ReadOnlyError
from .llm import (
    AZURE_API_VERSION,
    DEFAULT_TEMPERATURE,
    MODEL_ENV,
    OPENAI_MODEL,
    PROVIDERS,
    Provider,
    CACHE_SHARES,
    Rates,
    answer_cost,
    cache_saving,
    explain_model_error,
    model_rates,
    pick_provider,
    temperature_for,
)
from .model_names import model_keywords, suggest_names
from .saved_model import MODEL_FILE, SavedModel, SavedModels, read_saved_models, saved_model_note
from .chats import DEFAULT_CHATS, ChatSummary, answer_from_record, answer_record, chat_title, find_chats
from .model_setup import OTHER_SETUPS, SETUPS, ProviderSetup, SetupVar, provider_setup, setup_findings
from .memory import DEFAULT_MEMORY, MemoryState, Note, drop_notes, memory_findings, parse_notes, stamp_notes
from .prompt import (asked_at, focus_of, investigator_prompt, looking_at, parse_query_reply, query_prompt,
                     system_prompt)
from .results import hide_secrets
from .toolkits import DEFAULT_TOOLKITS, TOOLKITS, Toolkit
from .toolkits.apigateway_tools import (
    APIGATEWAY_TOOL_READS,
    APIGatewayToolkit,
    summarize_api,
    summarize_api_errors,
    summarize_apis,
    summarize_calls,
    summarize_lambda_run,
)
from .toolkits.cloudwatch_tools import (
    CLOUDWATCH_TOOL_READS,
    CloudWatchToolkit,
    summarize_alarms,
    summarize_comparisons,
)
from .toolkits.dynamodb_tools import DYNAMODB_TOOL_READS, DynamoDBToolkit, summarize_shape, summarize_table, summarize_tables
from .toolkits.messaging_tools import (
    MESSAGING_TOOL_READS,
    MessagingToolkit,
    summarize_dead_letters,
    summarize_message_map,
    summarize_messaging,
    summarize_queue,
    summarize_rule,
    summarize_topic,
)
from .toolkits.opensearch_tools import (
    OPENSEARCH_TOOL_READS,
    OpenSearchToolkit,
    summarize_index,
    summarize_indexes,
    summarize_stores,
    summarize_vectors,
)
from .toolkits.sagemaker_tools import (
    SAGEMAKER_TOOL_READS,
    SageMakerToolkit,
    summarize_endpoints,
    summarize_pipeline_run,
    summarize_pipelines,
    summarize_running,
    summarize_training_job,
    summarize_training_jobs,
)
from .toolkits.vpc_tools import (
    VPC_TOOL_READS,
    VPCToolkit,
    summarize_path,
    summarize_security,
    summarize_subnets,
    summarize_vpc,
    summarize_vpcs,
)
from .toolkits.stepfunctions_tools import (
    STEPFUNCTIONS_TOOL_READS,
    StepFunctionsToolkit,
    summarize_execution,
    summarize_executions,
    summarize_failures,
    summarize_state_machine,
    summarize_state_machines,
)
from .toolkits.bedrock_kb_tools import (
    KB_TOOL_READS,
    BedrockKBToolkit,
    kb_sync_row,
    summarize_kb_chunks,
    summarize_kb_files,
    summarize_kb_health,
    summarize_kb_search,
    summarize_kb_syncs,
    summarize_knowledge_bases,
)
from .toolkits.s3_tools import (
    S3_TOOL_READS,
    Arrivals,
    S3Toolkit,
    TriggerLink,
    count_arrivals,
    file_row,
    summarize_bucket,
    summarize_buckets,
    summarize_file,
    summarize_found,
    summarize_listing,
    summarize_prefix,
    summarize_preview,
    summarize_triggers,
    trigger_findings,
)
from .toolkits.lambda_tools import (
    TOOL_READS,
    LambdaToolkit,
    code_locations,
    function_row,
    summarize_code,
    summarize_detail,
    summarize_errors,
    summarize_functions,
    summarize_health,
    summarize_performance,
    summarize_runs,
    summarize_source,
)
from .toolkits.lambda_search import summarize_search, summarize_symbol
from .workspace.charts import CHART_THEME, CHARTS_FOLDER, Chart, chart_of, image_kind, read_spec
from .workspace.sandboxes import PYODIDE_VERSION, LocalSandbox
from .toolkits.python_tools import PythonToolkit, summarize_run, summarize_workspace
from .pages import AgentPage
from .toolkits.page_tools import PageToolkit
from .made_files import FILES_FOLDER, AgentFile
from .toolkits.file_tools import FileToolkit, summarize_made
from .toolkits.shell_tools import ShellToolkit, summarize_shell
from .cases import AgentCase, CaseFix, CaseLink, CaseNote, CaseRequest, CaseStep, PageIssue, case_of, checked_case
from .code_changes import AskedChange, CodeChange, change_of
from .toolkits.case_tools import CaseToolkit
from .toolkits.code_tools import CodeToolkit
from .toolkits.runbook_tools import RunbookToolkit, summarize_runbook
from .toolkits.investigator_tools import InvestigatorToolkit, summarize_investigation
from .toolkits.mcp_tools import McpToolkit, summarize_mcp_result
from .mcp_servers import McpHub, McpServer, ServerState, parse_server_text
from .runbooks import Runbook, RunbookProblem, RunbookShelf, load_runbooks, parse_front_matter, runbook_findings
from .toolkits.s3_listing import count_read, listing_read, save_read
from .view import AgentView
from .workspace import PythonRun, Workspace, WorkspaceFile, clean_path

__all__ = [
    "COMMANDS",
    "AgentCommand",
    "CommandAsked",
    "CommandProblem",
    "CommandShelf",
    "command_from_text",
    "load_commands",
    "expand_command",
    "offered_commands",
    "parse_command",
    "MESSAGING_TOOL_READS",
    "OTHER_SETUPS",
    "SETUPS",
    "MessagingToolkit",
    "ProviderSetup",
    "SetupVar",
    "provider_setup",
    "setup_findings",
    "AgentAnalyzer",
    "AgentView",
    "AgentAnswer",
    "AgentStep",
    "AgentFinding",
    "AgentPage",
    "AgentFile",
    "FILES_FOLDER",
    "FileToolkit",
    "ShellToolkit",
    "summarize_shell",
    "summarize_made",
    "REPLY_SCHEMA",
    "reply_schema",
    "parse_follow_ups",
    "next_questions",
    "PlanStep",
    "ToolCall",
    "BigRead",
    "CHOICES",
    "choice_of",
    "limit_read",
    "Budget",
    "ReadOnlyError",
    "READ_PREFIXES",
    "SEARCHES",
    "Toolkit",
    "TOOLKITS",
    "DEFAULT_TOOLKITS",
    "LambdaToolkit",
    "TOOL_READS",
    "S3Toolkit",
    "S3_TOOL_READS",
    "BedrockKBToolkit",
    "KB_TOOL_READS",
    "APIGATEWAY_TOOL_READS",
    "APIGatewayToolkit",
    "CLOUDWATCH_TOOL_READS",
    "CloudWatchToolkit",
    "DYNAMODB_TOOL_READS",
    "DynamoDBToolkit",
    "OPENSEARCH_TOOL_READS",
    "OpenSearchToolkit",
    "SAGEMAKER_TOOL_READS",
    "SageMakerToolkit",
    "STEPFUNCTIONS_TOOL_READS",
    "StepFunctionsToolkit",
    "VPCToolkit",
    "VPC_TOOL_READS",
    "Arrivals",
    "TriggerLink",
    "PythonToolkit",
    "PageToolkit",
    "CaseToolkit",
    "AgentCase",
    "CodeToolkit",
    "CodeChange",
    "AskedChange",
    "change_of",
    "CaseFix",
    "CaseLink",
    "CaseNote",
    "CaseRequest",
    "CaseStep",
    "PageIssue",
    "case_of",
    "checked_case",
    "RunbookToolkit",
    "InvestigatorToolkit",
    "McpHub",
    "McpServer",
    "McpToolkit",
    "ServerState",
    "parse_server_text",
    "summarize_dead_letters",
    "summarize_mcp_result",
    "Runbook",
    "RunbookProblem",
    "RunbookShelf",
    "load_runbooks",
    "parse_front_matter",
    "runbook_findings",
    "summarize_message_map",
    "summarize_messaging",
    "summarize_queue",
    "summarize_rule",
    "summarize_runbook",
    "summarize_investigation",
    "LocalSandbox",
    "PYODIDE_VERSION",
    "Workspace",
    "WorkspaceFile",
    "PythonRun",
    "clean_path",
    "summarize_run",
    "summarize_topic",
    "summarize_path",
    "summarize_security",
    "summarize_subnets",
    "summarize_vpc",
    "summarize_vpcs",
    "summarize_workspace",
    "Chart",
    "CHARTS_FOLDER",
    "CHART_THEME",
    "chart_of",
    "image_kind",
    "read_spec",
    "AZURE_API_VERSION",
    "OPENAI_MODEL",
    "MODEL_ENV",
    "PROVIDERS",
    "Provider",
    "Rates",
    "pick_provider",
    "model_rates",
    "hide_secrets",
    "DEFAULT_MEMORY",
    "MemoryState",
    "Note",
    "parse_notes",
    "stamp_notes",
    "drop_notes",
    "memory_findings",
    "MODEL_FILE",
    "SavedModel",
    "SavedModels",
    "read_saved_models",
    "suggest_names",
    "model_keywords",
    "saved_model_note",
    "DEFAULT_CHATS",
    "ChatSummary",
    "chat_title",
    "find_chats",
    "answer_record",
    "answer_from_record",
    "asked_at",
    "focus_of",
    "looking_at",
    "query_prompt",
    "parse_query_reply",
    "system_prompt",
    "investigator_prompt",
    "answer_findings",
    "check_grounding",
    "grounding_findings",
    "Grounding",
    "UnbackedNone",
    "UnbackedCause",
    "unbacked_causes",
    "hedge_root_causes",
    "Recheck",
    "recheck_request",
    "cited_refs",
    "check_citations",
    "calls_by_ref",
    "refs_in",
    "answer_next",
    "reply_findings",
    "parse_reply",
    "checked_call",
    "parse_plan",
    "answer_cost",
    "cache_saving",
    "CACHE_SHARES",
    "explain_model_error",
    "temperature_for",
    "DEFAULT_TEMPERATURE",
    "function_row",
    "summarize_functions",
    "summarize_health",
    "summarize_errors",
    "summarize_runs",
    "summarize_performance",
    "summarize_detail",
    "summarize_code",
    "summarize_source",
    "summarize_search",
    "summarize_symbol",
    "code_locations",
    "file_row",
    "summarize_buckets",
    "summarize_bucket",
    "summarize_listing",
    "summarize_found",
    "summarize_prefix",
    "summarize_file",
    "summarize_preview",
    "count_read",
    "listing_read",
    "save_read",
    "count_arrivals",
    "trigger_findings",
    "summarize_triggers",
    "kb_sync_row",
    "summarize_knowledge_bases",
    "summarize_kb_health",
    "summarize_api",
    "summarize_api_errors",
    "summarize_apis",
    "summarize_calls",
    "summarize_lambda_run",
    "summarize_endpoints",
    "summarize_execution",
    "summarize_executions",
    "summarize_failures",
    "summarize_index",
    "summarize_indexes",
    "summarize_pipeline_run",
    "summarize_pipelines",
    "summarize_running",
    "summarize_alarms",
    "summarize_comparisons",
    "summarize_shape",
    "summarize_state_machine",
    "summarize_state_machines",
    "summarize_stores",
    "summarize_table",
    "summarize_tables",
    "summarize_training_job",
    "summarize_training_jobs",
    "summarize_vectors",
    "summarize_kb_syncs",
    "summarize_kb_files",
    "summarize_kb_search",
    "summarize_kb_chunks",
]
