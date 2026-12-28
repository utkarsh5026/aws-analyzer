---
title: "Watch"
description: "How to keep Lambda functions, SQS queues, Step Functions state machines, DynamoDB tables and APIs current on one tab, be told when something fails or finishes, and read what happened behind the bell."
---

<p class="eyebrow plain">Watch</p>

# Watch several things at once { #watch }

Pick the functions, queues, state machines, tables and APIs you care about, and one tab keeps them all current on the same clock: what needs attention, what went first, and what they were all writing then.
{ .lede }

<video controls muted playsinline preload="none" poster="../videos/watch-catches-a-failure.webp" width="984" style="width:100%;height:auto" aria-label="A 30-second video of Watch: five things on the wall, all fine; on another page a notice says order-pipeline's last execution failed; the wall shows it needs attention while the other four are fine; See the cause opens its failures, LoadOrders failing with KeyError in orders-etl"><source src="../videos/watch-catches-a-failure.mp4" type="video/mp4"></video>

Watch catching a failure, in 30 seconds, on the [demo's made-up account](start.md#demo). It looks more often in the video than it does for you, and the wait for the notice is cut out.
{ .muted }

![The Watch tab beside Home, marked 1: orders-etl needs attention, it began 9 minutes ago and the other 4 are fine. Under it the last hour on one clock, a row each: orders-etl's calls a minute with the failed ones in red, KeyError: 'customer_id' and See the cause; then order-pipeline, report-api, email-jobs and sessions, fine. Below, What they're writing: their log lines in one live list, the errors in red](../images/browser-watch-light.webp#only-light){ width="1280" height="1060" loading=lazy }
![The Watch tab beside Home, marked 1: orders-etl needs attention, it began 9 minutes ago and the other 4 are fine. Under it the last hour on one clock, a row each: orders-etl's calls a minute with the failed ones in red, KeyError: 'customer_id' and See the cause; then order-pipeline, report-api, email-jobs and sessions, fine. Below, What they're writing: their log lines in one live list, the errors in red](../images/browser-watch-dark.webp#only-dark){ width="1280" height="1060" loading=lazy }

One of five needs attention, and the line under the headline says since when: start there.
{ .muted }

- **Point at a minute** to read every row's number at that moment.
- **Click a minute** to see what they all wrote in it. *Back to live* goes back to the newest lines.
- **All its numbers** opens a row into everything read about it: failed calls, calls turned away, the longest run.
- **A dashed line** marks when a function was changed, and when Watch saw something fail or recover.

When it can't tell which failed first, it doesn't say. Queues and tables write no log, a Standard state machine's isn't read, and an API's lines are its access log, if it keeps one: without a log, a thing has a row and no lines. It follows 10 log groups at a time, what's failing first, in the region the page reads.

Press **Watch** on a thing's page, or on its line in a list, or press <kbd>W</kbd> on its page; *Watch something* on the tab finds any of them by name. You can watch Lambda functions, SQS queues, Step Functions state machines, DynamoDB tables and API Gateway APIs, up to 30, in any region the thing's address names.

- **A function needs attention** when its calls fail or are throttled, and its row names the most common error. One a little out of the ordinary, close to its timeout for example, is amber.
- **A queue needs attention** when messages wait and nothing takes them, or when it's a dead-letter queue holding any. A queue that's emptying says when it will be done.
- **A state machine needs attention** when its last execution failed, until one works, so a nightly run that failed is still there in the morning. One that runs many times an hour needs it when a share of its executions fail. The row names the state it stopped at and the error; an execution running far longer than the others is amber.
- **A table needs attention** when it keeps turning requests away (throttling), and its row says whether they were reads or writes and on which index. A short burst, or using over 90% of the capacity it's set to, is amber.
- **An API needs attention** when its requests end in a server error (5xx), and its row names the route and the error, read from its access log: `504 on POST /orders: Endpoint request timed out`. Refusing half its requests (4xx), or taking nearly as long as API Gateway waits, is amber. Its main stage is the one watched.

When something starts needing attention, a notice says so on whatever page you're on, and the count shows on the Watch tab and in the browser tab's title. It stays until you close it or open the wall. When the thing recovers, a short notice says that too. Both are kept [behind the bell](#notifications).

## Tell me when… { #tell-me }

Go and do something else, and be told once when what you're waiting for is over.
{ .gist }

Press **Tell me when…** on a thing's page, or the bell on its row in *Watch*, and pick one:

| On | It tells you when |
|---|---|
| A queue | it's empty: nothing waiting, being processed or delayed, in two looks in a row |
| A state machine | everything running now has finished, or the next execution ends |
| A Lambda function | its next 10 or 50 calls have worked, or as soon as one fails: press it right after a deploy |
| An API | its next 50 requests had no server error, or as soon as one does |
| A table | it and its indexes are ready, after you add an index or change its capacity |

A notice says so on whatever page you're on. While the page is hidden, your browser shows a desktop notification instead; it asks for your permission the first time. The thing's row in *Watch* says how far it is ("12 of 50 so far, none failed"), then how it ended, until you dismiss it.

One run of something (an execution, a sync, a deployment) needs none of this: [just open it](#when-its-done). An Express workflow's executions can't be waited for, because Step Functions doesn't list them. Calls and requests are counted from CloudWatch, which is about three minutes behind.

## Saved sets { #watch-sets }

Keep a wall under a name, like *Checkout* or *Nightly ETL*, and bring it back with a click.
{ .gist }

- **Save one:** press **Sets** on the Watch tab, type a name and press <kbd>Enter</kbd>. The button then shows that name.
- **Open one:** pick it in the same list. Its things take the place of what's on the wall. Anything you asked to be told about stays, and if something on the wall is in no set, it asks before dropping it.
- **Change one:** open it, add or remove things, then press *Save changes to Checkout*.
- **Delete one:** press the bin beside it, twice. What's on the wall stays.

**Watch a whole workflow:** on a state machine's page, under *What it calls*, press **Watch it and what it calls**. The state machine goes on the wall with every function, queue, state machine, table and API its steps name. A topic can't be watched yet, and neither can something the workflow picks while it runs.

Only the open set is read, so the others cost nothing and don't tell you anything. You can keep 20.

??? more "How often it reads, what it costs, and what it keeps"

    `aws-analyzer serve` does the reading, so it's the same however many browser tabs are open: a queue's counts (GetQueueAttributes, never ReceiveMessage), a Standard state machine's newest executions (ListExecutions) and a table's status (DescribeTable, never its items) every 20 seconds, and each thing's CloudWatch numbers once a minute, in one GetMetricData request for up to 500 metrics. A function's newest log lines, an API's access log and the end of a failed execution's history are read only while it's failing. The list of lines is read only while the tab is open (FilterLogEvents, which costs nothing). The wall says what that costs, about 7 cents for four things over a working day.

    It stops reading when no page has asked for 12 hours, and starts again when you open one. Closing the page doesn't stop it before that; stopping `aws-analyzer serve` does. Start it again and it goes on watching by itself, before you open a page, for those 12 hours. Something that began failing while it was stopped is told then; something that failed and recovered meanwhile isn't.

    Run two servers on the same profile and region and they share one wall. One of them reads AWS and the other shows what it read, so you pay once; stop the one that reads and the other takes over. On Windows, each reads for itself.

    What you watch is kept in one small file on your machine, `~/.cache/aws-analyzer/watch/watches.json` (names, your saved sets, what to tell you about each, and a week of what failed and recovered), so it's there next time and a restarted server goes on waiting. Small files beside it hold the newest wall and say which server reads. `AWS_ANALYZER_WATCHES` names another file, or `off` to keep nothing.

## Open it, move on, be told when it's done { #when-its-done }

Open something that's still running and leave whenever you like. You're told when it ends and how it went, on whatever page you're on by then.
{ .gist }

| Open one that's running | It tells you |
|---|---|
| A Step Functions execution | whether it worked, or the error |
| A knowledge base's sync | how it went and how many files were left out |
| A Glue job's run | whether it worked, or why not and what to change |
| A SageMaker training job or pipeline run | whether it worked, or the reason it failed |
| An ECS deployment | that it's done, failed or was replaced by a newer one |

It doesn't matter who started it: you, a schedule or a teammate.

- **On its page**, a green *Will tell you when it's done* says it's followed. Click it to not be told; it's remembered for that run.
- **When you leave**, a note in the corner says so once. *On my desktop too* asks your browser to show it while the page is hidden.
- **If you stay**, the page reads itself again when it ends.
- **In a list**, nothing is followed by itself: press *Tell me when it's done* beside the run you picked.
- **Never by itself:** turn off *Always tell me about what I open*, behind the bell. The button on each page still works.

??? more "What it reads, and for how long"

    One small request to AWS each time: every 2 seconds at first, then less and less often, down to once a minute for something that has run for 20 minutes or more. It goes on with the page closed, for as long as `aws-analyzer serve` runs, and a restarted server carries on where it was. Up to 50 things are followed at once. An Express execution can't be: Step Functions doesn't say how one ended.

## Everything that happened, behind the bell { #notifications }

Start something, go and do something else, and Nim tells you when it's over. What you missed waits behind the bell at the top of every page.
{ .gist }

![The bell's list open over the home page. Nim, under a small storm, says: One thing needs you. It's orders-etl: Failed with KeyError: 'customer_id'. The rest is good news: 2 things finished fine. Below, See its run, the questions What do I do first? and What finished?, then Needs you with the failed call, See its run and Ask the agent why, and Today with an order-pipeline execution that worked and the agent's answer](../images/browser-bell-light.webp#only-light){ width="1280" height="860" loading=lazy }
![The bell's list open over the home page. Nim, under a small storm, says: One thing needs you. It's orders-etl: Failed with KeyError: 'customer_id'. The rest is good news: 2 things finished fine. Below, See its run, the questions What do I do first? and What finished?, then Needs you with the failed call, See its run and Ask the agent why, and Today with an order-pipeline execution that worked and the agent's answer](../images/browser-bell-dark.webp#only-dark){ width="1280" height="860" loading=lazy }

Nim sums it up and says where to start; a question under it is answered from the list, with no AI.
{ .muted }

| It tells you about | When |
|---|---|
| A Lambda function you invoked | the call ends: whether it worked, or the error and its line |
| An execution or a sync you started, and [what you opened while it ran](#when-its-done) | it ends, however long it takes, while `aws-analyzer serve` runs |
| The agent, or a knowledge base's chat | the answer is ready |
| Files you copied or uploaded in S3 | they're all there, or some aren't and why |
| A command on another tab | it finishes or fails |
| Anything you [watch](#watch) | it starts failing, recovers, or what you [asked to be told](#tell-me) happens |

- **While it runs**, a dot on the bell says so, and *Under way* in its list shows for how long. The ✕ there stops one from being told.
- **When it ends**, Nim says so in the corner of whatever page you're on. Not if you stayed and saw it end.
- **How Nim stands says what kind of news it is**: a small wave for something that finished, a bug in a jar for what's back to normal, a question sign when the agent needs your choice, a warning sign for a failure, a padlock for a missing permission. Then it stands still.
- **Good news goes by itself** after 8 to 10 seconds, but not while you're pointing at it. A failure stays until you close it or look at it.
- **Needs you** comes first: what failed and you haven't looked at, and what's still failing.
- **A watched thing that fails and recovers is one line**, with how long it lasted.
- **Ask the agent why**, on a failure, asks the agent about that function, state machine, queue or API.

Opening a line marks it as looked at. *Clear* forgets the list, but for what hasn't recovered yet.

??? more "What isn't there, and where the list is kept"

    Something you stopped yourself isn't news. An Express execution isn't followed once you leave it, because Step Functions doesn't say how one ended; its log does, on its page. A function's call or an answer that was still running when `aws-analyzer serve` stopped isn't told either; what runs in AWS by itself is, once it's back.

    The list is one file on the server, `~/.cache/aws-analyzer/watch/watches.notifications.json`, beside what you watch, so it's still there after a restart. It holds titles and a line each, never a call's event or answer in full. What's still followed is in `watches.follows.json` beside it.
