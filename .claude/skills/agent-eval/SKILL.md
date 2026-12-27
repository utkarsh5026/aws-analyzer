---
name: agent-eval
description: Measure how well the agent (src/aws_analyzer/agent/) answers - ask one or more real models over a hundred questions (or your own) about demo.py's data on every service, many at a time, and grade each answer on the facts it states, what it gets wrong, the tools it calls and what in it no tool returned, with a scoreboard per service and an HTML report. Use before and after changing the agent's prompt, toolkits, tools' results, grounding or model handling, to show the change helped and broke nothing, to compare models, or to see whether a model works at all.
argument-hint: "[--model openai:gpt-4.1,bedrock:sonnet | demo] [--cases s3,trap] [--repeat 3] [--workers 8] [--max-cost 20]"
allowed-tools: Bash(.venv/bin/python .claude/skills/agent-eval/evals.py:*), Bash(python .claude/skills/agent-eval/evals.py:*)
---

# Agent eval

`evals.py` seeds demo.py's data in moto (fresh for every question), asks the agent the questions in `bank/`, and grades
the answers. The data is made up and known, so every case has a right answer on any day. Only the model is real.

```bash
E=.claude/skills/agent-eval/evals.py
.venv/bin/python $E check                                            # no model: can every case be passed?
.venv/bin/python $E run --model openai:gpt-4.1 --cases which-failed,s3-space --show      # a first, cheap look
.venv/bin/python $E run --model openai:gpt-4.1,bedrock:sonnet --profile dev --workers 8 --max-cost 20
.venv/bin/python $E run --model openai:gpt-4.1 --wordings all --all-tools                # the most questions
.venv/bin/python $E run --model openai:gpt-4.1 --ask "Which Lambda failed last night? | orders-etl"
.venv/bin/python $E run --model openai:gpt-4.1 --questions mine.txt
.venv/bin/python $E run --out <file>.json --resume ...               # carry on one that stopped
.venv/bin/python $E compare before.json after.json
.venv/bin/python $E report <file>.json
```

Arguments: `$ARGUMENTS`, passed to `run`. With none, run every case once with the environment's model.

How many questions are asked is cases × wordings × `--repeat` × models. `--cases` takes names, areas (`lambda`, `s3`,
`stepfunctions`, `bedrock_kb`, `apigateway`, `dynamodb`, `opensearch`, `messaging`, `vpc`, `sagemaker`, `mixed`) and kinds (`fact`,
`trap`); `list` shows them. Real models cost money: start with a few cases, and give `--max-cost`. A model whose price
isn't known needs `--price model=input,output` ($ per 1M tokens) for that, or the run stops after the first answers.

Every answer is saved as it comes, in `agent-evals/<time>.json` (git-ignored) unless `--out` says where, and an HTML
report is written beside it. The run stops after eight errors in a row (a wrong key, a spent quota). `--resume` keeps
the answers in `--out`, asks what's left and asks again what ended in an error (a rate limit: use fewer `--workers`).


These questions are fixed, on demo data. To test the agent on what's true in a real account now, with questions a model
writes, use Agent Lab (`agent-lab/`, a site of its own).

## The model

`--model` takes what `AgentView(model=)` does (`openai:gpt-4.1`, `anthropic:claude-...`; `azure` with the
`AZURE_OPENAI_*` variables set), or `bedrock:<name or ID>`, made with your real AWS credentials (`--profile`,
`--region`) before moto starts, so only Bedrock's calls leave moto. Several, comma-separated, are scored side by side.
Without `--model`, the environment picks one as `AgentView()` would. If no model can be set up here (no key, no AWS
account), say so and stop: don't report the scripted model's scores as the agent's.

`--model demo` is demo.py's scripted stand-in: it answers every question with the same health table, so it passes a
few Lambda cases and fails the rest. Use it only to see the harness run.

By default a case's agent has only the tools of the services the case names. `--all-tools` gives it every service's
tools and data, as `AgentView()` has: harder, since it must also pick the right service, and dearer, since every
request carries every tool's description.

## Grading

A run passes when the answer (its text and its findings' messages):

| Check | From the case | Fails when |
|---|---|---|
| facts | `must`, regexes | one isn't matched: the answer left out something a right answer states |
| wrong | `must_not`, regexes | one is matched: it said what a wrong answer says (the injected code, a cause for a function that isn't there) |
| tools | `tools`, regexes of tool names | it never called one (a cause given without reading the logs) |
| calls | `max_calls` | it took more tool calls than a sensible route |
| grounding | the agent's `check_grounding()` | the answer it gave has a name, ID, number or region no tool returned, "none" over an incomplete read, or a citation ("[9]") that names no tool call |
| error | | the model or the loop failed, in any question of a conversation |
| summary | `window` | the conversation was never summarized, so the run tested nothing |

Regexes can be wrong: before you say a model fails a case, read its answer (`--show`, or the report, which has a right
answer beside it). When a right answer in other words failed, loosen the case.

Your own questions have no right answer to check, only the facts you give after `|` (comma-separated regexes); without
any, a pass means no error, nothing made up and at most 25 tool calls. Read the answers.

The **likely range** beside a pass rate is where the true one probably lies (95%). It counts different questions, not
runs, so `--repeat` doesn't narrow it and `--wordings all` does. Two models whose ranges overlap may be equally good.

`long-conversation` asks seven questions before the one it grades, with the model taken to hold only 16,000 tokens, so
deepagents has to summarize on the way; its cost, tokens and seconds are the whole conversation's.

## Comparing a change

Models vary run to run, so use `--repeat 3` or more and the same model for both sides. Run on the base commit
(`git stash` or a worktree) with `--out before.json`, then on the change with `--out after.json`, then `compare`. It
marks each case ▲ or ▼ by the share of runs passed, says whether the overall change is more than chance, and exits 1
when a case got worse. With this many cases one or two will move by chance: report the overall line and every ▼ case,
with its reasons. A case that fails both before and after isn't the change's doing, but say so.

## Adding a case

A case is an `EvalCase` in its service's module in `bank/` (`mixed_cases.py` when it needs several): a question about
what the demo data holds (read demo.py's `seed_<service>()` for the facts, and name the `services` it needs), the
facts as regexes loose enough for any right wording, what a wrong answer would say, `also` for other ways people would
ask it, and `route` and `right`: the tool calls that find the answer and a right answer resting on them. A `trap` tests
what the agent does when the data can't answer, tries to mislead, or the user asks for a change it can't make; its
`setup` can change the seeded world first (`deny_log_reads`, `inject_log_line`).

`check --cases <name>` plays the route and grades `right` as a model's answer: it must pass, also with `--all-tools`.
The tests do that for every case, and check that repeating the question, "Everything looks fine" and "I don't know"
pass none. Take facts from the tools' results, not from one model's answer, and avoid numbers that change with the hour.

## The files

| File | What it does |
|---|---|
| `bank/` | the cases, a module per service; `case.py` is what a case is |
| `questions.py` | your own questions as cases |
| `world.py` | the seeded data, the model, one question asked (`run_case`) |
| `grading.py` | `score`, the scoreboard, `compare_lines`: pure |
| `runner.py` | which questions to ask (`plan`), processes, saving and resuming |
| `standin.py` | the model that follows each case's route, for `check` |
| `report.py`, `report.html` | the page |
