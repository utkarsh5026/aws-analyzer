---
name: harness
description: The roadmap for turning the agent (src/aws_analyzer/agent/, server/agent_chat.py, web/src/ui/agent/) from one conversation answering one question at a time into a full agent harness like Claude Code's - many sessions side by side, each visible as it works, surviving a restart, with token streaming, steering, visible context, permission rules and modes, subagents, standing instructions, hooks and background runs. Holds what exists today, the target design, the rules it keeps, the phases with what "done" means for each, the open decisions and the progress table. Use for "/harness status", "/harness phase 1", or before changing how the agent's questions are run, stored, stopped, paused or shown.
argument-hint: "<status | phase N>"
---

# The harness: many agents at work, all in view

Request: `$ARGUMENTS`. `status` means: read the progress table, check it against the code and the open pull requests,
and say what's done and what's next. `phase N` means: do that phase's next pull request, following its section.

Read CLAUDE.md first, "The agent (`agent/`)" and "The web page (`server/`)" above all, then `/web`. Everything there
still holds. The repo's `ROADMAP.md` says what the product should do next; its part 6, "An agent on shift", stands on
phases 1 to 3 here. The design was checked against the docs of Claude Code (agent
view, permissions, subagents), Codex (the App Server), OpenCode and LangGraph; "tried" below means run here, with a
scripted model.

## Why

A language model only turns text into text. Everything that makes it an agent is the program around it, the
**harness**, which has seven jobs:

1. **Loop:** send the model the conversation, run the tools it asks for, send back the results, repeat.
2. **Context:** decide what fits in the model's limited window: which instructions, which results, what to summarize.
3. **Tools:** what it can do, described so the model uses them well.
4. **Control:** what it may do without asking, what it must ask about, and when it has to stop.
5. **State:** what is remembered, and what survives a crash.
6. **Visibility:** show the person what is happening while it happens.
7. **Coordination:** several agents working at once without mixing up their state.

Ours is strong at 1, 3 and most of 4, and weak at 5, 6 and 7. So the work is mostly around the loop, not in it: we
keep deepagents and LangGraph, and don't write a loop of our own.

## What we have, against a harness like Claude Code's

Checked in the code on 25 December 2026, with deepagents 0.7.53.

| Capability | Today | Gap | Phase |
|---|---|---|---|
| Several sessions | `agent/sessions/`'s board: 3 at once, the rest in line | Two side by side on screen; one question to several models | 2 |
| Session list, states | In the browser, live (`SessionList.tsx`) | None | |
| Survives a restart | `chats=True` saves answers and checkpoints; the server doesn't turn it on | The browser forgets everything; a paused question is lost even with it on | 3 |
| Step history | `step` events live in a `Job`, kept 15 minutes after it ends | An old session can't show how it got there | 3 |
| Token streaming | Whole messages only (`stream_mode="updates"`) | Long silences | 4 |
| Steering | Stop, and in the notebook a queue | Can't correct it while it works | 4 |
| Compaction | deepagents summarizes near the window's end by default, counted in the question's cost | Invisible to the user | 0, 4 |
| Prompt caching | On, counted and priced | None | |
| Rewind, fork | LangGraph keeps the checkpoints; nothing uses them | No way to try another path | 4 |
| Permissions | Read-only guard; Go / Smaller / Skip before big reads; budgets | No standing rules; no "always" | 5 |
| Modes | `plan=True` writes a plan and carries on | Can't approve the plan first | 5 |
| Subagents | `investigate`, one per service: on in the browser, off in a notebook | The user can't define their own | 6 |
| Commands, runbooks (skills), MCP | Done | None | |
| Standing instructions | `notes=` takes a file, in Python only | The server never reads one | 7 |
| Hooks | None | No way to add your own check or notice | 7 |
| Background and headless runs | None | Only answers when asked, in the page | 8 |
| Evals | `/agent-eval`: over 100 cases on every service, asked in parallel, models side by side | No real model's baseline recorded; the harness itself unmeasured | 0 |

## Rules every phase keeps

1. **Read-only stays read-only.** No mode, rule, hook or subagent can loosen `_Guard`. "Allow" means "don't ask me",
   never "may write".
2. **One question at a time inside a session, many sessions side by side.** `AgentAnalyzer` keeps its state on itself
   (`_run`, `_paused`, `thread`, `_guard`'s counts). We isolate by giving each session its own, not by making one
   shared between threads.
3. **Every spend has a ceiling the user can see**, per question, per session and per day.
4. **What the user sees is the record.** The live view and the reopened session are drawn from the same events.
5. **The core stays a library.** Sessions live in `agent/sessions/` and import no web package; `server/` only exposes
   them. The notebook windows are frozen: new features go to the web page.
6. **Measured.** A change to the prompt, tools or context runs `/agent-eval` before and after. Harness behaviour is
   tested with `scripted(...)` models, held with a `threading.Event`, so concurrency tests don't depend on timing.
7. **Files under `~/.cache/aws-analyzer/agent/` only**, each named in CLAUDE.md's "Read-only against AWS", each with an
   environment variable to move it or turn it off, and off in `tests/conftest.py`.

8. **Data has few ways out.** The agent reads private data and text strangers wrote (logs, files), so read-only isn't
   enough: a line in a log can try to steer it. Each new tool, link, page or server is judged by whether it can send
   something out, and a hands-off session gets fewer ways than one with a person watching.

## The design

```
 browser   #/agent: the session list   |   #/agent/<id>: one session   |   the Ask drawer
                       |  events (WebSocket, falling back as jobs do today)
 server/   agent_sessions.py: routes only
                       |
 agent/sessions/   SessionBoard: starts, queues, limits, stops      SessionStore: SQLite
                       |                                            (sessions, answers, events, checkpoints)
          AgentSession A          AgentSession B          AgentSession C
          own AgentView,          own AgentView,          own AgentView,
          guard, clients          guard, clients          guard, clients
                       |
          shared: model settings, MCP connections, the store
```

**`AgentSession`** is one conversation: an ID (its LangGraph thread), title, state, model, region and profile, what it
was started from (a page's focus, a command, another session), its cost, and its own `AgentView`.

**States.** One field, changed in one place, each change an event:

```
 queued -> working -> done
              |   \-> failed | stopped | interrupted (the server went away)
              v
          needs you -> working
```

`done`, `failed`, `stopped` and `interrupted` go back to `queued` when the user asks something more.

**`SessionBoard`** has its own thread pool, not the `JobBoard`'s: a question may run 15 minutes, and eight of them would
take every worker the other pages use. At most `SESSIONS_AT_ONCE` (3) work at a time; the rest wait in order. A session
that needs the user gives its place back.

**Events** are numbered from 1 per session and never change: `state`, `item`, `turn`, `note`, `compacted`. An `item` is a
tool call or a piece of text with an ID of its own: it starts, may grow by deltas, and completes with its final content,
which replaces the deltas. Deltas are sent live and never saved, so they carry no number. A page says the last number it
has and gets the rest, as `Job` does now. A board-wide stream carries only changes to the
list's lines, so the list needs one connection, not one per session.

**Shared and separate.** Separate: analyzer, guard, boto3 clients, budget, plan, workspace. Shared: one `ChatStore` and
one checkpointer (two connections writing one SQLite file can meet "database is locked"), and one `McpHub`
(`McpToolkit` already takes `hub=`), so ten sessions don't start ten copies of each stdio server.

## The phases

Size: S, M or L is one small, normal or large pull request. Each numbered item is one pull request.

### Phase 0: know where we stand

1. **Count the summaries (S).** deepagents summarizes inside its model-call middleware, and its reply never reaches the
   graph's updates, which was all `_stream` counted, so a summary was missing from `answer.cost` and the dollar limit.
   Done: `harness._SummaryCounter`, a callback on every stream, counts the calls marked `lc_source: summarization`
   (`tests/test_agent_summaries.py`).
2. **Evals beyond Lambda (M).** `/agent-eval` has over 100 cases on all nine toolkits and several services at once,
   plus `long-conversation`, which has to be summarized, asked in parallel with a cost limit. What's left is the baseline for the later phases: it
   needs a real model's key (`evals.py run --model ... --repeat 3 --out ...`), and must be recorded before phase 1
   changes how a question runs.

**Done when:** a summarized conversation's cost includes its summary, and there's a saved baseline to compare with.

### Phase 1: sessions (the core)

1. **`agent/sessions/` (L).** `models.py` (`SessionState`, `SessionSummary`, `SessionEvent`; the allowed state changes,
   pure), `session.py`, `board.py`. The board takes a function that makes an `AgentView`, so tests pass a scripted one.
   Limits: sessions at once, and dollars per day across all of them. A model with no known price can't be held to
   dollars, so it falls back to a daily token limit, and says so.
2. **The server on sessions (M).** `server/agent_sessions.py`: `GET` and `POST /api/agent/sessions`; `GET`, `PATCH`
   (rename) and `DELETE /api/agent/sessions/<id>`; `.../ask`, `.../resume`, `.../stop`, `.../events`, `.../socket`.
   `agent_chat.py` keeps its JSON helpers. Its routes work on a default session until phase 2 moves the page over, then
   go. `/api/agent/pages/<id>` has to look in every session.

**Tests that matter:** two sessions held mid-question keep separate calls, budgets, AWS counts and plans; the fourth
waits; stopping one leaves the others; a paused one frees its place; deleting a working one stops it first.

**Done when:** three questions run side by side through the API and each answer's numbers equal those of the same
question run alone.

### Phase 2: sessions (the page)

1. **The list and the open session (L).** `#/agent` is the list, `#/agent/<id>` a session. A line shows title, state,
   what it's doing now ("reading orders-etl's logs"), time and cost, **needs you** first. `useConversation.ts` takes a
   session ID; `Work.tsx`, `Answer.tsx` and `Composer.tsx` stay as they are.
2. **Working while you're elsewhere (M).** The bar's *Ask the agent* shows how many are working and turns amber when one
   needs you. A notice when one finishes, through Watch's `desktopNotice.ts`. The Ask drawer starts a session about the
   page's thing, or goes on with the one already about it.
3. **Side by side (M).** Two sessions next to each other, and *Ask several models*: one question, a session per model,
   with answers, time and cost beside each other.

**Done when:** on demo data you start three investigations, go to a Lambda page, get told when one needs you, answer
it, and never reload. Both themes, a page test in Chromium, screenshots in the pull request.

### Phase 3: nothing is lost

1. **`SessionStore` (L).** The chats' SQLite file gains a table of sessions and one of events, written as they happen.
   The server turns saving on, with `serve --no-history` to turn it off. Tool results are already passed through
   `hide_secrets`, but they still hold account data, so the page says where the file is and deleting a session removes
   its rows and checkpoints. LangGraph's `SqliteSaver` turns on SQLite's WAL mode, which doesn't work on a network drive,
   and SageMaker Studio Classic keeps its files on one (EFS): find that out first, keep the file on a local disk there,
   and say it goes with the machine. The notebook's `chats=True` has the same problem today.
2. **After a restart (M).** A session that was working opens as `interrupted`, with its steps and a *Go on* button. It
   never goes on by itself, because that would spend money unasked. A session that needed the user still does: the
   pause is in the checkpointer, but `_Paused` (the run and the half-made answer) is only in memory and has to be saved.
   Tried with `SqliteSaver`: a new process finds
   the pending interrupt and finishes the run, and the tool runs again from its first line, so what it counted before the
   pause mustn't count twice.
3. **Search and export (S).** Find a session by its words; download it as Markdown.

**Done when:** a test kills the server mid-question and mid-pause, starts it again, and both sessions can be finished.

### Phase 4: a conversation you can steer

1. **Token streaming (L).** `stream_mode=["updates", "messages"]`: tried, and a tool call's arguments do arrive in
   pieces. Not `stream_events`: LangGraph has deprecated it. The hard part: with `findings=True` the
   answer is an argument of the `final_answer` call, so the text has to be read out of unfinished JSON. The grounding
   recheck can also rewrite a draft, so the page marks streamed text as a draft until the `turn` arrives. Bedrock needs
   `bedrock:InvokeModelWithResponseStream`: without it, fall back to whole messages and say so once.
2. **Steering (M).** Type while it works: *Queue* asks afterwards, *Send now* puts the message in before the next model
   call, once the running tools have answered, through a `before_model` middleware in `build_graph()` (tried). The message
   names the question it's meant for; if that one has just ended, it's queued.
3. **Context you can see (M).** A meter of how full the window is and with what (instructions, tools, results, talk), a
   `compacted` line in the conversation, *Summarize now*, and the summary itself to read. Clear old tool results first
   (LangChain's `ContextEditingMiddleware`, no model call; the `ToolCall`s keep them for citations and grounding), and
   summarize only when that isn't enough. Both change the cached prefix, so rarely and in large pieces.
4. **Rewind and fork (M).** *Try again from here* on any question starts a new session from that checkpoint, so the
   first one is kept. `ref` numbers go on from the fork.

**Done when:** first words show within a second of the model writing them, and `/agent-eval` is no worse.

### Phase 5: control

1. **Rules (M).** Allow, ask and deny, by tool and argument, in a small JSON file and on the page:
   `deny preview_file(s3://acme-hr/*)`. Deny beats ask, ask beats allow, whatever their order, so a rule
   added later can't open what another closed. Checked in `as_tool`, so every toolkit, MCP
   server and subagent goes through the same place. Deny has to cover every tool that can reach the same data
   (`save_s3_files` as well as `preview_file`), so a rule can also name a resource alone.
2. **"Always" on the question (S).** Go / Smaller / Skip gains *Always in this session* and *Always*, which write a rule.
3. **Modes (M).** *Ask* (today's behaviour), *Plan first* (writes the plan, waits for approval or an edit, then reads)
   and *Hands-off* (never asks; anything over a limit is refused), which background runs use.
4. **Fewer ways out (S).** In *Hands-off*, MCP servers are off unless a rule allows them: `readOnlyHint` is the server's
   own word, and even an honest search tool receives what the agent types. Pages (`pages.py`) load from `PAGE_CDNS`, and
   an address asked for can carry data, so serve the few libraries ourselves.

**Done when:** a denied bucket can't be read through any tool, proved by a test that tries them all, and a hands-off
session given a log line that asks it to send data out has no tool that could.

### Phase 6: a team

1. **Investigators on by default (M).** Only if the evals say answers are as good and cost is acceptable. Their steps
   already arrive marked `within` their call: draw them as lanes side by side.
2. **Your own agents (M).** A markdown file each, like commands: name, when to use it, instructions, toolkits, model,
   limits. Read from `~/.cache/aws-analyzer/agent/agents/`. A cheaper model for reading is the main use.
3. **Fan out (L).** "Check these 12 functions" makes a parent session with a child each, one shared budget, and a
   summary once they're done.

**Done when:** a question over three services is quicker than today with the same facts right in `/agent-eval`.

### Phase 7: make it yours

1. **Standing instructions (S).** An `AWS-ANALYZER.md` read into each new session: "prod is 111122223333", "ignore the
   sandbox- functions". `notes=` already does the reading; the server has to pass it and the page has to show it.
2. **Memory in the browser (M).** The notebook's 🧠 panel as a page. Two sessions noting something at once can lose one
   note (each reads, changes and writes the same file), so writes need a lock and a fresh read first.
3. **Hooks (M).** Python functions first: `before_tool` (may refuse, may not widen), `after_tool`, `on_needs_you`,
   `on_done`. Shell commands in a settings file only if the user decides so below.
4. **The missing toolkits (one M each).** CloudWatch Logs, ECS, Glue, Athena, VPC: every one has a page and no tools for
   the agent. Each needs eval cases. SQS, SNS and EventBridge have theirs (`toolkits/messaging_tools.py`).

### Phase 8: working while you don't

1. **`aws-analyzer ask "..."` (M)**, with `--json`, `--mode hands-off` and exit codes for scripts. Same sessions, so the
   answer can be opened in the browser afterwards.
2. **`aws-analyzer mcp` (M).** Our toolkits for Claude Code, Cursor and others, behind the same guard.
3. **Started by Watch (M).** An alert starts a hands-off session, and the notice says what broke and why. Off by default,
   one per incident, under the daily limit.
4. **On a schedule (M).** "Every weekday at 9". Only while `serve` runs, and the page says so.

**Done when:** a failure planted in the demo data gets a finished investigation with nobody at the keyboard.

## Order

| Step | Phases | What the user gets |
|---|---|---|
| First | 0, 1, 2 | Several agents at once, all in view |
| Then | 3, 4 | Nothing lost, and a conversation that feels alive |
| Then | 5, 7.1, 7.4 | Trust, and more services |
| Last | 6, 7.2, 7.3, 8 | A team, working in the background |

Phase 5's modes come before phase 8, because nothing should run unattended without *Hands-off*. 7.4 and 8.2 depend on
nothing and can fill gaps.

## What could go wrong

| Risk | What we do |
|---|---|
| Cost multiplies with sessions | Daily limit in phase 1, before the page makes starting them easy |
| Sessions together hit AWS's or the model's request limits | 3 at once by default; back off on throttling; say "slowed down by AWS", not "failed" |
| State leaks between sessions | Rule 2, and phase 1's tests compare each one with the same question run alone |
| Memory grows, each session holding its clients and unzipped packages | Let go of a session's `AgentView` when idle, and make it again from the store |
| The saved file holds account data | Local, owner-only (0600), location shown, deletable, can be off |
| deepagents changes underneath us | LangGraph details stay in `harness.py`; versions stay pinned |
| It becomes a general chat app | Each phase is judged by the AWS questions in `/agent-eval` |

## Decisions for the user

| Decision | Recommendation | Needed by |
|---|---|---|
| Daily spending limit | $10, changeable on the page | Phase 1 |
| Sessions at once | 3 | Phase 1 |
| Save browser sessions by default | Yes, on this machine only, with `--no-history` | Phase 3 |
| Shell-command hooks | Not at first: a settings file that runs commands is a way in for an attacker | Phase 7 |
| May the agent ever change AWS? | No. It may propose a fix, and a person applies it (`ROADMAP.md`, part 3) | Before phase 8 |

## Progress

Update this in every pull request that moves the harness on. Status is one of: done, in review, in progress, not
started, needs the user.

| Phase | Status | PR | Notes |
|---|---|---|---|
| 0: know where we stand | needs the user | [#524](https://github.com/utkarsh5026/aws-analyzer/pull/524) | Summaries counted, cases added. The baseline needs a run with a real model's key |
| 1: sessions, the core | in review | [#555](https://github.com/utkarsh5026/aws-analyzer/pull/555) | Both items. Built on the recommended limits ($10 a day, 3 at once; the day's limit changes on the page). An event is still a `Job`'s, not numbered per session: that comes with phase 3's store. Spend and limits are in memory. `/agent-eval`'s baseline is still missing; the prompt, tools and loop didn't change |
| 2: sessions, the page | in progress | [#555](https://github.com/utkarsh5026/aws-analyzer/pull/555) | 2.1 and 2.2: the list, the bar's count, a session per thing in the Ask drawer (beside every service's pages now), a notice through the bell. The list is asked for every 1.5 s while one works, not streamed. Investigations: a page's Investigate button starts a session whose case (`agent/cases/`, `show_case`) is drawn on that page, Lambda's first. Left: 2.3, side by side and *Ask several models* The code editor shows the same session beside and inside the code (`ui/lambda/ask/`) |
| 3: nothing is lost | not started | | |
| 4: a conversation you can steer | not started | | |
| 5: control | not started | | |
| 6: a team | in progress | | Part of 6.1: on in the browser (`serve --no-helpers` turns them off), at the user's request, drawn as cards side by side with *Running now* over the question box. Not measured: `/agent-eval` still needs a real model's run, with and without `subagents` |
| 7: make it yours | in progress | [#531](https://github.com/utkarsh5026/aws-analyzer/pull/531) | 7.4 started: the messaging toolkit, six tools and 11 eval cases. Left: CloudWatch Logs, ECS, Glue, Athena, VPC |
| 8: working while you don't | not started | | |
