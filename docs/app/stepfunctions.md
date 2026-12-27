---
title: "AWS Step Functions in the browser"
description: "How to follow Step Functions in aws-analyzer: the state machine list, an execution live with its logs, why executions fail, comparing two, and starting one again."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/stepfunctions.svg" alt="" width="32" height="32"> AWS Step Functions</p>

# See where an execution stopped, and why

Every state machine and how its executions ended. Follow one live with its logs, compare it with one that worked, and start it again.
{ .lede }

## Every state machine, at a glance { #machines }

Step Functions opens on every state machine in the region, the failing ones first, the way the [function list](lambda.md#functions) lists functions.
{ .gist }

A line per state machine: its name, type and how many states it has, its status in a word or two (Failing, Not run, Worth a look or Healthy), then the executions started, the share that didn't succeed, the average run time and what it costs a month, over the last 7 days.

It reads in two steps, so the names show at once: first the state machines and their definitions, then CloudWatch's numbers. A warning its definition alone gives, like a callback with no timeout, shows after the first. The server keeps what it read for 5 minutes; ↻ Read again reads it afresh. It reads the server's own region, the one each state machine's page reads.

- **The views** show all of them, the ones worth a look or the healthy ones, and, when any is, the Express ones, those that keep no execution logs, or those that didn't run.
- **The search** keeps the state machines with every word you type in their name, description, type or the Lambda functions they call.
- **A click on a line** shows it at a glance beside the list: what's wrong in a sentence, how its unsuccessful executions split, its type, states, logging, when it was made, its runs and cost, and the functions and state machines it calls, each opening its page. Its name opens its own page.
- **Analyze** reads its page (its definition, 7 days of numbers and its newest executions), then lists what's worth fixing, a line each that opens the tab about it.

Above the list is the region in a line: how many executions ran in 7 days, the share that didn't succeed and about what they cost a month. There's no menu of reports beside it: click a state machine's name and everything about it is in its page's tabs. An old link to a report, such as `graph` or `compare`, opens the page that took its place.

On a state machine's *Overview*, **Where time goes** colours its graph by time and lists each state under it: its runs, its median and longest, its share of the time and its tries, then what would make it faster. *Copy as Mermaid*, on the *Definition* tab, copies the flow as a diagram for a README.

## Why a state machine fails { #failures }

A state machine's *Failures* tab names the failure to start with, then says what to do about each one.
{ .gist }

- **When they failed**: a line per cause with a dot per execution, under CloudWatch's count of every execution a day. A dashed line is a deploy, so a cause that began right after one stands out.
- **Why they failed**: each state and error that stopped an execution, the last day's first. Pick one to see its error and what to do, step by step, with a Retry rule to paste when a Retry would help.
- **Behind it**: the Lambda run of the newest one, the executions themselves, and the commands that redrive them, to copy. Nothing is redriven for you.

It reads the newest 50 failed executions, and says so when there were more. An Express workflow's failures come from its log group, so it needs logging on.

## What's behind a problem: Investigate { #investigate }

**Investigate**, on any problem a state machine's page shows, has the agent look for its cause and tell you what to do, without leaving the page.
{ .gist }

![Investigate on order-pipeline: Cause found, orders without a customer_id break it since orders-etl last changed; a map from the change to the function and an order that came without a customer_id, through LoadOrders failing with KeyError, to a customer who has paid for an order that wasn't loaded; then the changed line, finding what sends such orders and the command that redrives the execution, beside what this doesn't explain and what was ruled out](../images/browser-investigate-sfn-light.webp#only-light){ width="984" height="861" loading=lazy }
![Investigate on order-pipeline: Cause found, orders without a customer_id break it since orders-etl last changed; a map from the change to the function and an order that came without a customer_id, through LoadOrders failing with KeyError, to a customer who has paid for an order that wasn't loaded; then the changed line, finding what sends such orders and the command that redrives the execution, beside what this doesn't explain and what was ruled out](../images/browser-investigate-sfn-dark.webp#only-dark){ width="984" height="861" loading=lazy }

Why some orders fail at LoadOrders, on demo data.
{ .muted }

It follows a failure into the Lambda function behind it: its run, its errors and its last change. It also compares the execution with one that worked.

- **Beside the verdict**, the button takes every problem together, or reads *Look deeper* when nothing is wrong.
- **On the *Failures* tab**, each cause has its own.
- **On an execution's own page**, it looks into that execution alone.

It only reads: the commands, a redrive included, are yours to run. Where an execution's history or logs are gone, it says what it couldn't check. [What a case shows](lambda.md#investigate) is in Lambda's guide.

## One execution, in a tab of its own { #execution }

*Own tab* puts one Step Functions execution on a page made for a wide screen. Its *Steps* tab has everything about each step in one view.
{ .gist }

On a state machine's *Executions* tab, pick an execution and click **Own tab**, or press `o`. The list stays open in its own tab, so you can open two executions and go from one to the other.

- **At the top**: what happened in a sentence, with the Lambda run that broke it a click away, then how long it took, its steps, its retries and its slowest step.
- **On the left**: the path it took through the flow, which stays in view as you scroll.
- **On the right**: where its time went, a bar per state, and under it the step picked: its tries, error and log, then its **Input** or **Output**, one at a time across the panel.
- **Below**: what to know, the execution's own input and output, a **Start again** link that opens the [Start tab](#start) on its input, and the commands to redrive it, to copy.

Click a state or a bar to pick its step, or press `j` and `k` to go through them. The step is in the address, so a bookmark opens on it. An execution another one started opens on this page too.

## Watch an execution live, with its logs { #execution-logs }

An execution's *Logs* tab shows what every step wrote, on one clock, as it happens. Branches that run together have their logs side by side.
{ .gist }

A running execution opens on it. For one that has ended, click **Logs** on the *Executions* tab, or the *Logs* tab on its own page.

- **What it's doing** is one sentence at the top: which branch the others wait for, how many items are done, what is being tried again. Once it has ended, it says how it went, and **Show the line** goes to the log line behind a failure.
- **The flow** fills in from left to right. A Map is a square per item, and a step that takes much longer than it usually does turns amber.
- **The log** splits into a lane per branch or item when the execution does, and joins again after it. Lines on one row happened at the same moment. A Map that works on more than four items at once shows three of them, and any other that goes wrong in the fourth lane.
- **One stream** puts every line in time order instead, with a coloured rail per lane.
- **The track** goes back: drag it, or pause and play from there. The execution runs on meanwhile, and **Live** returns to it.

Click a step for its tries, input and output, and the link to its Lambda run. **Find** searches every step's lines, and **Problems** keeps the errors and warnings.

??? more "Keys, and where the lines come from"

    `1` and `2` switch the layout, `/` finds, space pauses, `l` goes back to live, and `Esc` closes the step.

    The history is read every 2 seconds and the logs every 4, while the page is open. CloudWatch Logs hands lines over a few seconds after they're written, so the newest ones arrive a little late. *Logs read 2 s ago* says how fresh they are.

    Step Functions gives a try's request ID once it ends. Until then its lines are found by the item they name, or by when they started, so two tries that began together can swap lanes for a moment. The step's panel says which way was used.

    A distributed Map's items run as executions of their own, which this log doesn't follow. Only Lambda functions have lines here; another service's step says what it was asked for.

## Compare an execution with one that worked { #compare-executions }

*Compare* puts an execution beside the last one that succeeded before it, and says what sets it apart.
{ .gist }

Click **Compare with one that worked** on an execution that didn't succeed, or its *Compare* tab on any. *Beside* picks another one instead, whether it worked or not.

- **In a sentence**: the likely cause, such as "Its input has no customer_id, which ord-cfae's had".
- **State by state**: how long each took in both, its tries, and where one stopped or took another branch. Click a state to see that step of the execution.
- **Input fields that differ**: the ones missing, empty or of another type. Values that only differ, such as an order's number, aren't listed.

## Start an execution, or start one again { #start }

A state machine's *Start* tab starts a new execution from here, with an earlier one's input or your own.
{ .gist }

On an execution, click **Start again**: the tab opens with that execution's input, ready to send or edit. From the *Start* tab itself, pick the input of the last one that failed or succeeded, or type your own JSON. Then click **Start execution**.

The page follows the new execution as it runs, a bar per state, and says how it ended. *Open the execution* puts it on its own page.

!!! warning ""

    This runs for real: whatever its states write, send or charge happens again, and it's billed. It starts from the first state, with the state machine as it's defined now.

- **Its name** is picked for you, or type one. A name can be used only once in 90 days, and the page says so when it's taken.
- **One click starts one execution.** The request is never sent twice, and a double click counts once. If the connection drops, the page says it may have started, so look at *Executions* before you try again.
- **To go on from the state that failed** instead of the beginning, copy the redrive command on the *Failures* tab. The page doesn't redrive for you.
- **It's [checked first](permissions.md#permission-check).** You need `states:StartExecution`, and the state machine's role needs what its states call. If something is missing, the tab says what before you start.

## What a state machine says { #definition }

A state machine's *Definition* tab shows its Amazon States Language as coloured JSON beside a list of its states.
{ .gist }

- **Pick a state**, or find it by name, kind or what it calls, to go to its lines. Clicking in the text works the other way: the list and the strip above follow the cursor.
- **The strip** says what the state is, links to what it calls, and names the states it goes to, each a click away. *Copy state* copies its JSON alone, and *On the graph* opens it on the Overview.
- **Fold states** leaves one line per state, so a long workflow fits on a screen; *Find* (or Ctrl F) searches the text, and *Wrap* wraps long lines.
- **An amber mark** on a line is a state that risks something, with why under it.

The state you pick is in the address, so a bookmark opens on it.
