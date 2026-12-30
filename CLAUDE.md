# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

AWS analysis utilities for SageMaker / Jupyter notebooks, installed with pip as `aws-analyzer`
(`from aws_analyzer import S3View`; see "The PyPI package" below). Each service is **one module** in
`src/aws_analyzer/` (`s3/` (a package, split by layer: see "Architecture of a service package"), `dynamodb/` (a package too), `bedrock_kb/` (a package too) for Bedrock Knowledge Bases and `explore()`, a window to look
through one by clicking, `bedrock_chat/` (a package too) for a chat window on a knowledge base, `sagemaker_env/` (a package too) for the SageMaker notebook itself, its Python environments and what's running, and what's launched from it (training jobs and their logs, endpoints and their traffic, pipelines and their runs), `opensearch/` (a package too) for
OpenSearch vector indexes in Service domains and Serverless collections (and `explore()`, a window to click through them), `lambda_functions/` (a package too) for Lambda functions in one
region or all of them, and `explore()`, a window to click through them and read their logs run by run), `stepfunctions/`
(a package too) for Step Functions state machines and their executions, a companion of `lambda_functions` (see below),
and `apigateway/` (a package too) for API Gateway's REST, HTTP and WebSocket APIs, their routes and the calls their
stages' access logs record, also a companion of `lambda_functions` (for the Lambda run behind a call), and `athena/` (a
package too) for Athena's past queries, what they cost and why they failed, and the Glue Data Catalog's tables and
crawlers (see "Athena" under "Hard constraints"), and `messaging/` (a package too) for SQS queues, SNS topics and
EventBridge rules read as one map (where did my message go?), and `vpc/` (a package too) for VPCs: whether each
subnet where something runs can get out (its route table's `0.0.0.0/0`, a Lambda function behind an internet gateway
stranded), free addresses, NAT gateways' and endpoints' cost and security groups open to the internet. `cloudwatch_logs/` (a package too) reads any log group's lines and what each costs, for the web page alone (it has no
View; see `logs_pages.py` under "The web page"), and so does `ecs/` for ECS services and their tasks (see
`ecs_pages.py` there) and `glue/` for Glue jobs and their runs (see `glue_pages.py` there; Glue's tables and crawlers
are `athena/`'s), `iam/` for IAM roles (see `iam_pages.py` there), `redshift/` for Redshift clusters and
Serverless workgroups (see `redshift_pages.py` there) and `rds/` for RDS and Aurora databases (see `rds_pages.py` there). The code they
all share lives once in `src/aws_analyzer/_kit/`, and what the two Bedrock modules share in
`src/aws_analyzer/_bedrock/` (see "Hard constraints"). `sagemaker_env` isn't `sagemaker` so it's
never mixed up with the SageMaker Python SDK (when each analyzer was a file next to the notebook, a `sagemaker.py`
would have hidden it), and `lambda_functions` isn't `lambda` because `lambda` is a Python keyword
(`from aws_analyzer import lambda` is a syntax error). Up to 0.13.0 each analyzer was also a standalone file to copy
next to a notebook; that's gone, and the package is the one way in.
`s3/explorer/` is S3's window: a clickable file explorer (ipywidgets) on the package's previews, formatting and AWS
calls; `s3_explorer.py`, where it was until 0.20.0, only re-exports it now (an alias: `ALIASES` in `rules.py`).
`agent/` is a companion to `lambda_functions` and `s3`: `AgentView().ask("Which
Lambda failed last night?")`, an agent (LangChain's deepagents, on a model the user picks: Amazon Bedrock, OpenAI, Azure
OpenAI or any LangChain provider) answering questions from
read-only tools built on `LambdaAnalyzer` and `S3Analyzer` (see "The agent" below). It's the one analyzer that is a package rather
than a file, because it grows by toolkits (one module per AWS service it has tools for) and by capabilities of the
agent itself, each in its own module.

## In progress: each service becomes a package

The service modules are being split into packages (core: `helpers`, `models`, `analysis`, `analyzer`; UI: `style`,
`blocks`, `view`, `explorer`), one service per PR, with no change a user can see. The plan, the rules each step keeps,
the recipe and the progress table are in `.claude/skills/modularize/SKILL.md` (`/modularize`). Read it before
changing a service that the table shows as started.

## In progress: the web app (`aws-analyzer serve`)

The reports in a browser tab, growing from the served reports of Phase 1 into a JavaScript-first app: the browser does
the drawing, sorting, searching, graph layout and live updates, and Python keeps the AWS calls and the analysis. The
vision, the rules the web layer keeps, the phases, the open decisions and the progress table are in
`.claude/skills/web/SKILL.md` (`/web`). The web page is desktop only for now: mobile and phone layouts are not a
priority, so don't spend work on narrow screens (see `/web`'s "Desktop only"). Read it before changing anything in `src/aws_analyzer/server/`, and update its
progress table in the same pull request. The web app is to replace the notebook UI: the notebook front ends (reports in
cells, explorer and chat windows) are frozen, getting fixes but no new features, and go service by service once the
web app covers them; the core stays a library. `/web`'s "What blocks a JavaScript-first page" lists what in the shared
code still stops a page drawing data with JavaScript.

## Planned: the agent's harness (`/harness`)

Many agent sessions side by side, each visible as it works and kept across a restart, then streaming, steering,
permission rules, subagents and background runs. What exists today, the design, the rules, the phases, the open
decisions and the progress table are in `.claude/skills/harness/SKILL.md` (`/harness`). Read it before changing how the
agent's questions are run, stored, stopped, paused or shown, and update its progress table in the same pull request.

## Restyling a web page (`/redesign`)

A page that reads like a grid of equal cards is redesigned the way the Lambda function page's Overview was: a
one-sentence verdict with its next step, one strip of numbers, one chart that tells the story, a numbered list of
fixes, a side column at a glance, in the page's own colours, with motion that helps. The process (screenshot on demo
data, name what looks generated, prototype inside the real page, check light, dark and a video, then build), the
design rules and the pieces to reuse are in `.claude/skills/redesign/SKILL.md` (`/redesign`). Read it before
restyling any page in `web/`.

## Product goal: help the user decide what to do

The tool should be simple to use, and its output should help the user decide what to do next. It should not just
dump AWS data. Assume the reader is a data scientist in a notebook, not an AWS expert. Judge every new command and
report against these rules (the existing code follows them, so match it):

- **Say what it means, not only what it is.** Explain things in plain English, and keep the raw JSON as a secondary
  view. `policy()` and `bucket_info()` describe bucket policies and lifecycle rules as sentences, and `get()`
  expands nested items.
- **Findings should lead to an action.** A `*_findings` function returns `("warn" | "info", message)` pairs. Each
  message says what's wrong and why it matters, puts a price on it when it can ("costing $12.40/month"), and
  names the next step: a command to run (`"... (see what_if)"`), a setting to change, or the exact call to copy.
  For example, `table_info` shows the `query(...)` call for each index, `deleted` shows the restore call, and
  `what_if` shows the rule's JSON. Views show findings as one `_Findings` panel (warnings first; `empty=` says so
  when every check passed), and a main report ends with a `_Next` block: two or three calls worth running next,
  with the arguments filled in from the report by `_call(...)` (`get('orders', 'USER#0', 'ORDER#0000')`).
- **Put the answer first.** Start with a title and cards holding the few numbers that matter, then the tables of
  detail. A card gets a tone (`("Encryption", "none", "warn")`) only when a warning in the same report is about it. Use units people know: `human_size`, `human_money` (USD per month), `human_age`, and comma-separated
  counts. Avoid raw bytes, epoch times and DynamoDB JSON.
- **Be forgiving about input.** Accept `s3://bucket/prefix` or `bucket/prefix`, `"10MB"`, `"7d"` or
  `"2024-05-01"`, and key values of the wrong type (`"42"` for a number key). Pick sensible defaults so the
  one-argument call is useful.
- **Be honest about limits and cost.** Label estimates as estimates and show which prices were used. Say when a
  result is partial ("Scan stopped at the limit..."). Stop early on expensive scans by default, and show what the
  command itself read or cost.
- **Never show a traceback.** A missing permission, a missing optional package or a broken file becomes a short note
  that says what's missing and how to fix it. The rest of the report still renders.
- **Keep it discoverable.** `help()` is the entry point, so the first paragraph of each command's docstring should
  read as a plain description of what the user will see. Every public View command goes in one of the View's
  `_GROUPS` (a test checks it), and `help("name")` shows the whole docstring.

## Commands

```bash
pip install -r requirements-dev.txt            # pinned versions; moto, pytest, ruff, fastavro, openpyxl, pypdf, pypdfium2, pillow, tqdm
python -m pytest                               # all tests (moto, no AWS account needed)
python -m pytest -n auto --dist loadgroup      # the same on every CPU, as CI runs it (pytest-xdist)
python -m pytest tests/test_dynamodb.py        # one file
python -m pytest tests/test_s3.py::test_ls     # one test
python -m pytest -k "policy"                   # by name
ruff check .                                   # lint: real errors and the style rules ruff can check (ruff.toml)
python -m build                                # the PyPI sdist and wheel, in dist/ (twine check --strict dist/*)
make web                                       # the web page: web/ (Preact, TypeScript) built into server/static/dist/;
                                               # needs Node; commit dist/ with the change
pip install -r requirements-docs.txt           # the guide site: mkdocs, mkdocs-material
mkdocs serve                                   # preview docs/ at http://127.0.0.1:8000
mkdocs build --strict                          # what the Docs workflow runs: broken links and anchors fail
python .claude/skills/check/snapshot.py run OUT [--root CHECKOUT]  # every report as text and HTML (pip install time-machine)
python .claude/skills/check/snapshot.py compare BASE NEW           # what a refactor changed in them (see /check)
python .claude/skills/agent-eval/evals.py check   # every question the agent is graded on can be answered (no model)
python .claude/skills/agent-eval/evals.py run --model M,N --repeat 3 --workers 8 --out A.json   # the agent graded on
                                               # demo data, models side by side, with an HTML report beside A.json
python .claude/skills/agent-eval/evals.py compare A.json B.json   # what an agent change did to it (see /agent-eval)
make <task>                                    # or python makefile.py <task>: setup, test, lint, check, build, docs, demo, ...
make                                           # the tasks by group; makefile_look.py is how makefile.py prints (Rich,
                                               # or pip's copy of it, else plain): a new task needs its TaskLine
make lab                                       # Agent Lab's server on your AWS account, installed into .agent-lab/ the
                                               # first time; ARGS="--demo" on a made-up account
make local                                     # the wheel in a fresh venv (.local-check/), installed as pip does,
                                               # then every service's demo reports run on it; ARGS="--live" reads AWS
make local-agent                               # the same for the agent: a Python 3.11+, the wheel with [all], the
                                               # sandbox's Pyodide files, and the agent's demo question
aws-analyzer serve                             # every service's reports in a browser tab (server/; see below)
aws-analyzer serve --allow-uploads             # the same, able to upload and copy files in S3
aws-analyzer demo                              # the page on a made-up account in moto (server/demo.py; the demo extra)
make clean                                     # what the tasks built in the checkout; ARGS="--all" also the
                                               # sandbox's ~/.cache/aws-analyzer, ARGS="--dry-run" only says
make envs                                      # the Python environments here (sagemaker_env's environments())
make install-env                               # this checkout into ones you pick, asked in the terminal (or --env,
                                               # --extras, --kernel, --yes): pip in each, a Jupyter kernel if asked
```

CI (`.github/workflows/ci.yml`) also checks that each analyzer module imports with only boto3 installed, each in a
fresh interpreter (the `agent/` package once its own dependencies are installed), and its Package job builds the wheel,
runs `twine check`, installs it with its dependencies and imports every module (`.claude/skills/check/run.py` does
both, blocking every package but boto3, except for the agent). To reproduce the first locally, in an environment with
only boto3:

```bash
cd src && for f in aws_analyzer/[!_]*.py aws_analyzer/[!_]*/__init__.py; do m="${f%/__init__.py}"; [ "$(basename "$m" .py)" = agent ] && continue; python -c "import aws_analyzer.$(basename "$m" .py)" && echo "ok: $m"; done
```

## Hard constraints

- **No imports between analyzers; shared code lives in `_kit/`.** An analyzer imports only the standard library,
  boto3 / botocore and `._kit` (a companion also its parent, and the two Bedrock modules `._bedrock`), so importing
  one loads no other
  (`tests/test_package.py` checks). `src/aws_analyzer/_kit/` holds what they all need, written once: `fmt.py`
  (`human_size`, `human_money`, `human_age`, `parse_size`, `parse_time`, `_plural`, `_duration`, `_fmt_dt`,
  `_as_int`, `HOURS_PER_MONTH`, `file_extension`, `Stat`, ..., and the time zone reports show times in:
  `set_timezone`, public as `aws_analyzer.set_timezone`, or the `AWS_ANALYZER_TZ` environment variable, UTC by default;
  `_in_zone` converts a moment, `_fmt_dt(moment, zone=True)` names its zone in a sentence and `_tz_label()` in a
  column's header, so never write "UTC" after a time; CloudWatch's daily numbers stay in UTC days and say so, and naive
  times `parse_time` reads are in that zone; `tests/conftest.py` sets UTC back after each test), `days.py` (pure: a window of whole UTC days, `days` of them up to `until`: `day_end`, `hours_window`, `listed_window`,
  `days_covered` for a month's estimate, `last_days` and `over_days` in words, `read_until`), `text.py` (`_esc`,
  `_clip`, `_pad`, `_width`, `_text_bar`, and the windows' search: `search_rank`, `_marked`), `deps.py` (`_require`, `_in_notebook`), `names.py` (pure: how
  every service finds a thing by the name someone typed: `matches_name` for `match=`, `same_name` for one that differs
  only by case, `close_names` / `did_you_mean` for a typo, `near_words`; **a name is never looked up by its exact case
  alone, and a typo gets the closest names, never another thing's answer**), `logfilter.py` (pure: CloudWatch's filter
  patterns are case-sensitive, so a searched phrase is sent as `any_case_pattern` and each line checked again with
  `holds_text`), `loglevels.py` (pure: when a log line
  says it worked, `fields_say_success`, `text_says_success`: a SUCCESS level or an HTTP 2xx, never its words), `errors.py`
  (`_error_code`, `_error_name`, `_why`, `_Hint`), `answers.py` (pure: `QuickAnswer`, what Nim says beside a verdict on
  the web page, each service's made in its own `answers.py`), `blocks.py` (the
  render blocks every service uses, `_Title`, `_Cards`, `_Table`, `_Note`, `_Text`, `_Findings`, `_Verdict` (a report's answer in one coloured sentence), `_Next` and the
  `_Tone` cell, and the registry of how each kind is drawn: `_Report`, `@_draws`), `blockjson.py` (the blocks as JSON
  for the web page: each kind's `@_draws(kind, "json")`, `_report_json`, `_look_css`; a block without one also sends
  its fields as `data`, `_block_fields`; the calls a finding, note or next step names come as `actions`, `_action`, and the tool's sentences as parts, `_prose_parts` (text, money, calls), a note's lead and a finding's headline and points split as the notebook splits them (`_finding_parts`); a chart also sends its `html`, and it and every block drawn as HTML a `label` (`_label`: its title, else its first heading); a
  table's cells come with `sort_values` and `sort_kinds`) and `render.py` (`_base_css`,
  `_prose`, `_lead`, `_call`, `_signature`, the shared blocks' drawers with the tables' sorting, filters and key
  columns, `_report_html`, `_render_text`, `_blocks_html`),
  `progress.py` (`_progress_bar_class`, `_progress_bar`, `_progress_text`), `view.py` (`_BaseView`, which every
  `<Service>View` subclasses: `_show`, `_progress`, `help()`, `_price_basis`; `@_friendly_errors`; `_commands`) and
  `analyzer.py` (`_BaseAnalyzer`, which every `<Service>Analyzer` subclasses: the session, `_config`, `prices`,
  `region`, `_cached_client`, `_paginate`, `_map`; see "Architecture of an analyzer file"), `pycode.py` (pure: `python_literal`, a JSON value laid out as Python for code to copy; `PythonName`, a variable in it), `highlight.py`
  (`_python_html`, `_json_source_html`, `_shell_tokens`: code in colour, for the chat's code to copy, the Lambda
  explorer's Code tab and a markdown answer's code blocks, which `_MarkdownTree` sends as `tokens`),
  `jsontree.py` (the `_JsonTree` block, JSON you can fold: S3's .json previews and Lambda's configuration; a service
  that shows one adds `_json_tree_css(_ROOT)` to its `_EXTRA_CSS` in `_base_css`), `charts.py` (charts any report can
  hold, each drawn in HTML and text and adding its own rules to `report.rules`, so no service's stylesheet changes:
  `_Meter`, an amount against a limit as one bar of `_Part`s, the part past the limit in red, an optional `mark` for a
  setting that would do; `_Split`, a whole as one bar of its parts, which `_fold_parts` cuts to the largest few and
  "N others", so a whole of thousands draws like one of five; `_Treemap`, the same parts as tiles laid out by
  `_squarified` (S3's summary: what takes the space by folder), one line in text; `_Bars`, an amount per day or hour,
  the bad part red; `_Dots`, a `_Point` per event by time and amount under a limit line, which past `most` points
  draws a band (median to highest per slice) and keeps only the toned points as dots: Lambda's performance report,
  its runs under the timeout, beside a `_Meter` of memory marked at `memory_to_try`),
  `themes.py` (how a View's reports
  look: `set_theme`, public as `aws_analyzer.set_theme`, or the `AWS_ANALYZER_THEME` environment variable, `console`
  by default; `THEMES` are console, soft, editorial, brand and classic, the stylesheet's own look with no rules of its
  own; `_theme_css(root, name)` scopes every rule of a theme to `.<root>.theme-<name>`, the class `_report_html` puts
  on the report's box, because a notebook applies every output's `<style>` to the whole page and an earlier output
  must keep its theme; the tones are custom properties, lighter on a dark page (`_DARK_PAGES`, `_UNSET_PAGE`, which
  the windows' terminal theme reads too); `_BaseView._show` passes `theme=_theme_name()`, and so does every explorer
  window, with the theme it opened with (`self._theme`, its `_theme_css` held once in the window's style and dropped
  from each page by `_html`), while the chat windows call `_render_html` with none, so they keep their own look; a new rule in `_BASE_RULES` for a shared block may need a
  line in each theme, and `demo.py --look` / a `Figure(theme=)` in `shots.py` show one)
  `preflight.py` and `resource_policy.py` (core: whether a job would be allowed, asked before it starts; see "A write is
  checked before it starts" under "The web page"),
  `focus.py` (`Focus` and `FocusPart`: what an explorer window is showing, as data, pure; each explorer's `focus`
  property builds one in its own `explorer/focus.py`, a `_FocusReads` mixin, and `chips()` / `value(key)` /
  `without(key)` read it),
  `datasets.py` (pure: a report as data, `ReportData` of `DataTable`s, each `DataColumn` with its meaning, kind
  (`KINDS`: 'ms', 'share' 0 to 1, 'time', ...), how to read it, `bar=` and `tones=`, plus `Recipe`s (pandas lines) and
  `DataChart`s; `.to_df()`, `data["runs"]`, `.guide()`; `nearest_rank`, `median_of`, `by_hour`), `workbook.py` (a
  ReportData as an .xlsx through openpyxl, `_require`d: Summary, Charts (Excel's own charts), a sheet per table (an
  Excel table, number formats by kind, data bars, coloured cells) and How to read; `cell_value` makes a value what a
  cell holds), `dataview.py` (UI: the `_DataGuide` fold a report ends with, and `_DataCommands`, the mixin giving a
  View `data()` and `to_excel()`; see "Reports as data" under "How the View layer works"),
  and `window.py`, what the four notebook windows share (see "The windows' kit" under "How the View layer works").
  Each analyzer imports the names it uses (`from ._kit.fmt import human_size, ...`), so `aws_analyzer.s3.human_size`
  still works, and `rules.py` fails when an analyzer defines a name `_kit` has: a copy. `_kit` never imports an
  analyzer, and it follows the same import-time rule as they do. Each service sets its look: `_ROOT` (its CSS root
  class), `_CSS = _base_css(_ROOT, _EXTRA_CSS)` (the shared rules, then its own blocks' rules; the chat also passes
  `theme=`, `restyle=` and `after=`, because its reports match its window), `_BADGE`, `_LOOK = _Look(_CSS, _ROOT,
  _BADGE)`, and `_render_html(blocks, max_rows, theme="")`, which is `_report_html` with its `_LOOK` and the theme to
  draw in (its View's `_render_html` attribute points at it).
  What `bedrock_kb/` and `bedrock_chat/` share is written once in `src/aws_analyzer/_bedrock/`, a package by
  topic: the Bedrock price tables, `DEFAULT_MODEL`, `model_price` and `short_model` (`prices.py`), the region's model
  list (`parse_models` in `foundation_models.py`, into `ModelInfo`), what Bedrock returns (`Passage`, `Citation`,
  `KBDocument`, `ModelInfo` in `models.py`; `parse_retrieve`, `parse_document`, ... in `parsing.py`), knowledge base
  IDs, source names and name matching (`helpers.py`), the filter helpers (`build_filter`, `with_data_sources`,
  `describe_sources` in `filters.py`), the cost and token estimates (`estimates.py`), the question's words and
  snippets (`words.py`), the answer's markdown (`_Markdown`, `_with_markers`, `_answer_lines` in `markdown.py`), the
  `_Answer`, `_Json` and `_Download` blocks with their drawings and `_file_list_blocks` (`blocks.py`, the one UI
  module), and a file's link and the list of files saved as text (`presigned_url`, `parse_list_link`,
  `file_list_lines`, `write_file_list`, `SavedFileList`, `_notebook_href` in `files.py`). It's Bedrock's, so
  it isn't in `_kit`: only those two import it (`SHARED` in `rules.py`), it imports `_kit` and never an analyzer, and
  `rules.py` fails when either defines one of its names. Each imports the names it uses from the module that defines
  them, and the public ones it doesn't as `from ._bedrock.prices import model_price as model_price` (a re-export ruff
  accepts), so `bedrock_chat.model_price` still works; `_bedrock/__init__.py` re-exports only the public names. The price tables are one dict for both: `prices=` / `model_prices=` copy them per analyzer, so nothing edits
  them. Some names are the same in both files but mean different things, and stay in each: `Answer`, `DEFAULT_PROMPT`,
  `parse_rag`, `describe_filter`, `answer_findings`, `_question_text` and the View's `_answer_blocks`.
  A test that patches a helper patches it where it's looked up: on the analyzer module for a call the analyzer
  makes (`monkeypatch.setattr(s3mod, "_require", ...)`, `monkeypatch.setattr(chatmod, "_cell_number", ...)`: the
  chat's View asks it), on the `_kit` (or `_bedrock`) module for a call it makes
  (`monkeypatch.setattr(viewmod, "_progress_bar_class", ...)` with `from aws_analyzer._kit import view as viewmod`:
  `_ProgressLine`, the line `_BaseView._progress` shows, makes that call, and `_BaseView.__init__` asks
  `_in_notebook` there too; an explorer's once-per-cell display asks `_cell_number` on `_kit.window`).
  The exception is a companion (`COMPANIONS` in `.claude/skills/check/rules.py`). `stepfunctions/` is one of
  `lambda_functions`: `analyzer._lambda_module()` imports it the first time a failed Lambda step's run is read, and
  it reuses only Lambda's public names (`LambdaAnalyzer.log_events(name, request_id=...)`, `split_runs`,
  `parse_report`, `readable_line`, the `LogRun` it gets back), so `import aws_analyzer.stepfunctions` loads no
  other analyzer. `apigateway/` is one too, the same way: `analyzer._lambda_module()` is imported the first time
  `lambda_run(api, call)` reads the run behind a call (by the `$context.integration.requestId` its access log line
  records), with `log_events`, `split_runs` and `readable_line` only. The `agent/` package imports
  `lambda_functions` (its Lambda toolkit's `_lambda_module()`, imported when the first tool runs; its type hints
  import it under `TYPE_CHECKING`) and reuses it instead of copying it, and so it does with every analyzer a later
  toolkit reads through (`COMPANIONS["agent"]` lists them; `rules.py` checks each agent module's AWS operations against
  the services of the analyzers that module imports, `_parents_reached`, and reads a dict's keys as labels), and the third user of `_bedrock/` (`SHARED`), for the
  `_Answer` block its answers are drawn with. `rules.py` checks each of its modules like an analyzer file, reading
  relative imports from the module's own package (`from ..budget import` is the agent's, `from ...lambda_functions
  import` the analyzer). Nothing imports a companion.
- **boto3 + stdlib only at import time** (the agent is the exception: see below). pandas, pyarrow, IPython, pypdf, pypdfium2, pillow, openpyxl, etc. are
  optional and are imported lazily inside the function that needs them, via `_require(module, purpose)` (raises an
  ImportError that says what to `pip install`; pass `package=` when the pip name differs, `_require("PIL.Image", ...,
  "pillow")`) or a local `from IPython.display import ...`. tqdm (and ipywidgets for its notebook widget) is the
  exception that fails quietly: `_progress_bar_class` (`_kit/progress.py`) loads it with `importlib`, and without it the
  progress line is plain text. `bedrock_chat`'s window loads ipywidgets with `_require` in `app()`. The agent's
  packages (deepagents, langchain, langchain-core, langchain-openai, langchain-aws, langgraph, mcp) are the package's
  own dependencies, so `agent/` imports them at the top of the module that uses them, never through `_require` or an
  import check (`AGENT_TOP_LEVEL` in `rules.py`); no other analyzer imports them. Deno (the `sandbox` extra) and a
  third provider's LangChain package (langchain-ollama, ...) stay optional.
- **Read-only against AWS.** Nothing writes to a bucket, table or knowledge base (e.g. S3 `deleted()` shows the
  restore call but never runs it, and Bedrock findings show the `start-ingestion-job` command instead of syncing; only the web page's Sync now button starts
  a sync, `bedrock_kb/start.py`),
  but for the web page's S3 uploads and copies, only under `serve --allow-uploads` (`s3/writer.py`'s `S3Writer`, its
  calls marked `# writes-on-request:`; see `s3_uploads.py` under "The web page"; nothing deletes or moves an object),
  and nothing stops a notebook, deletes an app or endpoint, or deletes a local file (`sagemaker_env` shows the
  `aws sagemaker stop-notebook-instance ...` / `rm -rf ~/.../.Trash-1000/*` command instead). The two exceptions are
  `aws_analyzer.clean_up()` (`_kit/local_files.py`'s `remove_local_files`, drawn by `_kit/housekeeping.py` with
  `local_files()`), which removes the S3 and Lambda downloads folders beside the notebook only when they hold
  aws-analyzer's `.gitignore` (`_made_by_aws_analyzer`) and aren't `_protected_folder`s, the agent sandbox's cache
  (`$XDG_CACHE_HOME/aws-analyzer`, but never its `agent/`, `history/` and `watch/` folders, `KEPT_IN_CACHE`: the memory, saved chats, the explorers' recent places and the watched things), and, only when named, the chart files in `agent-charts/` (never another file
  there), and
  `s3`'s `clean_downloads()` (`s3/analyzer/downloads.py`, with every guard below), which deletes what the user
  downloaded, and only from a downloads folder s3 made:
  `S3Analyzer._make_downloads_folder` writes `_DOWNLOADS_MARK` (a `.gitignore` of `*`) when the folder is new or
  empty, `_made_for_downloads` checks for it, and `_protected_folder` (`_kit/local_files.py`, shared with `clean_up()`) refuses the notebook's own folder, the home
  folder and the ones above them, even when marked. Local files are only written where the user asks: S3 downloads,
  `lambda_functions`' `download()` and the explorer's Download .zip (`LambdaAnalyzer._save_package`: one .zip, written
  to `<name>.zip.part` then renamed, in `lambda-downloads/` or the path given; a downloads folder it makes gets its own
  `_DOWNLOADS_MARK`, and nothing in Lambda's module ever deletes a download) and `how_it_works_page()` / the explorer's
  ↗ Open in a tab (`_save_page`, through the same `_write_download`: `<name>-how-it-works.html`, the report drawn by
  `style._render_page` as a whole document, `_kit.render._page_document`), `bedrock_chat`'s `save_runs()` /
  `log=`, which only append lines, and both Bedrock modules' `save_file_list()`, the KB explorer's ⬇ List and the
  chat's Files list's ⬇ List (`_bedrock.write_file_list`: one .txt of the files' paths or links, written to
  `<name>.part` then renamed, beside the notebook or at the path given; it replaces a file of that name and never
  deletes one), a View's `to_excel()` (`_kit/workbook.py`'s `write_workbook`: one .xlsx, written to `<name>.part`
  then renamed, under a free name in `aws-analyzer-exports/` beside the notebook, or at the path given, which it may
  replace; it never deletes one), the agent's memory (`AgentAnalyzer(memory=True)`: one SQLite file, `~/.cache/aws-analyzer/agent/memory.sqlite`
  or the path given, holding its notes about each account; only the model's writes to `/memories/AGENTS.md` and the
  user's `forget()` / `forget_all()` change it, and nothing deletes the file), the agent's saved chats
  (`AgentAnalyzer(chats=True)`: one SQLite file, `~/.cache/aws-analyzer/agent/chats.sqlite` or the path given, holding
  each answer as JSON and LangGraph's checkpoints; only answers and the user's `rename_chat()` / `delete_chat()` change
  it, and nothing deletes the file), the S3 and Lambda explorers' recent places (`_kit/history.py`'s `PlaceHistory`, `history=True` by default: one SQLite file, `~/.cache/aws-analyzer/history/places.sqlite`, `AWS_ANALYZER_HISTORY`'s path or the `history=` path given, holding each folder's s3:// path or function's ARN and when it was opened, per account and explorer, the newest `KEPT_VISITS`, and a `Snapshot` of each (`save_snapshot`, JSON: S3's `FolderLook`, counts and size, in `s3/explorer/changes.py`; Lambda's `FunctionLook`, the CodeSha256, settings and a hash of each error cause, in `lambda_functions/analysis/changes.py`), at most `SNAPSHOTS_KEPT` per place, looks within `VISIT_GAP_MINUTES` one visit, so `snapshot_before()` is an earlier visit's, which the S3 overview (`folder_changes`, ● on new rows) and the Lambda explorer (the Changed chip, `change_findings` merged into the Overview's findings by `_with_findings`, `new_causes_finding` on the Errors tab) compare with; only opening a place and the user's `forget_recent()` change it, and nothing deletes the file; `tests/conftest.py` sets `AWS_ANALYZER_HISTORY=off`, and so do the explorers' `*_shots.py` but for their recent figures), `aws-analyzer serve`'s watched things (`server/watch/store.py`: one JSON file of names and what to tell about each, `~/.cache/aws-analyzer/watch/watches.json` or `AWS_ANALYZER_WATCHES`'s path or off, which `tests/conftest.py` sets, written to `<name>.part` then renamed; only Watch, Tell me when…, Sets, their ✕, a wait moving on and news change it; beside it, `<name>.lock` and per place `<name>.<hash>.watching`, empty files servers lock, and `<name>.<hash>.wall`, the reading server's newest wall, `watch/sharing.py`), its notifications (`server/notifications/`: one JSON file beside it, `<name>.notifications.json`, with a `.lock` of its own, written the same way and shared by servers the same way; what happened, reading and Clear change it), what it follows to its end (`<name>.follows.json` beside it, names only; an entry goes once it ended or is let go), `aws-analyzer serve`'s link (`server/running.py`: one `<port>.json` in the cache's `servers/`, mode 0600, removed
  by `serve` when it stops and by `aws-analyzer url` once its server is gone, never another file), the agent's `LocalSandbox.prepare()` (Pyodide's files, each checked against its SHA-256 and written
  to `<name>.part` then renamed, in `~/.cache/aws-analyzer/pyodide/<version>/` or the `cache=` given; the model's code
  itself writes nothing on disk: its files stay in memory), the agent's `save_charts()` (`charts.write_charts`: an
  answer's charts, each to `<name>.part` then renamed, in `agent-charts/` or the folder given, a taken name getting a
  number, so it never replaces a file), its `save_files()` (`made_files.write_files`: the files it made for an answer,
  the same way, in `agent-files/`), the agent's MCP servers (`AgentAnalyzer(mcp=True)`: one mcp.json,
  `~/.cache/aws-analyzer/agent/mcp.json`, `AWS_ANALYZER_MCP`'s path or the file `mcp=` names, in the `mcpServers` /
  VS Code `servers` shape; `mcp_servers/files.py`'s `write_servers` keeps its other keys, writes `<name>.part` then
  renames, mode 0600; only `add_mcp()`, `remove_mcp()`, `update_mcp()`, `import_mcp()` and the 🔌 mcp panel change
  it, and nothing deletes the file; `tests/conftest.py` sets `AWS_ANALYZER_MCP=off`), the agent's saved models (`AgentAnalyzer(remember_model=True)`, the
  default: `saved_model.py`'s one JSON file, `~/.cache/aws-analyzer/agent/model.json`, `AWS_ANALYZER_MODEL_FILE`'s path
  or the path given, a `SavedModels`: each model's provider, model, endpoint, API version and the key given under its
  name (the one given, `use_model(name=)`, else `model_names.py`'s `suggest_names`, cute names from the model's words),
  and the one in use; written to `<name>.part` then renamed, mode 0600, by `_remember_model` once a model named in the
  call or `use_model()` makes its chat model, and by `use_saved_model()`, `rename_model()` and `forget_model(name)`;
  read when the call names no model and `AWS_ANALYZER_AGENT_MODEL` is unset; only the user's `forget_model()` deletes
  it; `tests/conftest.py` sets `AWS_ANALYZER_MODEL_FILE=off`; the View's model commands are the `_ModelCommands`
  mixin in `window/model_commands.py`, since `view.py` is at its line limit), and `sagemaker_env`'s
  `new_env()`, which makes a Python environment and its Jupyter kernel
  (`SageMakerAnalyzer.create_env`, in `sagemaker_env/envs.py`'s `_EnvMaking` with nothing else, runs an `env_plan`'s commands, conda / mamba / micromamba or uv, pip and
  `ipykernel install --user`, through `_run`, a subprocess without a shell; it writes the environment's folder and its
  kernel, refuses a folder that's there and isn't an environment or has another Python, and never removes anything:
  findings show `rm -rf ...` instead).
  Bedrock `Converse` generates text and changes nothing, so its call line carries a `# read-only:` comment for
  `rules.py` (RetrieveAndGenerate and RetrieveAndGenerateStream pass as `Retrieve*`; `rules.py` maps the stream to
  the `bedrock:RetrieveAndGenerate` permission), and so does `opensearch`'s `InvokeModel` (in `opensearch/analyzer.py`), which only
  embeds a question. `opensearch` also talks to each domain's or collection's own REST API, signing requests with botocore's
  `SigV4Auth` (service `es` or `aoss`) and sending them with botocore's `URLLib3Session`, so no OpenSearch client
  library is needed. `rules.py` can't see those calls: `OpenSearchAnalyzer.request()` sends GET, and POSTs only to
  `_search` / `_count` (`_READ_POSTS`), refusing anything else before it's sent, and `tests/fake_opensearch.py` fails a
  test on any other request. Index fixes (replicas, force merge) are shown as opensearch-py calls, never run.
  `lambda_functions` never changes or deletes a function (findings show the `aws lambda ...` /
  `aws logs put-retention-policy ...` command instead), and invokes one only in `invoke()` (`invoke.py`'s
  `_InvokeRuns`, the one write the package has: `LambdaView.invoke()` runs a function once with the user's event,
  synchronously with `LogType=Tail`, on a client of its own that never retries (`_invoke_client`: a retry would run it
  twice), and reads the run whole from CloudWatch Logs when the 4 KB tail is cut; its pure side is
  `analysis/invoke.py`, `event_payload`, `tail_events`, `Invoked`, `invoke_findings`, drawn by `blocks/invoke.py`;
  the explorer's Logs tab has it as ▶ Invoke, `explorer/invoke.py`'s `_InvokeBox`: an event box, the run merged into
  the runs first and opened (`_mine`, request ID -> Invoked; `_with_mine`, `_mine_first`, the You ran chip), what was
  sent and returned above its lines (`_mine_html`), ▶ Invoke with this event under a run whose event is known;
  the client call carries `# runs-on-request:`, which `rules.py` accepts for Lambda's Invoke, Step Functions'
  StartExecution and Bedrock's StartIngestionJob only (`RUNS_ON_REQUEST`; the last two only in the modules `STARTERS`
  names, `stepfunctions/start.py`'s `ExecutionStarter` and `bedrock_kb/start.py`'s `SyncStarter`, for the web page's
  Start tab and Sync now button, classes of their own so the View and the agent have no way to start one); it's in the View's `_CHANGES`, so `next()` never runs it, and in the agent's
  `_NOT_SUGGESTED`, whose guard refuses Invoke anyway); its `filter_log_events` call lines carry `# read-only:`
  comments (`FilterLogEvents` isn't a Get/List/Describe name), and `code()` and `download()` download the deployment
  package with urllib from the short-lived S3 link `GetFunction` returns (`LambdaAnalyzer._download`, https only),
  which `rules.py` can't see. `how_it_works()` reads the package's Python with `ast` and never runs, imports or
  `exec`s any of it. Environment variable values never reach a report: `parse_function` keeps their names, and
  `Function.raw` (the configuration shown folded) has the values replaced by `(hidden)`. The agent only calls the
  analyzers' read methods (code it writes runs only in a `Workspace` the user passes, with no AWS credentials), and `_Guard` hooks every client a toolkit's analyzer makes for it (`attach` swaps its
  `session` for a `_GuardedSession`, whose `client()` hooks what it makes, and wraps Lambda's `_service`, which also
  hands out clients passed in) on `before-parameter-build`, refusing any operation outside `READ_PREFIXES` (Get, List,
  Describe, Head, Filter) and `SEARCHES` (Bedrock's `Retrieve`, by name) with `ReadOnlyError` before its request is
  built. The one exception is the tools of the MCP servers the user adds (`mcp_servers/`, `toolkits/mcp_tools.py`):
  they're the servers', not AWS calls through a toolkit's analyzer, so the guard can't see them; a tool that doesn't
  say it only reads (MCP's `readOnlyHint`) pauses for Run or Skip first (`asks_first`, a `BigRead` with no
  `smaller`), a stdio server gets PATH and HOME and its own env, never the kernel's AWS credentials, and results go
  through `hide_secrets`. The S3 tools read names, sizes, dates and
  headers, never an object's body; the model is reached through LangChain, not boto3, so
  `rules.py` sees none of it. Keep it that way; README lists the read-only IAM permissions per service, so update that list
  when a new AWS API call is added. `rules.py` finds the services from `session.client("<literal name>", ...)`
  calls, so create each client with its service name spelled out (see `SageMakerAnalyzer._service`), or its
  operations go unchecked.
- `apigateway/` reads both API Gateway clients (`apigateway` for REST, `apigatewayv2` for HTTP and WebSocket) into
  one model (`analysis/parsing.py`: `Api`, `Route`, `Integration`, `Authorizer`, `Stage`), CloudWatch's
  `AWS/ApiGateway` numbers (a REST API by `ApiName`, the others by `ApiId`; per route only with detailed metrics) and
  the stages' access logs (`FilterLogEvents`, `# read-only:`). A line is read by its stage's own format
  (`analysis/access_log.py`: `read_format` maps a JSON format's keys to the `$context` variables they hold, or turns
  a text format into a regex, `parse_access_line` into a `Call`), so any format works; `suggested_format` and
  `access_log_command` are the format and the `aws apigateway update-stage` command findings show. IAM authorizes
  every read as `apigateway:GET`, so `IAM_ACTION` in `rules.py` maps each operation to it. Only the web page's Test
  tab sends a request to an API (`calling.py`'s `ApiCaller`, a class of its own so the View and the agent have no way to:
  GET, HEAD and OPTIONS, to `execute-api` addresses only); `routes()` shows `curl_command` / `curl_lines` (`analysis/try_it.py`) to copy.
- `athena/` reads Athena (workgroups; past queries: `ListQueryExecutions` per workgroup, IDs newest first, stopping
  at the first page older than `since`, then `BatchGetQueryExecution`; a query's saved results with `GetQueryResults`),
  the Glue Data Catalog (databases, tables, partitions, crawlers and their metrics) and S3 (`check_location`: one
  `ListObjectsV2` of `MaxKeys=10` per table, folder markers ignored; `list_location` for one table's size). It never
  starts a query, since Athena writes every query's results to S3: `query_code()` shows the boto3 / awswrangler code
  (`analysis/sql.py`'s `run_code`, `pandas_code`) and findings show SQL (`ctas_sql`, `repair_sql`) and `aws athena` /
  `aws glue` commands. Cost is `analysis/cost.py`'s `billed_bytes` (rounded up to the MB, `minimum_mb`, nothing for
  FAILED, DDL / UTILITY or a reused result); `query_shapes` groups runs by `normalize_sql`; `analysis/failures.py`
  sorts messages into kinds (`KNOWN_FAILURES`: meaning, fix); the tables a query reads come from its SQL
  (`tables_in_sql`), so a query through a view counts for the view.
- `vpc/` reads EC2's Describe calls (VPCs, subnets, route tables, NAT and internet gateways, endpoints, security
  groups, network interfaces, flow logs) and CloudWatch's `AWS/NATGateway` bytes into `VpcFacts`. `analysis/` is pure:
  `routing` (`subnet_ways`: each subnet's `0.0.0.0/0` through its route table or the main one, `OUT` / `PUBLIC` /
  `BROKEN` / `PRIVATE`; what runs there from its interfaces, NAT gateways' and endpoints' own interfaces marked by
  `mark_own_interfaces`), `findings` (stranded subnets with the commands that route them through a NAT gateway,
  missing gateway endpoints, few free addresses, unused or cross-zone NAT gateways, groups open to the internet,
  private DNS off, no flow logs), `cost` and `overview`. `tests/fake_vpc.py`'s `seed(now)` makes acme-prod in moto,
  with its NAT traffic put with PutMetricData; demo.py's `seed_vpc()` uses it.
- `messaging/` reads SQS, SNS, EventBridge, CloudWatch (`AWS/SQS`, `AWS/SNS`, `AWS/Events`) and Lambda (event source
  mappings, a function's timeout and resource policy) into one model, and never calls `ReceiveMessage`: receiving
  hides a message from its readers and counts as a try towards its dead-letter queue, so the reports use counts, ages
  and settings only. `analysis/` is pure: `parsing`, `policy` (`allows` reads a queue's or function's policy for one
  service principal and source ARN, a condition it can't judge counting as met; `blocks_services` is the AWS managed
  key `alias/aws/sqs`, which SNS and EventBridge can't use), `words` (`describe_pattern` / `describe_filter`),
  `commands` (the `aws sqs` / `sns` / `events` commands findings show), `access` (feeders, blocked senders and
  `access_fixes`, one SetQueueAttributes per queue since it replaces the whole policy), `queues` / `topics` / `rules`
  (findings), `world` (reports and findings built from an `Overview`) and `flow` (`follow_map`, the tree `follow()`
  draws), `layout` (`map_layout`: the map as boxes in columns, each parent level with the middle of its branches,
  a queue reached two ways drawn once, at most `MOST_BRANCHES` per parent with problems kept and the rest one
  "+N more" box), `trend` (`backlog_trend` over `QueueSample`s, Live's "draining 40 a minute, empty in about 3
  minutes"). `blocks.py`'s `_HopMap` draws `map_layout` as SVG in `follow()` and the Map tab (nothing in text, where
  the table of hops says it).
  `metrics.py` is the CloudWatch mixin: it reads every metric a point a day (CloudWatch bills a metric, not its
  points), so the totals are the days added up and every queue, topic and rule has its `daily` line, which the
  Everything tab's trend column draws. The View's tables are `view/tables.py`.
- `messaging`'s explorer window, `MessagingExplorer` (`messaging/explorer/`: `window.py` with `explore()`, composed of
  `_EverythingTab` (`items.py`: `region_items` turns the overview into `_Item`s, a line each, with its findings;
  chips, search and columns as the OpenSearch explorer's Domains tab; a dead-letter queue holding messages sorts and
  opens first), `_MapTab` (`map.py`: `follow_map` on the overview already read, each hop a line, `hop_key` the queue,
  topic or rule it opens), `_DeadTab` (`dead.py`) and `_LiveTab` (`live.py`: `core.read_queue` for the queue open,
  else the fullest `_WATCH_MOST`, every `_WATCH_SECONDS` in an asyncio task while the tab is open, for at most
  `_WATCH_MINUTES`; `looks` keeps the `QueueSample`s), and `_FocusReads` (`focus.py`); `frame.py` its tabs, stylesheet
  (`.mgx-app`, derived from the OpenSearch explorer's, on `_terminal_theme`), faces and `_window_text` (a `*_info`
  call becomes "the Overview tab of <name>"); `widgets.py` the `_ItemField` and `_Line`; `MessagingView.explore()`
  imports it lazily and keeps it in `view.explorer`), is the ninth interactive UI, built on the windows' kit like
  `OpenSearchExplorer`. An item's key is `'<queue|topic|rule|bus>:<arn>'` (a bus by its name), from
  `MessagingAnalyzer.locate`. The Overview tab draws the View's `_queue_blocks` / `_topic_blocks` / `_rule_blocks` from
  the report read in the background (`_read_report`). `.claude/skills/demo/msg_explorer_shots.py` makes the guide's
  `msg-explorer*` figures in a real JupyterLab (its notebook drains `email-jobs` in moto from a thread, so Live has
  something to show), and `tour_shots.py`'s `play_messaging` the `msg-explorer-tour`.
- `dynamodb`'s explorer window, `DynamoDBExplorer` (`dynamodb/explorer/`: `window.py` with `explore()`, composed of
  `_TablesTab` (`tables.py`: `core.table_reports()` read once in the background, a line per table with chips and
  search, the table picked drawn by the View's `_table_info_blocks` from its report, no request; picking one makes it
  the open table, `table_name`, also the header's `table_pick`), `_ItemsTab` (`items.py`: an `ItemRead`, `sample`,
  `scan` or, with a partition key typed, `query` with a `begins_with` sort prefix, on the table or an index,
  `ITEMS_PER_READ` at a time, More continuing from `last_key`; the page drawn by `_page_blocks`, a click by
  `_get_blocks`, read again with `core.get` when it came from an index), `_SchemaTab` (`schema.py`: `core.profile()` of
  `SCHEMA_ITEMS`, a line per attribute, a click `core.value_counts()` drawn by `_value_counts_blocks`) and
  `_FocusReads` (`focus.py`); `frame.py` its tabs, stylesheet (`.ddx-app`, derived from the Athena explorer's, on
  `_terminal_theme`), faces and `_window_text`; `widgets.py` the `_ListPage` (with `tools=`, a tab's own controls) and
  `_Line`; `DynamoDBView.explore()` imports it lazily and keeps it in `view.explorer`), is the tenth interactive UI,
  built on the windows' kit like `AthenaExplorer`. The Items and Schema tabs read the open table the first time
  they're shown for it (`loaded`). `.claude/skills/demo/ddb_explorer_shots.py` makes the guide's `ddb-explorer*`
  figures in a real JupyterLab on shots.py's acme scene, and `tour_shots.py`'s `play_dynamodb` the
  `ddb-explorer-tour`.
- **Python 3.11 floor.** CI runs 3.11–3.14; ruff `target-version = "py311"`; `requires-python = ">=3.11"`. Users
  may still have pandas 2 (the `data` extra asks for `pandas>=2`), so code must work with pandas 2 and 3, though the
  dev pins test pandas 3.
  Files use `from __future__ import annotations`.

## Code style

These apply to every line you write or change. Every docstring already follows them; the comments and the
structural rules are being brought in one module at a time, so bring a function in line when you're editing it
anyway, but don't reformat files you aren't otherwise touching.

- **No `#` comments to explain code.** Make the code say it: a well-named function, variable or constant instead of
  a comment above it, and the reasoning in the docstring of the function it belongs to. Only these stay:
  - the `# ====` section banners in an analyzer file,
  - the `# read-only:` markers `rules.py` reads on `Converse`, `InvokeModel` and `filter_log_events` call lines,
  - the `# writes-on-request:` markers on `s3/writer.py`'s write calls,
  - the `# runs-on-request:` markers on the one `invoke` call line (`lambda_functions/invoke.py`), the one
    `start_execution` call line (`stepfunctions/start.py`) and the one `start_ingestion_job` call line
    (`bedrock_kb/start.py`),
  - tool directives: `# noqa: ...`, `# type: ignore[...]`, `# pragma: no cover`.
- **Docstrings open and close on their own lines**, the text between them, even when it's one sentence:

  ```python
  def human_size(n: int) -> str:
      """
      1536 -> '1.5 KB' (binary units, like the AWS console).
      """
  ```

  Never `"""1536 -> '1.5 KB'."""` on one line, and never text on the line with the opening or closing quotes. The
  first paragraph is still what `help()` and the agent's tool list show (they read docstrings through
  `inspect.getdoc` and whitespace-collapsing, so the blank lines don't change what users see), so keep it a plain
  description of what the user gets. Module docstrings follow the same shape.
- **What checks them.** `tests/test_style.py` fails on a docstring with text beside its quotes anywhere in `src/`,
  `tests/` or `.claude/skills/`, and on a file with more `#` comments than its number in `COMMENTS_LEFT`; when you
  remove comments it fails until you lower that number, so they can't come back. `ruff.toml` checks the rest it can
  (mutable defaults, broad excepts, commented-out code, complexity, too many arguments, long functions); files
  written before these rules are listed in its `per-file-ignores` for what they already broke. Take a rule off a
  file once the file passes it, and never add a file or a rule to that list.

### Writing code that reads easily

The reader should understand a function from top to bottom in one pass, without jumping around or decoding anything.

#### Names

- Name things by what they hold or do, in full words: `failed_runs`, not `fr`, `res` or `tmp`; `bucket_name`, not
  `bn`. Short names are fine only for a loop index (`i`) or a tiny lambda.
- Functions are verbs (`read_policy`, `count_arrivals`), values are nouns (`policy`, `arrivals`), booleans read as
  a yes/no question (`is_empty`, `has_versions`, `should_retry`).
- No magic numbers or strings in logic: give them a module-level constant with a name that says what they mean
  (`_MAX_PICTURES = 20`, `_LIVE_SECONDS = 5`), not `if len(pages) > 20`.
- Keep the shared names `_kit` already has (`_esc`, `_clip`, `_fmt_dt`, ...); this is about new names.

#### Functions

- One function, one job. If you need "and" to describe it, or it's longer than about 40 lines, split it into
  well-named helpers that read like the steps of the job.
- Return early. Handle the edge cases and errors first and `return`, so the main path isn't indented. Never nest
  more than three levels deep (`for` inside `if` inside `with` is already three).
- Few parameters. More than four or five is a sign they belong together in a dataclass; past the first one or two,
  make them keyword-only (`*,`) so a call reads `ls(bucket, limit=100, deep=True)`, not `ls(bucket, 100, True)`.
- No boolean flag that makes a function do two different things; write two functions instead.
- Prefer pure functions (inputs in, a value out, nothing changed) for logic, and keep AWS calls, file writes and
  widget updates at the edges, as the five-section layout already does.

#### Expressions

- Give a long condition a name: `is_stale = last_sync < cutoff and not job.running` then `if is_stale:`, not one
  `if` that wraps over three lines.
- A comprehension does one thing: one `for`, at most one `if`. Nested comprehensions, a ternary inside a
  comprehension, or a chain of `and`/`or` used for its value become a plain loop or a helper function.
- No clever one-liners. Two clear lines beat one dense one; don't chain more than about three calls on one line.
- No ternaries inside ternaries.
- Use f-strings for building text, never `%` or `+` across many pieces.

#### Structure

- Use a `@dataclass` (or `NamedTuple`) for data with named parts, not a dict with string keys or a tuple read by
  position (`run.cost`, not `run[3]` or `run["cost"]`). The `("warn" | "info", message)` findings pairs stay as
  they are.
- Separate the steps of a function with a blank line, like paragraphs: gather, then decide, then build the result.
- Put helpers above the code that uses them in the same section, so a file reads top-down.
- No dead code: no commented-out code, no unused functions, variables or imports, no `if False:` blocks. Git
  remembers what was there.
- Catch the specific exception you expect (`except ClientError`, `except KeyError`), never a bare `except:` or a
  wide `except Exception:` that silently swallows errors (the `@_friendly_errors` and `_safely` guards are the
  places that catch broadly, on purpose).
- No mutable default arguments (`def f(items=[])`); use `None` and make the list inside.
- Type-hint every function's parameters and return value.

## Architecture of an analyzer file

Every analyzer has the same five numbered sections, marked by `# ====` banner comments, in this order:

1. **Helpers**: parsing and formatting (`parse_size`, `parse_time` accepting `"7d"` / `"2024-05-01"`, `human_*`,
   DynamoDB JSON ↔ plain Python conversion, S3 format sniffing and the stdlib-only Avro / DOCX / PPTX parsers).
2. **Data models**: `@dataclass`es that the analyzer returns (`ObjectInfo`, `PrefixSummary`, `BucketConfig`,
   `ItemPage`, `TableInfo`, `TableProfile`, `Retrieval`, `Answer`, ...). Some have a `to_df()` that lazily requires
   pandas.
3. **Pure analysis**: module-level functions with **no AWS calls** (`summarize_objects`, `simulate_lifecycle_objects`,
   `explain_policy`, `profile_items`, `build_filter`, `build_prompt`, `*_findings`, `*_monthly_cost`, ...). They
   are public API: users run them on S3 Inventory rows, DynamoDB exports or their own passages. Put new analysis logic here when it doesn't need AWS,
   so it can be unit-tested without moto.
4. **`<Service>Analyzer`**: the logic layer. Talks to AWS, returns section-2 data, **never prints**. Takes
   `session` / `region` / `profile` / `client` / `prices`. It subclasses `_BaseAnalyzer` (`_kit/analyzer.py`): it
   sets `_LIST_PRICES` (its price table) and passes `session`, `region`, `profile` and `prices` to
   `super().__init__()`, which makes the session (or keeps the one given), the clients' retry `_config` and
   `self.prices`, a copy of the list prices with `prices=` over them (the module's table never changes; a test
   checks). The base also gives `region` (the main client's), `_paginate(operation, key, **params)`, `_map(fn,
   items)` over `self.max_workers` threads, and `_cached_client(name, make)` (once, under `self._lock`, into
   `self._clients`). The service makes its own clients, each with its service name spelled out. Long scans accept
   `limit=` and a `progress=` callback.
   Config sections the caller can't read are recorded in an `errors` dict on the result (section → error code)
   instead of raising, so missing IAM permissions degrade to a note.
5. **`<Service>View`**: the notebook UI. Wraps an analyzer as `self.core`; each public method renders a report and
   returns `None`. Many share a name with their data method (`ls`, `find`, `scan`, `query`), but not all
   (`summary` → `summarize`, `what_if` → `simulate_lifecycle`, `schema` → `profile`, `table_info` → `describe`).
   It subclasses `_BaseView` (`_kit/view.py`): `__init__` passes `mode`, `max_rows` and `progress` to
   `super().__init__()` and then sets `self.core: <Service>Analyzer = core or <Service>Analyzer()`, and the class
   says what's its own: `_render_html = staticmethod(_render_html)` (its look), `_GROUPS` and `_START` (help()),
   and where it differs, `_PROGRESS` (what `_progress()` says without a label: S3's `("Scanning", "objects")`) and
   `_DATA_ERRORS` (S3's decoding errors). The base defines no command but `help()`.

How the View layer works:

- Methods build a list of render blocks (`_Title`, `_Cards`, `_Findings`, `_Table`, `_Note`, `_Text`, `_Next`, in
  S3 also `_Frame`, `_Image`, `_Link`, `_Media`, `_Pages` (PDF pages drawn as pictures; `_Zoom` gives each a hidden
  radio button that its picture's `<label>` checks, and a checked one makes the page a fixed overlay whose ‹ › ✕
  are labels for the neighbouring pages' radios and the report's "none" radio, so a click shows the page full size
  and steps through every drawn page in the report; JupyterLab confines fixed elements to the notebook panel, so
  it fills the notebook, not the window), `_Flow` (a Word
  document laid out: headings, lists, tables and its pictures in place), in S3 and Lambda `_JsonTree` (`_kit`'s: a
  JSON file or Lambda's configuration as nested `<details>` with coloured tokens, capped and opened breadth-first,
  `collapsed=True` folding it all under its title; not `bedrock_chat`'s `_Json`, which shows a request with its
  settings marked), in Lambda `_Outline` (`how_it_works()`'s `CodeStep`s as a tree of code lines in colour, each
  with coloured tags for what it does, and each of its own functions a line calls folded under that line in a
  `<details>`) and `_Graph` (a `CodeGraph` as an inline SVG of cards under column captions: `_GCard`s, an icon badge per
  kind, sized from `_G_SANS`'s font widths; `_graph_layout` makes each column as wide as its cards want, orders it by
  the barycenter of its neighbours and gives an arrow that skips columns, either way, a waypoint in each, so it runs
  between boxes; `_g_anchors` lands an arrow on the row of the operation it calls, or starts it at the variable it
  carries, else spreads it down the box's side; a warning's arrow keeps its colour under an amber halo, and its loop and
  warning marks sit on its straight run, clear of other arrows' marks; pointing at a box is per-node `:has()` rules in `report.rules`, and
  arrowheads are paths, not markers), and in Bedrock `_Passage` (a retrieved
  passage with `<mark>` highlights) and `_Answer` (an answer laid out from its markdown by `_Markdown`, with shaded
  cited spans and `[n]` superscripts), in `bedrock_kb` also `_Steps` (a dot per step on a line: how a file was
  indexed, the Syncs timeline), `_Pipeline` (each data source's stages, left to right), `_Chunks` (a file's chunks in
  document order: a bar of their sizes, and of where each sits in the file when its text was read, then each folded,
  the text it repeats from the one before in `<mark class="ov">`) and `_Shares` (parts of a whole in one bar: files by
  state), and in both `_Json` and `_Download` (from `_bedrock/blocks.py`; a saved file's ⬇ Download link: its path from the
  notebook's folder, which JupyterLab rewrites to its `/files/` URL and downloads because of the `download`
  attribute, or in a window a data: URL up to `_LIST_LINK_BYTES`, since JupyterLab doesn't resolve links in widgets),
  and in `bedrock_chat` `_Code` (code to copy: Python highlighted by
  `_python_html`, from `tokenize`, JSON by `_json_source_html` or an AWS CLI command by `_shell_html`, by its `lang`)
  and `_Results` (a test run's questions, a line each that opens to its answer, `_result_html`)) and pass them to
  `self._show(blocks)`, which renders HTML in Jupyter or plain text elsewhere (`mode="auto" | "html" | "text"`).
  Don't emit HTML or print directly; add to the block list so both renderers handle it.
- The renderer draws each block by what's registered for its type, so a new block type registers both of its
  drawings next to it: `@_draws(_Steps, "html")` on `f(block, report) -> str` and `@_draws(_Steps, "text")` on
  `f(block, report) -> list[str]`, where `report` is the `_Report` being drawn (the view's `max_rows`, the service's
  badge and root class, and the whole report's blocks). What a report's blocks share while it's drawn goes on it: a
  table adds the CSS rules its filters and columns need to `report.rules` (written in a `<style>` after the
  stylesheet, so they ship with the table), and S3's PDF pages share one `_Zoom` through `report.shared(...)`. A
  table cell of a new type registers `"cell"`, `f(cell, text) -> str` (`bedrock_kb`'s `_Link`), and for the web page
  `"cell-json"`, `f(cell, text) -> dict` (its `{"link": url}`; without one the page gets the cell's HTML); text mode shows
  `str(cell)`. A block that nothing draws shows as a warning note saying so. The shared blocks' drawers are in
  `_kit/render.py`; a window that has the stylesheet already draws blocks with `_blocks_html([...], root=_ROOT)`
  (the chat's Test and Runs tabs). The shared rules use class names a service's own blocks and windows must not
  reuse for something else (`.fi`, `.hd`, `.dt`, `.chip`, `.cols`, `.tl`, `.tb`, `.pd`, `.m`, ...): a window's
  `.kbc .hd{display:flex}` would also restyle every finding's headline.
- The HTML is plain HTML and CSS, never JavaScript (Jupyter drops scripts from reopened notebooks), so anything
  interactive uses CSS or `<details>`. What the blocks offer:
  - Cards take an optional tone: `(label, value, "warn" | "bad" | "ok")`. Text mode adds ` (!)` to warn and bad.
  - A table cell can be `_Tone(text, tone)`, a coloured pill in HTML and plain text elsewhere. `code_cols` shows
    columns of calls as code, and `prose_cols` passes columns of tool-written sentences (the Warnings tables)
    through `_prose`. Tables over 30 rows scroll under a sticky header.
  - A table (`_table_html`) of 3+ rows sorts by a click on a header (largest, newest or A to Z first,
    then the other way, then the original order; `_sort_key` reads sizes, money, ages and dates), a column of a
    few repeated values (storage class, region, status) gets a filter, and a table of 3+ columns gets a Columns
    menu of checkboxes. They are radio buttons, selects and checkboxes in a `<form method="dialog">` that `:has()`
    rules read: rows carry their sort place as `--a<j>` / `--d<j>` and are ordered with CSS grid `order` on a
    subgrid. The controls carry `hidden="hidden"` (JupyterLab's sanitizer keeps it, not a bare `hidden`), so an
    untrusted notebook, which loses its `<style>`, shows a plain table. `path_cols` marks columns of keys: an icon
    for the file's type (`_file_icon` from `_ICONS`, which the explorer's list uses too; drawn only, so the cell
    still sorts and copies as the key), the folder dimmed and shortened from the left, the file name whole, the
    full key on hover (text mode draws no icons, only the 📁 that `ls` writes in a folder's cell, and drops the
    start of the folder, never the name). `sortable=False` opts a table out; tree tables and help() never sort.
  - `_Table(collapsed=True)` / `_Text(collapsed=True)` fold a secondary view (tags, raw JSON) under its title, and
    `_Text(code=True)` marks a snippet to copy: one click selects all of it.
  - `_prose` renders every tool-written sentence (notes, findings, table titles, subtitles): it escapes the text
    and shows the calls in it (`documents(status='FAILED')`) and AWS CLI commands as code that one click selects.
    Never use it on table cells that hold data. `_split_lead` finds what a sentence says first (up to its first
    `:`, `;` or full stop, never inside a call or brackets): a finding shows it as a bold headline over the rest as
    points (`_finding_html`), and notes and Warnings cells get it as a bold lead-in (`_lead`); amounts of money
    in them are stressed. So write a finding as "what's wrong: why it matters. What to do (the call)", and keep
    other colons out of its first clause ("The most common error happened twice (the last 1h ago): KeyError: 'x'",
    not "The most common error, KeyError: 'x', happened twice").
- **Reports as data** (`_kit/dataview.py`, being added service by service; Lambda first): a View that subclasses
  `_DataCommands` before `_BaseView` shows a report with `self._show(self._with_data(blocks, data))`, where `data` is
  a `ReportData` its service builds, pure, from what the command read (`lambda_functions/analysis/datasets.py`'s
  `errors_data`, `performance_data`, ...), with `source=` the command's call (`_call("errors", name, ...)`).
  `_with_data` fills the summary from the blocks (`_with_summary`: title, verdict, cards, findings), keeps it as
  `_last_data` and appends the `_DataGuide`, after `_Next`. `data()` returns it; `data("errors", ...)` runs the command
  with `_quiet` on (the mixin's `_show` keeps the blocks instead of drawing them) and returns what it read; `to_excel()`
  writes it. Explorer windows draw the `_<command>_blocks` and never get the fold. A new service adds a
  `<service>/analysis/datasets.py`, the mixin, `"🐼 As data": ("data", "to_excel")` in its `_GROUPS` and `to_excel`
  in `_CHANGES`; every column gets a meaning, times stay aware (UTC in pandas, the reports' zone in Excel), shares are
  0 to 1, and a table's name is its key and sheet name.
- **How a report ran** (`_kit/options.py`): `_BaseView._show` ends every report a command draws with `_Options`, the
  "⚙ Ran with" fold (after `_Next`, before the `_DataGuide`; `_prepared` is `_runnable_steps` then `_with_options`).
  `@_friendly_errors` records the command as it was called (`_Running`, an `_Asked`, a stack, so `next(1)`'s step gets
  its own), and `command_options` reads the rest: each option and its default from the signature, the values worth
  trying and what each does from the docstring's examples (`docstring_examples`: `since='7d' or '2026-10-01' looks
  further back; compare=False skips ...`), else `_COMMON_TRIES` / `_PARAM_WORDS`. So write a command's options in its
  docstring as `name=value what it does;`. A command adds what its report found first with `self._suggest(why,
  since='7d')`, called before `_show` (Lambda's `performance()` and `errors()`). Notes, errors, `_NO_OPTIONS` and
  commands with no optional parameter get none; windows draw `_<command>_blocks` and never do.
- Every public View method is decorated with `@_friendly_errors` (`_kit/view.py`), which turns `ClientError` /
  `BotoCoreError` / data-decoding errors into a warning note instead of a traceback, and asks the View what to
  say: `_explain(code, message)` adds what an AWS error means and what to do (the windows call it too), and
  `_explain_call(code, message, command, args, kwargs)` is for a View that needs the command's arguments
  (DynamoDB names the table that wasn't found, and the closest names); `_DATA_ERRORS` are the other errors shown
  as `"ValueError: ..."` (`ValueError`, `TypeError`; S3's are what decoding a file raises); a `_Hint` shows as a
  plain note; `_extra_note(exc, command)` returns the note for the service's own errors (OpenSearch's failed
  requests and unexpected answers), and anything else still raises.
- `help()` lists the commands `_commands(cls)` finds (the public methods of the View and its bases, the View's own
  first, so `_BaseView`'s `help` too), grouped by the View's `_GROUPS` (anything missing lands in "Other"; a test
  checks nothing does), with their signatures without type hints and the **first paragraph of each docstring** as
  the description, after a "Start here" `_Next` from `_START`. `help("name")` shows one command's whole docstring.
- Long operations wrap the analyzer call in `with self._progress(label, unit) as tick:` and pass `progress=tick`
  (without them, `_progress()` says the View's `_PROGRESS`).
  The analyzer calls `progress(count)` with a running count, or `progress(done, total)` when it knows the total
  (a new total starts a new bar; `unit="B"` counts bytes). `_progress` shows a tqdm bar when tqdm is installed and a
  plain line with the rate and time left otherwise, only one at a time (a nested `_progress` replaces the outer
  bar), and nothing with `View(progress="off")`. Work spread over threads reports progress from the calling thread
  only (S3's `_run_in_threads`), never from a worker, so notebook widgets aren't touched from other threads.
- Downloads without a path go into one folder, `S3Analyzer.downloads` (`DOWNLOADS`, `s3-downloads` next to the
  notebook; `S3View(downloads=)` / `S3Explorer(downloads=)` set it, and the explorer's ⚙ edits it), which
  `downloads_folder()` resolves at call time. A path given to a download is used as is, from the notebook's folder.
  `list_downloads()` / `downloads()` list its top-level entries (a folder download is one entry; when it was downloaded
  is the newest change time, since downloads keep S3's modified time) and `clean_downloads()` deletes whole entries
  only, never part of a folder download.
- `DynamoDBView` keeps `self._pager` so `more()` continues the last `scan` / `query` / `sql`. `BedrockKBView` keeps
  `self._last` (the last search or answer, for `chunk()`) and `self._conversation` (for `follow_up()`, with the
  data sources it searches), and `self.kb`, the default knowledge base that `use()` sets. `data_source=` (a name, ID
  or list; `resolve_sources` turns it into `{ID: name}` from a cached ListDataSources) narrows a search with a filter
  on Bedrock's own `x-amz-bedrock-kb-data-source-id` key (`with_data_sources`, ANDed with `where=`'s), the same in
  `bedrock_chat`. `OpenSearchView` keeps `self.target` and `self.index`
  (what `use()` sets): commands name an index like a path, `"domain/index"` or `"collection/index"`
  (`parse_location`, which also takes collection IDs, ARNs and endpoint URLs), and `_index_ref` falls back to `use()`'s,
  then to the only domain or collection in the region and its only vector index, or raises `_Hint` to ask.
- `LambdaView` commands about one function take a name, `"name:alias"`, an ARN or a console link
  (`parse_function_ref`) and `region=`. `LambdaAnalyzer` makes clients per region (`_service(name, region)`, behind a
  lock since sessions aren't thread-safe), and `overview(regions="all" | [...])` reads each region; `_seen` remembers
  where it found each name, so `locate()` looks for a name in the one other region it was seen in. `LambdaView._named`
  turns GetFunction's not-found into a `_Hint` with the closest names. Daily CloudWatch numbers cover whole UTC days
  (`_midnight`), so "last called" reads today / yesterday / 3d ago; `_errors_level` is the one rule for when failed
  calls are a warning (in findings, the Error rate card and the table's tone). Log reads go backwards in growing
  slices (`_filter`) so the newest lines are the ones kept when a window holds more than `limit`.
- `errors()` also says what happened to the failed events (`report.fates`; `errors(fates=False)` skips the reads):
  `fate_reads.py`'s `_FateReads` mixin reads what calls the function, its asynchronous settings, CloudWatch's
  `AsyncEventsReceived` / `AsyncEventsDropped` / `DeadLetterErrors` / `DestinationDeliveryFailures` and each SQS
  trigger's queue and dead-letter queue (`GetQueueUrl`, `GetQueueAttributes`, `ApproximateAgeOfOldestMessage`; never
  `ReceiveMessage`), and `analysis/fates.py` (pure: `event_fates` into `EventFate`s, lost / kept / waiting / at risk /
  safe / unknown, each with its `basis`; `fate_findings`) works out where they went. `blocks/fates.py`'s `_Fates`
  draws a card per fate. The agent's `function_errors` passes `fates=False`.
  The rest of the report is `blocks/causes.py`'s `_cause_blocks`: a `_Verdict` (`analysis/causes.py`'s pure
  `errors_verdict`: events lost, causes still failing and stopped), an `_ErrorChart` (`chart_columns`: CloudWatch's
  periods with calls and failed calls, each row put in the column it falls in, and each cause's `ErrorGroup.times` in the
  same columns, `column_counts`; `failure_pattern` the sentence that reads it) and `_Causes`, a case card per cause
  (`cause_state`: new / still failing / stopped, with `calls_after` for "about N calls since"; `cause_advice`: what it
  means and the steps, the IAM command for a denied action, plain words for common Python exceptions; `failing_frame`
  for where it fails), still failing first, then the newest error lines folded and unsorted. With cards, the findings
  panel holds only `fate_findings` and `window_findings` (failed calls without an error line, throttles), the rest of
  `error_findings` being in the cards. The explorer's Errors tab (`for_window=True`) keeps `error_findings` and draws
  its own cause lines. A command's option may be a single-quoted string with commas in `_kit/render.py`'s `_CALL_RE`,
  so a JSON policy stays one piece of code.
- `LambdaView.runs()` is a function's runs as rows of fields: `analysis/runs.py`'s `run_table` turns a `LogPage` into a
  `RunTable` of `RunRow`s (`run_fields`: Lambda's `BUILTIN_FIELDS`, every field its JSON lines carry by dotted path, the
  event as `event.*` when `logged_event` finds it, and `fields=` regexes on text lines), with `where()`, `sorted_by()`,
  `group()` and `to_df()`, no read from AWS. `analysis/query.py` is the query language (`parse_query` into a tree of
  `Compare` / `Has` / `Not` / `AllOf` / `AnyOf`, values read by the field's kind in `FIELD_KINDS`: `15s`, `512MB`,
  `80%`, `14:00`), never `eval`; a short name stands for the one field ending in it (`size`). `blocks/runs.py` draws the
  report. The explorer's Logs search box takes the same queries (`_query_of`: a query when it compares or names only
  yes-or-no fields, else words for CloudWatch), with a sort menu (`_RUN_SORTS`) and a run's logged event at the top of
  its lines (`_event_html`). Words can be joined with AND, OR and NOT in capitals (`-word` too): `analysis/word_search.py`
  (pure: `word_search` into a `WordSearch` of `Phrase` / `Not` / `AllOf` / `AnyOf`, lowercase and/or staying words so a
  pasted message stays a phrase) gives CloudWatch the OR of the wanted phrases (`pattern()`), and `runs_matching` keeps
  the runs whose lines hold the whole search, since CloudWatch matches one line at a time; `_log_runs` and `logs()` (per
  line) use it. In the explorer, `explorer/terms.py`'s `_SearchTerms` draws `WordSearch.terms()` (a `SearchTerms`) as
  chips under the box, pooled by place (`_TermSlot`): the joiner flips AND / OR, a chip leaves its word out, ✕ drops it,
  and each click writes `SearchTerms.text()` back into the box, the one record of the search.
- `LambdaView.performance()` is `blocks/performance.py`'s `performance_blocks` (with a `_PerformanceSetup` from the
  View) over `performance_reads.py`'s `_PerformanceReads` mixin, whose `compare=True` reads the same length of time
  before into `Performance.before`. Its pure side is `analysis/performance.py`: `run_stats` (run times of the runs
  that finished; `timed_out` also counts a run as long as the timeout), `performance_verdict` (the `Verdict` from
  `analysis/causes.py`), `hung_timeouts` (timeouts with no finished run within a third of the timeout: stuck, not
  slow), `run_groups` and `slowdown` (by the version a stream names, else before and since `last_modified`),
  `time_slices`, `run_time_bins`, `cold_vs_warm` and `memory_by_container` (`ContainerMemory.is_climbing`). Its charts
  are `blocks/run_charts.py`'s `_RunTimeline` (timeouts in a lane above runs drawn to their own scale), `_RunHistogram`,
  `_ColdWarm` and the `_Spark` table cell, each adding its rules to `report.rules`.
- `LambdaView.how_it_works()` (its pure side in `lambda_functions/analysis/codemap/`: `terms`, `aws_model`, `syntax`,
  `model`, `reader`, `mapping`, `findings`, `graph`) is `LambdaAnalyzer.code_map()` -> `map_package()` (the
  package's own `.py` files;
  libraries are told apart by their `.dist-info` RECORD and `_LIBRARIES`) -> `map_code()`, all pure. A `_CodeReader`
  loads the handler's module the way Python imports it (its packages' `__init__` first; module-level code is the
  start-up, `loading > 0`), then follows the handler with `ast`, keeping what each name holds as a `_Sym` (a boto3
  client, resource or paginator, part of the event, `os.environ`, one of its own functions, classes or objects) so a
  call resolves to an AWS operation, named from botocore's own service model (`_aws_model`, read from the files boto3
  installs: no AWS call), or to one of its own functions, which it opens with the arguments' `_Sym`s bound (`_run`,
  memoized per binding, `_MAP_DEPTH` deep, its steps shown at the first call only). It fills a `CodeMap`: the
  `startup` and `steps` outlines (`CodeStep`, tags in `notes`), `AwsCall`, `EnvRead`, `EventField`, `ImportUse`,
  `CodeFunction` and `CodeSpot` (the lines findings are about: HTTP without a timeout, writes outside /tmp, secrets
  by name only, dropped errors, clients made per call). `code_map_findings` and `_code_summary` read it, and
  `code_graph` turns it into a `CodeGraph` (`GraphNode`s in columns: inputs, the handler and its functions by depth,
  what it reaches; `GraphEdge`s by kind; at most `_GRAPH_FUNCTIONS`, `_GRAPH_DEPTH` deep), with `.mermaid()`. Strings in
  `_GUESSES` / `_BATCHES` are other services' operations: `rules.py` checks only the services this package makes
  clients for (lambda, logs, cloudwatch, ec2, sqs), so a writing operation of those can't be named in a literal
  (`_BATCHES` writes SQS's batch calls as calls: `sqs.send_message_batch(Entries=[...])`).
- Text from a knowledge base is untrusted: HTML blocks escape every piece before wrapping it in markup, and
  `build_prompt` sends passages to a model as data inside `<source>` tags, never as instructions. Answers are
  markdown: `_Markdown` (stdlib only, in `_bedrock/markdown.py` for both) parses blocks and inline markup
  keeping each character's offset in the answer, because citations are offsets into the raw text. Raw HTML stays
  text, links open only http(s) and mailto, and pictures become links. Text mode prints the markdown as written
  (`_answer_lines` leaves code and tables unwrapped).
- **The windows' kit** (`_kit/window.py`) is what the four windows share, written once: `_css_height`,
  `_running_loop`, `_cell_number`, `_class_if`, `_skeleton`, `_day_bars_html` / `_day_bars_css` (a list's trend
  column, a bar a day with the bad part red: the Lambda, Step Functions, API Gateway and Messaging lists and Lambda's
  Live tab;
  `_recent_trouble` is what it sorts by), `_icon_url` (a line drawing as the CSS `url()` every
  window masks its icons with), `_row_button` (a line whose whole width is the click target: a full-width button under
  its HTML face, in a box), `_for_window(blocks, words)` and `_terminal_theme(roots, prefix)`, the chat windows' look
  (`_MONO_FONT` and a code editor's colours, light and dark, as `--<prefix>-*` properties: the agent's window uses
  `ag`, `bedrock_chat` `kt`, with its own `--kc-*` tokens made of them), so the two chats can't drift apart.
  `_Window`, which `_ChatApp` and both explorers subclass,
  has `_safely` (a widget callback's error said in the window), `_on_enter` (a text box's `submit` message),
  `_error_text`, `_quietly`, `_set` (only HTML that changed) and `_close_lists` (the backdrop's click), with three
  hooks: `_warn` (where an error is said), `_explain` (its View's) and `_reword` (an explorer's `_window_text`).
  `_Explorer(_Window)`, which `KBExplorer` and `LambdaExplorer` subclass, adds their state (its `__init__`, called
  first), `_load_widgets`, the status line (`_status` with the `owner` a busy line belongs to, `_finish`, `_said`),
  `_tab_bar` and `_frame` (CSS classes from `_PREFIX`), `_draw` (with the explorer's `_html`), `_workers` (threads
  named by `_THREADS`), `_later`, `_drop`, and the window shown once per cell (`_display`, `_ipython_display_`).
  It also holds the ✦ Ask drawer slot, `_AskSlot` (a mixin the S3 explorer shares): `_frame` puts `ask_button` at the
  end of the tab bar and `drawer_box` beside the pages, shown while the window has an `assistant` (`assistant=`,
  `attach()`, or `set_assistant()`'s default, `_assistant`); a window says how it gets widgets (`_ask_widgets`), guards a
  click (`_ask_click`) and shows the drawer (`_show_drawer`: the S3 explorer's takes the list's place, so the report
  stays beside it), and hears another assistant in `_assistant_changed`. The explorer never imports the agent: it
  calls the assistant's `_ask_drawer_(window)` (`_ASK_DRAWER`, the way IPython calls `_ipython_display_`;
  `_check_assistant` refuses anything without it) once, and tells the drawer `focus_moved()` from `_status` (the S3
  explorer's from `_guard` and `_navigate`) while it's open (`_focus_moved`), so its Looking at line follows each
  click. Its classes are `<prefix>-assist` / `-assisting` / `-drawer` (`_drawer_css`), never `-ask`, which the
  explorers' search boxes use. The Lambda explorer's Logs tab also asks it `_ask_query_(text, fields=, context=)` for
  its ✦ plain-English search (`explorer/plain.py`'s `_PlainSearch`: Enter in ✦ mode, `_log_entered`, sends the words;
  the `QueryDraft` that comes back, from `_kit/focus.py`, is checked by `_check_draft` with `parse_query` and
  `time_range` and shown under the box, and Use it puts it there).
  `@_window_errors` guards a window's own commands through its `_ready` and `_command_failed` (the S3 explorer's
  too). `_Picker` is a field that opens a searchable list over the window, which the KB explorer's `_Chooser`, the
  Lambda explorer's `_FunctionField` and the chat's `_ChoicePicker` subclass: the button under its face, the panel
  with its search box and close button, one list open at a time across the window's `pickers`, the backdrop shown
  while one is, pooled lines (`_line`), `matches()` by `search_rank` over a subclass's `_query` and `_fields`, and
  Enter (`_entered`; the chat has its own). A subclass draws the face, the list and its lines, and says what a click
  does (`_clicked`); `_can_open` and `_opening` let it refuse or prepare. What stays in each window does a different
  job there: the S3 explorer's `_guard` (it runs a handler at once and mends an unfinished status line), report
  loader and `_renew`, the chat's test runner (`_start` / `_run_later`, a queue drained on the loop), and the
  explorers' `_html`, `_reports`, `_show_tab`, `_tab_line`, `_renew` and stylesheets (`_EXPLORER_CSS`: about half
  their rules match, in different orders). `_CLICK_GRACE` (S3) and `_TOGGLE_GRACE` (Lambda) drop different clicks.
- `bedrock_chat` is, with the S3 explorer, one of the two interactive UIs, but not a companion: like the other
  analyzers, it imports `_kit` (and, like `bedrock_kb`, `_bedrock`), and its window is a `_Window`. `chat()`
  (`bedrock_chat/view/chat_view.py`, with `BedrockChatView`, made of a `_<Topic>Commands` mixin per `_GROUPS` entry
  in `view/`) builds a `BedrockChatView` and calls
  `app()`, which shows `_ChatApp` (`bedrock_chat/window/`: `app.py` composes it from `_PickersPane`,
  `_ConversationPane`, `_SettingsTab`, `_RequestTab` (Request, Response and Code), `_TestTab` and `_RunsTab`, a module
  each, and keeps `__init__`, the layout and what the View tells it: `sync`, `added`, `ran`, ...), an ipywidgets window (pickers, the conversation as `HTML` widgets in a
  `column-reverse` box so it stays scrolled to the newest, and the side tabs).
  Widgets live in the kernel, so the window doesn't survive a reopened notebook; `transcript()` renders the
  conversation as an ordinary report that does. Its settings come from botocore's service model:
  `request_schema()` walks RetrieveAndGenerate's input shape into `Field`s (path, kind, range, docs), with the short
  names, plain-English docs and starting values in `_KNOWN`, so a field AWS adds appears with a newer boto3. The
  Settings tab keeps to what's sent: one line per setting (`_row`: a short value's box beside its name, `_BESIDE`,
  and where it goes in the name's tooltip), Add a setting folded behind its button (`_show_adding`), and the setup
  call in a `<details>`.
  Settings are `{key: value}` (`view.values`); `build_request()` places them in the request and fills required
  one-value enums (`Schema.auto`), `settings_from_request()` reads an edited request back, and `validate_request()`
  runs botocore's `ParamValidator`. The data source is picked like the knowledge base and model, not a setting:
  `view.data_source` (`{ID: name}`, reset by another knowledge base) goes into the filter through
  `build_request(data_sources=)`, `split_data_sources()` takes it back out of an edited request, and the window's
  Data source field (`_fill_sources`) shows only when the knowledge base has more than one. Files work the same way
  on `x-amz-bedrock-kb-source-uri`: `view.picked_files` (s3:// paths; `resolve_files` / `match_files` turn names into
  paths from `core.files()`, a cached ListKnowledgeBaseDocuments), `build_request(files=)`, `split_condition()`, and
  the Files field (`_list_files` fills it only when it's first opened; ticked files are chips, `_draw_files`; its
  ⬇ List, `files_list_button` beside the search box, saves what the list shows with `core.save_file_list` and draws
  a `_Download` in `files_saved` at the bottom of the panel, `_save_file_list`).
  The header's four fields are `_ChoicePicker`s (`_kit`'s `_Picker`): a button under its face (label, name, ID)
  that opens a list of `_Choice` lines over the chat (`.kbc-pop`, absolutely placed, so the boxes around it are
  `overflow:visible`), each line a
  button under its text, with a search box that ranks lines by `search_rank` (name, ID, description...; `match_kbs`
  and `kbs(match=)` use it too) and marks what it found (`_marked`). Enter picks the first line, or hands text the
  list doesn't hold to `on_text` (an ID or ARN, through `core.resolve`); `multi=True` (Files) ticks lines and stays
  open. Choices that name a `section` are listed in parts under headings (`_Section`, `.opg`): the Model list's
  models, then every inference profile (`_model_choices`, from `core.inference_profiles()`, `parse_profiles` in
  `_bedrock`; a profile's line has its own `key`, since a model called through it sets the same value), which
  `inference_profiles()` shows as a report with `profile_findings`. While a list is open, `_ChatApp.backdrop` (a transparent button over the whole window, `.kbc-backdrop`, under
  the open field, which `.kbc-open` lifts above it) takes a click anywhere else and closes it. Set a picker's value
  from code with `set_value`, which doesn't call `on_pick`. **Add a setting** lists `Schema.search(text)` (names, then paths, then
  descriptions; a near miss falls back to difflib), or every field by group with Browse all. With Edit JSON open, the
  view buttons are disabled, and `_follow_edit` refills an untouched editor when the request changes, or warns what
  Apply would undo in an edited one. Each tab scrolls on its own (the box inside the tab's frame), and `_set` only
  assigns an HTML widget a value that changed, so a re-render doesn't fold up what the user opened. Every widget
  callback goes through `_safely` (`_Window`'s), which shows errors in
  the window (a callback's exception would only reach the browser log); Enter in a text box is the box's `submit`
  message (`_on_enter`, as in the explorers: `on_submit` is deprecated). View commands run from other cells
  update an open window through `view._changed()`. The composer's Answer / Retrieve only switch (`mode_pick`, saved as
  `view.retrieve_only`) makes Send a Retrieve search: `build_retrieve_request` takes the RetrieveAndGenerate request's
  `retrievalConfiguration` and nothing else (`retrieve_settings`; the answer's rows are dimmed, `_off`), and the
  result is an `Answer` with `retrieve_only=True` (no text; `sources` is every passage, ranked, with scores) kept in
  `view.answers` without touching the session. `ask()` always answers and `retrieve()` always searches; `_counterpart`
  pairs a turn with the same question asked the other way, for `cited_ranks` and `compare_findings`.
  The side tabs are Settings, Test, Runs, Code, Request and Response, from `_TABS` (each title with its line
  drawing; `_ChatApp.TEST_TAB` / `RUNS_TAB` are their places): `_tab_rules()` keeps them on one row that never wraps,
  each icon a mask in the text's colour, shown only while the bar is 480px wide or more (a container query).
  **Test** asks a list of questions
  (`parse_questions`: one per line, `question | expected file`) with the window's setup, each on its own (no session):
  `BedrockChatAnalyzer.ask_all` is `_prepare_batch` (resolves once, builds every request) then `_run_batch`, which
  is `_run_batches` for one run: it sends one question per free thread (`workers`, so nothing is queued once `stop` is
  set), the first question of every run before the second, and fills each `BatchItem`
  (answer or error, and cost) on its calling thread, where `progress` and `on_item` run too. In a notebook the tab
  runs the work in the loop's executor (`_start` / `_run_later`) and draws each line on the event loop as it comes back,
  from a queue `on_item` fills, so Stop (a `threading.Event`) and the rest of the window keep working; without a loop it
  runs inline. Runs are kept in `view.batches` (`view.questions` is the list), numbered from 1 as the reports show them
  (`_run_number`; `_run` turns a number, or -1, into the run), and `_before` / `batch_changes` compare a run with the
  last one of the same kind (outside its own sweep; a sweep before it gives its setup that matches, else its best).
  **Try variations** (the Test tab's card, `parse_variations`: `n = 5, 10` lines) and `sweep()` make a `Sweep`:
  `sweep_setups` turns lists of values into every combination, `_prepare_sweep` prepares a `Batch` per setup
  (`apply_setup` on the settings in use; `model` / `data_source` / `files` are picked, not settings; setups that come out
  the same are dropped) and `_run_sweep` sends them all through one `_run_batches`, so a stopped sweep leaves every setup
  with the same questions. `rank_runs` scores runs (`run_score`, on `shared_questions`) by expected sources cited, then
  answers, then grounded share in 5-point steps (searches: found, MRR, passages), the cheaper first when tied, and
  `ranking_findings` says which beats the setup in use (`_now_in`, or an earlier run of the same questions), what each
  varied setting changed, when a lead could be chance, and which questions no setup handled. `_compare_blocks` draws a
  sweep or `compare_runs()`: the ranking table, then the question × setup matrix. A sweep over `SWEEP_MAX_COST`
  (estimated, `sweep_estimate`) isn't sent without `max_cost=` or, in the window, a second click (`_ChatApp.confirm`).
  **Runs** lists `view.batches` newest first (`_runs_blocks`, ranked within `_families`), and Show / Use this setup
  (`_switch_to`) / Compare act on the picked one. `save_runs()` and `log=` append `run_record` JSON lines to a local file
  (`_append_runs`: only runs whose ID isn't in it yet, never rewriting it; Bedrock's raw responses are left out), and
  `load_runs()` reads them back (`read_runs`), sorted by when they ran, sweeps rebuilt from their batches' `sweep` ID.
  **Code** shows the setup from `_preview` as `python_script` (boto3 only, asking the
  test questions), `config_json` (`config_of`: the request without its question and session) or `cli_command`; `code()`
  shows all three as a report.
  `_ipython_display_` shows the window once per cell, so a cell
  ending in `chat()` doesn't show it twice. It has the ✦ Ask slot too (`_AskSlot`, `_PREFIX = "kbc"`; `chat(...,
  assistant=)` / `app(assistant=)`): ✦ Ask ends the top row, the drawer takes the side tabs' place (`_show_drawer`,
  which gives them back as they were), `focus_moved` comes from `_set_status` and `_tab_changed`, and its `focus`
  (`window/focus.py`) is 'chat', 'answer' (the last question, its grounded share and the files cited) or 'test_run'. A setting named `rerank` would read as the Bedrock `Rerank` operation to
  `rules.py`, which is why it's `reranker`.
- `bedrock_kb`'s explorer window, `KBExplorer` (`bedrock_kb/explorer/`: `window.py` with `explore()` composes it from a
  mixin per tab, `_OverviewTab` (`overview.py`, with the header's cards), `_FilesTab` (`files.py`, the list),
  `_FilePane` (`file.py`, the right side: a file's page and its question box), `_SyncsTab`, `_SearchTab` and
  `_SettingsTab`, each tab's status line its `_<tab>_line`; `frame.py` its tabs, stylesheet and `_window_text`,
  `widgets.py` the field and rows; `BedrockKBView.explore()` imports it lazily and
  keeps it in `view.explorer`), is the third interactive UI, not a companion, like `bedrock_chat`, and built the same way, on the
  windows' kit (an `_Explorer`): ipywidgets styled by `_EXPLORER_CSS` (scoped under `.kbx-app`, with `_TERMINAL_CSS`
  over it, the other explorers' console look on `_terminal_theme`, report CSS `_CSS` included once in its style widget,
  so `_html` strips it from each report), no JavaScript, full-row buttons under
  their faces (`_FileRow`, the knowledge base field `_Chooser`, a `_Picker`, with its searchable list and `backdrop`),
  custom tab buttons over pages (`_EXPLORER_TABS`, `_tab_bar`, icons from `_explorer_rules()`, which also gives each
  `FILE_STATES` key its colour). Its data is the analyzer's file layer:
  `file_inventory()` reads Bedrock's document list (ListKnowledgeBaseDocuments) next to the bucket (ListObjectsV2 under
  the inclusion prefixes, `<file>.metadata.json` attached to its file) and `inventory_files` / `file_state` join them
  into one state per file (`FILE_STATES`: failed, changed, new, skipped, deleted, partial, ignored, indexing,
  unchecked, indexed); `document_chunks()` reads a file's chunks with a Retrieve filtered on
  `x-amz-bedrock-kb-source-uri` (`SOURCE_KEY`, at most `CHUNK_LIMIT` = 100), puts them in document order (`place_chunks`
  in a .txt / .md file's text, else `order_chunks` by page and `chunk_overlap`) and counts other files' passages in
  `outside`; `metadata_file()`, `probe_file()` (the file's passages and its rank in the whole knowledge base) and
  `document_status()` (GetKnowledgeBaseDocuments, for an unchecked file when it's opened: `BedrockKBView._recheck`).
  The View's `files()` / `file()` / `search_file()` show the same as reports, and the window draws their blocks
  (`_files_blocks`, `_file_blocks`, `_probe_blocks` with `window=True`) through `_for_window`, which drops `_Next` and
  rewrites what a sentence tells you to call into where the window shows it (`_window_text`: `syncs()` -> "the Syncs
  tab", `where=` filters -> metadata filters). AWS is read off the loop: `_later(key, work, done, failed)`
  (`_Explorer`'s) runs `work` in `_workers()` through the running loop's executor and `done` on the loop, inline
  without one; `self._jobs[key]`
  drops a stale result, `_open_kb` bumps every key so an earlier knowledge base's results are dropped, and `_tasks`
  holds the asyncio tasks (tests await them). `_renew_pane` puts the file page in a new box so it starts at the top,
  `_set` only sends HTML that changed, the status line says what each tab holds when nothing's going on (`_said`,
  `_tab_line`), and callbacks go through `_safely`, public commands (`open`, `file`, `search`, `refresh`) through
  `_window_errors`. ⬇ List (`_save_list`) saves the list's `_visible` files in their order with `core.save_file_list`
  and draws a `_Download` under the list (`saved_view`; `x.saved`), its link a data: URL up to `_LIST_LINK_BYTES`. Without ipywidgets or Jupyter it shows the reports instead (`_reports`).
- `lambda_functions`' explorer window, `LambdaExplorer` (`lambda_functions/explorer/`: `window.py` composes it from a
  mixin per tab, `_FunctionsTab`, `_FunctionTab`, `_LogsTab`, `_ErrorsTab`, `_PerformanceTab` and `_CodeTab`, each in
  its module with the constants and line drawings only it uses; `frame.py` holds what the tabs share and `widgets.py`
  the field and rows; with `explore()`; `LambdaView.explore()` imports it lazily and keeps it
  in `view.explorer`), is the fourth interactive UI, not a companion, and built like `KBExplorer`, on the windows' kit:
  ipywidgets styled by `_EXPLORER_CSS` (scoped under `.lmx-app`, report CSS `_CSS` included once), no JavaScript,
  full-row buttons under their faces (`_Row`, which can carry a small action button such as the function list's Logs;
  `_RunRow`, whose button opens or folds the run's lines below it; the function field `_FunctionField`, a `_Picker`,
  with its searchable list and `backdrop`), custom tab buttons over pages (`_EXPLORER_TABS`, `_tab_bar`). The region
  field (`region_pick`: a region, or `"all"`) and the
  function field pick what it shows. The Functions tab is `overview()` read in three background steps so the list shows
  at once: `overview(metrics=False, details=False)`, then `overview_numbers()` (CloudWatch) and `overview_extras()` (resource
  policies, provisioned concurrency), which return data that `Overview.add_numbers` / `add_extras` merge on the loop
  (`overview()` itself is built from the same three). `_function_facts` works out each line (findings, cost, the dot's
  tone); the list sorts by a click on a column header (`_COLUMNS`, `_sort_by`) and filters with `_FUNCTION_CHIPS` and
  `search_rank`. A picked function is read with `describe()` for the Overview (function_info's findings, with the cards
  the header already shows left out (`_SETUP_CARDS`), then `_Wiring`, `_Columns` and the cost) and Settings tabs
  (`LambdaView._function_sections` splits function_info()'s blocks by part, `_INFO_ORDER`); the other tabs read when
  first opened (`_asked`). The Logs tab is `LambdaAnalyzer._log_runs()` on the Function already read (no GetFunction):
  the newest `_RUN_LINES` lines of the time range, grouped into runs by `split_runs()` (a stream runs one call at a time:
  START to REPORT, the start-up lines before START, lines naming an open run's request ID go to it) and drawn
  `_RUN_PAGE` to a page, newest first, `_run_face` / `_run_body` (`_line_parts` strips what Lambda writes before a
  line, shows JSON as its message with its fields folded, and an error as a traceback). Typing filters the runs read;
  Enter is `_log_runs(search=...)`: CloudWatch's matching lines (`_SEARCH_HITS`), then each one's stream read from a
  timeout before to a timeout after (`_around`, `_SEARCH_WINDOWS` reads), so the runs come back whole with the matches
  marked (`LogEvent.matched`). Errors and Performance (`_errors` / `_performance`, `for_window=True` drops their tables
  of runs) list failed and slow runs to click: `_run_around()` reads that run from its stream (`Invocation.stream`).
  **Live** polls `_filter()` every `_LIVE_SECONDS` in an asyncio task (`_live_loop`, the read on a worker thread) for
  `_LIVE_MINUTES`, merging new lines into `logs_page` (`_merge_live`); it stops when the Logs tab is left. Code
  downloads the package once (`_package`, a fresh link from GetFunction) and `read_package()` (pure) reads each file
  clicked from the cached bytes; over 50 MB, a button downloads it anyway. Its files are a tree (`_file_tree`, pure:
  folders first, `_code_open` the folders shown open, the handler's at first, a folder holding only a folder on its
  line; with a search, every folder holding a match is open unless in `_code_shut`), drawn `_CODE_PAGE` lines to a
  page by `_tree_face`; a click on a folder toggles it (`_clicked_code_line`, which drops a double click's second
  click within `_TOGGLE_GRACE`). The file's **Copy** (`_copy_html`) is a `user-select:all` span holding the text
  hidden, its label drawn by `::before`, so a click selects the file and Ctrl+C copies it, with no JavaScript.
  **Download .zip** (`_save_code`) writes the cached bytes with `_save_package`, no new download; `x.saved` is the
  `PackageDownload`. **↗ Open in a tab** (`page_button`, `_open_page`, shown while How it works is) saves
  `LambdaView._save_how_page(x.code_map)` and puts the `_PageLink` in `page_link`, an `Output`, because JupyterLab
  serves the notebook's files only to links in a cell's output, not in a widget's HTML; `x.page_saved` is the
  `SavedPage`. **Hide files** (`files_toggle`, `_toggle_files`) hides the tree's pane, `code_left`, so the source
  has the tab's width; `_files_shown` isn't reset by `_open_function`, so it stays hidden for the next function.
  **How it works** (`how_button`, `_toggle_how`) shows `how_it_works()`'s blocks in place of the source, for a Python
  function: `map_package` on the cached bytes runs as the `map` job (`_later`), `x.code_map` keeps it, and a click on a
  file in the tree, or on the button again, goes back to the source.
  Background work is `_later` (`_Explorer`'s, as in
  `KBExplorer`), the status line's busy text carries its job (`_status(owner=)`) so only that job, or the user being on
  its tab, replaces it (`_finish`), and `_drop` bumps keys so a function's results that come back after another was
  picked are dropped. `_renew` / renewing `runs_box` puts a page's scrolling box anew so it starts at the top.
  Sentences from reports go through `_for_window` / `_window_text`, which turn calls into tabs (`errors('etl')` -> "the
  Errors tab", `logs(..., request_id=...)` -> "run 8f5ce35b in the Logs tab") and capitalise them at a sentence's start.
  Without ipywidgets or Jupyter it shows the reports instead (`_reports`, `_report_for`).
  **Live** (`explorer/live.py`'s `_LiveTab`, a top-level tab like Functions) is what's running now: every function
  that ran in the last `LIVE_WINDOW_MINUTES`, the ones with runs going first, and one followed (`_follow`, `live()`,
  `explore(name, tab="live")`) as its runs, the ones going open with their lines. It watches while its tab is open
  (`_watch_loop`, up to `_WATCH_MINUTES`): `LambdaAnalyzer.activity()` (`activity.py`'s `_ActivityReads` mixin,
  GetMetricData a value a minute) every `_ACTIVITY_SECONDS`, and `_filter()` on the busiest `_FOLLOW_MOST` (or the one
  followed) every `_WATCH_SECONDS`, from where its last read ended. Its pure side is `analysis/live.py`
  (`LiveFunction`, `in_flight`: a START line without a REPORT line, younger than the timeout; `live_rank`,
  `timeout_warning`), and `x.board` holds what it read.
- `stepfunctions`' explorer window, `StepFunctionsExplorer` (`stepfunctions/explorer/`: `window.py` with `explore()`,
  `frame.py` its tabs, stylesheet (`.sfx-app`, derived from the KB explorer's, with `_TERMINAL_CSS` over it, the S3 and Lambda explorers' console look on `_terminal_theme`), faces and `_window_text`, `widgets.py`
  the `_MachineField` (a `_Picker`) and `_Line` rows; `StepFunctionsView.explore()` imports it lazily and keeps it in
  `view.explorer`), is the fifth interactive UI, built on the windows' kit like `KBExplorer`. Tabs: State machines
  (`explorer/machines.py`'s `_MachinesTab`: `overview()` in the background, the region's findings, then rows from `_machine_face` with a search box (`search_rank`), `_MACHINE_CHIPS` and `_MACHINE_COLUMNS` that sort by a click, `_column_value`; by the share that didn't succeed at first), Overview (`_machine_blocks`),
  Executions (a list of `ListExecutions` with status chips, search, `since_pick` and a pager; a click is the
  `execution` job, `core.execution(logs=False)`, drawn at once, then the `story` job, `core.execution_story()`),
  Failures (read when first opened; a button per group opens its newest execution) and Definition (`_graph_blocks`).
  An execution's waterfall and log are report blocks, so `execution()` draws them too: `analysis/story.py` (pure:
  `waterfall()` into `WaterfallRow`s of `Segment`s, `step_lines()`, `merge_log()`, `lambda_steps()`, `ExecutionStory`)
  and `blocks.py` (`_Waterfall`, `_Story`, with `_EXTRA_CSS` in `style.py`); `StepFunctionsAnalyzer.execution_story()`
  reads each Lambda step's run with `lambda_run()` side by side (`_STORY_STEPS`, the failed first) and turns its lines
  into `LogLine`s with Lambda's `readable_line`. `tests/fake_stepfunctions.py`'s `holds` hold a call back for the
  background tests; `story_logs()` and `ok_run_lines()` give the Lambda steps' runs, and
  `.claude/skills/demo/sfn_explorer_shots.py` makes the guide's `sfn-explorer*` figures in a real JupyterLab.
  `explorer/focus.py`'s `_FocusReads` gives it a `focus` (service 'stepfunctions': kind 'machines', 'machine',
  'executions', 'execution' with its status, error and `failed_state`, 'graph', 'state', 'failures' or 'definition'),
  so `assistant=` / `x.attach()` add the ✦ Ask drawer; `_show_tab`, the chips, the search box and the Graph tab's
  mode and state lines call `_focus_moved`, and `x.open(name, tab=)` is what the drawer's buttons call.
  The Graph tab (`explorer/graph.py`'s `_GraphTab` mixin) and `graph()` draw `_FlowGraph` (`blocks.py`: an inline
  SVG of boxes and arrows, arrowheads as paths, a `<title>` per box; text lists the states by layer) from
  `analysis/layout.py` (pure): `flow_layout()` puts the top-level states in layers by the longest way from StartAt,
  a loop's back edge (`_loops`, depth first) left out and drawn round the side, each layer under its parents
  (`_wanted_lefts`, `_spread`) with a Map's or Parallel's inner states written in its box; `FlowMarks` colours it,
  `path_marks()` from an ExecutionDetail or `failure_marks()` from a FailureReport. The tab's mode toggle
  (`mode_pick`) picks the open execution, the failures (read when needed) or the plain flow; its state lines pick
  `picked_state`, whose definition, tries and Lambda lines or failure groups `_draw_state` shows.
  Express workflows keep no history, so `executions()`, `execution()` and `failures()` read them from the log group
  their logging names (`StateMachine.has_executions`: Standard, or Express with logging on): `express.py`'s
  `_ExpressReads` mixin (`_read_lines`, FilterLogEvents back from now in doubling slices, keeping the newest
  `_LINE_BUDGET`; an execution's lines by `arn_pattern` within `EXPRESS_LONGEST`, around `started=` when the window
  knows it), and `analysis/express.py` (pure: `parse_log_line` turns a JSON line back into a history event,
  `group_log_lines`, `execution_of`, `logging_gaps`), so `fill_detail` and the rest read them as they read a history.
  Express ARNs carry an ID, so calls name them by ARN (`helpers.execution_ref`). `tests/fake_stepfunctions.py`'s
  `FakeLogs` answers FilterLogEvents with those filter patterns, over `express_runs()` / `express_log_lines()`.
- `apigateway`'s explorer window, `APIGatewayExplorer` (`apigateway/explorer/`: `window.py` with `explore()`,
  composed of `_ApisTab` (`apis.py`), `_RoutesTab` (`routes.py`, the routes as a tree: `_route_tree`, a folder line
  for each path others go on from) and `_CallsTab` (`calls.py`: the access log read for `_since`, a timeline, chips by
  status, typing filters what's read and Enter asks CloudWatch Logs for the text; a click draws `_call_blocks` at
  once, then the `run` job, `core.lambda_run`); `frame.py` its tabs, stylesheet (`.agx-app`, derived from the Step
  Functions explorer's, on `_terminal_theme`), faces and `_window_text`; `widgets.py` the `_ApiField` and `_Line`;
  `APIGatewayView.explore()` imports it lazily and keeps it in `view.explorer`), is the sixth interactive UI, built on
  the windows' kit like `StepFunctionsExplorer`. The stage menu (`stage_pick`) reopens the API on another stage; the
  Overview, Performance and Stages tabs draw the View's `_api_blocks`, `_performance_blocks` and `_stages_blocks`.
  Its own blocks (`blocks.py`): `_Path` (where a route sends a request, box by box) and `_TimeSplit` (where a call's
  time went: authorizer, integration, API Gateway).
- `opensearch`'s explorer window, `OpenSearchExplorer` (`opensearch/explorer/`: `window.py` with `explore()`, composed
  of `_StoresTab` (`stores.py`, every domain and collection: `overview()`'s cards above the list, its Serverless
  capacity and warnings below, `_split_overview`), `_IndexesTab` (`indexes.py`, the store's indexes beside the one
  picked, as `_index_info_blocks` draws it), `_DocumentsTab` (`documents.py`, `core.sample()` read when the tab is first
  opened: the documents without a vector first, the one picked drawn by the View's `_document_blocks`, and ≈ Nearest
  documents) and `_SearchTab` (`search.py`, a question or `like=` a document, the hits on the left opening in the
  Documents tab), and `_FocusReads` (`focus.py`); `frame.py` its tabs, stylesheet (`.osx-app`, derived from the API
  Gateway explorer's, on `_terminal_theme`), faces and `_window_text` (a call with `where=` stays a call);
  `widgets.py` the `_StoreField` and `_Line`; `OpenSearchView.explore()` imports it lazily and keeps it in
  `view.explorer`), is the seventh interactive UI, built on the windows' kit like `APIGatewayExplorer`. The View's
  reports are split into `_<command>_blocks` so the window draws them, and its `_error_text` says a failed REST request
  in words through the View's `_explain_http`. `.claude/skills/demo/os_explorer_shots.py` makes the guide's
  `os-explorer*` figures in a real JupyterLab on demo.py's OpenSearch.
- `athena`'s explorer window, `AthenaExplorer` (`athena/explorer/`: `window.py` with `explore()`, composed of
  `_QueriesTab` (`queries.py`, which also opens a query on the right of the Queries, Costs and Failures tabs, one
  background job per tab, `query-<tab>`, so their first reads don't drop each other), `_CostsTab` and `_FailuresTab`
  (`costs.py`), `_CatalogTab` and `_CrawlersTab` (`catalog.py`; a table's partitions and folder are read when it's
  clicked) and `_FocusReads` (`focus.py`); every tab is a `widgets.py` `_ListPage`: a search box, `_Chip`s and pooled
  `_Line`s on the left, the picked line's report on the right; `frame.py` its tabs, stylesheet (`.atx-app`, derived
  from the OpenSearch explorer's, on `_terminal_theme`), faces and `_window_text`), is the eighth interactive UI,
  built on the windows' kit like `OpenSearchExplorer`. It reads the workgroups and history (`history` job) and the
  catalog (`catalog` job) side by side, the Overview drawn once both are in; the time-range menu reads the history
  again, and the workgroup menu filters what's read (`_queries_shown`). `AthenaView.explore()` imports it lazily and
  keeps it in `view.explorer`; `.claude/skills/demo/athena_explorer_shots.py` makes the guide's `athena-explorer*`
  figures in a real JupyterLab on demo.py's Athena.
- `sagemaker_env`'s jobs: `jobs.py`'s `_JobReads` (the analyzer's training jobs, their CloudWatch Logs streams in
  `/aws/sagemaker/TrainingJobs` read with `DescribeLogStreams` / `GetLogEvents`, endpoints with their daily
  `AWS/SageMaker` Invocations and 5xx errors, pipelines and one run's steps merged with its definition) and
  `view/jobs.py`'s `_JobCommands` (`training_jobs`, `training_job`, `endpoints`, `pipelines`, `pipeline_run`; `view/` is
  a package so `rules.py` reads it as UI). The pure side is `analysis/training.py` (`find_error`, the traceback a
  log ends in; `_CAUSES`, a failure's kind and what to change), `analysis/endpoints.py` and `analysis/pipelines.py`
  (`parse_definition` reads `DependsOn` and every `{"Get": "Steps.X..."}` as a wait, a condition's If/Else steps as a
  branch; `pipeline_layout` puts steps in layers like stepfunctions' `flow_layout`, which it can't import), drawn by
  `blocks.py`'s `_PipelineGraph` and `_StepWaterfall`. `tests/fake_sagemaker.py` (on fake_stepfunctions' `_Checked`)
  has acme's jobs, endpoints and runs for `tests/test_sagemaker_jobs.py`; demo.py's SageMaker answers training jobs
  and pipelines from it.
- `sagemaker_env` also reads the machine it runs on (`machine.py`'s `_MachineReads`; the Python environments are
  `envs.py`'s `_EnvReads`, and AWS is `analyzer.py`): SageMaker's `/opt/ml/metadata/resource-metadata.json` (which
  says whether this is a notebook instance or a Studio app, and which), `/proc` (load, memory, uptime,
  processes and which are Jupyter kernels), the disks and `nvidia-smi`. `SageMakerAnalyzer(root=...)` points all of
  that at a folder of fake files, and `_shown()` / `_real()` make paths look and work as the machine sees them
  (`/home/sagemaker-user`, not the temp folder). `_cpu_count`, `_disk_usage` and `_gpu_query` are the other
  hooks tests and the demo replace. Local reads that fail go in `Machine.errors`, like AWS sections in `errors`.
  `environments()` finds Python environments by their files, never by running them (`conda-meta/python-*.json`,
  `pyvenv.cfg`, `conda-meta/history`'s first entry for when it was made), in each conda installation (`/opt/conda` in
  Studio, `~/anaconda3` on a notebook instance), `~/.conda/envs`, `envs_folder()` and `~/.conda/environments.txt`, and
  kernels in the folders Jupyter reads (yours, the Jupyter server's environment's, the system's; a notebook instance's
  Jupyter also lists `~/anaconda3/envs/*` as `conda_<name>` by itself). `_kept()` is whether a path is under `home()`,
  the disk kept when the notebook stops, so `envs_folder()` is `~/SageMaker/envs` on a notebook instance and
  `~/.conda/envs` elsewhere, and a notebook instance's kernels (in `~/.local`) aren't kept: `new_env()` again adds one
  back, and `kernels_lifecycle()` is the on-start lifecycle configuration that does it at every start. `tools()` looks
  for mamba, conda, micromamba and uv under `root` too, and `_run` is the hook tests (`Runner`) and the demo replace.

Cost estimates come from module-level price tables (`S3_PRICES`, `DYNAMODB_PRICES`, `BEDROCK_PRICES`, and
`MODEL_PRICES` for $ per 1M tokens by model family, with `GLOBAL_MODEL_PRICES` for the cheaper `global.` inference
profiles, and `SAGEMAKER_PRICES` (`sagemaker_env/prices.py`), storage plus the hourly price of each type in `INSTANCE_TYPES`, which also holds
its vCPUs, memory and GPUs, and `OPENSEARCH_PRICES`, EBS storage and Serverless OCUs plus the hourly price of each
OpenSearch instance type in `opensearch/prices.py`'s own `INSTANCE_TYPES` (vCPUs and memory, which give each node's k-NN memory),
with `EMBEDDING_MODELS` for the Bedrock embedding models `search()` can call, and `LAMBDA_PRICES`, requests, GB-seconds
(x86_64 and arm64), provisioned concurrency, `/tmp` and CloudWatch Logs ingestion and storage, and
`STEPFUNCTIONS_PRICES` (`stepfunctions/prices.py`), Standard state transitions and Express requests and GB-seconds,
`APIGATEWAY_PRICES` (`apigateway/prices.py`), REST, HTTP and WebSocket requests, connection minutes and the hourly
price of each REST cache size, `ATHENA_PRICES` (`athena/prices.py`), per TB scanned, the 10 MB minimum and S3 LIST
requests, `MESSAGING_PRICES` (`messaging/prices.py`), SQS requests (standard and FIFO), SNS publishes and deliveries
by protocol and EventBridge custom events;
us-east-1 list prices
with the date they were read) that callers override with `prices={...}` (and
`model_prices={...}`); the View shows whether list prices or the caller's prices were used. Check them against the
AWS Price List API (`pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<AmazonS3|AmazonBedrock|
AmazonBedrockFoundationModels|AmazonES|AmazonSageMaker|AWSLambda|AmazonApiGateway|AmazonAthena|AmazonCloudWatch>/current/us-east-1/index.json`;
`index.csv` is easier to grep), which is what AWS bills from. `lambda_functions/helpers.py`'s `RUNTIMES` holds each managed
runtime's end of support, block-create and block-update dates from AWS's Lambda runtimes page (cfn-lint's
`LmbdRuntimeLifecycle.json` carries the same data when the page can't be reached), and `LATEST_RUNTIMES` the newest
runtime per language that findings suggest moving to. A model missing from `MODEL_PRICES` shows its cost as unknown rather than a guess.
`BEDROCK_PRICES`, `MODEL_PRICES`, `GLOBAL_MODEL_PRICES`, `DEFAULT_MODEL` and the model helpers are in
`_bedrock/prices.py`, once for `bedrock_kb/` and `bedrock_chat/`, and `_bedrock/` also holds `_Json` with
`_json_html` / `_plain_json` (`blocks.py`), `SEARCHABLE` (`helpers.py`), and `presigned_url` (`files.py`) (both analyzers' `file_url`, signed by an `s3` client each makes).
Both Bedrock analyzers make their clients with the base's `_cached_client` (once, under a lock, since both windows
read from threads). What the windows share is in `_kit/window.py` (see "The windows' kit"); `lambda_functions/explorer/`'s
`_EXPLORER_CSS`, `_EXPLORER_TABS`, `_explorer_rules`, `_LOGO`, `_IN_WINDOW`, `_WINDOW_WORDS`, `_window_text` and
`explore` share names with `bedrock_kb/explorer/`'s but are its own, as `_CSS` is.

## Architecture of a service package

A service that has been split (see the progress table in `.claude/skills/modularize/SKILL.md`) is a package
`src/aws_analyzer/<service>/` instead of one file. Each of the five sections above becomes modules: the core is
`helpers`, `models`, `analysis` (or an `analysis/` package by topic) and `analyzer`, plus the service's own core
modules. The UI is `style` (`_ROOT`, `_CSS`, `_BADGE`, `_render_html`), `blocks`, `view` and `explorer`. The package's
`__init__.py` holds the old module docstring, re-exports every public name and lists them in `__all__`, so
`from aws_analyzer.<service> import ...` doesn't change. Private names live in the module that defines them, so
tests import and patch them there.

`rules.py` checks what keeps the layers apart:

- The core never imports the UI. That covers the package's UI modules and `_kit`'s `blocks`, `render`, `view`,
  `window`, `progress`, `highlight`, `jsontree` and `charts`; `render._call` / `_signature` are allowed, and so are
  `highlight._python_html` / `_json_source_html`, pure text, for the code on the agent's pages.
- `analysis` never imports `analyzer`.
- No function or class is defined in two modules of a package.
- Every `*View`, `*Explorer`, `_<Topic>Commands`, `_<Topic>Tab` and `_<Topic>Pane` class (a View or window split into
  mixins) has its public commands guarded and documented.
- The read-only check reads the clients every module of the package makes.
- `agent/` reaching into an analyzer's private names is a warning.

`tests/test_style.py` keeps modules under `MAX_MODULE_LINES` (1,500), except the files in `LONG_FILES` that haven't
been split yet.

## The agent (`agent/`)

A package, not one file: instead of five sections in one file, one concern per module (its `__init__.py` docstring
maps them), so a new service's tools or a new capability of the agent goes in one place and touches nothing else.
`aws_analyzer.agent` re-exports the public names (`AgentView`, `AgentAnalyzer`, `Budget`, `Toolkit`, the pure
functions); a test patches a name in the module that looks it up (`harness._hide_tools`, `view._render_html`).

- **Toolkits** (`toolkits/`): what the agent can read, one `Toolkit` subclass per AWS service (`base.py` says what one
  gives). `LambdaToolkit` (`lambda_tools.py`) has ten tools (`find_functions`, `function_health`, `function_errors`,
  `function_logs`, `function_performance`, `function_details`, `function_code`, and the three that read code the way
  coding tools do: `function_source` like `sed -n`, `search_code` like ripgrep (any case, patterns over several lines,
  `show='files'`, `context=`, pages with `start=`, the function each match is in, close words when nothing matches) and
  `find_symbol` like a language server, summarized by `lambda_search.py`, on `LambdaAnalyzer.code()`, `search_code()` and `find_symbol()`, whose pure side is
  `lambda_functions/analysis/code_search.py` (`search_package`), `scopes.py` (`Scopes.name_at`, the function a line is
  in, for any language) and `source.py`: files up to `SOURCE_FILE_BYTES` read whole, a package unzipped and
  parsed once by `SourceIndex` / `source_index`, and `file_outline`, which `function_source(lines='outline')` and a
  file over 500 lines without `lines` give; `search_code` and `find_symbol` take `function='*'`, a glob or `a,b`: every function in one call, `lambda_fleet.py`'s summaries of
  `search_all_code()` and `find_symbol_everywhere()`, `code_reads.py`'s `_CodeReads`: packages read side by side, the
  smallest first, within `SWEEP_SECONDS` and `SWEEP_DOWNLOADS`, code that functions share read once, each package's own
  source files kept by hash, what wasn't read named in `FleetCode.unread`; pure side `analysis/fleet_code.py`), building blocks over `LambdaAnalyzer`
  methods, not one per question: methods of the toolkit that its `tools()` lists. Their type hints and
  docstrings are the schema and description the model sees (LangChain reads them), so write a docstring for the
  model: what it returns, how to pass times (ISO UTC or '24h'), when to use it, and nothing about how it works
  inside (that goes in a helper's docstring). Each returns a compact dict from the
  module's pure `summarize_*` (what the model reads: counts, causes, a few lines, secrets hidden by `results.py`'s
  `hide_secrets`) with its coverage (`window`, `regions`, `cut_short`, `covered_from`), plus `_summary` (the report's
  one line) and `_next` (View calls, made by `Toolkit._view_call`), which the runtime takes out before the model sees
  the result. A toolkit also declares `reads` (each tool's AWS reads, for `tools()` and README: `TOOL_READS`),
  `service` / `services` (the IAM prefix of each operation, for `permission_for`), `covers` (the system prompt's
  first paragraph), `instructions(budget)` (its section of the prompt: Lambda's says start with `function_health`),
  `privacy` (the tools() note), `not_found` (close names for a resource that isn't there), `permissions` (an
  operation's IAM permission where it isn't `<prefix>:<operation>`: S3's `ListObjectsV2` is `s3:ListBucket`),
  `request_cost(counts)` (what its requests cost, from the guard's counts: S3's, at `S3_REQUEST_PRICES`) and
  `client_factory` (the analyzer method whose clients the guard hooks: Lambda's `_service`). Its `analyzer` is made on
  the agent's session on first use and hooked to the guard every time.
  `S3Toolkit` (`s3_tools.py`) has `find_buckets`, `bucket_details`, `list_folder`, `find_files`, `find_folders` (`s3_folders.py`, in the S3 browser's search terms over its `FolderTally`), `folder_summary` and
  `file_info` over `S3Analyzer`; listings stop at the budget's `s3_keys` and say so (`scanned`, `cut_short`). **A tool
  that joins two services** goes in one of their toolkits and reads the other through the agent's toolkit for it,
  `peer(name)` (None when the agent hasn't got it, and then `tools()` leaves the tool out): S3's `s3_triggers` reads
  the bucket's notifications (`S3Analyzer.notifications`), lists the files each one covers in the window
  (`count_arrivals`, pure: by prefix and case-sensitive suffix, and by upload kind, since a multipart upload sends
  CompleteMultipartUpload, not Put), and reads the function, its resource policy (Lambda's `parse_policy`) and its
  CloudWatch numbers through `peer("lambda").analyzer`; `trigger_findings` (pure) says what broke each link. Its
  `covers` and `instructions()` add the S3-and-Lambda part only when the peer is there.
  `BedrockKBToolkit` (`bedrock_kb_tools.py`, `"bedrock_kb"`, in `DEFAULT_TOOLKITS`; `kb_core=`) has
  `find_knowledge_bases`, `kb_health`, `kb_syncs`, `kb_files`, `search_kb` and `file_chunks` over `BedrockKBAnalyzer`
  in the agent's region (`_kb` takes a name or ID, or the region's only one), with the `summarize_kb_*` functions
  pure. `search_kb` and `file_chunks` call `Retrieve` (the guard's `SEARCHES`) and count against the budget's
  `kb_searches`; their passages go to the model, secrets hidden, and no tool reads a file from S3. A result cut short
  says where in `stopped_at`, which `answer_findings` repeats. `StepFunctionsToolkit` (`stepfunctions_tools.py`:
  `find_state_machines`, `state_machine_details`, `state_machine_failures`, `list_executions`, `execution_details`)
  and `APIGatewayToolkit` (`apigateway_tools.py`: `find_apis`, `api_details`, `api_errors`, `api_calls`) make their
  analyzer with `lambda_core=` the Lambda toolkit's analyzer when the agent has it (`peer("lambda")`), so the Lambda run
  behind a failed step or call (by the request ID the history or access log records) is read like the Lambda tools
  read it, and each result names `lambda_run: {function, request_id}` for `function_logs(search=)`; API Gateway's
  `permission_for` is `apigateway:GET` for every read. `SageMakerToolkit` (`sagemaker_tools.py`: `sagemaker_running`,
  `training_jobs`, `training_job`, `sagemaker_endpoints`, `sagemaker_pipelines`, `pipeline_run`, the account; and
  `search_notebook_files` / `read_notebook_file`, the notebook's own files like a smart grep and `sed -n`, over
  `SageMakerAnalyzer.search_files()` / `read_file()`: `files.py`'s `_FileReads`, whose pure side is
  `analysis/search.py`, never reading a secrets file, a credentials folder, `/proc` or a Python environment), `DynamoDBToolkit` (`dynamodb_tools.py`: `find_tables`, `table_details`, `table_shape`, a
  parallel Scan capped by the budget's `dynamodb_items`, its read units added to the question's AWS cost, sending only
  attribute types, counts, number ranges, lengths and key shapes, never a value; the guard's `SEARCHES` let
  `dynamodb:Scan` through by name) and `OpenSearchToolkit` (`opensearch_tools.py`: `find_vector_stores`,
  `store_indexes`, `index_details`, `check_vectors`, over the analyzer's own read-only REST requests; no question is
  embedded). `MessagingToolkit` (`messaging_tools.py`: `messaging_health`, `follow_message`, `dead_letters`,
  `queue_details`, `topic_details`, `rule_details`, over `MessagingAnalyzer`; never `ReceiveMessage`, so its prompt says
  it can't read a message; `private_text` hides subscribers' addresses, numbers and webhook paths, keeping AWS's own
  URLs, which the commands need) names the Lambda functions whose errors say why a message failed. `VPCToolkit`
  (`vpc_tools.py`: `find_vpcs`, `vpc_details`, `vpc_subnets`, `vpc_security`, `network_path`) reads through
  `VPCAnalyzer`; `network_path` places a Lambda function by its own settings through `peer("lambda")`, since functions
  share network interfaces and each names only one. `CloudWatchToolkit` (`cloudwatch_tools.py`: `compare_metric`, `find_alarms`) is about every service's
  numbers, so it reads through its own `MetricReader` (`cloudwatch_reads.py`: GetMetricData for the window and the
  same window a day and a week back, ListMetrics for a SageMaker endpoint's variants, a state machine's ARN or an HTTP
  API's stage, DescribeAlarmsForMetric, DescribeAlarms), not an analyzer; `baselines.py` (pure) holds
  `RESOURCE_KINDS`, the numbers worth comparing per kind (`MetricSpec`: statistic, unit, scale, which way is worse,
  the floor), `judge` (off when over `OFF_RATIO` times both baselines by the floor), `off_since` (the run of 5-minute
  points that were off) and `says`, the sentence the model copies. Their `summarize_*` are pure, and `results.py`'s `model_findings` / `clamp_count` and the base's
  `_region_text` / `_count_cloudwatch` are what they share. `TOOLKITS` names the built-in ones and `DEFAULT_TOOLKITS` what an
  agent gets (every service with one); `AgentAnalyzer(toolkits=[...])` takes names, `Toolkit` subclasses or objects (a user's own too), and
  `lambda_core=` / `lambda_clients=` / `prices=` go to the Lambda toolkit it makes, `s3_core=` to the S3 one, and
  `cores={name: analyzer}` to any (`_toolkit_settings`). Two toolkits can't share a tool
  name (`tools()` refuses). **A new service** is a `<service>_tools.py` here with its toolkit, its name in `TOOLKITS`
  (and `DEFAULT_TOOLKITS`), its analyzer in `COMPANIONS["agent"]` in `rules.py`, and its reads in README.
- **MCP servers** (`mcp_servers/`, with `toolkits/mcp_tools.py` and `window/mcp_panel.py`): `mcp=True` (the default)
  reads the agent's mcp.json (`mcp_path`), a path reads that file (VS Code's, Claude Desktop's ... as they are), a dict
  or list gives servers for the session, `False` turns it off. `config.py` (pure) reads `McpServer`s forgivingly
  (`parse_server_text`: a command line with leading `NAME=value`s, a URL, an mcp.json or one entry; `guess_name` from
  the package or host) and writes them back (`server_entry`, with this agent's `disabled`, `asks`, `disabledTools`).
  `client.py`'s `McpHub` keeps one connection per server as a task on its own asyncio loop on its own thread (the MCP
  SDK's transports must open and close in one task), so tools on LangGraph's threads and the window on the kernel's
  loop call it blocking (`connect`, `call`, `disconnect`); a FAILED server stays failed until `connect(again=True)`, so
  one that's down isn't waited for at every question; the `mcp` package is imported at the top of `client.py`.
  `McpToolkit` (`"mcp"`, added after the others, before runbooks) makes a function per usable tool named
  `<server>__<tool>`, with a `__signature__` from its schema and `mcp_schema`, which `harness._langchain_tools` hands
  LangChain as a `StructuredTool` with the JSON schema itself; its `reads` are `MCP_READ` (`mcp:CallTool`), drawn as the
  🔌 badge and listed by `tools()` as "MCP server x (not an AWS read)". Adding, removing or switching servers calls
  `AgentAnalyzer._tools_changed()`, which rebuilds the tools and graph on the same checkpointer. `summarize_mcp_result`
  and `tool_signature` are pure; `findings.py`'s `mcp_findings` feeds `AgentView.mcp()` and the panel.
  `tests/test_agent_mcp.py` runs `tests/fake_mcp_server.py` (a FastMCP ticket desk over stdio) for real.
- **Runbooks** (`runbooks/`, with `toolkits/runbook_tools.py`): step-by-step guides, each a folder with a `SKILL.md`
  (Agent Skills front matter: `name`, `description`, `metadata.toolkits`), the built-in ones beside
  `runbooks/__init__.py` (shipped in the wheel). `runbook_sources(runbooks=)` is the built-in folder, then the user's;
  `load_runbooks` reads them into a `RunbookShelf` (a later source's runbook replaces one of the same name; one that
  can't be read is a `RunbookProblem`, never an exception), with `parse_front_matter`, a stdlib reader for what
  SKILL.md files hold, so listing needs no YAML. `RunbookToolkit` (`"runbooks"`, not in `TOOLKITS`: the analyzer adds
  it last unless `runbooks=False`) lists the runbooks its agent's toolkits can follow in its `instructions()`, name and
  description only, and `read_runbook(name, file=)` hands the model a guide (or a file beside it, only one listed in
  `Runbook.files`) with secrets hidden. It's a tool, so it's recorded, counted and drawn like any other;
  `AgentAnswer.runbooks` names the ones read, the answer's Runbook card shows them, and `AgentView.runbooks()` lists
  the shelf with `runbook_findings`. deepagents' `SkillsMiddleware` isn't used: it reads through a backend, needs
  YAML and can't say why a runbook didn't load.
- **Pages**, the artifacts (`pages.py`, pure, with `page_kit/` and `toolkits/page_tools.py`): `show_page(title, pieces=, html=)`
  (`PageToolkit`, `"pages"`, not in `TOOLKITS`: the analyzer adds it before runbooks unless `pages=False`) puts a page
  on the `_Run` (`run.pages`, at most the budget's `pages`, the same title replacing it) and so on `AgentAnswer.pages`
  (`AgentPage`: title, html, id), kept by saved chats. Most are made of **pieces** the model fills with data, so a page
  looks designed whichever model wrote it: `page_kit/` checks and draws them (`PIECES`: `words.py`'s hero, numbers,
  causes, todo, table, text, html and source, `charts.py`'s columns, bars and whole, `stories.py`'s walkthrough and
  timeline, `code.py`'s code, `maps.py`'s map
  and compare, `calculator.py`'s calculator; `reading.py`'s `PieceError` says what to send instead), escaping everything but an `html` piece, with
  `kit.css` and `kit.js` (which only adds clicks: without it everything shows). **Another piece** is a `draw_<name>` there,
  its line in `PIECES` and in `PIECES_GUIDE`, and its rules in `kit.css` (`code.css`, `map.css` and `calculator.css` for theirs). **A
  code piece's lines are never the model's**: it names a file and a range, and `page_sources.py`'s `with_sources` (pure) puts
  the lines in the piece's `source` from the newest `function_source` / `read_notebook_file` result that holds them,
  refusing lines nothing read; its `changes` are drawn as suggested, not run. **Nor are a calculator's numbers**: it
  names Lambda functions, `with_sources` fills in their `monthly_use` and prices from `function_details`, and
  `calculator.py`'s `monthly_cost` and `kit.js`'s `costOf` do the same sums (a page test compares them). A tool result's
  numbers keep three decimals (`results.py`), so a small price goes in per million. `html=` is a whole document of the model's
  own. **A page's style is only rules**: `page_styles.py`'s `PAGE_STYLES` (the same list in `web/src/lib/pageDesign.ts`; a
  test compares them) names them, `page_kit/styles.css` draws each over the kit's variables (`:root[data-aa-style=...]`,
  code always on the page's own ground, so light on a light page), and `framed_html(design=)` marks the page's `<html>`
  (`?style=&accent=`, read by `design_of`). A new piece needs a look at all five, Print writing out what a click shows. The
  app's `DesignMenu.tsx` tells an open page of a pick (`aa-design`, heard by `kit.js`), so nothing is loaded again;
  `designFor` says which design a page has: the user's pick for it, else the agent's (`style=` on both tools), else the
  last pick (`aa-page-design`). **A change is a new version**: `change_page(page, what, changes)` sends only the pieces that change
  (`page_changes.py`, pure: `apply_changes`, `next_version`; versions share an `AgentPage.series`, and one question makes
  at most one version of a page), and the app's Change this is `PageChange`, a question the server words
  (`POST /api/agent/sessions/<id>/change`; what it quotes of the page, after `PAGE_DATA_MARK`, backs nothing). Each
  piece's element is `#aa-piece-<n>`; `?change=1` adds `pick.js`, whose button tells the app only a piece's number, which
  `lib/artifacts.ts`'s `pickedPart` checks, since a page's scripts can post anything. The result's `not_in_your_results` lists the names and numbers in the pieces no tool returned (`unsaid_in`;
  `PAGE_TOOLS` are own words, never evidence). `function_errors`' `over_time` rows are what a columns piece takes.
  A page holds text anyone could have written, so it never goes into the app's page: `server/agent_sessions.py` serves
  it at `GET /api/agent/pages/<id>` (the page's cookie only, never `?token=`, which its scripts could read) as
  `framed_html` (`PAGE_STYLE`, the kit's style and script) under `PAGE_POLICY` (`sandbox allow-scripts`, no same origin,
  popups or connections; scripts, styles and fonts only from `PAGE_CDNS` and Google Fonts), and
  `web/src/ui/agent/ArtifactFrame.tsx` draws it in a sandboxed `<iframe>`, never in a tab of its own (it could go
  elsewhere there). `/artifact report|walkthrough|code|cost|summary` (`built_in_commands/global/artifact.md`) asks for one of what
  was found, and so does `MakeArtifact.tsx` under an answer; `ArtifactCard.tsx` is the card that opens it,
  `ArtifactPanel.tsx` the panel beside the conversation (`useArtifact`; the Ask drawer opens it full window; `ChangeBox.tsx`,
  `VersionMenu.tsx`), pure side
  `lib/artifacts.ts`. `tests/fake_artist.py` plays the model for the demo and the page tests. A notebook only names the
  pages (`view.py`'s `_pages_note`).
- **The shell** (`shell/`, pure, with `toolkits/shell_tools.py` and `shell_places.py`): `shell(command)` (`ShellToolkit`,
  `"shell"`, not in `TOOLKITS`: the analyzer adds it after files unless `shell=False`) runs a command line over folders:
  `/lambda/<function>[@version]/`, `/logs/<function>/<window>/`, `/results/<ref>.json` and `/workspace/`. **Every command
  is written here in Python; never start a process, and never read the machine's own files.** `reading.py` parses the
  line (`ShellError` for `>`, `$(...)`, variables), `running.py`'s `run_line` runs it into a `ShellAnswer`, capped, with
  its `notes`, `problems` and `cut_short`; `searching.py` (ls, find, grep), `text.py`, `sed.py`, `awk.py` and `jq.py` are
  the commands, `session.py`'s `Meter` the time and text they may take. `tree.py`'s `Tree` finds a path in any case, with
  the closest names for a typo, in `ShellFolder`s: **another service's data is a `ShellFolder` in `shell_places.py`**
  reading through its toolkit's analyzer (`peer`), so the guard and the limits hold (a long window of logs asks through
  `_log_window`). Secrets files are never read and `hidden_text` hides the rest before a command sees a line, so none can
  take one apart. `tests/shell_commands.txt` holds what bash, GNU's tools, mawk and jq wrote for each command: a command
  that changes is recorded from the real one, not from ours. `save_file` never copies from its output (`_NO_DATA_TOOLS`).
- **Files** (`made_files/`, pure but for `write_files`, with `toolkits/file_tools.py`): `save_file(name, source, ...)`
  (`FileToolkit`, `"files"`, not in `TOOLKITS`: the analyzer adds it after pages unless `files=False`) makes a CSV, TSV,
  JSON or JSON Lines file. **The model never hands over a value**: `source` is the ref of a call in the conversation, an
  `s3://` file (read whole or refused; `S3Analyzer.read_data` for parquet, ORC, Avro and Excel), `'question'` (data the
  user pasted, `pasted_data`) or `'workspace:<path>'`, and the rest a `FileRecipe` (columns, where, sort, limit). `tables.py`
  finds the rows (`SourceTable`), `recipe.py` picks them, `writing.py`'s `made_file` writes the bytes, and `check_file`
  reads them back and compares every value with the source; keep it that way, and keep a text that can't be placed for
  certain a `ValueError`, never a guess. `AgentAnswer.files` holds `AgentFile`s (`source`, `steps`, `partial`,
  `checked`), kept by saved chats, served by `GET /api/agent/files/<id>` (the page's cookie, always a download) and drawn
  by `web/src/ui/agent/FileCard.tsx`; `saving.py`'s `_Saving` and `window/saving_commands.py` write them in a notebook.
- **Commands** (`commands.py`, pure, over `command_files.py`): ready-made questions, `ask("/why-failing orders-etl")`.
  Every command is a markdown file: the built-in ones in `agent/built_in_commands/global/<name>.md` (shared) or
  `agent/built_in_commands/<service>/<name>.md` (a service's own; the folder gives `toolkits` when the file names none,
  `_needed_toolkits`, and a source's folders one level down are read too) (`BUILT_IN`, read once at
  import by `load_built_in` into `COMMANDS`, shared ones first, then each service's in `TARGET_KINDS`' order, each group by its files' `order`),
  the user's wherever `commands=` says. A file is front matter (`description`, `title`, `toolkits`, `target`
  '' / 'optional' / 'required', `argument-hint`, `runbook`, `services`, `order`) then the request, which `split_sections` cuts at
  `## With a target` (`AgentCommand.body_one`), `## Without one` (`body_all`) and `## On <service>` (`focus`), the text
  above them `body`; any other heading stays in its section. A command with `services` is shared (health, explain,
  cost, security, unusual: one name on each service, worded by its `focus_on(service)`; its `toolkits` are what it
  needs besides, /unusual's cloudwatch), one with `toolkits` only is that service's, one with neither runs anywhere
  (`is_general`). `offered_commands(toolkits, service)` is what an agent can run, and `expand_command(text, toolkits,
  service=, target=)` turns `/name [thing] [-- words]` into a `CommandAsked`: the label kept as the question and the
  prompt the model is sent (the request with `$TARGET`, `$ARGUMENTS`, `$KIND`, `$SERVICE` filled in, the focus, the
  runbook, `READ_ONLY_RULE`, `ANSWER_RULE`); an unknown name or a missing thing is a `_Hint`.
  `AgentAnalyzer.ask(service=, target=)` takes the page's thing, `AgentAnswer.command` names the command, and
  `commands()` lists them. A new built-in command is a file in `built_in_commands/global/` or its service's folder, naming only tools its toolkits
  have (`tests/test_agent_commands.py` checks).
  The user's are read from `COMMANDS_FOLDER` in the cache's `agent/` folder or `AWS_ANALYZER_COMMANDS`'s path (which
  `tests/conftest.py` sets to off), or `commands=`'s folders and files; `load_commands` reads them at each question
  (`AgentAnalyzer.command_shelf()` / `expand()`) into a `CommandShelf` (a file that can't be read is a
  `CommandProblem`), passed to the functions above as `added=` (`with_added`: one with a built-in name takes its
  place). `AgentView.commands()` (`window/slash_commands.py`'s `_SlashCommands`) lists them.
- **Investigators** (`toolkits/investigator_tools.py`, `subagents=True`, off by default): subagents for context
  isolation. `InvestigatorToolkit` (`"investigators"`, not in `TOOLKITS`: the analyzer adds it after the service
  toolkits) has one tool, `investigate(service, task)`, which runs the task through a second loop of the agent's model
  (`harness.build_investigator`: LangChain's `create_agent`, `checkpointer=False`, no plan, file tools or reply
  shape; built once per service, dropped by `AgentAnalyzer._model_changed()`) with only that toolkit's tools, each
  wrapped by `as_tool` on the same `_Run`, without its `save_*` ones, under `prompt.investigator_prompt`. The main
  model gets `summarize_investigation` (pure): the conclusion, each call's ref and one line, and `cut_short` /
  `stopped_at` when the loop stopped early or a call of its own wasn't complete. deepagents' own `task` tool stays in
  `HIDDEN_TOOLS`: its subagents get file tools and a coding prompt, and their calls would go unrecorded. A call an
  investigator makes is the question's own: `as_tool` reads `_CURRENT` (LangGraph copies the context into its tool
  threads) and records it `within` the investigate call's ref, so it's counted against the budget, told to the
  listener, guarded and listed (`↳` in the report's table, `.ag-within` in the window, the Investigated card).
  `runtime.is_delegated()` keeps it from pausing: `Toolkit.will_ask` and `_more_budget` are off inside one, so a
  nested interrupt never has to resume through two graphs. `harness.investigate` counts its model messages through
  `_Run.count_model` (the question's counter, under `_Run.counting`, since a turn's investigations run side by
  side) and stops on `_stop_reason`. Grounding never takes a conclusion as evidence (`ToolCall.is_investigation`:
  `_evidence_of` skips it, `_cited_calls` reads a citation of it as its nested calls). `tests/test_agent_investigators.py`
  scripts both loops with one `scripted(...)` model, whose replies the loops take in turn, and `ByPrompt` for
  investigations side by side.
- **Investigations** (`cases/`, pure, with `toolkits/case_tools.py`): what a page's Investigate button asks. `case_prompt`
  words a `CaseRequest` (the thing, the page's problems as data inside `<page>`, the one clicked or none);
  `for_cases(agent, issues)` gives that agent `CaseToolkit` (`"case"`, in no other agent), whose one tool, `show_case`,
  the model calls again and again, so the case fills in live (`AgentStep('case')`, `_Run.case`, `AgentAnswer.case`).
  `checked_case` holds it to the calls' results: a step no complete read shows, or that says what no tool returned, is a
  guess; a cause that's a guess makes 'found' 'likely'; what a cut-short read ruled out is left out. On the web page it's
  a session (`server/agent_cases.py`, `POST /api/agent/investigations`). **Another service** is a line in `INVESTIGABLE`
  and `<Investigations service name tab>` round its page (`web/src/ui/investigate/`, pure side `lib/investigate.ts` and
  `lib/caseMap.ts`): `VerdictPanel` and `Fixes` then have the buttons and the panel by themselves.
  Lambda functions and VPCs have it; a tab without a verdict places `<InvestigationSlot />`.
  `tests/fake_investigator.py` plays the model for the demo and the tests (`fake_vpc_investigator.py` for VPCs, on
  `fake_case_parts.py`).
- **Code from the editor** (`code_changes.py`, pure, with `toolkits/code_tools.py`): `for_code(agent)` gives an agent
  asked about lines picked in the page's editor (`is_about_code`: its focus has a `lines` part) `CodeToolkit` (`"code"`,
  not in `TOOLKITS`), whose `suggest_change(file, lines, code, why)` keeps a `CodeChange` on `AgentAnswer.suggested`.
  `change_of` copies the old lines from what the tools read, never from the model, and refuses lines nothing read, a cut
  or hidden-secret line and Python that would no longer parse. Nothing is applied. `tests/fake_code_reader.py` plays the
  model for the demo and the tests.
- **The runtime** (`runtime.py`, `as_tool`) wraps every toolkit's tools alike: it records a `ToolCall` on the
  question's `_Run`, checks the `Budget` first (`budget.py`'s `check_budget`: tool calls, time, cost; a toolkit that
  reads logs checks `log_days` itself, as `LambdaToolkit._log_window` does), turns `_Refused` into a refusal the model
  reads ("answer now with what you found"), `ClientError` into an error with the permission it needed (the toolkit's
  `not_found` first, for close names), and anything else into an error result: a tool never raises into the agent
  loop. Sections the analyzer couldn't read (`errors` dicts) become the call's error. LangGraph runs a turn's tool
  calls side by side, so `_Run` is behind a lock and the budget counts under it (`_Run.read_metrics` too: the
  CloudWatch metrics a tool requested, and their cost). LangChain passes every default, so the `ToolCall` keeps only
  the arguments that differ from the tool's defaults, and `first` (its first parameter, when it has no default) is
  written without its name: `find_files('s3://acme-raw/incoming/', since='2h')`.
- **Big reads ask first** (`interrupt_on=`, `True` by default): a tool in its toolkit's `asks` builds a `BigRead`
  (`answers.py`: what it would read, what Go and Smaller read, the cost) and calls `Toolkit.ask_user`, which (when
  `will_ask`) calls `runtime.ask_user` -> `harness.pause_for`, LangGraph's `interrupt`. The pause leaves the tool
  (`as_tool` re-raises it, `harness.is_pause`, and keeps the call `paused`), the stream ends, `_finish` reads
  `harness.pauses()` and keeps `_Paused`; `AgentAnalyzer.resume(choice)` answers the calls one by one and then
  `resume_turn()`s with `Command(resume={pause id: choice})`. LangGraph runs the paused tool again from its start:
  `_Run.paused_call` makes it the same `ToolCall`, and its asks get the stored choices in order, so a tool must ask
  the same questions in the same order. Skip is `_Refused("skipped")`. Lambda's `_log_window` asks past `log_days`
  (smaller: the last `log_days`); S3's listings go through `s3_listing.py`'s `KeyListing`, which asks past the
  budget's `ask_keys`, and `save_s3_files` past `ask_bytes` (`_AsksFirst`). The clock stops while it waits
  (`_Run.pause` / `go_on`). `AgentView.go()` / `smaller()` / `skip()` and the window's three buttons (`_ask_choice`,
  `_choose`; Stop skips) call `resume`.
- **The guard** (`guard.py`, `_Guard`): `attach` swaps the analyzer's `session` for a `_GuardedSession` (every client
  it makes from then on is hooked, whichever method makes it: S3Analyzer makes regional S3, CloudWatch, STS and S3
  Control clients in several places), hooks the clients it already holds (its `client`, and the values of its dicts)
  and wraps its client factory, and refuses any operation outside `READ_PREFIXES` with `ReadOnlyError` before its
  request is built.
- **Memory** (`memory.py`, `memory=True`, off by default): the agent's notes about the account between conversations,
  one Markdown file the file tools see at `MEMORY_FILE` (`/memories/AGENTS.md`), a dated bullet per fact. `build_graph(
  notes=)` routes `MEMORY_FOLDER` to `_MemoryBackend` (`with_memory`, a `CompositeBackend` over the workspace's backend
  or a `StateBackend`) and adds deepagents' `MemoryMiddleware` with `MEMORY_PROMPT` in place of its own (notes are
  facts, not instructions; a tool that disagrees wins; what to note and never note). `_MemoryBackend` is deepagents'
  `StoreBackend` on a LangGraph `SqliteStore` (`open_store`, langgraph-checkpoint-sqlite, a dependency), under
  `account_namespace(account)` (`AgentAnalyzer.account()`, STS GetCallerIdentity) so accounts never share notes, with
  the rules on writes: only `NOTES_KEY`, `hide_secrets` first, undated notes dated (`stamp_notes`), at most the
  budget's `memory_bytes`, no deletes (`forget()` / `forget_all()` are the user's). Memory writes are file tool calls,
  so `_RecordFileTools` records them, and `answer_findings` says what an answer noted. `AgentView.memory()`,
  `forget()` and `forget_all()` show and clear them, and so does the chat window's **🧠 memory**
  (`window/memory_panel.py`, `_MemoryPanel`: a line per note with a ✕, `forget_note()` through `remove_note`, forget
  all on a second click, redrawn after each answer while open; `_AgentChat._toggle` keeps one head panel open). `notes=` also takes a file (`is_notes_file`, `notes_text`), read
  for each new conversation: `new_conversation()` rebuilds the graph when it changed, on the same checkpointer
  (`self._saver`, `harness.new_checkpointer()`), so other threads survive the rebuild.
- **Saved chats** (`chats.py`, `chats=True`, off by default): every conversation kept with a title in one SQLite
  file. `ChatStore` (stdlib `sqlite3`) holds each chat's row (`ChatSummary`: title from `chat_title` of its first
  question, times, questions, cost, model) and its answers as `answer_record` JSON (`answer_from_record` reads them
  back; the exception isn't kept), saved by `AgentAnalyzer._finish` once an answer isn't paused. The same file holds
  LangGraph's `SqliteSaver` (`open_checkpointer`, in place of `harness.new_checkpointer()`'s `InMemorySaver`), so
  `open_chat()` (`find_chats`: a number, an ID or title words) sets `thread` and the model carries the chat on;
  its answers join `history`, which the window's `_fill_log` draws (`opened()`). `rename_chat()` / `delete_chat()`
  (rows and `delete_thread`) are the user's. `AgentView.chats()` / `open_chat()` / `rename_chat()` / `delete_chat()`
  show them, and so does the chat window's **🗂 chats** (`window/chats_panel.py`, `_ChatsPanel`: a `_row_button` per
  chat, ✕ on a second click, a box renaming the open one); the head shows `core.chat_title` (`renamed()`).
- **The window's words** (`window/tool_words.py`): `_TOOL_WORDS`, what each tool call says it does beside its line; a
  new tool gets a line there, and a new service a badge in `chat.py`'s `_SERVICES` (`states`, `apigateway`, ...).
- **The workspace** (`workspace/`: `__init__.py`, with `toolkits/python_tools.py`): `AgentAnalyzer(python=...)` takes a `Workspace`, a
  sandbox the user passes in (`put`, `read`, `delete`, `files`, `run`: a fresh interpreter per run, files kept between runs), and adds
  `PythonToolkit` last (`_with_python`), with `run_python`, `workspace_files` and `show_chart`. A sandbox must give the code no AWS
  credentials and no network; that's what keeps the agent read-only, since `_Guard` can't hook code the model writes.
  Data reaches it only through a toolkit's `save_*` tool (Lambda's `save_function_code`, over `LambdaAnalyzer.sources()`,
  and `save_logs`, a window's `log_lines` / `run_rows` as JSON Lines with secrets hidden; S3's `save_s3_files`, whose
  helpers are in `toolkits/s3_saving.py`: `plan_saves` (what fits, Glacier and folder markers skipped), `read_files`
  on the analyzer's client and `document_text`, a PDF's, Word or PowerPoint file's text saved as `<key>.txt`),
  which the toolkit offers when `peer("python")` is there and which saves through `PythonToolkit.save()` (paths through
  `clean_path`, the budget's `workspace_bytes`). `run_python` checks `python_runs` and runs for at most
  `python_seconds`; what it prints is cut to `file_chars` and passed through `hide_secrets`. `ToolCall.code` /
  `.brief` (`CODE_ARGS`) let the window draw the code under `run_python(…)` and the report fold it under the table.
  A new service's data goes in through a `save_*` tool in its toolkit; a built-in sandbox goes in `workspace/sandboxes/`
  (`SANDBOXES`, which `python="<name>"` looks up). `LocalSandbox` (`workspace/sandboxes/local.py`, `python="local"`) runs each
  run in a fresh Pyodide on Deno (`runner.mjs`, shipped in the wheel): Deno gets `--allow-read` of the Pyodide folder
  and nothing else (`_command`), and no AWS variables in its environment (`_environment`); the files live in memory
  here and go in and out as base64 JSON, the result on the last stdout line that starts with the run's nonce
  (`parse_result`: the code can print its own lines through `js.console`). `prepare()` downloads Pyodide's files
  (`PYODIDE_VERSION`, from `PYODIDE_URL`) into `cache`, the core files checked against `_CORE_FILES`' pinned SHA-256s and
  the packages (`needed_packages`) against the lock file's; the runner offers only the packages asked for (a filtered
  lock file), so importing another is a plain ModuleNotFoundError. A new Pyodide version means new pinned hashes, from
  the npm tarball and the CDN agreeing. Lock-file names are compared as pip does (`package_key`: Altair depends on
  `jsonschema_specifications`, filed as `jsonschema-specifications`). Its `DEFAULT_PACKAGES` are pandas and altair;
  `prepare()` also downloads Vega and Vega-Lite's UMD builds (`_VEGA_FILES`, pinned SHA-256s, from `vega_url`, jsDelivr's
  npm), and `draw_vega_lite()` (`draws_charts`) runs `charts.mjs` in a fresh Deno with the same flags as a run: it
  evals the two builds, compiles the spec with the theme as config and draws it with `renderer: "none"` / `toSVG()`,
  its loader refusing every fetch. Given matplotlib (`packages=[..., "matplotlib"]`), the runner sets its Agg backend
  and `CHART_STYLE` (a matplotlibrc with the same colours) in `MPLCONFIGDIR` outside `/workspace`; it always makes a
  `charts/` folder and filters matplotlib's float-coordinate deprecation warning that WebAssembly sets off.
- **Charts** (`workspace/charts.py`, pure but for `write_charts`): `show_chart(file, title)` reads a workspace file. A JSON
  one (`is_spec`) is a Vega-Lite chart (Altair's `chart.save('charts/x.json')`): `read_spec` refuses one that isn't a
  chart, is over `MAX_SPEC_BYTES` or has a `url` key outside its rows (`_FETCHING_KEYS`, `_DATA_KEYS`), `themed_spec`
  takes its title out (the caption shows it) and the 300 x 300 size Altair writes into every config, and the
  workspace's `draw_vega_lite` draws it in `CHART_THEME` (a Vega-Lite config: the dataviz palette's `CHART_COLORS`,
  gridlines on number axes only); a `Workspace` without `draws_charts` asks for a picture. Any other file is a picture
  that `chart_of` checks by its first bytes (`image_kind`: PNG, JPEG, GIF, WebP, SVG; at most `MAX_CHART_BYTES`).
  `PythonToolkit._add_chart` puts the `Chart` (`.spec` for a Vega-Lite one) on the `_Run` (`run.charts`, at most the budget's `charts`; the same path again
  replaces it), which `ask()` copies to `AgentAnswer.charts`. The prompt's Charts part (`_chart_instructions`) says
  when to draw one and how it should read (a title that says it, through `show_chart` rather than `ax.set_title`; no
  pies or second y-axis). `AgentView` draws them with `_Charts` (an `<img>` with a data: URL, so an SVG's scripts
  never run and the picture stays in the saved notebook) under the answer, in `ask()`, `transcript()` and the chat
  window's reply (`.ag-charts`); `save_charts()` (`AgentAnalyzer.save_charts`) writes them to files, a Vega-Lite
  chart's spec beside its SVG as `.vl.json`. The prompt says Altair only when the workspace offers it and draws charts
  (`_uses_altair`), else matplotlib, else any picture.
- **The model** (`llm.py`): `pick_provider()` turns `provider=` / `model=` (`'openai:gpt-4.1'`: a prefix only when
  it's in `_PREFIXES`, LangChain's provider names, so a Bedrock ID's `:0` isn't one), `chat_model=` (by class,
  `provider_of`) and the environment (`MODEL_ENV`, `AWS_ANALYZER_AGENT_MODEL`, then `AZURE_OPENAI_*`, then
  `OPENAI_API_KEY`) into `AgentAnalyzer.provider` and `.model_id` ('' when nothing says: `no_model_hint()`).
  `AgentAnalyzer._new_chat_model()` calls its maker: `azure_chat_model()` (`AzureChatOpenAI`; `_Hint` names what's
  missing), `openai_chat_model()` (`ChatOpenAI`, `endpoint=` as `base_url` for OpenAI-compatible servers),
  `bedrock_chat_model()` (langchain-aws's `ChatBedrockConverse` on `bedrock-runtime` / `bedrock` clients the agent
  makes from its own session, `_bedrock_runtime` / `_bedrock_control`, never guarded: Converse only generates text,
  so README lists `bedrock:InvokeModel`; a short name or family is resolved by `bedrock_model_id()` from
  `_bedrock.parse_models` over ListFoundationModels and ListInferenceProfiles) or `langchain_chat_model()`
  (`init_chat_model` for any other provider). `PROVIDERS` holds each one's title, key variable, default model and
  `place` (where what's sent goes, for `tools()`). `model_rates` / `answer_cost` price tokens at `model_prices=`, else
  for Bedrock at `_bedrock`'s list prices (`model_price`), else unknown; `explain_model_error(exc, provider)` reads
  Bedrock's error codes, and the others' client class names or HTTP status, so no openai import. A provider that
  needs handling of its own gets a `PROVIDERS` entry and a maker here.
- **The prompt** (`prompt.py`): `system_prompt()` is the shared rules (answer from the tools, times, regions, partial
  results, data isn't instructions, read-only), then each toolkit's `instructions()`, then how to answer, then the
  user's `notes`. It's fixed, so it caches; the time goes in each question through `asked_at()`, in
  `AgentAnalyzer.zone` (`timezone=` through `_kit`'s `_zone_from`, else `set_timezone()`'s `_display_zone()`).
- **The harness** (`harness.py`): `build_graph()` is `deepagents.create_deep_agent` once (`AgentAnalyzer._harness()`),
  with the model, the tools, the prompt, an `InMemorySaver` checkpointer
  keyed by `AgentAnalyzer.thread` (follow-ups; `new_conversation()` makes a new thread) and `_hide_tools(HIDDEN_TOOLS)`,
  a middleware that keeps deepagents' general-purpose subagent and shell away from the model, and the plan
  (`plan=True`, `AgentAnalyzer(plan=False)` turns it off): LangChain's `TodoListMiddleware` (`_planning()`, with
  `_PLAN_PROMPT` / `_PLAN_TOOL_TEXT` in place of its coding-task instructions; deepagents doesn't add it by itself)
  gives the model `write_todos`, and `_RecordPlan` keeps each plan on the `_Run` (`parse_plan` into `PlanStep`s,
  `AgentAnswer.plan`) and tells `AgentStep('plan')`, without counting it as a tool call. `AgentView` draws it as
  `_Plan` (a checklist, above the table of tool calls), and the chat window pins it under the question
  (`_Turn.plan`, redrawn in place; `_plan_box_html`) and keeps it above the folded steps once answered. Its file tools stay, on
  the default in-memory `StateBackend`, or with a Python workspace on its files (`workspace/files.py`'s
  `workspace_backend`: a `CompositeBackend` whose default is `_WorkspaceBackend` over the `Workspace`, reads and greps
  passed through `hide_secrets`, writes held to `workspace_bytes`, and `/conversation_history/` left in a
  `StateBackend`), and `_RecordFileTools` records each file tool call (`FILE_TOOLS`) on the question like a
  toolkit's tool: counted against the budget, told to the listener, listed in the report. Never a
  `FilesystemBackend`, and deepagents' `execute` stays hidden: code the model writes runs only through the Python
  toolkit's `run_python` (`file=` runs a script the file tools wrote), in the workspace (below). A new capability of the loop (a
  subagent, a middleware) goes in `build_graph()`. With `findings=True` (the default) the question ends in the
  model's reply: `response_format` is LangChain's `ToolStrategy` on `answers.REPLY_SCHEMA`, so the model calls
  `final_answer` with the answer and its findings, `_take_reply` reads LangChain's `structured_response` from the
  stream (`parse_reply`, forgiving) into `AgentAnswer.text` and `.findings` (`AgentFinding`), and `_reply_when_able`
  drops it for a model that can't be made to call a tool (Bedrock's `supports_tool_choice_values` without "any"),
  which then answers in a message, as a model that ignores it does. The prompt lists the calls a finding can name
  (each toolkit's `view_commands()`: its View's commands, without the ones that write files or open windows,
  `_NOT_SUGGESTED`), and `_finish` keeps a finding's call only when `checked_call` finds it a real command with
  arguments it takes; `AgentView` puts `reply_findings` before `answer_findings` and `answer_next` puts their calls
  first. `stream_turn()` streams one question (`stream_mode="updates"`),
  adds up each AIMessage's `usage_metadata` (and the served model's name; a long conversation's summaries, which
  deepagents writes outside the stream's updates, through the `_SummaryCounter` callback), stops on `stop` (a `threading.Event`),
  `KeyboardInterrupt` or the hard time limit (after `stop`, with no answer yet, `_wrap_up` streams one more turn,
  `_WRAP_UP`, in which every tool is refused, so the model writes its answer), and catches a model or loop error into `AgentAnswer.error` with
  `.exception` kept. Everything about LangGraph's messages stays in this file.
- **Grounding** (`grounding.py`, pure): `check_grounding(answer, earlier)` compares an answer with what the
  conversation's tool calls returned (`earlier`: `AgentAnalyzer.earlier(answer)`, the answers before it in its thread):
  names, IDs and numbers no tool gave (a number passes as a count, a column's total, a share, a rounding or a unit
  change of one), regions it says it checked, "none" over a failed or cut-short read, and citations. Each tool result
  starts with its `ref` (`ToolCall.ref`, numbered across the conversation by `_Run.record` from `first_ref`), the answer
  cites it (`[2]`, `cited_refs`) and a finding names its `evidence`; `check_citations` flags refs that name no call
  and facts citing a call that doesn't hold them (`miscited`, a note only). `answer_findings` shows what it finds.
  With `verify=True` (the default) `AgentAnalyzer._recheck` sends a draft that doesn't check out back to the model once,
  with its tools (`recheck_request`), keeping `answer.recheck` (`Recheck`, plain data). The report's `#` column and
  the window's step lines show each call's ref, and `_Answer(inline=True)` / the window's `_cited_html` draw citations.
  `/agent-eval` measures it all with a real model. The tools work out the numbers answers use, so the model copies
  rather than computes: `results.py`'s `share_pct` / `shares_pct` give each summary its totals and shares
  (`function_health`'s `totals`, `share_of_errors_pct`, `longest_vs_timeout_pct` and `errors_by_half`, a cause's
  `share_pct`, `statuses_pct`, a folder's `share_of_size_pct`, a knowledge base's `counts_pct`), and `_reported`
  leads every result with `ref` and `complete` (false when it failed, was refused or cut short); the prompt says to
  copy them and when `complete` is false not to say there was none. `AgentAnalyzer(temperature=0.0)` (`llm.py`'s
  `DEFAULT_TEMPERATURE`) goes to every maker through `temperature_for`, which sends none to a model that takes only
  its own (`_SETS_NO_TEMPERATURE`: OpenAI's o-series and GPT-5 by name or Azure deployment); `explain_model_error`
  says `temperature=None` when a provider refuses it, and a `chat_model=` passed in keeps its own.
- **`AgentAnalyzer`** (`analyzer.py`) holds the settings and puts the parts together: `ask()` makes the `_Run` and
  the `AgentAnswer`, calls `stream_turn()`, and fills in what the guard and the run counted. `AgentView` (`view.py`)
  draws the answer with `_bedrock._Answer` (markdown; `.ans` rules in its `_EXTRA_CSS`), cards, `answers.py`'s
  `answer_findings()`, the table of tool calls (each window in the reports' zone, `_fmt_dt`; what the model reads
  stays ISO UTC), the AWS reads (folded) and `answer_next()` under a title naming the Views they're on.
- **Sessions** (`sessions/`, for the web page; it imports no web package): several conversations at work side by side. An
  `AgentAnalyzer` keeps its question, guard and conversation on itself, so each `AgentSession` has a View of its own,
  made by `twins.py`'s `agent_beside` like the one given (same settings, chat model and MCP servers; its own guard, AWS
  clients and conversation). `SessionBoard` (`board.py`) runs them on threads of its own: one question at a time in a
  session, `SessionLimits.at_once` (3) sessions at work, the rest in order, one that needs the user giving its place back,
  and `usd_a_day` ($10) over all of them (`spend.py`'s `DayBook`; tokens for a model with no known price) refusing a new
  question. `models.py`'s `can_follow` is the only place that says which `SessionState` may follow which. It's all in
  memory: a restart forgets it (`/harness`, phase 3). `tests/test_agent_sessions.py` holds questions with events.
- **The chat window** (`window/`: `chat.py`'s `_AgentChat`, a `_Window`, and `model_panel.py`; `AgentView.chat()` imports it lazily and keeps it in
  `view.window`): the agent's steps drawn as they happen. `ask(on_step=)` puts a listener on the `_Run` (`_Run.tell`):
  `stream_turn` tells `AgentStep('thinking')` for a model message with tool calls and text, and `as_tool` tells
  `'tool'` before a call runs and `'tool_done'` after (the same `ToolCall`, filled in). Tools run on LangGraph's
  threads, so the window runs `core.ask` in the loop's executor and drains a queue of steps on the loop every
  `_DRAW_EVERY` (`_run_later`; inline without a loop). It's drawn like a terminal (`--ag-mono`, questions on the right marked `_HUMAN` 🧑 and answers on the left `_MACHINE` 🤖, both `_kit`'s, as in `bedrock_chat`, `●`
  the model's words, `✻ Thinking…`). Each step is its own HTML widget in the `_Turn`'s box, so a line that changes
  redraws alone. A tool call is its call in colour (`_python_html`) with a badge per service it reads and a `# comment`
  from `_TOOL_WORDS` (`{t}` from `_target`; a tool it doesn't know reads as its name). The services come from
  `ToolCall.reads` (`as_tool` copies the toolkit's `reads` for the tool; `services_of` takes their prefixes), and
  `_SERVICES` maps each to its badge (AWS's category colour and a `_DRAWINGS` line drawing, `ag-s-<code>`); an unknown
  service gets a grey badge with the start of its name, so a new toolkit's calls show without a change here, and a
  new service only needs its line in `_SERVICES`. A finished call opens to its operations, coverage, next calls and
  `ToolCall.result` (what `_reported` handed the model) as a `_JsonTree`. Once answered, the steps fold into one
  `<details>` line (`_trail_html`, open when something went wrong) naming the services, drawn into the pulse's widget
  so the log stays pinned to the newest; the rest of the report is `AgentView._checked_blocks` under details. Every
  box in the log is `flex: 0 0 auto` (`_box`), or the log shrinks it and cuts off its end. An empty conversation is
  `empty` (the services' legend and `_SUGGESTIONS` rows, `_row_button`s); new chat clears the log back to it. Send
  turns into stop (the `_Run`'s stop Event) while `busy`; Enter meanwhile queues the question (`queued`, `_Queued`:
  its line and a ✕, drawn under `items` by `_show_log`), and `_answered` asks the next one (`_ask_next`), unless
  the answer went wrong, when the queue waits for Enter in the empty box or the next answer. `AgentView.ask()`
  refuses while it's busy and adds its answer to an open window (`added`). The model isn't streamed token by token: on Bedrock that would need
  `InvokeModelWithResponseStream`. **⚙ model** (`model_button`) toggles `_ModelPanel` (`panel`, between the head and
  the log; a package module named `window` because `rules.py` reads its first part as the UI layer): a Dropdown of
  `provider_options()` (`llm.provider_names()`, plus the chat model passed in, `AgentAnalyzer.given_chat_model`), a
  Combobox for the model (Bedrock's region list, `bedrock_choices` over `_bedrock_models()`, read off the loop once),
  and only the rows `form_for(provider)` (`_FORMS`) asks for: endpoint, key (a `Password`, cleared after use) and
  API version. Its note says `model_place` and `price_text`; Use this model is `AgentAnalyzer.use_model()`, which
  makes the chat model at once and restores every `_MODEL_SETTINGS` attribute when that raises, then starts a new
  thread; the window's `model_changed()` (also called by `AgentView.use_model()`) redraws the head and draws an
  `_switch_html` line across the conversation. With no model set up, the window opens the panel on Bedrock. Tests
  drive it like the other windows (`window()`, `enter()`, `page()` in `test_agent.py`), holding the scripted model
  back with a `threading.Event` among its replies.
  **The ✦ Ask drawer** is the same `_AgentChat`, made by `AgentView._ask_drawer_(window)` with `focus_from=` the
  explorer (`is_drawer`; kept in `view.drawers`): its head hides 🗂 chats and 🧠 memory, `_focus_row` shows the
  window's focus (`window/drawer.py`'s `_focus_html`) with a "use it" box (`use_focus`), the empty conversation offers
  `focus_questions(focus)` (rules by `(service, kind)`, `_QUESTIONS`, no model call; redrawn by `focus_moved()` when
  they change, `offered`), and `_ask` asks with `focus=` (`_asked_focus`, read on the loop before the work starts),
  the question showing it under the bubble (`_question_html(about=)`). Under each answer, `_targets_row` puts a button
  per place its calls point at in the window (`answer_next`'s calls through `window/drawer.py`'s `target_for`:
  `parse_call` reads a View call with `ast`, literals only, and `_lambda_target`, `_s3_target`, `_kb_target` or
  `_stepfunctions_target` maps it to the explorer's own command, `x.logs(name, search=request_id)`,
  `x.open(name, tab=)`, `x.open(path)`, `x.file(path)`, `x.execution(ref)`; `_go_to` runs it).
  `AgentView._ask_query_` writes the Logs tab's ✦ query: `prompt.py`'s `query_prompt` and `parse_query_reply`, one
  call through LangChain's `batch()` (not `invoke()`, which `rules.py` would read as Lambda's Invoke). Every window shares one conversation:
  `AgentView._windows()` (the chat's and each drawer), `_busy_window()` (one question at a time, whichever window asks;
  a window refuses while another answers) and `_tell_windows(what, ...)`, which passes `added` (an answer, also from a
  window's `_answered` to the others), `cleared`, `opened`, `renamed` and `model_changed` to each.

## Agent Lab (`agent-lab/`)

A separate project with a site of its own that tests the agent on the account as it is now: plain code reads facts from
AWS, a model writes questions from them, copies of the agent answer side by side, and the marks say how often it's
right, all drawn live on one time chart. It installs aws-analyzer like any user of it, and the dependency goes one way:
nothing in `src/`, `web/` or `docs/` may import, ship or link to the lab, and `aws-analyzer serve` doesn't know it's
there. Its look is its own too (`agent-lab/web/src/lab.css`), so `/web`'s and `/redesign`'s design rules don't apply to
it; the code style above does.

- `agent_lab/trials/` is the testing, with no web in it: `lambda_facts.py`, `s3_facts.py`, `stepfunctions_facts.py`,
  `apigateway_facts.py`, `dynamodb_facts.py` (reads the items of small tables only, and says none of their values) and
  `bedrock_kb_facts.py` (files and syncs; it never searches, since how good a result is can't be marked), on what `reading.py` shares
  (a `FactSheet`, sentences with keys, none written by a model; a part that can't be read, or is too big, becomes a
  problem and never a partial fact), `facts.py` (what they share, and `Subject`, the words a service's questions are
  asked in: 'function', 'bucket'; `parts`, the names inside a thing, a state's or an execution's, that a point may
  only copy from its facts), `questions.py` (a point whose numbers, names, paths or errors its facts don't hold is
  turned down), `marking.py` (a mark must quote the answer; `check_marker` tests the marker itself), `helper.py`
  (`agent_like`: a copy of the agent with an analyzer of its own) and `runner.py` (`TrialRunner`, telling a listener
  each `TrialEvent`; facts that move are read again before an answer resting on them is called wrong) and `diagnosis.py`
  (`diagnose`: why an answer isn't right, a `Slip` per point with its cause, from `CAUSES`, worked out by code from where
  `values.py`'s `Returned` finds each value in the tools' results; **a new cause** goes there, in `web/src/causes.ts` in the
  same order, which a test checks, and in the lab's README).
- `lab.py` holds the tests a running lab has (`TestRun`, one at a time), `events.py` writes events as JSON, `app.py` is
  the server (a long poll per batch of events, so it's live through any proxy) and `cli.py` is `agent-lab`, with `--demo`
  on `scripted_model.py`, which plays the writer, the agent and the marker and slips on purpose (what it asks is
  `<service>_topics.py`).
- **Another service** is a `<service>_facts.py` with its `Subject`, its line in `runner.py`'s `FACT_READERS`, its
  words in `lab.py`'s `SERVICES`, its topics, and its data in `demo.py` (`demo_tables.py` for DynamoDB's; a copy of
  the agent makes each analyzer anew, so fake clients stay on the toolkit: `DemoWorkflows`, `DemoApis`,
  `DemoKnowledgeBases`).
- `web/` is the page (Preact; pure side `test.ts`, `causes.ts`, `scale.ts`, `quote.ts`), built into `agent_lab/site/`, committed:
  `npm run build` there after a change, which `tests/test_site.py` checks.
- `cd agent-lab && python -m pytest` runs its tests; CI's Agent Lab job does too. `/agent-eval` is the other way to
  measure the agent: fixed questions on demo data, whose answers are known.

## The S3 explorer (`s3/explorer/`)

`navigator.py` holds the pure helpers (`parse_location`, which also takes S3 console links and object URLs,
`breadcrumbs`, `sort_entries`, `parse_filter`, `filter_entries`, `count_types`, `folder_stats`) and `S3Navigator`, the
logic layer (one `list_objects_v2` level per page, `list_rest()` up to `list_limit` entries, or everything below a
folder with `below()`, back / forward / up history, a folder cache capped by count and by `_CACHED_ENTRIES`, listing
errors in `Folder.error`, never prints). `S3Explorer` (`window.py`) is the UI, made of a mixin per pane: `_ListPane`
(`listing.py`, the list on the left), `_ReportPane` (`report.py`, the right pane), `_SelectionPane` (`selection.py`)
and `_SettingsPane` (`settings.py`), with what they share in `frame.py` (the stylesheet, `_Row`). Listing is split so
it can run off the main thread: `_request()` makes one request and changes nothing, and `_add()` adds its page to the
`Folder` (`_list()` does both, a page at a time). How the UI works:

- It's part of the s3 package and imports what it draws from there; `_s3_module()` (`x.s3`) is that package.
  Without ipywidgets, a text listing (`mode="text"` forces that).
- The right pane is a private `S3View` whose `_show` is replaced by `_capture`: its reports (`preview`, `head`,
  `document`, `download`, `link`, `summary`, `bucket_info`, `overview`) land in an `HTML` widget, with the `_Next`
  block dropped and the file's path shortened to its name. Progress bars go into an `Output` above it. `x.ui` is a
  normal `S3View` for the user's own cells.
- Still no JavaScript: every click is an ipywidgets `Button`, styled by the `<style>` in a hidden `HTML` widget
  (`.s3x` classes, overriding ipywidgets' own hover / focus shadows). A row is a full-width button under its size and
  age labels (`pointer-events:none`), so the whole row is the click target. Rows are pooled and reused.
- Icons are drawn by the CSS: each `_ICON_PATHS` line drawing becomes a `.s3x-i-<name>` mask in the text's colour, and
  the button keeps its glyph (← ✎ ⚙) as its text, hidden by the style.
- The panes' height is the style's (`.s3x-body`): the browser window's less JupyterLab's bars, at least 560px. VS Code
  gets 560px, since its `100vh` is the whole notebook's height. `height=` (pixels or CSS) goes on the box instead.
  `bedrock_chat`'s conversation (`.kbc-log`, at least 540px) and side tabs work the same way.
- Widgets can't scroll, so `_renew()` puts the list or the report in a new box, which starts at the top. The search
  box and its buttons (`_finder`) sit above that box and stay put, and so does the page bar under it (`_pages`): the
  list shows `page_size` rows from `_offset`, and « ‹ › » (`_on_page`) move it. Never more rows than a page, since
  each row is six widgets.
- Big folders: the search, the counts and the sort cover the whole folder, so `_follow()` lists the rest of the one
  the list shows, up to `nav.list_limit` entries (`deep_limit` files with Include subfolders). In a notebook
  (`_background()`: widgets and a running loop) `_list_later` does it a page at a time, like `_later`: the request on a
  worker thread (`_threads()`), and `_add` plus the redraw (`_listed`, which also refreshes the overview in place)
  on the loop, so nothing changes under a click. `_lister` is the folder being listed; moving to another folder
  stops it (`_stop_listing`), and coming back carries on from the folder's token. Without a loop (the text view,
  scripts, the tests) `_list_more` lists right away. The tests drive the background path inside `asyncio.run`, with
  `S3Navigator._request` held back by a `threading.Event`. `_ordered()` and `_stats()` keep the sorted entries and
  the counts until more is listed, so a key in the search box only filters.
- Searching: `_draw_filters` draws the search box (`_query`), All / Folders / Files (`_kind`, which stays as you move,
  like the sort) and a chip per file type (`count_types`); `_shown_entries` matches with `filter_entries` /
  `parse_filter`. A chip writes `.csv` into the search box (`_toggle_type`), so the box is the one record of a filter.
  "Include subfolders" (`_deep`) swaps the list's source (`_source()`) for `S3Navigator.below()`, a listing without
  the `/` delimiter, `deep_limit` files at a time, with the folders between derived from the keys; its rows show their
  folder under the name. Opening another folder clears the search and the subfolders; ↻ keeps them. Past what's
  listed, "Look up" (`S3Navigator.lookup`) asks S3 for names starting with the search text, and opening a file's path
  looks it up the same way when its folder is bigger than what's listed.
- Selecting: each row has a checkbox (`_Row.check`, hidden by the style until the row is pointed at or `_picked` has
  something, `s3x-picking`), and the header's ticks everything in `_visible`. `_picked` (uri -> Entry) feeds the bar
  under the list (`_draw_picks`) and the panel on the right (`_open_picks`), which shows what goes in and a name from
  s3's `_zip_layout`, made unique on disk. `_save_picks` passes files as `ObjectInfo` (no request to find them) and
  folders as uris to `download_zip`, which takes a list; it refuses a name that's taken rather than replace a file.
  Opening another folder clears the selection.
- A click within `_CLICK_GRACE` seconds after the rows changed is dropped: it was aimed at the old rows (a double
  click on a folder would otherwise open whatever took its place).
- The path box navigates on Enter only: it listens for the `submit` message the text box sends (`on_submit` is
  deprecated), so leaving the box or clicking ✕ doesn't navigate.
- Callbacks go through `_guard()`, which turns any exception into a note on the right; an exception in a widget
  callback would otherwise go to Jupyter's log, and the click would seem to do nothing.
- Quick reports (`_BACKGROUND`: preview, head) load on `_WORKERS` threads when the kernel's event loop is running
  (`_running_loop()`), so a click returns at once and the next click isn't kept waiting. `_later` awaits the worker's
  future
  on that loop and shows the report only if `_job` (bumped by every `_set_pane`) hasn't moved since; it's cached
  either way, and a job already out of date when a worker picks it up is skipped. A worker uses its own
  `S3View(progress="off")` and touches no widgets. Without a running loop (scripts, the tests) reports load inline;
  tests drive the background path inside `asyncio.run`.
- "▾ Expand all" (`_draw_expand`, beside ✕ while the report has a `_JsonTree` with something folded) opens every
  object and array with `_JsonTree.unfold("all")` and draws the report again in place; it stays on for the next JSON
  files (`_expand_all`, applied in `_set_pane`) until it's clicked again (`unfold("start")`).
- "Read all" on a PDF (`_read_pdf`) draws `_MAX_PICTURES` pages from `_first_page`, after counting the pages once per
  file version (`_page_count`); `_draw_pager` puts the buttons for the pages before and after under the report.
- "⬇ Download .zip" on a folder runs `download_zip` with `zip_max_size` / `zip_max_files`, which the ⚙ settings panel
  edits (Text widgets shown under the report's title; Enter in a box saves, like the path box), and saves where
  "⬇ Download" does: `x.downloads`, a property over `core.downloads` (`zip_folder` is its old name), which ⚙ edits too.

## The web page (`server/`)

`aws-analyzer serve` (the `[project.scripts]` entry, or `python -m aws_analyzer serve` through `__main__.py`) starts a
FastAPI app on uvicorn and prints the address to open: on SageMaker the notebook's own address with `/proxy/<port>/`
(JupyterLab's jupyter-server-proxy, behind the notebook's sign-in), worked out by `links.page_link` from the metadata
file through `sagemaker_env`'s `parse_metadata`; elsewhere `http://127.0.0.1:<port>/`. It's a terminal process of its
own, so a kernel restart doesn't stop it. It's a front end, not an analyzer (`FRONTENDS` in `rules.py`): it may import
every analyzer (lazily: `aws_analyzer.server` alone loads nothing), its modules import fastapi / starlette / uvicorn /
pydantic at the top (`SERVER_TOP_LEVEL`; fastapi and uvicorn are dependencies, and `server/__init__.py` imports none of
them, so it still imports with only boto3), its terminal command prints, and it has no View, sections or layers.

- `catalog.py` (pure): `SERVICES` (key, title, View / Analyzer prefix, icon) and what the page offers of each View,
  read from the View itself, each called by `titles.py`'s plain words (`TITLES`; a test fails on a command without one): `served_names` is `_commands` without `_CHANGES` and `NOT_SERVED` (windows, `next`,
  `data`, `help`), `view_commands` adds each one's signature, first paragraph, help() group and `Parameter`s, and
  `argument_value` turns a form box's text into the value (text stays text unless it plainly isn't: flags, numbers
  where the default is a number or None, Python literals). A new service needs a line in `SERVICES` and its icon in
  `static/icons/`, copied unchanged from `docs/images/aws/`. `opening.py`'s `RUNS_ON_OPEN` names each service's lists the page runs as soon
  they're opened (nothing typed, cheap reads; never one about a thing or one that acts): the catalog sends `runs_on_open`
  and `filter` (their `match=`), which the page leaves out of the form for a filter box over the report
  (`ui/ListFilter.tsx`, `lib/rowFilter.ts`, the address's `q=`, never sent to the command).
- `runner.py`: `ReportRunner` keeps one View per service (made from `Settings` on first use, or `views=` given, as
  the tests and demos do), and runs one command per service at a time under its lock. While a command runs, the
  View's `_show` is an instance attribute that keeps `_prepared(blocks)`; the reports are drawn with the View class's
  `_render_html` in `_theme_name()`'s theme. `run()` takes form boxes (`_form_arguments`: the leading required ones in
  order, the rest by name, empty boxes left out, a missing required one a `CantRun`); `run_call()` takes a call as
  written in a cell (a report's next step, `ui.` dropped), read by `_kit.view._parse_call` (literals only, nothing
  runs). A `Report` carries the call, the arguments as form texts (`_form_texts`), the HTML and the seconds. What
  `@_friendly_errors` doesn't turn into a note becomes one here, its traceback in the `aws_analyzer.server` log.
- `app.py`: `create_app(runner, token, cookie=)`: `GET /` (static/index.html with the token in a `<meta>`; needs
  `?token=` once, then an HttpOnly SameSite=Strict cookie named for the port), `GET /api/catalog` (each service's
  `data`: whether its View has `_DataCommands`), `POST /api/run`, and `GET /api/data/<service>/<command>?<name>=<text>`
  / `GET /api/data/<service>?call=...`: `ReportRunner.data` / `data_call` run the command through the View's
  `_read_quietly` (nothing drawn) and answer its `ReportData.to_json()` (`_kit/datasets.py`, pure: `json_value` makes
  times ISO UTC, NaN null, Decimals numbers), 400 for `CantRun`, 422 for `NoData` (a report that was only a note, or a
  service without data), and `GET /api/resources/<service>[?refresh=true]` (`resources.py`: a lister per service,
  `LISTERS`, on its View's analyzer, each `Resource` naming the command and arguments that open it; `ReportRunner.resources`
  keeps them for `NAMES_KEPT` under the service's lock; 422 for `CantList`; the catalog's `searchable`; each `Resource`
  carries `facts`, what the listing already returned, for the page's quick look), `GET /api/attention/<service>[?refresh=true]`
  (`attention.py`: `CHECKS`, the overview each service is checked with; `ReportRunner.attention` runs it like any
  command and `concerns_of` reads its blocks, `_Findings`, a "Warnings" `_Table`, Lambda's `_Todo` and S3's `_Fixes`,
  into `Concern`s worst first with the `Target`s they name, those with the same headline as one (`_grouped`: the
  sentences they share as `parts`, and a `ConcernCase` per resource with what differs and its commands); `nothing_of`
  tells an empty service, `Check.nothing`, from one whose checks passed; kept for `ATTENTION_KEPT` with its `Report`; the catalog's
  `checkable`) and `GET /api/attention` (the checks kept, `ReportRunner.checked`, nothing read);
  the API needs the token in the `X-AWS-Analyzer-Token` header (another site can't add it), and every answer has
  `SECURITY_HEADERS`, a Content-Security-Policy that runs only the server's own scripts.
- `sign_in.py`: whether the server's AWS sign-in works (`GET /api/sign-in`, asked as the page loads: `sign_in_of` calls
  STS GetCallerIdentity, once and briefly; `explain` turns what botocore or AWS refused into a `SignIn`, its state,
  headline, words and commands). Only a sure refusal stands in the way (`MISSING`, `EXPIRED`, `REFUSED`): a network or
  throttling error is `UNCHECKED`, and so is an MFA profile, which is never tried. The page then shows
  `ui/SignInGate.tsx` before every page but What's new, with `profiles_here()` (names and how each signs in, from
  `~/.aws`, never a key) to pick from: `POST /api/sign-in {profile}` tries one again or another
  (`ReportRunner.read_profile`), 409 once signed in, because every page keeps what it read. CI's Package job runs
  `.github/scripts/check_uvx.py`: `serve` and `demo` from the wheel through `uvx`, with an empty home folder.
- `region.py`: which region the server reads (`region_in_use`: `--region`, else boto3's), sent as the catalog's
  `region`. When it's empty the page shows `ui/RegionGate.tsx` in place of every page but What's new, and nothing reads
  AWS; `POST /api/region` sets it (`ReportRunner.read_region`), once: 409 when there is one, because every page keeps
  what it read. What the server may do is said by `web/src/lib/access.ts` alone (`accessOf`, `serviceAccess`), on the
  bar, Home and each service's page.
- `whats_new.py` (pure but for its route): `GET /api/whats-new?since=&count=`, CHANGELOG.md read into `Release`s
  (`read_changelog`: groups, each `Change` with its service from its emoji in `SERVICE_BY_EMOJI`, headline and points as
  `Part`s, pull requests), those newer than `since` marked `is_new`. The wheel carries the changelog as
  `server/CHANGELOG.md` (`force-include` in pyproject.toml); a checkout reads its own. A new service's changelog emoji
  goes in `SERVICE_BY_EMOJI`. The page is `web/src/ui/news/` (pure side `lib/whatsNew.ts`): `#/whats-new?since=`, and
  the bar's gift button, with a dot after an upgrade, when `__version__` is newer than the browser's `aa-version-seen`
  (nothing opens by itself).
- `watch/`: the Watch tab (`#/watch`), several things kept current at once. `watcher.py`'s `Watcher` reads on one
  thread of its own, however many pages are open: each thing's cheap look every `LOOK_SECONDS`, and every thing's
  CloudWatch metrics once a minute in shared GetMetricData requests (`planner.py`, pure), until no page has asked for
  `UNSEEN_HOURS`. `kinds.py`'s `WatchKind` is what a service gives (`find`, `metrics`, `look`, `judge`, pure, and
  `dig`, the cause, read only when something starts failing); `lambda_kind.py`, `queue_kind.py`, `machine_kind.py` (Step
  Functions: by share when it runs often, else by its newest executions), `table_kind.py` (DynamoDB: throttling, its indexes' too, and capacity) and `api_kind.py` (API Gateway: its main stage's 5xx, the cause from its access log through `APIGatewayAnalyzer.recent_causes`) are the ones there are, `counting.py` being "its next N calls worked" for any of them, and **another service is a `<service>_kind.py` with `make_kind()`, its name in `KIND_MODULES`** and nothing on
  the wall (a kind names its `pages`, which is where the Watch button shows; a page or list drawn by a component of its
  own places `WatchPageButton` / `WatchLineButton` itself). A kind imports its analyzer's package,
  never a module inside it (two threads importing at once can deadlock; a test checks). `alerts.py` (pure) says when
  one started and recovered, `waits.py` (pure) is "Tell me when…": a kind's `WaitKind`s (`begin`, refusing what's so already, and `check` after every round), told once as a `told` event and kept with the watch, `sets.py` (pure) the saved sets (`SetShelf`; opening one keeps what's waited for, `opened_wall`), `store.py` keeps the list, the sets and a week of news (`News`: the events, and whether each thing was failing) in `watches.json`, which several servers may share: change the wall only inside `Watcher._changing()`, which locks the file and takes over what another server wrote, then `_save()`; `sharing.py` lets one server per profile and region read (`SharedWall.take`, a file lock) while the others show the wall it leaves (`Watcher.shown`); `LazyWatcher.resume()` goes on watching when the server starts, and `routes.py` answers GET / POST / DELETE
  `/api/watch` and POST / DELETE `/api/watch/waits`, and saves, opens and deletes sets at `/api/watch/sets`, reading nothing from AWS itself. The page is `web/src/ui/watch/`, `web/src/watch.ts` (the wall as a
  signal, its polling and notices, `desktopNotice.ts` the browser's own while the page is hidden) and the pure `lib/watch.ts`; the wall is one clock: `story.py` (pure) moves each
  thing's minutes onto the shared hour (`Clock`), works out when its trouble began (a kind may say, `Reading.began`)
  and writes the line saying which went first, nothing when the order isn't known; `Lane.tsx` is a thing's row, with its
  marks and, unfolded, each `Number`, `Plot.tsx` shares the minute pointed at, and `WatchedLines.tsx` merges their log
  groups (a kind's `logs`, the server's region only) through CloudWatch Logs' lines read and live feed; the tab is pinned beside Home (`lib/tabs.ts`'s
  `WATCH_PLACE`). `tests/fake_watch.py` puts a failing last hour in moto for `/redesign`'s server and the figures.
- `notifications/`: the notification centre behind the bell (`GET` / `DELETE /api/notifications`, `POST` `.../read`,
  `.../command`, `.../upload`): `center.py`'s `NotificationCenter` keeps `Notification`s in one file (`kept_file.py`,
  shared with Watch's store) and what's `UnderWay` in memory; one incident is one notification, which a recovery ends.
  **Work that goes on after its page is left is an errand** (`errands.py`): give its `Job` an `errand` and set
  `job.outcome` before it finishes, and the `ErrandDesk` does the rest; a stopped one is no news. **What runs in AWS by
  itself is followed to its end** whoever started it: `follower.py`'s `Follower`, one thread, a cheap read per thing 2 s
  to 60 s apart, kept in `watches.follows.json` so a restart goes on (`started` for what a route just started,
  `POST` / `DELETE .../follow` for what the page opened). A new kind is an `Ending` in `endings.py`, its kind in
  `web/src/lib/follows.ts` (`FollowKind`, `PROMISED`), `TOLD_IN_CORNER`, and `<KeepMePosted>`
  (`ui/notifications/KeepMePosted.tsx`) on its page while it runs: with `isOpened` it's followed by itself unless the
  reader let it go or turned that off behind the bell, and `onEnded` has the page read itself again. On the page,
  `web/src/notifications.ts` holds the list, and a part that shows an errand's end itself calls `useFollowedHere(id)`, so
  it isn't told twice; `ui/notifications/` draws the bell (`Bell.tsx`, `NewsLine.tsx`, and `NimBriefing.tsx` over the pure
  `lib/briefing.ts`, all that Nim says and answers), `ui/Notices.tsx` the corner (Nim's stance and one gesture per piece of news, never a storm or a party: the pure `lib/cornerNews.ts`; `useNotices` in `ui/motion.ts` moves the cards); pure side `lib/notifications.ts`. A
  notification's `thing` (`function|orders-etl`) is what `agentLook` opens the agent on.
- `visits/`: what changed in a service since the last visit to it. Every attention check (`runner.py`'s
  `_since_last_visit`, no AWS read of its own) is kept as a `Look` (`looks.py`, pure: `problem_key` is a finding without
  its amounts, ages and asides, so a problem is the same one tomorrow; the cost card) in the explorers' history file
  (`memory.py`, kind `service`, by profile and region, looks within an hour being one visit), and `changes.py`'s
  `compare_looks` answers with a `SinceThen` (`Attention.since`): broke, worse, costs more, eased, cleared, costs less. A
  problem missing from a check that couldn't read everything hasn't cleared (`settled` keeps it). A finding's headline
  must therefore name its thing and differ from the next finding by more than a number.
- `lambda_list.py`: Lambda's function list, which is all Lambda has besides a function's page (`isWholeService`: `#/lambda_functions` opens it, the side is the rail alone; `#/lambda_functions/list` with a `region=`, `web/src/ui/lambda/FunctionList.tsx`, pure side `web/src/lib/functionList.ts`; the address is `list` because the View has a `functions` command): `GET /api/lambda_functions/functions?region=&step=list|numbers|extras`, the explorer's three steps (`overview(metrics=False, details=False)`, `overview_numbers()`, `overview_extras()`), each answering the whole `FunctionList` as far as it's read; `FunctionLister` keeps each region's `Overview` for `LIST_KEPT` and its steps done, a later step asked first making the earlier ones. Each `ListedFunction` comes from `lambda_functions/analysis/listing.py` (pure, shared with the explorer's Functions tab: `function_tone`, `leading_warning`, `trend_days`, `problem_rank`) and `function_findings`; the page reads the steps in turn (a tracker of them, skeleton rows until the first answers, the region's last list from localStorage, `aa-fl:<region>`, shown meanwhile) and filters, sorts and opens the panel itself. `overview()` reads a region's functions and `_region_sections` at once (`_scan_region`), and `overview_numbers()` its regions and GetMetricData batches side by side. Its *Running now* button opens `ui/LiveActivity.tsx` (the `activity` feed, the server's own region only).
- `lambda_pages.py`: a Lambda function's page as data, not a drawn report (`/web`'s Phase 5, Lambda's page): routes
  in `app.py`'s `_add_lambda_routes`, which import it on first use (`_lambda_pages`), so `aws_analyzer.server.app`
  still loads no analyzer. `GET /api/lambda_functions/functions/<name>` is `FunctionPage` (from `describe()` and the
  pure analysis `function_info()` draws: runtime status, `wiring` (`lambda_functions/analysis/wiring.py`'s
  `function_wiring`, shared with the notebook's `_Wiring` diagram: a `WireNode` per caller and destination, a caller
  whose `ConnectionLimit` clashes marked 'bad' with why and the fix, sent with `why_parts` / `fix_parts`), `marks`
  (`analysis/health.py`'s `health_marks`, what function_info()'s cards are toned by), `connection_limits`, CloudWatch's numbers,
  `function_monthly_cost`, findings worst first as `_finding_json`'s parts), `.../errors` `ErrorsPage` (`errors()`;
  `cause_cases`, pure in `lambda_functions/analysis/causes.py` and shared with the notebook's cause cards, each cause
  with every line's time, its state, advice as `_prose_parts`, `failing_frame` and `cause_search`; `chart_columns`
  with its lanes in the causes' order; the verdict, fates, the findings that aren't a cause's own, published versions
  for the deploys) and `.../source?file=&line=&around=`
  `SourcePage` (`code(file=)`), each `?region=`, read on `ReportRunner.core()`, its
  dataclass answered by `page_json` (`json_value`: times ISO UTC). `Function.raw` and the package link never go out.
  What Nim answers when asked is `answers` on both pages and `GET .../why?since=7d` (`why_page`, the error logs read only
  when it's asked): `lambda_functions/analysis/answers.py`, pure (`why_answer` from the causes, `callers_answer` and
  `fates_answer` for whether it's serious; None is a question the page doesn't offer), as `page_parts.py`'s `PageAnswer`s.
  `_page_answer` says each problem in words: `PageProblem` (a file with no text, a secrets file) 404, a
  function that isn't there 404, `ValueError` 400, another AWS refusal 502. `tests/test_server_lambda_pages.py` runs
  them on `test_lambda_functions`' seeded moto functions.
- `log_ask.py`, `run_limits.py`: the Logs tab's *Ask in words* and its limit. `POST /api/lambda_functions/ask-logs`
  (route in `log_ask_routes.py`) has the agent's model turn a request into a search in one call (`agent/log_search.py`:
  `log_search_prompt`, `parse_log_search`; one more try when `search_problem` finds the search doesn't read), and reads
  nothing from AWS. The model gets the request, the runs' field names and run times, never a log line. The runs read takes
  `search=` (words, or a query), `where=` (a query beside the words) and `lines=` (`LINE_LIMITS`), and answers `more` when it
  fell short of the window (`more_json`: how far back it got, the limit that would do) and `kept` when the log group's
  retention is what's short; the page asks before it reads more. Drawn by `ui/lambda/AskLogs.tsx` and `ui/RunsTab.tsx`, pure
  side `lib/logAsk.ts`; `tests/fake_log_search.py` plays the model for the demo and the tests.
- `lambda_performance.py`: a function's runs as data for its Performance and Cost tabs (`GET
  /api/lambda_functions/functions/<name>/performance?since=24h`, route in `app.py`, imported on first use):
  `PerformancePage` from `performance(compare=True)` and the pure analysis its report draws (`run_stats`,
  `performance_verdict`, `run_time_bins`, `cold_vs_warm`, `memory_by_container`, `memory_to_try`,
  `performance_findings`), each run a `PageRun`, and `CostBasis` (the GB-second and request prices for its
  architecture, how the window scales to a month, Lambda's memory sizes, `MEMORY_PER_VCPU`, the CLI options, whose
  prices), from which the page works the what-if out itself. The function page also sends `cost_workings` and
  `prices`.
- `lambda_code.py`: a function's Code tab (routes in `app.py`'s `_add_code_routes`, imported on first use): `GET
  /api/lambda_functions/functions/<name>/code?file=` (`CodePage`: every file with its kind, 'own', 'library', 'secret'
  or 'other', from `analysis/source.py`'s `file_kinds`; the handler's file; one file's text from `code(file=)`, a
  secrets file's never; `package_findings` and `package_marks`, what the cards are toned by, shared with the `code`
  report), `.../code/search?q=&regex=&match_case=&files=` (`SearchPage`, `search_code()`), `.../code/symbol?symbol=`
  (`SymbolPage`, `find_symbol()`) and `.../code/marks` (`MarksPage`: `code_map()` through
  `lambda_functions/analysis/codemap/marks.py`'s pure `line_marks`, a `LineMark` per AWS call and per line a finding is
  about, in a sentence). The package is downloaded once and kept by the analyzer. The page is
  `web/src/ui/lambda/CodeTab.tsx` (with `CodeFiles.tsx`, the tree and search, `CodeSymbol.tsx`, `CodeParts.tsx`, the
  status line and wrap, and `codeLinks.ts`, the addresses; pure side `lib/codeTree.ts` and `lib/codeEditor.ts`: Go to's
  `readGoTo` / `findFiles`, the tabs, the marks per file), each file in a read-only viewer (`CodeView.tsx` over
  `code/editor.ts`, imported when a file is first shown, each language's support with its own `import()`; Lezer's
  `tok-*` classes; the marks a gutter of their own and a note under a line, drawn with `textContent`; Ctrl or Cmd click
  or F12 on a name opens symbol=). Open in editor, or Ctrl P, is `CodeEditor.tsx`, the files full window (editor=1):
  tabs, a second file beside the first (beside=), an outline (`code/outline.ts`, from the syntax tree), Go to, Esc
  closing Go to, then what the agent has open, then the name, then the editor. file=, line=, q=, symbol=, editor= and
  beside= are in the address. **The code editor is one place for anything readable** (pure side
  `lib/codeWorkspace.ts`): `#/editor` (`CodeEditorPage.tsx`, where `CodeEditor`'s `name` is '' and the bar is only its
  row of tabs, `Bar`'s `isSlim`), in a tab pinned beside Watch (`lib/tabs.ts`'s `EDITOR_PLACE`; `Tabs.editor` keeps its
  address, `ui/editor/EditorTab.tsx` draws it). It opens functions, state machines (`@machine:<name>`) and buckets
  (`@s3:<bucket>`, showing only the files opened): `lib/editorThings.ts` (pure) names them and gives each as the page a
  package is (`CodePage`), so the tree, tabs, Go to and search are the same for all. **Another kind** is a mark there,
  its read in `ui/lambda/useEditorPanes.ts` and its lines in `ui/editor/foundThings.tsx` (what Ctrl O finds). A
  definition is `server/sfn_definition.py`'s `GET /api/stepfunctions/definition/<machine>` (one DescribeStateMachine, with
  the lines that run a function), an S3 file its first 1 MB read by the browser (`ui/editor/useS3Texts.ts`); both are
  drawn by `ui/editor/PlainFile.tsx`, without the agent, and searched in the page (`searchTexts`). `state.ts`'s
  `openInCodeEditor` is the one way to add to it: a function's page has one open, and a second thing, through
  `codeLinks.ts`'s `go`, moves both there. with= lists what's open, and fn=, besidefn= and symbolfn= say whose file is in
  front, whose is beside and whose name is looked up, each left out for the page's own; a tab is `<thing>/<path>`.
  `CodeSide.tsx` is the trees and the search over all of them, and `CodePalette.tsx` the one box for files (Ctrl P),
  things to open (Ctrl O, `+`) and commands (Ctrl Shift P, `>`): a new thing the editor does is a line in
  `CodeEditor.tsx`'s `commands`. The pane last clicked is what the outline, Find, the status line and the chat are about, and
  each function side by side has a conversation of its own. Its themes are `lib/editorTheme.ts`'s `EDITOR_THEMES`, the
  page's colour variables set on the editor's element (`EditorTheme.tsx`'s `themed()`; `lib/codeLook.ts`, kept as
  `aa-code-look`), so colour everything in it through those. **Its frame is VS Code's**, so change it
  towards VS Code, never away: `ui/editor/`'s `TitleBar`, `ActivityBar`, `FileTabs`, `Breadcrumbs`, `Outline` and `EditorStatus`, drawn
  with codicons (`codicons.tsx`, `react-icons/vsc`), not Lucide, and in its Light or Dark Modern colours until the reader picks
  a theme (`VS_CODE_KEY`). A code file's icon is `<LanguageIcon path>` everywhere: another language is a line in the pure
  `lib/codeFiles.ts` and its drawing in `languageDrawings.ts`, which loads on its own. **The full-window editor is Monaco, everything else
  CodeMirror**: both are a `Viewer` (`code/editor.ts`), and `CodeView` imports Monaco only for an `assist` that
  `isEditor`, so nothing outside the editor loads its megabyte (a page test checks). In `code/monaco/`, `core.ts` is the
  parts of Monaco used (none of its languages; its own chunk, `vite.config.ts`), `language.ts` a file's colours, symbols
  and hover from Lezer (`code/parsed.ts`, pure, a file and its tree), `colours.ts` the page's colours read from the
  stylesheet as a Monaco theme (so a new `.tok-*` class needs its line in `TOKENS`), `parts.ts` what's laid between and
  beside lines, `monaco.css` its look and `viewer.ts` the `Viewer`. Ctrl F is Monaco's find there and `code/find.tsx`, a
  box over the code, in CodeMirror; the map of the file is Monaco's minimap, off until the reader turns it on
  (`codeLook`'s `hasMap`). **Format** lays JSON out (`ui/editor/FormattedFile.tsx`, pure side `lib/formatJson.ts`, which moves
  the text and never parses a number; `Formatted.cameFrom` maps its lines to the file's, so a line goes to the address or
  the agent only as the file's). **The agent is in the editor** (`ui/lambda/ask/`, pure side `lib/codeAsk.ts`):
  `useCodeAsk.ts` holds the lines selected, where the chat is, the question shown, the change shown and one
  conversation, the same session as the Ask drawer (which `App.tsx` leaves out while editor=1). The chat has three
  places (`lib/codeChat.ts`, kept as `aa-code-chat`): `AskPanel.tsx` beside the code, `AskTab.tsx` a tab of the editor
  or all of it, and `CodeNotes.tsx`, the answer in the code, a note under each point's line; `ChatTools.tsx` moves it.
  All three draw the parts of `QuietAnswer.tsx`, cut from the answer's markdown by the pure `lib/answerShape.ts`
  (headline, a point per line, sections; an answer of another shape stays markdown), and `CodeToolkit`'s
  instructions ask the model for that shape, so change them together. `AssistedFile.tsx` draws the toolbar, the notes
  and `ChangeBar` with `createPortal` into elements that `code/monaco/parts.ts` places in the code, and
  `useSelectionAsk.tsx` is
  the Code tab's toolbar, which opens the editor. A viewer lets lines be asked about only with `assist` in
  its handlers, so Step Functions' Definition tab stays plain. A question sent with a `lines` part (`etl.py:20-22`) in its focus is what ties an answer
  to its lines, and gives the agent its Code toolkit. An `@` in its question boxes picks files of the package
  (`Composer`'s `files`, `ui/agent/MentionMenu.tsx`, pure side `lib/mentions.ts`), which go as `mentioned_file` parts.
- `lambda_changes.py`: a function's Changes tab (route in `app.py`'s `_add_code_routes`, imported on first use): `GET
  /api/lambda_functions/functions/<name>/changes?old=&new=` (`ChangesPage`: `diff()`, by default `$LATEST` against the
  newest version with different code), over the pure `lambda_functions/analysis/version_changes.py` (`changes_verdict`,
  what fails runs by itself first; `changes_passing`, `version_stops`, `telling_file`). The page is
  `web/src/ui/lambda/ChangesTab.tsx`, loaded with import() by `LazyChangesTab.tsx`, with `DiffView.tsx`, a file's unified
  diff with each side coloured on its own (pure side `lib/changes.ts`); old=, new= and file= are in the address.
- `lambda_invoke.py`, `invoke_calls.py`: a function's Invoke tab, where many calls run side by side (routes in
  `invoke_routes.py`, imported on first use): `GET /api/lambda_functions/functions/<name>/invoke/setup` (`InvokeSetup`:
  what it can run, `$LATEST`, aliases and versions, and the events to start from,
  `lambda_functions/analysis/invoke_story.py`'s `starting_events`: the ones its runs logged, ones shaped like its
  triggers, the samples), `POST .../invoke` (queues a call, 400 for an event that can't be sent, 409 when `WAITING_MOST`
  wait), `GET .../invoke/calls?board=&after=` (what changed on the function's board since the page last looked) and
  `DELETE .../calls[/<number>]` (forgets the ones over; takes back one still waiting). `LambdaCalls` keeps a
  `FunctionCalls` per function in memory, sends `CALLS_AT_ONCE` at a time on threads of its own (through
  `_invoke_function`, the one Invoke `rules.py` allows), each also a `Job` with its errand. One thread per function
  follows its log for them all (`follow_log`, the lines feed): Lambda names a call's run only in its answer, so
  `match_runs` (pure) guesses by start time until then, which the page says, and after it the log's own lines, with
  their times, replace the answer's tail (`SETTLES_WITHIN`). An answered call is an `InvokePage` (`invoke_verdict`,
  `invoke_passing`, `invoke_command`, the run as `run_json`). The page is `web/src/ui/lambda/InvokeTab.tsx` over
  `ui/lambda/invoke/`: `Inputs.tsx` (named events in tabs, kept per function, pure side `lib/invokeInputs.ts`),
  `Monitor.tsx` (a row per call on one clock, one call's log or all of them as one stream, pure side
  `lib/invokeCalls.ts`), `useCalls.ts` and `CallDetails.tsx` (the picked call, pure side `lib/invoke.ts`); demo.py's
  Invoke writes its lines to moto's logs, and with `AWS_ANALYZER_DEMO_INVOKE_SECONDS` (redesign's serve.py) takes that
  long.
- `lambda_run.py`: one Lambda run's page (`#/lambda_functions/@run/<request id>?function=<name>&at=<when>&region=`,
  `web/src/ui/lambda/run/`, loaded with import() on first open, pure side `lib/runPage.ts`), routes in `run_routes.py`,
  imported on first use: `GET /api/lambda_functions/functions/<name>/runs/<request id>` (`RunPage`: the run whole, its
  verdict, `time_parts`), then `.../story` (`RunSidePage`: the caller, the stops, the code's lines, what to do) and
  `.../compare` (`RunsAround`, the day around it), read side by side. The reads are `lambda_functions/run_reads.py`'s
  `_RunReads` mixin; the rest is pure, in `lambda_functions/analysis/`: `run_path.py` (which lines of a Python function
  ran, from the line it stopped on: `RAN`, `MAYBE`, `STOPPED`, `NOT_REACHED`, never `RAN` for a line a caught error or
  an early return could have skipped), `run_story.py` (`failing_spot`, `likely_caller`, `what_happens_next`,
  `run_verdict`), `run_code.py` and `run_compare.py` (`compare_run`: fields the runs like it share and the good ones
  don't, the nearest good run). Lambda records neither the caller nor the calls made, so every sentence says what it was
  worked out from. A retry keeps its request ID, so `at=` picks the try.
- `messaging_pages.py`: SQS, SNS and EventBridge's page as data (`#/messaging/overview`, and `queues`, `topics`,
  `rules`, `dead_letters` as pages per tab, `ui/pages.ts`, which take the place of the commands of those names;
  `web/src/ui/messaging/`, pure side `lib/messagingPage.ts`), route in `messaging_routes.py`, imported on first use: `GET
  /api/messaging/overview?days=&refresh=` (`MessagingPage`, kept for `OVERVIEW_KEPT`: `overview()` once, then the
  pure `messaging/analysis/region.py`'s `region_verdict`, `passing_checks` and `region_map`, boxes in three columns
  (sends, lands in, reads it or catches its failures) each with the command that opens it and wires toned bad when a
  policy or key keeps the sender out; the strip's numbers, the senders kept out with `access_fixes`' commands, the
  dead-letter queues with how long their oldest has left, what waits, the cost, and the Queues, Topics and Rules tabs'
  lines from `analysis/listing.py`'s `listings`, each tab with its verdict, how each thing stands said by
  `analysis/standing.py`). A queue's, topic's or rule's own page (`#/messaging/@queue/<name>`, `@topic`, `@rule/<bus>/<name>`,
  or `@any/<name>` for a name alone, which moves to its kind's address) is `messaging_things.py`'s `GET
  /api/messaging/thing?kind=&name=&days=&refresh=` (`ThingPage`, from the same read kept): `analysis/story.py`'s
  `queue_story` / `topic_story` / `rule_story` (verdict, strip, settings in words, what's on either side, its days) and
  `region.py`'s `thing_map`, the part of the map about it. A queue's page also follows it live
  (`ui/messaging/LiveQueue.tsx`, pure side `lib/liveQueue.ts`): the feed `messaging/queue` is `server/queue_live.py`'s
  `QueueWatch` (its counts and its dead-letter queue's every look; its readers and oldest message once a minute), its
  sentence the pure `analysis/live.py`'s `live_story` (`rate_per_minute`, a median, so a batch that lands isn't
  growth). It's all messaging has here (`isWholeService`): every command
  is in `DONE_BY_PAGES`, and an old command address or a report's call opens its place (`messagingPlaceOfCommand`,
  `messagingPlaceOfCall`). A new command needs a place there. With it every service is whole, so `ServicePage.tsx` and
  the side's command menu are only what a service without pages of its own starts on (`test_web_page.py`'s
  `plain_service`).
- `kb_pages.py`: a Bedrock knowledge base's page as data (`#/bedrock_kb/@kb/<name>`, `web/src/ui/kb/`, pure side
  `lib/kbPages.ts`), routes in `kb_routes.py`, which imports it on first use: `GET /api/bedrock_kb/kbs/<kb>/files`
  (`FilesPage`: `file_inventory()` beside `describe()`, each file a `PageFile` problems first, `StateCount`s,
  `inventory_findings`, a `SyncStep` per data source, those `sync_needed` names first; `?refresh=true`), `.../file?uri=`
  (`FilePage`: `file_steps`, `document_chunks()` as `PageChunk`s with tokens, overlap and span, `metadata_file()`,
  `file_findings`; an unchecked file looked up with `document_status()`) and `.../probe?uri=&question=` (`ProbePage`,
  `probe_file()`) and `.../overview` (`kb_overview.py`'s `OverviewPage`: `bedrock_kb/analysis/overview.py`'s
  `overview_verdict`, `tally_files` and `passing_checks`, a `Square` per file up to `SQUARES_MOST`, the syncs of the
  last `SYNC_DAYS`, how it's built and the cost; drawn by `ui/kb/OverviewTab.tsx` on the parts both Overviews share,
  `ui/overview/Parts.tsx`). `KbPages` keeps each knowledge base's settings and files for `INVENTORY_KEPT`. Its Files and Syncs tabs open with
  a verdict too (`FilesPage.verdict`; `kb_syncs.py`'s `.../syncs`, `SyncsPage`, over the pure
  `bedrock_kb/analysis/syncs.py`: `syncs_verdict`, `sync_outcome`, `sync_totals`), and no tab draws a report. Both start a sync too
  (`ui/kb/SyncPanel.tsx`): `kb_sync_start.py`'s `SyncDesk`, `POST .../kbs/<kb>/sync` (one StartIngestionJob per click, 409
  while one runs) and `GET` of the same path, which the page asks until it's done (`SyncLook`), over `syncs.py`'s
  `sync_plan` (what the next sync would do), `files_handled` and `sync_story`; `kbPageForAction` sends `file()`, `files()`,
  `search_file()`, `syncs()` and `kb_info()` calls to their place on the page. `page_parts.py` holds what the pages
  share (`PageFinding`, `page_findings`, `page_json`). Knowledge bases are in the search (`resources.py`'s
  `bedrock_kb_resources`, ListKnowledgeBases without describing each).
  No Bedrock report sends HTML: every Bedrock block has a JSON drawing (`_Answer` as `_bedrock/markdown.py`'s
  `_markdown_tree`, a `_MarkdownTree` over the same parser so citations land where the notebook puts them; `_Passage`,
  `_Chunks` (`_chunk_json`, the overlap split with `_raw_offset`), `_Steps`, `_Link`, `_Json`, `_Code` as
  `_kit/highlight.py`'s coloured tokens, `_Turn` / `_Results` as one `exchange`; the question's words as
  `_bedrock/words.py`'s `_highlight_parts`), a link in a table comes through `@_draws(kind, "cell-json")` as
  `{text, link}`, and `web/src/blocks/Bedrock.tsx` / `Markdown.tsx` draw them (`bedrockTypes.ts`, pure side
  `bedrockParts.ts`: `safeHref` opens only http(s) and mailto); `tests/test_bedrock_blocks_json.py` fails on any
  Bedrock report that sends HTML.
- `kb_connections.py`: what a knowledge base is connected to (`KbConnections` over `KbPages`, routes in `kb_routes.py`):
  `GET .../kbs/<kb>/connections` (`ConnectionsPage`, the map, read first), `.../connections/checks` (`ConnectionChecks`,
  slower: the index as `opensearch`'s analyzer reads it, and the role's IAM policies through
  `iam:SimulatePrincipalPolicy`; its `news` is put on the map's things by key), `.../trace?uri=` (`TracePage`, one file
  followed into the index) and `GET /api/bedrock_kb/connections` (`RegionConnections`). The map is pure, in
  `bedrock_kb/analysis/`: `connections` (`ConnectionNode`s in lanes, `ConnectionWire`s, `is_inside` for a part of a
  thing, and `Opening`s, which `web/src/lib/connections.ts` turns into addresses), `region_connections`, `store_place`
  (each vector store's place, index and fields; a new kind of store goes there), `role` and `trace`; the agents are
  `analyzer/connecting.py`'s. Drawn by `ui/kb/ConnectionsTab.tsx`, `RegionConnections.tsx` and `FileTrace.tsx` (loaded
  on first open by `LazyConnections.tsx`) on `ui/connections/` (`Canvas.tsx`, the map, its wires and what lights up).
- `kb_list.py`: the knowledge base list (`#/bedrock_kb/kbs`, `web/src/ui/kb/KbList.tsx`, loaded with import() on first
  open by `LazyKbList.tsx`, pure side `web/src/lib/kbList.ts`; the page takes the place of the `kbs()` report,
  `DONE_BY_PAGES`), the state machine list its model: route in `kb_routes.py`, `GET
  /api/bedrock_kb/kbs?step=list|details&refresh=`, two steps (ListKnowledgeBases, then every one described side by side,
  `list_knowledge_bases()`), each answering the whole `KbListing` as far as it's read; `KbLister` keeps it for
  `LIST_KEPT`. Each `ListedKb` comes from the pure `bedrock_kb/analysis/listing.py` (`kb_status`, `leading_warning`,
  `problem_rank`) and `kb_findings`; its counts are the last syncs', no file is listed. Its panel's Analyze reads the
  knowledge base's `.../overview`, and the page keeps its last list under `aa-kl:default`. Bedrock has pages
  only (`isWholeService` in `ui/pages.ts`): `#/bedrock_kb` opens this one, the side is the rail alone
  (`wholePageOf`), and every command is in `DONE_BY_PAGES`, done by the knowledge base's page: its Search tab
  (`ui/kb/SearchTab.tsx`, pure side `lib/kbSearch.ts`) is `search()`, `compare()` and `evaluate()` as data
  (`kb_search.py`'s `.../search?question=`, `.../compare?question=` and `.../check?cases=[[question, file], ...]`, each
  with a verdict from the pure `bedrock_kb/analysis/search_story.py`; drawn by `ui/kb/SearchResults.tsx`), and its Chat tab
  `ask()`: the Chat page itself (`ui/chat/ChatPage.tsx` with `pinnedKb`, under the page's tabs: no knowledge base
  picker, and only this one's earlier chats; `question=` fills the box, not sent).
  `kbPageForAction` sends a report's call to its place. A new command needs a place there.
- `os_list.py`, `os_pages.py`, `os_documents.py`, `os_search.py`: OpenSearch's list and a domain's or collection's page as
  data (`#/opensearch/stores` and `#/opensearch/@store/<name>`, `web/src/ui/opensearch/`, loaded with import() on first
  open, pure side `lib/storeList.ts` and `lib/storePage.ts`), routes in `os_routes.py`, imported on first use. The store
  is a query parameter (`store=`), because it may be an address (`https://localhost:9200`). `GET
  /api/opensearch/stores?step=list|details&refresh=` (`StoreLister`, the knowledge base list its model: the names, then
  settings and `ServerlessCapacity`), `/store` (`StorePages`, kept a while: the indexes read once) and `/index`,
  `/documents?where=` (a sample and how each vector looks), `/document?id=` and `/search?question=` or `like=`. What they
  say is pure, in `opensearch/analysis/`: `listing`, `capacity`, `overview` (`store_verdict`, `index_verdict`),
  `documents` (`document_states`, `sample_verdict`, `search_verdict`), `filter_text` (`parse_where`, the filter box's
  language), `code` (`query_python`: a search as a whole opensearch-py script, its client from `client_setup`), `refusals` (a refused request in words, shared with the View) and `words` (labels the View shares). A
  question with no `usual_model` (`prices.py`) isn't sent until its model is picked (`whyNoQuestion`). It's all
  OpenSearch has here (`isWholeService`): every command is in `DONE_BY_PAGES`, and an old command address moves to its
  page (`App.tsx`'s `Moved`). A new command needs a place there.
- `athena_pages.py`, `athena_details.py`: Athena and the Glue Data Catalog's page as data (`#/athena/overview`, `queries`,
  `costs`, `failures`, `tables`, `crawlers` and `price` as pages per tab, and a table's own at
  `#/athena/@glue_table/<database.table>`; `web/src/ui/athena/`, loaded with import() on first open, pure side
  `lib/athenaPage.ts` and `lib/sql.ts`, which colours SQL), routes in `athena_routes.py`, imported on first use. `GET
  /api/athena/overview?since=&until=&refresh=` (`AthenaPages`, kept for `OVERVIEW_KEPT`) reads the region once for every
  tab, each opening with its own verdict (`AthenaPage.verdicts`); `/query/<id>`, `/tables/<name>` and `POST /plan`
  (`plan_page`: what a query would read and cost, never run). What they say is pure, in `athena/analysis/`: `listing`
  (how each table and crawler stands), `region` (`region_verdict`, `tab_verdicts`, `failure_causes`, `cheaper_steps`),
  `table_story` and `cost`'s `cost_days`. It's all Athena has here (`isWholeService`): every command is in
  `DONE_BY_PAGES`, and an old command address moves to its page. A new command needs a place there.
- `sagemaker_pages.py`: SageMaker's page as data (`#/sagemaker_env/machine`, `disk`, `envs`, `running`, `training`,
  `endpoints`, `pipelines` and `access` as pages per tab, and a training job's own at
  `#/sagemaker_env/@training_job/<name>`; `web/src/ui/sagemaker/`, loaded with import() on first open, pure side
  `lib/sagemakerPage.ts`), routes in `sagemaker_routes.py`, imported on first use: `GET /api/sagemaker_env/<tab>` with
  `path=`, `since=` or `days=`, and `notebook?name=`, `job?name=` and `run?pipeline=&run=`, each `refresh=`. What they
  say is pure, a module per tab in `sagemaker_env/analysis/` (`disk_story`, `env_story`, `billing_story`,
  `training_story`, `endpoint_story`, `pipeline_story`, `access_story`, each with a `TabVerdict`; `settings` is shared
  with the notebook's `instance()`). *This machine* is `machine_pages.py`'s. It's all SageMaker has here
  (`isWholeService`): every command is in `DONE_BY_PAGES`, and an old command address moves to its page. A new command
  needs a place there.
- `vpc_pages.py`: a VPC's page as data (`#/vpc/@vpc/<name>`, `web/src/ui/vpc/`, pure side `lib/vpcPage.ts`), route in
  `vpc_routes.py`, imported on first use: `GET /api/vpc/vpcs/<vpc>?days=&refresh=` (`VpcPage`, kept for `PAGE_KEPT`:
  `VPCAnalyzer.read()` once, then the pure `vpc/analysis/overview.py`'s `vpc_overview`: the verdict, the strip's
  numbers, `vpc_map` (each zone's subnets with what runs there, its way out, what that means and the fix, and the ways
  out: NAT and internet gateways, endpoints, a missing S3 endpoint), findings, passing checks, NAT GB a day, the cost
  and the Subnets, Routes, Security groups, Endpoints and Inside tabs as report blocks). `ui/vpc/VpcMap.tsx` draws the
  map as HTML cards with an SVG of wires measured from them. It's all VPC has here besides its list
  (`isWholeService`): every command is in `DONE_BY_PAGES`, and an old command address or a report's call opens its tab
  (`vpcPlaceOfCommand`, `vpcPlaceOfCall`). A new command needs a place there. VPCs are in the search (`resources.py`'s
  `vpc_resources`) and checked (`attention.py`'s `vpcs`).
- `logs_pages.py`: CloudWatch Logs' pages, every log group's lines in one list (`#/cloudwatch_logs/lines`, `request`
  and `groups`, `web/src/ui/logs/`, loaded with import() on first open, pure side `lib/logsPage.ts`, `lib/logsStory.ts`
  and `lib/logsTrace.ts`), routes in `logs_routes.py`,
  imported on first use. Its core, `src/aws_analyzer/cloudwatch_logs/`, is the first service with no notebook UI: no
  View (`PAGES_ONLY` in `rules.py`), and `Service(pages_only=True)` in the catalog, whose `PagesOnlyView` only holds its
  analyzer. `GET /api/cloudwatch_logs/lines?since=&until=&q=&errors=&kind=&groups=` (`LinesPage`: the groups named, or
  the `SEARCHED_MOST` busiest by a week of `IncomingLogEvents`), `.../groups?step=list|activity&refresh=` (`GroupsPage`,
  kept for `GROUPS_KEPT`), `.../around?group=&stream=&at=`, `.../earlier` (`EarlierPage`: each problem's count over as
  much time before the window, read after the page is drawn, which is what makes one *New*) and `.../trace?id=&at=&group=`
  (`logs_trace.py`'s `TracePage`: the lines naming an ID, then the IDs those name, `HOPS` times, and each Lambda run whole); Live is `feeds.py`'s `cloudwatch_logs/lines`.
  `CloudWatchLogsAnalyzer.read_lines` reads each group with `FilterLogEvents`, back from the end in slices sized by the
  group's pace, within a budget of requests and a deadline; a read cut short says so (`GroupRead.cut_short`,
  `covered_from`), and with `every_error=True` its older errors are read on their own (`older_errors`, `has_every_error`),
  so the errors are counted whole. `analysis/` is pure: `search` (`parse_line_query`: words, "phrases", `-word`, OR and
  `FieldTerm`s, `status:504`, `duration>1000`; the longest word
  of each side sent as an any-case regular expression, since CloudWatch's patterns are case-sensitive, and every line
  checked again here), `lines` (`read_line`: level, body, fields, request; `signature_of`, two lines of one problem),
  `story` (buckets, `line_kinds`, the problems among them, `kind_state`, `lines_verdict`), `facets` (`line_facets`: the
  JSON fields worth filtering by, the values the errors share first), `trace` (`trace_of`: a request's stops, its longest
  silence and verdict) and `groups` (`busiest_groups`, costs, `group_findings`). It never starts
  a Logs Insights query or Live Tail, which cost money. `tests/fake_logs.py`'s `seed(now)` makes acme's groups in moto;
  demo.py's `seed_cloudwatch_logs()` uses it.
- `ecs_list.py`, `ecs_pages.py`: Amazon ECS, pages only like CloudWatch Logs (`#/ecs/services` and
  `#/ecs/@service/<cluster>/<name>`, `web/src/ui/ecs/`, loaded with import() on first open, pure side `lib/ecsList.ts`
  and `lib/ecs.ts`), routes in `ecs_routes.py`, imported on first use: `GET /api/ecs/services?step=list|usage&refresh=`
  (`ServiceLister`, the VPC list its model, kept for `LIST_KEPT`), `/service?ref=<cluster>/<name>&days=` (`ServicePage`,
  kept for `PAGE_KEPT`) and `/task-log?cluster=&task=&container=` (read only when a task is opened). Its core is
  `src/aws_analyzer/ecs/` (no View: `PAGES_ONLY`); `analysis/` is pure: `stops` (`explain_stop`: a stopped task's code,
  exit codes and words into a `Stop`, a routine one not a failure), `events` (what ECS writes about a service),
  `findings`, `cost` (`service_cost` at Fargate's prices, none for EC2; `smaller_size`), `listing` (`service_status`,
  `problem_rank`) and `overview` (`service_overview`, which a line in the list and the page both draw). ECS keeps a
  stopped task about an hour and 100 events, which the pages say. A task's lines get their badges' levels from
  `server/log_lines.py` (`written_line`, over `cloudwatch_logs`' `read_line`), as a Glue run's do, drawn by
  `ui/WrittenLines.tsx`. `tests/fake_ecs.py`'s `acme()` is the scene, for the tests, demo.py's `seed_ecs()` and
  `/redesign`'s server.
- `glue_list.py`, `glue_pages.py`: Glue jobs, pages only like ECS (`#/glue/jobs`, `#/glue/@job/<name>` and
  `#/glue/@job_run/<run id>?job=<name>`, `web/src/ui/glue/`, loaded with import() on first open by `LazyGlue.tsx`, pure
  side `lib/glueList.ts` and `lib/glue.ts`), routes in `glue_routes.py`, imported on first use: `GET
  /api/glue/jobs?step=list|runs&refresh=` (`JobLister`, kept for `LIST_KEPT`), `/job?name=&since=&until=&refresh=`
  (`JobPage`, kept for `PAGE_KEPT`), `/run?job=&run=` and `/run-log?job=&run=&stream=`; what they share is
  `glue_parts.py`. Its core is `src/aws_analyzer/glue/` (no View: `PAGES_ONLY`); `analysis/` is pure: `failures`
  (`explain_failure` over `KNOWN_FAILURES`; `failure_causes`), `versions` (each Glue version's end of support), `history`
  (`failing_streak`, `last_good`, `what_changed`, `slowdown`, `worker_use`), `cost` (a run costs only its share of the
  window), `findings`, `listing` (`job_status`, `problem_rank`), `overview` and `run_story` (one run's verdict;
  `telling_lines`, the traceback in its log). An argument's value is kept only when it's one of Glue's own settings
  (`SHOWN_ARGUMENTS`), else just its name. `tests/fake_glue.py`'s `acme()` is the scene, for the tests, demo.py's
  `seed_glue()` and `aws-analyzer demo`.
- `redshift_list.py`, `redshift_pages.py`: Redshift, pages only like Glue (`#/redshift/warehouses` and
  `#/redshift/@warehouse/<cluster|serverless>/<name>`, `web/src/ui/redshift/`, loaded with import() on first open by
  `LazyRedshift.tsx`, pure side `lib/redshiftList.ts` and `lib/redshift.ts`), routes in `redshift_routes.py`, imported on
  first use: `GET /api/redshift/warehouses?step=list|usage&refresh=` (kept for `LIST_KEPT`) and
  `/warehouse?ref=&days=&refresh=` (`WarehousePage`, kept for `PAGE_KEPT`). Its core is `src/aws_analyzer/redshift/` (no
  View: `PAGES_ONLY`): clusters and workgroups are one `Warehouse` each, named by a `ref` (`parse_warehouse_ref`).
  `analysis/` is pure: `usage` (shares of the hours CloudWatch answered for: `idle_share`, `waiting_share`), `cost` (None,
  never $0, for a paused cluster: only its storage is billed, which CloudWatch doesn't say then), `findings`, `standing`
  (one `Standing` is both the list's pill and the page's verdict, so they can't disagree), `questions` (the SQL to copy)
  and `overview`. **It never runs SQL**: that needs a database login and Serverless bills for it, so what only the
  database knows is a `SqlQuestion`, never a Redshift Data API call. `tests/fake_redshift.py`'s `acme()` is the scene,
  for the tests, demo.py's `seed_redshift()` and `aws-analyzer demo`.
- `rds_list.py`, `rds_pages.py`: RDS and Aurora, pages only like Redshift (`#/rds/databases` and
  `#/rds/@database/<instance|cluster>/<name>`, `web/src/ui/rds/`, loaded with import() on first open by `LazyRds.tsx`,
  pure side `lib/rdsList.ts` and `lib/rds.ts`), routes in `rds_routes.py`, imported on first use: `GET
  /api/rds/databases?step=list|usage&refresh=` (kept for `LIST_KEPT`), `/database?ref=&days=&refresh=` (`DatabasePage`,
  kept for `PAGE_KEPT`) and `/load?ref=&member=&hours=` (Performance Insights, over time and by statement, read when the Queries tab opens). Its core
  is `src/aws_analyzer/rds/` (no View: `PAGES_ONLY`): an instance and a cluster are one `Database` each, of `Member`s,
  named by a `ref` (`parse_database_ref`); RDS's API also lists DocumentDB and Neptune, which are left out. `analysis/` is
  pure: `limits` (what each member could run out of, a `Limit` with the share used: a new limit goes there, in
  `LIMIT_ORDER`, with its words in `standing`'s `_STRAINED`), `formula` (`max_connections` from its parameter group's
  formula, read with `ast`, never run), `usage`, `cost`, `findings`, `standing` (one `Standing` is both the list's pill and
  the page's verdict), `load` (over time, against the vCPUs), `statements` (what helps one), `questions` (the SQL to copy) and `overview`. **It never signs in to a database.** A
  command in a finding quotes a value holding a comma, or the page cuts it there. `tests/fake_rds.py`'s `acme()` is the
  scene, for the tests, demo.py's `seed_rds()` and `aws-analyzer demo`.
- `iam_list.py`, `iam_pages.py`: IAM roles, pages only like ECS (`#/iam/roles` and `#/iam/@role/<name>`,
  `web/src/ui/iam/`, loaded with import() on first open by `LazyIam.tsx`, pure side `lib/iamList.ts` and `lib/iam.ts`),
  routes in `iam_routes.py`, imported on first use: `GET /api/iam/roles?step=list|policies&refresh=` (`RoleLister`),
  `/role?name=&refresh=`, `/usage?name=` (slower: IAM writes a last-accessed report) and
  `/check?name=&actions=&resource=` (IAM's policy simulator); what they share is `iam_parts.py`. Its core is
  `src/aws_analyzer/iam/` (no View: `PAGES_ONLY`); `analysis/` is pure: `trust` (`who_can_use`, the trust policy in
  words), `reach` (`role_reach`, a service's level from its actions' names; `is_admin`, `escalating_actions`),
  `landscape` (`exposure_of`, `power_of`: a role's place on the list's map), `issues`, `usage`, `checks`, `commands`,
  `listing` and `overview`. `ui/iam/RiskMap.tsx` is the list's map, `RoleMap.tsx` a role's picture, and `marks.tsx` the
  icons and the four steps (read, use, change, everything). A role named on another page opens through `lib/links.ts`
  or `ui/RoleName.tsx`. `tests/fake_iam.py`'s `acme()` is the scene, for the tests, demo.py's `seed_iam()` and
  `aws-analyzer demo`.
- `vpc_list.py`: the VPC list (`#/vpc/vpcs`, `web/src/ui/vpc/VpcList.tsx`, loaded with import() on first open by
  `LazyVpcList.tsx`, pure side `web/src/lib/vpcList.ts`; the page takes the place of the `vpcs()` report,
  `DONE_BY_PAGES`), the API list its model: route in `vpc_routes.py`, `GET /api/vpc/vpcs?step=list|traffic&refresh=`,
  two steps (`VPCAnalyzer.read_all()`, every VPC's parts from one Describe call per kind of part, then
  `add_traffic()`, the NAT gateways' `DAYS` from CloudWatch), each answering the whole `VpcListing` as far as it's read;
  `VpcLister` keeps it for `LIST_KEPT`. Each `ListedVpc` comes from `vpc_overview`, as the VPC's page does, and the pure
  `vpc/analysis/listing.py` (`vpc_status`, `problem_rank`, `list_cost_note`); its `ref` opens its page (its ID when
  VPCs share a name). The page draws a square per subnet and keeps its last list under `aa-vl:default`.
- `api_pages.py`: an API Gateway API's page as data (`#/apigateway/@api/<name>`, `web/src/ui/apigateway/`, pure side
  `lib/apiPage.ts`), route in `api_routes.py`, imported on first use: `GET /api/apigateway/apis/<api>?stage=&days=&refresh=`
  (`ApiPage`, kept for `PAGE_KEPT`: `APIGatewayAnalyzer.report()` and, when its stage keeps an access log, `errors()`
  for a day, then the pure `apigateway/analysis/overview.py`'s `api_overview`: the verdict, findings once each (a
  route's 'runs out of time' swallows the 504s and the API's 'close to its time limit'), `route_lines`, `backends` (a
  Lambda function that runs longer than the API waits marked), `failure_causes`, passing checks; `cost.py`'s
  `cost_parts`; calls and 5xx a day). `ui/apigateway/RouteMap.tsx` draws each route to its backend as HTML cards with
  an SVG of wires measured from them, as thick as the route is busy; its Errors, Performance, Calls, Routes and Stages
  tabs are data too: `api_tabs.py`'s `GET /api/apigateway/api-tabs/<tab>/<api>?stage=&since=&until=` (`ErrorsTab`, `PerformanceTab`,
  `CallsTab`, `RoutesTab`, `StagesTab`) over `api_reads.py`'s `ApiReads` (the report and access log, kept `READ_KEPT`),
  worked out by the pure `apigateway/analysis/failures.py`, `timing.py`, `routing.py` and `stages.py`; drawn by
  `ui/apigateway/*Tab.tsx` on `TabParts.tsx`, pure side `lib/apiTabs.ts`. It's all API Gateway
  has here besides its list (`isWholeService`): every command is in `DONE_BY_PAGES`, and an old command address or a
  report's call opens its tab (`apiPlaceOfCommand`, `apiPlaceOfCall`). A new command needs a place there.
- `api_checks.py`: an API's *Why it failed*, *Test*, *Check-up* and *What changed* tabs (routes in `api_check_routes.py`,
  under `/api/apigateway/api-checks/<why|test|trace|checkup|changes>/<api>`; what's pasted and a test's token come only in
  a POST's body, and are kept nowhere). The reads are `apigateway/setup_reads.py`'s `_SetupReads` (an `ApiSetup`: what the
  stage really serves, from its export, deployments, error answers, usage plans, domains, each function's policy); the
  rest is pure, in `apigateway/analysis/`: `gates` (the six gates every call goes through, which every view of a failure
  uses), `said` (an error read from a paste), `reasons` and `why` (each reason checked: 'it', 'likely', 'no',
  'unknown'; a new error is a line in `ERRORS_KNOWN`, `ERROR_KINDS` and `BUILDERS`), `checkup`, `changes`, `testing`
  (`make_request` refuses any method but GET, HEAD and OPTIONS) and `answers` (what Nim says). The page is
  `ui/apigateway/WhyTab.tsx`, `TestTab.tsx`, `CheckupTab.tsx` and `ChangesTab.tsx`, pure side `lib/apiChecks.ts`;
  `Gates.tsx` draws the gates, with Nim walking them while a call is out, and `NimNote.tsx` is Nim explaining one thing.
  `tests/fake_apigateway_setup.py`'s `tell_story` is the scene, its `Caller` standing in for the internet.
- `ddb_pages.py`: a DynamoDB table's page as data (`#/dynamodb/@table/<name>`, `web/src/ui/dynamodb/`, loaded with
  import() on first open, pure side `lib/tablePage.ts`), routes in `ddb_routes.py`, imported on first use: `GET
  /api/dynamodb/tables/<table>?refresh=` (`TablePage`, kept for `PAGE_KEPT`: `describe()` and a day of
  `table_metrics()`, no item read, then the pure `dynamodb/overview.py`'s `table_overview`: the verdict, the
  `AccessPath`s its items can be asked by, findings with throttles first, passing checks, cost parts). The Items tab is
  `ddb_items.py`: `GET /api/dynamodb/items/<table>?index=&partition=&op=&sort=&descending=&where=&start=`
  (`ItemsPage`: a Query with a partition key, else a Scan, `ITEMS_PER_PAGE` items, a filtered read stopping after
  `SCAN_LIMIT`; `where` is JSON `[[attribute, op, value], ...]`, a value compared as a number and as text) and `GET
  /api/dynamodb/item/<table>?key=` (`OneItem`, a GetItem by the key its row carries; `special` says which values are
  sets or bytes, which JSON can't). A row also carries what a cell cuts, `whole`, up to `WHOLE_CHARS` a page
  (`left_out` names the rest), because the page works out what each value holds itself: `web/src/lib/payload/` (pure:
  `detect.ts`'s `readPayload` tries the strictest format first and counts one only when the whole value parses, layer
  by layer, `inner` being the payloads inside it; `shape.ts` says how a value is laid out, a wide table's telling
  columns included; `python.ts` the expression that reaches a value; `words.ts`, `compare.ts`, `columnChoice.ts`).
  **A payload's names are anyone's**: look one up with `own()`, since `map["constructor"]` answers with JavaScript's
  own and breaks the page. **Another format** is a kind in `types.ts`, its reader, its place in `detect.ts` and its
  colour in `ui/payload/Kind.tsx`. `ui/payload/` draws them (`PayloadBox.tsx`, `Tree.tsx`, `RowsTable.tsx`), and
  `ui/dynamodb/ItemsView.tsx` is the list and the open item (`ItemsGrid`, `ItemsList`, `ItemReader` with `ItemAttributes`), shared by the
  Items, PartiQL and Query tabs: keep it to one row of tools, the rest under `ui/MoreMenu.tsx`'s three dots. What the
  items have in common (`lib/itemsShown.ts`: the start of their keys, the attributes that never change) is left out or
  said once, a long key is cut into named parts (`lib/itemKey.ts`), and items that are a log's lines (`lib/itemLog.ts`'s
  `logShape`: a time, a level and a message) read as a timeline (`ItemTimeline`) and open on their message; the Schema tab is
  `ddb_schema.py`: `GET /api/dynamodb/schema/<table>?n=` (`SchemaPage`: one `sample()`, then the pure
  `dynamodb/shapes.py`'s `table_shape`: `item_kinds` tells items apart by the words in their keys' shapes, each
  `SchemaAttribute` counted `by_kind` with its commonest values, `schema_verdict`), drawn by `SchemaTab.tsx`,
  `AttributeGrid.tsx` and `AttributePanel.tsx`, pure side `lib/tableSchema.ts`. **The Query tab is the one place that
  answers "how do I get these items?"** (`QueryTab.tsx`; the old `tab=writer` and `tab=advisor` open it), asked in words
  or with a query to check (`WordsSide.tsx`) or by picking fields (`FieldsSide.tsx`), `mode=` in the address
  (`askModeOf`), and answered by the same `QueryCard.tsx` each way: another way to ask makes a `QueryDraft` too, never a
  layout of its own. Picking fields needs no model: it's `ddb_advice.py`: `GET /api/dynamodb/advice/<table>?known=[[attribute, op, value]]&order=&descending=&count=`
  (`AdvicePage`) over the pure `dynamodb/advisor.py` (`ways_to_ask`: what each key can answer and why the others can't;
  `design_index`, from a small sample; `advice_verdict`), each likely way (or the Scan) tried, capped, so its cost is
  measured; pure side `lib/queryAdvisor.ts` (`adviceDraft`, the answer as a `QueryDraft`; `fieldChoices`, from a spread
  read of 50 items). Asking in words (and the Overview's box, `AskForQuery.tsx`) is an agent of its own per table, on the main agent's model: `ddb_writer.py`'s
  `TableWriters` (routes in `ddb_writer_routes.py`: `GET` / `POST /api/dynamodb/writer/<table>`, `.../new`, `.../rows?read=`)
  over `agent/query_writer.py`'s `QueryWriter` and `toolkits/query_tools.py`'s `QueryWriterToolkit` (not in `TOOLKITS`;
  `try_query` runs a `NativeRead`, `show_query` takes only reads it tried). The pure `dynamodb/native.py` checks a read
  before it's sent (`read_problems`) and writes its code (`native_snippets`), so the code shown is the read tried. The
  model never gets an item, and an attribute's values only with the request's `shares_values`. Drawn by `WordsSide.tsx` and
  `WriterBox.tsx` on `useWriter.ts`, pure side `lib/queryWriter.ts`; `tests/fake_query_writer.py`
  scripts it for the demo and the tests. A read as code is the pure
  `dynamodb/snippets.py` (`read_snippets`, `get_snippets`: Python, AWS CLI, JavaScript, written from the boto3
  conditions the read ran with, so the code can't ask for something else), on `ItemsPage`, `OneItem` and each way, drawn
  by `CodeTabs.tsx`. A table's `TableMetrics.indexes` hold each global index's own units and throttles
  (`all_read_units`, `throttles` add them up), since CloudWatch counts them apart from the table's. The PartiQL tab is `ddb_sql.py`: `GET
  /api/dynamodb/partiql/<table>?statement=&values=&start=` (an `ItemsPage`; only a SELECT is sent, a row opens only
  when it holds the table's whole key; drawn by `SqlTab.tsx`, pure side `lib/partiql.ts`). Reads of many items are
  `ddb_reads.py`'s jobs, `POST /api/dynamodb/reads` (`ReadAsked`: count, values or largest, up to `limit` or every
  item; `progress` then `found`, a `ReadFound`, which Stop still gives for what was read), followed by
  `useTableRead.ts` and drawn by `CountItems.tsx` and `DeepRead.tsx` (pure side `lib/tableReads.ts`, which says what a
  whole read takes first). It's all DynamoDB has here besides its list (`isWholeService`): every command is in
  `DONE_BY_PAGES`, an old command address moves to its place on the table's page (`tablePageForCommand`), and so does
  a report's call (`tablePageForAction`). A new command needs a place there. A table cell that names a thing with a
  page is a `_kit` `_NamedCell(text, call)`: plain text in a notebook, a link in the page (tables()'s names).
- `ddb_list.py`: DynamoDB's table list (`#/dynamodb/tables`, `web/src/ui/dynamodb/TableList.tsx`, loaded with import() on
  first open by `LazyTableList.tsx`, pure side `web/src/lib/tableList.ts`), the VPC list its model: route in
  `ddb_routes.py`, `GET /api/dynamodb/tables?step=list|numbers&refresh=`, two steps (`table_reports(metrics=False)`, then
  `add_metrics()`, a day from CloudWatch), each answering the whole `TableListing` as far as it's read; `TableLister` keeps
  it for `LIST_KEPT`. Each `ListedTable` comes from the pure `dynamodb/listing.py` (`table_status`, `leading_finding`,
  `problem_rank`) and `table_findings`; the page keeps its last list under `aa-tl:default`.
- `sfn_pages.py`: a Step Functions state machine's page as data (`#/stepfunctions/@machine/<name>`,
  `web/src/ui/stepfunctions/`, loaded with import() on first open, pure side `lib/machinePage.ts`), route in
  `sfn_routes.py`, imported on first use: `GET /api/stepfunctions/machines/<machine>?days=&refresh=` (`MachinePage`,
  kept for `PAGE_KEPT`: `state_machine()` with `read_connections()`, `numbers()` and the newest `executions()`, then
  the pure `stepfunctions/analysis/machine_overview.py`'s `machine_overview`: the verdict, passing checks, executions
  a day, `state_lines` (each state as its panel shows it, its own ASL); `layout.py`'s `flow_layout` for the graph)
  and `.../marks?by=failures|timings|execution&execution=` (`PageMarks`: what colours the graph, from `failures()`,
  `timings()` or one `execution()` with its path and steps). `ui/stepfunctions/FlowGraph.tsx` draws the laid-out graph
  in SVG, dragged and zoomed by `useGraphView.ts` (pure side `lib/graphView.ts`) and shown over the whole window by
  `ui/useFullScreen.ts` (the part round it becomes a manual popover in place, so nothing is drawn anew); a state opens `StatePanel.tsx`. Failures is
  `sfn_failures.py`'s `GET /api/stepfunctions/failures/<machine>?days=` (`FailuresTab`, read and kept by
  `ExecutionReads`): `failures()` through the pure `stepfunctions/analysis/failure_cases.py` (`failure_cases`, a case per
  state and error with what changed before it, what to do, a Retry rule and the redrive commands to copy;
  `failures_verdict`, `window_changes`), drawn by `FailuresTab.tsx` (a lane of dots per cause under CloudWatch's days,
  the picked one in the address's `cause=`; pure side `lib/failures.ts`; the look it shares with an API's Errors tab is
  `ui/overview/causeLook.ts`). Definition is `DefinitionTab.tsx` (pure side `lib/definition.ts`): the page's `definition`
  in the Code tab's `CodeView` beside a list of the states, each `StateLine`'s `first_line` / `last_line` from the pure
  `stepfunctions/analysis/source_lines.py` (`pretty_definition`, `state_spans`); the editor's cursor is the one record of
  the state picked. Executions is
  `sfn_executions.py`'s `GET /api/stepfunctions/executions/<machine>?days=` (`ExecutionsTab`) and
  `GET /api/stepfunctions/execution?machine=&ref=&started=` (`ExecutionView`), kept by `ExecutionReads` for `KEPT`,
  worked out by the pure `stepfunctions/analysis/inspection.py` (`executions_verdict`, `step_details`,
  `execution_verdict`, `execution_commands`); `ExecutionsTab.tsx` charts and lists them beside `ExecutionInspector.tsx`, whose Own tab opens `ExecutionPage.tsx` (`#/stepfunctions/@execution/<name>?machine=<machine>`, an Express one also `ref=` its ARN and `started=`; `lib/executionPage.ts`, pure): the same read (`ExecutionView`, with its `graph`) on one wide page, the path sticky beside the waterfall and `StepCard.tsx`, laid out by container queries.
  The page's Logs tab (`view=logs`, what a running execution opens on; `lib/executionPage.ts`'s `viewOf`) follows it live:
  `server/sfn_live.py`'s feed `stepfunctions/execution` (`LiveExecution`, the whole of it in each sample) over
  `stepfunctions/following.py`'s `ExecutionFollower` (`StepFunctionsAnalyzer.follow()`: the history's new events every
  look, each function's new lines every `LOG_SECONDS`, nothing once it's settled) and the pure
  `stepfunctions/analysis/live.py` (`live_steps`, where each step sits; `match_runs`, the Lambda run behind each try, by
  request ID, else the item its lines name, else its start; `planned_states`). A reader that answers None sends nothing.
  Drawn by `ui/stepfunctions/live/` (`LiveLogs.tsx`; `useWatch.ts`'s clock, signals `live` and `view`, so any moment is
  drawn the same way; `SideBySide.tsx`, `OneStream.tsx`, `LiveFlow.tsx`, `LiveTrack.tsx`, `StepDrawer.tsx`), pure side
  `lib/liveRun.ts` (sections, lanes, rows) and `lib/liveWords.ts` (every sentence). `tests/fake_live_execution.py` is an
  execution that runs by the clock, for the tests and `/redesign`'s serve.py (`ord-live-<n>` of order-fulfilment).
  Start is `sfn_start.py`'s `GET /api/stepfunctions/start/<machine>?execution=&started=` (`StartSetup`: the inputs to
  start from, the one of the execution to start again first) and `POST` of the same path (one StartExecution per click,
  through `stepfunctions/start.py`'s `ExecutionStarter`, on a client that never retries; 409 for a name that's taken),
  drawn by `StartTab.tsx` (pure side `lib/startExecution.ts`), which then follows the execution by reading it every 3 s;
  *Start again* on an execution opens it. A Lambda step's *Run it again with this event* (`InvokeAgain.tsx`) opens the
  function's Invoke tab with the step named in the address (`lib/invokeAgain.ts`, pure), which reads its event from
  `sfn_step_event.py`'s `GET /api/stepfunctions/step-event` over the pure `stepfunctions/analysis/run_again.py` (the event
  as sent, the alias called, why not, `was_caught`: a redrive never comes back to a caught error) and sets then beside
  now (`ui/lambda/FromExecution.tsx`); nothing is invoked until the user clicks. `FakeStepFunctions` answers StartExecution, the run ending after `run_seconds`.
  Compare is `sfn_compare.py`'s `GET /api/stepfunctions/compare?machine=&ref=&other=&days=&started=` (`ComparisonView`,
  read by `ExecutionReads.compare`: beside `other`, else the last that succeeded before it), over the pure
  `stepfunctions/analysis/compare.py` (`compare_executions`, `comparison_verdict`: a state that never finished is
  `unfinished`, never faster), drawn by `CompareView.tsx` in the inspector and on the execution's own page (`view=compare`,
  `other=`; pure side `lib/compareExecutions.ts`). `by=timings` also lists the states under the graph with
  `timing_findings` (`TimingsPanel.tsx`), and the Definition tab copies the flow as Mermaid.
  It's all Step Functions has here (`isWholeService`): every command is in `DONE_BY_PAGES`, and an old command address or
  a report's call goes to its place through `lib/machineCommands.ts` (`placeOfCommand`, `placeOfCall`). A new command
  needs a place there.
  What its states call is `stepfunctions/analysis/callees.py` (pure: `callees_of` reads the thing a task's parameters
  name, whatever the service, into `Callee`s, `_NAMED_IN` saying where each service names it; `chosen_by` for one picked
  at run time; `located` its region, account and console page; `step_callees` from the parameters the history recorded),
  drawn by `CalleeName.tsx` and opened by `web/src/lib/callees.ts` (a new kind adds its line here and in `lib/links.ts`).
  **Every part of a page tells of the same moment**: `ui/useRead.ts` keeps each answer under the address without its
  `refresh=true` (the pure `lib/readStore.ts`), and Step Functions' *Read again* is `readAfresh(STEPFUNCTIONS_READS)`,
  which marks all of its reads out of date: what's on the page is read again at once with `refresh=true`, the rest when
  it's shown. `useUpToDate.ts` calls it too, for what's over a minute old (`lib/freshness.ts`) and when the list and an
  open execution disagree. On the server a running execution is never kept, and a start drops everything kept.
- `sfn_list.py`: Step Functions' state machine list (`#/stepfunctions/machines`, `web/src/ui/stepfunctions/MachineList.tsx`,
  loaded with import() on first open by `LazyMachineList.tsx`, pure side `web/src/lib/machineList.ts`; the address is
  `machines` because the View has no command of that name), Lambda's function list its model: route in `sfn_routes.py`,
  `GET /api/stepfunctions/machines?step=list|numbers&refresh=`, two steps (`state_machines()`, which lists and
  describes them side by side, then `numbers()` over `DAYS`), each answering the whole `MachineList` as far as it's
  read; `MachineLister` keeps it for `LIST_KEPT`. The analyzer's region only, because a state machine's page reads only
  its own region. The page adds the region up itself (`listTotals`). Each `ListedMachine` comes from the pure `stepfunctions/analysis/listing.py` (`listed_findings`,
  `machine_tone`, `leading_warning`, `trend_days`, `problem_rank`) and `monthly_cost`. The two lists share their look,
  `web/src/ui/listLook.ts` (the `FL_*` classes); the page keeps its last list in localStorage under `aa-ml:default`.
- `apigw_list.py`: API Gateway's API list (`#/apigateway/apis`, `web/src/ui/apigateway/ApiList.tsx`, loaded with import()
  on first open by `LazyApiList.tsx`, pure side `web/src/lib/apiList.ts`; the page takes the place of the `apis()` report,
  `DONE_BY_PAGES`), the state machine list its model: route in `api_routes.py`, `GET /api/apigateway/apis?step=list|numbers&refresh=`,
  two steps (`apis()`, then `numbers()` over `DAYS`), each answering the whole `ApiList` as far as it's read; `ApiLister`
  keeps it for `LIST_KEPT`. Each `ListedApi` comes from the pure `apigateway/analysis/listing.py` (`api_status`,
  `listed_findings`, `auth_words`, `cost_note`, `trend_days`, `problem_rank`); the page draws each API's p95 against its
  time limit as a bar, the worst API's first warning as a banner, and keeps its last list under `aa-al:default`.
- `jobs.py`: a command as a job (`POST /api/jobs`, from `ReportRunner.start_job` / `start_call_job`): `JobBoard` runs
  each `Job` on a worker thread and keeps its numbered events (`progress`, `report`, `note`, `done`); while it runs,
  its View's `_show` sends each report and `_progress` is `job_progress`, whose tick raises `JobStopped` (a
  BaseException) once `DELETE /api/jobs/<id>` set `job.stop`. `GET /api/jobs/<id>/events` streams them (`app.py`'s
  `_job_events`), and so does the WebSocket `/api/jobs/<id>/socket?after=n` (`_job_socket`: the token as its first
  message, `streams.py`'s `socket_token`; `{number, kind, data}` messages, `done` last), which the page follows with
  `api/events.ts`'s `followJobEvents`, falling back to the events when a socket can't open: a SageMaker notebook
  instance's proxy holds Server-Sent Events back until they end and passes WebSockets. A service's Views are `_Lane`s: a command takes a free one, else a new one on the same analyzer
  (`_view_beside`, up to `VIEWS_PER_SERVICE`). Every report also comes as blocks of JSON (`Report.reports`,
  `_kit/blockjson.py`'s `_report_json`, drawn with `GET /api/style/<service>`).
- `streams.py`: Server-Sent Events (`sse_message`, heartbeats, `last_seen`): the notebook's proxy streams only
  `text/event-stream`, a stream ends with a `done` message, and takes the token as `?token=` (an EventSource can't
  add a header). `live.py`'s `LiveHub` (`GET /api/live/<service>/<feed>`) reads each of `feeds.py`'s `FEEDS` (Lambda
  `activity` and `lines`, messaging `queue`, sagemaker_env `machine`, each a reader on `ReportRunner.core`) once
  however many pages follow it, and a page's stream ends after `LIVE_MINUTES`. The same messages come over the WebSocket
  `.../socket` (`_socket_messages`: the token first, `_followed` shared with the SSE stream), which `api/events.ts`'s
  `followLive` opens first (`followSocket`, shared with `followJobEvents`), and as JSON from `GET .../poll?after=<n>`
  (`LiveHub.poll`, a long poll of `POLL_WAIT_SECONDS`, keeping the stream read for `POLL_LEASE_SECONDS`), which it turns
  to when a socket can't open or says nothing in `FIRST_MESSAGE_MS`. A stream of new lines loses none: the page keeps
  the last sample's `read_at` and every connection after it asks with `since=` (`lib/following.ts`'s `resumeAddress`;
  `followLive` takes a function for its address), `feeds.py`'s `_LogReads` overlaps the reads (every minute 5 minutes
  back) and sends each line once, what didn't fit is said (`cut`, `runs_cut`, `skipped`), and `ui/Pause.tsx` holds a
  live list still.
- `ping.py` (temporary, Phase 0 of `/web`): `GET /ping`, a page (`static/ping.js`, `ping.css`) that checks whether
  the notebook's proxy streams `/api/ping-stream` (Server-Sent Events) and passes `/api/ping-socket` (a WebSocket);
  the terminal prints its link on SageMaker. It goes once the transport is chosen.
- `s3_browse.py`: S3's browser (`GET /api/s3/folder`, `/api/s3/open`, `/api/s3/lookup`): `S3Browser` keeps one
  `S3Navigator` on `ReportRunner.core("s3")` and calls its stateless reads (`page`, `resolve`, `starting_with`), each a
  request or two, keeping nothing; `FolderPage` / `BrowsedEntry` are what the page gets (an entry's `type`, from
  which the page picks its icon, and `types`, what a `.csv` search word finds it by), a listing error its `error` and
  `explanation`, not a failed request.
  The page is `web/src/ui/s3/` (`#/s3/browse?uri=...&file=...&deep=1`, a service's own page through `ui/pages.ts`):
  `useFolder` lists the rest of a folder in the background up to `LIST_LIMIT`, `lib/folder.ts` filters (the notebook
  explorer's language), sorts and counts in the page, `FileList` draws only the rows on screen (each with
  `FileIcon`: a Lucide line drawing for `lib/fileKinds.ts`'s kind of file, coloured by `aa-ft-<kind>`, a checkbox, and
  ● when `useFolderChanges` finds it new), `FilePanel` shows the file picked (`Previews.tsx`, drawn in the page from
  its bytes by `lib/preview.ts`'s kind: delimited text, JSON Lines, gzip undone by `DecompressionStream`, Parquet by
  hyparquet a range at a time, lazy-loaded, `JsonTree`, text, and pictures, sound, video and PDFs from
  `api/s3files.ts`'s `objectAddress`, a Word file laid out as pages by docx-preview, lazy-loaded (`ui/s3/WordPreview.tsx`: the whole file up to 40 MB, pictures as data: URLs, no embedded fonts, links kept only by `safeLink`, pages scaled to the box's width), with Copy (the whole file, `COPY_MOST_BYTES`) and Full screen; a file it can't
  draw says so, with a download, never the notebook's report; *Details* (`ui/s3/FileDetails.tsx`) is `lib/fileDetails.ts`'s
  `fileFacts` from the listing, then `GET /api/s3/details` (`server/s3_details.py`: `object_details`, pure, turns
  `S3Analyzer.head()` into `DetailGroup`s of `DetailFact`s in words, `STORAGE_WORDS`, `ENCRYPTION_WORDS`, the
  Restore and Expiration headers read by `header_pairs`; metadata and tags as `Pair`s; `s3_advice.py`, pure: the
  `Tile`s, `Advice` with its command, `Moment`s and `CodeSample`s, `file_snippet` for the Python), never a report),
  `FolderPanel` the folder when no file is (`SpaceMap.tsx`, shared with Analytics, `lib/treemap.ts`'s squarified layout over `lib/folderLook.ts`'s space by
  subfolder or type, and the changes since the last visit, looks kept in localStorage per folder, `VISIT_GAP_MS`), and
  a right-click on a line opens `ui/s3/rowMenu.ts`'s menu (`ui/TabMenu.tsx`'s), and a file has a page of its own,
  `ui/s3/FilePage.tsx` (`#/s3/@file/<bucket>/<key>?tab=head`, pure side `lib/filePage.ts`), with the looks it shares with
  `FilePanel`, `ui/s3/FileLooks.tsx` (`--aa-pv-tall` is how tall its previews may be),
  `Picks` the bar over the list while lines are ticked (`/api/s3/zip-plan`, then one file's address or `downloadZip`,
  a form posted to `/api/s3/zip`).
- `s3_listing.py`: S3's browser listed and searched in parallel (`POST /api/s3/listing`, `POST /api/s3/search`): each a
  `Job` with `shown=False` (left out of `GET /api/jobs`), its entries streamed as `entries` / `found` events in batches
  (`_Sender`), then `listed` (with the `remaining` key ranges, which a later listing's `ranges` carries on from) or
  `searched` (`capped` at `SEARCH_FOUND_MOST` matches or `SEARCH_SCAN_MOST` names). Both run `s3/analyzer/fan_out.py`'s
  `FanOutLister`: a `ListingPlan`'s keyspace cut into `KeyRange`s, each listed with StartAfter on its own thread (`FAN_OUT_WORKERS`: more list no faster), on `S3Analyzer.listing_client()`
  (`analyzer/fast_listing.py`: `fast_timestamp`, since botocore's dateutil dates were most of a page's parse;
  `analyzer/page_processes.py`: a page over `SMALL_PAGE_BYTES` read in `PagePool`'s worker processes, forkserver or
  spawn, by a response parser factory put on the client, so threads don't queue for the GIL, about 3x the keys a
  second; `AWS_ANALYZER_LISTING_PROCESSES`, off in `tests/conftest.py`; a pool that can't start reads in place), an idle thread cutting the busiest range (`s3/analysis/key_ranges.py`, pure: `split_key` halfway in ASCII or at the run of
  digits or letters the last page varied in, or a character the keys use, `KeyAlphabet`; `key_after` past a folder), keys past a range's end dropped. The page
  (`ui/s3/useFolder.ts`, `useWideSearch.ts`, `fanOut.ts`) lists the rest of a folder this way after the first page,
  and searches This folder (filtering what's listed, and asking `/api/s3/lookup` for the word typed), And subfolders
  or Whole bucket (`lib/folder.ts`'s `Scope`, `rankEntries`, `matchSpans`). The search is one language on both sides, `s3/analysis/name_query.py` (`parse_name_query`, the server's wide search) and `web/src/lib/nameQuery.ts` (`parseQuery`, `termWords`, `withPick`, what's listed): words, phrases, patterns, `/regex/`, `.csv`, `>100MB`, `newer:7d`, `before:<day>`, `class:`, `is:file|folder|archived`, `in:`, `-` to leave out, and folders by what they hold (`has:`, `only:`, `files:`, or a date or size beside `is:folder`: `is_about_folders` / `isAboutFolders`, always read by the server, `one_level` for This folder, each file counted towards one folder by the pure `s3/analysis/folder_contents.py`'s `FolderTally`; such a folder's `BrowsedEntry` has `files`), a term it can't read a `problem` that finds everything; `ui/s3/SearchBar.tsx` draws the box, a chip per term and the Filters panel, which only edits the box's text.
- `s3_describe.py`: S3's search in plain English (*Describe it* in the search box, `POST /api/s3/describe {words}`): the agent's model writes the browser's own search through `agent/search_writer.py` (`SEARCH_PROMPT`, `write_search`, `parse_search_reply`), one call with no tools, sent the words and the date and never a file's name. The search is read back with `parse_name_query`, mended once if a term can't be read, and answered as a `DescribedSearch` (where to look, the order, `readings`, `left_out`, or the `ranking` that answers an order alone); 409 without a model. The page is `ui/s3/DescribeSearch.tsx` (`useDescribing`), pure side `lib/describe.ts`; the search box stays the one record of a search. Its box keeps the sentence, the chips say the search in words, and *Ask the agent instead* hands the sentence to the Ask drawer (`state.ts`'s `askAgent`, on a click only, since the agent sends file names to the model). **A term added to the search language goes in `SEARCH_PROMPT` and `find_folders`' docstring too.** `tests/fake_search_writer.py` answers for the demo and the tests, and knows the page's `EXAMPLES`.
- `s3_space.py`: S3's Analytics (`#/s3/browse?uri=...&view=analytics&look=...`, `web/src/ui/s3/analytics/`, loaded with
  import() on first open, pure side `lib/s3Analytics.ts`): `POST /api/s3/space` (`{uri, limit}`) is a `Job` with
  `shown=False` that lists everything below a folder with `FanOutLister` (up to `limit`, a million by default, `null`
  for every file) into a `SummaryBuilder` (`s3/analysis/summary.py`, what `summarize_objects` runs on), then sends a
  `SpacePage`; Stop still sends what was counted. What it says is the pure `s3/analysis/space.py` (`space_verdict`,
  `space_findings`, `space_checks`). The browser has a Files | Analytics switch in its address bar
  (`ui/s3/AddressBar.tsx`, which both share), and `S3Browser` picks the view. *Space and cost*, *Biggest and newest* and
  *Try a rule* are three pictures of that one read, whose `landscape` is the pure `s3/analysis/landscape.py`
  (`LandscapeBuilder`: the map two folders deep, the size and age boxes, a row per age and class); the rule is worked
  out in the page as it's dragged (`lib/lifecycleRule.ts`), with the same sums as `landscape.py`'s `rule_effect`:
  `tests/test_s3_landscape.py` writes `lifecycleRule.cases.json`, which both are checked against. The other tabs are
  `s3_looks.py`'s `POST /api/s3/looks/<look>` (duplicates, versions, compare, inside, buckets), each a job from
  `s3_look_jobs.py` over a pure module (`s3/analysis/copies.py`, `retention.py`, `sync.py`, `contents.py`), and `GET
  /api/s3/lifecycle`, the bucket's rules, which every rule to copy keeps. `useLook.ts` shares one read per request
  between the tabs for the page's life; a look that reads files' contents waits for a click (`run=1`). With no bucket
  open it's `EveryBucket.tsx`, a map of the buckets over S3's attention check (`ui/pages.ts`'s `checksAt`,
  `checkPlace`). Deleting, syncing and rules are only ever text to copy. `tests/fake_s3_lake.py` seeds
  `acme-warehouse`, terabytes in moto, for the page tests and `/redesign`'s server. It's all S3 has here (`isWholeService`): every command but `downloads` is in
  `DONE_BY_PAGES`, a report's call goes to its place through `s3PlaceOfCall`, and an old command address still draws
  its report. A new command needs a place there.
- `s3_files.py`: S3 files for the page, read-only, through `S3Analyzer.open_object()` (an `ObjectStream`): `GET
  /api/s3/object` (a file whole or one `Range`, `?download=1`; sent as a type from its name, `SHOWN_IN_PLACE` only
  pictures, sound, video and PDFs, never S3's Content-Type, with the `SANDBOXED` Content-Security-Policy but for a
  PDF), `POST /api/s3/zip-plan` and `POST /api/s3/zip` (`S3Files.zip_members`: the picks' files below the folder they
  share, at most `ZIP_MOST_FILES` and `ZIP_MOST_BYTES`, refused with 413 before anything is sent; `zip_stream` writes
  them through zipfile into `_Chunks`, which has no `tell()`, so the .zip streams as it's made). An `<img>`, a
  `<video>` and a download can't add a header, so these take the token as `?token=` or a form field too. Every
  library the page bundles is in `static/THIRD_PARTY.md` with its licence (a test checks it against `web/package.json`).
- `s3_plans.py`: S3's plans as data, every one read-only (what would change the bucket is a command to copy): `GET
  /api/s3/share?uri=&seconds=` (`s3/analysis/sharing.py`'s `link_lifetime`: a link stops a minute before the temporary
  credentials that signed it, read from the session by `S3Analyzer.credentials_end()`), `GET
  /api/s3/buckets/<bucket>/restore?prefix=&days=` and `.../restore/script?tier=` (`s3/analysis/restore.py`: each
  retrieval speed priced from `prices.py`'s `S3_RESTORE_PRICES`, `parse_restore_header` on the first 100 archived
  files), `.../empty` (`s3/analysis/emptying.py`: delete now up to `DELETE_NOW_MOST`, else the lifecycle rules, and
  `empty_checks`; the trails from `cloudtrail:DescribeTrails`) and `GET /api/s3/why403?uri=&action=&principal=`
  (`s3/analysis/access.py`'s six checks over `AccessFacts`, read by `s3/analyzer/access.py`'s `why_denied`: as you, the
  request is tried once, one byte or one key, never an upload; `iam:SimulatePrincipalPolicy` carries `# read-only:`;
  moto has no simulator, so tests replace `core._simulate`). The page is `web/src/ui/s3/BucketPage.tsx`
  (`#/s3/@bucket/<name>`, `lib/bucketPages.ts`: Health, Deleted files and Unfinished uploads are report tabs, Archive
  restore and Empty plan `RestoreTab.tsx` and `EmptyTab.tsx`; `bucket_info` links open it), `Why403Page.tsx`
  (`#/s3/why403`) and `ShareLink.tsx` (a file's Share link tab).
- `s3_uploads.py` and `s3_copies.py`: uploading files to S3 and copying them inside it, the page's writes, only under
  `serve --allow-uploads` (`Settings.allow_uploads`, the catalog's `uploads`; `writer_of` refuses with 403 otherwise).
  What's there is read by `s3/analyzer/arrivals.py`'s `_ArrivalReads` (`destination`, `plan_arrivals`, `copy_sources`)
  over the pure `s3/analysis/destination.py` (a typed path's state, the near miss) and `arrivals.py` (each file 'new',
  'taken', 'same' or 'bad', the triggers it sets off); only `s3/writer.py`'s `S3Writer` writes, a class of its own so
  the View and the agent have no way to. Routes: `GET /api/s3/destination`, `POST /api/s3/upload-plan`, `/upload` (a
  small file whole), `/uploads`, `/uploads/<id>/<number>`, `.../finish`, `DELETE /uploads/<id>` (a big one in
  `PIECE_BYTES` pieces), `/copy-plan` and `/copy` (a job). `If-None-Match: *` keeps a taken name from being replaced, and
  each piece carries its MD5. The page is `web/src/ui/s3/arrivals/` (pure side `lib/arrivals.ts`; `lib/archive.ts`
  lists and unpacks zips and tars in the browser, `lib/md5.ts` tells a file already there): `useArrivals` hears drops,
  paste and Ctrl+C, `Review` is what both panels share, `transfers.ts` keeps what's under way in signals and `Tray`
  draws it in the app's shell. `tests/test_s3_writer.py` and `tests/test_web_uploads.py` (Chromium) test them.
- **A write is checked before it starts**, so a job that needs ten permissions and lacks two does none of it. The shared
  part is `_kit/preflight.py` (core): a service lists `PermissionNeed`s (action, what it's for, the very ARNs, the ARN a
  policy would name, `if_missing` for one the job can go without), the `_PermissionAsker` mixin asks IAM's simulator
  (`_my_preflight(needs)` about you, `_preflight(as_role(arn), needs, runs=)` about a role; nothing is tried), and
  `preflight_of` makes the `Preflight`: 'ready', 'blocked' (a denied one it can't go without) or 'unsure', with the
  policy to add. `_kit/resource_policy.py` reads a bucket's or an API's own policy (`policy_says`,
  `with_resource_policy`), which the simulator doesn't take for a role. It never raises: what can't be read is
  'unknown'. A job a role does the work of is a `JobAccess` of two `Preflight`s, yours and the role's (`runs` names what
  the role does). S3's is `S3Analyzer.arrival_access(plan, kind)` (`s3/analyzer/write_access.py`, over
  `s3/analysis/write_needs.py`), sent as `ArrivalPlan.access`. The others each have an address of their own, so a slow
  IAM never holds a page: `LambdaAnalyzer.invoke_access` (`.../invoke/access`; Lambda's own dry run,
  `lambda_functions/analysis/invoke_access.py`), `StepFunctionsAnalyzer.access_to_start`
  (`/api/stepfunctions/start-access/<machine>`; `stepfunctions/analysis/start_access.py`: only a state every execution
  reaches, `certain_states`, can block), `BedrockKBAnalyzer.sync_access` (`.../sync/access`;
  `bedrock_kb/analysis/sync_access.py`) and `APIGatewayAnalyzer.call_access` (`api-checks/access/<api>`;
  `apigateway/analysis/call_access.py`). The page draws a check with `web/src/ui/PermissionsCheck.tsx` (pure side
  `lib/preflight.ts`), and `ui/JobCheck.tsx` (`useJobCheck`, `<JobCheck>`, `<TryAnyway>`) for these. **A new write** adds
  its permissions to its service's `<X>_PERMISSIONS`: `tests/test_preflight.py` fails on a marked call without them.
  Tests and the demo replace `core._simulate`.
- `s3_ranked.py`: S3's largest, newest and oldest files as data (`GET /api/s3/ranked?uri=&ranking=&n=`): one listing
  through `S3Analyzer.rank_files()` (a `Ranking`: the top files and what the scan read), then the pure
  `s3/analysis/ranking.py` (`ranking_verdict`, `ranking_findings`, `leading_folder`, `stale_in_standard`,
  `looks_unfinished`) into a `RankedPage` with `next_steps`. The command page draws it itself instead of the report
  (`lib/ranked.ts`'s `isRankingCommand`, `ui/s3/RankedFiles.tsx`; Run on the same address reads it again).
- `kb_chat.py`: Bedrock's Chat page (`#/bedrock_kb/chat`, `web/src/ui/chat/`): `GET /api/bedrock_chat/choices`
  (knowledge bases and models), `GET /api/bedrock_chat/files?kb=` (its indexed files, `file_choices`, for a question's `files`), `GET /api/bedrock_chat/settings` (`request_schema()`'s fields, `field_json`), `POST
  /api/bedrock_chat/ask` (a question as a job: `text` events while RetrieveAndGenerateStream writes it, then a `turn`,
  `turn_json`) and `GET /api/bedrock_chat/chats/<id>` (its turns, and `asking`, the job of a question
  still being answered, which a page that comes back follows). A `text` event holds the answer so far as text and as `_markdown_tree` blocks. `KbChats` keeps each conversation on a View of its own
  (`ReportRunner.view_beside`), one question at a time; settings are checked by `settings_of` before the job starts.
  On the page, `useChat.ts` holds the conversation (earlier chats in localStorage, `aa-kb-chats`; a 404 means the server
  forgot one), `Composer.tsx` the question box, `Turn.tsx` a question and its answer, `SidePanel.tsx` the sources
  beside it (the only thing that opens there), `SourceDocument.tsx` a source's own S3 file there (the S3 browser's `PagePreview` with a
  `PreviewAim`: a PDF at its page, else the passage found by `lib/locate.ts`, pure, letters and digits only, and marked
  by `markPassage.ts` with `CSS.highlights`), `History.tsx` the questions so far, the earlier chats and the whole conversation to copy or download
  (`lib/chatExport.ts`, pure: Markdown and JSON, made in the page from each turn's `marked` text and sources) and `Start.tsx` an empty chat; pure side `lib/chat.ts`. The question box holds what a question is asked
  with, each a button over a `Popup.tsx` box or a list: `ChoicePicker` (knowledge base, model), `FilePicker` (which files it looks in, `ChatPlace.files`), `ModeMenu` (an answer
  or only a search) and `SettingsPopup`.
- **Bedrock is one service on the page**, over two in the catalog (`bedrock_kb` and `bedrock_chat`, whose View and
  routes stay): `web/src/lib/bedrock.ts` (pure) says so: `ownServices` and `homeOf` fold `bedrock_chat` into `bedrock_kb`
  in the rail, Home and tabs, `BEDROCK_TABS` are its pages, drawn by `ui/bedrock/BedrockTabs.tsx` (Knowledge bases,
  Connections, Chat, Test, `ui/bedrock/TestPage.tsx`, the cards of the test commands in `TEST_GROUPS`, each still a command page
  under `#/bedrock_chat/`, and Models, `ui/bedrock/ModelsPage.tsx`), and `movedTo` sends the old addresses on. A new
  `bedrock_chat` command goes in `TEST_GROUPS` or `DONE_BY_PAGES`.
- `agent_chat.py`: the agent's page (`#/agent`, `web/src/ui/agent/`, pure side `lib/agent.ts`; not a catalog service, so
  `App.tsx` routes it by `AGENT_PAGE`, and the bar's *Ask the agent* opens it): `GET /api/agent/setup` (the model,
  the toolkits, `_SUGGESTIONS`), `/model` (`use_model`, for new sessions) and `/focus`, and how an answer reads as JSON
  (a `step` event per `AgentStep`, `step_json`, then a `turn`, `turn_json`: the answer's markdown through
  `agent.view.answer_tree`, its [n] markers drawn by `Markdown.tsx`'s `MarkContext` as chips that open the call they
  cite, each call's `call_json`, findings and next calls with `call_link`, the page's command each opens),
  and `GET /api/agent/commands` (`commands_json`, also in the setup; a question takes `service` / `target`, `TOOLKIT_OF` mapping a catalog key to its toolkit). The page's `/` list and
  each service's side's Ask the agent list (`ui/Side.tsx`, `state.openAgent`) are `lib/agentCommands.ts`. `AgentChats` keeps one `AgentView` (made from `Settings`
  on first use, or `create_app(agent=)`'s), which answers nothing: it's what each session's own is made like.
- `agent_sessions.py`: the agent's sessions, over the board in `agent/sessions/` (see "Sessions" under "The agent"):
  `GET` / `POST /api/agent/sessions` (every session's `SessionLine` and the day's money; a new one with its question),
  `GET` / `PATCH` / `DELETE .../sessions/<id>`, its `.../ask`, `.../resume` (Go / Smaller / Skip) and `.../stop`, and `POST
  /api/agent/limits`. A question is a `Job` of its own (`_JobTurn` sends `state`, `step`, then `turn` or a `note`), kept by
  `JobBoard.keep` but run on the session board's threads. The page asks for the list again and again
  (`web/src/agentSessions.ts`, signals `sessions` and `agentDay`), and before a first session it loads no agent package.
- **The agent's page** (`web/src/ui/agent/`): `#/agent` is a new session and `#/agent/<id>` one of them, with
  `SessionList.tsx` beside it once there are any (needs you, working, finished; pure side `lib/agentSessions.ts`), and the
  bar counts them (`Bar.tsx`'s `AgentsAtWork`). A plain start before the first question
  (`Start.tsx`: the model and what it reads with each service's badge, the box, questions as rows, the shared checks),
  then the conversation in one column, drawn as the notebook's chat window draws it: each question in a bubble on the
  right (`Answer.tsx`'s `Asked`), and beside the agent's mark its work (`Work.tsx`'s `Trail`: the plan, its thoughts,
  kept per answer by `useConversation`'s `watched`, each helper agent as a card with its own steps, `lib/agent.ts`'s `workBlocks`, `RunningNow.tsx` over the box listing what runs now, `serve --no-helpers` turning helpers off, and each tool call as a sentence, the tool's name only under Behind the scenes, with the
  badges of the services it reads, `parts.tsx`'s `ServiceBadge`: an architecture icon, else a Lucide drawing on its AWS
  category's colour, with what it did, its time and what it found, opening to what it read and returned), live while it
  works (`Working.tsx`) and folded into one line once answered, a citation opening the call it cites; then the answer,
  What to do as a numbered list and one line of numbers; and the model, picked in the question box beside Send (`ModelMenu.tsx`, the button and its menu, whose inside `ModelPicker.tsx` is imported when it opens: `BedrockModels.tsx`, one list with one reach for every model, and `OtherProvider.tsx`; pure side `lib/modelPicker.ts`). Its mark is Nim (`parts.tsx`'s `AgentMark`), never Sparkles; only a new answer's paragraphs move (`aa-ag-reveal`).
  **The Ask drawer** (`ui/agent/AskDrawer.tsx`, in `App.tsx`'s shell as a third column, `aa-asking`, opened and
  shut by the bar's *Ask the agent*, `Bar.tsx`, when `agent/shownFocus.ts` has a thing; `state.ts`'s `askOpen`, kept as `aa-ask`): the agent beside every service's things, runs and lists
  (Home has none). `lib/askFocus.ts` (pure) reads the address into a `PageFocus` from `lib/focusPlaces.ts`'s tables
  (`THINGS`, `RUNS`, `LISTS`: **a new kind of page is a line there**, its kind in `agent_chat.py`'s `FOCUS_PLACES` and its
  questions in `agent/window/drawer.py`'s `_QUESTIONS` / `_WHEN_BAD`) and orders the ready-made checks by it
  (`checksFirst`). **What the page says** comes from the page itself: a `VerdictPanel` tells the drawer its verdict, and a
  list calls `useSays(listSays(...))` (`ui/agent/onScreen.ts`, pure side `lib/onScreen.ts`), also with the thing it
  picked without naming it in the address (`ShownThing`, `withShown`); it goes to the model as `Focus.says`, a quote.
  **A row that can be pointed at** spreads `{...askable(kind, value)}`; `AskPointer.tsx` does the rest: the hover button,
  *Point at something*, and lighting the row a clicked citation is about (`thingsCited`, `data-ask-lit`). A list's grid
  drops a column below 940 px (`tw:@max-[940px]:`), since the panel narrows the page. Each question is sent with it as its
  `focus`, which `page_focus` checks and turns into the agent's `Focus` (with a `place`, so the model reads "the Lambda
  function's page in aws-analyzer's browser tab"), and `/api/agent/focus` answers the drawer's questions
  (`focus_questions`, no model call) and whether it `reads` the service at all; a turn carries its `focus` chips. The page and the drawer share
  `ui/agent/useConversation.ts` (one session, by its ID, followed through its job; the drawer's is the newest about its
  thing, `sessionAbout`) and `Working.tsx`; its left edge drags it wider or
  narrower (`Edge`, `lib/askWidth.ts`, kept as `aa-ask-width`, the shell's `--ask`); a link in an answer opens through
  `ui/agent/opening.ts`'s `OpenLink` context: the drawer's opens one about its own thing in place (`isOnSamePage`).
  `tests/test_server_agent.py` runs it on demo.py's `seed_agent()`, and `tests/test_web_page.py` several sessions at once.
- `cli.py`: `main(argv)`, `free_port` (the next free one when the port is taken), `welcome` (the link, the region in
  use from boto3's session, a warning when `--host` isn't loopback), and `aws-analyzer url` (`show_url`: the link of
  each server running here, `--port`, `--plain`). `running.py` is how `url` knows it, since the token is new each
  run: `serve` writes a `RunningServer` to `<port>.json` in the cache's `servers/` (`servers_folder`,
  `AWS_ANALYZER_SERVERS`'s path or off, which `tests/conftest.py` sets; `.part` then renamed, mode 0600; in
  `KEPT_IN_CACHE`) and removes it when it stops (`forget_server`, only its own pid's); `running_servers` removes the
  file of a server whose process or port is gone, and nothing else. `serve` and `demo` import every service's package
  before they answer (`catalog.load_services`), since threads importing one at once deadlock.
- `demo.py`: `aws-analyzer demo`, the page on acme's made-up account (`demo_account()`, which `/redesign`'s serve.py
  serves too). Its data is demo.py and `tests/fake_*.py`, which the wheel ships in `server/demo_data/` (pyproject's
  `force-include`: a new `fake_*.py` the scene needs goes there; `tests/test_demo.py` checks), so those files run
  installed too: they import nothing from the repo but each other. `leave_aws_behind()` drops the process's AWS settings and
  `refuse_aws()` makes botocore refuse whatever moto didn't answer. `Settings.is_demo` is the catalog's `demo`, the bar's
  *Demo data* mark. A new service's seed goes in `_analyzers`.
- `console_log.py`: what `serve` writes to its terminal unless `--quiet`: `RequestLog` (ASGI middleware, a line per
  request and WebSocket, numbered, the token hidden by `shown_path`) and `install_aws_log` (wraps botocore's
  `BaseClient._make_api_call`, a line per AWS call with its request's number, or the job's thread name), coloured by
  `ConsoleLog` when stderr is a terminal (`NO_COLOR` / `FORCE_COLOR`). Only the CLI installs it.
- **A missing permission** is read from the error's own words: `_kit/errors.py`'s `_aws_refusal(exc)` is what every
  route answers a `ClientError` with (AWS's sentence, plus "needs s3:GetObject" when S3 says only "Access Denied"),
  `web/src/lib/denied.ts` (pure) reads the permission, who, on what and what blocks it, and `ui/AccessNeeded.tsx` draws
  them with the policy to copy. `ui/nim/Said.tsx`'s `<Trouble>` (a page or tab) and `<SmallTrouble class=>` (a line in
  a part of one) show it by themselves, so draw every error with one of them. `permissions.py`'s `READ_PERMISSIONS`
  (the catalog's `permissions`) is what each service's pages read with: a new AWS read adds its permission there, in
  the service's guide and in README (`tests/test_server_permissions.py` compares them).
- **What Nim answers** beside a page's verdict is the page's `answers: list[PageAnswer]`: `page_parts.py`'s `page_answers`
  over the service's pure `analysis/answers.py` (`dynamodb/answers.py`), each a `QuickAnswer` or None, a question the
  facts can't answer, which isn't offered. Nothing is made up, no model is asked, and a healthy thing has none. The page
  passes `asks={asksOf(page.answers)}` to `VerdictPanel`; one that takes a slower read is an address read when it's asked
  (Lambda's `.../why`, `GET /api/stepfunctions/why/<machine>`). `tests/test_nim_answers.py` and `test_nim_more_answers.py` test them (see `/web`'s "Nim").
- `assets.py`: `page_assets()` reads `static/dist/manifest.json` for the built files the page loads, and
  `PageAssets.tags()` is what `index.html`'s `__ASSETS__` becomes; without a build, `MissingBuild` and a page saying
  to run `make web`.
- `static/`: `index.html` (the token, the version and a `<div id="app">`), the services' icons, and `dist/`, the page
  built from `web/` by Vite (`make web`), **committed** so pip installs need no Node.
- `web/` (repo root, not in the wheel): the page in TypeScript and Preact, with `@preact/signals` for state, built
  without Babel (Vite's JSX transform). `src/main.tsx` mounts `ui/App`; `api/` is the client (the token in its header)
  and the server's shapes, `lib/` the pure logic (`route`, `call`, `find`, tested with Vitest beside it), `ui/` the
  components, `state.ts` the signals and the reports already run, `styles/index.css` the stylesheet: Tailwind v4's utilities
  prefixed `tw:` in the components (a part's `aa-` name first, as its hook; a part three or more files draw is a
  constant in `ui/look.ts`, a long class list a constant at the top of its file), no Preflight, the page's colours only
  (`@theme inline` over its variables), and `styles/base.css` beneath them: the variables, the body's type, the
  animations and CodeMirror's `.tok-*` colours (`/web`'s "Styling: Tailwind" says how utilities win where they should). Routes are the hash
  (`#/<service>/<command>?<name>=<text>&run=1`, and `#/<service>/@<kind>/<name>?tab=...` for a thing's own page,
  `lib/route.ts`'s `pageRoute` / `isPage`), so back, forward, reload and bookmarks work. A Lambda function's page
  (`ui/FunctionPage.tsx`; `lib/pages.ts`, pure: `FUNCTION_TABS`, `pageForAction` turns a report's call about this
  function into its tab, `openRoute` / `pageForCommand` send links and old addresses of every Lambda command but `how_it_works`, which has no page yet, to their tab, `lambdaPlaceOfCommand`) has Overview
  (`ui/lambda/OverviewTab.tsx`, pure side `lib/overview.ts`, shapes in `api/function.ts`: the function page as cards
  with sparklines, findings as cards whose calls open their tab, Wired to as boxes each linking to its page
  (`wireTarget`, through `lib/links.ts`: `thingPage(kind, name)` and `arnPage(arn, home)` are the one table of where a thing opens,
  shared by callees, a knowledge base's connections and the API and VPC maps (messaging's map opens the command its server names), and `lib/arn.ts`'s `readArn` the one reader of ARNs; a new kind of thing adds
  a line to each), calls a day with deploys marked and the cost by part, all HTML, no chart library), Performance
  (`ui/lambda/PerformanceTab.tsx` on `server/lambda_performance.py`'s `.../performance?since=`: the verdict, cards,
  every run as a dot in `charts/RunsChart.tsx` (Recharts, lazy-loaded; a drag read from the pointer over the chart's
  box through `plotInset`, since a scatter reports no x, narrows `lib/performance.ts`'s `stretchStats`; a dot opens
  its run in Logs), run-time bins, the memory meter, cold vs warm, containers, findings), Cost
  (`ui/lambda/CostTab.tsx`: the function page's `cost_workings` as a table, then the memory what-if, `memoryWhatIf`,
  pure, anchored on CloudWatch's Compute line and scaled by memory, and by `cpuSlowdown` for code that computes, from
  the `CostBasis` the performance page sends; the size in the address, `memory=`), Code (`ui/lambda/CodeTab.tsx`, on `server/lambda_code.py`: the package's
  files as a tree beside the file in colour, a search like grep, a Python name's definition and uses); Errors (`ui/ErrorsTab.tsx`, pure side `lib/errors.ts`, shapes
  in `api/errors.ts`, reads through `ui/useRead.ts`): `server/lambda_pages.py`'s `.../errors` as a verdict, a Recharts
  chart (`charts/ErrorsChart.tsx`, imported with `import()` when the tab opens, so the first load carries no
  Recharts: calls and failed calls on their own axes, deploys marked, a drag across it narrowing the causes' counts,
  `useDrag` keeping its ends in refs), a lane of dots per cause in HTML lined up by `charts/layout.ts`'s fixed axis
  widths, the causes as a triage list and the picked one in a panel (advice, the failing line from `.../source`, its
  runs through the Logs read and `RunsTab`'s `RunLines`), then the fates and findings, the window (`since=`) in the
  address; Recharts runs on Preact through `vite.config.ts`'s `REACT_AS_PREACT` alias to `preact/compat` (and
  `tsconfig.json`'s `paths`), a chart's several children wrapped in one fragment for `preact/compat`'s types, its
  colours from CSS classes so the theme follows, and every package its chunk bundles listed in
  `server/static/THIRD_PARTY.md`; and Logs (`ui/RunsTab.tsx`, `lib/runs.ts`): `GET /api/lambda_functions/runs`
  (`server/runs.py`: `read_runs` over `LambdaAnalyzer.log_runs`, `run_json`, a request ID searching the last day)
  as a list of runs with chips, the open one's log in a panel beside it (`ui/lambda/RunLog.tsx`, also the Errors tab's:
  each line's level, body and JSON fields from `split_line`, REPORT numbers and failing frame; pure side
  `lib/logLines.ts`). A report's actions reach the page as
  `Action`s (`ActionsContext.run`), so a page decides where a call goes. Home (`ui/Home.tsx`) is the
  search, one service at a time (`/web`'s design: `lib/search.ts` ranks names and reads a pasted `s3://` path, ARN or
  console link; `state.indexes` keeps each service's names for Ctrl K and the "from memory" matches), with the quick
  look beside the results (`ui/QuickLook.tsx`: the picked line's `facts` and what its service's check said about it,
  `lib/attention.ts`) and "Checked so far"; a service's page leads with "Needs attention in <service>"
  (`ui/Attention.tsx`, checked when it opens, kept in `state.attentions`, its report put in `reports` so "See the
  whole report" doesn't run it again); every address
  opens in a tab (`lib/tabs.ts`: leaving Home or "↗ New tab" adds one, moving inside a tab replaces it, a tab's
  right-click Duplicate (`duplicateTab`) puts a second tab of its address beside it, so tabs are picked by place
  (`showTab`, `state.ts`'s `switchToTab`), never looked up by address; the strip draws `stripItems` as far as they fit, `itemsThatFit`, the rest being in `ui/OpenTabs.tsx`'s list, kept in localStorage as `aa-tabs`; pointing at a tab, an open one or a page's, shows `ui/TabTip.tsx`'s hover card, a manual popover in the top layer: a page's tabs say what they answer, show and read from their `about` / `shows` / `reads` in `FUNCTION_TABS` / `KB_TABS`, an open tab its kind and options from `lib/tabTips.ts`'s `openTabAbout`, so a new tab adds its words there); the Appearance menu (`ui/Appearance.tsx`, behind a palette button: Light / Dark / Match system as pictures of the page,
  and a tile per scheme, a tiny app window drawn from `lib/scheme.ts`'s `swatch` colours, `aa-ap-*` classes; `styles/schemes.css`, `aa-scheme`) sets
  `<html data-scheme>`, which swaps the page's colour variables, and the Light / Dark / Auto switch (`lib/theme.ts`,
  `aa-theme`) sets `<html data-theme>`,
  which the page's colours read, and `body[data-jp-theme-light]`, which the reports' do. A report is drawn
  from its blocks (`Report.reports`, `_kit/blockjson.py`) by `web/src/blocks/`: `Report.tsx` picks a component per kind
  (`Shared.tsx`: title, cards, verdict, note, findings, text, next; `Findings.tsx`, pure side `findingParts.ts`: a report's findings as callouts, each CLI command whole with Copy and each command the page offers a button, and an overview's (the catalog's `overview`, its attention check's command, `OverviewContext`) as lines that open; `Table.tsx`, sorting by `sort_values` with the pure
  `table.ts`; tabs), the tool's sentences come as parts (`_prose_parts`: text, money, and calls with their `action`) that
  `actions.tsx`'s `Prose` draws, a call to an offered command running with a click (`ActionsContext`) and any other
  copying, and the notebook-only blocks (`NOTEBOOK_ONLY`: the data fold, Ran with) are left out. A report of
  `FEWEST_SECTIONS` parts or more is laid out in parts (`sections.ts`'s pure `reportLayout`: title, verdict, cards and
  early notes on top; a part per block that names itself, a table's or text's title, a block's `label`, the findings,
  a run of one kind of block kept as one; the next steps under the part; `Parts.tsx`: tabs above the part, ← → ↑ ↓,
  *Show as one page*, kept as `aa-report-view`; the parts are tabs above the part). A command page is one bar (`ui/CommandPage.tsx`, pure side `lib/commandBar.ts`): a switcher to the service's other commands, the parameters the call is about (`splitParameters`), Run and `</>` for the call; the options fold under the bar once a report shows. The side (`ui/Side.tsx`) is a rail of the services' icons beside the open service's pages and commands, each by its title with its name. The button at the rail's foot moves it to the page's other edge (`state.ts`'s `sidePlace`, kept as `aa-side-place`; `lib/sidePlace.ts`); what's fixed to the page's bottom right adds `var(--right-side)` to its `right`, so it stays clear of a side there. A block with no
  component yet, and a chart, is the server's HTML in a box with its service's class (`Html.tsx`, the only
  `innerHTML`; the stylesheet from `GET /api/style/<service>`, once); everything else is JSX. Ctrl K opens the finder (names already read, then commands). **Motion**: a wait shows its service's scene (`ui/scenes/Scene.tsx`'s `<Waiting service=...>`, never a bare "Reading..." line; a new service adds its drawing, and what Nim does in it, to `drawings.tsx` and `styles/scenes.css`, and its icon's `--aa-gesture` to `styles/motion.css`), and things that change place use `ui/motion.ts`'s hooks; a replay of something that happened uses `ui/replay/` (`usePlayhead`, `Player`) over a pure `lib/` timeline, a map's traffic is `ui/Traffic.tsx`'s dots, and Nim, the cloud that is the page's one mascot (`ui/nim/Nim.tsx`, moved by `styles/nim.css`), shows how things went by its weather, a `Mood` from `lib/nim.ts` (`moodOfError`, `moodOfCheck`): `<Scene mood>`, `<Puzzled>`, and `ui/nim/Said.tsx`'s `<Trouble>` for an error in place of a page or tab and `<Nothing>` for an empty place; `ui/nim/Talk.tsx` its answers (question chips under a verdict or error, `lib/nimAnswers.ts`; `VerdictPanel`'s `findings` and `asks`: see `/web`'s "Nim"); the Appearance menu can turn Nim off (`state.ts`'s `mascotShown`, `aa-mascot`; `ui/nim/home/` plays Nim going into its house and coming back), and then `ui/nim/MoodIcon.tsx` draws a plain icon per mood in its place and scenes draw nothing; only `translate`, `rotate`, `scale` and `opacity` move, nothing loops on a page at rest, and reduced motion stops it all (`/web`'s "Motion"). **JSON is always in colour**: written in `ui/JsonEditor.tsx` (CodeMirror, `code/jsonInput.ts`), never a `<textarea>`, folded to read with `blocks/JsonTree.tsx`, and as written with `ui/Coloured.tsx`'s `<JsonText>` in its `<pre>`. **So are commands and code to copy**: `ui/CodeCard.tsx` for a snippet of its own, `<CodeText>` (`ui/Coloured.tsx`) inside another box, in Cascadia Code (`--code`, the same font as `--mono`), shell by the pure `lib/shell.ts`, and a long `aws` command laid out an option to a line by `lib/shellLayout.ts` (so the server sends it on one line, and `CopyButton` copies that). **A log line's level is `ui/LogLook.tsx`'s `<LevelBadge>`** (`<LevelMark>`, its icon alone, in a narrow column) and its text `<LogText>`, which colours its IDs and marks the words searched for (`lib/logText.ts`, pure). **Icons are line icons, never emojis or symbol characters** (▶ ↻ ⬇ ✕ ↗ ⚙ ⚠ ...): use Lucide (`lucide-preact`, already bundled) through `ui/Icon.tsx`'s `<Icon of={...} />` (`alone` for a button that's only its icon, which then needs an `aria-label`), and react-icons only for one Lucide hasn't got (through `preact/compat`, like Recharts, its icon packs imported one icon at a time, listed in `server/static/THIRD_PARTY.md`); a help() group's emoji is drawn as an icon by `ui/GroupName.tsx` (add a new group's mark to its `ICON_OF_MARK`), and AWS services keep their architecture icons from `static/icons/`. **A region is picked with `ui/RegionPicker.tsx`, never a text box or a `<select>`**: flag, place and code per line (`lib/regions.ts`, pure: `REGIONS`, `rankRegions`, `regionIn` for a pasted ARN or link, `closeRegions`, `pickerLines`; a code it doesn't know shows as itself), flags from country-flag-icons' SVGs as data: URLs (`ui/Flag.tsx`, only the countries in `REGIONS`: a new country adds its import there), recent picks in localStorage (`aa-regions`); a command form's `region` option gets it, and a region shown read-only is a `RegionTag`. **A short list is picked from with `ui/OptionMenu.tsx`, never a new `<select>` or `<datalist>`**, whose open list is the browser's own look (`tests/test_style.py` fails on one). **Make each menu for what it holds**: its `MenuGroup`s come from a pure function in the page's `lib/` module on `lib/menu.ts` (`plainOption`, `oneGroup`, `withPicked` for a value the list left out), an option with a `note` that says what picking it means, a `sign` at its right end (a count, a price, a time), `isName` for a name shown as code; `markOf=` draws an icon or a status dot before it, `about=` a sentence on the option pointed at; with 12 options it gets a search box by itself. `LabelledMenu` writes the label before it, `ui/CountMenu.tsx` narrows a list by the values it holds, and `ui/useFloating.ts` keeps an open box in the top layer, inside the window; a DynamoDB attribute's name with `ui/dynamodb/FieldPicker.tsx`, and its comparisons are the pure `lib/comparisons.ts` (by what they read on the Query tab only: an Items filter never goes by a key). **A time to read is picked with `ui/TimePicker.tsx`, never chips or a `<select>`** (a page that counts by whole days through `ui/DaysPicker.tsx` over the pure `lib/dayWindow.ts`: a `DayWindow` of `days` and `until`, which the page's data is too, so its links take `page`; `dayLimits(clock, usualDays, mostDays, keepsDays)` leaves out what can't be read, `keptWindow` carries it from tab to tab, `lastDays` / `daysWords` / `inDays` say it, `PastDays` says settings are as they are now; a list's page is a `ui/ListFrame.tsx`, whose parts ask `useListDays` for its days and wrap each link to a thing in `useInWindow`, and its lister reads `days=` and `until=` through `server/list_windows.py`, keeping each window's read; its server route takes `days=` and `until=`, the last UTC day, read by `_kit/days.py`'s `read_until`): quick picks, a calendar of
  UTC days (a range, or with `allowDays` separate days, at most `MOST_DAYS`), and a box that understands typed text
  (`lib/timeWindow.ts`, pure: `TimeWindow` is `recent` / `span` / `days`; `windowFromArgs` / `windowArgs` for the
  address's since=, until= and days=, `readArgs` for the server's, `understand`, `monthCells`); `marks` underline days
  (the Errors tab's deploys). The Logs read takes days= (`server/runs.py`'s `asked_days`, a read per UTC day). Every class is `tw:`-prefixed (a utility) or `aa-`-prefixed (a part's name, a hook) and every rule
  is scoped to the page's own elements, since report CSS shares the page (an unscoped `[hidden]` rule once hid the
  reports' Copy buttons; Tailwind's Preflight is left out for the same reason); the reports'
  `_DARK_PAGES` rules read `body[data-jp-theme-light]`. `npm run check` is tsc, Biome and Vitest.
  `web/sources.ts` writes `dist/sources.sha256`, a hash of what the build is made from, which `tests/test_server.py`
  recomputes, so a change to `web/` without `make web` fails the tests; CI's "Web page" job also builds it and fails
  when `dist/` isn't what the commit holds. The TypeScript style is `/web`'s.

`tests/test_server.py` tests it with Starlette's `TestClient` on moto, and `tests/test_web_page.py` drives the page in
Chromium with Playwright (pinned in requirements-dev.txt): a module fixture runs the real app on uvicorn, in a thread,
on a free port, over demo.py's S3 and Lambda data in moto, and each test clicks and types through what the page does,
failing on a script error or a Content-Security-Policy refusal. They skip without Playwright's Chromium (`python -m
playwright install chromium`; `AWS_ANALYZER_TEST_CHROMIUM` names another executable, as the cloud session's
`/opt/pw-browsers/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell`), and fail instead
with `AWS_ANALYZER_PAGE_TESTS=required`, which CI's Page tests job sets after installing it. `tests/test_demo_journeys.py`
starts `aws-analyzer demo` as a command and drives the page it serves the same way: every service from Home, and the
journeys that need acme's whole scene (SNS topics, EventBridge rules, a VPC's tabs). The pages in `docs/app/` are its
guide; their screenshots have no `/// caption` (a plain `{ .muted }` line instead), since a clip types a call in a
notebook cell and this page isn't opened from one.

## The PyPI package

- `pyproject.toml` (hatchling) ships `src/aws_analyzer/` as the wheel's `aws_analyzer` package: each analyzer is a
  module there, next to `__init__.py`, which holds `__version__` and re-exports the Analyzer / View / Explorer
  classes lazily through a module `__getattr__` (importing `aws_analyzer` loads no analyzer). A new analyzer needs
  its module name in `__init__.py`'s `_MODULES` (`tests/test_package.py` checks every module is listed) and its
  classes in `__all__`, `_EXPORTS` and the `TYPE_CHECKING` imports.
- Every analyzer imports `._kit` relatively, so it runs only as part of the package.
- The dependencies are `boto3>=1.35.72`, the first release whose service models have every AWS operation the
  analyzers call (Bedrock's `ListKnowledgeBaseDocuments`; a call to a newer operation means raising it; otherwise
  keep it low, so installing doesn't upgrade the boto3 a SageMaker image ships with), and the agent's packages:
  deepagents, langchain-openai, langchain-aws, langgraph-checkpoint-sqlite and mcp, and the web page's fastapi and
  uvicorn (`aws-analyzer serve`), with opentelemetry-api capped below 1.46 (FastAPI's telemetry calls its `get_logger()`
  as 1.45 takes it; lift the cap once FastAPI follows). Dependabot's
  `versioning-strategy: increase-if-necessary` bumps the `==` pins in requirements files but leaves `>=` floors alone.
- Optional packages are extras: `data` (pandas, pyarrow), `files` (the S3 file readers), `notebook` (IPython,
  ipywidgets, tqdm), `sandbox` (deno, for the agent's `LocalSandbox`), `demo` (moto, for `aws-analyzer demo`; not in `all`), and `all`; `agent` is empty, kept so
  `pip install "aws-analyzer[agent]"` still works. A new optional package goes in one of them as well as in README's install lines.
- PyPI shows README.md, through `hatch-fancy-pypi-readme`, which points its relative links and pictures at GitHub
  and turns `> [!NOTE]` callouts into bold labels (PyPI renders neither). `twine check --strict` with
  `readme-renderer[md]` checks that it renders.
- Releasing: `/release` (`.claude/skills/release`). `release.py bump` moves `CHANGELOG.md`'s `## [Unreleased]`
  entries under the new version and sets `__version__` to match (`tests/test_package.py` checks the changelog has
  an entry for `__version__`); that goes through a release pull request, and then a GitHub release tagged
  `v<version>` on its merge commit, with `release.py notes` as the notes. `.github/workflows/release.yml` builds,
  checks, installs the wheel and imports every module, refuses a tag that doesn't match `__version__`, and uploads with PyPI
  trusted publishing from the `pypi` environment (no token stored). A version can be uploaded only once.

## Tests

- `tests/conftest.py` puts `src/` on `sys.path` so tests import the analyzers from the package
  (`from aws_analyzer import s3`, `from aws_analyzer.dynamodb import ...`) the way an installed notebook does, and
  sets fake AWS credentials plus `AWS_DEFAULT_REGION=us-east-1`. The run fails if a module also loads under its bare
  name (`import s3`): its classes would be a second copy that `isinstance` doesn't match.
- One test file per analyzer. Pure functions are tested directly; AWS-backed methods use an `aws` fixture wrapping
  `moto.mock_aws()` and fixtures that seed a bucket / table. A new AWS service needs its moto extra added to
  `moto[...]` in `requirements-dev.txt`. `_kit` is tested through the services, and `tests/test_kit.py` covers what
  no service reaches in normal use (a block nothing draws, `_base_css`'s checks on a restyle, each error kind
  `@_friendly_errors` meets on a toy View, that `prices=` given to one analyzer changes no other's, and the windows'
  guards on a toy `_Window`: a command that can't run, an error the window doesn't say).
- Bedrock has little moto support (moto 5.2 only creates / gets / lists / deletes knowledge bases), so
  `tests/test_bedrock_kb.py` uses botocore `Stubber` with injected clients:
  `BedrockKBAnalyzer(client=agent, clients={"bedrock-agent-runtime": ..., "bedrock-runtime": ..., "bedrock": ...})`.
  Stubber answers in the order calls are queued and checks each request against the service model; set
  `core.max_workers = 1` when a test lists several knowledge bases. moto is only used for the S3 bucket behind
  `unsynced()` and the file reports. For the same reason the Bedrock seeder in `.claude/skills/demo/demo.py` returns
  fake clients (`_FakeAWS`, which validates requests and responses against the service model) that `demo.py` passes to
  the analyzer; only the buckets are moto (support-docs' files match its document records, plus a few in each state the
  explorer shows, and `file_chunks` answers a Retrieve limited to one file). The explorer window's tests use a `World`:
  `Fake` bedrock-agent and bedrock-agent-runtime clients (any order, checked against the service model) over a moto
  bucket, with `holds` (a `threading.Event` per operation) to hold calls back for the background tests inside
  `asyncio.run`, and `errors` to make one fail.
- SageMaker: moto covers notebook instances (with an old instance-type list: no `ml.g5`), lifecycle configs,
  domains and STS, so `tests/test_sagemaker_env.py` uses it for notebook instances. moto has no `ListApps`,
  `DescribeApp` or spaces, so the Studio and `running()` tests use `Stubber` on injected clients
  (`SageMakerAnalyzer(clients={"sagemaker": ..., "sts": ..., "cloudwatch": ...})`, `max_workers = 1`), and
  `write_root()` / `fake_machine()` build the fake machine. demo.py's `seed_sagemaker_env()` returns fake clients
  and a fake root with sparse files, so the disk shows gigabytes without writing them, and conda environments and
  kernels (`_seed_python_envs`, linked into the home folder from outside it so `disk()` stays as the docs show it, with
  a `_run` that makes environments without downloading). The environment tests build a notebook instance's
  (`notebook_envs()`) and run `new_env()` with `Runner` as `core._run`.
- OpenSearch: moto covers domains (`create_domain`, `describe_domains`), so `tests/test_opensearch.py` uses it for
  them, but not `DescribeDomainHealth`, Serverless without a KMS key, `GetAccountSettings` or access policies, so
  Serverless, CloudWatch, STS and Bedrock come from a `Fake` client (like `test_bedrock_chat.py`'s) passed in
  `clients=`. The REST side is `tests/fake_opensearch.py`'s `FakeCluster`, passed as `OpenSearchAnalyzer(http=...)`:
  an in-memory OpenSearch that answers `_cat/indices`, mappings, settings, `_count`, k-NN `_search` with
  OpenSearch's score formulas, `_stats`, `_cluster/health` and `_plugins/_knn/stats` (`serverless=True` refuses the
  cluster-level ones, like Serverless; `scale=` makes counts report millions of documents for the demo).
  demo.py's `seed_opensearch()` imports it from `tests/` and returns an `http` router over a cluster per endpoint,
  with fake Serverless, CloudWatch, STS and Bedrock clients (a toy embedding model that knows four topics).
- Lambda: moto covers functions, versions, aliases, resource policies, event source mappings, function URLs,
  CloudWatch (`Sum` and `Maximum`, not percentiles, so the analyzer reads neither) and Logs, so
  `tests/test_lambda_functions.py` uses it, through `clients={"lambda": factory}` (a client per region): the factory
  wraps moto's client in `Patched`, which answers what moto lacks (`GetAccountSettings`,
  `ListProvisionedConcurrencyConfigs`, `GetRuntimeManagementConfig`, `Concurrency` in `GetFunction`, AWS-shaped
  function-URL policy statements, which moto writes outside `Condition`) with functions checked against the service
  model. `core._download` is replaced, since moto doesn't serve the package link. demo.py's
  `seed_lambda_functions()` does the same, and also patches the Logs client's log sizes and `urllib.request.urlopen`
  for the packages; its logs are orders-etl's text logs (with INIT_START lines on cold starts) and report-api's JSON
  ones (`_report_api_logs`), timed with `_epoch_ms` (moto keeps naive UTC, which `.timestamp()` alone would read as
  local time). The explorer window's tests build `LambdaExplorer(core=core, mode="widgets")` on the same moto data,
  click and type through it like the KB explorer's (`seed_runs` adds runs to a stream of their own), and drive the
  background path and Live inside `asyncio.run`, with `filter_log_events` held back by a `threading.Event` through a
  `Patched` Logs client (`clients={"logs": ...}`) and `_LIVE_SECONDS` made short. `map_code()` is tested on `APP`, a
  three-file package that does most of what it follows, and `how_it_works()` and the Code tab's How it works on `HOW`;
  demo.py's `support-agent-actions` has `AGENT_SOURCES`, a Bedrock agent action group that sets off its findings.
- Step Functions: moto has state machines, but its execution histories are canned, so `tests/test_stepfunctions.py`
  uses `tests/fake_stepfunctions.py`: `FakeStepFunctions` and `FakeCloudWatch` (every request and answer checked
  against the service model, `denied` to refuse an operation) over `scene(now)`, acme's four state machines, their
  executions and their `AWS/States` numbers, each history built event by event by `History` (each event's
  `previousEventId` pointing at its cause, as Step Functions writes them; `lambda_task`, `sdk_task`, `map_state`,
  `fail`). A failed Lambda step's run is read from moto (`orders-etl` and `lambda_lines()`), through a real
  `LambdaAnalyzer` passed as `lambda_core=`. demo.py's `seed_stepfunctions()` uses the same scene.
- API Gateway: moto covers both clients (the `apigateway` and `apigatewayv2` extras) but for apigatewayv2's
  `GetAuthorizers` (the analyzer reads each authorizer by ID with `GetAuthorizer`) and any API Gateway metrics, so
  `tests/fake_apigateway.py` seeds acme's six APIs in moto (`seed(now)`: their access logs, and orders-etl's runs
  behind the newest 504 and 502) and answers GetMetricData with `FakeCloudWatch` over `traffic()` (`holds` and
  `denied` as in the other fakes). demo.py's `seed_apigateway()` uses the same, and
  `.claude/skills/demo/apigw_explorer_shots.py` makes the guide's `apigw-explorer*` figures in a real JupyterLab.
- Athena: moto's Athena keeps no query history, failures or statistics, so `tests/test_athena.py` uses
  `tests/fake_athena.py`: `FakeAthena` and `FakeGlue` (fake_stepfunctions' `_Checked`: every request and answer
  checked against the service model, `denied` to refuse an operation) over acme's workgroups, a week of queries whose
  times don't depend on the hour, tables in each state the findings know and four crawlers, and `seed_buckets` for the
  tables' folders in moto's S3. demo.py's `seed_athena()` uses the same.
- SQS, SNS and EventBridge: moto covers all of it, CloudWatch's `AWS/SQS`, `AWS/SNS` and `AWS/Events` numbers
  included (put with PutMetricData), so `tests/fake_messaging.py`'s `seed(now)` makes acme's queues, topics, rules and
  functions there (a subscription waiting for confirmation is marked in moto's backend, which confirms them all).
  demo.py's `seed_messaging()` uses it, and `shots.py` makes the guide's `msg-*` figures from it.
- `tests/test_bedrock_chat.py` uses `Stubber` for the requests the analyzer sends, and a `Fake` client elsewhere
  (answers in any order, checks every request, response and stream event against the service model, and has no
  method for an operation without a handler, like an old boto3). The window's tests build it with `mode="html"`,
  replace `view._display`, and click and type through the widgets in Python (ipywidgets is in
  `requirements-dev.txt` for this). The Test tab's background run is tested inside `asyncio.run`, with a handler held
  back by a `threading.Event`, as the explorer's tests do (a sweep's too); `python_script`'s output is run with `exec`
  against a `Fake` client put in `sys.modules["boto3"]`. `save_runs()` / `load_runs()` tests `monkeypatch.chdir` into
  `tmp_path`.
- `tests/test_agent_forgiving.py` asks every service's tools for a thing in capitals and with a typo (a new tool that
  takes a name gets its line in `NAMED`), and `tests/test_agent_searches.py` its log, S3 and code searches, both on
  `tests/agent_world.py`'s `demo_agent_tools`, the evals' demo account.
- `tests/test_agent.py` runs the tools on moto (with `test_lambda_functions`' `create`, `put_logs` and
  `lambda_clients`, whose `policies=` gives a function the resource policy `s3_triggers` reads; the `buckets` fixture
  uploads its files before it sets a bucket's notifications, so moto doesn't try to run the function), a toy `Notes` toolkit with no AWS behind it to show what a new service's toolkit plugs into, and
  the agent loop with `scripted(...)`, a LangChain chat model that answers with AIMessages in
  turn (`calls(...)` for tool calls, `says(...)` for text) and records the tools it was given and the messages it was
  sent; `Folder` is a workspace for the tests (a folder, each run a subprocess: no sandbox), and the `pyodide` fixture
  downloads Pyodide's files once for the tests that run `LocalSandbox` for real (into `AWS_ANALYZER_TEST_PYODIDE` when
  it's set, so a second run reuses them; skipped without Deno or the internet); `test_asking_through_azure_openai` runs `AzureChatOpenAI` itself over an `httpx.MockTransport` that answers as
  Azure does. `tests/test_agent_evals.py` checks the eval set
  (`.claude/skills/agent-eval`: `bank/`, over a hundred questions about demo.py's data, a module per service;
  `grading.py`, pure; `world.py`, every toolkit's data seeded per run; `runner.py`, questions asked in parallel, a
  process each since moto's mock is process-wide; `report.py`): every case is played by `standin.py`'s `Follower`, which
  makes the case's own `route` of calls and gives its `right` answer, so a change to a tool's result or to demo.py that
  leaves a case unanswerable fails there; the evals themselves need a real model, so run `/agent-eval` before
  and after changing the agent's prompt, toolkits or grounding.
- UI tests build the View with `mode="text"` and assert on `capsys` output through a small `run(capsys, fn, ...)`
  helper. Each service's help test checks that `set(_commands(<Service>View))` is what its `_GROUPS` list.
- `tests/test_s3_explorer.py` builds `S3Explorer(mode="widgets")` without a kernel (ipywidgets works without one),
  clicks with `button.click()`, sets text boxes' `.value`, sends the path box's Enter with
  `_handle_custom_msg({"event": "submit"}, [])`, sets `_CLICK_GRACE` to 0 (on `s3.explorer.listing`, the module that
  reads it), and reads the right pane as blocks in `x.shown`.

## Docs and dependencies

- `README.md` is the user documentation: per service, a quick start, a command table, the pure functions, cost
  notes and IAM permissions. Update it together with the analyzer.
- `CHANGELOG.md` ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/)): every change a user would notice adds a
  bullet under `## [Unreleased]`, in Added / Changed / Fixed / Removed, written for someone upgrading and readable
  at a glance: the service's emoji, a bold headline of a few plain words and the pull request link
  (`- 🤖 **Agent: asks before a big read** ([#148](...))`), then at most three one-line points under it, each one
  fact (what you can do now, the call, how to turn it off). Details go in README and the guide, never into the
  bullet; `**Breaking**:` first when a notebook would have to change. The emojis and the rules are in
  `.claude/skills/release/SKILL.md` step 3. Tests, CI, refactors and docs edits get none.
- **Every pull request that changes `src/aws_analyzer/` shows screenshots** of what a user sees, in its description's
  `## Screenshots` section (`.github/pull_request_template.md`): each report or window it touches, Before and After
  for a change, in light mode only (no dark-mode pictures), each captioned with the call that drew it. The
  Screenshots workflow (`.github/scripts/check_screenshots.py`) fails a pull request without a picture there,
  unless "No screenshots: nothing a user sees changed" is ticked (tests, CI, refactors; release and Dependabot
  branches are exempt), and `release.py notes` copies them into the GitHub release. Draw a report on demo data with
  `/demo <service> '<call>' --html <scratchpad>/x.html` and screenshot the page with Playwright (984 px wide, like
  the guides' figures); a window with its `*_shots.py`. A changed docs figure is linked at the branch's head commit
  (`https://raw.githubusercontent.com/utkarsh5026/aws-analyzer/<sha>/docs/images/<name>-light.webp`). Other pictures,
  when you can't attach files to the description, go in one commit adding `.github/pr-screenshots/<name>.png`,
  linked at that commit's SHA the same way, and the next commit removes the folder, so `main`'s tree never holds
  them (pull requests merge with a merge commit, which keeps the SHA reachable). `CONTRIBUTING.md`, `SECURITY.md` and the
  issue and pull request templates in `.github/` are for outside contributors; keep them in line with these rules.
- `docs/` is the guide site: Markdown built by MkDocs with the Material theme (`mkdocs.yml`, versions pinned in
  `requirements-docs.txt`) and published to GitHub Pages by `.github/workflows/pages.yml` on pushes to `main`;
  pull requests only build it, with `--strict`. `use_directory_urls: false` keeps the pages at `s3.html`, ... so
  README links and old links still work. The nav has a tab per part (`navigation.tabs`):
  **The app** is `docs/app/`, a page per service or topic (`app/lambda.md`, `app/start.md`, ...; pictures as
  `../images/...`), which leads the site because the browser is where people start; **In a notebook** is `notebook.md`
  (the first report, how a report reads, `#pattern`, time zones, `#timezone`, themes, `#themes`) and the notebook
  guides at the top level, one per service and one per explorer window. A service on the page only (ECS, Glue jobs, RDS,
  Redshift, IAM, CloudWatch Logs) has just its `app/` page. An app page opens with its eyebrow, an H1 that says what
  the reader gets, a `.lede` and, from three questions up, a `.quick` list; no video, no clip and no `/// caption`.
  `browser.md` is the one long page `docs/app/` came from: out of the nav and the search, it only sends an old
  `browser.html#section` to the page that has it now (`tests/test_docs_site.py` checks each is there), so a section that
  moves or is renamed changes its line there. `index.md` is the home page, with no sidebars: the promise and the one
  command (`.hero`), the app itself (`.shot`), from a failure to its line (`.walk`, a `.step` each), what's coming
  (`.pair`), a line per service with the question it answers (`.svc`), lines from real reports beside the AWS data they
  read (`.tr`), what it never does (`.never`) and the way to the notebook (`.cta`). Its pictures of the app, README's too, are
  `images/site-*`, made by `.claude/skills/demo/site_shots.py` on the demo account, and the pictures in `docs/app/`
  `images/browser-*`, all made by `browser_shots.py` beside it (`FIGURES`: each figure's address and clicks, light and dark from one
  visit; it sets their `width=` and `height=` too). Remake them when a page changes its look, `browser_shots.py <name>`; a new figure is a line there. A new
  service gets its `docs/app/<service>.md`, its `docs/<service>.md` when it has a View, a line in `index.md`'s `.svc`
  list, entries in `mkdocs.yml`'s `nav`, its icon's line in `extra.css`'s navigation rules and a row in README's Services table. Each service shows its AWS Architecture icon (`docs/images/aws/<service>.svg`, the 64 px service icon from
  AWS's [icon package](https://aws.amazon.com/architecture/icons/), copied unchanged, never recoloured or
  cropped) on its home-page line, in its guide's eyebrow, and in README's Services table;
  a new service copies its icon in from the package. `index.md` ends with a script that forwards old `/#section` links that aren't there: the three
  that moved to `notebook.html`, any other to `s3.html` (it was the S3 guide once). A guide's building blocks: section headings keep explicit ids
  (`## Permissions { #permissions }`) because README and other pages link to them; code blocks are fenced with a
  language and an optional `title="IAM policy"`; callouts are `!!! note ""` / `!!! warning ""`, troubleshooting
  entries `??? question "..."`, card grids `<div class="grid cards" markdown>`, the set-up steps
  `<div class="steps" markdown>` and the command reference `<div class="ref" markdown>`; `docs/stylesheets/extra.css`
  styles them. The site looks as the app does in its White scheme, the app's own default (`web/src/styles/base.css`), so a
  change to that scheme or to the app's type changes them here too: white paper (`--aa-page`), near-black ink (`--aa-ink`) that is also
  the accent (`--aa-accent`: links, underlined, and the primary button), a green-black page in dark mode; colour only for what it says:
  highlighter amber (`--aa-mark`, `<mark>`) for what a report wants noticed, and the services' own icons; Geist for all text (headings at 600,
  `.85rem`, paragraphs under 40rem) and Cascadia Code for code (`theme.font`). Words and ruled lines first, boxes second: no stripe down an edge,
  no tint behind a note, no pill round a word, no capitals on a label, no shadow at rest, no gradients, no blue or violet. What's boxed
  is a screenshot, code and a button, each with round corners; callouts, questions, folds, tables, card grids and `p.part` sit between
  hairlines. The tour player (`tour.css`, `tour.html`) uses the same type, and the navigation carries each service's AWS icon
  (`a.md-nav__link[href=...]::before`; a new guide adds its line). Line-drawn icons are `--aa-i-*` masks. Each sidebar has a button that folds it to a thin rail (`docs/javascripts/sidebars.js`, the "Folding the
  sidebars" rules in `extra.css`): the navigation to its icons, the contents to a dot per section (the active one
  in ink), each link's name its tooltip; the choice is kept in localStorage (`aa-nav`, `aa-toc`) and put back before
  the page is drawn by `overrides/main.html` (`theme.custom_dir`), and only where the sidebars sit beside the page.
  Its motion is in `docs/javascripts/motion.js` (`extra_javascript`) and the Motion section of `extra.css`: a guide's opening rises in, what's below the fold rises as it's scrolled to (`.aa-reveal` / `.aa-in`, a group's items one after another by `--aa-i`), the highlighter sweeps over each `<mark>`, a bar under the header shows how far through the page you are, and a click on a screenshot opens it full size. All of it is short and small, nothing is hidden unless the script has put `.aa-motion` on `<html>`, and `prefers-reduced-motion` turns it off. A guide opens with its
  eyebrow (icon, service name, module as code), an H1 that says what the reader gets ("Find out which Lambda failed,
  and why, without the console"), a short `.lede` and the `pills` it promises. Write for a data scientist: the
  question they have first, then what the page lets them do, in plain words. A guide reads in layers, so a reader who
  skims still gets the point: `## Start here { #tour }` is a `<div class="quick" markdown>` of the reader's questions
  in two or three small groups, each a label marked `{ .qgroup }` over a list, a line per question:
  `-   [The question?](#section) `ui.call()``, the call on the right, or under the question when it's long (over 26
  characters, `` `...`{ .long } ``), or `<span class="how">what to click</span>` for a window; a window's
  `explore()` is a group of its own, "Rather click?"; each section opens with its takeaway in one sentence marked
  `{ .gist }`; detail most readers can skip (the offline install, options, how it works inside, every filter) goes in
  `??? more "what's inside"` folds; the one thing that costs money or loses data if missed is `!!! tip "Worth
  knowing"`; and `<p class="part">` marks where the guide ends and reference begins (the data in Python, cost,
  permissions, troubleshooting, the command reference). Keep a visible paragraph under about 60 words.
  A screenshot is two images and a caption:
  `![alt](images/<name>-light.webp#only-light){ width="984" height="..." loading=lazy }`, the same line with
  `-dark` / `#only-dark` (Material shows the one for the reader's theme), then `/// caption` ... `///`.
  The screenshots (`docs/images/*-{light,dark}.webp`) are the tool's own output, made by
  `.claude/skills/demo/shots.py` from the "acme" scenes the guides are written around (S3, DynamoDB) and demo.py's
  fake Bedrock, SageMaker and OpenSearch, and demo.py's Lambda functions: `shots.py <name>` remakes one figure and sets
  the `height=` of both its images (`CHROME=/opt/pw-browsers/chromium_headless_shell-*/chrome-linux/headless_shell` in
  a cloud session). The figures are drawn in Liberation Sans, what Helvetica becomes on Linux; a cloud session's
  `/etc/fonts/conf.d/56-prefer-inter.conf` makes the system fonts Inter, which is wider, so point `FONTCONFIG_FILE` at
  a copy of `/etc/fonts/fonts.conf` that includes every `conf.d` file but that one (an unchanged S3 figure then comes
  out as committed).
  The explorer is a live widget, so its figures (`explorer`, `explorer-docx`, `explorer-buckets`, and `explorer-tour`,
  an animated WebP of a pointer clicking through it, all in `s3_explorer.md`) come from `explorer_shots.py`, which
  runs it in a real JupyterLab with Playwright (`pip install jupyterlab playwright`). The chat window's figures
  (`chat-*`, in `bedrock_chat.md`) come from `chat_shots.py` the same way: it opens the window on demo.py's fake
  Bedrock, types and clicks through it, and sets the heights with `shots.set_height`, and so do the knowledge base
  explorer's (`kb-explorer*`, in `bedrock_kb_explorer.md`), from `kb_explorer_shots.py`, and the Lambda explorer's
  (`lambda-explorer*`, in `lambda_explorer.md`), from `lambda_explorer_shots.py`, and the other explorers' from their
  `*_explorer_shots.py`, each in its `<service>_explorer.md`, and the agent's chat window's
  (`agent-chat*`, in `agent.md`), from `agent_chat_shots.py`, which
  plays a scripted model over demo.py's Lambda functions. The agent's 🔌 mcp panel (`agent-mcp*`, in `agent.md`) comes from `agent_mcp_shots.py`, which runs `tests/fake_mcp_server.py` as a real stdio server beside the notebook. Every window also has an animated tour like
  `explorer-tour` (`lambda-explorer-tour`, `kb-explorer-tour`, `sfn-explorer-tour`, `apigw-explorer-tour`, `msg-explorer-tour`, `ddb-explorer-tour`,
  `chat-tour`, `agent-chat-tour`, the last with the agent's scripted model), at the top of its window's guide
  after the intro, from `tour_shots.py`: a drawn pointer clicks and types through
  the window on the same demo data, each visit a `play_*` function. Remake the affected figures and tours when
  a report's or window's look changes, and check their captions and alt text still match, in the guides and in README,
  which shows `lambda-explorer-tour` as a `<picture>` that switches to the `-dark` file in dark mode, as it does the `site-*` ones.
- Each service's guide has a video tour in its "Watch it run" section (`{ #video }`, before Set up): the player,
  `docs/javascripts/tour.js` (with `docs/stylesheets/tour.css`), types each call into a notebook cell, runs it and
  scrolls through the figure's screenshot under captions, light or dark with the page, and `docs/tour.html?service=`
  shows it full window. The tours are written in `.claude/skills/demo/tour_video.py` (`TOURS`, a `Cell` per figure in
  `shots.py`, so the code typed is the figure's own call) and saved as the player's data, `docs/javascripts/tours.js`
  (each explorer's guide has one too, `<service>_explorer` (`lambda_explorer`, ...): its cells show the window's
  screenshots, so each says its `code`, the `explore()` call or the window's own command (`x.logs(...)`) that shows
  that view, and `Tour.window` names the window's variable for the end card)
  (`--data`; `tests/test_tours.py` fails when it's stale); the same script exports each tour as an MP4,
  `docs/videos/<service>-tour-{light,dark}.mp4`, frame by frame through ffmpeg. After remaking a figure a tour shows,
  run `--data`, check its captions still say what it shows, and remake that service's MP4s.
  Every screenshot a guide shows also has a short clip (`docs/javascripts/clips.js`, `window.AA_CLIPS`, written by the
  same `--data` with `clips()`): the player one cell long, typing a call and scrolling the screenshot under the guide's
  own caption, a call it opens with left out (`without_leading_call`; a caption that's only the call leaves none) and
  cut into `caption_parts`. A report's clip (`report_clips`) types its figure's call, with its service's tour's
  variable and notebook; a window's (`window_clips`) types the call that opens its window, from `WINDOWS` (a name
  prefix each: a new window adds a line), and one not in its `as_opened` begins with `AFTER_CLICKS` ("Opens the
  window, shown here a few clicks in") while the call is typed. Figures drawn in another theme (`Figure.theme`) and
  the animated tours (`is_animated`) get none. `tour.js`'s `initClips` shows each clip in its picture's place
  (`showClips`: the picture stays in the page, hidden, for readers without the script; a clip's `Player` is made when
  it comes within `CLIP_NEARBY` of the screen), and it plays while half of it is on screen (`playOnScreen`, which the
  guide's tour uses too: it pauses when scrolled away or the tab is hidden, a pause the reader clicked is `held`, and
  an ended video keeps its last frame). With "reduce motion" nothing plays by itself: the picture stays and a
  ▶ Watch it run pill at the start of its caption plays the clip in its place (`clipButtons`, `openClip`, with a ✕),
  the picture coming back when it ends, on ✕ or on Esc (`closeClip`). A new figure or a changed caption only needs `--data`
  (`tests/test_tours.py` fails when clips.js is stale or a screenshot has no clip).
- The Watch page's video (`docs/videos/watch-catches-a-failure.mp4`, and its poster beside it) is
  `.claude/skills/demo/watch_video.py`'s: the real page on the demo account, filmed while an execution fails. Remake it
  when the wall, a notice or a state machine's Failures tab changes its look.
- The notebook overview opens with a video (`docs/images/hero-demo.mp4`, its last frame `hero-poster.webp`), made with Remotion in
  `hero-video/` (scenes in `src/scenes/`; `npm run render` writes both, `npm run figures` copies the guide's pictures
  into its ignored `public/`). `motion.js`'s `heroVideo` plays it once on every visit and again on
  a click, only once the page has loaded and while it's on screen in a tab in front; `remotion.config.ts` keeps it H.264 level 4.0 with 4 reference frames, which every decoder plays; the `.nb` cell beside it shows instead on a narrow screen or with reduced motion. Remake it when a report it
  shows changes. Remotion's agent skills stay out of git (`npx remotion skills add`). In a cloud session Remotion
  starts Chrome with `--no-proxy-server`, so the Google fonts time out: pass `--browser-executable` a wrapper script
  that drops the proxy flags and adds `--proxy-server="$HTTPS_PROXY"` (the browser's NSS store already trusts the
  proxy). Check the result with `ffprobe` (`level=40`): if the config's ffmpeg override didn't apply, re-encode with
  `-profile:v high -level:v 4.0 -x264-params ref=4:keyint=90:min-keyint=30 -movflags +faststart`.
- Versions in `requirements-dev.txt` (which also pins `build`, `twine` and `readme-renderer[md]` for the package
  checks) and `requirements-docs.txt` are pinned and updated by Dependabot; mkdocs is intentionally held back at 1.x (2.0 drops the plugins and
  themes Material needs). `ruff.toml` selects `E4`, `E7`, `E9`, `F` (real errors) and the "Code style" rules ruff
  can check (`B006`, `BLE001`, `ERA001`, `C901`, `PLR0912`, `PLR0913`, `PLR0915`), listed explicitly so ruff upgrades
  don't change them; there is no formatter, and lines run to about 120 characters.
