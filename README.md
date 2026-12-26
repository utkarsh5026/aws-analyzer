<div align="center">

<img src="docs/images/logo.svg" width="76" height="76" alt="">

# aws-analyzer

**See what's broken in your AWS account, why, and how to fix it. Runs on your machine.**

Readable reports on your buckets, tables, knowledge bases, functions, workflows, APIs, queries and queues:<br>
what's there, what it costs, and what to do next. In a browser tab or a Jupyter notebook. An agent you can just ask.

```bash
uvx aws-analyzer serve
```

[![CI](https://github.com/utkarsh5026/aws-analyzer/actions/workflows/ci.yml/badge.svg)](https://github.com/utkarsh5026/aws-analyzer/actions/workflows/ci.yml)
[![PyPI](https://img.shields.io/pypi/v/aws-analyzer?color=0f766e)](https://pypi.org/project/aws-analyzer/)
[![Python 3.11 to 3.14](https://img.shields.io/badge/python-3.11%20%E2%80%93%203.14-3776ab?logo=python&logoColor=white)](.github/workflows/ci.yml)
[![Read-only](https://img.shields.io/badge/AWS%20access-read--only-0f766e)](#why-aws-analyzer)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue)](LICENSE)

**[📖 Read the guides](https://utkarsh5026.github.io/aws-analyzer/)** · [Get started](#get-started) · [Services](#services) · [See it](#see-it) ·
[Permissions](#permissions) · [Changelog](CHANGELOG.md)

</div>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.webp">
  <img src="docs/images/overview-light.webp" alt="ui.overview(): a red line saying acme-ml-data is open to anyone on the internet, four cards, four numbered fixes that clear all seven warnings, and a grid of buckets against their policy, Block Public Access, encryption and old versions, with each one's size and cost, and the commands to run next">
</picture>

<p align="center"><sub><code>ui.overview()</code>: what to fix first, the changes that clear every warning, and each bucket's risks, size and estimated monthly cost.</sub></p>

## Why aws-analyzer

<table>
<tr>
<td width="33%" valign="top">
<b>🧭 The answer first</b><br>
The few numbers that matter, then the rest in plain English: policies, lifecycle rules, settings. Raw JSON stays
folded away.
</td>
<td width="33%" valign="top">
<b>💵 Findings you can act on</b><br>
Each warning says what's wrong, what it costs ("$12.40/month") and the next step, with the call or command to copy.
</td>
<td width="33%" valign="top">
<b>🔒 Read-only</b><br>
Nothing writes to your account. Where a change would help, the report shows the command instead of running it.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<b>🧾 Honest about cost</b><br>
Estimates are labelled, with the prices used. Expensive scans stop early and say what they read.
</td>
<td width="33%" valign="top">
<b>📦 One install</b><br>
<code>%pip install aws-analyzer</code> gives you every service and the agent. Only boto3 is needed for reports.
</td>
<td width="33%" valign="top">
<b>💬 Notes, not tracebacks</b><br>
A missing permission or package becomes a short note on how to fix it, and the rest of the report still renders.
</td>
</tr>
</table>

## Services

| Service | What it shows you | Docs |
| :------ | :---------------- | :--- |
| <img src="docs/images/aws/s3.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon S3** | Every bucket's size, cost and risks; folders, search and previews of CSV, Parquet, JSON, Excel, PDF and Word; what you could save | [Guide](https://utkarsh5026.github.io/aws-analyzer/s3.html) · [Explorer](https://utkarsh5026.github.io/aws-analyzer/s3_explorer.html) |
| <img src="docs/images/aws/dynamodb.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon DynamoDB** | Every table's keys, size and cost; scans and queries as plain tables; the attributes items hold; the read units each report used | [Guide](https://utkarsh5026.github.io/aws-analyzer/dynamodb.html) · [Explorer](https://utkarsh5026.github.io/aws-analyzer/dynamodb_explorer.html) |
| <img src="docs/images/aws/bedrock.svg" width="20" height="20" alt="" align="absmiddle"> **Bedrock Knowledge Bases** | Settings in plain English, sync health, how each file was indexed; search and answers with every claim linked to its source | [Guide](https://utkarsh5026.github.io/aws-analyzer/bedrock_kb.html) · [Explorer](https://utkarsh5026.github.io/aws-analyzer/bedrock_kb_explorer.html) |
| <img src="docs/images/aws/bedrock.svg" width="20" height="20" alt="" align="absmiddle"> **Knowledge base chat** | A chat window with every RetrieveAndGenerate setting in reach; test a list of questions and see which setup does better | [Guide](https://utkarsh5026.github.io/aws-analyzer/bedrock_chat.html) |
| <img src="docs/images/aws/sagemaker.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon SageMaker** | The notebook you're in: cost, CPU, memory, disk, GPU; its Python environments; what's running and billing; why a job or pipeline failed | [Guide](https://utkarsh5026.github.io/aws-analyzer/sagemaker_env.html) |
| <img src="docs/images/aws/opensearch.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon OpenSearch** | Every vector field in plain English; whether the graphs fit in memory; documents without a vector; nearest neighbours | [Guide](https://utkarsh5026.github.io/aws-analyzer/opensearch.html) · [Explorer](https://utkarsh5026.github.io/aws-analyzer/opensearch_explorer.html) |
| <img src="docs/images/aws/lambda.svg" width="20" height="20" alt="" align="absmiddle"> **AWS Lambda** | Every function's triggers, calls, errors and cost; where its callers' limits clash with its settings; errors grouped by cause; cold starts and memory; logs run by run; how its code works | [Guide](https://utkarsh5026.github.io/aws-analyzer/lambda_functions.html) · [Explorer](https://utkarsh5026.github.io/aws-analyzer/lambda_explorer.html) |
| <img src="docs/images/aws/stepfunctions.svg" width="20" height="20" alt="" align="absmiddle"> **AWS Step Functions** | Where and why executions fail; one execution step by step, with the Lambda lines of the run that broke it | [Guide](https://utkarsh5026.github.io/aws-analyzer/stepfunctions.html) · [Explorer](https://utkarsh5026.github.io/aws-analyzer/stepfunctions_explorer.html) |
| <img src="docs/images/aws/apigateway.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon API Gateway** | Requests, errors, latency and cost per API; routes anyone can call; failed calls from the access log, and the Lambda run behind each; in the browser, why an error happened, a test call, a check of every route and what changed | [Guide](https://utkarsh5026.github.io/aws-analyzer/apigateway.html) · [Explorer](https://utkarsh5026.github.io/aws-analyzer/apigateway_explorer.html) |
| <img src="docs/images/aws/athena.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon Athena** | What past queries scanned and cost; why they failed, with the fix; tables whose folder is empty or gone; failed crawlers | [Guide](https://utkarsh5026.github.io/aws-analyzer/athena.html) · [Explorer](https://utkarsh5026.github.io/aws-analyzer/athena_explorer.html) |
| <img src="docs/images/aws/cloudwatch.svg" width="20" height="20" alt="" align="absmiddle"> **CloudWatch Logs**, in the browser | Every log group's newest lines in one list; each error on a timeline, and whether it's new; one request followed through every service; search by JSON field (`status:504`); new lines live; what each log group costs | [Guide](https://utkarsh5026.github.io/aws-analyzer/browser.html#logs) |
| <img src="docs/images/aws/ecs.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon ECS**, in the browser | Which services are down or short of tasks; why a task stopped, in plain words, beside its last log lines; CPU and memory against what a task has; what Fargate costs, and when a smaller task would do | [Guide](https://utkarsh5026.github.io/aws-analyzer/browser.html#ecs) |
| <img src="docs/images/aws/glue.svg" width="20" height="20" alt="" align="absmiddle"> **AWS Glue jobs**, in the browser | Which jobs are failing, slower than usual or on a version that's gone; why a run failed, in plain words, with the line of the script and its log; what each job costs, what failures wasted, and when fewer workers would do | [Guide](https://utkarsh5026.github.io/aws-analyzer/browser.html#glue-jobs) |
| <img src="docs/images/aws/rds.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon RDS and Aurora**, in the browser | Which databases are filling up, out of connections, short of memory or never used; what each is closest to running out of, hour by hour; which statements keep it busy and what they wait for; what each costs, and what a version past its support adds | [Guide](https://utkarsh5026.github.io/aws-analyzer/browser.html#rds) |
| <img src="docs/images/aws/redshift.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon Redshift**, in the browser | Which clusters and Serverless workgroups are down, full, unused or have no spending limit; whether queries wait in line or work; what each costs and what pausing it when nobody is there would save | [Guide](https://utkarsh5026.github.io/aws-analyzer/browser.html#redshift) |
| <img src="docs/images/aws/iam.svg" width="20" height="20" alt="" align="absmiddle"> **IAM roles**, in the browser | Which roles are open to people they shouldn't be, or can do far too much, on one map; what each role can do in each service and which of it it never uses; whether a call would be allowed, what stops it and the smallest policy that would fix it | [Guide](https://utkarsh5026.github.io/aws-analyzer/browser.html#iam) |
| <img src="docs/images/aws/messaging.svg" width="20" height="20" alt="" align="absmiddle"> **SQS, SNS and EventBridge** | Where a message went, hop by hop; queues backing up; dead-letter queues; the policy or key that keeps a sender out | [Guide](https://utkarsh5026.github.io/aws-analyzer/messaging.html) · [Explorer](https://utkarsh5026.github.io/aws-analyzer/messaging_explorer.html) |
| <img src="docs/images/aws/vpc.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon VPC** | Whether what runs in a VPC can get out: a subnet routed to nowhere, Lambda functions behind an internet gateway; subnets running out of addresses; what NAT gateways and endpoints cost; security groups open to the internet | [Guide](https://utkarsh5026.github.io/aws-analyzer/vpc.html) |
| <img src="docs/images/aws/lambda.svg" width="20" height="20" alt="" align="absmiddle"> **Ask in plain English** | An agent that answers "Which Lambda failed last night?" from the same read-only tools, says what it checked, and on the model you pick; ready-made commands such as `/why-failing orders-etl`, your own written in markdown; and pages it designs in HTML to explain an answer, in the browser tab | [Guide](https://utkarsh5026.github.io/aws-analyzer/agent.html) |

Each guide walks through a service with screenshots and a short video tour: setting up, every command, and a
ready-made IAM policy.

## Get started

**1. Install it**, in a notebook cell:

```python
%pip install aws-analyzer             # every service and the agent (Python 3.11+)
%pip install "aws-analyzer[all]"      # plus pandas, pyarrow, the PDF and Excel readers, progress bars
```

To try what's on `main` before it's released, install it from GitHub (it needs `git` in the notebook, which
SageMaker has), then restart the kernel:

```python
%pip install --upgrade "aws-analyzer @ git+https://github.com/utkarsh5026/aws-analyzer.git@main"
%pip install --upgrade "aws-analyzer[all] @ git+https://github.com/utkarsh5026/aws-analyzer.git@main"   # with the extras
```

Swap `@main` for a branch, tag (`@v0.67.1`) or commit to pin one. `%pip install --force-reinstall --no-deps
aws-analyzer` goes back to the latest release (main carries the last release's version number until the next one,
so a plain `--upgrade` wouldn't switch back).

**2. Look around.** It uses the notebook's IAM role, so there's nothing to configure:

```python
from aws_analyzer import S3View, LambdaView, AgentView

ui = S3View()
ui.help()                             # every command, grouped by task
ui.overview()                         # every bucket: what to fix first, size, monthly cost

LambdaView().explore()                # a window: every function, its logs run by run, errors and code
AgentView().ask("Which Lambda failed last night?")
```

**3. Or open it in a browser tab**, with more room. In JupyterLab's terminal (**File → New → Terminal**):

```bash
aws-analyzer serve                    # or: python -m aws_analyzer serve
#   Open: https://<notebook>.notebook.<region>.sagemaker.aws/proxy/8765/?token=...
aws-analyzer url                      # in another terminal: that link again, once the log has scrolled it away
```

On your own machine it's one line, with nothing to install first but [uv](https://docs.astral.sh/uv/getting-started/installation/)
(`uvx` fetches aws-analyzer into a cache of its own). It reads with the AWS sign-in the AWS CLI keeps, and when there is
none, or it has run out, the page says which command to run and lists the profiles to pick from:

```bash
uvx aws-analyzer serve                          # --profile acme-dev --region eu-west-1 to choose them yourself
uvx "aws-analyzer[demo]" demo                   # no AWS account at hand: a made-up one, nothing reaches AWS or costs anything
```

<a href="https://utkarsh5026.github.io/aws-analyzer/browser.html#watch"><img src="docs/videos/watch-catches-a-failure.webp" alt="The Watch tab: order-pipeline needs attention, its last execution failed a minute ago, and the other four things watched are fine, a row each over the last hour. A click opens the 30-second video of it"></a>

<p align="center"><sub>Watch catching a failure: <a href="https://utkarsh5026.github.io/aws-analyzer/browser.html#watch">the 30-second video</a>.</sub></p>

Open the link it prints: search one service at a time for a function, bucket, table, queue or knowledge base, open it
in a tab, and read the same reports as in a cell, with a form for every read-only command, next steps you run with a
click, a Watch tab that keeps several functions, queues, state machines, tables and APIs current, *Tell me when…* for a queue that empties or an execution that finishes, saved sets of them to open with a click, Ctrl K to jump anywhere, and light or dark. On a DynamoDB table, say what you want in plain words and an agent writes the query and tries it, or says what's wrong with one of yours. In S3, *Analytics* shows what takes the space in a folder or bucket, what it costs and what to fix. Start it with `aws-analyzer serve --allow-uploads` to upload files, folders and zips to S3 and copy them between
folders too (it's off otherwise, and nothing is ever deleted or moved). It goes through JupyterLab's own proxy, behind the notebook's
sign-in, and stops with Ctrl+C. SageMaker's page says what's billing, why a training job or pipeline failed and who got in, and its **This machine** tab watches the notebook live: CPU, memory, GPU,
disk and cost every 5 seconds, and each kernel with its notebook, busy or idle (it asks the notebook's own Jupyter
server, never AWS). The [browser guide](https://utkarsh5026.github.io/aws-analyzer/browser.html) has the details.

Every report ends with **⚙ Ran with**: the options its command used, defaults included, and other ways to run it
to copy (`ui.performance('etl', since='7d')`), so you learn a command's options without opening `help()`.

Every service has a View (`DynamoDBView`, `BedrockKBView`, `SageMakerView`, `OpenSearchView`, `StepFunctionsView`,
`APIGatewayView`, `AthenaView`, `MessagingView`, ...), and each View's `.core` is the analyzer behind it, which returns
plain Python data instead of a report.

> [!TIP]
> [`notebooks/aws_analyzer_commands.ipynb`](notebooks/aws_analyzer_commands.ipynb) has every command of every service
> in a cell of its own: fill in your names once at the top, then run any cell.

<details>
<summary><b>More</b>: no internet in the notebook, another profile or region, your time zone, themes</summary>

<br>

```python
ui = S3View(S3Analyzer(profile="dev", region="eu-west-1"))   # another AWS profile or region
ui = S3View(mode="text", max_rows=0)                          # plain text, every row

from aws_analyzer import set_timezone, set_theme
set_timezone("Asia/Kolkata")          # times in your zone (or AWS_ANALYZER_TZ)
set_theme("soft")                     # console, soft, editorial, brand or classic (or AWS_ANALYZER_THEME)
```

A notebook without internet access can install from a bucket: `pip download aws-analyzer --no-deps -d wheels` on a
machine that has it, copy `wheels/` to S3, then `%pip install --no-index --find-links wheels aws-analyzer` in the
notebook. The [guides](https://utkarsh5026.github.io/aws-analyzer/) cover each option in full.

</details>

## See it

<table>
<tr>
<td width="50%" valign="top">

<b>S3 explorer</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/explorer-tour-dark.webp">
  <img src="docs/images/explorer-tour-light.webp" alt="S3Explorer in a notebook, animated: it starts on the list of four buckets; the pointer opens acme-ml-data, then curated, features and churn, and clicks train.parquet, whose preview appears on the right with its row, column and row-group counts and first rows; then it clicks acme-ml-data in the path at the top, opens docs and clicks a Word model card, which appears on the right laid out with its title, headings and bullet points; last it opens training, turns on Include subfolders and clicks the .tar chip, and the list shows each model.tar.gz below with the training run it came from">
</picture>

<sub><code>S3Explorer()</code>: buckets to a Parquet file's first rows, one click at a time.</sub>

</td>
<td width="50%" valign="top">

<b>S3 preview</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/preview-parquet-dark.webp">
  <img src="docs/images/preview-parquet-light.webp" alt="preview() of a Parquet file: row, column and row-group counts, the first rows, and the schema">
</picture>

<sub><code>ui.preview()</code>: a Parquet file's counts, first rows and schema.</sub>

</td>
</tr>
<tr>
<td width="50%" valign="top">

<b>DynamoDB table</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dynamodb-table-info-dark.webp">
  <img src="docs/images/dynamodb-table-info-light.webp" alt="table_info(): cards for status, items, size, keys, billing, cost, stream, TTL, backups and encryption, a warning that point-in-time recovery is off, a table of the table and its two indexes with the query call for each, the monthly cost, and 24 hours of CloudWatch usage">
</picture>

<sub><code>ui.table_info("acme-app")</code>: keys, indexes, cost, and the fix for what's off.</sub>

</td>
<td width="50%" valign="top">

<b>DynamoDB scan</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dynamodb-scan-filter-dark.webp">
  <img src="docs/images/dynamodb-scan-filter-light.webp" alt="scan() with a filter: 10 items returned after reading 1,619, the read units used, a note that filters run after the read so every item read is billed, and the ten failed orders over 300">
</picture>

<sub><code>ui.scan(where=...)</code>: the items, what the read cost, and why a query is cheaper.</sub>

</td>
</tr>
<tr>
<td width="50%" valign="top">

<b>Knowledge base answer</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/bedrock-ask-dark.webp">
  <img src="docs/images/bedrock-ask-light.webp" alt="ask(): an answer about refund times with a [1] and a [2] marker, 77% grounded because its last sentence cites nothing, cards for sources used, model, estimated tokens, cost and time, and the two cited passages from refund-policy.pdf">
</picture>

<sub><code>ui.ask("How long do refunds take?")</code>: cited answer, 77% grounded.</sub>

</td>
<td width="50%" valign="top">

<b>Knowledge base explorer</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/kb-explorer-tour-dark.webp">
  <img src="docs/images/kb-explorer-tour-light.webp" alt="The knowledge base explorer in a notebook, animated: it starts on support-docs&#x27; Overview, its verdict on the files and a card for each thing to do; the pointer opens the Files tab, types warranty in the search box and clicks warranty.pdf, which shows how it was indexed, step by step; it asks How long is the warranty? about that file and sees its passages and where they rank in the whole knowledge base; then it opens the Search tab and asks What does error E1234 mean?, the passages found shown with their scores, and last the Syncs tab, every sync on a timeline">
</picture>

<sub><code>explore("support-docs")</code>: how a file was indexed, and whether a question finds it.</sub>

</td>
</tr>
<tr>
<td width="50%" valign="top">

<b>Knowledge base chat</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/chat-tour-dark.webp">
  <img src="docs/images/chat-tour-light.webp" alt="The chat window in a notebook, animated: the pointer types Can digital goods be refunded? and presses Enter, and the answer comes back with its cited spans shaded and its sources; it asks for a summary of how long refunds take as a list, and opens a source's details; then it opens the Test tab, pastes six test questions with the file each should cite and runs them, each question on its own line as its answer comes back; last it opens the Code tab, the setup as a Python script to copy">
</picture>

<sub><code>chat("support-docs")</code>: ask, read the sources, run test questions.</sub>

</td>
<td width="50%" valign="top">

<b>SageMaker notebook</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sagemaker-instance-dark.webp">
  <img src="docs/images/sagemaker-instance-light.webp" alt="instance(): cards for the ml.g5.2xlarge's price, 2 days 5 hours running, about $80 so far, idle shutdown off, the disk 88% full and an idle GPU; warnings that the domain doesn't shut idle apps down, that the disk is nearly full and that the GPU is idle with the CPU type that would cost $1.06 an hour less; the command that turns on idle shutdown; and a table of the machine's CPU, memory, disk, GPU and kernels">
</picture>

<sub><code>ui.instance()</code>: about $80 spent so far on a GPU that sits idle.</sub>

</td>
</tr>
<tr>
<td width="50%" valign="top">

<b>OpenSearch index</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/opensearch-index-info-dark.webp">
  <img src="docs/images/opensearch-index-info-light.webp" alt="index_info(): cards for documents, documents with a vector, size, shards, dimensions, engine, similarity and estimated vector memory; a bar of its graphs against the k-NN memory, past the limit in red; findings that 27,000 documents have no vector, that the graphs need more memory than the nodes have, and that on-disk mode would need about 1 GB instead of 15.7 GB; the vector field's settings; how to read scores; and the fields to filter on">
</picture>

<sub><code>ui.index_info(...)</code>: 27,000 documents without a vector, graphs that don't fit.</sub>

</td>
<td width="50%" valign="top">

<b>Lambda functions</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/lambda-functions-dark.webp">
  <img src="docs/images/lambda-functions-light.webp" alt="functions(regions=&quot;all&quot;): &quot;4 of 6 functions need you&quot;, the monthly bill as one bar, the three problems to fix first with their commands, then the functions grouped as Failing, Paying for nothing, Needs a fix and Healthy, each with its calls a day, failed share, longest run against its timeout and cost">
</picture>

<sub><code>ui.functions(regions="all")</code>: what's failing, what's open, what's wasted.</sub>

</td>
</tr>
<tr>
<td width="50%" valign="top">

<b>Lambda explorer</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/lambda-explorer-tour-dark.webp">
  <img src="docs/images/lambda-explorer-tour-light.webp" alt="The Lambda explorer in a notebook, animated: it starts on the Functions tab, five functions with the ones that need attention first; the pointer clicks orders-etl, whose Overview shows its findings; it opens the Logs tab, picks Last 24 hours and opens a failed run, whose lines end in KeyError: &#x27;customer_id&#x27;; it types AccessDenied in the search box and presses Enter, and the two runs that logged it come back with the word marked; then it opens the Errors tab, the failed calls grouped by cause, and the Code tab, the function&#x27;s files">
</picture>

<sub><code>explore()</code>: a failed run's lines, a log search, errors by cause.</sub>

</td>
<td width="50%" valign="top">

<b>Step Functions explorer</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sfn-explorer-tour-dark.webp">
  <img src="docs/images/sfn-explorer-tour-light.webp" alt="The Step Functions explorer in a notebook, animated: it starts on the State machines tab, four state machines with their failures, run times and cost; the pointer opens the Executions tab and clicks the failed execution ord-7f3a, whose waterfall shows each step&#x27;s time and the one that failed; then it opens the Graph tab and clicks the LoadOrders state, the workflow drawn as boxes and arrows with that state&#x27;s definition and tries beside it">
</picture>

<sub><code>explore()</code>: the step that broke, and where it sits in the graph.</sub>

</td>
</tr>
<tr>
<td width="50%" valign="top">

<b>API Gateway explorer</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/apigw-explorer-tour-dark.webp">
  <img src="docs/images/apigw-explorer-tour-light.webp" alt="The API Gateway explorer in a notebook, animated: it starts on the APIs tab, its findings about the six APIs: orders-api returning 5xx on 2.9% of calls and close to its time limit, partner-api's open routes; the pointer opens the Routes tab, the routes as a tree, POST /orders picked with where it sends a request and why it runs out of time; then it opens the Calls tab, clicks the 5xx chip and the newest 504, which shows where its 29 seconds went, almost all in the integration, and the log lines of the orders-etl run behind it">
</picture>

<sub><code>explore()</code>: a failed call, where its 29 seconds went, the Lambda run behind it.</sub>

</td>
<td width="50%" valign="top">

<b>Messaging explorer</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/msg-explorer-tour-dark.webp">
  <img src="docs/images/msg-explorer-tour-light.webp" alt="The messaging explorer in a notebook, animated: it opens on the Everything tab, orders-dlq holding 42 failed messages first; the pointer opens orders-events and its Map tab, the subscriptions as a tree with partner-webhooks and audit-events marked because their policy keeps the topic out, clicks partner-webhooks, which the map then follows; it opens the Dead letters tab, then email-jobs and the Live tab, where the backlog drains a few messages at each look">
</picture>

<sub><code>msg.explore()</code>: what failed, where messages go, a queue draining live.</sub>

</td>
</tr>
<tr>
<td width="50%" valign="top">

<b>Agent chat</b>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/agent-chat-tour-dark.webp">
  <img src="docs/images/agent-chat-tour-light.webp" alt="The agent&#x27;s chat window in a notebook, animated: it starts on the greeting and the questions to start from; the pointer types Which Lambda failed in the last 24 hours, and why? and presses Enter; the agent writes a three-step plan under the question and ticks it off as it calls function_health and function_errors, each call shown with the services it reads; then it answers: orders-etl failed 66 of its 2,226 calls, from a KeyError on customer_id, timeouts and an AccessDeniedException; last the pointer opens the folded steps and the first tool call: the AWS operations it read, the window it covered and the calls to look closer">
</picture>

<sub><code>agent.chat()</code>: the plan ticked off as each read-only tool runs, then the answer.</sub>

</td>
<td width="50%"></td>
</tr>
</table>

## Permissions

Everything is read-only, but for `lambda:InvokeFunction`, which only running a function yourself uses (Lambda's `invoke()` and the web page's Invoke tab), `states:StartExecution`, which only the web page's Start tab for a state machine uses, `bedrock:StartIngestionJob`, which only the *Sync now* button on a knowledge base's page uses, and what the web page's S3 uploads and copies write with, only under `aws-analyzer serve --allow-uploads`. Grant what you need;
anything you can't read shows up as a note instead of an error. Each guide has a ready-made IAM policy (for example
[Lambda's](https://utkarsh5026.github.io/aws-analyzer/lambda_functions.html#permissions)).

<details>
<summary><b>IAM permissions</b> by service</summary>

<br>

| Service | Permissions |
| :------ | :---------- |
| **Amazon S3** | `s3:ListAllMyBuckets`, `s3:GetBucketLocation`, `s3:ListBucket`, `s3:ListBucketVersions`, `s3:ListBucketMultipartUploads`, `s3:ListMultipartUploadParts`, `s3:GetObject`, `s3:GetObjectTagging`, the bucket settings (`s3:GetBucket*`: `s3:GetBucketVersioning`, `s3:GetBucketPolicy`, `s3:GetBucketPolicyStatus`, `s3:GetBucketPublicAccessBlock`, `s3:GetBucketOwnershipControls`, `s3:GetBucketObjectLockConfiguration`, `s3:GetBucketLogging`, `s3:GetBucketTagging`, `s3:GetBucketNotification`, with `s3:GetLifecycleConfiguration`, `s3:GetReplicationConfiguration`, `s3:GetEncryptionConfiguration`, `s3:GetInventoryConfiguration`), `s3:GetAccountPublicAccessBlock`, `cloudwatch:ListMetrics`, `cloudwatch:GetMetricData`; for the web page's Empty plan `cloudtrail:DescribeTrails`, and for Why 403? `s3:GetBucketRequestPayment`, `s3:GetObjectAcl`, `s3:GetBucketAcl`, `iam:SimulatePrincipalPolicy` (evaluates policies, changes nothing), `iam:GetRole` (your role's full ARN) and `kms:GetKeyPolicy`, which the check before an upload or a copy uses too. Only for `aws-analyzer serve --allow-uploads`: `s3:PutObject`, `s3:AbortMultipartUpload`, `s3:PutObjectTagging` (copying files that have tags) and `kms:GenerateDataKey` with `kms:Decrypt` on a bucket's own KMS key |
| **Amazon DynamoDB** | `dynamodb:ListTables`, `dynamodb:DescribeTable`, `dynamodb:DescribeTimeToLive`, `dynamodb:DescribeContinuousBackups`, `dynamodb:ListTagsOfResource`, `dynamodb:Scan`, `dynamodb:Query`, `dynamodb:GetItem`, `dynamodb:PartiQLSelect`, `cloudwatch:GetMetricData`; `kms:Decrypt` for a table encrypted with your own key |
| **Bedrock Knowledge Bases and chat** | `bedrock:ListKnowledgeBases`, `bedrock:GetKnowledgeBase`, `bedrock:ListDataSources`, `bedrock:GetDataSource`, `bedrock:ListIngestionJobs`, `bedrock:GetIngestionJob`, `bedrock:ListKnowledgeBaseDocuments`, `bedrock:GetKnowledgeBaseDocuments`, `bedrock:ListTagsForResource`, `bedrock:Retrieve`, `bedrock:RetrieveAndGenerate`, `bedrock:InvokeModel` (the answering model), `bedrock:ListFoundationModels`, `bedrock:ListInferenceProfiles`, `s3:ListBucket` and `s3:GetObject` on the data sources' buckets; for the web page's Connections `bedrock:ListAgents`, `bedrock:GetAgent`, `bedrock:ListAgentKnowledgeBases`, `bedrock:ListAgentActionGroups`, `bedrock:GetAgentActionGroup`, `iam:SimulatePrincipalPolicy` and `iam:GetRole` (also the check before a sync), and what OpenSearch needs below for an index kept there; `bedrock:StartIngestionJob` (only to start a sync from the web page) |
| **Amazon SageMaker** | `sagemaker:DescribeNotebookInstance`, `sagemaker:DescribeNotebookInstanceLifecycleConfig`, `sagemaker:ListNotebookInstances`, `sagemaker:ListDomains`, `sagemaker:DescribeDomain`, `sagemaker:DescribeUserProfile`, `sagemaker:ListSpaces`, `sagemaker:DescribeSpace`, `sagemaker:ListApps`, `sagemaker:DescribeApp`, `sagemaker:ListEndpoints`, `sagemaker:DescribeEndpoint`, `sagemaker:DescribeEndpointConfig`, `sagemaker:ListTrainingJobs`, `sagemaker:DescribeTrainingJob`, `sagemaker:ListProcessingJobs`, `sagemaker:DescribeProcessingJob`, `sagemaker:ListPipelines`, `sagemaker:ListPipelineExecutions`, `sagemaker:DescribePipelineExecution`, `sagemaker:DescribePipelineDefinitionForExecution`, `sagemaker:ListPipelineExecutionSteps`, `cloudwatch:GetMetricData`, `logs:DescribeLogStreams`, `logs:GetLogEvents`, `cloudtrail:LookupEvents` |
| **Amazon OpenSearch** | `es:ListDomainNames`, `es:DescribeDomains`, `es:DescribeDomain`, `es:ESHttpGet`, `es:ESHttpPost` (to `_search` and `_count` only), `aoss:ListCollections`, `aoss:BatchGetCollection`, `aoss:ListSecurityPolicies`, `aoss:GetSecurityPolicy`, `aoss:GetAccountSettings`, `aoss:APIAccessAll` with a data access policy allowing `aoss:DescribeIndex` and `aoss:ReadDocument`, `cloudwatch:GetMetricData`, `bedrock:InvokeModel` (to embed a question) |
| **AWS Lambda** | `lambda:ListFunctions`, `lambda:GetFunction`, `lambda:GetPolicy`, `lambda:ListEventSourceMappings`, `lambda:GetFunctionUrlConfig`, `lambda:GetFunctionEventInvokeConfig`, `lambda:ListVersionsByFunction`, `lambda:ListAliases`, `lambda:ListProvisionedConcurrencyConfigs`, `lambda:GetRuntimeManagementConfig`, `lambda:GetFunctionRecursionConfig`, `lambda:GetAccountSettings`, `cloudwatch:GetMetricData`, `logs:DescribeLogGroups`, `logs:DescribeLogStreams`, `logs:FilterLogEvents`, `ec2:DescribeRegions` (for `regions="all"`), for the web page's network check of a function in a VPC `ec2:DescribeSubnets`, `ec2:DescribeRouteTables`, `ec2:DescribeNatGateways`, `ec2:DescribeVpcEndpoints` and `ec2:DescribeSecurityGroups`, for its memory suggestions from AWS Compute Optimizer `compute-optimizer:GetLambdaFunctionRecommendations`, `sqs:GetQueueUrl`, `sqs:GetQueueAttributes`, `elasticloadbalancing:DescribeTargetGroups`, `elasticloadbalancing:DescribeLoadBalancerAttributes`, `apigateway:GET`; and `lambda:InvokeFunction`, only for `invoke()` |
| **AWS Step Functions** | `states:ListStateMachines`, `states:DescribeStateMachine`, `states:ListExecutions`, `states:DescribeExecution`, `states:GetExecutionHistory`, `states:DescribeStateMachineForExecution`, `states:StartExecution` (only to start an execution from the web page's Start tab), `cloudwatch:GetMetricData`, `logs:FilterLogEvents`, `lambda:GetFunction`, `lambda:ListVersionsByFunction`, `lambda:GetAccountSettings`, and for the web page's check before an execution starts `iam:SimulatePrincipalPolicy` and `iam:GetRole` |
| **Amazon API Gateway** | `apigateway:GET` (IAM's one permission for every API Gateway read), `cloudwatch:GetMetricData`, `logs:FilterLogEvents`, `lambda:GetFunction`, and for the web page's Why it failed, Check-up and What changed tabs `lambda:GetPolicy` and `lambda:ListVersionsByFunction`. Its Test tab signs a call to a route that uses IAM with the same credentials, so calling one needs `execute-api:Invoke` on it, which it checks first with `iam:SimulatePrincipalPolicy` and `iam:GetRole` |
| **CloudWatch Logs** (in the browser) | `logs:DescribeLogGroups`, `logs:FilterLogEvents`, `logs:GetLogEvents`, `cloudwatch:GetMetricData` |
| **Amazon ECS** (in the browser) | `ecs:ListClusters`, `ecs:DescribeClusters`, `ecs:ListServices`, `ecs:DescribeServices`, `ecs:DescribeTaskDefinition`, `ecs:ListTasks`, `ecs:DescribeTasks`, `cloudwatch:GetMetricData`, `logs:GetLogEvents` |
| **AWS Glue jobs** (in the browser) | `glue:GetJobs`, `glue:GetJob`, `glue:ListJobs`, `glue:GetJobRuns`, `glue:GetJobRun`, `glue:GetTriggers`, `cloudwatch:GetMetricData`, `logs:DescribeLogStreams`, `logs:GetLogEvents` |
| **Amazon RDS and Aurora** (in the browser) | `rds:DescribeDBInstances`, `rds:DescribeDBClusters`, `rds:DescribeDBMajorEngineVersions`, `rds:DescribePendingMaintenanceActions`, `rds:DescribeDBParameters`, `rds:DescribeDBClusterParameters`, `rds:DescribeEvents`, `cloudwatch:GetMetricData`, `pi:DescribeDimensionKeys`, `pi:GetResourceMetrics` |
| **Amazon Redshift** (in the browser) | `redshift:DescribeClusters`, `redshift:DescribeReservedNodes`, `redshift:DescribeLoggingStatus`, `redshift:DescribeEvents`, `redshift:ListRecommendations`, `redshift-serverless:ListWorkgroups`, `redshift-serverless:ListNamespaces`, `redshift-serverless:ListUsageLimits`, `cloudwatch:GetMetricData` |
| **IAM roles** (in the browser) | `iam:GetAccountAuthorizationDetails`, `iam:ListRoles`, `iam:GetRole`, `iam:ListAttachedRolePolicies`, `iam:ListRolePolicies`, `iam:GetRolePolicy`, `iam:GetPolicy`, `iam:GetPolicyVersion`, `iam:GenerateServiceLastAccessedDetails`, `iam:GetServiceLastAccessedDetails`, `iam:SimulatePrincipalPolicy` |
| **Amazon Athena** | `athena:ListWorkGroups`, `athena:GetWorkGroup`, `athena:ListQueryExecutions`, `athena:BatchGetQueryExecution`, `athena:GetQueryExecution`, `athena:GetQueryRuntimeStatistics`, `athena:GetQueryResults`, `glue:GetDatabases`, `glue:GetDatabase`, `glue:GetTables`, `glue:GetTable`, `glue:GetPartitions`, `glue:GetCrawlers`, `glue:GetCrawlerMetrics`, `s3:ListBucket`, `s3:GetObject` (saved results) |
| **SQS, SNS and EventBridge** | `sqs:ListQueues`, `sqs:GetQueueAttributes`, `sqs:GetQueueUrl`, `sqs:ListDeadLetterSourceQueues`, `sns:ListTopics`, `sns:GetTopicAttributes`, `sns:ListSubscriptions`, `sns:ListSubscriptionsByTopic`, `sns:GetSubscriptionAttributes`, `events:ListEventBuses`, `events:ListRules`, `events:DescribeRule`, `events:ListTargetsByRule`, `events:ListRuleNamesByTarget`, `events:ListArchives`, `cloudwatch:GetMetricData`, `lambda:ListEventSourceMappings`, `lambda:GetFunctionConfiguration`, `lambda:GetPolicy`; never `sqs:ReceiveMessage` |
| **Amazon VPC** | `ec2:DescribeVpcs`, `ec2:DescribeSubnets`, `ec2:DescribeRouteTables`, `ec2:DescribeNatGateways`, `ec2:DescribeInternetGateways`, `ec2:DescribeVpcEndpoints`, `ec2:DescribeSecurityGroups`, `ec2:DescribeNetworkInterfaces`, `ec2:DescribeFlowLogs`, `cloudwatch:GetMetricData` |
| **Ask in plain English** | The permissions above for the services it reads, plus `cloudwatch:ListMetrics`, `cloudwatch:DescribeAlarmsForMetric` and `cloudwatch:DescribeAlarms`; with a model on Bedrock, `bedrock:InvokeModel`, `bedrock:ListFoundationModels`, `bedrock:ListInferenceProfiles` and `bedrock:GetInferenceProfile` |

`sts:GetCallerIdentity` needs no permission.

</details>

## Development

Issues and pull requests are welcome: [CONTRIBUTING.md](CONTRIBUTING.md) explains the set-up and the rules the code
follows, and [SECURITY.md](SECURITY.md) how to report a vulnerability privately.

```bash
pip install -r requirements-dev.txt    # pinned versions
python -m pytest                       # every test, against moto: no AWS account needed
ruff check .                           # lint
mkdocs serve                           # the guide site, from docs/ (pip install -r requirements-docs.txt)
```

[Agent Lab](agent-lab/README.md) is a separate site in this repository that tests the agent on your own account, live.

## License

[Apache License 2.0](LICENSE).

The service icons are from AWS's [Architecture Icons](https://aws.amazon.com/architecture/icons/), unchanged. AWS and
the AWS service names are trademarks of Amazon.com, Inc. or its affiliates; this project isn't made or endorsed by AWS.
