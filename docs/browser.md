---
title: In a Browser Tab (aws-analyzer serve) Guide
description: "How to open aws-analyzer in a browser tab from a SageMaker notebook instance or Studio: run aws-analyzer serve in JupyterLab's terminal, open the link it prints (the notebook's own address with /proxy/8765/), search one service at a time for your functions, buckets, tables and queues, see what needs attention in each service you open, open each thing in a tab, and run every service's read-only commands, light or dark."
---

<p class="eyebrow"><img class="aws-icon" src="images/aws/sagemaker.svg" alt="" width="32" height="32"> In a browser tab <code>aws-analyzer serve</code></p>

# Find anything in your account, and keep it open in a tab

Start one command in JupyterLab's terminal and open the link it prints. Search one service at a time for a function, bucket, table or queue, see what needs attention in a service as you open it, open what you find in a tab, and read the same reports a cell draws, with room to read them. Long commands show their progress and stop when you ask, and Lambda's list shows what's running now.
{ .lede }

<ul class="pills">
  <li>One terminal command</li>
  <li>Behind your notebook's sign-in</li>
  <li>Search one service at a time</li>
  <li>Everything opens in a tab</li>
  <li>What needs attention, per service</li>
  <li>Progress, and Stop</li>
  <li>Lambda, live</li>
  <li>Every service, the same reports</li>
  <li>Next steps run with a click</li>
  <li>Read-only</li>
  <li>Light, dark or your system's, in eleven colour schemes</li>
</ul>

![The aws-analyzer page's search: tabs along the top for Home and Lambda; the search box set to Lambda with orders typed; under it a tile per service, S3 and Lambda with a dot and how many names they hold, the rest not read yet; the function orders-etl found with orders highlighted, and beside it its quick look: runtime python3.9, handler etl.handler, 1,024 MB, 60 s timeout, its description, and what Lambda's check found about it, first that it started failing after a change](images/browser-light.webp#only-light){ width="984" height="615" loading=lazy }
![The aws-analyzer page's search: tabs along the top for Home and Lambda; the search box set to Lambda with orders typed; under it a tile per service, S3 and Lambda with a dot and how many names they hold, the rest not read yet; the function orders-etl found with orders highlighted, and beside it its quick look: runtime python3.9, handler etl.handler, 1,024 MB, 60 s timeout, its description, and what Lambda's check found about it, first that it started failing after a change](images/browser-dark.webp#only-dark){ width="984" height="615" loading=lazy }

The home page, searching Lambda: the function picked has a quick look beside the results, from what the search and Lambda's check already read.
{ .muted }

## Start here { #tour }

<div class="quick" markdown>

Getting it running
{ .qgroup }

-   [How do I open it?](#setup) `aws-analyzer serve`
-   [Can I try it without an AWS account?](#demo) `aws-analyzer demo`
-   [Why is the link so long?](#link) <span class="how">the token and the proxy</span>
-   [It says "This page needs its link"](#troubleshooting) <span class="how">open the printed link</span>

Using it
{ .qgroup }

-   [How do I find a function or a bucket?](#search) <span class="how">the search on Home</span>
-   [Why one service at a time?](#search) <span class="how">only what you pick is read</span>
-   [Can I keep an eye on several things at once?](#watch) <span class="how">the Watch tab</span>
-   [Can it tell me when a queue is empty or a run is done?](#tell-me) <span class="how">Tell me when…</span>
-   [What can I see before opening it?](#look) <span class="how">the quick look</span>
-   [What needs fixing in a service?](#attention) <span class="how">open its page</span>
-   [Which of my functions need me?](#functions) <span class="how">click Lambda</span>
-   [Which of my APIs are failing or open to anyone?](#apis) <span class="how">API Gateway</span>
-   [Someone got a 403 from my API. Why?](#api-why) <span class="how">An API's page</span>
-   [What's wrong with a function, and what's it connected to?](#overview) <span class="how">its Overview tab</span>
-   [How fast does it run, and how close to the timeout?](#performance) <span class="how">its Performance tab</span>
-   [Would less memory save money?](#cost) <span class="how">its Cost tab</span>
-   [Everything about one function, in one place?](#function) <span class="how">open it from the search</span>
-   [Why is a function failing, and since when?](#errors) <span class="how">its Errors tab</span>
-   [What's in its code, and where is something used?](#code) <span class="how">its Code tab</span>
-   [Read several of its files side by side?](#code-editor) <span class="how">Open in editor, or Ctrl P</span>
-   [Can I keep several open?](#tabs) <span class="how">tabs</span>
-   [What did the upgrade bring?](#whats-new) <span class="how">the gift button</span>
-   [How do I run a command?](#run) <span class="how">a form, or type the call</span>
-   [How long will it take? Can I stop it?](#jobs) <span class="how">the progress line, ■ Stop</span>
-   [What's running in Lambda right now?](#live) <span class="how">Lambda › Running now</span>
-   [What is SageMaker billing me for, and why did my training job fail?](#sagemaker) <span class="how">SageMaker</span>
-   [Is my notebook's disk, memory or GPU in trouble right now?](#machine) <span class="how">SageMaker › This machine</span>
-   [A report is long: can I skip to a part?](#parts) <span class="how">the list of parts beside it</span>
-   [Can I run a report's next step?](#next) <span class="how">▶ Run beside it</span>
-   [How do I jump to something quickly?](#find) <span class="how">Ctrl K</span>
-   [Can I click through a bucket's folders?](#s3) <span class="how">S3</span>
-   [Can I look inside a file?](#s3-preview) <span class="how">pick it</span>
-   [Can a file have its own tab?](#s3-file-tab) <span class="how">right-click it</span>
-   [What takes the space in a folder?](#s3-folder) <span class="how">the folder's panel</span>
-   [What does a whole bucket cost, and what can I clean up?](#s3-analytics) <span class="how">S3 › Analytics</span>
-   [How do I download files?](#s3-download) <span class="how">tick them</span>
-   [How do I upload files, or a zip?](#s3-upload) <span class="how">drop them on the page</span>
-   [How do I copy files to another folder?](#s3-copy) <span class="how">tick them, Copy to…</span>
-   [How long will a share link really work?](#s3-share) <span class="how">a file's Share link tab</span>
-   [Is a bucket safe, and what's hiding in it?](#bucket) <span class="how">its Bucket page</span>
-   [What will getting archived files back cost?](#bucket-restore) <span class="how">its Archive restore tab</span>
-   [How do I empty a bucket so it can be deleted?](#bucket-empty) <span class="how">its Empty plan tab</span>
-   [Why does S3 say Access Denied?](#why403) <span class="how">S3's ⋯ menu</span>
-   [Which DynamoDB table is throttled, or has no backups?](#tables) <span class="how">DynamoDB</span>
-   [What's in a DynamoDB table, and how do I find an item?](#table) <span class="how">its Items tab</span>
-   [Can I start a state machine again?](#start) <span class="how">its Start tab</span>
-   [Which knowledge base needs attention?](#kbs) <span class="how">Bedrock › Knowledge bases</span>
-   [Which OpenSearch collection is open to anyone, or billed for nothing?](#opensearch) <span class="how">OpenSearch</span>
-   [Which documents does vector search never find?](#store) <span class="how">its Documents tab</span>
-   [What did everything I run just log, and what keeps failing?](#logs) <span class="how">CloudWatch Logs</span>
-   [Where did this request go?](#logs-request) <span class="how">*Follow a request*, there</span>
-   [What do my logs cost?](#log-groups) <span class="how">its Log groups tab</span>
-   [Which ECS service is down, and why?](#ecs) <span class="how">ECS</span>
-   [Why did this ECS task stop?](#ecs-tasks) <span class="how">its service's Tasks tab</span>
-   [Which Glue job is failing, and what does it cost?](#glue-jobs) <span class="how">Glue jobs</span>
-   [Why did this Glue run fail?](#glue-run) <span class="how">the run's page</span>
-   [Is my RDS database full, slow or out of connections?](#rds) <span class="how">RDS & Aurora</span>
-   [Which queries keep my database busy?](#rds-queries) <span class="how">its Queries tab</span>
-   [Is my Redshift cluster paid for while nobody uses it?](#redshift) <span class="how">Redshift</span>
-   [Why are Redshift queries slow?](#redshift-queries) <span class="how">the Queries tab</span>
-   [Which roles are too open, or can do too much?](#iam) <span class="how">IAM roles</span>
-   [Why did I get an AccessDenied?](#iam-check) <span class="how">the role's *Can it do this?*</span>
-   [What do my Athena queries cost, and why do they fail?](#athena) <span class="how">Athena & Glue</span>
-   [Why does a table return no rows?](#glue-table) <span class="how">its page</span>
-   [Where did my message go, and who keeps it out?](#messaging) <span class="how">SQS, SNS & EventBridge</span>
-   [Which files of a knowledge base aren't searchable, and why?](#kb) <span class="how">its Files tab</span>
-   [What is a knowledge base connected to?](#kb-connections) <span class="how">its Connections tab</span>
-   [Does anything still use this vector database?](#kb-region) <span class="how">Bedrock › Connections</span>
-   [Can I ask a knowledge base questions?](#chat) <span class="how">Bedrock › Chat</span>
-   [Can I change how it searches and answers?](#chat-settings) <span class="how">the Settings beside it</span>
-   [Which models can I use, and what's the cheapest way to call each?](#chat-models) <span class="how">Bedrock › Models</span>
-   [Can I ask the agent a question here?](#agent) <span class="how">Ask the agent, in the bar</span>
-   [Can I ask about the page I'm on?](#ask-drawer) <span class="how">Ask the agent, at the top</span>
-   [Is there a dark mode, or other colours?](#tabs) <span class="how">Light, Dark or Auto, and Colours</span>

</div>

## Try it without an AWS account { #demo }

The whole page on a made-up account, on any machine with Python 3.11 or newer.
{ .gist }

```bash
uvx "aws-analyzer[demo]" demo
```

`uvx` comes with [uv](https://docs.astral.sh/uv/getting-started/installation/) and leaves your own Python alone. With pip: `pip install "aws-analyzer[demo]"`, then `aws-analyzer demo`.

It takes about 20 seconds to make the account, then prints the address to open. Start with the Lambda function `orders-etl`, which began failing a few minutes ago, or press *Watch* on a few things and see them move together.

Nothing reaches AWS: your credentials aren't read, every request that would leave your machine is refused, and nothing costs anything. So press whatever you like: invoke a function, start an execution, upload a file. It's all in the server's memory and gone when you stop it with Ctrl+C. A *Demo data* mark stays at the top of the page.

The agent there is a script that knows one question, "Which Lambda failed last night?". On your own account you pick a real model.

## On your own machine { #laptop }

One line, with the AWS sign-in you already have.
{ .gist }

```bash
uvx aws-analyzer serve
```

Open the link it prints. It reads as the AWS CLI does: your environment variables, the default profile, or the one you name with `--profile acme-dev`. `--region eu-west-1` picks the region; without one, the page asks.

When the sign-in doesn't work, the page says so before anything else, with the command to copy:

- **No sign-in on this machine:** how to set one up, or the profiles you have, to pick one with a click.
- **It ran out:** the `aws sso login` for your profile. Run it in a terminal, then press *Try again*: no restart.
- **AWS refuses the key:** what's wrong with it, and where it's kept.

![The page before it can read anything: Which AWS profile should it read with? Nothing says which of the profiles on this machine to use. Three to pick: acme-dev and acme-prod, IAM Identity Center in eu-west-1, and personal, access keys](images/browser-sign-in-light.webp#only-light){ width="984" height="716" loading=lazy }
![The page before it can read anything: Which AWS profile should it read with? Nothing says which of the profiles on this machine to use. Three to pick: acme-dev and acme-prod, IAM Identity Center in eu-west-1, and personal, access keys](images/browser-sign-in-dark.webp#only-dark){ width="984" height="716" loading=lazy }

Profiles come from your `~/.aws` files. No key ever reaches the page.
{ .muted }

??? more "What it checks, and what it leaves alone"

    It asks AWS who you are (`sts:GetCallerIdentity`, which needs no permission) when the page opens. If AWS can't be reached, or is only busy, nothing stands in your way. A profile that asks for an MFA code isn't tried, because the code would have to be typed in the terminal. Once it's signed in, changing the profile takes a restart.

## Set up in SageMaker { #setup }

It runs in JupyterLab's terminal, on the same machine as your notebook, with the same AWS role.
{ .gist }

<div class="steps" markdown>

1. **Install aws-analyzer** in the Python environment the terminal uses. On a notebook instance the terminal starts in conda's `base`, while notebooks usually run in `python3`, so activate that one first (Studio's terminal and kernels share one).

    ```bash
    source activate python3          # notebook instances only
    pip install -U aws-analyzer
    ```

2. **Start it** in a terminal (**File → New → Terminal**):

    ```bash
    aws-analyzer serve
    ```

    It prints the address to open:

    ```text
    aws-analyzer <version> is serving its reports for your browser.

      Open: https://churn-nb.notebook.eu-west-1.sagemaker.aws/proxy/8765/?token=3f9c…
            (through Jupyter's proxy on notebook instance churn-nb: the same sign-in as your notebook)
      On this machine: http://127.0.0.1:8765/?token=3f9c…

      Reads AWS in eu-west-1, read-only, as the notebook does.
      Keep the link to yourself: its token is what lets a browser in.
      Lost it under the log? `aws-analyzer url` in another terminal prints it again.

    Ctrl+C stops it.
    ```

    Lost the link under the log of requests? Open another terminal and run `aws-analyzer url`: it prints the link of each server running on this machine (`--port 8765` for one, `--plain` for only the link).

3. **Open the link** in a new browser tab. Bookmark pages as you go: the address says which command is open and with what (`#/lambda_functions/errors?name=orders-etl`), so a bookmark or a reload opens it again.

</div>

The page needs to know which region to read. On SageMaker it's the notebook's own. Anywhere else, when neither `--region` nor your AWS settings name one, the page asks first, and reads the one you pick until the server stops.

??? more "Options, and running it without the command on PATH"

    | Option | What it does |
    |---|---|
    | `--port 8800` | The port to listen on (8765 by default; the next free one when it's taken, and it says so) |
    | `--region eu-west-1` | The region to read (the notebook's own by default; with none set, the page asks) |
    | `--profile dev` | An AWS profile from `~/.aws/config` |
    | `--max-rows 200` | The most rows a table shows (100 by default) |
    | `--host 0.0.0.0` | Listen beyond this machine (it warns you); SageMaker's proxy only needs the default, `127.0.0.1` |
    | `--quiet` | Don't write a line for each request and AWS call (see below) |

    While it runs, the terminal shows a line for each request the browser sends (method, status, path, time) and, under it, each AWS call the server made for it (`aws s3.ListObjectsV2 us-east-1 Bucket=acme-raw  ✓  42 ms`, or `✗ AccessDenied (403)` in red). Failures are red, the browser's mistakes yellow and anything over a second slow-coloured, so a page that broke or dragged is easy to trace. The link's token is never written. Colours follow the terminal; `NO_COLOR=1` turns them off.

    `serve` writes its link down while it runs, so `aws-analyzer url` can print it again: one small file per server in `~/.cache/aws-analyzer/servers/`, readable by you only, removed when the server stops (and by `url` when a server it names is gone). `AWS_ANALYZER_SERVERS=off` turns that off.

    `python -m aws_analyzer serve` is the same command, for when the environment's scripts folder isn't on PATH. Outside SageMaker (your laptop, an EC2 machine), it prints `http://127.0.0.1:8765/?token=...`; over SSH, forward the port with `ssh -L 8765:127.0.0.1:8765 ...`.

!!! tip "Worth knowing"

    **It keeps running until you stop it**, even when you close the terminal's tab or the browser: press Ctrl+C in that terminal, or shut the terminal down from JupyterLab's running sessions. **An auto-stop script may not see it:** many notebook instances stop after an hour without kernel activity, and the page isn't a kernel, so keep a notebook busy (or the instance stops while you read).

## Why the link looks the way it does { #link }

The server listens on this machine only; JupyterLab's proxy lets your browser in through the notebook's own address and sign-in, and the token keeps everyone else out.
{ .gist }

A browser on your laptop can't reach `127.0.0.1:8765` on a SageMaker machine: that address means "this machine" to whoever uses it. What it can reach is JupyterLab, at the notebook's address. JupyterLab's server proxy (jupyter-server-proxy, which SageMaker installs; it's how TensorBoard opens there too) forwards anything under `<notebook address>/proxy/8765/` to port 8765 on the machine, and only for someone already signed in to that notebook. `aws-analyzer serve` reads SageMaker's metadata file (`/opt/ml/metadata/resource-metadata.json`) to work out that address:

| Where it runs | The link |
|---|---|
| Notebook instance | `https://<instance address>.notebook.<region>.sagemaker.aws/proxy/8765/` |
| Studio, JupyterLab space | `https://<domain id>.studio.<region>.sagemaker.aws/jupyterlab/default/proxy/8765/` |
| Studio, Code Editor | `https://<domain id>.studio.<region>.sagemaker.aws/codeeditor/default/proxy/8765/` |
| Studio Classic | `https://<domain id>.studio.<region>.sagemaker.aws/jupyter/default/proxy/8765/` |
| Anywhere else | `http://127.0.0.1:8765/` |

A notebook instance's address isn't always its name: newer ones carry a few letters after it (`test2-kbmv.notebook...` for an instance called `test2`). Only SageMaker knows them, so the command asks it (`sagemaker:DescribeNotebookInstance`, which most notebook roles have). When it can't, it guesses from the name and says so under the link.

The `?token=...` on the end is a random key made each time the server starts. The page needs it once (it keeps it in a cookie for that address after that), and every request the page sends carries it, so another website open in the same browser can't use the server to read your AWS account.

## Search one service at a time { #search }

The home page is a search box: pick a service in the box or from the tiles under it, type part of a name, and open what it finds.
{ .gist }

Only the service you pick is read, with the one listing call its report would make anyway (Lambda's ListFunctions, S3's ListBuckets, DynamoDB's ListTables, ...). The server keeps the names for an hour, so searching again, from any tab, asks AWS nothing; ↻ Read again reads them afresh.

- **Services already read** carry a green dot on their tile with how many names they hold, and their matches show under the results as *from memory · no new reads*.
- **Services not read yet** say so on their tile: reading one is always a click you chose.
- **What you typed** is highlighted in each name found.
- **Pasting** an `s3://` path, an ARN or a console link picks its service and searches for its name. A path to a file or folder in S3 is the first result: Enter opens it in the S3 browser. When it's in another region than the one being read, a line says so. A whole ARN works in Ctrl K and in each service's list too.
- **↑ ↓ and Enter** open a match from the keyboard, even when pressed before the names have arrived. A Lambda function opens its own page ([below](#function)); anything else, until it has a page of its own, opens its service's main report for it (`bucket_info`, `table_info`, ...).

Search covers Lambda, S3, DynamoDB, Step Functions, API Gateway, and SQS queues and SNS topics. The other services' commands are under *Every command, by service*, at the bottom of the page.

## A quick look before you open it { #look }

The result you pick shows a preview beside the results, made from what's already been read: it asks AWS nothing.
{ .gist }

Click a line, or move with ↑ ↓, and the quick look shows what the listing said about it (a function's runtime, handler, memory, timeout and last change; a bucket's region and when it was made; an API's kind and ID), and what its service's check found about it, when the service has been checked. A service not checked yet says so, with a link to its page. Open (or Enter) shows its page or report in this tab, ↗ New tab in another, and *Copy as cell* copies the same report as a line for a notebook (`ui.function_info('orders-etl')`).

## What needs attention, per service { #attention }

Opening a service's page checks it, and only it: the page leads with what needs attention there. Most services (Lambda, Bedrock knowledge bases, OpenSearch, Athena, ...) open straight on a page of their own that says it, and S3 says it in *Analytics* while no bucket is open.
{ .gist }

![S3's Analytics with no bucket open: the path All buckets with Files and Analytics beside it, Analytics on; a strip of numbers and a map of every bucket by what it stores; then Needs attention in S3, 3 warnings, and each warning with what it means and the buckets it names: turn on Block Public Access for the account, turn on default encryption, expire old versions](images/browser-attention-light.webp#only-light){ width="984" height="769" loading=lazy }
![S3's Analytics with no bucket open: the path All buckets with Files and Analytics beside it, Analytics on; a strip of numbers and a map of every bucket by what it stores; then Needs attention in S3, 3 warnings, and each warning with what it means and the buckets it names: turn on Block Public Access for the account, turn on default encryption, expire old versions](images/browser-attention-dark.webp#only-dark){ width="984" height="769" loading=lazy }

S3's Analytics of every bucket says what its check found; each bucket's name opens its page.
{ .muted }

The check is the service's own overview, the report you'd run first in a notebook: S3's `overview()`, Step Functions' and SQS / SNS / EventBridge's `overview()`, and so on. The page shows its verdict and cards, then every warning and note, worst first, each naming the resources it's about. *See the whole report* shows that report without running it again, and ↻ Check again runs it afresh. The server keeps a check for 15 minutes.

A warning that several resources share is one line, with each one's AWS command under it and a Copy button beside each. A service with nothing in it says so ("No S3 buckets"), and where else to look, rather than that its checks passed.

Home's *Checked so far* lists the services checked and what each found, and says how many haven't been checked: nothing is read until you open a service.

??? more "What a check reads, and what it costs"

    The same as the overview it runs, in a notebook: S3's reads each bucket's settings and size, Step Functions' each state machine's CloudWatch numbers. CloudWatch's GetMetricData is the one call that costs anything, a fraction of a cent for most accounts; each report's note says how many metrics it read.

## Watch several things at once { #watch }

Pick the functions, queues, state machines, tables and APIs you care about, and one tab keeps them all current on the same clock: what needs attention, what went first, and what they were all writing then.
{ .gist }

<video controls muted playsinline preload="none" poster="videos/watch-catches-a-failure.webp" width="984" style="width:100%;height:auto" aria-label="A 30-second video of Watch: five things on the wall, all fine; on another page a notice says order-pipeline's last execution failed; the wall shows it needs attention while the other four are fine; See the cause opens its failures, LoadOrders failing with KeyError in orders-etl"><source src="videos/watch-catches-a-failure.mp4" type="video/mp4"></video>

Watch catching a failure, in 30 seconds, on the [demo's made-up account](#demo). It looks more often in the video than it does for you, and the wait for the notice is cut out.
{ .muted }

![The Watch tab beside Home, marked 2: orders-etl and order-pipeline need attention; orders-etl went first, 11 minutes ago, and order-pipeline followed 7 minutes later. Under it the last hour on one clock, a row each: orders-etl's calls a minute with the failed ones in red, KeyError: 'customer_id' and See the cause; order-pipeline's failed execution, stopped at LoadOrders; then report-api, email-jobs and image-resize-express, fine. Below, What they're writing: their log lines in one live list, the errors in red](images/browser-watch-light.webp#only-light){ width="984" height="815" loading=lazy }
![The Watch tab beside Home, marked 2: orders-etl and order-pipeline need attention; orders-etl went first, 11 minutes ago, and order-pipeline followed 7 minutes later. Under it the last hour on one clock, a row each: orders-etl's calls a minute with the failed ones in red, KeyError: 'customer_id' and See the cause; order-pipeline's failed execution, stopped at LoadOrders; then report-api, email-jobs and image-resize-express, fine. Below, What they're writing: their log lines in one live list, the errors in red](images/browser-watch-dark.webp#only-dark){ width="984" height="815" loading=lazy }

Two of five need attention, and the line under the headline says which failed first: start there.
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

### Tell me when… { #tell-me }

Go and do something else, and be told once when what you're waiting for is over.
{ .gist }

Press **Tell me when…** on a thing's page, or the bell on its row in *Watch*, and pick one:

| On | It tells you when |
|---|---|
| A queue | it's empty: nothing waiting, being processed or delayed, in two looks in a row |
| A state machine | everything running now has finished, or the next execution ends |
| One running execution | that one finishes, and whether it worked. *Tell me when it finishes* is on its page and beside the list |
| A Lambda function | its next 10 or 50 calls have worked, or as soon as one fails: press it right after a deploy |
| An API | its next 50 requests had no server error, or as soon as one does |
| A table | it and its indexes are ready, after you add an index or change its capacity |

A notice says so on whatever page you're on. While the page is hidden, your browser shows a desktop notification instead; it asks for your permission the first time. The thing's row in *Watch* says how far it is ("12 of 50 so far, none failed"), then how it ended, until you dismiss it.

An Express workflow's executions can't be waited for, because Step Functions doesn't list them. Calls and requests are counted from CloudWatch, which is about three minutes behind.

### Saved sets { #watch-sets }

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

## Everything that happened, behind the bell { #notifications }

Start something, go and do something else, and Nim tells you when it's over. What you missed waits behind the bell at the top of every page.
{ .gist }

![The bell's list open over the home page. Nim, under a small storm, says: One thing needs you. It's orders-etl: Failed with KeyError: 'customer_id'. The rest is good news: 2 things finished fine. Below, See its run, the questions What do I do first? and What finished?, then Needs you with the failed call, See its run and Ask the agent why, and Today with an order-pipeline execution that worked and the agent's answer](images/browser-bell-light.webp#only-light){ width="984" height="750" loading=lazy }
![The bell's list open over the home page. Nim, under a small storm, says: One thing needs you. It's orders-etl: Failed with KeyError: 'customer_id'. The rest is good news: 2 things finished fine. Below, See its run, the questions What do I do first? and What finished?, then Needs you with the failed call, See its run and Ask the agent why, and Today with an order-pipeline execution that worked and the agent's answer](images/browser-bell-dark.webp#only-dark){ width="984" height="750" loading=lazy }

Nim sums it up and says where to start; a question under it is answered from the list, with no AI.
{ .muted }

| It tells you about | When |
|---|---|
| A Lambda function you invoked | the call ends: whether it worked, or the error and its line |
| A Step Functions execution you started | it ends, however long it takes, while `aws-analyzer serve` runs |
| The agent, or a knowledge base's chat | the answer is ready |
| Files you copied or uploaded in S3 | they're all there, or some aren't and why |
| A command on another tab | it finishes or fails |
| Anything you [watch](#watch) | it starts failing, recovers, or what you [asked to be told](#tell-me) happens |

- **While it runs**, a dot on the bell says so, and *Under way* in its list shows for how long.
- **When it ends**, Nim says so in the corner of whatever page you're on. Not if you stayed and saw it end.
- **Needs you** comes first: what failed and you haven't looked at, and what's still failing.
- **A watched thing that fails and recovers is one line**, with how long it lasted.
- **Ask the agent why**, on a failure, asks the agent about that function, state machine, queue or API.

Opening a line marks it as looked at. *Clear* forgets the list, but for what hasn't recovered yet.

??? more "What isn't there, and where the list is kept"

    Something you stopped yourself isn't news. An Express execution isn't followed once you leave it, because Step Functions doesn't say how one ended; its log does, on its page. What was still running when `aws-analyzer serve` stopped isn't told either.

    The list is one file on the server, `~/.cache/aws-analyzer/watch/watches.notifications.json`, beside what you watch, so it's still there after a restart. It holds titles and a line each, never a call's event or answer in full.

## Every function, at a glance { #functions }

Click Lambda and you're on the list of every function in the region, the ones worth a look first. Click a function's name and you're on its page.
{ .gist }

![Lambda's page, its function list, with only the services' icons beside it: the region menu set to us-east-1, Running now and Read again, and 9 functions, 8 worth a look, read just now; a banner saying 3 of 9 functions are on a runtime past end of support; a search box and the views All, Worth a look, Healthy, Old runtime and Can save; a line per function, problems first, each with its name and runtime, a status pill and its calls and errors: orders-etl Failing, report-api Runtime ended, churn-scoring Worth a look, support-agent-actions Healthy, charge-card Not used; beside the list orders-etl at a glance, its memory, timeout, last deploy, calls, average run and cost, called by SQS and S3, and after Analyze, 9 things worth fixing, the first python3.9 reached end of support](images/browser-functions-light.webp#only-light){ width="984" height="615" loading=lazy }
![Lambda's page, its function list, with only the services' icons beside it: the region menu set to us-east-1, Running now and Read again, and 9 functions, 8 worth a look, read just now; a banner saying 3 of 9 functions are on a runtime past end of support; a search box and the views All, Worth a look, Healthy, Old runtime and Can save; a line per function, problems first, each with its name and runtime, a status pill and its calls and errors: orders-etl Failing, report-api Runtime ended, churn-scoring Worth a look, support-agent-actions Healthy, charge-card Not used; beside the list orders-etl at a glance, its memory, timeout, last deploy, calls, average run and cost, called by SQS and S3, and after Analyze, 9 things worth fixing, the first python3.9 reached end of support](images/browser-functions-dark.webp#only-dark){ width="984" height="615" loading=lazy }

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

## Every state machine, at a glance { #machines }

Step Functions opens on every state machine in the region, the failing ones first, the way the [function list](#functions) lists functions.
{ .gist }

A line per state machine: its name, type and how many states it has, its status in a word or two (Failing, Not run, Worth a look or Healthy), then the executions started, the share that didn't succeed, the average run time and what it costs a month, over the last 7 days.

It reads in two steps, so the names show at once: first the state machines and their definitions, then CloudWatch's numbers. A warning its definition alone gives, like a callback with no timeout, shows after the first. The server keeps what it read for 5 minutes; ↻ Read again reads it afresh. It reads the server's own region, the one each state machine's page reads.

- **The views** show all of them, the ones worth a look or the healthy ones, and, when any is, the Express ones, those that keep no execution logs, or those that didn't run.
- **The search** keeps the state machines with every word you type in their name, description, type or the Lambda functions they call.
- **A click on a line** shows it at a glance beside the list: what's wrong in a sentence, how its unsuccessful executions split, its type, states, logging, when it was made, its runs and cost, and the functions and state machines it calls, each opening its page. Its name opens its own page.
- **Analyze** reads its page (its definition, 7 days of numbers and its newest executions), then lists what's worth fixing, a line each that opens the tab about it.

Above the list is the region in a line: how many executions ran in 7 days, the share that didn't succeed and about what they cost a month. There's no menu of reports beside it: click a state machine's name and everything about it is in its page's tabs. An old link to a report, such as `graph` or `compare`, opens the page that took its place.

On a state machine's *Overview*, **Where time goes** colours its graph by time and lists each state under it: its runs, its median and longest, its share of the time and its tries, then what would make it faster. *Copy as Mermaid*, on the *Definition* tab, copies the flow as a diagram for a README.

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

## One execution, in a tab of its own { #execution }

*Own tab* puts one Step Functions execution on a page made for a wide screen. Its *Steps* tab has everything about each step in one view.
{ .gist }

On a state machine's *Executions* tab, pick an execution and click **Own tab**, or press `o`. The list stays open in its own tab, so you can open two executions and go from one to the other.

- **At the top**: what happened in a sentence, with the Lambda run that broke it a click away, then how long it took, its steps, its retries and its slowest step.
- **On the left**: the path it took through the flow, which stays in view as you scroll.
- **On the right**: where its time went, a bar per state, and under it the step picked: its tries, error and log, then its **Input** or **Output**, one at a time across the panel.
- **Below**: what to know, the execution's own input and output, a **Start again** link that opens the [Start tab](#start) on its input, and the commands to redrive it, to copy.

Click a state or a bar to pick its step, or press `j` and `k` to go through them. The step is in the address, so a bookmark opens on it. An execution another one started opens on this page too.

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
- **It's [checked first](#permission-check).** You need `states:StartExecution`, and the state machine's role needs what its states call. If something is missing, the tab says what before you start.

## Why a state machine fails { #failures }

A state machine's *Failures* tab names the failure to start with, then says what to do about each one.
{ .gist }

- **When they failed**: a line per cause with a dot per execution, under CloudWatch's count of every execution a day. A dashed line is a deploy, so a cause that began right after one stands out.
- **Why they failed**: each state and error that stopped an execution, the last day's first. Pick one to see its error and what to do, step by step, with a Retry rule to paste when a Retry would help.
- **Behind it**: the Lambda run of the newest one, the executions themselves, and the commands that redrive them, to copy. Nothing is redriven for you.

It reads the newest 50 failed executions, and says so when there were more. An Express workflow's failures come from its log group, so it needs logging on.

## What a state machine says { #definition }

A state machine's *Definition* tab shows its Amazon States Language as coloured JSON beside a list of its states.
{ .gist }

- **Pick a state**, or find it by name, kind or what it calls, to go to its lines. Clicking in the text works the other way: the list and the strip above follow the cursor.
- **The strip** says what the state is, links to what it calls, and names the states it goes to, each a click away. *Copy state* copies its JSON alone, and *On the graph* opens it on the Overview.
- **Fold states** leaves one line per state, so a long workflow fits on a screen; *Find* (or Ctrl F) searches the text, and *Wrap* wraps long lines.
- **An amber mark** on a line is a state that risks something, with why under it.

The state you pick is in the address, so a bookmark opens on it.

## Every API, at a glance { #apis }

API Gateway opens on one list of every REST, HTTP and WebSocket API in the region, the failing and open ones first, with how close each comes to its time limit.
{ .gist }

![API Gateway's API list in the browser: 6 APIs, 3 REST, 2 HTTP and 1 WebSocket, 3 worth a look, about $58 a month; a banner saying orders-api's /orders/{id} runs out of time, with Open orders-api; a search box and the views All, Failing, Open to anyone, Near time limit, No access log and Not used; a line per API, problems first, each with its kind, stages and who may call it, a status pill, its calls a day, the share of 5xx, how close its slowest calls come to the time limit and its cost: orders-api Failing with 5 s to spare and most of the bill, partner-api Open to anyone with none on 2 routes, chat-ws and reports-api with no access log, search-api Healthy, legacy-v1 Not used](images/browser-apis-light.webp#only-light){ width="1157" height="889" loading=lazy }
![API Gateway's API list in the browser: 6 APIs, 3 REST, 2 HTTP and 1 WebSocket, 3 worth a look, about $58 a month; a banner saying orders-api's /orders/{id} runs out of time, with Open orders-api; a search box and the views All, Failing, Open to anyone, Near time limit, No access log and Not used; a line per API, problems first, each with its kind, stages and who may call it, a status pill, its calls a day, the share of 5xx, how close its slowest calls come to the time limit and its cost: orders-api Failing with 5 s to spare and most of the bill, partner-api Open to anyone with none on 2 routes, chat-ws and reports-api with no access log, search-api Healthy, legacy-v1 Not used](images/browser-apis-dark.webp#only-dark){ width="1157" height="889" loading=lazy }

The API list on demo data, orders-api first.
{ .muted }

A line per API: its name, kind, stages and who may call it (an authorizer, IAM, an API key, or *none* in red when a route lets anyone in), its status in a word or two (Failing, Open to anyone, Near time limit, Not used, Refuses callers, Untraced or Healthy), then its calls a day over the last 7 days, the share that were server errors, a bar of its slowest calls (p95) against how long API Gateway waits for a backend (29 s for REST, 30 s for HTTP), and what it costs a month. A WebSocket API has no such limit, so its bar says so.

The worst API's first warning sits above the list in a sentence, with a link to its page. It reads in two steps, so the names show at once: first the APIs, their routes and stages, then CloudWatch's numbers. The server keeps what it read for 5 minutes; ↻ Read again reads it afresh. It reads the server's own region, the one each API's page reads.

- **The views** show all of them, and, when any is, the failing ones, those open to anyone, those near their time limit, those that keep no access log and those no one called.
- **The search** keeps the APIs with every word you type in their name, ID, kind, description, stages, who may call them or the Lambda functions behind them.
- **A click on a column** sorts by it, the worst first; again, the other way. The list starts problems first.
- **A click on a line** opens the API's own page, on its Overview. Its *Errors*, *Performance*, *Calls*, *Routes* and *Stages* are tabs there, and so are four that help when something fails.

## Find out why an API call failed { #api-why }

Tell Nim what the caller saw. It shows where the call stopped, says which reason it is, and gives you the command that fixes it.
{ .gist }

![An API's Why it failed tab: Nim, stormy, saying It isn't about a token: GET /orders/{id}/items isn't on prod yet, with questions to ask it; a box to paste what the caller saw beside the errors to pick from, 403 Missing Authentication Token picked; six gates a call goes through, stopped at the first, Address; and every reason for the error checked, the route never deployed to prod marked This is it with the create-deployment command, the others ruled out or left open](images/browser-api-why-light.webp#only-light){ width="1236" height="1547" loading=lazy }
![An API's Why it failed tab: Nim, stormy, saying It isn't about a token: GET /orders/{id}/items isn't on prod yet, with questions to ask it; a box to paste what the caller saw beside the errors to pick from, 403 Missing Authentication Token picked; six gates a call goes through, stopped at the first, Address; and every reason for the error checked, the route never deployed to prod marked This is it with the create-deployment command, the others ruled out or left open](images/browser-api-why-dark.webp#only-dark){ width="1236" height="1547" loading=lazy }

A 403 about a token that isn't about a token, on demo data.
{ .muted }

Every call goes through six gates, in this order: its **address** (does the stage have the route?), the **firewall**, the **sign-in**, the **limits**, the **backend**, and the **answer**. An error means one of them stopped it, and API Gateway's messages often name the wrong one. So an API's page has a tab for each question you'd ask:

- **Why it failed**: paste a response, a browser's CORS error, a curl or a request ID, or pick the error from the list. Each reason for it is checked against the API's settings and access log: *This is it*, *Likely*, *Ruled out* or *Can't tell*. Before you ask, the gates show where the last day's calls stopped. What you paste isn't saved.
- **Test**: pick a route, fill in what it needs and press *Send*. Nim walks the call through the gates, then shows what came back, where the time went and what the Lambda function logged.
- **Check-up**: every route at every check, from the settings alone: is it deployed, who gets in, may API Gateway run its function, can the function outlast the API's wait, can a web page read its errors. *Call the safe routes* then sends one GET to each route that needs nothing filled in.
- **What changed**: server errors a day with each deployment and function change marked on it, the edits not deployed yet, and how two stages differ.

![An API's Test tab: the routes to pick from on the left, POST and DELETE marked checked only, with a query, a token that Nim says is good for another 24 minutes, and Send; on the right Nim, sunny, saying 200: it works, the six gates all green with Nim standing at the answer, what came back as JSON, where its time went and the lines orders-read logged for the call](images/browser-api-test-light.webp#only-light){ width="1236" height="1464" loading=lazy }
![An API's Test tab: the routes to pick from on the left, POST and DELETE marked checked only, with a query, a token that Nim says is good for another 24 minutes, and Send; on the right Nim, sunny, saying 200: it works, the six gates all green with Nim standing at the answer, what came back as JSON, where its time went and the lines orders-read logged for the call](images/browser-api-test-dark.webp#only-dark){ width="1236" height="1464" loading=lazy }

A test call that worked, and the Lambda run behind it.
{ .muted }

!!! tip "Worth knowing"
    A test call is a real one: your backend runs, and it's billed and logged like any other. Only GET, HEAD and OPTIONS are ever sent, once per press or 10 times if you pick that. A route that can change data is checked from its settings instead, with the curl command to run yourself. The token you paste goes to your own API with that call; it isn't saved, logged or put in the address.

## Every VPC, at a glance { #vpcs }

VPC opens on one list of every VPC in the region, the ones where something can't get out first, with what runs in each and what it costs.
{ .gist }

![The VPC list in the browser: 4 VPCs, 1 worth a look, about $59.52 a month; a banner saying that in acme-prod, private-c has no way out for orders-etl and report-api, with Open acme-prod; a search box and the views All, Can't get out, Worth a look, Has a NAT gateway and Empty; a line per VPC with its range, status, what runs inside, its subnets as squares by zone, its NAT traffic a day and its cost a month: acme-prod can't get out from 1 of 3 private subnets, the others are empty](images/browser-vpcs-light.webp#only-light){ width="1160" height="742" loading=lazy }
![The VPC list in the browser: 4 VPCs, 1 worth a look, about $59.52 a month; a banner saying that in acme-prod, private-c has no way out for orders-etl and report-api, with Open acme-prod; a search box and the views All, Can't get out, Worth a look, Has a NAT gateway and Empty; a line per VPC with its range, status, what runs inside, its subnets as squares by zone, its NAT traffic a day and its cost a month: acme-prod can't get out from 1 of 3 private subnets, the others are empty](images/browser-vpcs-dark.webp#only-dark){ width="1160" height="742" loading=lazy }

The VPC list on demo data, acme-prod first.
{ .muted }

A line per VPC: its name and range, its status in a word or two (Can't get out, Open to the internet, Low on addresses, Idle NAT gateway, Worth fixing, Empty or Healthy), what runs inside by kind, and a square per subnet, grouped by zone: green gets out through a NAT gateway, red has no way out, grey is public or reaches only endpoints, and an outline means nothing runs there. Then what its NAT gateways carried a day over the last 30 days, and what it costs a month.

The views and the search narrow the list, a column header sorts it, and a click on a line opens the [VPC's page](vpc.md#browser), with *Subnets*, *Routes*, *Security groups*, *Endpoints* and *Inside* as tabs.

## Every knowledge base, at a glance { #kbs }

Bedrock opens on one list of every knowledge base in the region, the ones that can't answer first, with how its last sync went.
{ .gist }

![The knowledge base list in the browser: 4 knowledge bases in us-east-1, 4 worth a look; a search box and the views All, Worth a look, Healthy and Nothing to search; a line per knowledge base with its vector store, status, files and failed files: legacy-faq Failed, support-docs Files failed with 2 of 260, sales-playbooks Never synced, hr-policies Worth a look; support-docs picked, with a panel saying that 2 documents failed to index, its vector store, embedding model, last sync, idle cost of $350.40 a month, its data sources and 5 things worth fixing](images/browser-kbs-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The knowledge base list in the browser: 4 knowledge bases in us-east-1, 4 worth a look; a search box and the views All, Worth a look, Healthy and Nothing to search; a line per knowledge base with its vector store, status, files and failed files: legacy-faq Failed, support-docs Files failed with 2 of 260, sales-playbooks Never synced, hr-policies Worth a look; support-docs picked, with a panel saying that 2 documents failed to index, its vector store, embedding model, last sync, idle cost of $350.40 a month, its data sources and 5 things worth fixing](images/browser-kbs-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The knowledge base list on demo data, support-docs picked and analyzed.
{ .muted }

A line per knowledge base: its name, vector store and data sources, its status in a word or two (Failed, Sync failed, Files failed, Never synced, Empty, Worth a look, Healthy), how many files its last sync read and couldn't index, when it last synced, and what its vector store costs a month when no one asks it anything.

It reads in two steps, so the names show at once: first the knowledge bases, then each one's settings, data sources and latest syncs. The files are counted by those syncs, not listed from S3, so a file added since then shows only on the knowledge base's own page. The server keeps what it read for 5 minutes; *Read again* reads it afresh.

- **The views** show all of them, those worth a look, the healthy ones and those with nothing to search yet.
- **The search** looks in names, IDs, descriptions, embedding models, vector stores and data sources, buckets included.
- **A click on a line** opens a panel beside the list. *Analyze* there compares its files with S3 and lists what to fix.
- **A click on a name** opens the [knowledge base's page](#kb).

### What the knowledge bases share { #kb-region }

![Bedrock's Connections page in the browser: 4 knowledge bases and 5 vector databases, 1 of them used by no knowledge base here; the views Everything, What's broken, Unused and Shared; a map of the buckets, the knowledge bases, their vector databases and the models that make their vectors, with titan-embed-text picked and a panel saying which three knowledge bases stop answering without it](images/browser-kb-region-light.webp#only-light){ width="984" height="615" loading=lazy }
![Bedrock's Connections page in the browser: 4 knowledge bases and 5 vector databases, 1 of them used by no knowledge base here; the views Everything, What's broken, Unused and Shared; a map of the buckets, the knowledge bases, their vector databases and the models that make their vectors, with titan-embed-text picked and a panel saying which three knowledge bases stop answering without it](images/browser-kb-region-dark.webp#only-dark){ width="984" height="615" loading=lazy }

Bedrock's Connections page: what three knowledge bases lose without one model.
{ .muted }

**Connections**, beside the list, puts the whole region on one map, anything shared drawn once. Look here before you delete something: the panel names the knowledge bases that would stop answering. *Unused* keeps lit the vector collections no knowledge base points at, which are paid for around the clock.

## OpenSearch: every collection and domain, at a glance { #opensearch }

OpenSearch, in the browser, is one list of the region's Serverless collections and domains, the ones open to anyone or in trouble first, with what they cost.
{ .gist }

![The OpenSearch list in the browser: 3 collections and 3 domains in us-east-1; what Serverless bills, $1,068.72 a month for 6.1 OCU with a limit of 20; a search box and the views All, Worth a look, Serverless and Domains; a line each with its status, what it runs on and who can reach it, search-legacy Open to anyone first; vectors-prod picked, with a panel of its facts and 3 things worth fixing](images/browser-stores-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The OpenSearch list in the browser: 3 collections and 3 domains in us-east-1; what Serverless bills, $1,068.72 a month for 6.1 OCU with a limit of 20; a search box and the views All, Worth a look, Serverless and Domains; a line each with its status, what it runs on and who can reach it, search-legacy Open to anyone first; vectors-prod picked, with a panel of its facts and 3 things worth fixing](images/browser-stores-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The OpenSearch list on demo data, vectors-prod picked and analyzed.
{ .muted }

Over the list, what Serverless bills in the region: the OCUs it charges with no traffic at all, what it used over the last day, and your account's limit. Then a line each: its status, what it runs on, who can reach it, when it was made and what it costs a month.

- **The views** keep the ones worth a look, the Serverless collections or the domains; the search looks in names, IDs, kinds and who can reach them.
- **A click on a line** opens a panel beside the list. *Analyze* there reads its indexes and lists what to fix.
- **A click on a name** opens its page. An address typed in the search box (`https://localhost:9200`), then Enter, opens that one's.

## An OpenSearch collection's or domain's page { #store }

Everything about one collection or domain, in four tabs: is it healthy, how is each index set up, what's in it, and what does it find.
{ .gist }

![The page of the vectors-prod domain: the verdict that its vectors need more memory than its nodes have, 15.7 GB against 12.0 GB; documents, documents without a vector, size on disk, memory and cost; then its four indexes, each with its vector field, documents, size and status](images/browser-store-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The page of the vectors-prod domain: the verdict that its vectors need more memory than its nodes have, 15.7 GB against 12.0 GB; documents, documents without a vector, size on disk, memory and cost; then its four indexes, each with its vector field, documents, size and status](images/browser-store-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The vectors-prod domain on demo data.
{ .muted }

- **Overview** says how it stands in one sentence, then its numbers, its indexes, what to fix first with the command for each, how it's set up and what it costs.
- **Indexes** shows each index's vector field, the memory it needs, the fields to filter on and a search to copy as Python.
- **Documents** looks at a sample and marks the documents with no vector, one that's all zeros, or a repeat of another's. *Without a vector* shows only those search never finds.
- **Search** asks a question and ranks the documents nearest to it. *More like this* finds the ones nearest to a document instead.

![The Documents tab of vectors-prod on the support-docs index, narrowed to lang = de: the verdict, how many documents have a vector, their dimensions, length and repeats; a list of documents, each with its text, fields and how its vector looks; and one open beside the list with its source, text, vector and fields](images/browser-store-documents-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Documents tab of vectors-prod on the support-docs index, narrowed to lang = de: the verdict, how many documents have a vector, their dimensions, length and repeats; a list of documents, each with its text, fields and how its vector looks; and one open beside the list with its source, text, vector and fields](images/browser-store-documents-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The Documents tab, one document open beside the list.
{ .muted }

The filter boxes take plain conditions with `;` between them: `lang = en; year >= 2024; title contains refund; embedding is missing`. Everything asked is in the address, so a link or a reload shows the same.

!!! tip "Worth knowing"
    A question has to be embedded by the model that embedded the documents, which costs a fraction of a cent on Amazon Bedrock. When several models fit the index, the page asks which; when none does, *Nearest documents* on a document still works, with no model.

??? more "What it can read"
    The list and the Overview's settings need only AWS's own read permissions. Reading inside an index also needs the domain's access policy, or the collection's data access policy, to let you in, and a network path to it: a VPC-only one can be read only from that VPC. When it can't be read, the page says why and shows the rest. See [OpenSearch's permissions](opensearch.md#permissions).

## CloudWatch Logs: every log in one place { #logs }

*CloudWatch Logs* shows what everything you run just wrote in one place, which errors are new, and where one request went.
{ .gist }

![CloudWatch Logs in the browser, on its Lines tab: a search box, the last hour, Live, and chips for Errors only and each kind of log group; a verdict that counts the error lines, their log groups and the problems behind them; When it went wrong, red bars for the errors over the hour with a row of dots under them for each error, some marked New; then the lines of every service in one list, beside Fields to filter by](images/browser-logs-light.webp#only-light){ width="1280" height="1400" loading=lazy }
![CloudWatch Logs in the browser, on its Lines tab: a search box, the last hour, Live, and chips for Errors only and each kind of log group; a verdict that counts the error lines, their log groups and the problems behind them; When it went wrong, red bars for the errors over the hour with a row of dots under them for each error, some marked New; then the lines of every service in one list, beside Fields to filter by](images/browser-logs-dark.webp#only-dark){ width="1280" height="1400" loading=lazy }

The last hour of every busy log group, on demo data.
{ .muted }

Everything on AWS that writes a log writes it to CloudWatch, but each function, container and API gets a **log group** of its own, and AWS's console opens one at a time. When an order fails somewhere between an API, a function and a container, the lines that explain it are in three places. This page reads them together.

- **When it went wrong** has a row for each error, with a dot whenever it was logged. *New* means it wasn't logged in as much time before. The same error counts once: IDs, times and numbers don't make two errors different. Click one to see only its lines.
- **Drag across the bars** to look at one stretch, then *Read only this time* to read that stretch by itself.
- **Kinds of line** sorts thousands of lines into what they say, with how often each was written. Hide the noisy ones, or look at the rarest first.
- **Fields to filter by** counts the values in JSON lines, and puts first the ones the errors share. Click one to search for it.
- **Each line's badge** is its level: red for an error, amber for a warning, green for something that worked, blue for information, violet for debug detail. Request and trace IDs are in violet, to spot and follow.
- **A click on a line** opens the whole message, its fields and the lines around it. <kbd>↑</kbd> and <kbd>↓</kbd> go from line to line.
- **Live** adds new lines as they're written, every 10 seconds, from up to 10 log groups, for 15 minutes. *Pause* holds the list still while you read, and says how many lines are waiting. Stop it and the lines stay; start it again and it goes on where it stopped.

Without a choice, it reads the 25 log groups that were sent the most lines this week. Narrow it to a kind (Lambda, ECS, RDS...), or tick the ones you want in *Log groups*. The search, the time and the log groups are in the address, so a link brings back the same view.

??? more "What you can type in the search"

    All the words must be in a line, in any case.

    | Type | To find |
    | --- | --- |
    | `timeout orders` | lines with both words |
    | `"timed out"` | the words together |
    | `-retrying` | lines without the word |
    | `denied OR throttled` | lines with either |
    | `status:504` | JSON lines whose `status` is 504 |
    | `duration>1000` | JSON lines whose `duration` is over 1000 (also `>=`, `<`, `<=`) |
    | `user.plan:"free trial"` | a field inside another, with a space in its value |
    | `-status:200` | leaves those lines out |

??? more "What it reads, and what it can miss"

    It asks CloudWatch's `FilterLogEvents` for each log group's newest lines, a slice of time at a time, going back until it has the whole time or enough lines. A busy log group can hold more than that: its errors are then read further back on their own, so they're all counted, and the page says from where its other lines are missing. If even the errors were too many, the count says *At least*. A log group that couldn't be read says why.

    `FilterLogEvents` and `GetLogEvents` cost nothing. It doesn't use Logs Insights, which bills each GB it scans, or Live Tail, which bills by the minute. Log groups in the Infrequent Access class (now called Essentials) can't be read this way; they're listed, with their cost, and marked.

    A line counts as an error by its level (`ERROR`, `"level": "error"`), an exception's name, a timeout, or an HTTP 5xx status. It counts as *OK* only when its level is `SUCCESS` or it logs an HTTP 2xx status; what its words say never makes it one.

### Follow one request { #logs-request }

Paste a request's ID, or click *Follow this request* on a line, to see where it went and where it failed.
{ .gist }

![The Follow a request tab: a request's ID, a verdict that says it failed in checkout-api 30 seconds in; Where it went, a bar for checkout-api and one for payments-worker on one clock with 29 seconds of nothing logged shaded; then its five lines in order, each with how far into the request it was written](images/browser-logs-request-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The Follow a request tab: a request's ID, a verdict that says it failed in checkout-api 30 seconds in; Where it went, a bar for checkout-api and one for payments-worker on one clock with 29 seconds of nothing logged shaded; then its five lines in order, each with how far into the request it was written](images/browser-logs-request-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A payment that failed, on demo data.
{ .muted }

Every log group that wrote about the request gets a bar on one clock, so you see which service was busy when. The longest silence is shaded: it's usually where the time went. Below, its lines are in order, each with how far into the request it was written. Without an ID, the tab lists the requests that failed in the last day.

??? more "How it follows a request"

    It searches up to 50 log groups for the ID. When a line that names it also names another request, correlation or trace ID, it searches for that one too, and says so under *How it was followed*. A Lambda run it finds is read whole, since a function's own lines rarely repeat the ID. A service that logs none of these IDs can't be found.

### What logs cost { #log-groups }

The *Log groups* tab says what each log group keeps, for how long, and what that costs, the dearest first.
{ .gist }

![The Log groups tab: a verdict that says what logs cost a month and that 12 log groups keep every line for ever; the number of log groups, what they store and cost; a line per log group with how long it keeps lines, its size, a week of lines and its cost, /ecs/checkout-api opened on the aws logs put-retention-policy command that deletes old ones](images/browser-log-groups-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Log groups tab: a verdict that says what logs cost a month and that 12 log groups keep every line for ever; the number of log groups, what they store and cost; a line per log group with how long it keeps lines, its size, a week of lines and its cost, /ecs/checkout-api opened on the aws logs put-retention-policy command that deletes old ones](images/browser-log-groups-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The log groups on demo data, the dearest one open.
{ .muted }

A log group keeps every line for ever unless it's told not to, so its bill only grows. Each one that does has the `aws logs put-retention-policy` command to copy, which deletes lines older than the days you give; the page never runs it. The cost is an estimate from us-east-1 list prices: storage, plus what a week of new lines comes to in a month. The week's numbers are CloudWatch metrics, two for each log group, which cost $0.01 per 1,000 to read.

## ECS: which services are down, and why { #ecs }

Every ECS service in the region, whichever cluster it's in, the ones in trouble first.
{ .gist }

![ECS in the browser: a banner saying prod/search-indexer can't find room for a task; then a line per service, search-indexer down with 0 of 2 tasks, checkout-api short of tasks after running out of memory, staging's checkout-api with a failed deployment, each with its tasks as squares, its CPU and memory at their highest and its cost a month](images/browser-ecs-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![ECS in the browser: a banner saying prod/search-indexer can't find room for a task; then a line per service, search-indexer down with 0 of 2 tasks, checkout-api short of tasks after running out of memory, staging's checkout-api with a failed deployment, each with its tasks as squares, its CPU and memory at their highest and its cost a month](images/browser-ecs-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The services of two clusters on demo data.
{ .muted }

An ECS **service** keeps a number of copies of your container running, each copy a **task**. When a task dies, ECS starts another, so a broken service can look busy while nothing works. This page says which services have fewer tasks than they should, and why.

- **Status** says it in a word or two, with the reason under it: *Down, no room for its tasks*, *Short of tasks, ran out of memory*, *Deployment failed, couldn't pull the image*.
- **Tasks** draws each one as a square: filled is running, dashed is starting, red is missing.
- **CPU and memory, highest** are the most any hour of the last 7 days reached, as a share of what a task has. Memory at 100% gets a task killed.
- **$ / month** is Fargate's price for the tasks it wants now, running all month. A service on your own EC2 instances has none: it costs what the instances do.
- **Tasks run on their own**, under the list, are the ones no service keeps: a scheduled job, a migration. Click one to see how it ended and what it logged.

Click a service to open its page, or paste its ARN or console link in the search.

### A service's page { #ecs-service }

Whether it's up in one sentence, then what to fix first.
{ .gist }

![The page of the ECS service checkout-api: the verdict that only 2 of 4 tasks run because its tasks ran out of memory; tasks running and failed, memory at 100%, CPU and cost; memory climbing to its limit over 7 days, with a mark where each version began; the fixes beside its versions and what it costs](images/browser-ecs-service-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of the ECS service checkout-api: the verdict that only 2 of 4 tasks run because its tasks ran out of memory; tasks running and failed, memory at 100%, CPU and cost; memory climbing to its limit over 7 days, with a mark where each version began; the fixes beside its versions and what it costs](images/browser-ecs-service-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The Overview of a service whose new version runs out of memory, on demo data.
{ .muted }

The chart puts CPU and memory against what a task has, with a mark where each version began, so you can see whether a new version changed something. Under it are the fixes, worst first: tasks that fail, a failed deployment, an environment variable that looks like a password in plain text, a container that keeps no logs, or a task bigger than it needs to be, with what a smaller one would save.

*Events* has each deployment and what ECS itself wrote about the service. *Settings* has its containers, images, network and roles, with the names of its environment variables and secrets, never a value.

### Why a task stopped { #ecs-tasks }

Each stopped task says why in plain words, and opens to the last lines it wrote.
{ .gist }

![The Tasks tab: six tasks that ran out of memory, the newest open on what that means, what to do and the last lines it wrote, a price cache growing to 987 MB; then the two running](images/browser-ecs-tasks-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The Tasks tab: six tasks that ran out of memory, the newest open on what that means, what to do and the last lines it wrote, a price cache growing to 987 MB; then the two running](images/browser-ecs-tasks-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A task that ran out of memory, and what it logged last, on demo data.
{ .muted }

ECS's own words ("Essential container in task exited") rarely say what happened, so the page works it out from the exit code and the reason: it ran out of memory, crashed, couldn't pull its image, couldn't read a secret, or failed its health check. Stops that are routine, such as a deployment replacing a task, are listed apart.

!!! tip "Worth knowing"

    ECS forgets a stopped task after about an hour, and keeps a service's last 100 messages. A task that failed last night isn't here, but its lines are still in its log group: *All its logs* opens it in [CloudWatch Logs](#logs).

??? more "What it reads, and what it costs"

    The list reads each cluster's services, their task definitions and the tasks that stopped lately, which is free, then two CloudWatch metrics per service ($0.01 per 1,000). A task's last lines are read only when you open it, from the log group its `awslogs` settings name; a container that sends its logs elsewhere says so.

    Costs are estimates from us-east-1 list prices for vCPU, memory and extra storage. Load balancers, data transfer and public addresses aren't in them, and Fargate Spot is shown at the on-demand price, which is more than you pay.

    It only reads: nothing here starts, stops or changes a service or a task. In a script, `GET /api/ecs/services?step=usage` answers the list, `GET /api/ecs/service?ref=prod/checkout-api` a service's page and `GET /api/ecs/task-log?cluster=prod&task=<id>` a task's last lines.

## Glue jobs: which are failing, and why { #glue-jobs }

Every Glue job in the region, the ones in trouble first, with what they cost.
{ .gist }

![Glue jobs in the browser: a banner saying orders-daily-etl fails because the column discount_code isn't there; then a line per job, orders-daily-etl failing 8 runs in a row, inventory-snapshot on a Glue version that's gone, clickstream-sessions failing sometimes, ml-features-build slower than usual, each with its newest runs as bars, what starts it, how long it takes and its cost a month](images/browser-glue-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![Glue jobs in the browser: a banner saying orders-daily-etl fails because the column discount_code isn't there; then a line per job, orders-daily-etl failing 8 runs in a row, inventory-snapshot on a Glue version that's gone, clickstream-sessions failing sometimes, ml-features-build slower than usual, each with its newest runs as bars, what starts it, how long it takes and its cost a month](images/browser-glue-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The jobs of a region, on demo data.
{ .muted }

A Glue **job** is a script AWS runs for you on machines it calls **workers**. This page says which jobs work, and what the others need.

- **Status** says it in a word or two, with the reason under it: *Failing, 8 runs in a row*, *Can't run, Glue 2.0 is gone*, *Slower than usual*, *Switched off, its trigger is off*.
- **Newest runs** draws each run as a bar, as tall as it took: green worked, red failed, outlined is still going.
- **Starts** is the trigger in words: *every day at 02:15 UTC*, *after partner-feed-load*. *Nothing in Glue* means a person or another service starts it.
- **$ / month** is an estimate, from what its runs cost over the last 7 days.

Click a job to open its page, or paste its name, ARN or console link in the search. Tables and crawlers are on [Athena & Glue](#athena).

### A job's page { #glue-job }

Whether it works in one sentence, then what to fix first.
{ .gist }

![The page of the Glue job orders-daily-etl: the verdict that its last 8 runs failed because the column discount_code isn't there; runs, failed runs, how long one takes and what it costs; a bar per run, three that worked and eight short red ones; the fixes beside what starts it](images/browser-glue-job-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of the Glue job orders-daily-etl: the verdict that its last 8 runs failed because the column discount_code isn't there; runs, failed runs, how long one takes and what it costs; a bar per run, three that worked and eight short red ones; the fixes beside what starts it](images/browser-glue-job-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A job that broke when its script was saved, on demo data.
{ .muted }

The chart has a bar for each run, against how long one usually takes. Click a bar to open that run, or pick another time: Glue remembers runs for 90 days.

Under it are the fixes, worst first: each reason runs fail, with what those runs cost; what changed just before it began to fail; retries that never help; a Glue version that's out of support; a timeout that lets a stuck run bill for two days; a password in plain text. A job with metrics on also says when it pays for workers it doesn't use, with how many to try.

*Runs* lists them all, by outcome or by reason. *Settings* has its script, workers, role and connections, and the names of its arguments. Values you set yourself are never shown.

### Why a run failed { #glue-run }

The error in plain words, the line of the script it names, and the lines of its log that say so.
{ .gist }

![The page of one failed Glue run: it failed because the column discount_code isn't there; how long it took, its cost and workers; Glue's own message with a link to line 41 of the script; what to do, and beside it the last run that worked and what changed since](images/browser-glue-run-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of one failed Glue run: it failed because the column discount_code isn't there; how long it took, its cost and workers; Glue's own message with a link to line 41 of the script; what to do, and beside it the last run that worked and what changed since](images/browser-glue-run-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A run that failed, on demo data.
{ .muted }

Spark's errors are long and wrapped in Java's, so the page picks out what matters: ran out of memory, a missing column or table, no permission, nothing to read, a library that isn't installed. Beside it is the last run that worked, and what changed since.

Its log opens at the end, with the lines that say what went wrong marked. With `--enable-metrics` on the job, a chart shows how much memory and CPU the run used.

!!! tip "Worth knowing"

    Glue doesn't record what was changed, only when a job was last saved. The page can say *the job's settings or script were saved* between the run that worked and the one that didn't, but a script replaced straight in S3 leaves no trace here.

??? more "What it reads, and what it costs"

    The list reads the jobs, their triggers and their newest runs, which is free. A job's page also reads the CloudWatch metrics of its newest measured run, and a run's page its own ($0.01 per 1,000 metrics). A log is read only when you open its run.

    Costs are estimates from us-east-1 list prices per DPU-hour, billed by the second with a one-minute minimum. S3, data transfer, logs and crawlers aren't in them.

    It only reads: nothing here starts, stops or changes a job. Fixes are commands to copy. In a script, `GET /api/glue/jobs?step=runs` answers the list, `GET /api/glue/job?name=orders-daily-etl` a job's page, and `GET /api/glue/run?job=orders-daily-etl&run=<id>` a run's.

## RDS and Aurora: is it full, slow or out of connections? { #rds }

Every database in the region, instances and Aurora clusters in one list, the ones about to run out of something first.
{ .gist }

![RDS databases in the browser: three drums for what runs out next, orders-db with 6 days until its disk is full, search-api at 100% of its capacity and sessions-db at 93% of its connections, beside the bill split by database; then a line per database with how much it uses of its storage, connections, memory, CPU and disk speed](images/browser-rds-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![RDS databases in the browser: three drums for what runs out next, orders-db with 6 days until its disk is full, search-api at 100% of its capacity and sessions-db at 93% of its connections, beside the bill split by database; then a line per database with how much it uses of its storage, connections, memory, CPU and disk speed](images/browser-rds-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The databases of a region, on demo data.
{ .muted }

A database runs on a machine of a fixed size, so nearly everything that goes wrong with it is one of a few things running out:

- **Storage**: a full disk stops the database until it's given more.
- **Connections**: each one takes memory, so there's a most it allows. Past it, new ones are refused.
- **Memory**: what doesn't fit is read from disk, which is far slower.
- **CPU** and **disk speed**: past their most, queries queue.
- **Capacity**: how far Aurora Serverless may scale up.

**Runs out next** puts the most urgent on top, each as a drum filled as far as it's used. Under it, a line per database says how much it uses of each limit in its busiest hours of the last 7 days, in red where there's little left. **Status** says what that means: *Filling up, full in about 6 days*, *Few connections left, 93% used*, *Not used, nobody connected in 7 days*.

*Near a limit* keeps the ones that need room soon. Click a database to open its page, or paste its name, ARN or console link in the search.

### A database's page { #rds-database }

How it stands in one sentence, then everything it could run out of, side by side.
{ .gist }

![The page of the PostgreSQL database orders-db: the verdict that its disk is full in about 6 days at this rate; every limit in a list with its week as a small line; a drum 89% full beside its disk hour by hour, drawn on to the day it's full; the fixes beside the statements that keep it busy](images/browser-rds-database-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of the PostgreSQL database orders-db: the verdict that its disk is full in about 6 days at this rate; every limit in a list with its week as a small line; a drum 89% full beside its disk hour by hour, drawn on to the day it's full; the fixes beside the statements that keep it busy](images/browser-rds-database-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A database whose disk fills, on demo data.
{ .muted }

Click a limit to see it hour by hour. The drum and the chart share one scale: the rim is the most the database may use, and the level is how much it does when it's busiest. A disk that fills is drawn on to the day it's full. The dots under the chart are what RDS wrote about it, such as a failover. An Aurora cluster has a line per instance.

Under it are the fixes, worst first, each with its command: a disk to grow, connections or memory that run short, a copy that falls behind, a version past its support, no backups, a public address, a certificate that ends, and an instance twice the size it needs.

!!! tip "Worth knowing"

    A version past its standard support still runs, but AWS bills it for every vCPU, every hour. On a small database that can cost more than the database. Its page says how much, and which versions it can move to.

*Events* is what RDS wrote about it in the last 14 days, and the updates that wait. *Settings* has its address with the command to connect, its disk, backups, network and roles, and opens its logs when it sends them to CloudWatch.

### Which queries keep it busy { #rds-queries }

When its queries wait their turn, which statement is behind it, and what to try first.
{ .gist }

![The Queries tab of orders-db: one statement is 58% of its load, mostly reading the disk; a day of its load stacked by what sessions waited for, over the line of its 2 vCPUs in working hours; the statements behind it by their share, and beside them the one picked with how often it runs, where its time goes and what would help](images/browser-rds-queries-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The Queries tab of orders-db: one statement is 58% of its load, mostly reading the disk; a day of its load stacked by what sessions waited for, over the line of its 2 vCPUs in working hours; the statements behind it by their share, and beside them the one picked with how often it runs, where its time goes and what would help](images/browser-rds-queries-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

What kept a database busy over the last day, on demo data.
{ .muted }

*Load* is how many sessions were working or waiting at the same moment. The dashed line is the database's vCPUs, the most it can run at once, so when the load is above it (in red) some of them wait. The colours say why it's slow: reading the disk, using the CPU, or waiting for a lock another statement holds.

Click a statement to draw its own part of the load as the dark line. Beside the list is how often it runs, how long each run takes, what usually helps, and how busy the worst moment would be without it. If that brings the load under the line, fix the statement before you pay for a bigger instance. *See how it runs* has its `EXPLAIN` to copy, which shows the plan without running it.

This comes from Performance Insights, which RDS records when it's turned on. A week of it is free. Where it's off, the tab has the command that turns it on. Statements come with their values taken out, so no customer's data is on the page.

*Ask the database* has SQL to copy for what only the database knows: who holds the connections, what's been running longest, what blocks what, and which tables take the space.

??? more "What it reads, and what it costs"

    It reads each database's settings, which is free, and a week of its CloudWatch numbers ($0.01 per 1,000 metrics). The most connections it allows is worked out from its parameter group, so it's marked *about*.

    Costs are estimates from us-east-1 list prices. With reserved instances you pay less. Backups past the free size, data sent out and CPU credits aren't in them. An engine with no price here, such as Oracle or SQL Server, shows its cost as not known.

    It never signs in to a database or runs SQL, and nothing here starts, stops or changes one. Fixes are commands to copy. In a script, `GET /api/rds/databases?step=usage` answers the list, `GET /api/rds/database?ref=instance/orders-db` a database's page, and `GET /api/rds/load?ref=instance/orders-db` its statements and its load over time.

## Redshift: is it up, and is it worth its cost? { #redshift }

Every Redshift warehouse in the region, clusters and Serverless in one list, the ones that need you first.
{ .gist }

![Redshift warehouses in the browser: a banner saying adhoc's queries are turned off because its weekly limit is used; then a line per cluster and Serverless workgroup, orders-dw whose queries wait, ml-sandbox that nobody uses, legacy-dw with a nearly full disk, each with how much it's in use, how long queries wait, its data and its cost a month](images/browser-redshift-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![Redshift warehouses in the browser: a banner saying adhoc's queries are turned off because its weekly limit is used; then a line per cluster and Serverless workgroup, orders-dw whose queries wait, ml-sandbox that nobody uses, legacy-dw with a nearly full disk, each with how much it's in use, how long queries wait, its data and its cost a month](images/browser-redshift-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The warehouses of a region, on demo data.
{ .muted }

Redshift is a database built for big questions over a lot of rows. AWS sells it in two ways, and they bill differently:

- A **cluster** is a set of machines, called nodes, that are yours. You pay for every hour they're on, whether or not anyone asks anything.
- A **Serverless workgroup** has no machines to pick. You pay for the compute each query uses, measured in **RPU-hours**, and nothing while it's quiet.

So the question to ask of a cluster is *are we using what we pay for?*, and of a workgroup *what stops it from spending too much?* The list answers both:

- **Status** says it in a word or two, with the reason under it: *Queries off, its limit for the week is used up*, *Queries wait, 34% of their time in line*, *Not used, nobody connected in 7 days*.
- **In use** is the share of the week's hours in which someone was connected.
- **Queries wait** is how much of queries' time went on waiting for their turn, not on working.
- **Data** is how much it stores, and for a cluster how full its disk is.

*Billed while idle* keeps the clusters that sit unused for much of the week. Click a warehouse to open its page, or paste its name, ARN or console link in the search.

### A warehouse's page { #redshift-warehouse }

How it stands in one sentence, then what to fix first.
{ .gist }

![The page of the Redshift cluster orders-dw: the verdict that it's up but queries spend 34% of their time waiting in line; waiting, CPU, disk, use and cost; its CPU hour by hour for a week; the fixes beside where its queries' time goes](images/browser-redshift-warehouse-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of the Redshift cluster orders-dw: the verdict that it's up but queries spend 34% of their time waiting in line; waiting, CPU, disk, use and cost; its CPU hour by hour for a week; the fixes beside where its queries' time goes](images/browser-redshift-warehouse-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A cluster whose queries queue in the daytime, on demo data.
{ .muted }

The chart shows how hard it worked, hour by hour: a cluster's CPU and disk, or the RPU-hours a workgroup used. The strip under it is empty in the hours nobody was connected. On a cluster, those gaps are money: its page says what pausing it then would save, with the command.

Under it are the fixes, worst first: a disk that's nearly full, health checks that failed, queries that wait or fail, a spending limit that's used up or missing, a public address, no encryption, no snapshots, and nodes that cost less for the same size.

*Events* is what Redshift wrote about a cluster in the last 14 days. *Settings* has its address, network, roles, snapshots and limits.

### Which queries are slow { #redshift-queries }

A slow query either waited for its turn or had a lot to do, and the fix is different.
{ .gist }

![The Queries tab of orders-dw: where queries' time went with waiting in red, how long they take, what Redshift's Advisor suggests with the SQL to copy, and questions to ask the database](images/browser-redshift-queries-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The Queries tab of orders-dw: where queries' time went with waiting in red, how long they take, what Redshift's Advisor suggests with the SQL to copy, and questions to ask the database](images/browser-redshift-queries-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

Where queries' time went, on demo data.
{ .muted }

When waiting is a big part, more queries arrive at once than the warehouse runs side by side, so tuning one query won't help much. When it's small, look at the queries and their tables. That's what Redshift's own Advisor does: its suggestions are here with the SQL to copy.

CloudWatch only has totals. Which query was slow, and whose it was, is known by the database alone, so *Ask the database* has the SQL for it.

!!! tip "Worth knowing"

    The page never runs a query. It would need a database login, and on Serverless every query is billed. Copy the SQL into Redshift's query editor instead. Without the `sys:monitor` role you see only your own queries there.

??? more "What it reads, and what it costs"

    It reads each warehouse's settings, which is free, and a week of its CloudWatch numbers ($0.01 per 1,000 metrics).

    Costs are estimates from us-east-1 list prices. If you reserved nodes you pay less, and the page says so. Redshift Spectrum, extra concurrency scaling and snapshots you keep aren't in them. A paused cluster's cost shows as not known: only its storage is billed, and CloudWatch says how much that is only while it runs.

    It only reads: nothing here pauses, resizes or changes a warehouse. Fixes are commands to copy. In a script, `GET /api/redshift/warehouses?step=usage` answers the list, and `GET /api/redshift/warehouse?ref=cluster/orders-dw` a warehouse's page.
## IAM roles: who can get in, and what they can do { #iam }

Every role in the account on one map, the ones to close first in the top right corner.
{ .gist }

![IAM roles in the browser: a sentence saying to close github-deploy first, since any GitHub repository can use it; a map with who can get in from left to right (AWS services, people here, another account, anyone) and how much they can do from bottom to top, github-deploy alone in the red Anyone column; then the list of roles, what's worth a look first, each with an icon per service it reaches](images/browser-iam-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![IAM roles in the browser: a sentence saying to close github-deploy first, since any GitHub repository can use it; a map with who can get in from left to right (AWS services, people here, another account, anyone) and how much they can do from bottom to top, github-deploy alone in the red Anyone column; then the list of roles, what's worth a look first, each with an icon per service it reaches](images/browser-iam-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The roles of an account, on demo data.
{ .muted }

A **role** is a key that AWS services, people and other accounts can pick up. Two things are written on it: a *trust policy* says who may pick it up, and its *permissions* say what it opens. A powerful role is often fine, and so is one many can use. Trouble is both at once, and that's what the map shows.

- **Left to right** is who can get in: AWS services running your code, people here, another account, anyone at all.
- **Bottom to top** is how much they can do then: read or run, change things, everything in a service, anything.
- A name opens the role. A cell's number shows only its roles in the list below.
- In the list, each icon is a service the role reaches, and the four steps under it are how much: read, use, change, everything.

Roles that AWS's services look after are in *AWS's own*: there's nothing in them to change.

### A role's page { #iam-role }

Who holds this key, what it opens, and what to take off it.
{ .gist }

![The page of the IAM role acme-lambda-role: the verdict that with it Lambda can change DynamoDB, use SQS and read S3; the services it uses out of those it may; then Lambda joined to the role and the role to a tile per service, with how much it may do in each and when it last did, the SQS tile dashed because it was never used](images/browser-iam-role-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of the IAM role acme-lambda-role: the verdict that with it Lambda can change DynamoDB, use SQS and read S3; the services it uses out of those it may; then Lambda joined to the role and the role to a tile per service, with how much it may do in each and when it last did, the SQS tile dashed because it was never used](images/browser-iam-role-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A role one part of which is never used, on demo data.
{ .muted }

The verdict says whether the role is all right. The picture under it reads from left to right: who can use it, with what each has to prove, then a tile per service it opens. A dashed tile is allowed and hasn't been used in 90 days, so it can go.

- **What it can do** has a line per service, with when it was last used. Click one for its exact actions, the things they're on and the policy that gives them.
- **Who can use it** puts the trust policy in words beside the policy itself.
- **Policies** shows each one as written.

The roles named on a Lambda function's, an ECS service's, a Glue job's and a knowledge base's page open here too.

### Can it do this? { #iam-check }

Paste an AccessDenied error, and see what stops the call and the policy that would allow it.
{ .gist }

![The Can it do this? tab of acme-lambda-role: asked about s3:PutObject on a file in acme-raw, it answers that no, it may not, since none of its policies allows it, and shows the policy that would allow only that, with the AWS CLI command that adds it](images/browser-iam-check-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The Can it do this? tab of acme-lambda-role: asked about s3:PutObject on a file in acme-raw, it answers that no, it may not, since none of its policies allows it, and shows the policy that would allow only that, with the AWS CLI command that adds it](images/browser-iam-check-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A write the role isn't allowed, on demo data.
{ .muted }

The answer comes from IAM's own policy simulator, so it counts denials, the role's boundary and your organization's rules. Nothing is tried for real. An error about another role gets a link to that one.

!!! tip "Worth knowing"

    The simulator reads the role's side only. A bucket, queue or key with a policy of its own can still refuse it. For S3, [Why 403?](#why403) reads the bucket's side as well.

??? more "What it reads, and what it costs"

    IAM is free, and the same in every region. The list reads every role with its policies in a request or two, then the text of AWS's own policies, each once. A role's page also asks IAM for its last-accessed report, which takes a few seconds and can be about 4 hours behind.

    How much a role may do is worked out from the names of its actions (Get, List and Describe read). *Can it do this?* is the exact answer for one action.

    It only reads: nothing here changes a role or a policy. Fixes are commands to copy. In a script, `GET /api/iam/roles?step=policies` answers the list, `GET /api/iam/role?name=acme-lambda-role` a role's page, and `GET /api/iam/check?name=acme-lambda-role&actions=s3:PutObject` a check.

## Athena & Glue: what queries cost, and why they fail { #athena }

One page for a region's Athena queries and its Glue tables and crawlers: what's broken, what costs most, and what to change.
{ .gist }

![The Athena and Glue page in the browser: the verdict that 8 of 52 queries failed, 3 of them with table not found; queries, failed ones, cost, tables that answer nothing and crawlers that need a look; and what queries cost a day, a colour for each kind of query](images/browser-athena-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Athena and Glue page in the browser: the verdict that 8 of 52 queries failed, 3 of them with table not found; queries, failed ones, cost, tables that answer nothing and crawlers that need a look; and what queries cost a day, a colour for each kind of query](images/browser-athena-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

Athena & Glue on demo data, over the last 7 days.
{ .muted }

- **Queries** lists every query run in the time you pick. Click one for its whole SQL, what it read and cost, its first rows or its error, and the Python to run it again.
- **Costs** puts queries that differ only in their values together, and says what would make each kind cheaper.
- **Failures** groups the failed ones by cause, each with what it means, how to fix it and when it happened.
- **Tables** and **Crawlers** show the ones that need a look first.

![The Costs tab: the verdict that one query is 90% of what queries cost, $22.56 over 21 runs; cost, data scanned, the dearest query's share and the workgroups with no scan limit; and what queries cost a day](images/browser-athena-costs-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Costs tab: the verdict that one query is 90% of what queries cost, $22.56 over 21 runs; cost, data scanned, the dearest query's share and the workgroups with no scan limit; and what queries cost a day](images/browser-athena-costs-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The Costs tab: one dashboard query makes most of the bill.
{ .muted }

!!! tip "Worth knowing"
    **Price a query** tells you what your SQL would read and cost before you run it. It works that out from the catalog and the size of each table's folder; nothing here ever starts a query.

### A Glue table's page { #glue-table }

A click on a table's name opens its page: whether it returns anything, how big it is, its columns and partitions, the queries that read it, and SQL to copy.

![The page of the table sales.clicks: the verdict that every query on it returns no rows because the catalog has none of its partitions; its size, partitions, queries and cost; the fix; its columns, and the SQL that loads its partitions](images/browser-athena-table-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The page of the table sales.clicks: the verdict that every query on it returns no rows because the catalog has none of its partitions; its size, partitions, queries and cost; the fix; its columns, and the SQL that loads its partitions](images/browser-athena-table-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

`sales.clicks` has files but no partitions in the catalog, so queries on it return nothing.
{ .muted }

??? more "What it reads"
    Only what [Athena's permissions](athena.md#permissions) list. Athena keeps 45 days of query history, so an older stretch of time shows nothing. Sizes come from listing each table's folder in S3, up to a limit, and costs are list prices.

## SQS, SNS & EventBridge: where messages go, and where they stop { #messaging }

One page for a region's queues, topics and rules: what's losing messages, who is kept out, and what to change.
{ .gist }

![The Queues tab in the browser: the verdict that 4 of 10 queues need a look; a search box and chips; then every queue with how it stands, what waits, how old the oldest message is, what came in, what reads it, where its failures go and its cost, orders-dlq with 42 failed messages first](images/browser-messaging-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Queues tab in the browser: the verdict that 4 of 10 queues need a look; a search box and chips; then every queue with how it stands, what waits, how old the oldest message is, what came in, what reads it, where its failures go and its cost, orders-dlq with 42 failed messages first](images/browser-messaging-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The Queues tab on demo data, the ones that need a look first.
{ .muted }

- **Overview** says how the region stands in one sentence, then draws where messages go: a red wire is a sender that a policy or key keeps out, with the command that lets it in below.
- **Queues**, **Topics** and **Rules** list every one, with its numbers and what's on the other side of it. Type to search, or pick a chip.
- **Dead letters** shows each queue that catches failures, how long its oldest message has left, the function whose errors say why, and the command that moves the messages back.

### A queue's, topic's or rule's page { #messaging-thing }

A click on a name opens its page: whether messages get through, what sends to it and what reads it, what to fix, and each setting with what it means.

![The page of the orders queue: the verdict that it keeps up but messages that failed for good wait in orders-dlq; what waits, what came in and what was handled, the 42 failed and the cost; and a map from the rule that sends to it to the function that reads it and the queue that catches its failures](images/browser-messaging-queue-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The page of the orders queue: the verdict that it keeps up but messages that failed for good wait in orders-dlq; what waits, what came in and what was handled, the 42 failed and the cost; and a map from the rule that sends to it to the function that reads it and the queue that catches its failures](images/browser-messaging-queue-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

`orders` keeps up, but 42 messages failed three times and wait in its dead-letter queue.
{ .muted }

**A queue is followed live.** Its *Right now* panel looks every 5 seconds, so you can send a message, or deploy a fix, and see what happens:

- **Is it keeping up?** Draining and when it will be empty, growing and how fast, or holding level.
- **Is anything reading it?** When messages wait and none is being worked on, it says what to check: no function reads it, or the function's trigger is off.
- **Did my message fail?** The moment one lands in the dead-letter queue is marked in red, with a button to the errors of the function that reads the queue.

It stops after 15 minutes, or when you press *Stop*. SQS's counts are approximate and can lag by up to a minute, so give a change that long.

??? more "What following a queue reads"
    Every look is one GetQueueAttributes request for the queue and one for its dead-letter queue, about 1,440 requests an hour, or $0.0006. Who reads it (ListEventSourceMappings) and how old its oldest message is (one CloudWatch metric) are read once a minute.

!!! tip "Worth knowing"
    The messages themselves are never shown. Receiving one hides it from its readers and counts as a try, so these pages use only counts, ages and settings, and every fix is a command to copy.

## A function's page { #function }

Each Lambda function has a page of its own: its name and what the search knows about it, then a tab for each question about it.
{ .gist }

![orders-etl's page in the browser: its name, runtime python3.9, handler etl.handler, 1,024 MB, a 60 s timeout and x86_64 under it, then the tabs Overview, Errors, Logs, Performance and Code, Logs picked: the time picker set to Last 24 hours, a search box, the chips All 70, Failed 13, Timed out 3, Logged an error 0 and Cold starts 8, a line per run with its time, status, run time and what it logged, and beside them the failed run opened: KeyError: 'customer_id' in red, its start, run time, memory, version, and its log lines with the traceback](images/browser-function-light.webp#only-light){ width="984" height="615" loading=lazy }
![orders-etl's page in the browser: its name, runtime python3.9, handler etl.handler, 1,024 MB, a 60 s timeout and x86_64 under it, then the tabs Overview, Errors, Logs, Performance and Code, Logs picked: the time picker set to Last 24 hours, a search box, the chips All 70, Failed 13, Timed out 3, Logged an error 0 and Cold starts 8, a line per run with its time, status, run time and what it logged, and beside them the failed run opened: KeyError: 'customer_id' in red, its start, run time, memory, version, and its log lines with the traceback](images/browser-function-dark.webp#only-dark){ width="984" height="615" loading=lazy }

orders-etl's Logs tab, its failed run open.
{ .muted }

**Logs** lists the function's runs, a line each: when, how it ended, run time, memory used, cold start and what failed. Chips keep the failed, timed-out or cold ones; the search box finds every line holding some words (AND, OR and NOT work) and brings back the runs they're in, whole. A click opens the run under its own row, the list's full width, in the page's colours (light or dark with the theme): each line with its level and its time from the run's start, a JSON line's fields as chips, the REPORT line's numbers, and a traceback with the function's own failing line picked out. A failed run opens on the lines around its error (*N lines before the problem* unfolds the rest), and *Every line*, *Its own* and *Errors and warnings* choose which lines show. Several runs can be open at once, and *Fold* closes them. The search box also asks the runs' fields, as `runs()` does in a notebook: `duration > 15s and cold`, `memory_share > 80%`, or a field the function logs, like `rows > 1000` (*Fields* lists them, Lambda's and its own, and a click puts one in the box). *Sort* orders the runs by any field, and *Group by* sums them up per error type, version, hour or one of its own fields, a click on a group keeping its runs in the list. **Live** follows the function's new lines every 5 seconds, as the notebook explorer's Live tab does: their runs join the list (the new ones marked green on the left), a run still going fills in when it ends, and it stops after 15 minutes or when you leave the tab. *Pause* holds the list still while you read, with the number of runs waiting on the button. Stopping keeps the runs it brought, and following again, or a connection that dropped, goes on from the last read. It's off while a search narrows the list.

Every other tab opens the same way: one sentence that says what it found, with a button for the next step, a strip of the few numbers behind it, one chart, and the fixes numbered, worst first. **Settings** reads every setting in words, grouped (how it runs, memory and timeout, network and VPC, access, environment variable names, failures, logs, versions, layers), each with what it means for the function and, when a finding is about it, the command that changes it. **Performance** draws every run under the timeout, a run that hung in a lane of its own; **Errors** puts where the failed events went beside the fixes; **Cost** says which part is most of the bill and draws what each memory size would cost; **Code** opens with what the package is made of, its own code against the libraries packed with it, in one bar.

A call in a report about this function opens its tab: an error's `logs('orders-etl', request_id='...')` opens that run in Logs, so you go from a cause to the run that shows it without leaving the page. The address holds the tab, the time and the search, so a run can be bookmarked or sent. *Copy as cell* copies `ui.function_info('orders-etl')` for a notebook.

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

### Pick the time to read { #time }

One button on the Errors, Logs and Performance tabs says what's read, "Last 24 hours" over its exact times in UTC, and a click opens the time picker.
{ .gist }

- **Quick picks** read at once: the last 15 minutes, hour, 6 or 24 hours, today, yesterday, the last 3, 7, 14 or 30 days, or last month.
- **The calendar** takes a range of whole days: click its first day, then its last, and Apply. Days a version was deployed are underlined on the Errors tab.
- **Separate days**, on the Logs tab, reads only the days you tick (up to 14), each a whole UTC day, and nothing between them: the runs of each deploy day, say.
- **Type it** if that's quicker: `7d`, `90m`, `yesterday`, `nov 3 to nov 9`, or `nov 9, nov 27` for separate days. The picker says what it understood, and Enter reads it.

The address keeps what you picked (`since=7d`, `since=2026-11-03&until=2026-11-09`, `days=2026-11-09,2026-11-27`), so back, reload and bookmarks read the same time again.

### What it is and what's wrong: the Overview tab { #overview }

The Overview says how the function is doing, what to fix first, and what it's connected to.
{ .gist }

![orders-etl's Overview tab: the verdict Failing 7× more often since it was changed 3d ago, 3.0% of calls failed since against 0.4% in the 7 days before, with What changed and Errors by cause; a strip of 35,130 calls, 224 failed, 4.0 s average run and 58.2 s longest of 60 s, $18.63 a month; then the share of calls that failed a day for 30 days, flat at 0.4% and jumping to 3% after the change flagged on 1 Dec, with v1 flagged on 4 Dec; under it Fix first and the run time against the timeout](images/browser-overview-light.webp#only-light){ width="984" height="615" loading=lazy }
![orders-etl's Overview tab: the verdict Failing 7× more often since it was changed 3d ago, 3.0% of calls failed since against 0.4% in the 7 days before, with What changed and Errors by cause; a strip of 35,130 calls, 224 failed, 4.0 s average run and 58.2 s longest of 60 s, $18.63 a month; then the share of calls that failed a day for 30 days, flat at 0.4% and jumping to 3% after the change flagged on 1 Dec, with v1 flagged on 4 Dec; under it Fix first and the run time against the timeout](images/browser-overview-dark.webp#only-dark){ width="984" height="615" loading=lazy }

orders-etl's Overview: the verdict first, then the numbers, the failed share split at the change, and what to fix.
{ .muted }

- **The verdict** says in one sentence whether it's broken and why ("Failing 7× more often since it was changed 3d ago"), with the numbers behind it and a button to the next step: What changed, or Errors by cause.
- **The numbers** are calls, failed calls, the average and longest run against the timeout, and the monthly cost, each with a line a day. A number is red or amber only when a finding on the page is about it.
- **The chart** shows the share of calls that failed each day, with each deploy flagged. When calls began failing after a change, the line turns red at it and the level before and since is marked. Point at a day for its numbers.
- **Fix first** lists the warnings, numbered, the first one open, each with what to do and its command whole, with Copy; notes wait under **When you have time**. A call about this function, like `errors('orders-etl')`, opens its tab here. **Passing** names the checks it passed.
- **Beside it**: the run time each day against the timeout; **Wired to**, what calls it and where its failed events and logs go, a caller whose rule clashes with the function's settings in red (a box opens its own page: the queue, API, state machine, bucket or table); and **where its cost goes**, one bar of its parts.

*See it as a report* shows `function_info`, the same report a notebook cell draws.

### How fast it runs: the Performance tab { #performance }

The Performance tab shows every run of the last 24 hours, how long it took against the timeout, and what the memory says.
{ .gist }

![orders-etl's Performance tab: the verdict, typical run 4.81 s, 3 runs hung until the 60 s timeout, slower than the 24 hours before (median 3.76 s to 4.81 s); cards for 70 runs, 4.81 s typical, 8.02 s for 1 in 10, 8.66 s slowest, 3 timed out in red, 8 cold starts in amber; then every run as a dot by time and run time under the 60 s timeout line, the three timeouts in red on it, cold starts in orange, and under the chart the whole 24 hours' numbers, which a drag across the chart narrows](images/browser-performance-light.webp#only-light){ width="984" height="615" loading=lazy }
![orders-etl's Performance tab: the verdict, typical run 4.81 s, 3 runs hung until the 60 s timeout, slower than the 24 hours before (median 3.76 s to 4.81 s); cards for 70 runs, 4.81 s typical, 8.02 s for 1 in 10, 8.66 s slowest, 3 timed out in red, 8 cold starts in amber; then every run as a dot by time and run time under the 60 s timeout line, the three timeouts in red on it, cold starts in orange, and under the chart the whole 24 hours' numbers, which a drag across the chart narrows](images/browser-performance-dark.webp#only-dark){ width="984" height="615" loading=lazy }

orders-etl's runs: three hung until the timeout, in red on the dashed line.
{ .muted }

- **The verdict and cards** say how long a typical run takes, how close the slow ones come to the timeout, and how that compares with the same length of time before.
- **Every run** is a dot by when it started and how long it took: grey warm, orange cold starts, red failed or timed out. **Drag across the chart** and the numbers under it cover only that stretch; **click a dot** to open that run's lines in Logs.
- **How long runs take**, cold starts against warm runs, the memory used against what it has, and a container whose memory climbs run after run (a leak), then the findings.

The time to read is picked with the [time picker](#time) and kept in the address. It reads each run's REPORT line from CloudWatch Logs, and the same length of time before, to compare.

### What it costs, and with other memory: the Cost tab { #cost }

The Cost tab shows what the function costs a month, each part's sum written out, and what another memory size would mean.
{ .gist }

![orders-etl's Cost tab in the dark theme: compute $2.39, logs $15.43 and log storage $0.74 a month, each with what was measured, the price and the sum; then With more or less memory, its runs using at most 182 of 1,024 MB, the slider at 256 MB: compute $0.60 to $2.39 a month, a typical run 4.81 s to 19.22 s, 1 in 100 up to 34.64 s, memory fits, and the aws lambda update-function-configuration command that sets 256 MB](images/browser-cost-light.webp#only-light){ width="984" height="615" loading=lazy }
![orders-etl's Cost tab in the dark theme: compute $2.39, logs $15.43 and log storage $0.74 a month, each with what was measured, the price and the sum; then With more or less memory, its runs using at most 182 of 1,024 MB, the slider at 256 MB: compute $0.60 to $2.39 a month, a typical run 4.81 s to 19.22 s, 1 in 100 up to 34.64 s, memory fits, and the aws lambda update-function-configuration command that sets 256 MB](images/browser-cost-dark.webp#only-dark){ width="984" height="615" loading=lazy }

orders-etl at 256 MB instead of 1,024: up to 75% less compute, if its runs don't slow down.
{ .muted }

Each part of the monthly estimate (requests, compute, logs, log storage) shows what CloudWatch measured, the price and the sum, so you can check it. The **memory slider** works out, in the page, what another size would cost a month and how long runs might take, and says whether the runs fit in it (red when a run used more). The command that sets it is ready to copy.

!!! tip "Worth knowing"
    Memory also sets the CPU: a full vCPU at 1,769 MB, in proportion below it. Code that waits on the network stays about as fast with less memory, and code that computes slows in proportion, so the cost and run times are a range between the two. Try a size, then check the Performance tab a day later.

### What's in its code: the Code tab { #code }

The Code tab shows what's in the function's deployment package in a read-only code editor: its files, each in colour, the AWS calls each line makes, what's worth changing under the line it's about, a search across them, and where a Python name is defined and used.
{ .gist }

![orders-etl's Code tab, searched for environ: on the left 2 lines in 1 file, each with the lines around it, and the two files too big to read named; on the right etl.py, its handler's file, in the editor with line numbers and fold arrows, environ marked wherever it appears, line 19 picked, a mark beside lines 17 and 22 for their AWS calls, and under line 22 a note that DynamoDB PutItem runs once per item where batch_writer() would send 25 at a time](images/browser-code-light.webp#only-light){ width="984" height="615" loading=lazy }
![orders-etl's Code tab, searched for environ: on the left 2 lines in 1 file, each with the lines around it, and the two files too big to read named; on the right etl.py, its handler's file, in the editor with line numbers and fold arrows, environ marked wherever it appears, line 19 picked, a mark beside lines 17 and 22 for their AWS calls, and under line 22 a note that DynamoDB PutItem runs once per item where batch_writer() would send 25 at a time](images/browser-code-dark.webp#only-dark){ width="984" height="615" loading=lazy }

orders-etl's code, searched for `environ`: the second line found is open in etl.py, its AWS calls marked.
{ .muted }

- **The cards and findings** say how big the package is, which file holds the handler, and what's wrong: a secrets file packed in it, a handler no file matches, size close to Lambda's limit, libraries the runtime already has.
- **The files** are a tree, the function's own folders open and the libraries packed with it folded. Type in the filter to find a file by name. A dot beside a file says a line in it is worth a look. A secrets file (`.env`, keys) is listed with a lock, and its text is never sent to the page.
- **The file** is in a code editor you can read but not change (Python, JavaScript, TypeScript, JSON and YAML in colour): fold a block with the arrow beside its line, **Ctrl F** to find in it, **Ctrl G** to go to a line, and **Wrap** for long lines. A click on a line number puts that line in the address, so you can send a link to it.
- **Marks beside the lines** of a Python function: a square for each AWS call (point at it for the operation), and under a line, what's worth changing there and why: errors dropped, an HTTP request with no timeout, a list call that reads only its first page, one request per item where a batch call would do. The line under the file counts them.
- **Search its code** lists every line of its own files that holds the text, like `grep -rn`, with the lines around it, and marks the text in the file. Tick `.*` to search with a regular expression.
- In a Python file, **Ctrl click a name** (Cmd click on a Mac), press **F12** on it, or type one in *Find a Python name*, to see where it's defined and every line that uses it. Esc closes the panel.

*Open in Code* on the Errors tab opens the failing line here. The file, line, search and name are in the address, so back, reload and bookmarks bring you back to the same view. *See it as a report* opens the `code` report as a notebook draws it.

#### The editor, full window { #code-editor }

**Open in editor**, or **Ctrl P** anywhere on the tab, shows the same files over the whole page, for reading more than one at a time.
{ .gist }

![orders-etl's code full window: on the left the lines worth a look in etl.py (S3 GetObject on line 17, DynamoDB PutItem and one request per item on line 22); etl.py and db.py open as tabs, etl.py on line 22 with its note under it, and db.py open beside it; a status line at the bottom with the cursor, 26 lines, read-only and 2 AWS calls](images/browser-code-editor-light.webp#only-light){ width="984" height="615" loading=lazy }
![orders-etl's code full window: on the left the lines worth a look in etl.py (S3 GetObject on line 17, DynamoDB PutItem and one request per item on line 22); etl.py and db.py open as tabs, etl.py on line 22 with its note under it, and db.py open beside it; a status line at the bottom with the cursor, 26 lines, read-only and 2 AWS calls](images/browser-code-editor-dark.webp#only-dark){ width="984" height="615" loading=lazy }

etl.py on line 22, with db.py beside it and the lines worth a look on the left.
{ .muted }

- **Go to** (Ctrl P) finds a file by part of its name: `pars` finds `parse.py`, `parse.py:12` opens it on line 12, and `:40` goes to line 40 of the file shown. Enter opens it; Ctrl Enter opens it beside.
- **Each file you open is a tab.** The split icon on a tab opens that file beside the first, to read a caller and what it calls together.
- **The rail on the left** switches between the files, the file's outline (its functions, classes and methods, a click on one going to its line) and its lines worth a look.
- **Esc** closes Go to, then a name's panel, then the editor. The editor and the file beside are in the address too (`editor=1`, `beside=`).

??? more "What it reads"

    `GET /api/lambda_functions/functions/<name>/code?file=`, `.../code/search?q=`, `.../code/symbol?symbol=` and `.../code/marks`. The deployment package is downloaded once from the short-lived link Lambda's GetFunction gives, as `code()` does, and kept, so opening another file, searching or marking reads nothing new from AWS. Nothing in it is run: Python names and the lines worth marking are found by reading the code with Python's `ast`, as `how_it_works()` does. The editor is [CodeMirror](https://codemirror.net), read-only, loaded only when a file is first shown, with each language's support loaded when a file in it is.

### Why it's failing: the Errors tab { #errors }

The Errors tab answers "what's breaking, since when, and where in the code" on one screen, and a drag across its chart narrows it to the hours you care about.
{ .gist }

![orders-etl's Errors tab in the browser: the time picker set to Last 24 hours, Nov 30 13:50 to now in UTC, then the verdict "8 events were lost, 2 causes are still failing and 1 stopped" with 52 of 1,745 calls failing, a chart of calls and failed calls an hour on their own scales with version 1's deploy marked as a dashed line, a lane of dots under it for each cause (KeyError, Timeout, ClientError), and the causes as a list, KeyError: 'customer_id' picked and opened beside it](images/browser-errors-light.webp#only-light){ width="984" height="615" loading=lazy }
![orders-etl's Errors tab in the browser: the time picker set to Last 24 hours, Nov 30 13:50 to now in UTC, then the verdict "8 events were lost, 2 causes are still failing and 1 stopped" with 52 of 1,745 calls failing, a chart of calls and failed calls an hour on their own scales with version 1's deploy marked as a dashed line, a lane of dots under it for each cause (KeyError, Timeout, ClientError), and the causes as a list, KeyError: 'customer_id' picked and opened beside it](images/browser-errors-dark.webp#only-dark){ width="984" height="615" loading=lazy }

orders-etl's Errors tab, its first cause open.
{ .muted }

Under the verdict, the chart shows calls and failed calls in each period, each on its own scale, with a dashed line where a version was published or the function changed. Under the chart, each cause has a lane with a dot in every period it logged a line, so you can see when one started, whether it lines up with a deploy, and which have stopped. **Drag across the chart** to pick a range: the causes count only their lines in it. *Show the whole window* puts it back. Nothing is read again.

The causes are listed still failing first, each with how many lines, the versions that logged it and whether it's new, still failing or stopped. Pick one, from the list, its lane or the panel's ‹ ›, and the panel beside it shows:

-   what it means and what to do, with commands to copy;
-   the line of the function's own code it fails at, with the lines around it (*Open in Code* opens the whole file on that line);
-   the runs that hit it, each run's lines a click away (*Open this run in Logs* opens it there, and *Find every run it failed in* searches the Logs tab for the cause).

Below them, what happened to the failed events (lost, kept in a dead-letter queue, with the caller) and the findings that aren't one cause's own. The [time picker](#time) picks the window, which the address keeps. *See it as a report* opens the `errors` report as a notebook draws it.

??? more "What it reads"

    `GET /api/lambda_functions/functions/<name>/errors?since=24h` (or `since=` and `until=` moments): the same reads as `errors()` (CloudWatch Logs' error lines, CloudWatch's numbers and what calls the function), plus the function's published versions for the deploys. The failing line comes from `.../source?file=&line=`, which reads the deployment package once, as `code()` does, and a run's lines from the Logs tab's read. The chart is drawn with [Recharts](https://recharts.org), loaded only when the tab opens.

## What's new after an upgrade { #whats-new }

After `pip install -U aws-analyzer`, the page says what the new version brought.
{ .gist }

Start `aws-analyzer serve` again after the upgrade and open its link: the gift button at the top right has a dot. It opens *What's new* in a tab, which says how many changes came since the version you had and lists them release by release, the ones new to you marked. Opening it takes the dot away; nothing pops up over what you came for.

The gift button opens the same page whenever you like. The notes come with the package, so nothing is fetched from the internet. The version you last saw is kept in your browser, so another browser, or one whose site data was cleared, doesn't know which version you had.

## Tabs, and light or dark { #tabs }

What you open stays open in a tab along the top, and the tabs come back when you reload the page.
{ .gist }

Opening something from Home adds a tab; moving inside a tab (a next step, another command) keeps to it, and ↗ New tab beside a result opens one more. A tab is named for what it shows (`orders-etl`, or `orders-etl · errors` for another of its commands); ✕ closes it, and Home and [Watch](#watch) are always there. Past twenty tabs, the oldest closes to make room.

Tabs narrow as you open more. The ones that still don't fit wait in the list at the end of the row, which says how many (*2 more*) and holds every open tab by service. Right-click a tab to duplicate it, close it or its neighbours, or fold its service's tabs into one label; click the label to open them again.

The top bar names the region the page reads. Point at it to see the region's place and whether uploads are on.

The palette button at the right of the top bar opens the Appearance menu, where every choice is a small picture of the page. Light, Dark and Match system set the page's colours, reports included; Match system follows your system. Below them, a tile per colour scheme, drawn in its own colours, picks the page's colours, each in light and dark: Terracotta (the guides' own), Graphite, Deep teal, Indigo night, Mono (greys, colour only for problems), Moss, Nordic steel, Plum, Lagoon, Rosewood and High contrast (pure white or black, every colour past WCAG AAA). The *Cloud mascot* switch under them [turns Nim off](#mascot). These choices are kept in your browser.

**The sidebar on the other side.** The button at the foot of the sidebar's icons moves it to the right edge of the page, and back to the left. « folds it down to its icons, which are grey but for the service you're in and the one you point at. Your browser remembers both.

### What moves, and how to stop it { #motion }

Nim, a small cloud with a magnifying glass, does each service's job while you wait: it dives into a bucket for files on
S3, wakes sleeping functions on Lambda, hops through a workflow on Step Functions and finds the way out of a subnet on
VPC. The scene plays for as long as that service is being read, then rests; point at it to see it again, or click it to
make it jump.
{ .gist }

In a suit, a tie and a navy AWS cap for work, Nim's weather says how things went before you read the words, at the top of a service's page and beside the sentence that
opens a function's, table's or API's own page. Click it there to cheer it up for a moment. At rest it blinks, glances about
or stretches now and then, and is still in between:

| Nim | What it means |
| --- | --- |
| Asleep in its nightcap | Nothing needs doing |
| A hard hat and gears | It's working on what you asked |
| A teary blue cloud, or a purple storm | There are warnings, or problems; a storm is also any error with no weather of its own |
| Sun and confetti | The function you invoked, or the question you asked, came out well |
| Fog and a question mark | Nothing matches your search, or the thing isn't there |
| A padlock | AWS said no: [the permission that's missing](#missing-permission), with the policy to add |
| A pulled plug | The page can't reach its server: check `aws-analyzer serve` is still running |
| Heavy eyes beside an hourglass | A read has gone on for more than 12 seconds, or AWS asked the page to slow down |
| An empty box and a moth | There's nothing here: an empty folder, no runs in the time you picked |

<span id="ask-nim"></span>**Ask it what the weather means.** Where there's something to act on, the sentence at the top of a page has questions
under it. Click one and Nim answers in a bubble, with the command to copy when there is one; click it again to put the
bubble away:

- **What do I do first?** The most urgent of the page's fixes, and how many are left after it.
- **Why is it failing?** On a Lambda function: the error behind most of its failures, the line it fails at and what to do. It reads the function's error logs from the last 7 days when you ask, not before.
- **Is it serious?** On a Lambda function: whether the events that failed are lost, kept in a queue or tried again.
- The other services have their own, in the table below.
- On an error: how to get a stopped server back, sign in again, or what to check when a name isn't found.

| On the page of | Nim can say |
| --- | --- |
| A Step Functions state machine | Which state its executions stop at and why, and whether they can be picked up from there (a *redrive*) or have to start over |
| An API Gateway API | Which route fails and how, and whether the work may have been done although the caller got an error |
| An SQS queue, SNS topic or EventBridge rule | Why messages failed, can't get in or aren't read, and whether anything is lost or something keeps it |
| A Glue job | What stops it, the script's line, and how long what it writes has been out of date |
| An ECS service | Why its tasks stop, and whether anything still runs for its users |
| A DynamoDB table | Whether throttling comes from its capacity or from one busy key, and what a throttled write needs from your code |
| A Bedrock knowledge base | Why some files aren't found, and whether its answers can come from files that changed or are gone |
| An S3 folder's Analytics | What its storage bill is for, and whether its old files can be moved to a cheaper class safely |
| An IAM role | Who can get in and how bad that is, what breaks if you close it, and whether an unused one can be deleted |
| An RDS or Aurora database | How soon a filling disk stops it, whether the fix interrupts anyone, and why an old version costs extra |
| A Redshift warehouse | Why queries wait, what an idle one costs, and whether it's safe to pause |
| A VPC | Why a function can't reach the internet and how many of its runs that hits, whether strangers can get in, and what the bill is for |
| An OpenSearch domain, collection or index | Why search misses some documents, and what an empty one costs |
| Athena | Why queries fail and whether you paid for them, why a table returns no rows, and how to spend less |
| SageMaker's tabs | What you can delete from a full disk, what stopping a notebook loses, and what a failed training job lost |
| CloudWatch Logs | Whether an error is still happening and where to look first, and what a retention would delete |

The answers are worked out from what the page read, with no AI model, so nothing you ask leaves your machine but the
reads of your own AWS account. A question that can't be answered isn't shown.

<span id="mascot"></span>**Rather not have a mascot?** Open the Appearance menu (the palette button at the top right) and turn off
*Cloud mascot*. Plain icons in the same colours say how things went, the services' scenes go, a wait shows a turning
ring, the agent gets a plain mark, and a replay moves a dot. Your browser remembers it; turn it back on in the same place.

Nim doesn't just vanish: a little house floats up, and it waves, walks in with its suitcase and shuts the door. Turn it
back on and it leaps out of the same door into confetti, then takes its place on the page. That's about four seconds
each way, and nothing waits for it: the switch works at once, you can click through the show, and a second click on the
switch cuts it short. With "reduce motion" on in your system, the change is instant.

**Replay an execution or a call.** On a Step Functions execution, **Replay** (on its own page, **Replay it**) opens its graph and walks Nim along the
path it took. It stays on each state for as long as that ran, stumbles when a try failed, waits out each back-off, and
cheers at the end or falls over where it stopped. On an API Gateway call, **Replay the call** sends Nim to the backend
and back; when API Gateway gave up first, the caller gets its 504 while a second Nim stays at the function, still at work. Long
stretches are shortened so any replay takes seconds, and the clock beside the slider shows the real time. Drag the
slider to stop at any moment.

**The dots on a map are its traffic.** On the VPC, API Gateway and messaging maps, dots go the way things go: more on a
busier wire, red ones bouncing off where they're refused, and a dead-letter queue's messages piled on its box. They go
for a few rounds, then rest; point at the map to see them again.

To stop all of it, turn on "reduce motion" in your system's accessibility settings: the page follows it, and the
scenes become still pictures, the maps carry no dots, and a replay goes from state to state without gliding.

## Run a command { #run }

Open a service under *Every command, by service*, then a command; fill in its form and press Run, or type the call as you would in a cell.
{ .gist }

Each command's page has its description (the same as `help('errors')`), a box per option with its default shown in grey, and the call those boxes make, as you'd write it in a notebook: `errors('orders-etl', since='7d')`. Copy puts it on the clipboard with `ui.` in front. Prefer typing? Edit the call itself and press Run: it takes the same values a cell does (strings, numbers, lists, `True`), and nothing else in it runs.

Values are read the way the notebook reads them: `7d`, `10MB`, `s3://bucket/prefix` and console links are fine as typed, and a number in a box whose default is a number becomes one (`1,000` too).

Once a report shows, the form folds into its call so the report starts higher: ⚙ Options opens the boxes again.

### Lists open by themselves, with a filter { #lists }

A list (Bedrock's inference profiles, S3's buckets, ...) needs nothing typed, so it runs as soon as you open it, with no Run to press.
{ .gist }

A filter box sits over the list in place of its `match=` option: type and the rows narrow as you type, `global claude`
keeping the rows that hold both words, and the line beside it says how many are left (`4 of 11`). Press `/` to jump to
it. What you typed stays in the address, so a reload or a bookmark keeps it, and the list isn't read again for it:
Run again on the status line reads it afresh. A link that carries `match=` (`inference_profiles('claude')`) opens the whole list with
`claude` already in the box.

Commands that write files or change something (`download`, `invoke`, `new_env`, `to_excel`, ...) aren't on the page: run those in the notebook, where you see the code before it runs. Neither are the notebook windows (`explore()`, `chat()`), which are widgets.

## Long reports, in parts { #parts }

A long report opens in parts: its answer on top, then one part at a time, picked from the list on its right.
{ .gist }

![The errors report for orders-etl in parts: the verdict, 8 events were lost, 2 causes are still failing and 1 stopped, and the cards across the top; under them, on the right, a list of 5 parts, When it failed, What happened to the failed events, Findings with 1 warning, Errors by cause (picked) and The newest error lines, and on the left the part picked: the causes, KeyError: 'customer_id' 8 times and Task timed out after 60.00 seconds 3 times, each with what it means and what to do](images/browser-parts-light.webp#only-light){ width="984" height="615" loading=lazy }
![The errors report for orders-etl in parts: the verdict, 8 events were lost, 2 causes are still failing and 1 stopped, and the cards across the top; under them, on the right, a list of 5 parts, When it failed, What happened to the failed events, Findings with 1 warning, Errors by cause (picked) and The newest error lines, and on the left the part picked: the causes, KeyError: 'customer_id' 8 times and Task timed out after 60.00 seconds 3 times, each with what it means and what to do](images/browser-parts-dark.webp#only-dark){ width="984" height="615" loading=lazy }

`errors('orders-etl')` in parts, on *Errors by cause*.
{ .muted }

The verdict and the cards stay on top, so the answer is always in view. Each table, chart or panel of the report is a part in the list, named by its title, with a count where it holds warnings; ↑ and ↓ move through it, and *Next part* under each part goes on to the next. The next steps sit under whichever part is open. A report of one or two parts is drawn as it is.

Rather scroll? *Show as one page* draws every report top to bottom, as in a notebook cell, and the page remembers it; *Show in parts* goes back.

## Long commands: progress, and Stop { #jobs }

A command runs in the background: the page shows how far it's got, Stop ends it, and it keeps going while you look at something else.
{ .gist }

![An S3 summary running in the browser: under its form, Running summary('s3://demo-lake/') for 6 s with a Stop button, and a progress line, Scanning, 1,000 objects, 6 s, 161 a second; in the top bar, 1 running, opened to list the same command with its progress and its own Stop](images/browser-jobs-light.webp#only-light){ width="984" height="615" loading=lazy }
![An S3 summary running in the browser: under its form, Running summary('s3://demo-lake/') for 6 s with a Stop button, and a progress line, Scanning, 1,000 objects, 6 s, 161 a second; in the top bar, 1 running, opened to list the same command with its progress and its own Stop](images/browser-jobs-dark.webp#only-dark){ width="984" height="615" loading=lazy }

A summary of a big bucket, a few seconds in, with the list of what's running opened from the top bar.
{ .muted }

The progress line is the notebook's: what it's reading, how many so far (of how many, when the command knows), the time, the rate, and the time left. ■ Stop ends the command at its next step: a long scan stops where it is, and the page says so; run it again, or ask for less (a narrower prefix, `limit=`). A report a command shows as it goes appears at once, before the command ends.

Move to another page, or reload, and the command goes on: *N running* in the top bar lists every command still running, with its progress and a Stop, and a click opens it where its report will be. Two commands for the same service run side by side.

## What's running now in Lambda { #live }

*Running now*, above Lambda's function list, shows which functions ran in the last 10 minutes and keeps it up to date while it's open.
{ .gist }

![Lambda's function list with Running now open above it: 2 functions ran in the last 10 minutes; report-api, 183 calls; orders-etl, 76 calls, 35 failed; each with a bar a minute, the failed part in red; under them, read just now, every 60 s, for up to 15 minutes, 27 CloudWatch metrics a read, about $0.02 an hour; then the list of functions](images/browser-live-light.webp#only-light){ width="984" height="615" loading=lazy }
![Lambda's function list with Running now open above it: 2 functions ran in the last 10 minutes; report-api, 183 calls; orders-etl, 76 calls, 35 failed; each with a bar a minute, the failed part in red; under them, read just now, every 60 s, for up to 15 minutes, 27 CloudWatch metrics a read, about $0.02 an hour; then the list of functions](images/browser-live-dark.webp#only-dark){ width="984" height="615" loading=lazy }

*Running now*: a line per function that ran, its calls a minute, the failed part in red.
{ .muted }

Each line is a function's calls, failed calls and most runs at once in the last 10 minutes, from CloudWatch, which publishes each minute a minute or two late. A name opens its page. It reads the region `aws-analyzer serve` runs in, so the button isn't there while you look at another one, and nothing is read until you press it. The server reads once a minute however many tabs are open, and stops after 15 minutes so a forgotten tab doesn't read CloudWatch all day: *Watch again* goes on, and Pause stops it sooner. The line under the list says what reading costs.

## SageMaker: what's billing, and what broke { #sagemaker }

One page for SageMaker, with a tab per question: three about the notebook you're on, five about the whole account.
{ .gist }

![The Running now tab: the verdict that 3 things nobody seems to use cost $588.38 a month; how many are running, what they cost an hour and a month; and a bar per notebook, endpoint and job by what it costs an hour, old-experiment picked with the command that stops it and its settings](images/browser-sagemaker-running-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Running now tab: the verdict that 3 things nobody seems to use cost $588.38 a month; how many are running, what they cost an hour and a month; and a bar per notebook, endpoint and job by what it costs an hour, old-experiment picked with the command that stops it and its settings](images/browser-sagemaker-running-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

*Running now* on demo data: what costs most is the longest bar, and amber looks forgotten.
{ .muted }

- **This machine** watches the notebook live ([below](#machine)). **Disk** draws what fills it; click a folder to look inside.
- **Environments** puts each kernel beside the Python environment it starts, and says which ones go when the notebook stops.
- **Running now** lists everything billed by the hour, and the stopped notebooks whose disks still cost money.
- **Endpoints** shows requests a day, and which endpoint nobody calls.
- **Who got in** has a line per person: when they opened a notebook, and who was refused.

### Why a training job failed { #training-job }

*Training jobs* gives each failure its cause. Open one for the line of your script that broke, what to change, and its log.

![The page of the training job bert-finetune-0516: the verdict that the GPU ran out of memory 13 minutes into training; a bar of its phases, starting, downloading, training and failed; the traceback with finetune.py and line 88 marked; and what to change, first to lower the batch size](images/browser-sagemaker-job-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The page of the training job bert-finetune-0516: the verdict that the GPU ran out of memory 13 minutes into training; a bar of its phases, starting, downloading, training and failed; the traceback with finetune.py and line 88 marked; and what to change, first to lower the batch size](images/browser-sagemaker-job-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

A job that ran out of GPU memory: what it went through, where it broke, and what to try.
{ .muted }

*Pipelines* draws a run as its steps, the failed one in red, and links to the training job behind it. It has the command that carries on from the failed step.

![The Pipelines tab: the verdict that churn-pipeline failed twice in a row at TrainModel; the three pipelines with their last runs as squares; the run drawn as a graph of steps, TrainModel red and the four after it never run; and beside it the error, a link to its log and the retry command](images/browser-sagemaker-pipelines-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Pipelines tab: the verdict that churn-pipeline failed twice in a row at TrainModel; the three pipelines with their last runs as squares; the run drawn as a graph of steps, TrainModel red and the four after it never run; and beside it the error, a link to its log and the retry command](images/browser-sagemaker-pipelines-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

`churn-pipeline` stopped at `TrainModel`, so four steps never ran.
{ .muted }

!!! tip "Worth knowing"
    Nothing here is stopped or deleted for you. Each fix is a command to copy.

??? more "What it reads"
    Only what [SageMaker's permissions](sagemaker_env.md#permissions) list. *Who got in* comes from CloudTrail, which keeps 90 days. Costs are estimates from us-east-1 list prices.

## This machine, live { #machine }

On SageMaker, *This machine* watches the notebook the page runs on, so you see what's slow, full or forgotten while it happens.
{ .gist }

![This machine, the first tab of SageMaker's page: the verdict that the disk is 88% full and the GPU paid $1.52 an hour for is idle, with Free 6.3 GB and See the cheaper instance; a strip of CPU, memory, GPU, disk, three kernels and the cost so far; the last 10 minutes as a chart; and beside it what fills the disk](images/browser-machine-light.webp#only-light){ width="1280" height="800" loading=lazy }
![This machine, the first tab of SageMaker's page: the verdict that the disk is 88% full and the GPU paid $1.52 an hour for is idle, with Free 6.3 GB and See the cheaper instance; a strip of CPU, memory, GPU, disk, three kernels and the cost so far; the last 10 minutes as a chart; and beside it what fills the disk](images/browser-machine-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

*This machine* on demo data: a Studio space with a nearly full disk, an idle GPU and a kernel nobody has touched in three hours.
{ .muted }

It's the first tab of SageMaker's page. The verdict says what to deal with first, and its buttons take you to the part of the page that does it. The strip and the chart move with every reading, every 5 seconds; the chart starts full, because `serve` reads the machine from the moment it starts on SageMaker and keeps the last 10 minutes.

*What's running* lists the processes holding the most memory. A kernel shows the notebook it runs and what it's doing: running a cell and for how long, idle, or idle for over an hour while holding 500 MB or more, which is a kernel you can shut down. Point at its line for `kill <pid>` to copy. Beside the fixes, *What fills the disk* is one bar of its biggest folders, and *Safe to clear* gives the command for each cache and the trash, with what clearing them all frees.

??? more "How it's read"

    - **CPU and processes**: two readings of `/proc`, five seconds apart. A process's share is of one vCPU, as `top` shows it.
    - **Which notebook a kernel runs**: the notebook's own Jupyter server, asked for its sessions with the token in its runtime file. If it can't be asked, the line under the table says why and the rest still shows.
    - **Disk, cost and settings**: read once when the page opens, again with *Read again*.
    - Pause stops following the readings. Nothing on the page stops a kernel or deletes a file: the commands are there to copy.

## Next steps, with a click { #next }

A report's Next steps each get a ▶ Run button: it runs the step here and fills in the form it opens.
{ .gist }

A call inside a finding or a note works the same way: click it to run it here. An AWS CLI command, or a call to something the page doesn't offer, copies with a click instead, ready for a terminal or a notebook cell. Copy beside a step does the same.

![The end of the errors report in the browser: the Next box with three steps, logs('orders-etl', request_id='c0ffee00-...'), performance('orders-etl') and function_info('orders-etl'), each with a ▶ Run button, a Copy button and what it shows, under the Errors by cause part, with the list of parts on the right](images/browser-next-light.webp#only-light){ width="984" height="615" loading=lazy }
![The end of the errors report in the browser: the Next box with three steps, logs('orders-etl', request_id='c0ffee00-...'), performance('orders-etl') and function_info('orders-etl'), each with a ▶ Run button, a Copy button and what it shows, under the Errors by cause part, with the list of parts on the right](images/browser-next-dark.webp#only-dark){ width="984" height="615" loading=lazy }

The errors report's next steps. ▶ Run beside the first opens the run behind the newest error.
{ .muted }

Back and forward go between the reports you've opened, and show each again without asking AWS; ↻ Run again reads it afresh.

## Jump anywhere with Ctrl K { #find }

Ctrl K (⌘K on a Mac) finds a name already read, or any command of any service, without asking AWS.
{ .gist }

![Ctrl K open over a function's page: orders typed, and the functions whose names hold it, orders-etl first, each with its service's icon](images/browser-find-light.webp#only-light){ width="984" height="615" loading=lazy }
![Ctrl K open over a function's page: orders typed, and the functions whose names hold it, orders-etl first, each with its service's icon](images/browser-find-dark.webp#only-dark){ width="984" height="615" loading=lazy }

Ctrl K with *orders* typed: the functions whose names were read earlier.
{ .muted }

## Browse S3 { #s3 }

S3 opens on your buckets, with no menu beside them: click into folders, search them, look inside a file, and download what you pick. *Analytics*, beside *Files*, looks at the whole folder at once.
{ .gist }

![S3's browser in the page: one line at the top with Up, the path All buckets / demo-lake / curated / orders with Refresh at its end, Files and Analytics, Upload and a menu; under it a search box with Filters inside it, and the folder's counts, 4 files and 282.4 KB; the list holds four Parquet files, each with a table icon, part-00000.parquet picked; beside it the file, 70.6 KB, changed 20 days ago, with ‹ › ✕, then the Preview, Details, Versions and Share link tabs with Read again and Download, and its preview read in the page: the first 100 of 5,000 rows, 4 columns, 5 row groups, order_id, user, total and status](images/browser-s3-light.webp#only-light){ width="984" height="615" loading=lazy }
![S3's browser in the page: one line at the top with Up, the path All buckets / demo-lake / curated / orders with Refresh at its end, Files and Analytics, Upload and a menu; under it a search box with Filters inside it, and the folder's counts, 4 files and 282.4 KB; the list holds four Parquet files, each with a table icon, part-00000.parquet picked; beside it the file, 70.6 KB, changed 20 days ago, with ‹ › ✕, then the Preview, Details, Versions and Share link tabs with Read again and Download, and its preview read in the page: the first 100 of 5,000 rows, 4 columns, 5 row groups, order_id, user, total and status](images/browser-s3-dark.webp#only-dark){ width="984" height="615" loading=lazy }

A Parquet file's first rows, read by the page a range at a time.
{ .muted }

Each line's icon says what kind of file it is (a table, a model, an archive, a picture, ...), in that kind's colour, so a folder of mixed files reads at a glance.

The path at the top goes back up a click at a time. Click its empty end and it becomes a box: paste an `s3://` path, a bucket's name, a console link or an object URL to go there, and a file's path opens its folder with the file beside it. Beside the path, *Files* and *Analytics* switch between the folder's list and what it adds up to, and the ⋯ menu has *Download .zip*, *Bucket health and plans* (the bucket's own page), *Why 403?* and the AWS console. Every folder and file has its own address, so back, forward, bookmarks and tabs work.

### Search a folder { #s3-search }

One box takes the whole search: words, file types, sizes, dates, storage classes and regular expressions, and *Filters* writes them for you.
{ .gist }

Type words and each must be in the name; the best matches come first with the matching part marked. Add terms to narrow it, in any order:

| Type | Finds |
| --- | --- |
| `report` `"q3 report"` | names holding the word, or the exact phrase |
| `-tmp` | leaves out what any term finds (`-in:tmp/`, `-.log`) |
| `part-0*` | the whole name fits the pattern (`*`, `?`, `[ab]`) |
| `/^part-\d{4}/` | the name matches the regular expression (any case) |
| `.csv` `ext:parquet` | that type of file (`.csv` also finds `.csv.gz`; two types find either) |
| `>100MB` `<=1KB` | files larger or smaller than that |
| `newer:7d` `older:30d` | changed in the last 7 days, or longer ago than 30 (`h`, `d`, `w`, `mo`, `y`) |
| `after:2026-01-01` `before:2026-06-01` | changed on or after a day, or before it |
| `class:glacier` `is:archived` | stored in that storage class, or archived until restored |
| `is:file` `is:folder` | only files, or only folders |
| `in:2026/` | the file's folder holds that text |

Each term other than plain words shows as a chip under the box, in words ("larger than 100 MB", "changed in the last 7 days"); its ✕ takes it out. A term it can't read, such as a broken regular expression, shows in amber with what's wrong and finds everything, so the rest still works. *Filters* opens the same choices as buttons (Show, Type with each type's count, Size, Changed, Storage) and the list of terms above; a click writes the term into the box, which stays the one record of the search, so it can be edited, bookmarked or copied.

??? more "How a big folder is listed"
    The first 1,000 names show at once, and the rest of the folder comes in the background, up to 50,000 (*List more* goes on). The server lists it on 16 threads at once, each taking a part of the names (S3 lists names in order, so the part from `m` on can be read while another thread reads up to it), and reads the pages in worker processes beside it, so a machine's other processors share the reading: about three times as many names a second as threads alone. `AWS_ANALYZER_LISTING_PROCESSES` sets how many (one fewer than the processors by default, at most 8; `off` for none). Sorting and filtering then ask AWS for nothing.

A search looks in this folder first. Once you type, a switch under the box picks where:

- **This folder** (the default) filters what's listed, and also asks S3 for names starting with the word you typed, so a name past what's listed still turns up.
- **And subfolders** reads every name below the folder on the server, in parallel, and sends the matches as it finds them, each with its folder.
- **Whole bucket** does the same from the top of the bucket.

When nothing in the folder matches, the empty list offers *Search the subfolders too*. While a wide search runs, the line above the list says how many names it has checked, with Stop; when it ends it says where it looked and how many names it read. It stops at 5,000 matches or a million names, and says so.

??? more "What a wide search costs"
    It's ListObjectsV2 calls, a thousand names each, about $0.005 per thousand calls: a million names cost about half a cent. The parallel threads make a few more calls than one thread would (some parts turn out to be empty), still a fraction of a cent. Nothing reads a file.

![Everything in demo-lake and its subfolders, searched for .csv newer:1y: the box with Filters 2 inside it and 13 matches in demo-lake beside it, under it the chips With subfolders, .csv files and changed in the last year, each with an x; the list at the page's full width, sorted by Changed, newest first: reports/daily.csv minutes ago, then reports/monthly/2025-12.csv and curated/customers.csv a month ago, and the older monthly reports, each with its folder dimmed before its name, its size, how long ago it changed and its storage class](images/browser-s3-search-light.webp#only-light){ width="984" height="615" loading=lazy }
![Everything in demo-lake and its subfolders, searched for .csv newer:1y: the box with Filters 2 inside it and 13 matches in demo-lake beside it, under it the chips With subfolders, .csv files and changed in the last year, each with an x; the list at the page's full width, sorted by Changed, newest first: reports/daily.csv minutes ago, then reports/monthly/2025-12.csv and curated/customers.csv a month ago, and the older monthly reports, each with its folder dimmed before its name, its size, how long ago it changed and its storage class](images/browser-s3-search-dark.webp#only-dark){ width="984" height="615" loading=lazy }

*With subfolders*, in *Filters*, lists everything below the folder, each name after its folder; here `.csv newer:1y` keeps the .csv files changed in the last year, newest first.
{ .muted }

A name too long for its line shows whole while it's pointed at. ↑ ↓ move through the list, and Enter opens a line.

### Look inside a file { #s3-preview }

Picking a file previews it beside the list, drawn by the page from the file's first bytes. A table shows its first rows (CSV, TSV, JSON Lines, gzipped or not), and a Parquet file its first 100 rows, reading only the parts of the file they're in. JSON is a tree to fold, text and logs show as they are, and pictures, sound, video and PDFs are shown by the browser.

The line above a preview says how much it read, at most the first 256 KB, beside *Copy*, which copies the whole file as text (up to 8 MB), and *Full screen*, which lays the preview over the page until Esc. JSON has *Expand all* and *Collapse all*, and *Formatted* shows it as indented text. Long values wrap rather than scroll the page sideways. A Word file (.docx) is laid out as pages, headers, tables and pictures in place, the way the browser shows a PDF, scaled to fit the panel. A file the page can't draw (an old .doc, PowerPoint, Excel, Avro, NumPy) says so, with a download.

*Details* leads with four tiles: the file's size, its storage class, what it costs a month to keep (an estimate) and its encryption. *Worth doing* lists what to change, each with the command that does it, to copy: a small file billed at its class's 128 KB minimum, an archived file that needs a restore, a content type browsers won't open, a bucket without versioning. *Use it* has the Python that reads the file into a notebook, the AWS CLI line that downloads it, a share link and its page in the AWS console. Below come where it is, what it is, how S3 keeps it and how it's protected, in plain words, a timeline when a restore, lock or lifecycle deletion is coming, and its metadata and tags. ‹ › step through the files, and a file in Glacier says it needs a restore rather than being read.

### Open a file in its own tab { #s3-file-tab }

Right-click a file and pick *Open in new tab*: the tab shows only that file, across the whole page.
{ .gist }

It has the same *Preview*, *Details*, *Versions* and *Share link* as the panel beside the list, and the folders above the name lead back. Open as many files as you like and switch between them along the top. Each file's page has its own address, so a reload or a bookmark comes back to it.

*Open in new browser tab* opens the same page in a tab of your web browser. The menu also copies the S3 path and downloads the file; a folder's or bucket's menu opens it in a tab. With a file open beside the list, the arrow button beside ‹ › opens it in its own tab.

### Where the space goes, and what changed { #s3-folder }

The files have the page's full width until you pick one. *Info*, above the list, opens the folder's panel beside them: where its space goes, what changed since your last visit, and when its files last changed.

![demo-lake and its subfolders, with Info on and two lines picked, archive/ and curated/: the list's header row turns into the picks' bar: 2 lines picked, 8 files, 870 KB, as demo-lake.zip, with Download .zip and Clear; beside the list the bucket's panel, Where the space goes, by folder: a treemap in which logs/ takes 2.4 MB, 62%, archive/ 15%, raw/ 13% and curated/ 7%; then Since your last visit and When its files changed](images/browser-s3-folder-light.webp#only-light){ width="984" height="615" loading=lazy }
![demo-lake and its subfolders, with Info on and two lines picked, archive/ and curated/: the list's header row turns into the picks' bar: 2 lines picked, 8 files, 870 KB, as demo-lake.zip, with Download .zip and Clear; beside the list the bucket's panel, Where the space goes, by folder: a treemap in which logs/ takes 2.4 MB, 62%, archive/ 15%, raw/ 13% and curated/ 7%; then Since your last visit and When its files changed](images/browser-s3-folder-dark.webp#only-dark){ width="984" height="615" loading=lazy }

The whole bucket, two folders picked for a download.
{ .muted }

The treemap shows each subfolder's share once *With subfolders* lists everything below; one level only shows its file types. A tile opens its folder. Your browser keeps each file's size and date from your last visit to a folder (the last 20 folders). The next visit says what's new, gone or changed, and puts a ● on the new lines.

### Analytics of a folder or a bucket { #s3-analytics }

*Analytics* adds up every file below the folder you're in, and says what takes the space, what it costs and what to do about it.
{ .gist }

![S3's Analytics of acme-warehouse, Space and cost: 5.0 TB in 446 files, about $62.27 a month, with buttons for the biggest files and for trying the rule; a strip of numbers, 1.6 TB in Standard unchanged for 90 days or more in amber; then a map of every folder two levels down, each tile coloured by how long ago its files changed, archive/ the largest](images/browser-s3-analytics-light.webp#only-light){ width="984" height="769" loading=lazy }
![S3's Analytics of acme-warehouse, Space and cost: 5.0 TB in 446 files, about $62.27 a month, with buttons for the biggest files and for trying the rule; a strip of numbers, 1.6 TB in Standard unchanged for 90 days or more in amber; then a map of every folder two levels down, each tile coloured by how long ago its files changed, archive/ the largest](images/browser-s3-analytics-dark.webp#only-dark){ width="984" height="769" loading=lazy }

A tile is a folder: point at it to see what's in it, click it to go inside. Colour the map by age, storage class or file type, and size it by bytes, cost or number of files. The path and Up stay in Analytics.
{ .muted }

#### Find the big old files { #s3-files }

*Biggest and newest* puts every file in a box by its size and its age, so what's big and forgotten gathers in the top right.
{ .gist }

![Biggest and newest: 10 files hold half of the 5.0 TB; every file by size and age as a grid, the big and old boxes lit; under it the 63 largest files over 100 MB unchanged for 3 months, with their size, age and storage class](images/browser-s3-analytics-files-light.webp#only-light){ width="984" height="769" loading=lazy }
![Biggest and newest: 10 files hold half of the 5.0 TB; every file by size and age as a grid, the big and old boxes lit; under it the 63 largest files over 100 MB unchanged for 3 months, with their size, age and storage class](images/browser-s3-analytics-files-dark.webp#only-dark){ width="984" height="769" loading=lazy }

Click a box, or *Largest*, *Newest*, *Oldest* and *Big and old*, to list its files.
{ .muted }

#### Clear copies { #s3-duplicates }

*Duplicates* finds files stored twice, shows which folder repeats which, and writes the script that deletes the copies you tick.
{ .gist }

![Duplicates: 237.4 GB is stored more than once; ribbons join orders/ to its copies in backup/, exports/ and scratch/; under them each file stored more than once with a box per copy, and a bar saying 2 copies ticked, 32.0 GB, $0.74 a month, with Write the script](images/browser-s3-analytics-duplicates-light.webp#only-light){ width="984" height="769" loading=lazy }
![Duplicates: 237.4 GB is stored more than once; ribbons join orders/ to its copies in backup/, exports/ and scratch/; under them each file stored more than once with a box per copy, and a bar saying 2 copies ticked, 32.0 GB, $0.74 a month, with Write the script](images/browser-s3-analytics-duplicates-dark.webp#only-dark){ width="984" height="769" loading=lazy }

It goes by S3's own checksums and reads no file. Two copies uploaded in different ways can have different checksums: *Read them to be sure* compares their contents, up to 10 GB. *Keep this one* changes which copy stays. The page never deletes anything: the script is for you to run, and it checks the kept file is still there first.
{ .muted }

#### Clear old versions { #s3-versions }

*Old versions* shows what replaced and deleted files still cost, and what a rule would free.
{ .gist }

![Old versions: 550.6 GB, 10% of what's stored, mostly files somebody already deleted; a sentence to edit, delete old versions 30 days after they're replaced but always keep the newest 3, frees 68.2 GB; then each file's versions as dots through time, with a line to drag](images/browser-s3-analytics-versions-light.webp#only-light){ width="984" height="769" loading=lazy }
![Old versions: 550.6 GB, 10% of what's stored, mostly files somebody already deleted; a sentence to edit, delete old versions 30 days after they're replaced but always keep the newest 3, frees 68.2 GB; then each file's versions as dots through time, with a line to drag](images/browser-s3-analytics-versions-dark.webp#only-dark){ width="984" height="769" loading=lazy }

Drag the line, or type the days and how many to keep: the dots that would go turn hollow, and the command under them follows.
{ .muted }

#### Try a lifecycle rule { #s3-rule }

*Try a rule* says what moving or deleting old files would save, as you change it.
{ .gist }

![Try a rule: move files to Glacier Instant once they're 60 days old saves $31.93 a month; bars of the files by age, the ones that move in green right of a handle to drag; every other storage class with what it would save, what it costs once and how fast files read back; and the year ahead, $383.10 saved](images/browser-s3-analytics-rule-light.webp#only-light){ width="984" height="769" loading=lazy }
![Try a rule: move files to Glacier Instant once they're 60 days old saves $31.93 a month; bars of the files by age, the ones that move in green right of a handle to drag; every other storage class with what it would save, what it costs once and how fast files read back; and the year ahead, $383.10 saved](images/browser-s3-analytics-rule-dark.webp#only-dark){ width="984" height="769" loading=lazy }

It opens on the rule that saves the most. The copied command keeps the bucket's other rules, since S3 replaces them all at once.
{ .muted }

#### Check a backup { #s3-compare }

*Compare* puts two folders side by side, says which files are missing or changed, and gives the command that brings them in line.
{ .gist }

![Compare: 7 files differ between orders and backup/orders; a bar on each side per subfolder, the same, changed or only on this side; under it the files that aren't the same, each with its size and age on both sides](images/browser-s3-analytics-compare-light.webp#only-light){ width="984" height="769" loading=lazy }
![Compare: 7 files differ between orders and backup/orders; a bar on each side per subfolder, the same, changed or only on this side; under it the files that aren't the same, each with its size and age on both sides](images/browser-s3-analytics-compare-dark.webp#only-dark){ width="984" height="769" loading=lazy }

It suggests folders to compare with: a backup beside this one, or the same path in another bucket. The `aws s3 sync` commands come with `--dryrun`, and say when they'd write over a newer file.
{ .muted }

#### Check files before a job reads them { #s3-inside }

*Inside the files* looks into the first 200 and finds the ones that would trip up a job: broken, empty, not what their name says, a scanned PDF, other columns than the rest.
{ .gist }

![Inside the files of samples/: 6 files would trip up a job that reads this folder; a square per file by kind, coloured by what's wrong, the one picked described beside them; under it the columns that don't line up, a line per set of columns](images/browser-s3-analytics-inside-light.webp#only-light){ width="984" height="830" loading=lazy }
![Inside the files of samples/: 6 files would trip up a job that reads this folder; a square per file by kind, coloured by what's wrong, the one picked described beside them; under it the columns that don't line up, a line per set of columns](images/browser-s3-analytics-inside-dark.webp#only-dark){ width="984" height="830" loading=lazy }

It reads parts of files, so it waits for a click. Click a square for what's in that file.
{ .muted }

With no bucket open, Analytics is a map of every bucket and [what needs attention](#attention) in them.

??? more "What it reads, and what it costs"
    Every tab but *Inside the files* reads names, sizes, dates and checksums (`s3:ListBucket`; `s3:ListBucketVersions` for old versions; `s3:GetLifecycleConfiguration` for the rules there already), never a file's contents: a thousand names a request, about $0.005 per thousand requests. Each stops at a limit and says so; *Read every file* goes on, and *Stop* keeps what it had counted. The map of every bucket uses CloudWatch's daily sizes. A result stays until you press *Read again* or reload the page. Prices are list prices for storage only.

### Download { #s3-download }

Tick the lines to download (the box at the top picks every line shown). While lines are ticked, the list's header row says how many files and bytes they hold. One file downloads as itself; more, or a folder, as one .zip. The server builds the .zip as it's downloaded, up to 5,000 files and 5 GB, and says so before starting when the picks are more. The download button beside a file's tabs saves that file. To take the folder you're in, or the whole bucket, click **Download .zip** at the top of its panel: it counts what's below it first, then downloads it, or says why it can't.

??? more "What it reads, and how it stays safe"

    Opening a folder is one `ListObjectsV2` request per 1,000 names (`s3:ListBucket`); the list of buckets is `ListBuckets` (`s3:ListAllMyBuckets`). Previews and downloads read the file (`s3:GetObject`), a range of it for a preview. Browsing writes nothing to S3, and nothing is saved on the machine running the server: a download goes straight to your browser.

    What's in a bucket is untrusted, so the page never runs it: a file is sent with a type chosen from its name, never the one S3 holds, only pictures, sound, video and PDFs are shown in place, and every file but a PDF comes with a sandboxing Content-Security-Policy, so an SVG or HTML file opened from its address runs nothing.

    A script can ask the same, with the page's token in the `X-AWS-Analyzer-Token` header: `GET /api/s3/folder?uri=s3://bucket/prefix/` (one page; `token=` the next, `deep=true` everything below), `GET /api/s3/open?path=...`, `GET /api/s3/lookup?uri=...&text=...`, `GET /api/s3/object?uri=...` (a `Range` header for part of it, `download=1` to save it), `POST /api/s3/zip-plan` (`{"uris": [...]}`) and `POST /api/s3/zip` (a form: `token`, `uri` once per pick, `name`).

### Upload files { #s3-upload }

Drop files, folders or a zip on the page and see exactly how they'll look in S3 before anything is sent.
{ .gist }

It's off until you ask for it, because the page only reads your account otherwise. Start the server with:

```bash
aws-analyzer serve --allow-uploads
```

![Uploading to S3 in the page: export.zip opened to its files beside the list, with Unpack it and Keep it zipped; Goes to says the bucket exists; under How it will be laid out, notes.md's name is taken, with Keep both, Replace and Skip; and the button reads Upload 3 files](images/browser-s3-upload-light.webp#only-light){ width="984" height="615" loading=lazy }
![Uploading to S3 in the page: export.zip opened to its files beside the list, with Unpack it and Keep it zipped; Goes to says the bucket exists; under How it will be laid out, notes.md's name is taken, with Keep both, Replace and Skip; and the button reads Upload 3 files](images/browser-s3-upload-dark.webp#only-dark){ width="984" height="615" loading=lazy }

-   **Add them.** **Upload** at the top, or drop them anywhere on the page, or on a folder in the list to put them in it. Ctrl+V pastes a picture you copied.
-   **Pick where.** The box says as you type whether the folder exists, will be created, or looks like a typo of one that's there.
-   **Check the layout.** Every file is in a tree, marked New, Name taken or Already there. Untick what shouldn't go.
-   **Read what will happen.** Which Lambda functions the files set off, whether anything is replaced for good, and what they cost a month to keep.

A taken name keeps both files unless you pick Replace. If someone adds a file with that name while you're looking, S3 refuses yours rather than replace theirs.

While files go, a card at the bottom right shows how far they are, with **Pause** and **Stop**. You can move around the app meanwhile, but closing or reloading the tab stops it.

??? more "Zips, files left out, and limits"

    A `.zip`, `.tar`, `.tar.gz` or `.tgz` is opened in your browser, up to 10,000 files and 50 GB unpacked (2 GB for a `.tar.gz`). One with a password, or any other kind, goes as one file. Paths that point outside the archive are left out.

    Files that often hold passwords (`.env`, `credentials`, `*.pem`, SSH keys) and system files (`.DS_Store`, `__MACOSX/`) start unticked. Tick one to send it.

    Files go through the server in pieces of 8 MB, straight on to S3, and S3 checks each one's MD5. A piece lost on the way is sent again. One file can be up to about 78 GB; use `aws s3 cp` past that.

### Copy files to another place { #s3-copy }

Copy files and whole folders to another folder or bucket, with the same check before anything is written.
{ .gist }

Tick lines and pick **Copy to…**, drag them onto a folder, or use Ctrl+C, open the other folder, and Ctrl+V. The bytes stay inside AWS and the originals stay where they are. It's on with the same `--allow-uploads`.

Files keep their storage class, tags and metadata. A file archived in Glacier has to be restored before it can be copied. There's no move and no delete.

### Checked before it starts { #permission-check }

Whatever the page is about to do in your account, it first asks AWS whether all of it is allowed, so a missing permission stops it before it begins rather than half way.
{ .gist }

A copy of a folder can need several permissions: reading the files, writing them, their tags, the bucket's KMS key. AWS only refuses the one that's missing when it gets there, which leaves some files copied and the rest not. So the page lists every permission the job needs and says one of three things:

-   **You have them.** One line, which opens to the list.
-   **Some are missing.** The button is off. You see which ones, why, and the IAM policy that adds them, with **Copy policy** and **Copy a message for your admin**. **Check again** asks once they're added.
-   **It can't tell.** Your role may not be allowed to ask, or a rule depends on something only AWS sees. It says so, and you can start.

The check can be wrong, so **Try anyway** starts a job it stopped. If AWS then refuses a file, the card at the bottom right says how many went and which didn't.

Some jobs are started by you and carried out by a role. You may be allowed to start a sync while the knowledge base's role can't read the bucket: it would start, then fail. So both are checked, each with its own list and its own policy:

| Job | What's checked about you | What's checked about the role that does it |
|---|---|---|
| An S3 [upload or copy](#s3-upload) | Reading, writing, tags and the KMS key, on the real files | |
| *Invoke* a Lambda function | `lambda:InvokeFunction` on the function, or the alias or version you pick | |
| [*Start*](#start) an execution | `states:StartExecution` | Each call its states make: functions, tables, topics, queues |
| [*Sync now*](#kb-syncs) | `bedrock:StartIngestionJob` | Reading the files, calling the embedding model, writing to the vector store |
| A signed [*Test*](#api-why) call | `execute-api:Invoke` on the route, with the API's own policy | |

A state machine may never reach some of its states: they come after a choice, or only when something fails. A permission missing there is a warning, and you can still start.

??? more "How it knows, and what it can't see"

    Nothing is tried. IAM's policy simulator (`iam:SimulatePrincipalPolicy`) works out the answer from your policies, your permissions boundary and your organization's policies, for a few of the real files: one for each folder and kind of file, 8 at most. The bucket's own policy and the KMS key's are read beside it, since the simulator leaves them out.

    Lambda is asked in its own way: a *dry run*, which checks you against every policy and doesn't run the function.

    When only the tag permissions are missing, it looks at the first 200 files for tags, since a copy without tags doesn't need them.

    Except for Lambda's dry run, it can't see a policy put on your session when you signed in, or one on your network's VPC endpoint. Those can still refuse. For a role, it doesn't read the policies on what it reaches (a bucket's, a queue's), a function whose name is only known as the execution runs, or a state that borrows another role.

### Share a file { #s3-share }

A file's *Share link* tab makes a link anyone can open, and says how long it really works.
{ .gist }

A link can't outlive the credentials that signed it. A role's, SSO's or a notebook's credentials last 1 to 12 hours, so a link asked for 7 days may work for 47 minutes, and nothing in AWS says so. The tab works it out: it stops the link a minute before the credentials end, says *This link works for 47 minutes, not 7 days*, gives the time it stops, and marks each length (15 min, 1 hour, 12 hours, 7 days) with what it would really get. A sent link can't be taken back; for a longer one, it gives the `aws s3 presign` line to run with a profile that has an IAM user's key. Signing happens in the server, with no request to S3.

## A bucket's page { #bucket }

A bucket's page gathers what's worth knowing about it, and plans for what you might do to it, each as a command to copy: the page never changes the bucket.
{ .gist }

Open a bucket from the search on Home, or with *Bucket* beside the path in Browse. **Health** is `bucket_info()`'s report: public access, the policy in words, encryption, size and cost. **Deleted files** is `deleted()`'s, the files a delete marker hides and the call that brings one back, and **Unfinished uploads** is `uploads()`'s, the parts S3 bills that no listing shows.

### Archive restore { #bucket-restore }

**Archive restore** prices getting a folder's archived files back (Glacier Flexible Retrieval and Deep Archive). Type a folder and how many days the readable copy should last; each speed shows its full price (the retrieval, the requests and the copy kept in Standard) and its wait, the cheapest picked first. Deep Archive has no Expedited, and says so. *Run this* shows the `aws s3api restore-object` line for one file, and *Save the script* saves a line for every archived file. Below, the first 100 files say whether they're still archived, restoring, or readable until when.

### Empty plan { #bucket-empty }

**Empty plan** says how to empty a bucket so it can be deleted. A versioned bucket can't be emptied with `aws s3 rm --recursive`, which only adds delete markers. Up to 100,000 files and versions (CloudWatch's daily count), it suggests deleting everything now, with the Python that does it; above that, a lifecycle rule that lets S3 do it over a few days, with the command and the rule as JSON. *Before you run it* says what would stop it or what it would cost you: a CloudTrail trail still writing there, Object Lock, the lifecycle rules the new one replaces, replication, and that a deleted bucket's name is free for anyone.

??? more "What it reads"

    Archive restore lists the folder (`ListObjectsV2`, at most 20,000 files) and reads the first 100 archived files' headers (`HeadObject`). Empty plan reads the bucket's settings, CloudWatch's daily numbers, one page of `ListMultipartUploads` and CloudTrail's trails (`cloudtrail:DescribeTrails`). Prices are us-east-1 list prices.

## Why 403? { #why403 }

*Why 403?* finds why S3 says Access Denied, and the change that fixes it.
{ .gist }

Open it from the ⋯ menu of the S3 browser or from a bucket's page. Type the file (or folder) that failed, what was being done (a download, a listing or an upload) and, if it wasn't you, the role or user that got the 403. Six checks run in the order that finds the cause soonest, and the first that fails is the answer:

1. **Who is asking**: the role a session belongs to.
2. **Is the file there?** Without `s3:ListBucket`, S3 answers 403 for a missing file too, so a typo looks like a permission problem.
3. **Organization and public-access guards**: a service or resource control policy, when S3's answer names one.
4. **IAM, bucket policy and network**: IAM's policy simulator, the classic mistake of naming the bucket where its objects are meant (`bucket` against `bucket/*`), and Deny statements that refuse plain HTTP or other networks.
5. **Encryption**: whether the KMS key's policy lets the role decrypt, with the statement to add.
6. **Owner and Requester Pays**: a file another account owns, or a bucket that makes the reader pay.

As you, the request is tried once (one byte of the file, or one key of the folder), and an upload is never tried. Every check only reads: STS, the bucket's settings, IAM's simulator (`iam:SimulatePrincipalPolicy`) and the key's policy (`kms:GetKeyPolicy`). Session policies, permission boundaries and VPC endpoint policies can't be read from here, and the page says when one of them is all that's left.

<p class="part">Reference</p>

## Every DynamoDB table, at a glance { #tables }

DynamoDB opens on one list of every table in the region, the ones in trouble first, with what each holds, how busy it is and what it costs.
{ .gist }

![DynamoDB's table list in the browser: 3 tables, 3 worth a look, about $36.06 a month; a banner saying that sessions had 12 write throttle events in the last 24 hours, with Open sessions; a search box and the views All, Throttled, Worth a look, No backups and Provisioned; a line per table with its key, status, items, reads and writes an hour, billing and cost a month: sessions throttled, orders and counters without backups](images/browser-tables-light.webp#only-light){ width="984" height="554" loading=lazy }
![DynamoDB's table list in the browser: 3 tables, 3 worth a look, about $36.06 a month; a banner saying that sessions had 12 write throttle events in the last 24 hours, with Open sessions; a search box and the views All, Throttled, Worth a look, No backups and Provisioned; a line per table with its key, status, items, reads and writes an hour, billing and cost a month: sessions throttled, orders and counters without backups](images/browser-tables-dark.webp#only-dark){ width="984" height="554" loading=lazy }

The table list on demo data, the throttled one first.
{ .muted }

It reads in two steps, so the names show at once: first each table's settings, then its last 24 hours from CloudWatch. No item is read. The server keeps what it read for 5 minutes; *Read again* reads it afresh.

- **The status** is the worst thing about the table: Throttled, Near its limit, No backups, Worth fixing, Unused or Healthy.
- **The views and the search** narrow the list, by name, key or index, and a column header sorts it.
- **A click on a line** opens the [table's page](#table), where everything else about it is.

## A DynamoDB table's page { #table }

Each DynamoDB table has a page of its own: whether it's healthy, how you can ask it for items, and the items themselves.
{ .gist }

![A DynamoDB table's page in the browser, sessions on its Overview tab: the verdict that 12 requests were throttled in the last 24 hours, with Write a query and Browse items; a strip of its 200 items, the units read and written with a line by the hour, 4% of its capacity used at its busiest, 12 throttled requests and $33.21 a month; how you can ask it for items, by session_id; the throttles as the first thing to fix, and beside it how the table is set up](images/browser-table-light.webp#only-light){ width="984" height="738" loading=lazy }
![A DynamoDB table's page in the browser, sessions on its Overview tab: the verdict that 12 requests were throttled in the last 24 hours, with Write a query and Browse items; a strip of its 200 items, the units read and written with a line by the hour, 4% of its capacity used at its busiest, 12 throttled requests and $33.21 a month; how you can ask it for items, by session_id; the throttles as the first thing to fix, and beside it how the table is set up](images/browser-table-dark.webp#only-dark){ width="984" height="738" loading=lazy }

The sessions table's Overview, throttled although its capacity is mostly unused.
{ .muted }

Open one from the [list](#tables), from the search, or from whatever uses it, such as a state machine's step.

**Overview** says in a sentence what matters most, then has a box for a query in plain words (the *Query writer*, below), then *How you can ask it for items*: DynamoDB only finds items quickly by a key, so it lists the table's own key and each index, with what giving that key gets you, how much it was used in the last day, and whether it was throttled. *Browse* opens the Items tab on it. The fixes are numbered below, beside how the table is set up and what it costs. This tab reads no items.

![The orders table's Items tab: Ask by the key of The table or by-status, pk filled in with USER#1, any sk, Lowest first and Read; 13 items for 1 read unit, a row each with pk, sk, status, created, total and amount; beside them one item open, with links to all with pk = USER#1 and all with status = failed on by-status, then its attributes with their types](images/browser-items-light.webp#only-light){ width="984" height="615" loading=lazy }
![The orders table's Items tab: Ask by the key of The table or by-status, pk filled in with USER#1, any sk, Lowest first and Read; 13 items for 1 read unit, a row each with pk, sk, status, created, total and amount; beside them one item open, with links to all with pk = USER#1 and all with status = failed on by-status, then its attributes with their types](images/browser-items-dark.webp#only-dark){ width="984" height="615" loading=lazy }

One customer's orders, the failed one open.
{ .muted }

**Items** shows what's in the table, 50 items at a time.

- **Leave the key empty** to read from the start (a Scan), or pick *Spread across* for a few items from each part of the table, a fairer first look. Or give a partition key to read only its items (a Query), narrowed by the sort key if you like. The chips above switch between the table's key and an index's.
- **Add a filter** keeps the items whose other attributes match. DynamoDB filters after it reads, so a filtered page stops after 5,000 items read and says how many it read; *More items* carries on.
- **Count them all** gives the exact number, of every item or of those your filter keeps. DynamoDB only counts by reading them all, so it says first what that takes.
- **A click on a row** opens the whole item beside the list: every attribute with its type, nested ones to unfold, its JSON to copy, when it expires, and links to the other items that share its keys.
- **Code** writes the same read as Python, an AWS CLI command, JavaScript or a notebook cell, ready to copy: reserved words and value types are taken care of. An open item has it too.
- **The line above the list** says what the read cost in read units. The address holds what you asked for, so a reload or a bookmark shows the same items.

![The orders table's Query writer: asked for the latest failed orders, newest first, it answers that it asks the index by-status and nothing else, with Why this way?, Make it cheaper and What could go wrong? to ask next; beside it the query: 8 items found, 8 read, 1 read unit, under $0.01 for a thousand runs, and its code in Python, AWS CLI or JavaScript](images/browser-query-writer-light.webp#only-light){ width="984" height="738" loading=lazy }
![The orders table's Query writer: asked for the latest failed orders, newest first, it answers that it asks the index by-status and nothing else, with Why this way?, Make it cheaper and What could go wrong? to ask next; beside it the query: 8 items found, 8 read, 1 read unit, under $0.01 for a thousand runs, and its code in Python, AWS CLI or JavaScript](images/browser-query-writer-dark.webp#only-dark){ width="984" height="738" loading=lazy }

Asked in plain words, tried on the table, then shown.
{ .muted }

**Query writer** turns what you want into the query that gets it. Type it on the Overview (*Say what you want, get the query*) or in the tab, as complicated as you like: "the ten customers who spent the most in six months".

- **An agent does the work.** It reads the table's keys, its indexes and the shape of its items, writes the reads, and tries each one, so a query you're shown has already run on your table. Open *Worked for…* to see what it did.
- **The query comes with its numbers**: what it finds, what it reads to find it, and what a thousand runs cost. *See what it finds* shows the items.
- **When one read can't do it**, since DynamoDB doesn't join, group or add up, it shows each read and a Python program that puts them together. The page tries the reads, but doesn't run that program: test it before you rely on it.
- **Ask it anything next**: *Why this way?*, *Make it cheaper*, *What could go wrong?*, or your own words. Each change is a new version, and the earlier ones stay a click away.

![The orders table's Query writer checking a query: the pasted query and its ValidationException on the left; on the right What was wrong, numbered: it gives status to the table, whose keys are pk and sk, and it has no start date and no order, each with why and what the new query does instead; then the query that works](images/browser-query-check-light.webp#only-light){ width="984" height="738" loading=lazy }
![The orders table's Query writer checking a query: the pasted query and its ValidationException on the left; on the right What was wrong, numbered: it gives status to the table, whose keys are pk and sk, and it has no start date and no order, each with why and what the new query does instead; then the query that works](images/browser-query-check-dark.webp#only-dark){ width="984" height="738" loading=lazy }

A query that DynamoDB refuses: what's wrong, why, and one that works.
{ .muted }

**Check my query** is for one that fails, or finds the wrong items. Paste it with its error: it says what's wrong, why DynamoDB behaves that way, and writes one that works.

- **It needs a model**, the one you set up on the [Agent page](#agent), and each question costs what that model charges.
- **What the model sees**: names, types and counts, never an item. It does see what you type or paste. *Let it see values* also lets it look at how an attribute's values are written (`FAILED` or `failed`); it's off until you tick it, table by table.
- **It only reads.** An index it suggests is a command for you to copy, with about what it would cost.

![The orders table's Query advisor: I know status is failed, and want 5 of them by created, highest or newest first; the verdict Query the index by-status, with See these items; 5 items read for 1 read unit; the query as Python, with AWS CLI and JavaScript beside it; and why the table's own key can't answer it](images/browser-advisor-light.webp#only-light){ width="984" height="1015" loading=lazy }
![The orders table's Query advisor: I know status is failed, and want 5 of them by created, highest or newest first; the verdict Query the index by-status, with See these items; 5 items read for 1 read unit; the query as Python, with AWS CLI and JavaScript beside it; and why the table's own key can't answer it](images/browser-advisor-dark.webp#only-dark){ width="984" height="1015" loading=lazy }

The five newest failed orders: which index to ask, and the code that asks it.
{ .muted }

**Query advisor** answers "how should my code ask for this?". Say what your program knows about the items, with an example value, how many it wants and in what order.

- **It tries each key that fits** on your example, so what it says a way reads is what it did read, and puts the cheapest first. Reading the whole table is beside it, to compare.
- **It says why the other keys can't**: one needs an exact value you don't have, or an index doesn't copy an attribute you ask about.
- **When no key fits**, it designs the index that would, with what it would hold, about what it would cost a month, and the command that creates it. The page never runs that command.
- **It reads a little of the table**: up to about 1 MB for each way it tries, and at most 200 items to design an index. It says how many read units that took.

![The orders table's Schema tab: the verdict that amount is a number in 366 items but a string in 1, with See the odd items; 408 items read for 120 read units; 3 kinds of item, 14 attributes, the largest item 330 KB; a grid of each attribute's type and which of ORDER, PROFILE and EXPORT items have it; beside it status open, its values shipped 54%, paid 33%, refunded 6% and failed 5%](images/browser-schema-light.webp#only-light){ width="984" height="738" loading=lazy }
![The orders table's Schema tab: the verdict that amount is a number in 366 items but a string in 1, with See the odd items; 408 items read for 120 read units; 3 kinds of item, 14 attributes, the largest item 330 KB; a grid of each attribute's type and which of ORDER, PROFILE and EXPORT items have it; beside it status open, its values shipped 54%, paid 33%, refunded 6% and failed 5%](images/browser-schema-dark.webp#only-dark){ width="984" height="738" loading=lazy }

The kinds of item in the orders table, with status open.
{ .muted }

**Schema** says what the items look like, from a sample of about 1,000 spread across the table (200 or 5,000 with a click; the line under the verdict says what it cost).

- **A column per kind of item.** Tables often keep different things side by side, told apart by their keys: `ORDER#1`, `PROFILE`. The grid shows which attributes each kind has, and in how many of its items. Click a kind to keep only its attributes.
- **What will trip up a query** comes first: an attribute that's a number in some items and text in others, since a filter matches one type and skips the rest. *See the odd items* opens them in Items.
- **A click on an attribute** shows its types and its commonest values, each a link to the items that hold it, and the items that lack it.
- **When the sample isn't enough**, count an attribute's values, or look for the largest items, over the first 10,000 items, 100,000 or every one. *Stop* ends it and keeps what it found.

![The orders table's PartiQL tab: Start from By pk, By status on by-status or Any items; a SELECT in colour with a ? for the key, USER#1 in its box; Run, beside a note that it asks by pk, so it reads only the items with that key; and the 13 items it found as rows](images/browser-partiql-light.webp#only-light){ width="984" height="615" loading=lazy }
![The orders table's PartiQL tab: Start from By pk, By status on by-status or Any items; a SELECT in colour with a ? for the key, USER#1 in its box; Run, beside a note that it asks by pk, so it reads only the items with that key; and the 13 items it found as rows](images/browser-partiql-dark.webp#only-dark){ width="984" height="615" loading=lazy }

One customer's orders, asked for in PartiQL.
{ .muted }

**PartiQL** runs a SELECT you write, with a box for each `?` in it. The line beside *Run* says whether it asks by a key or goes through the whole table, which is what decides its cost. Only a SELECT is sent: this page never changes a table.

## A knowledge base's page { #kb }

A knowledge base's page shows every file next to Bedrock's record of it, and opens one to show how it was indexed, chunk by chunk.
{ .gist }

![support-docs's Files tab in the browser: chips All 44, Failed 2, Changed since sync 1, Not synced yet 1, Skipped by the sync 1, Deleted from S3 1, Ignored 1 and Indexed 37 over the list of files, problems first, each with its state, path and size; warranty.pdf is open beside it with Copy path, Open in S3 and Follow it into the index: Indexed and searchable, its size, when it changed and was indexed, the note that no issues were found, a box to ask it a question, and the start of How it was indexed: stored in S3, then read by the parser](images/browser-kb-light.webp#only-light){ width="984" height="615" loading=lazy }
![support-docs's Files tab in the browser: chips All 44, Failed 2, Changed since sync 1, Not synced yet 1, Skipped by the sync 1, Deleted from S3 1, Ignored 1 and Indexed 37 over the list of files, problems first, each with its state, path and size; warranty.pdf is open beside it with Copy path, Open in S3 and Follow it into the index: Indexed and searchable, its size, when it changed and was indexed, the note that no issues were found, a box to ask it a question, and the start of How it was indexed: stored in S3, then read by the parser](images/browser-kb-dark.webp#only-dark){ width="984" height="615" loading=lazy }

support-docs's files, problems first, with warranty.pdf open beside them.
{ .muted }

Pick one in the [list](#kbs), or search for it on Home: everything about it is in its tabs. **Overview** says in one sentence whether it can answer from all its files ("2 files failed to index, and 3 more wait for a sync"), then draws every file as a square in its state's colour (click one to open it in Files), the fixes numbered, worst first, and beside them its syncs of the last 30 days, how it's built and what it costs. **Syncs** says how the last ones went, draws the last 30 days on a line per data source, and lists what each sync added, changed and deleted, why it failed, and [starts the next one](#kb-syncs). **Search** [tries its search](#kb-search), and **Chat** [asks it questions](#kb-chat). **Files** lists every file of its S3 and custom data sources, problems first: failed, changed in S3 since the sync, not synced yet, skipped, deleted from S3, ignored, indexed. Above the list are what's wrong and a **Sync now** button for each data source that needs a sync. The chips and the search (`.pdf` keeps PDFs) narrow the list without reading again, and **↻ Read again** lists the files afresh.

Click a file to open it beside the list, ‹ › to step through, Esc to close. You see what its state means, how it went from S3 into the vector store a step at a time, and its chunks in document order: a bar per chunk by size (click one to read it), each with its page and the text it repeats from the one before marked. Its metadata file is checked too. **Open in S3** shows the file itself in its folder, in a new tab (a file that's gone from the bucket has no button). Type a question it should answer and press **Ask** to see its own best passages and where it ranks among the whole knowledge base's. The file and the question go in the address, so you can link to them.

### What it's connected to { #kb-connections }

The **Connections** tab draws everything the knowledge base touches on one map, left to right as a file becomes an answer.
{ .gist }

![support-docs's Connections tab in the browser: 2 data sources feed OpenSearch Serverless, and 2 agents ask it; a map in four columns, support-docs-bucket and help.acme.example, how each is cut into chunks and titan-embed-text, the collection kb-support holding its index and the three fields inside it, and support-agent, shop-assistant and the Lambda function support-agent-actions; the index is picked, so a panel beside the map shows its 13,420 entries and buttons to open it](images/browser-kb-connections-light.webp#only-light){ width="984" height="615" loading=lazy }
![support-docs's Connections tab in the browser: 2 data sources feed OpenSearch Serverless, and 2 agents ask it; a map in four columns, support-docs-bucket and help.acme.example, how each is cut into chunks and titan-embed-text, the collection kb-support holding its index and the three fields inside it, and support-agent, shop-assistant and the Lambda function support-agent-actions; the index is picked, so a panel beside the map shows its 13,420 entries and buttons to open it](images/browser-kb-connections-dark.webp#only-dark){ width="984" height="615" loading=lazy }

support-docs's Connections tab, its index picked.
{ .muted }

Point at anything to light up what feeds it and what it feeds. Click it for what it is, what stops if it goes away, and a button that opens it: the bucket in the S3 browser, the index and its documents, the Lambda function and its errors.

- **The vector database** shows the index inside it and each field inside that, with what fills it.
- **Who asks it** lists the Bedrock agents that search it, and the Lambda functions they run. Code of yours that calls Bedrock directly can't be listed: Bedrock keeps no record of it.
- **Runs as an IAM role**, under the map, checks whether the role's policies allow what the knowledge base needs. A bucket's own policy, a KMS key or a collection's data access policy can still refuse it.

??? more "What it checks in the index"
    For OpenSearch, the page also reads the index itself: how many entries it holds, each field's type, and whether the vector field takes as many numbers as the model makes. A mismatch is why every sync fails, so it's shown as a problem. Other vector stores show what Bedrock's settings say about them.

### Follow a file into the index { #kb-follow }

![warranty.pdf followed into the index in the browser: It got all the way; four stages side by side, the file with its folder and size, cut into 5 chunks with the second picked, turned into 1,024 numbers by titan-embed-text, and stored in the index, where the picked chunk's text and metadata show under the names of the fields that hold them](images/browser-kb-follow-light.webp#only-light){ width="984" height="615" loading=lazy }
![warranty.pdf followed into the index in the browser: It got all the way; four stages side by side, the file with its folder and size, cut into 5 chunks with the second picked, turned into 1,024 numbers by titan-embed-text, and stored in the index, where the picked chunk's text and metadata show under the names of the fields that hold them](images/browser-kb-follow-dark.webp#only-dark){ width="984" height="615" loading=lazy }

warranty.pdf's way into the index, its second chunk picked.
{ .muted }

Open a file on the Files tab, then **Follow it into the index**. Pick a chunk to see its own entry: which field holds its text, and what's in its metadata. A file that didn't get all the way stops where it stopped, with the reason, and the sync command to copy when a sync is what it needs.

### Sync it, and see how its syncs went { #kb-syncs }

See how many of a data source's files are synced, bring the rest in with a click, and follow it file by file.
{ .gist }

![support-docs's Syncs tab in the browser: The last sync of docs-s3 left 2 files out, last synced 1d ago, with a Failed files button; last sync 1 d ago, 5 syncs in 30 days with 1 failed, 63 files changed, a sync usually takes 40 min and 3 files wait for the next; then Sync with your files: docs-s3 has 37 of 44 files synced, its next sync adds 1, updates 1, removes 1 and tries 2 that failed again, and help-center keeps no list of its files, each with a Sync now button](images/browser-kb-syncs-light.webp#only-light){ width="984" height="615" loading=lazy }
![support-docs's Syncs tab in the browser: The last sync of docs-s3 left 2 files out, last synced 1d ago, with a Failed files button; last sync 1 d ago, 5 syncs in 30 days with 1 failed, 63 files changed, a sync usually takes 40 min and 3 files wait for the next; then Sync with your files: docs-s3 has 37 of 44 files synced, its next sync adds 1, updates 1, removes 1 and tries 2 that failed again, and help-center keeps no list of its files, each with a Sync now button](images/browser-kb-syncs-dark.webp#only-dark){ width="984" height="615" loading=lazy }

support-docs's Syncs tab: how many files are synced, and what the next sync would do.
{ .muted }

Each data source has a line: how many of its files are synced, when it last was, and what the next sync would add, update, remove or try again. Files of a type Bedrock can't read are counted apart, since no sync brings them in. A web source or a connector keeps no list of its files, so only a sync can tell what changed there.

Press **Sync now** to start one. While it runs you see how many files it has looked at and how many of the changed ones are done; then what it added, updated and removed, how many failed, and a link to those with Bedrock's reason. A sync already running, started here or anywhere else, shows the same way. You can leave the page: the sync goes on in Bedrock.

- **It costs** what Bedrock's models charge to read and embed the files that changed. Files already up to date aren't embedded again.
- **It's [checked first](#permission-check).** You need `bedrock:StartIngestionJob`, and the knowledge base's role needs to read the files, call the model and write to the store. If something is missing, the sync doesn't start and the page says what.
- **One click starts one sync.** Bedrock runs one at a time per data source, so a second is refused, in words.
- **Or run it yourself** folds out the AWS CLI command that does the same.

Below is a dot per sync of the last 30 days, as big as what it changed, then what to fix and every sync with what it did.

### Try its search { #kb-search }

![support-docs's Search tab in the browser: Search picked beside Compare settings and Test questions, the question How long do refunds take?, the options Passages 5, Search Bedrock decides, Data source All of them, Metadata and Rerank, then the answer, refund-policy.pdf, page 3 matches best, with 5 passages from 4 files, the best score 0.80, and the passages with the question's words marked beside the files they come from](images/browser-kb-search-light.webp#only-light){ width="984" height="615" loading=lazy }
![support-docs's Search tab in the browser: Search picked beside Compare settings and Test questions, the question How long do refunds take?, the options Passages 5, Search Bedrock decides, Data source All of them, Metadata and Rerank, then the answer, refund-policy.pdf, page 3 matches best, with 5 passages from 4 files, the best score 0.80, and the passages with the question's words marked beside the files they come from](images/browser-kb-search-dark.webp#only-dark){ width="984" height="615" loading=lazy }

support-docs's Search tab, asked how long refunds take.
{ .muted }

**Search** asks the knowledge base without a model, so you see what an answer would be written from. Three ways to try it:

- **Search** says which file matches best, then shows the passages, best first, each with its score and your words marked. A file's name opens it on the Files tab.
- **Compare settings** asks the same question by meaning, and by meaning with keywords, 5 and 10 passages each, and shows where each passage ranks under each setting, and what a setting adds.
- **Test questions** takes a line per question, `How long do refunds take? | refund-policy.pdf`, and says how many find the right file and where it ranks, the ones that miss first.

Narrow any of them to one data source, or to files whose metadata matches (`team = billing; year >= 2024`). The question is in the address, so a link asks it again.

### Chat with it { #kb-chat }

![support-docs's Chat tab in the browser: History and New chat under the page's tabs; the question How do refunds work? and its answer with citations 1 to 3, a chip for each source, and how much is grounded, the cost and the time; citation 1 is picked, so the Sources panel beside it shows refund-policy.pdf's passage whole; the question box waits at the bottom for a follow-up, with the model, Answer and the settings in it](images/browser-kb-chat-light.webp#only-light){ width="984" height="615" loading=lazy }
![support-docs's Chat tab in the browser: History and New chat under the page's tabs; the question How do refunds work? and its answer with citations 1 to 3, a chip for each source, and how much is grounded, the cost and the time; citation 1 is picked, so the Sources panel beside it shows refund-policy.pdf's passage whole; the question box waits at the bottom for a follow-up, with the model, Answer and the settings in it](images/browser-kb-chat-dark.webp#only-dark){ width="984" height="615" loading=lazy }

support-docs's Chat tab: a click on a citation opens the passage behind it.
{ .muted }

**Chat** is the whole [Chat page](#chat) on this knowledge base: answers written as you watch, citations, follow-up questions, [the files it looks in](#chat-files), the model and the settings. Look at another tab while it answers and come back: the conversation is still there, and so is the answer. The list's panel has a **Chat** button that opens it, and **Ask it in the chat** on the Search tab puts your question in its box.

!!! tip "Worth knowing"
    Opening a file reads its chunks with one Retrieve, and asking it a question costs two. The file list is kept for five minutes, so stepping through files reads only each file.

## Ask the agent { #agent }

**Ask the agent**, in the bar, opens the [agent](agent.md) in a tab: ask a question in plain words, watch it read your account step by step, and get an answer that says where each fact came from.
{ .gist }

Type a question, or pick one of the questions under the box. While it works, its plan ticks itself off and each tool call joins the **Sources** column beside the conversation as it starts, with what it found once it ends; **■ Stop** makes it answer with what it has read so far. The answer reads like a short memo: what it found, then **What to do** as a numbered list, each with a link to the page showing more. Each small number in it is one of the Sources: click it to see what that call read and the data it returned. The line under the answer says how many calls and AWS reads it made, the tokens, the model's cost and the time.

Under the latest answer, **Ask next** offers two or three questions you may want to ask now, written by the model from the conversation (*Which events did orders-etl lose, and can they be replayed?*), never one already asked. The empty box shows the first in grey: **Tab** or **→** takes it, **↑ ↓** pick another, and typing anything replaces it. A click on a question puts it in the box without sending it, so you can change it first. `AgentView(follow_ups=False)` turns them off.

A question follows up on the ones before it. **New conversation** starts over, and **Change model** beside the model's name picks another: on Amazon Bedrock (which keeps what it sends in AWS), three cards offer the newest fast, balanced and most capable model, and the list below holds every model the region serves and your own inference profiles, each naming the model it points to; search it, and pick where requests may go (this region, its geography or anywhere). Models that can't call tools are greyed out. Before a big read it asks first: **Go**, **Smaller** or **Skip**. It only reads, as in a notebook: the same guard refuses anything but Get, List and Describe.

Type `/` in the box for the agent's [ready-made commands](agent.md#commands): ↑ ↓ pick one, Tab or Enter fills it in, and the line under the box says what it does and how to type it. Each service's side has an **Ask the agent** list of the commands for it; on a function's, bucket's or knowledge base's page, a click runs the command on that one (`/slow` on orders-etl's page asks about orders-etl), in the agent's tab.

### Ask beside a page { #ask-drawer }

On a function's, a bucket's or a knowledge base's page, and on a folder or file in the S3 browser, **Ask the agent**, at the top, opens the agent in a panel on the right, so you can ask while you look. Click it again to close the panel.
{ .gist }

Each question goes with what the page shows, listed under **Looking at**: the function and its tab, the file open in Code, the run picked in Logs, the folder or file. So *What does this file do?* on the Code tab needs no name, and untick **send it** to ask without it. Before the first question the panel offers questions about what's on screen and the ready-made checks on this thing, the ones about the tab first (**Explain the code** on Code, **Why is it failing?** on Errors). After each answer the panel offers shorter questions to ask next, in place of the ones about what's on screen, and the box takes them with Tab as in the agent's tab. A link in an answer about this thing opens its tab beside the panel; one about anything else opens a new tab. It's the same conversation as the agent's tab: the arrow at its top opens it there, and the panel stays open from one page to the next until you close it.

## Chat with a knowledge base { #chat }

Bedrock's **Chat** page asks a knowledge base questions and writes each answer in as Bedrock streams it, then shows which passages it cites.
{ .gist }

![Bedrock's Chat page: the tabs Knowledge bases, Chat, Test and Models at the top, with History and New chat; the question How do refunds work? on the right and its answer under it, with citations 1 to 3 in the text, a chip for each source, and the model, how much is grounded, the cost and the time; citation 2 is picked, so the Sources panel beside the answer shows each cited passage whole, warranty.pdf marked, each with a button to see it in its document; the question box at the bottom holds the knowledge base support-docs, the model Claude Haiku 4.5, Answer and the settings](images/browser-chat-light.webp#only-light){ width="984" height="615" loading=lazy }
![Bedrock's Chat page: the tabs Knowledge bases, Chat, Test and Models at the top, with History and New chat; the question How do refunds work? on the right and its answer under it, with citations 1 to 3 in the text, a chip for each source, and the model, how much is grounded, the cost and the time; citation 2 is picked, so the Sources panel beside the answer shows each cited passage whole, warranty.pdf marked, each with a button to see it in its document; the question box at the bottom holds the knowledge base support-docs, the model Claude Haiku 4.5, Answer and the settings](images/browser-chat-dark.webp#only-dark){ width="984" height="615" loading=lazy }

A click on a citation opens the passage behind it, beside the answer.
{ .muted }

Everything a question is asked with is in the question box: the knowledge base, which of its files, the model, whether you want an answer, and the settings. Type a question and press Enter (Shift+Enter starts a new line). The answer is laid out while it's being written, and you can already type the next question. The round button stops it.

Each citation is a small number in the text. Click one, or a source under the answer, to read the whole passage beside it. Under them: the model, how much of the answer is grounded in its sources, the estimated cost and the time. A note appears when something is worth checking, such as an answer that isn't grounded.

- **Answer** or **Search only**, in the question box: Search only asks Retrieve, for every passage the question finds, with no answer.
- **All passages found**, under an answer, searches for the same question, to see what the answer left out. **Answer it**, under a search, does the opposite.
- **Try again** asks a question that failed or was stopped once more, as you wrote it.
- **↑** in an empty box brings back your last question.

A question follows up on the ones before it, in one Bedrock session, as `ask()` does in a notebook. **New chat** starts over, and so does picking another knowledge base. **History** lists the earlier chats to pick up again: the server keeps each for 6 hours, while it runs.

### Ask only some of its files { #chat-files }

**All files**, in the question box, opens the knowledge base's indexed files: tick the ones your questions should look in.
{ .gist }

- Search by name or folder; Enter ticks the first match. A file that isn't listed can be added by pasting its whole `s3://` path.
- The button then names the file, or how many, and so does the line under each answer (*only refund-policy.pdf*).
- It applies from the next question on, in the same conversation. **All files**, in the box, goes back to all of them, and so does picking another knowledge base.

Only S3 and custom data sources keep a list of their files, so a web crawler's pages aren't in it, and the box says so. Listing them needs `bedrock:ListDataSources` and `bedrock:ListKnowledgeBaseDocuments`.

### See the document behind an answer { #chat-document }

**See it in the document**, under a passage, opens the file itself beside the answer, at the place the passage comes from.
{ .gist }

![Bedrock's Chat page with a source's document open beside the answer: the question How do refunds work? and its answer on the left, citation 1 picked; on the right the Document panel with a number per source, refund-policy.pdf, page 3, links to open it in S3 and download it, the cited passage, and the PDF itself open at page 3](images/browser-chat-document-light.webp#only-light){ width="984" height="615" loading=lazy }
![Bedrock's Chat page with a source's document open beside the answer: the question How do refunds work? and its answer on the left, citation 1 picked; on the right the Document panel with a number per source, refund-policy.pdf, page 3, links to open it in S3 and download it, the cited passage, and the PDF itself open at page 3](images/browser-chat-document-dark.webp#only-dark){ width="984" height="615" loading=lazy }

The PDF an answer cites, open at the page the passage is on.
{ .muted }

- **A PDF** opens at the passage's page, when Bedrock recorded one. The passage isn't marked on the page, so it stays above the file to compare.
- **Text, Markdown, Word and table files** open with the passage marked and scrolled to. If its words aren't there, the panel says so: often the file changed since the knowledge base last synced it.
- **The numbers** at the top step through the answer's other sources. Once a document is open, the next citation you click opens its document too, and **All passages** goes back.
- **Open in S3** shows it in its folder, and **Download** saves it. A source that isn't in S3, such as a web page, has **Open the page** instead.

The file is read from S3 with your own role, so this needs `s3:GetObject` on the knowledge base's bucket.

### See or download the conversation { #chat-download }

**History**, at the top right, lists every question so far, each a click away, and has the whole conversation to keep.

- **Markdown** downloads it to read or share: each question, its answer with its citations, and the sources they name.
- **JSON** downloads it for code: the same, with each passage's text and the settings each question was sent with.
- **Copy all** copies the Markdown.

### Settings { #chat-settings }

The sliders button in the question box, with how many settings are in use, opens what every question is sent with. The common ones (passages, search type, metadata filter, reranker, temperature, top P, max answer tokens, prompt template) are a click away. The search box finds any of the others that this boto3 can send with RetrieveAndGenerate. Each setting says what it does and what it takes. A value that can't be sent is reported before anything is asked. Settings are kept in your browser, and **Reset** goes back to the ones a new chat starts with.

!!! tip "Worth knowing"
    Every question is a RetrieveAndGenerate call: the model's tokens are billed as for any Bedrock call. The cost under each answer is an estimate from its length, since Bedrock doesn't report tokens for it.

### Test it on your own questions { #chat-test }

Bedrock's **Test** page has the commands that ask a list of questions and compare setups.
{ .gist }

- **Set up** picks the knowledge base, model and settings the tests ask with. They're the tests' own: the question box's aren't used here.
- **Ask** sends a list of questions with one setup, or with every combination of the settings you name.
- **Compare** shows earlier runs, one beside another, and what changed between them.

Asking calls the model once per question, so it costs what that many questions cost in the chat.

### Which model, and how it's called { #chat-models }

Bedrock's **Models** page lists the models you can use in the region by company, each with every way to call it and what each costs.
{ .gist }

Each company comes with its logo, how many models it has and its lowest price, and then its models, the newest of each family first. Beside each model is a tag for each way to call it: **This region** (on demand), a cross-region inference profile (**US**, **Asia Pacific**, **Global**, ...) or one your account made. The one `models()` uses has a stronger border. Click a model to see each way's ID to pass as `model=` with Copy, where it sends requests and its price per 1M tokens in and out. The one in use and the cheapest are marked, and a line says which to pick. A Global profile is often cheaper but can send requests to any region. The search box and the company chips narrow the list without asking AWS again; **List again** reads it afresh.

## A report's data, as JSON { #data }

For Lambda, S3, DynamoDB, Step Functions and API Gateway, the server also hands back the tables a report is drawn from, as JSON: what `ui.data('errors', 'orders-etl')` gives in a notebook.
{ .gist }

Ask for a command with its options as the query, or for a call as you'd write it in a cell, and send the page's token in the `X-AWS-Analyzer-Token` header (the page holds it in `<meta name="aws-analyzer-token">`):

```text title="Two ways to ask"
GET /api/data/lambda_functions/errors?name=orders-etl&since=7d
GET /api/data/lambda_functions?call=errors('orders-etl', since='7d')
```

The answer holds the call that ran and, under `data`, the report's title, verdict, cards and findings, then each table: what one row is, each column's meaning and kind (`ms`, `share` from 0 to 1, `time`, `count`, ...) and its rows, times in ISO 8601 UTC. Nothing is drawn, and nothing is written.

??? more "When there's nothing to give"

    A report that's only a note (a bucket that isn't there, a permission the role hasn't got) answers 422 with the note's words in `message`, and so does a service whose reports don't come as data yet. A command the page doesn't offer (`download`, `invoke`, ...) answers 400.

## Jobs and live streams, for scripts { #streams }

What the page uses is there for a script too, with the same token: commands as jobs, and the live streams.
{ .gist }

```text title="A command as a job, and the live streams"
POST   /api/jobs                       {"service": "s3", "call": "summary('s3://demo-lake/')"}
GET    /api/jobs/<id>/events?token=... its progress, each report and its end, as Server-Sent Events
WS     /api/jobs/<id>/socket?after=0   the same as JSON messages; send {"token": "..."} first
DELETE /api/jobs/<id>                  stop it at its next step
GET    /api/live                       the live streams there are
GET    /api/live/lambda_functions/activity?token=...
GET    /api/live/lambda_functions/lines?name=orders-etl&token=...
GET    /api/live/cloudwatch_logs/lines?q=timeout&since=2026-12-24T10:00:00Z&token=...    since: go on from there
GET    /api/live/messaging/queue?name=orders&token=...
GET    /api/live/sagemaker_env/machine?token=...
WS     /api/live/lambda_functions/lines/socket?name=orders-etl    the same over a WebSocket; send {"token": "..."} first
GET    /api/live/lambda_functions/lines/poll?name=orders-etl&after=3   the same as JSON, for a proxy that refuses both
```

A job's events are numbered, so a stream opened late, or again, gets what it missed (`Last-Event-ID`, or `?after=`), and ends with `done`. A live stream sends `sample` every few seconds (`note` when a read fails, and it goes on) and `done` after 15 minutes. A report also comes as blocks of JSON (`reports` in `POST /api/run`'s answer and in a job's `report` events), drawn with `GET /api/style/<service>`'s CSS.

??? more "Why Server-Sent Events"

    The notebook's proxy (jupyter-server-proxy) streams an answer only when it's asked for as `text/event-stream`, which is what a browser's EventSource asks for; anything else arrives in one piece when it ends. An EventSource also reconnects by itself and says what it got last. An EventSource can't add a header, so a stream takes the token as `?token=`.

    A SageMaker notebook instance's proxy holds a stream back until it ends, though, and passes a WebSocket as it goes. So the page follows a job and a live stream over its WebSocket (`/api/jobs/<id>/socket`, `/api/live/<service>/<feed>/socket`: the token as the first message, then `{number, kind, data}` messages, `done` last).

    Where a socket can't open, a job's events come as the stream, and a live stream, which can run for 15 minutes, as plain JSON the page asks for again and again (`.../poll?after=<n>`, which waits up to 10 seconds for a new message), also when a socket's first message hasn't come in 6 seconds. So Live works either way.

## Permissions and what it reads { #permissions }

!!! warning ""

    With `--allow-uploads` the page can also write to S3, which needs `s3:PutObject` and `s3:AbortMultipartUpload` on the bucket, `s3:PutObjectTagging` to copy files that have tags, and `kms:GenerateDataKey` and `kms:Decrypt` when the bucket uses its own KMS key. Anyone with the link can then upload as you, so share it with care. The [check before it starts](#permission-check) asks with `iam:SimulatePrincipalPolicy`, `iam:GetRole`, `kms:GetKeyPolicy`, `s3:GetBucketPolicy` and `s3:GetEncryptionConfiguration`; without them it says it can't tell.

The page runs the same Views as the notebook, so it needs the same permissions: each service's guide lists them ([Lambda](lambda_functions.md#permissions), [S3](s3.md#permissions), ...). *CloudWatch Logs*, which only the page has, needs `logs:DescribeLogGroups`, `logs:FilterLogEvents`, `logs:GetLogEvents` and `cloudwatch:GetMetricData`. *ECS* is only on the page too, and needs `ecs:ListClusters`, `ecs:DescribeClusters`, `ecs:ListServices`, `ecs:DescribeServices`, `ecs:DescribeTaskDefinition`, `ecs:ListTasks`, `ecs:DescribeTasks`, `cloudwatch:GetMetricData` and `logs:GetLogEvents`. *Glue jobs*, on the page only as well, needs `glue:GetJobs`, `glue:GetJob`, `glue:ListJobs`, `glue:GetJobRuns`, `glue:GetJobRun`, `glue:GetTriggers`, `cloudwatch:GetMetricData`, `logs:DescribeLogStreams` and `logs:GetLogEvents`. *IAM roles*, on the page only too, needs `iam:GetAccountAuthorizationDetails`, `iam:ListRoles`, `iam:GetRole`, `iam:ListAttachedRolePolicies`, `iam:ListRolePolicies`, `iam:GetRolePolicy`, `iam:GetPolicy`, `iam:GetPolicyVersion`, `iam:GenerateServiceLastAccessedDetails`, `iam:GetServiceLastAccessedDetails` and `iam:SimulatePrincipalPolicy`. *RDS and Aurora*, on the page only as well, needs `rds:DescribeDBInstances`, `rds:DescribeDBClusters`, `rds:DescribeDBMajorEngineVersions`, `rds:DescribePendingMaintenanceActions`, `rds:DescribeDBParameters`, `rds:DescribeDBClusterParameters`, `rds:DescribeEvents`, `cloudwatch:GetMetricData` and, for the queries behind a database's load, `pi:DescribeDimensionKeys` and `pi:GetResourceMetrics`. *Redshift*, on the page only too, needs `redshift:DescribeClusters`, `redshift:DescribeReservedNodes`, `redshift:DescribeLoggingStatus`, `redshift:DescribeEvents`, `redshift:ListRecommendations`, `redshift-serverless:ListWorkgroups`, `redshift-serverless:ListNamespaces`, `redshift-serverless:ListUsageLimits` and `cloudwatch:GetMetricData`. It reads with the credentials the terminal has: on SageMaker, the notebook's execution role. On a notebook instance, `aws-analyzer serve` also calls `sagemaker:DescribeNotebookInstance` once at start, for the notebook's address.

<span id="missing-permission"></span>**When a permission is missing**, the page says which one, whose role needs it and on what, with the IAM policy to add. *Just this* allows only what was refused; *Everything for Lambda* (or the service you're on) allows all its pages read, so you ask once. *Copy a message for your admin* puts the policy in a message to send. When another policy blocks it (a service control policy, a permissions boundary), the page says so, because adding a permission isn't enough then.

Three buttons run something in your account, each only when you click it: a function's *Invoke* tab (`lambda:InvokeFunction`), a state machine's [*Start* tab](#start) (`states:StartExecution`) and a knowledge base's [*Sync now*](#kb-syncs) (`bedrock:StartIngestionJob`). Leave those permissions out of the role and the page can only read.

What it never does: it never changes or deletes anything in AWS by itself (the commands that do are shown to copy, and the Views only read), saves no files but the list of what you [watch](#watch), and never sends anything off the machine except to AWS and to your browser. The live streams read what the explorers' Live tabs read: Lambda's CloudWatch numbers (GetMetricData) and log lines (FilterLogEvents), an SQS queue's counts (GetQueueUrl, GetQueueAttributes; never ReceiveMessage, which would hide a message from its readers), and the SageMaker machine's own files.

## Troubleshooting { #troubleshooting }

??? question "The page says *This page needs its link*"

    Open the address `aws-analyzer serve` printed, the one ending in `?token=...`. A server started again has a new token, so an old link stops working.

??? question "The link opens a blank page, or not my notebook"

    If the terminal says the address was *guessed from its name*, SageMaker didn't say the notebook's address (the role lacks `sagemaker:DescribeNotebookInstance`). Take the address your notebook is open at, up to `.sagemaker.aws`, and add the `/proxy/8765/?token=...` the terminal printed.

??? question "The link gives *404* or *bad gateway*"

    Check the server is still running in the terminal, and that the port in the link is the one it printed (it moves to the next free port when 8765 is taken). If the address itself is wrong for your setup, take your JupyterLab address up to `/lab` and put `proxy/8765/` in place of `lab`.

??? question "*command not found: aws-analyzer*"

    The terminal's Python environment doesn't have it, or its scripts folder isn't on PATH. Activate the environment you installed it in (`source activate python3` on a notebook instance), or run `python -m aws_analyzer serve`.

??? question "*no region* or *Couldn't start Lambda*"

    boto3 found no region: start it with `--region us-east-1` (or set `AWS_DEFAULT_REGION`). On SageMaker the notebook's own region is found by itself.

??? question "*Your AWS sign-in has run out*, or *This machine isn't signed in to AWS yet*"

    Run the command the page shows in a terminal, then press *Try again*. Credentials in environment variables (`AWS_ACCESS_KEY_ID`, ...) belong to the terminal that started the server, so new ones take a restart. See [On your own machine](#laptop).

??? question "The terminal shows a second link, *Checking the proxy for live updates*"

    It's a page that checks whether your notebook's proxy passes live updates, which a later version of this page needs (progress bars, Lambda runs as they happen). Open it, wait about fifteen seconds, and send the results it shows to the project ([an issue](https://github.com/utkarsh5026/aws-analyzer/issues) will do): it reads nothing from AWS, and the results hold no token or notebook name.
