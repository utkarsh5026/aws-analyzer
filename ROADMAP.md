# Roadmap: from a tool you open to a tool you leave open

Written 23 December 2026, against 0.86.0, and kept up as it's built: [The order](#the-order) says what's done, and
[Decisions for you](#decisions-for-you) what you chose. The web layer's own rules and phases stay in
`.claude/skills/web/SKILL.md` (`/web`); this file says what to build next and why.

## The short version

**What's strong:** the pages about one thing. A Lambda function's page opens with "Failing 7× more often since it was
changed 2d ago", its chart and a button to the cause.

**What's missing:** a reason to come back. Today you must already know which service to look in, open it, and look. The
app never tells you anything by itself, can't watch more than the page in front of you, and hands you a command to
paste elsewhere when it finds a fix.

**The plan:** build four habits, in this order.

| When | You open aws-analyzer to | Built in |
|---|---|---|
| All day, on a second screen | watch your 5 most important things at once | [1. Watch](#1-watch-five-things-at-once) |
| Every morning | see what happened since you left | [2. Since you left](#2-since-you-left-the-new-home) |
| Something is wrong | press Fix, with the exact change shown and an Undo | [3. Fix it](#3-fix-it-the-button-after-the-finding) |
| Something broke and nobody knows why | see what changed just before | [4. What changed](#4-what-changed-the-time-machine) |

Before them comes a short round of [convenience fixes](#0-fix-what-gets-in-the-way), because every new feature sits on
those screens. After them come [following one request](#5-follow-one-request), an
[agent that works while you don't](#6-an-agent-on-shift), [money](#7-money), and [the live map and more
services](#8-the-live-map-and-the-missing-services).

**If you build only one thing, build Watch.** It's what you asked for, most of its parts exist, it stays read-only, and
the later features plug into it.

## How this was worked out

- I ran the app on the repo's demo data and opened 21 addresses in Chromium at 1440 × 900, clicked through some of
  them, and also ran the server with no region or credentials.
- I read the server, the live streams, the search and the `/web` plan.
- I looked up AWS's current limits and prices, and what similar tools offer.

What I could not check: a real AWS account, SageMaker, or real users. The demo server has no real data for Athena or
OpenSearch, so those two were judged on their layout only. Ideas about what people will love are my judgement.

### What the market says

- **People want a faster way into AWS.** A terminal UI for AWS reached
  [390 points and 210 comments](https://news.ycombinator.com/item?id=46491749) on Hacker News.
- **Trust is the main objection.** One commenter there would "be hesitant to use this even for read-only operations".
  Others said it feels risky next to Terraform and the AWS CLI. Our proof of what is read must be visible in the page,
  not only in the README.
- **AWS sells the autonomous version.** [AWS Ops Agent](https://aws.amazon.com/ops-agent/pricing/) (formerly DevOps
  Agent) charges $0.0083 per agent-second, about $30 for an hour of investigating.
- **AWS gives coding agents raw access.** Its [MCP server](https://aws.amazon.com/about-aws/whats-new/2026/05/aws-mcp-server/)
  has been generally available since May 2026 and exposes the AWS APIs. Ours would return verdicts, not raw JSON.

Where we can win: **runs on your machine, no agent to install in the account, nothing to set up, and an answer rather
than data.** Datadog-style tools need setup and a contract; terminal UIs show lists without saying what they mean.

---

## 0. Fix what gets in the way

Each of these was seen in the running app. Size: S is one small pull request, M is one normal one, L is several.

### Broken or misleading

| # | What happens now | Fix | Where | Size |
|---|---|---|---|---|
| 0.1 (done) | With no region set, Home says "The server answered 500." The Functions page says to "Pass one: LambdaView(LambdaAnalyzer(region=...))", which means nothing in a browser. | Catch it and show a region picker right there: "Which region is your stuff in?" | `server/runner.py`, `_read_names` catches only `ClientError` and `BotoCoreError` | S |
| 0.2 (done) | Started with `--allow-uploads`, the top bar says "uploads on" while Home's badge says "Read-only". Lambda's page says "Everything here only reads", yet it has an Invoke tab. | One source of truth for what this server may do, shown the same everywhere | `ui/Home.tsx:496`, `ui/ServicePage.tsx:50` | S |
| 0.3 (done) | The "Updated to 0.86.0" card covers the buttons under it. On a function's page that includes the Invoke tab and Copy as cell. | Keep the dot on the gift button; open the card only on a click, or put one quiet line on Home | `ui/news/UpdateNews.tsx` | S |
| 0.4 (done) | A service with nothing in it says "Every check overview() makes passed." beside six zeros. | "No Athena queries in N. Virginia in 7 days", with a button to try another region | `ui/Attention.tsx:185` | S |

### Slow or inconvenient

| # | What happens now | Fix | Size |
|---|---|---|---|
| 0.5 | **The region can't be changed for the app.** Lambda's function list has its own picker, but the top bar shows the region as plain text; changing it, or the AWS profile, means stopping the server and starting it with a flag. | A region and profile switcher in the top bar. Each tab remembers its own, so two regions can be open side by side. | L |
| 0.6 | **Ctrl K doesn't understand intent.** "live", "alarm" and "what is failing" find nothing. "errors" leads with an API Gateway command, not the function that is failing. | Rank things first, then actions ("Watch orders-etl", "Logs of orders-etl"), then commands. When nothing matches, Enter asks the agent. | M |
| 0.7 | **Home starts with a choice, not an answer.** The first results are cut off at the bottom of a 900 px screen, under a mascot, a headline and two rows of tiles. | Replaced by [feature 2](#2-since-you-left-the-new-home). Until then, shrink the top so results are visible. | S |
| 0.8 | **Notebook words in a browser.** "9 commands from its View in a notebook", cards titled `queries()`, help text such as "The queries run since `since`" with visible backticks, form boxes that say `None`. | Titles in plain words, code behind the `</>` button, boxes labelled as questions ("Move files older than ... days") | M |
| 0.9 | **Two kinds of service page.** S3, DynamoDB, Athena, OpenSearch, SageMaker and Bedrock open on a list of commands; Lambda and Step Functions have a real list of things, while VPC, API Gateway and messaging have their own pages. | Every service opens on its list of things, problems first, as Lambda's Functions does. Order: DynamoDB tables, S3 buckets, SageMaker, Athena, knowledge bases, OpenSearch. | L |
| 0.10 (done) | **The same finding repeats.** DynamoDB lists "Point-in-time recovery is off" three times, once per table. S3 already groups its findings with the names under one line. | Group equal findings everywhere, as S3 does | S |
| 0.11 (done) | **AWS commands are buried in grey sentences** in Needs attention: they wrap over two lines and have no Copy button. | A Copy button beside every command now; a Fix button in [feature 3](#3-fix-it-the-button-after-the-finding) | S |
| 0.12 | **Times in the log view are UTC**, so "when did it fail?" needs arithmetic. | Your own time zone by default, UTC on hover and as a setting. CloudWatch's daily totals stay in UTC days and say so. | M |
| 0.13 | **Two services can't be searched from Home**: SageMaker and Bedrock chat have no tile there. | A lister for SageMaker; Bedrock chat needs none | S |
| 0.14 | **The side panel is nearly empty** on finished services: Lambda's holds one word, and takes 245 px on every page. | Use it for your pinned and recent things, or fold it when it has under three entries | S |

### The rule for everything after this

A new screen isn't done until it passes these six checks:

1. **Three seconds:** the first line answers the question the page is for.
2. **Two clicks:** from Home to the answer, for anything you've pinned.
3. **No typing what we already know:** never ask for a name, region or ID the app could list.
4. **Every problem has a button:** open, watch, fix or ask. Never only a sentence.
5. **Plain words:** no command names, parameter names or ARNs unless asked for.
6. **It remembers:** the filter, time range and tab you left are there when you return.

---

## 1. Watch: five things at once

**The moment:** you deploy, press `w` on the function, the queue and the state machine, and put the page on your second
screen. You go back to work. Ten minutes later your laptop says: "orders-etl started failing: KeyError 'customer_id',
2 minutes after your deploy."

### What you see

- **A wall of tiles**, one per thing, that rearranges itself so trouble grows and moves to the front. Healthy tiles
  shrink to a line. Each tile leads with words ("Failing: 4 of the last 20"), then a small live chart.
- **Watch is one key, everywhere.** A Watch button on every page and list row, `w` on the keyboard, "watch orders-etl"
  in Ctrl K. No settings to fill in: the app picks what matters for that kind of thing.
- **One merged log stream.** All watched functions' lines in one timeline, a colour per thing, with "errors only". This
  is the view the AWS console needs several browser tabs for.
- **"Tell me when..."** for things that end: this execution finishes, this queue is empty, this training job stops,
  this function has had 50 good runs since the deploy. It notifies once and removes itself.
- **Sets:** save a wall as "Checkout" or "Nightly ETL". Opening a workflow offers "Watch everything it calls", which
  the app can already list.
- **The tab itself reports:** its title and icon turn red with a count, and desktop notifications work with the tab in
  the background.

### What each tile watches

| Thing | Leads with | Raises an alert when |
|---|---|---|
| Lambda function | failed calls, running now | a new error cause, a jump over its usual rate, runs near the timeout, throttling |
| SQS queue | waiting, and "empty in 3 min" or "growing" | the oldest message keeps ageing, anything lands in its dead-letter queue |
| Step Functions | running, current step | an execution fails, or runs far longer than usual |
| API Gateway API | 5xx share, slowest calls | server errors jump, or calls near the time limit |
| DynamoDB table | throttled requests | any throttling |
| SageMaker | this machine, training jobs, endpoints | a job fails, the disk fills, a paid GPU sits idle |
| Knowledge base sync | files done of total | a sync fails or skips files |

"Usual" is the same time yesterday and last week. The agent's `toolkits/baselines.py` already judges numbers this way,
so tiles and the agent will agree.

### How it's built

Already there: live streams over WebSocket (`server/live.py`), feeds for Lambda activity, a function's lines, one queue
and this machine (`server/feeds.py`), and the judging above.

New:
1. **A watch planner** on the server. All tiles share reads: every metric due this minute goes in one GetMetricData
   call ([up to 500 metrics](https://docs.aws.amazon.com/AmazonCloudWatch/latest/APIReference/API_GetMetricData.html)).
   Quiet tiles slow down, troubled ones speed up.
2. **Watches live in the server**, in a small local file, so they survive a closed tab. The page only draws them.
3. **An alert engine** in the pure core: yesterday's state plus today's sample gives "started", "still" or
   "recovered". It speaks on a change, never every minute.
4. **A new limit.** Live streams stop after 15 minutes so a forgotten tab doesn't spend money. Watches run until you
   stop them, with the cost on screen and a daily cap.

### What it costs, shown on the wall

- Five things with four numbers each, every minute for 8 hours, is 9,600 metrics: **about $0.10 a day** at $0.01 per
  1,000.
- Reading log lines every 5 seconds for five functions is 1 request a second. AWS allows
  [5 to 25 a second](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/cloudwatch_limits_cwl.html), depending on
  the region, and that limit is shared with everyone in the account. So quiet functions must be polled less often.
- CloudWatch Live Tail would be instant, but costs $0.01 a minute after 1,800 free minutes a month, about $88 a month
  for an 8-hour working day. Offer it as a switch, not the default.

**Pull requests:** (1) planner, alert engine, tests; (2) the wall with Lambda and SQS; (3) Watch buttons, `w` and
Ctrl K; (4) notifications and "Tell me when"; (5) merged logs; (6) the other tiles; (7) sets.

**Done when:** from an empty wall, five things of three kinds are being watched in under 30 seconds, and a failure
planted in the demo data reaches a notification within two minutes.

---

## 2. Since you left: the new Home

**The moment:** 9 am, coffee, one page: "Since yesterday 18:40: 2 things broke, 1 fixed itself, 1 costs more. The rest
of your 14 are fine."

- **A short story, not a dashboard.** At most five lines, worst first, each with its button. When all is well it says
  so in one line, and you close the tab feeling good. That is a habit too.
- **Only what you follow.** Things you pin or watch, and services you choose to follow. The first run offers a starting
  list: "These 6 did the most work this week. Follow them?"
- **Compared with your last visit**, not with a fixed 24 hours. The S3 and Lambda notebook explorers already keep such
  snapshots (`_kit/history.py`); the server will reuse them.
- **Search stays**, one line at the top, with pinned and recent things under it.
- **Weekly page on Monday:** what broke, what was fixed, what it cost, what is still open.
- **Share it:** one self-contained HTML file or a Markdown block for Slack, with account IDs hidden unless you choose
  otherwise.

This changes one of your rules: `/web` says nothing reads every service at once. Following is a choice you make per
service and the cost is shown, so I think it keeps the rule's purpose, and [you agreed](#decisions-for-you).

**Pull requests:** (1) snapshots and "what's different" in the core; (2) follow and pin; (3) the new Home; (4) sharing
and the weekly page.

**Done when:** the brief for 15 followed things appears in under 3 seconds from memory, then refreshes in place.

---

## 3. Fix it: the button after the finding

**The moment:** "Point-in-time recovery is off for 3 tables." You press **Fix all 3**, see exactly what will change and
what it costs, press **Apply**, and the finding turns green. There's an **Undo**.

This is the biggest step in the plan, and much of the thinking is done: findings across the app already print
**78 different AWS CLI commands, 66 of which change something**. Today you copy them into a terminal.

### How one fix works

1. **Plan.** The server reads the setting now and shows before and after, side by side, in words: "Memory 1,024 → 512
   MB. Saves about $9 a month. New runs use it at once."
2. **Check.** What else uses it, whether it can be undone, and whether you're allowed to.
3. **Apply.** One button. If the resource changed since the plan was made, the server refuses and plans again.
4. **Prove.** It reads the setting back, then watches the thing for a while (feature 1): "30 runs since, none failed."
5. **Journal.** Every change is kept locally with its before, after, time and Undo. "What did I change last week?" has
   an answer.

### Three groups, by how much can go wrong

| Group | Examples | In the app |
|---|---|---|
| **Can be put back** | Lambda memory and timeout, point-in-time recovery, default encryption, block public access, queue settings, turning a rule or trigger on | Fix button, Undo |
| **Starts work** | send a dead-letter queue's messages back, redrive a failed execution, sync a knowledge base, run a crawler, stop an idle notebook | Fix button, says plainly that it can't be undone |
| **Loses data** | deleting anything, shortening log retention, rules that expire files | The command to copy, never a button |

Log retention looks harmless but belongs in the last group: shortening it deletes the older logs for good. Stopping a
notebook loses what's in its kernels' memory, so its plan must say so.

### Safety, because trust is the main objection

- Off by default. `aws-analyzer serve --allow-changes` turns it on, and the top bar shows it on every page.
- An allowlist of exact operations, one writer class per service that nothing else can reach, as `S3Writer` does for
  uploads.
- An optional second AWS profile for changes, so everyday reading stays on a read-only role.
- The agent may **propose** a fix. Only a person can press Apply.
- If the resource looks managed by CloudFormation or Terraform, say so first: a change here would be overwritten, so
  offer the template change instead.

**Pull requests:** (1) plan, apply, undo and journal, with one fix: point-in-time recovery; (2) Lambda memory, timeout
and event settings; (3) redrives; (4) S3 and SQS settings; (5) SageMaker stop; (6) Fix all.

**Done when:** every "can be put back" finding has a button, and each fix has a test that applies it, undoes it, and
checks that the setting is exactly as before.

---

## 4. What changed: the time machine

**The moment:** errors start at 14:05. One timeline shows that at 14:02 the function's code was updated and at 14:03
its role lost a permission. Nobody had to ask around.

- **One time axis** for a thing and what it's wired to: deploys, setting changes, permission changes, alarms, error
  causes starting and stopping, traffic jumps.
- **A sentence first:** "Most likely: the 14:02 deploy. The first failure came 3 minutes later, in a line that deploy
  changed." Always with how sure it is, since coming first doesn't prove being the cause.
- **Drag the time** and the page shows how things were then, as far back as our snapshots go.
- **Before and after** of settings, and of code when both versions still exist.
- **"What changed?" on every page**, and on every alert from Watch.

Where it comes from: [CloudTrail's event history](https://docs.aws.amazon.com/awscloudtrail/latest/APIReference/API_LookupEvents.html)
covers 90 days of management events, including who did it. It allows only 2 requests a second per region, so the page
draws what it has and fills in. It doesn't show how settings looked before, which is why we start saving snapshots early.

**Pull requests:** (1) a CloudTrail reader and its event words; (2) the timeline for Lambda; (3) the likely cause;
(4) wired neighbours and other services; (5) the time slider.

**Done when:** on a planted incident in the demo data, the true cause is in the first sentence.

---

## 5. Follow one request

**The moment:** a customer says order 48213 never arrived. You paste `48213`. The app shows it came in through the API,
passed through two functions, and is sitting in a dead-letter queue, with the error that put it there.

- **Paste anything:** an order number, a request ID, an email address, a file name.
- **One story across services**, as a path with times: API call → function → queue → workflow → file.
- **"It stopped here"** in red, with the reason and the fix.
- **Try again:** re-send that event with the Invoke tab, after saying what running it twice could do.

We already join three of these links: the Lambda run behind an API call, behind a workflow step, and the queues around
a function. The new part is a planner that starts from the most likely place, uses the wiring to choose which logs to
read next, and stops at a limit you can see. It needs no tracing set up, but it can only find an ID that is logged. When the
trail goes cold it says where, and which log line to add.

**Pull requests:** (1) the search planner; (2) the story page; (3) executions and queues; (4) try again.

---

## 6. An agent on shift

The agent answers questions well today, but only when asked.

What this stands on (several sessions at once, saved history, limits, a hands-off mode) is planned in
`.claude/skills/harness/SKILL.md` (`/harness`).

- **It investigates before you click.** When a watch raises an alert, the agent looks into it. The notification says
  what broke *and why*. Off by default, with a daily spending cap.
- **It builds the screen.** "Show me everything about checkout" creates a wall. "Tell me when the import is done"
  creates a watch. Its answers contain the app's real tiles, charts and Fix buttons.
- **Ctrl K is its front door.** Type in your own words; if no thing or action matches, Enter asks the agent.
- **Your own tools can use it.** `aws-analyzer mcp` offers our toolkits to Claude Code, Cursor and others, read-only,
  behind the guard the agent already has. A coding assistant can then ask "why is orders-etl failing?" while you fix
  the code. This may be the cheapest way to be found by new users.
- **From the terminal:** `aws-analyzer ask "which Lambda failed last night?"`, and `--json` for scripts, which was
  asked for in the Hacker News thread.
- **Finish the page:** saved chats, memory and MCP servers still exist only in the notebook window.

**Pull requests:** (1) `aws-analyzer mcp`; (2) `ask`; (3) Ctrl K to agent; (4) agent-made walls and watches;
(5) investigate on alert; (6) the missing panels. Run `/agent-eval` before and after each change to its tools.

---

## 7. Money

- **The meter:** what the account is burning per hour right now, by thing, with "since when" and "last used".
- **The real bill beside our estimate**, with yesterday's jump explained by thing rather than by service.
- **Forgotten things:** idle notebooks, endpoints without calls, unused NAT gateways, provisioned concurrency nobody
  uses. We find these already, one service at a time; this puts them on one page, biggest first, with a Fix button.
- **Saved so far:** a running total from the journal, "$212 a month since November". People show that to their manager.

Cost Explorer's API charges [$0.01 per request](https://aws.amazon.com/aws-cost-management/aws-cost-explorer/pricing/)
and its data is refreshed up to three times a day, so read it at most three times a day and keep it.

**Pull requests:** (1) forgotten things across followed services; (2) the real bill; (3) the jump explained;
(4) the meter; (5) saved so far.

---

## 8. The live map, and the missing services

**The map:** your account as boxes and arrows, with traffic moving along them and red where it breaks. It grows out
of the wall: watch a workflow, press "Show as map". The messaging, VPC and API pages already draw maps like this, and
click-through pages exist for most boxes.

**The missing services.** To be useful to *anyone* on AWS, not only serverless and data teams, the gaps matter more
than more depth:

1. **CloudWatch alarms.** Logs are done (*CloudWatch Logs*, every log group's lines in one list); alarms would extend
   Watch beyond our services.
2. **ECS**: why did my task stop, what's deploying.
3. **RDS**: done, but for its Watch tile (*RDS & Aurora*: is it full, slow, or out of connections).
4. **EC2**: what's running, idle, reachable.
5. **CloudFormation**: which deploy is stuck, and on what.

Each starts with a list of things, one page per thing, a watch tile and its fixes. Leave out the notebook reports.

---

## Getting people to try it

The repository has 1 star after three months and 86 minor versions, so more features alone won't bring users.

- **`aws-analyzer demo`:** done. The app on made-up data, no AWS account needed, from the seeds the tests and
  screenshots use. Still to come: a page to link to, for someone who won't install anything.
- **One line to start (done):** `uvx aws-analyzer serve`, which needs no install, documented and run in CI.
- **A first run that can't fail (done):** find the profiles on the machine, test them, and say what's wrong in words
  ("your SSO sign-in expired, run this").
- **Show the proof:** a panel on every page, "This page made 6 calls, all reads, about $0.0002", with the smallest IAM
  policy that covers them to copy. The terminal already logs every call.
- **Say who it's for (done on PyPI and in README).** "Analysis utilities for SageMaker notebooks" is no longer what this is. Suggested line: *"See
  what's broken in your AWS account, why, and fix it. Runs on your machine."*
- **Launch now that Watch is in**, with the 30-second video of the wall catching a failure
  (`docs/videos/watch-catches-a-failure.mp4`, made by `.claude/skills/demo/watch_video.py`).

## The order

| Step | What | Size | Depends on |
|---|---|---|---|
| 1 | Fixes 0.1 to 0.4, 0.10, 0.11: done (0.4's button to another region comes with 0.5) | 6 small pull requests | nothing |
| 2 | Ctrl K (0.6), your time zone (0.12) | 2 | nothing |
| 3 | **Watch**: Lambda, SQS, Step Functions, DynamoDB and API Gateway are in, with the wall on one clock, merged logs, "Tell me when" with desktop notifications, and saved sets; more services next | 7 | nothing |
| 4 | `aws-analyzer demo` (done), first run (done: the page checks the AWS sign-in, `uvx` is tested), the Watch video (done), **launch** (a release, then telling people) | 3 | 3 |
| 5 | Region and profile switcher (0.5) | 2 to 3 | best before 2 grows |
| 6 | **Since you left**: part 1 is in (each service's check is remembered and compared with the last visit's, `server/visits/`); following, the new Home and sharing next | 4 | 3 for pins |
| 7 | **Fix it** | 6 | nothing (you said yes) |
| 8 | `aws-analyzer mcp` and `ask` | 2 | nothing, can move earlier |
| 9 | **What changed** | 5 | snapshots from 6 |
| 10 | Follow one request, agent on shift, money, map | 4 to 6 each | 3, 7, 9 |

Fixes 0.8, 0.9 and 0.13 run alongside, one service at a time.

**What I'd stop doing meanwhile:** new colour schemes, more mascot animation, and deeper tabs on services that already
have good pages. They're well made, but they don't bring anyone back tomorrow.

## The hard parts

| Risk | What we do |
|---|---|
| Watching uses up AWS's shared request limits and hurts the user's own systems | One planner for all reads, a ceiling well under the regional limit, back off at the first throttle |
| Too many alerts, so people mute them | Speak only on a change, group by cause, "not useful" teaches it, measure false alarms on demo incidents |
| A wrong fix breaks production | Off by default, plan first, refuse if the resource changed, undo tested for every fix |
| "Most likely cause" is wrong | Show the evidence and how sure it is, never a bare claim |
| Watching stops when the laptop sleeps | Say so: "Not watching 12:10 to 13:05", then catch up from CloudWatch. For cover day and night, write the CloudWatch alarm for them |
| Region switching leaks one region's cache into another | Put region and profile in every cache key first, with a test that reads the same name in two regions |
| The codebase outgrows its rules | New work goes to the web app only; the notebook windows stay frozen |

## How we'll know it works

No tracking gets added: the promise is that nothing leaves your machine. So measure on demo data, and by asking five
real users.

- Install to first useful sentence: under 60 seconds.
- Home to the cause of a failure: 2 clicks.
- Five things watched: under 30 seconds.
- A failure to a notification: under 2 minutes.
- The question for users after two weeks: "Is the tab open right now?"

## Decisions for you

The first two were answered on 26 December 2026. The last two weren't: they stand as recommended until you say
otherwise.

1. **May the app change AWS, beyond uploads and Invoke? Yes.** Off by default, with an Undo, and nothing that deletes
   data. The rule in CLAUDE.md changes with the pull request that builds feature 3, not before.
2. **May Home read several services at once, if the user chose to follow them? Yes.** Only what they chose to follow;
   everything else is still read one service at a time.
3. **Who is it for?** Recommended: anyone on AWS, not only data scientists on SageMaker. That puts CloudWatch Logs, ECS
   and RDS ahead of more SageMaker and Bedrock work.
4. **May alerts leave the machine**, such as to Slack? Recommended: desktop notifications first, then Slack only if a
   user sets it up.
