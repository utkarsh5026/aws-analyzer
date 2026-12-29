---
title: "AWS Lambda in the browser"
description: "How to find failing, slow and costly Lambda functions in aws-analyzer: the function list, what is running now, and a page per function with its errors by cause, runs, performance, cost and code."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/lambda.svg" alt="" width="32" height="32"> AWS Lambda</p>

# Find which function fails, and the line that does it

Every function in one list, worst first. Each has a page with its errors grouped by cause, its logs run by run, how fast it runs, what it costs and its code.
{ .lede }

<div class="quick" markdown>

Questions it answers
{ .qgroup }

-   [Which of my functions need me?](#functions) <span class="how">click Lambda</span>
-   [What's wrong with a function, and what's it connected to?](#overview) <span class="how">its Overview tab</span>
-   [What's really behind a problem?](#investigate) <span class="how">Investigate, on the problem</span>
-   [How fast does it run, and how close to the timeout?](#performance) <span class="how">its Performance tab</span>
-   [Would less memory save money?](#cost) <span class="how">its Cost tab</span>
-   [Everything about one function, in one place?](#function) <span class="how">open it from the search</span>
-   [Why is a function failing, and since when?](#errors) <span class="how">its Errors tab</span>
-   [What's in its code, and where is something used?](#code) <span class="how">its Code tab</span>
-   [Read several of its files side by side?](#code-editor) <span class="how">Open in editor, or Ctrl P</span>
-   [It worked last week. What changed?](#changes) <span class="how">its Changes tab</span>
-   [What's running in Lambda right now?](#live) <span class="how">Lambda › Running now</span>

</div>

## Every function, at a glance { #functions }

Click Lambda and you're on the list of every function in the region, the ones worth a look first. Click a function's name and you're on its page.
{ .gist }

![Lambda's page, its function list, with only the services' icons beside it: the region menu set to us-east-1, Running now and Read again, and 14 functions, 13 worth a look, read just now; a banner saying 3 of 14 functions are on a runtime past end of support; a search box and the views All, Worth a look, Healthy, Old runtime and Can save; a line per function, problems first, each with its name and runtime, its status and its calls and errors: orders-etl Failing, report-api Runtime ended, churn-scoring Worth a look, support-agent-actions Healthy, charge-card Not used; beside the list orders-etl at a glance, its memory, timeout, last deploy, calls, average run and cost, called by SQS, S3 and API Gateway, and after Analyze, 12 things worth fixing, the first its failed calls](../images/browser-functions-light.webp#only-light){ width="1280" height="900" loading=lazy }
![Lambda's page, its function list, with only the services' icons beside it: the region menu set to us-east-1, Running now and Read again, and 14 functions, 13 worth a look, read just now; a banner saying 3 of 14 functions are on a runtime past end of support; a search box and the views All, Worth a look, Healthy, Old runtime and Can save; a line per function, problems first, each with its name and runtime, its status and its calls and errors: orders-etl Failing, report-api Runtime ended, churn-scoring Worth a look, support-agent-actions Healthy, charge-card Not used; beside the list orders-etl at a glance, its memory, timeout, last deploy, calls, average run and cost, called by SQS, S3 and API Gateway, and after Analyze, 12 things worth fixing, the first its failed calls](../images/browser-functions-dark.webp#only-dark){ width="1280" height="900" loading=lazy }

The function list, orders-etl picked and analyzed beside it.
{ .muted }

A line per function, kept short: its name and runtime, its status in a word or two (Failing, Not used, Runtime ended, Worth a look or Healthy), then its calls, the share that failed, its average run time and what it costs a month, over the last 30 days.

It reads in three steps, so the names show at once: first the functions, then CloudWatch's numbers, then who each one's resource policy lets call it. The line under the title says which step it's on; when it's done, pointing at it says how many CloudWatch metrics it read and what that cost. The server keeps what it read for 5 minutes, so another tab reads nothing; ↻ Read again reads it afresh.

- **The views** show all the functions, only the ones worth a look, or only the healthy ones.
- **The search** keeps the functions with every word you type in their name, description, runtime or triggers.
- **A click on a column** sorts by it, the largest first; again, the other way. The list starts problems first.
- **A click on a line** shows the function at a glance beside the list, from what the list already read: what's wrong in a sentence, its memory, timeout, last deploy, calls, average run and cost, and what calls it. ‹ › go to the lines either side, Esc closes it. Its name opens [its page](#function).
- **Analyze** reads the function's settings, triggers and 30 days of numbers (about as long as opening its page), then lists what's worth fixing, a line each that opens the tab about it. Nothing more is read until you press it.
- **The region picker** reads another region, or every region at once. Each line has the region's flag, city and code, and how many functions it holds once read; type a city, a country or a code to find one, or paste an ARN or a console link and it finds the region in it. Every command's `region` option is picked the same way.

## What's running now in Lambda { #live }

*Running now*, above Lambda's function list, shows which functions ran in the last 10 minutes and keeps it up to date while it's open.
{ .gist }

![Lambda's function list with Running now open above it: 2 functions ran in the last 10 minutes; report-api, and orders-etl, where about half the calls failed; each with a bar a minute, the failed part in red; under them, read just now, every 60 s, for up to 15 minutes, with what those reads cost; then the list of functions](../images/browser-live-light.webp#only-light){ width="1280" height="800" loading=lazy }
![Lambda's function list with Running now open above it: 2 functions ran in the last 10 minutes; report-api, and orders-etl, where about half the calls failed; each with a bar a minute, the failed part in red; under them, read just now, every 60 s, for up to 15 minutes, with what those reads cost; then the list of functions](../images/browser-live-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

*Running now*: a line per function that ran, its calls a minute, the failed part in red.
{ .muted }

Each line is a function's calls, failed calls and most runs at once in the last 10 minutes, from CloudWatch, which publishes each minute a minute or two late. A name opens its page. It reads the region `aws-analyzer serve` runs in, so the button isn't there while you look at another one, and nothing is read until you press it. The server reads once a minute however many tabs are open, and stops after 15 minutes so a forgotten tab doesn't read CloudWatch all day: *Watch again* goes on, and Pause stops it sooner. The line under the list says what reading costs.

## A function's page { #function }

Each Lambda function has a page of its own: its name and what the search knows about it, then a tab for each question about it.
{ .gist }

![orders-etl's page in the browser: its name, then its tabs from Overview to Invoke, Logs picked: the time picker set to Last 24 hours, a search box, the chips All 73, Failed 15, Timed out 3, Logged an error 0 and Cold starts 8, a line per run with its time, status, run time and what it logged, and under its line the failed run opened: KeyError: 'customer_id' in red, its start, run time, memory, version, and the start of its log lines](../images/browser-function-light.webp#only-light){ width="1280" height="800" loading=lazy }
![orders-etl's page in the browser: its name, then its tabs from Overview to Invoke, Logs picked: the time picker set to Last 24 hours, a search box, the chips All 73, Failed 15, Timed out 3, Logged an error 0 and Cold starts 8, a line per run with its time, status, run time and what it logged, and under its line the failed run opened: KeyError: 'customer_id' in red, its start, run time, memory, version, and the start of its log lines](../images/browser-function-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

orders-etl's Logs tab, its failed run open.
{ .muted }

**Logs** lists the function's runs, a line each: when, how it ended, run time, memory used, cold start and what failed. Chips keep the failed, timed-out or cold ones; the search box finds every line holding some words (AND, OR and NOT work) and brings back the runs they're in, whole. A click opens the run under its own row, the list's full width, in the page's colours (light or dark with the theme): each line with its level and its time from the run's start, a JSON line's fields as chips, the REPORT line's numbers, and a traceback with the function's own failing line picked out. A failed run opens on the lines around its error (*N lines before the problem* unfolds the rest), and *Every line*, *Its own* and *Errors and warnings* choose which lines show. Several runs can be open at once, and *Fold* closes them. The search box also asks the runs' fields, as `runs()` does in a notebook: `duration > 15s and cold`, `memory_share > 80%`, or a field the function logs, like `rows > 1000` (*Fields* lists them, Lambda's and its own, and a click puts one in the box). *Sort* orders the runs by any field, and *Group by* sums them up per error type, version, hour or one of its own fields, a click on a group keeping its runs in the list. **Ask in words** writes the search for you ([below](#ask-logs)). **Live** follows the function's new lines every 5 seconds, as the notebook explorer's Live tab does: their runs join the list (the new ones marked green on the left), a run still going fills in when it ends, and it stops after 15 minutes or when you leave the tab. *Pause* holds the list still while you read, with the number of runs waiting on the button. Stopping keeps the runs it brought, and following again, or a connection that dropped, goes on from the last read. It's off while a search narrows the list.

Every other tab opens the same way: one sentence that says what it found, with a button for the next step, a strip of the few numbers behind it, one chart, and the fixes numbered, worst first. **Settings** reads every setting in words, grouped (how it runs, memory and timeout, network and VPC, access, environment variable names, failures, logs, versions, layers), each with what it means for the function and, when a finding is about it, the command that changes it. **Performance** draws every run under the timeout, a run that hung in a lane of its own; **Errors** puts where the failed events went beside the fixes; **Cost** says which part is most of the bill and draws what each memory size would cost; **Code** opens with what the package is made of, its own code against the libraries packed with it, in one bar.

A call in a report about this function opens its tab: an error's `logs('orders-etl', request_id='...')` opens that run in Logs, so you go from a cause to the run that shows it without leaving the page. The address holds the tab, the time and the search, so a run can be bookmarked or sent. *Copy as cell* copies `ui.function_info('orders-etl')` for a notebook.

### Say which logs you want { #ask-logs }

Type it as you'd say it, press **Ask in words**, and the agent's model writes the search.
{ .gist }

| You type | It searches |
| --- | --- |
| `KeyError in the last 20 days` | lines holding `KeyError`, over 20 days |
| `slow runs with a KeyError or a ClientError` | lines holding either error, in runs with `duration > 5s` |
| `cold starts that timed out this week, slowest first` | `cold and status = timeout`, sorted by run time |

- **What it understood** shows above the runs, a part each: the words, the conditions, the time. The ✕ on a part searches again without it, and a guess (how slow is slow) is said.
- **When the limit is too small, it asks you.** A read goes through 3,000 log lines at first. If that doesn't reach back as far as you asked, the page says how far it got and offers the limit that would do, up to 100,000 lines. Nothing more is read until you press the button. CloudWatch doesn't charge for these reads; a bigger one takes longer.
- **When the logs are gone**, because the log group keeps them for less time than you asked for, it says that instead: no limit brings them back.
- **For why something failed**, the runs show and *Ask the agent* takes the question on.

!!! note ""
    The model gets your request, the names of the fields the runs have and their usual run times, never a log line. It needs a model picked on the Agent page, and each request costs one short model call.

### One run, start to finish { #run }

A run has a page of its own: what happened, where in the code, and why this run and not the others.
{ .gist }

Click **Open this run's page** under a run in **Logs**, or beside a cause in **Errors**.

- **The verdict** says what went wrong in a sentence, and whether the line that failed is new since the last published version.
- **The trip** goes box by box: what most likely called the function, then each place its code goes, marked *Ran*, *Stopped here*, *Not reached* or *May have run*. Under it is what happens to the event next: tried again, moved to a dead-letter queue, or dropped.
- **The code beside the log**: shaded lines ran, faded ones weren't reached, and the red one is where it stopped. A long silence between two log lines is marked with how long it lasted.
- **What to do** has the steps, and warns when the run wrote something before it failed, which a retry may write again.
- **Why this run and not the others?** compares it with the function's other runs that day: a field most failing runs share and few good ones do, or this run beside the nearest one that worked.

*Copy for my coding agent* copies all of it as text. A log can hold customer data, so read it before you paste it.

??? more "How it knows, and what it can't know"
    Lambda records a run's log, not its caller or the calls it made. The page works those out from the traceback, the log lines and the function's code, and says *most likely* or *may have run* when it isn't sure. Shared fields are a lead, not proof. Lines are marked for Python; other languages show the failing line. The more a function logs as JSON fields, the more the comparison can say. It only reads: `GetFunction`, `FilterLogEvents` and the settings the Overview reads.

### What it is and what's wrong: the Overview tab { #overview }

The Overview says how the function is doing, what to fix first, and what it's connected to.
{ .gist }

![orders-etl's Overview tab: the verdict Failing 9× more often since it was changed 2d ago, 3.4% of calls failed since against 0.4% in the 7 days before, with Investigate, What changed and Errors by cause; a strip of 35,528 calls, 253 failed, 4.0 s average run and 58.2 s longest of 60 s, $18.85 a month; then the share of calls that failed a day for 30 days, flat at 0.4% and jumping after the change flagged on 25 Dec](../images/browser-overview-light.webp#only-light){ width="1280" height="940" loading=lazy }
![orders-etl's Overview tab: the verdict Failing 9× more often since it was changed 2d ago, 3.4% of calls failed since against 0.4% in the 7 days before, with Investigate, What changed and Errors by cause; a strip of 35,528 calls, 253 failed, 4.0 s average run and 58.2 s longest of 60 s, $18.85 a month; then the share of calls that failed a day for 30 days, flat at 0.4% and jumping after the change flagged on 25 Dec](../images/browser-overview-dark.webp#only-dark){ width="1280" height="940" loading=lazy }

orders-etl's Overview: the verdict first, then the numbers, and the failed share split at the change.
{ .muted }

- **The verdict** says in one sentence whether it's broken and why ("Failing 7× more often since it was changed 3d ago"), with the numbers behind it and what to do next: [Investigate](#investigate), What changed, or Errors by cause.
- **The numbers** are calls, failed calls, the average and longest run against the timeout, and the monthly cost, each with a line a day. A number is red or amber only when a finding on the page is about it.
- **The chart** shows the share of calls that failed each day, with each deploy flagged. When calls began failing after a change, the line turns red at it and the level before and since is marked. Point at a day for its numbers.
- **Fix first** lists the warnings, numbered, the first one open, each with what to do and its command whole, with Copy; notes wait under **When you have time**. A call about this function, like `errors('orders-etl')`, opens its tab here. **Passing** names the checks it passed.
- **Beside it**: the run time each day against the timeout; **Wired to**, what calls it and where its failed events and logs go, a caller whose rule clashes with the function's settings in red (a box opens its own page: the queue, API, state machine, bucket or table); and **where its cost goes**, one bar of its parts.

### What's behind a problem: Investigate { #investigate }

**Investigate**, on any problem the page shows, has the agent look for its cause and tell you what to do, without leaving the page.
{ .gist }

![Investigate on orders-etl: Cause found, the last change to the code broke it, a new line fails on rows without a customer_id; a map from the change, through the line that expects customer_id and a permission the role wasn't given, to the error and the files loaded only in part; then two fixes in order, the first with the lines to change in etl.py, beside what it doesn't explain and what it ruled out](../images/browser-investigate-light.webp#only-light){ width="1148" height="921" loading=lazy }
![Investigate on orders-etl: Cause found, the last change to the code broke it, a new line fails on rows without a customer_id; a map from the change, through the line that expects customer_id and a permission the role wasn't given, to the error and the files loaded only in part; then two fixes in order, the first with the lines to change in etl.py, beside what it doesn't explain and what it ruled out](../images/browser-investigate-dark.webp#only-dark){ width="1148" height="921" loading=lazy }

One click on orders-etl's failing calls: how it happened, what to do, and what this doesn't explain.
{ .muted }

It works on anything the page lists: an error, a warning, a cost, a setting. The button beside the verdict takes all of them together and looks for the cause they share. On a function with nothing wrong it says **Look deeper**: the agent then looks for what the page's own checks can't see. The Errors tab has one for each cause.

- **What to read is up to the agent**: the errors, the code, what the last change did, the callers' limits. Each check shows as it's made, and **Stop** ends it.
- **How it happened** goes from the cause, in red, to what you see. A small number opens the check behind a claim. A step that no check shows has a dashed border and says it's a guess.
- **Do this, in order** has commands to copy and the lines to change. The agent changes nothing itself.
- **Not explained by this** and **Checked, and it isn't** say what's left open and what it ruled out. It may end without a cause, or say there's nothing to fix.
- **Ask about what it found** in the box under it, or open the whole conversation on the Agent page. The other problems it explains are marked in the list.

It needs a model, [set up on the Agent page](agent.md#agent), and counts towards the agent's daily limit.

### How fast it runs: the Performance tab { #performance }

The Performance tab shows every run of the last 24 hours, how long it took against the timeout, and what the memory says.
{ .gist }

![orders-etl's Performance tab: the verdict, typical run 4.67 s, but 3 runs hit the 60 s timeout, slower than the 24 hours before (median 3.76 s to 4.67 s); a strip of 73 runs, 4.67 s typical, 8.02 s for 1 in 10, 3 timed out, 412 MB used of 1,024 and 8 cold starts; then every run as a dot by time and run time under the 60 s timeout line, the three timeouts in red on it, cold starts in black, and under the chart the whole 24 hours' numbers, which a drag across the chart narrows](../images/browser-performance-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![orders-etl's Performance tab: the verdict, typical run 4.67 s, but 3 runs hit the 60 s timeout, slower than the 24 hours before (median 3.76 s to 4.67 s); a strip of 73 runs, 4.67 s typical, 8.02 s for 1 in 10, 3 timed out, 412 MB used of 1,024 and 8 cold starts; then every run as a dot by time and run time under the 60 s timeout line, the three timeouts in red on it, cold starts in black, and under the chart the whole 24 hours' numbers, which a drag across the chart narrows](../images/browser-performance-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

orders-etl's runs: three hung until the timeout, in red on the dashed line.
{ .muted }

- **The verdict and cards** say how long a typical run takes, how close the slow ones come to the timeout, and how that compares with the same length of time before.
- **Every run** is a dot by when it started and how long it took: grey warm, black cold starts, red failed or timed out. **Drag across the chart** and the numbers under it cover only that stretch; **click a dot** to open that run's lines in Logs.
- **How long runs take**, cold starts against warm runs, the memory used against what it has, and a container whose memory climbs run after run (a leak), then the findings.

The time to read is picked with the [time picker](around.md#time) and kept in the address. It reads each run's REPORT line from CloudWatch Logs, and the same length of time before, to compare.

### What it costs, and with other memory: the Cost tab { #cost }

The Cost tab shows what the function costs a month, each part's sum written out, and what another memory size would mean.
{ .gist }

![orders-etl's Cost tab: compute $2.44, logs $15.68 and log storage $0.74 a month, each with what was measured, the price and the sum; then With more or less memory, its runs using at most 412 of 1,024 MB, the slider at 256 MB: compute $0.61 to $2.44 a month, a typical run 4.67 s to 18.67 s, and 1 in 100 up to 164 s, past the timeout, with the sizes too small for its runs shaded red](../images/browser-cost-light.webp#only-light){ width="1280" height="800" loading=lazy }
![orders-etl's Cost tab: compute $2.44, logs $15.68 and log storage $0.74 a month, each with what was measured, the price and the sum; then With more or less memory, its runs using at most 412 of 1,024 MB, the slider at 256 MB: compute $0.61 to $2.44 a month, a typical run 4.67 s to 18.67 s, and 1 in 100 up to 164 s, past the timeout, with the sizes too small for its runs shaded red](../images/browser-cost-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

orders-etl at 256 MB instead of 1,024: up to 75% less compute, if its runs don't slow down.
{ .muted }

Each part of the monthly estimate (requests, compute, logs, log storage) shows what CloudWatch measured, the price and the sum, so you can check it. The **memory slider** works out, in the page, what another size would cost a month and how long runs might take, and says whether the runs fit in it (red when a run used more). The command that sets it is ready to copy.

!!! tip "Worth knowing"
    Memory also sets the CPU: a full vCPU at 1,769 MB, in proportion below it. Code that waits on the network stays about as fast with less memory, and code that computes slows in proportion, so the cost and run times are a range between the two. Try a size, then check the Performance tab a day later.

### What's in its code: the Code tab { #code }

The Code tab shows what's in the function's deployment package in a read-only code editor: its files, each in colour, the AWS calls each line makes, what's worth changing under the line it's about, a search across them, and where a Python name is defined and used.
{ .gist }

![orders-etl's Code tab, searched for environ: on the left 2 matches in 1 file, each line under its file with its Python icon and environ marked, and the one file too big to read named; on the right etl.py, its handler's file, in the editor with line numbers and fold arrows, environ marked wherever it appears, line 19 picked, a mark beside lines 17 and 22 for their AWS calls, and under line 22 a note that DynamoDB PutItem runs once per item where batch_writer() would send 25 at a time](../images/browser-code-light.webp#only-light){ width="1280" height="800" loading=lazy }
![orders-etl's Code tab, searched for environ: on the left 2 matches in 1 file, each line under its file with its Python icon and environ marked, and the one file too big to read named; on the right etl.py, its handler's file, in the editor with line numbers and fold arrows, environ marked wherever it appears, line 19 picked, a mark beside lines 17 and 22 for their AWS calls, and under line 22 a note that DynamoDB PutItem runs once per item where batch_writer() would send 25 at a time](../images/browser-code-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

orders-etl's code, searched for `environ`: the second line found is open in etl.py, its AWS calls marked.
{ .muted }

- **The cards and findings** say how big the package is, which file holds the handler, and what's wrong: a secrets file packed in it, a handler no file matches, size close to Lambda's limit, libraries the runtime already has.
- **The files** are a tree, the function's own folders open and the libraries packed with it folded. Each file has its language's icon. Type in the filter to find a file by name. A dot beside a file says a line in it is worth a look. A secrets file (`.env`, keys) is listed with a lock, and its text is never sent to the page.
- **The file** is in a code editor you can read but not change (Python, JavaScript, TypeScript, JSON and YAML in colour): fold a block with the arrow beside its line, **Ctrl F** to find in it, **Ctrl G** to go to a line, **Wrap** for long lines, and **Format** to lay out JSON that's on one line. A click on a line number puts that line in the address, so you can send a link to it.
- **Marks beside the lines** of a Python function: a square for each AWS call (point at it for the operation), and under a line, what's worth changing there and why: errors dropped, an HTTP request with no timeout, a list call that reads only its first page, one request per item where a batch call would do. The line under the file counts them.
- **Search its code** finds every place in its own files that holds the text, in any case, each line under its file (point at one for the function it's in), and marks it in the file. Click `Aa` in the box to tell upper from lower case, or `.*` for a regular expression, which can run over several lines. When nothing matches, it offers the closest words in the code.
- In a Python file, **Ctrl click a name** (Cmd click on a Mac), press **F12** on it, or type one in *Find a Python name*, to see where it's defined and every line that uses it. Esc closes the panel.

*Open in Code* on the Errors tab opens the failing line here. The file, line, search and name are in the address, so back, reload and bookmarks bring you back to the same view.

#### The editor, full window { #code-editor }

**Open in editor**, or **Ctrl P** anywhere on the tab, shows the same files over the whole page, for reading more than one at a time, from this function and others.
{ .gist }

![orders-etl's code full window: on the left the Explorer, the package's files as a tree with an icon for each one's language, beside a bar of icons for search, the outline and the lines worth a look; etl.py open in a tab on line 22 with its note under it, and db.py open beside it; a status bar at the bottom with Read-only, the counts of failed lines, warnings and AWS calls, the cursor and 26 lines](../images/browser-code-editor-light.webp#only-light){ width="1280" height="800" loading=lazy }
![orders-etl's code full window: on the left the Explorer, the package's files as a tree with an icon for each one's language, beside a bar of icons for search, the outline and the lines worth a look; etl.py open in a tab on line 22 with its note under it, and db.py open beside it; a status bar at the bottom with Read-only, the counts of failed lines, warnings and AWS calls, the cursor and 26 lines](../images/browser-code-editor-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

etl.py on line 22, with db.py beside it and the package's files on the left.
{ .muted }

- **The Code editor tab** is always at the top, beside Watch, and keeps what you have open. It opens Lambda functions, state machines' definitions and S3 text files, up to 12 at once.
- **Open something** (Ctrl O, or the + over the files) finds what to open. Type part of a name, or paste an ARN, a console link or an `s3://` path. Enter opens it, Ctrl Enter opens it beside, and Shift Enter adds it and lets you pick the next.
- **From the other pages**: tick functions in the Functions list, or pick **Open in the code editor** on a state machine's Definition tab or an S3 file.
- **In a definition**, a line that runs a Lambda function ends with *Open* and its name: a click shows that function's code beside it.
- **An S3 file** shows its first 1 MB, and says so when there's more. Parquet, pictures and PDFs open in S3's own browser instead. S3's names are found by path, or by name once you've listed their folder, because a bucket can hold millions.
- **Go to** (Ctrl P) finds a file by part of its name, in everything open: `pars` finds `parse.py`, `parse.py:12` opens it on line 12, and `:40` goes to line 40 of the file shown. Enter opens it; Ctrl Enter opens it beside.
- **It's laid out like VS Code**: the files and other panels on the left, tabs over the code, a status bar under it. VS Code's keys work too: Ctrl Shift E for the files, Ctrl Shift F to search, Ctrl \ to split, Alt Z to wrap, Ctrl B to fold the panel.
- **Each file you open is a tab.** The split icon at the end of the tabs opens the file in front beside itself, so you can pick another file and read a caller and what it calls together.
- **Find** (Ctrl F) says which match you're on and of how many, and shows the first one as you type. Enter goes to the next, Shift Enter to the one before. The buttons in the box match case, whole words or a regular expression, or look only in the lines you selected.
- **The code is in Monaco**, the editor in VS Code: Ctrl G goes to a line, Ctrl Shift [ and ] fold and unfold. The scroll bar marks the lines that failed.
- **Search** (Ctrl Shift F) looks through everything open, grouped by what it's in. In a function that's its own files, not its libraries.
- **Theme** is the gear at the bottom left. It starts as VS Code's own colours, light or dark as the page is, and has others such as Dracula, GitHub and Solarized, *Match the page*, and the size of the code. Your pick stays.
- **Format** (the `{}` button) lays out a JSON file that's all on one line, a value to a line, and JSON Lines too. Only the view changes: numbers and keys stay as written, and pressing it again shows the file as it is. It's greyed out when the file isn't valid JSON or is laid out already, and in a function's files while the agent's chat is open.
- **Every command** is in the list that Ctrl Shift P opens. Point at a theme there to try it.
- **The bar of icons on the left** switches between the files, the search, the file's outline (its functions, classes and methods, a click on one going to its line) and its lines worth a look. Ctrl B folds the panel beside it; drag its edge to make it wider.
- **Where you are**: the path above the code names the function, loops and conditions the cursor's line is inside, and a function's first line stays at the top as you scroll through it. *Show or hide the map of the file*, in the Ctrl Shift P list, adds a strip on the right with the whole file in small. It's off at first, because it slows long files down.
- **Esc** closes Go to, then what the agent has open, then a name's panel, then the full-window editor. In the Code editor tab, Esc never closes what you have open. What's open is in the address, so a link opens the same view.

![The Code editor tab, with 3 things open: at the left the state machine order-fulfilment with its definition.asl.json, the Lambda function validate-order with app.py, and the S3 bucket demo-lake with daily.csv, each under its service's icon; the definition in front, its lines that run a function marked, and app.py beside it, in the Dark Modern theme](../images/browser-code-together-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Code editor tab, with 3 things open: at the left the state machine order-fulfilment with its definition.asl.json, the Lambda function validate-order with app.py, and the S3 bucket demo-lake with daily.csv, each under its service's icon; the definition in front, its lines that run a function marked, and app.py beside it, in the Dark Modern theme](../images/browser-code-together-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

A state machine's definition, with the function its first state runs beside it.
{ .muted }

#### Ask about the code, in the code { #code-ask }

Select some lines and ask the agent about them. The answer comes in full, set so you can find your place in it, and you choose where to read it.
{ .gist }

![etl.py in the editor with lines 20 to 23 in red, five suggested lines in green under them that use batch_writer(), and a bar saying Suggested, not applied; beside the code, the Ask panel with Make this faster answered with a large first sentence, then a bold title and a smaller explanation for each of its two points](../images/browser-code-ask-light.webp#only-light){ width="1280" height="800" loading=lazy }
![etl.py in the editor with lines 20 to 23 in red, five suggested lines in green under them that use batch_writer(), and a bar saying Suggested, not applied; beside the code, the Ask panel with Make this faster answered with a large first sentence, then a bold title and a smaller explanation for each of its two points](../images/browser-code-ask-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

*Make faster* on lines 20 to 22 of etl.py, in the side panel, and the change it suggests, shown in the code.
{ .muted }

- **Ask from a selection.** The bar under it has *Explain*, *Why does this fail?* and *Make faster*; **Ask**, or **Ctrl K**, lets you type your own question. On the Code tab the same bar opens the editor with your question.
- **Find your place by the type.** The first sentence is the largest. Each point has a bold title beside its line number, with the explanation smaller and lighter under it. Click a title to light its line. Earlier questions fold to one line.
- **Type `@` to add another file.** Pick it from the list, or keep typing to narrow it, and the agent reads that file too. `@db.py:20-30` names some of its lines. Up to 5 files go with a question; a secrets file such as `.env` is never offered.
- **Lines that failed are marked** in red, with the error and how often it happened in the last 24 hours. Click the mark to ask why. *1 answer here* at a line's end opens that answer again.
- **A suggested change is never applied.** *Show the change* draws it over the file, and *Copy the change* copies the new lines. The lines it replaces come from the file, not from the model.

**Put the chat where you want it.** The three buttons at its top move it, with the same conversation, and it stays there next time. **Ctrl I** opens and closes it.

- **Side panel**, beside the code. Drag its left edge to make it wider.
- **Editor tab**, with more room to read. The arrows button gives it the whole editor, with each point beside its line of code.
- **In the code**, each point written under its own line. The arrows step from one to the next.

The `Aa` button makes the text bigger. It's the same conversation as *Ask the agent* on the function's page. With two functions side by side, the chat is about the one you last clicked in.

![etl.py in the editor with the answer written into it: a card above line 19 saying the code saves every order twice, line 19 lit in amber with its note under it, and more notes under the lines below](../images/browser-code-notes-light.webp#only-light){ width="1280" height="800" loading=lazy }
![etl.py in the editor with the answer written into it: a card above line 19 saying the code saves every order twice, line 19 lit in amber with its note under it, and more notes under the lines below](../images/browser-code-notes-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

*Explain* on the same lines, with the chat in the code.
{ .muted }

The agent needs [a model](agent.md) to answer with. It reads the function's code, errors and logs as it does anywhere else, and secrets are hidden before the model sees them.

??? more "What it reads"

    The last 24 hours of the function's errors, once, to mark the lines that failed (`.../errors?since=24h`). `GET /api/lambda_functions/functions/<name>/code?file=`, `.../code/search?q=`, `.../code/symbol?symbol=` and `.../code/marks`. The deployment package is downloaded once from the short-lived link Lambda's GetFunction gives, as `code()` does, and kept, so opening another file, searching or marking reads nothing new from AWS. Nothing in it is run: Python names and the lines worth marking are found by reading the code with Python's `ast`, as `how_it_works()` does. The editor is [CodeMirror](https://codemirror.net), read-only, loaded only when a file is first shown, with each language's support loaded when a file in it is.

### What changed: the Changes tab { #changes }

The Changes tab compares two versions of a function line by line, and says first whether the change can break it by itself.
{ .gist }

![orders-etl's Changes tab: version 1 compared with $LATEST; the verdict It now calls DynamoDB PutItem, which it didn't before; its versions on a line, v1 and $LATEST joined; then 2 of 7 files changed, +3 −1 lines, no libraries, 1 new AWS call and 1 setting; and the new call with the permission its role needs, dynamodb:PutItem](../images/browser-changes-light.webp#only-light){ width="1280" height="800" loading=lazy }
![orders-etl's Changes tab: version 1 compared with $LATEST; the verdict It now calls DynamoDB PutItem, which it didn't before; its versions on a line, v1 and $LATEST joined; then 2 of 7 files changed, +3 −1 lines, no libraries, 1 new AWS call and 1 setting; and the new call with the permission its role needs, dynamodb:PutItem](../images/browser-changes-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

orders-etl's code now, against the version before it.
{ .muted }

![Further down the tab: the two changed files on the left, etl.py open beside them with the lines added in green, line 22's table.put_item with a note under it that its role needs dynamodb:PutItem, and the environment variable ORDERS_TABLE as set where it wasn't](../images/browser-changes-code-light.webp#only-light){ width="1280" height="800" loading=lazy }
![Further down the tab: the two changed files on the left, etl.py open beside them with the lines added in green, line 22's table.put_item with a note under it that its role needs dynamodb:PutItem, and the environment variable ORDERS_TABLE as set where it wasn't](../images/browser-changes-code-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The file that changed, with the permission its new line needs.
{ .muted }

- **It starts with the code now (`$LATEST`) against the newest published version that's different.** Pick any two in the lists, or click a version on the line to see what it changed from the one before. A dashed dot is a version published with the same code.
- **The verdict names what fails runs by itself first:** a Python file with a syntax error it didn't have, or an environment variable taken out that the code still reads. Then AWS calls the code didn't make before, its files, its libraries, or only its settings.
- **Each changed file is a click away**, handler's file first. *Open in Code* shows the whole file. The versions and the file are in the address, so a link brings someone to the same comparison.
- **Overview's *What changed* opens it** when calls fail more often since the last change.

!!! tip "Worth knowing"

    Lambda keeps the code of published versions only. A function with none has nothing to compare: the tab gives the `aws lambda publish-version` command to run after each deploy from now on.

??? more "What it reads"

    `GET /api/lambda_functions/functions/<name>/changes?old=&new=`: the function's versions, both versions' settings, and both deployment packages from the short-lived links Lambda's GetFunction gives, as `diff()` does. Nothing in them is run. Environment variables are compared by name, their values never shown, and a secrets file (`.env`) is only said to differ.

### Why it's failing: the Errors tab { #errors }

The Errors tab answers "what's breaking, since when, and where in the code" on one screen, and a drag across its chart narrows it to the hours you care about.
{ .gist }

![orders-etl's Errors tab in the browser: the time picker set to Last 24 hours, then the verdict "8 events were lost, 2 causes are still failing and 1 stopped" with 92 of 2,517 calls failing, a chart of calls and failed calls an hour on their own scales, a lane of dots under it for each cause (KeyError, Timeout, ClientError), and the causes as a list, KeyError: 'customer_id' picked and opened beside it](../images/browser-errors-light.webp#only-light){ width="1280" height="1300" loading=lazy }
![orders-etl's Errors tab in the browser: the time picker set to Last 24 hours, then the verdict "8 events were lost, 2 causes are still failing and 1 stopped" with 92 of 2,517 calls failing, a chart of calls and failed calls an hour on their own scales, a lane of dots under it for each cause (KeyError, Timeout, ClientError), and the causes as a list, KeyError: 'customer_id' picked and opened beside it](../images/browser-errors-dark.webp#only-dark){ width="1280" height="1300" loading=lazy }

orders-etl's Errors tab, its first cause open.
{ .muted }

Under the verdict, the chart shows calls and failed calls in each period, each on its own scale, with a dashed line where a version was published or the function changed. Under the chart, each cause has a lane with a dot in every period it logged a line, so you can see when one started, whether it lines up with a deploy, and which have stopped. **Drag across the chart** to pick a range: the causes count only their lines in it. *Show the whole window* puts it back. Nothing is read again.

The causes are listed still failing first, each with how many lines, the versions that logged it and whether it's new, still failing or stopped. Pick one, from the list, its lane or the panel's ‹ ›, and the panel beside it shows:

-   what it means and what to do, with commands to copy;
-   the line of the function's own code it fails at, with the lines around it (*Open in Code* opens the whole file on that line);
-   the runs that hit it, each run's lines a click away (*Open this run in Logs* opens it there, and *Find every run it failed in* searches the Logs tab for the cause).

Below them, what happened to the failed events (lost, kept in a dead-letter queue, with the caller) and the findings that aren't one cause's own. The [time picker](around.md#time) picks the window, which the address keeps.

??? more "What it reads"

    `GET /api/lambda_functions/functions/<name>/errors?since=24h` (or `since=` and `until=` moments): the same reads as `errors()` (CloudWatch Logs' error lines, CloudWatch's numbers and what calls the function), plus the function's published versions for the deploys. The failing line comes from `.../source?file=&line=`, which reads the deployment package once, as `code()` does, and a run's lines from the Logs tab's read. The chart is drawn with [Recharts](https://recharts.org), loaded only when the tab opens.

### Try it with your own events: the Invoke tab { #invoke }

Run the function with several events side by side, and watch every call as it happens.
{ .gist }

![orders-etl's Invoke tab in the browser: three events in tabs, Order 42, Order 43 and No customer, over an editor holding the open one, with the buttons Invoke with No customer and Invoke all 3 inputs beside it; under them, 2 of 4 calls failed, and in red No customer: Failed with KeyError: 'customer_id'; then a line per call with a bar on one clock, the failed ones red, and beside them every call's log lines as one stream, each with the name of its event](../images/browser-invoke-light.webp#only-light){ width="1280" height="1160" loading=lazy }
![orders-etl's Invoke tab in the browser: three events in tabs, Order 42, Order 43 and No customer, over an editor holding the open one, with the buttons Invoke with No customer and Invoke all 3 inputs beside it; under them, 2 of 4 calls failed, and in red No customer: Failed with KeyError: 'customer_id'; then a line per call with a bar on one clock, the failed ones red, and beside them every call's log lines as one stream, each with the name of its event](../images/browser-invoke-dark.webp#only-dark){ width="1280" height="1160" loading=lazy }

Three events, four calls: both sent without a customer failed.
{ .muted }

1. **Write an event, or start from one.** The buttons over the editor fill in an event its own runs logged, one shaped like what calls the function, or a sample. *Upload .json* takes a file, and *Tidy* lays the event out.
2. **Add more with *New input*.** Each event has a tab and a name you can change. Your browser keeps them for next time.
3. **Press *Invoke*, as often as you like.** It sends the open event and doesn't wait for the calls before it. *Invoke all* sends every tab's event.

Every call is a line, newest first, and they share one clock, so you see which ran together and which took longest.

- **All calls together** is every call's log as one stream, with the event's name on each line. Click a name to see only that call.
- **Click a call** for its own log, the event it was sent and what it returned. Under it is how the call went: the error and its line, run time, memory, cost and the AWS CLI command that makes the same call.
- ***Edit its input*** opens the event that call was sent, even if you changed the tab since. *Invoke again* sends it once more.

!!! tip "Worth knowing"

    Each call runs the function for real: whatever it writes, sends or charges happens, and a call can't be stopped once it's sent. *Only check I'm allowed* runs nothing.

??? more "What to expect from the logs, and the limits"

    - Log lines reach CloudWatch a few seconds after they're written, so a short call is often over before its lines show.
    - Lambda says which log is a call's only when it answers. While calls overlap, the page matches them by when each started and says it's a guess; the answer settles it.
    - 10 calls run at once, over all functions. The next ones wait for their turn, and *Don't send it* takes a waiting one back.
    - The calls live in `aws-analyzer serve`: leave the tab and they go on, stop the server and the list is gone. It keeps the last 50 finished calls of each function.
