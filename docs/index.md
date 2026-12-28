---
description: "See what's broken in your AWS account, why, and how to fix it. aws-analyzer is an open-source app that runs on your machine, reads 17 AWS services with the sign-in you already have, and explains what it finds in plain words."
hide:
  - navigation
  - toc
---

<div class="home" markdown>

<div class="hero" markdown>

<p class="chip"><b>Open source</b> Read-only. Runs on your machine.</p>

# See what's broken in your AWS account, why, and <span class="accent">how to fix it</span>

One command opens your account in a browser tab: what fails, since when, the line that does it and what to change.
{ .lede }

```bash
uvx aws-analyzer serve
```

<p class="actions">
<a class="md-button md-button--primary" href="app/start.html">Get started</a>
<a class="md-button" href="app/start.html#demo">Try it without an AWS account</a>
</p>

<div class="shot" markdown>

![A Lambda function's page: orders-etl is failing 9 times more often since it was changed 2 days ago, 3.4% of calls against 0.4% before, with buttons to investigate, for what changed and for errors by cause; under it calls, failures, average and longest run and cost, then a chart of the share of calls that failed, jumping after the change](images/site-function-light.webp#only-light){ width="1280" height="800" loading=eager }
![A Lambda function's page: orders-etl is failing 9 times more often since it was changed 2 days ago, 3.4% of calls against 0.4% before, with buttons to investigate, for what changed and for errors by cause; under it calls, failures, average and longest run and cost, then a chart of the share of calls that failed, jumping after the change](images/site-function-dark.webp#only-dark){ width="1280" height="800" loading=eager }

</div>

</div>

## From "something's wrong" to the line that does it { #how }

<div class="walk" markdown>

<div class="step" markdown>

<div markdown>

### It tells you

Put the functions, queues, workflows, tables and APIs you care about on one wall. When one starts failing you hear about it, with what went first.

[How Watch works](app/watch.md)

</div>

<div class="shot" markdown>

![The Watch tab: orders-etl needs attention, it began 10 minutes ago and the other 4 are fine; a row per thing over the last hour on one clock, orders-etl's failed calls in red with KeyError: 'customer_id' and See the cause](images/site-watch-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Watch tab: orders-etl needs attention, it began 10 minutes ago and the other 4 are fine; a row per thing over the last hour on one clock, orders-etl's failed calls in red with KeyError: 'customer_id' and See the cause](images/site-watch-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

</div>

</div>

<div class="step" markdown>

<div markdown>

### It says why

Hundreds of error lines become a few causes. Each has what it means, what to do, the line of your code and the run that hit it.

[Errors by cause](app/lambda.md#errors)

</div>

<div class="shot" markdown>

![The Errors tab of orders-etl: three causes on the left, KeyError: 'customer_id' picked; on the right what it means, what to do, that it fails in etl.py at line 41, and the log of a run that hit it with the traceback marked in red](images/site-errors-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Errors tab of orders-etl: three causes on the left, KeyError: 'customer_id' picked; on the right what it means, what to do, that it fails in etl.py at line 41, and the log of a run that hit it with the traceback marked in red](images/site-errors-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

</div>

</div>

<div class="step" markdown>

<div markdown>

### Or just ask

An agent answers from the same reads, on the model you pick. Every number links to the call it came from.

[Ask the agent](app/agent.md)

</div>

<div class="shot" markdown>

![The agent's answer to Which Lambda failed last night?: under What to do, orders-etl failed 92 calls in the last 24 hours and report-api 18, each with its most common cause and a link that opens its errors](images/site-agent-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The agent's answer to Which Lambda failed last night?: under What to do, orders-etl failed 92 calls in the last 24 hours and report-api 18, each with its most common cause and a link that opens its errors](images/site-agent-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

</div>

</div>

</div>

## See what's coming, before it breaks { #ahead }

<div class="pair" markdown>

<div markdown>

<div class="shot" markdown>

![The RDS and Aurora list: under Runs out next, orders-db has 6 days until its disk is full, search-api uses 100% of its capacity and sessions-db 93% of its connections; beside it what the databases cost a month](images/site-rds-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The RDS and Aurora list: under Runs out next, orders-db has 6 days until its disk is full, search-api uses 100% of its capacity and sessions-db 93% of its connections; beside it what the databases cost a month](images/site-rds-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

</div>

**Which database fills up first.** Days left on the disk, connections in use, and what each one costs. [RDS and Aurora](app/rds.md)

</div>

<div markdown>

<div class="shot" markdown>

![The IAM roles page: Close github-deploy first, any GitHub repository can use this role; then a map of every role by who can get in and how much it can do, redder where it matters more](images/site-iam-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The IAM roles page: Close github-deploy first, any GitHub repository can use this role; then a map of every role by who can get in and how much it can do, redder where it matters more](images/site-iam-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

</div>

**Which role to close first.** Every role on one map: who can get in, and how much they could do. [IAM roles](app/iam.md)

</div>

</div>

## What do you want to know? { #services }

<ul class="svc">
<li><a href="app/lambda.html"><img class="aws-icon" src="images/aws/lambda.svg" alt="" width="40" height="40"><span class="name">Lambda</span><span class="ask">Which function fails, and on which line?</span></a></li>
<li><a href="app/s3.html"><img class="aws-icon" src="images/aws/s3.svg" alt="" width="40" height="40"><span class="name">S3</span><span class="ask">What’s in this bucket, and what does it cost?</span></a></li>
<li><a href="app/dynamodb.html"><img class="aws-icon" src="images/aws/dynamodb.svg" alt="" width="40" height="40"><span class="name">DynamoDB</span><span class="ask">Which table is throttled?</span></a></li>
<li><a href="app/stepfunctions.html"><img class="aws-icon" src="images/aws/stepfunctions.svg" alt="" width="40" height="40"><span class="name">Step Functions</span><span class="ask">Where did this execution stop?</span></a></li>
<li><a href="app/apigateway.html"><img class="aws-icon" src="images/aws/apigateway.svg" alt="" width="40" height="40"><span class="name">API Gateway</span><span class="ask">Why did this call get a 502?</span></a></li>
<li><a href="app/logs.html"><img class="aws-icon" src="images/aws/cloudwatch.svg" alt="" width="40" height="40"><span class="name">CloudWatch Logs</span><span class="ask">What just went wrong, anywhere?</span></a></li>
<li><a href="app/messaging.html"><img class="aws-icon" src="images/aws/messaging.svg" alt="" width="40" height="40"><span class="name">SQS, SNS and EventBridge</span><span class="ask">Where did my message go?</span></a></li>
<li><a href="app/ecs.html"><img class="aws-icon" src="images/aws/ecs.svg" alt="" width="40" height="40"><span class="name">ECS</span><span class="ask">Why did this task stop?</span></a></li>
<li><a href="app/glue.html"><img class="aws-icon" src="images/aws/glue.svg" alt="" width="40" height="40"><span class="name">Glue jobs</span><span class="ask">Why did last night’s job fail?</span></a></li>
<li><a href="app/rds.html"><img class="aws-icon" src="images/aws/rds.svg" alt="" width="40" height="40"><span class="name">RDS and Aurora</span><span class="ask">When is this database full?</span></a></li>
<li><a href="app/redshift.html"><img class="aws-icon" src="images/aws/redshift.svg" alt="" width="40" height="40"><span class="name">Redshift</span><span class="ask">Are we paying for an idle cluster?</span></a></li>
<li><a href="app/athena.html"><img class="aws-icon" src="images/aws/athena.svg" alt="" width="40" height="40"><span class="name">Athena</span><span class="ask">Which query costs the most?</span></a></li>
<li><a href="app/bedrock.html"><img class="aws-icon" src="images/aws/bedrock.svg" alt="" width="40" height="40"><span class="name">Bedrock</span><span class="ask">Which files can’t be searched?</span></a></li>
<li><a href="app/opensearch.html"><img class="aws-icon" src="images/aws/opensearch.svg" alt="" width="40" height="40"><span class="name">OpenSearch</span><span class="ask">What does vector search miss?</span></a></li>
<li><a href="app/sagemaker.html"><img class="aws-icon" src="images/aws/sagemaker.svg" alt="" width="40" height="40"><span class="name">SageMaker</span><span class="ask">What’s billing right now?</span></a></li>
<li><a href="app/iam.html"><img class="aws-icon" src="images/aws/iam.svg" alt="" width="40" height="40"><span class="name">IAM roles</span><span class="ask">Who can get in, and do what?</span></a></li>
<li><a href="app/vpc.html"><img class="aws-icon" src="images/aws/vpc.svg" alt="" width="40" height="40"><span class="name">VPC</span><span class="ask">Why can’t this reach the internet?</span></a></li>
</ul>

## It reads AWS so you don't have to { #translate }

The console and the API hand you JSON, log lines and metrics. aws-analyzer turns them into sentences that say what it means for you, put a price on it, and name the next step. These are lines from its reports.
{ .section-lede }

<div class="tr">
<div class="head">What AWS gives you</div>
<div class="head">What aws-analyzer says</div>

<div class="raw"><pre><code>{
  "Sid": "PartnerRead",
  "Effect": "Allow",
  "Principal": {"AWS": "arn:aws:iam::210987654321:root"},
  "Action": ["s3:GetObject", "s3:ListBucket"],
  "Resource": ["arn:aws:s3:::acme-ml-data",
               "arn:aws:s3:::acme-ml-data/curated/*"]
}</code></pre></div>
<div class="arrow" aria-hidden="true">→</div>
<div class="said">
<p>Statement PartnerRead gives <mark>other AWS accounts access (210987654321)</mark>: read files, list files.</p>
<table class="kv">
<tr><td>Who</td><td>account 210987654321</td></tr>
<tr><td>Can</td><td>read files, list files</td></tr>
<tr><td>On</td><td>bucket acme-ml-data, s3://acme-ml-data/curated/*</td></tr>
</table>
<p class="where">From <code>bucket_info()</code> in the <a href="s3.html#buckets">S3 guide</a>. <code>policy()</code> shows every statement this way, and its JSON.</p>
</div>

<div class="raw"><pre><code>[ERROR] ClientError: An error occurred (AccessDeniedException)
when calling the PutItem operation: User: arn:aws:sts::123456789012:
assumed-role/acme-lambda-role/orders-etl is not authorized to perform:
dynamodb:PutItem on resource: arn:aws:dynamodb:us-east-1:
123456789012:table/orders</code></pre></div>
<div class="arrow" aria-hidden="true">→</div>
<div class="said">
<p>Its code was refused access twice (the last 6h ago): its role <code>acme-lambda-role</code> <mark>isn't allowed dynamodb:PutItem</mark> on <code>arn:aws:dynamodb:us-east-1:123456789012:table/orders</code>. Add the permission to the role's policy in IAM.</p>
<p class="where">From <code>errors('orders-etl')</code> in the <a href="lambda_functions.html#errors">Lambda guide</a>, which groups a function's errors by cause and links each to the run that shows it.</p>
</div>

<div class="raw"><pre><code>{"pk": {"S": "USER#0"}, "sk": {"S": "ORDER#0000"},
 "status": {"S": "shipped"}, "total": {"N": "69.83"},
 "lines": {"L": [{"M": {"sku": {"S": "SKU-046"},
                         "qty": {"N": "1"}}}]}}</code></pre></div>
<div class="arrow" aria-hidden="true">→</div>
<div class="said">
<table class="kv">
<tr><td>pk (partition key)</td><td>USER#0</td></tr>
<tr><td>status</td><td>shipped</td></tr>
<tr><td>total</td><td>69.83</td></tr>
<tr><td>lines</td><td>1 element</td></tr>
<tr><td class="in">sku</td><td>SKU-046</td></tr>
</table>
<p class="where">From <code>get('orders', 'USER#0', 'ORDER#0000')</code> in the <a href="dynamodb.html#items">DynamoDB guide</a>, with what that read cost: 1 read unit.</p>
</div>
</div>

## What it will never do { #promises }

<div class="never">
<div>
<p>Change anything by itself</p>
<p>It reads. A fix is a command for you to copy. The few buttons that run something say so, and only act when you click. <a href="app/permissions.html#writes">Which ones</a></p>
</div>
<div>
<p>Send your account anywhere</p>
<p>The app runs on your machine and talks to AWS and your browser. Only the agent sends what it reads further: to the model you choose.</p>
</div>
<div>
<p>Ask you to set it up</p>
<p>It uses the AWS sign-in you already have. A missing permission becomes a note naming it, and the rest still shows.</p>
</div>
<div>
<p>Pretend an estimate is a bill</p>
<p>Costs say which prices they used, and a result that stopped early says where.</p>
</div>
</div>

<div class="cta" markdown>

<p class="cta-title">Live in a notebook? It's there too</p>

The same reports draw in a Jupyter or SageMaker cell, with windows to click through and data to take into pandas.

```bash
%pip install aws-analyzer
```

<p class="actions">
<a class="md-button md-button--primary" href="notebook.html">Use it in a notebook</a>
<a class="md-button" href="app/start.html">Open it in the browser</a>
</p>

</div>

</div>

<script>
// Old links: the sections about reports in a notebook moved to notebook.html, and before that this page was the S3
// guide, so any other #section that isn't here is one of its.
(function () {
  var id = decodeURIComponent(location.hash.slice(1));
  if (!id || document.getElementById(id)) return;
  var page = ["pattern", "timezone", "themes"].indexOf(id) >= 0 ? "notebook.html" : "s3.html";
  location.replace(page + location.hash);
})();
</script>
