<div align="center">

<img src="docs/images/logo.svg" width="76" height="76" alt="">

# aws-analyzer

**See what's broken in your AWS account, why, and how to fix it. Runs on your machine.**

```bash
uvx aws-analyzer serve
```

[![CI](https://github.com/utkarsh5026/aws-analyzer/actions/workflows/ci.yml/badge.svg)](https://github.com/utkarsh5026/aws-analyzer/actions/workflows/ci.yml)
[![PyPI](https://img.shields.io/pypi/v/aws-analyzer?color=0f766e)](https://pypi.org/project/aws-analyzer/)
[![Python 3.11 to 3.14](https://img.shields.io/badge/python-3.11%20%E2%80%93%203.14-3776ab?logo=python&logoColor=white)](.github/workflows/ci.yml)
[![Read-only](https://img.shields.io/badge/AWS%20access-read--only-0f766e)](#what-it-does)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue)](LICENSE)

**[Read the guide](https://utkarsh5026.github.io/aws-analyzer/)** · [Get started](#get-started) · [Services](#services) · [In a notebook](#in-a-notebook) ·
[Permissions](#permissions) · [Changelog](CHANGELOG.md)

</div>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/site-function-dark.webp">
  <img src="docs/images/site-function-light.webp" alt="A Lambda function's page in the browser: orders-etl is failing 9 times more often since it was changed 2 days ago, with buttons to investigate, for what changed and for errors by cause; under it calls, failures, run times and cost, then a chart of the share of calls that failed, jumping after the change">
</picture>

<p align="center"><sub>One function's page: what's wrong, since when, and where to click next.</sub></p>

## What it does

- **Says why, not only that.** Hundreds of error lines become a few causes, each with the failing line, what it means and what to change.
- **Watches while you do something else.** Put functions, queues, workflows, tables and APIs on one wall, and hear about it when one fails or finishes.
- **Answers questions.** Ask "Which Lambda failed last night?" and an agent reads your account to answer, on the model you pick. Ask for a CSV or JSON and every value in it is checked against what was read. It can chain commands (`grep`, `sort`, `awk`, `jq`) over your functions' code and logs, and search every function's code at once, in a shell of its own that only reads. Upper and lower case never matter, and a mistyped name gets the closest real one. In the browser, turn an answer into a designed page to share.
- **Puts a price on it.** Estimated monthly costs, and what a change would save, with the prices used.
- **Only reads.** A fix is a command to copy. The few buttons that run something say so, and [need permissions you can leave out](https://utkarsh5026.github.io/aws-analyzer/app/permissions.html#writes).

<table>
<tr>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/site-errors-dark.webp">
  <img src="docs/images/site-errors-light.webp" alt="The Errors tab: three causes, KeyError: 'customer_id' picked, with what it means, what to do, the line it fails at and the log of a run that hit it">
</picture>

<sub><b>Errors by cause</b>, with the line and the run.</sub>

</td>
<td width="50%" valign="top">

<a href="https://utkarsh5026.github.io/aws-analyzer/app/watch.html"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/site-watch-dark.webp">
  <img src="docs/images/site-watch-light.webp" alt="The Watch tab: orders-etl needs attention since 10 minutes ago, the other four things watched are fine, a row each over the last hour">
</picture></a>

<sub><b>Watch</b>: several things on one clock. <a href="https://utkarsh5026.github.io/aws-analyzer/app/watch.html">See the 30-second video</a>.</sub>

</td>
</tr>
<tr>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/site-rds-dark.webp">
  <img src="docs/images/site-rds-light.webp" alt="The RDS and Aurora list: orders-db has 6 days until its disk is full, search-api is at 100% of its capacity, sessions-db at 93% of its connections">
</picture>

<sub><b>RDS and Aurora</b>: what runs out next.</sub>

</td>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/site-iam-dark.webp">
  <img src="docs/images/site-iam-light.webp" alt="The IAM roles page: a map of every role by who can get in and how much it can do, and the one to close first">
</picture>

<sub><b>IAM roles</b>: which one to close first.</sub>

</td>
</tr>
</table>

## Get started

You need Python 3.11 or newer. `uvx` comes with [uv](https://docs.astral.sh/uv/getting-started/installation/) and leaves your own Python alone.

```bash
uvx aws-analyzer serve                 # your account, with the sign-in the AWS CLI uses
uvx "aws-analyzer[demo]" demo          # or a made-up account: nothing reaches AWS or costs anything
```

Open the link it prints. `--profile acme-dev` and `--region eu-west-1` pick what it reads. When you aren't signed in, the page
says which command to run. With pip: `pip install aws-analyzer`, then `aws-analyzer serve`.

**On SageMaker**, run the same in JupyterLab's terminal. The link goes through your notebook's own address and sign-in.
[How that works](https://utkarsh5026.github.io/aws-analyzer/app/start.html#setup)

## Services

| Service | What it tells you | Guide |
| :------ | :---------------- | :---- |
| <img src="docs/images/aws/s3.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon S3** | What each bucket holds and costs, files previewed without a download, copies and old versions you pay for, why a request got a 403 | [App](https://utkarsh5026.github.io/aws-analyzer/app/s3.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/s3.html) |
| <img src="docs/images/aws/lambda.svg" width="20" height="20" alt="" align="absmiddle"> **AWS Lambda** | Errors grouped by cause with the failing line, logs run by run, speed, cost, and the code itself | [App](https://utkarsh5026.github.io/aws-analyzer/app/lambda.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/lambda_functions.html) |
| <img src="docs/images/aws/dynamodb.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon DynamoDB** | Throttled tables, missing backups, your items, and a query written from plain words | [App](https://utkarsh5026.github.io/aws-analyzer/app/dynamodb.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/dynamodb.html) |
| <img src="docs/images/aws/stepfunctions.svg" width="20" height="20" alt="" align="absmiddle"> **AWS Step Functions** | Where an execution stopped and why, live with its logs, beside one that worked | [App](https://utkarsh5026.github.io/aws-analyzer/app/stepfunctions.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/stepfunctions.html) |
| <img src="docs/images/aws/apigateway.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon API Gateway** | Why a call got a 403, 502 or 504, slow routes, routes anyone can call | [App](https://utkarsh5026.github.io/aws-analyzer/app/apigateway.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/apigateway.html) |
| <img src="docs/images/aws/cloudwatch.svg" width="20" height="20" alt="" align="absmiddle"> **CloudWatch Logs** | Every log group in one list, which errors are new, one request followed through every service | [App](https://utkarsh5026.github.io/aws-analyzer/app/logs.html) |
| <img src="docs/images/aws/messaging.svg" width="20" height="20" alt="" align="absmiddle"> **SQS, SNS and EventBridge** | Where a message went, what keeps a sender out, dead-letter queues | [App](https://utkarsh5026.github.io/aws-analyzer/app/messaging.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/messaging.html) |
| <img src="docs/images/aws/ecs.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon ECS** | Services that are down or short of tasks, and why a task stopped | [App](https://utkarsh5026.github.io/aws-analyzer/app/ecs.html) |
| <img src="docs/images/aws/glue.svg" width="20" height="20" alt="" align="absmiddle"> **AWS Glue jobs** | Which jobs fail or slow down, the line that broke a run, what failures cost | [App](https://utkarsh5026.github.io/aws-analyzer/app/glue.html) |
| <img src="docs/images/aws/rds.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon RDS and Aurora** | What each database runs out of first, and the queries that keep it busy | [App](https://utkarsh5026.github.io/aws-analyzer/app/rds.html) |
| <img src="docs/images/aws/redshift.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon Redshift** | Clusters that are down, full or paid for while idle | [App](https://utkarsh5026.github.io/aws-analyzer/app/redshift.html) |
| <img src="docs/images/aws/athena.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon Athena** | What queries scan and cost, why they fail, tables that return no rows | [App](https://utkarsh5026.github.io/aws-analyzer/app/athena.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/athena.html) |
| <img src="docs/images/aws/bedrock.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon Bedrock** | Which files a knowledge base can search, and a chat with the source beside each answer | [App](https://utkarsh5026.github.io/aws-analyzer/app/bedrock.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/bedrock_kb.html) |
| <img src="docs/images/aws/opensearch.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon OpenSearch** | Vector indexes in plain words, and the documents search never finds | [App](https://utkarsh5026.github.io/aws-analyzer/app/opensearch.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/opensearch.html) |
| <img src="docs/images/aws/sagemaker.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon SageMaker** | What is billing now, and why a training job or pipeline failed | [App](https://utkarsh5026.github.io/aws-analyzer/app/sagemaker.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/sagemaker_env.html) |
| <img src="docs/images/aws/iam.svg" width="20" height="20" alt="" align="absmiddle"> **IAM roles** | Who can get in, how much each role can do, why a call was denied | [App](https://utkarsh5026.github.io/aws-analyzer/app/iam.html) |
| <img src="docs/images/aws/vpc.svg" width="20" height="20" alt="" align="absmiddle"> **Amazon VPC** | Which subnets have no way out, and what NAT gateways cost | [App](https://utkarsh5026.github.io/aws-analyzer/app/vpc.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/vpc.html) |
| **The agent** | Any question about the above, in a sentence, with every number linked to the call it came from | [App](https://utkarsh5026.github.io/aws-analyzer/app/agent.html) · [Notebook](https://utkarsh5026.github.io/aws-analyzer/agent.html) |

## In a notebook

The same reports draw in a Jupyter or SageMaker cell, with the notebook's own AWS role:

```python
%pip install aws-analyzer              # "aws-analyzer[all]" adds pandas, the PDF and Excel readers, progress bars
```

```python
from aws_analyzer import LambdaView, AgentView

ui = LambdaView()
ui.help()                              # every command, grouped by task
ui.errors("orders-etl")                # one function's errors, grouped by cause
ui.explore()                           # a window to click through, in the cell

AgentView().ask("Which Lambda failed last night?")
```

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/lambda-explorer-tour-dark.webp">
  <img src="docs/images/lambda-explorer-tour-light.webp" alt="The Lambda explorer in a notebook cell: a pointer clicks through the functions, one function's logs run by run, its errors and its code">
</picture>

Each service has a View (`S3View`, `DynamoDBView`, `BedrockKBView`, ...), and its `.core` returns plain Python data instead of a
report. [`notebooks/aws_analyzer_commands.ipynb`](notebooks/aws_analyzer_commands.ipynb) has every command in a cell of its own.
[The notebook guide](https://utkarsh5026.github.io/aws-analyzer/notebook.html)

<details>
<summary><b>More</b>: another profile or region, your time zone, themes, no internet, the version on main</summary>

<br>

```python
from aws_analyzer import S3Analyzer, S3View

ui = S3View(S3Analyzer(profile="dev", region="eu-west-1"))   # another AWS profile or region
ui = S3View(mode="text", max_rows=0)                          # plain text, every row

from aws_analyzer import set_timezone, set_theme
set_timezone("Asia/Kolkata")          # times in your zone (or AWS_ANALYZER_TZ)
set_theme("soft")                     # console, soft, editorial, brand or classic (or AWS_ANALYZER_THEME)
```

A notebook without internet access can install from a bucket: `pip download aws-analyzer --no-deps -d wheels` on a
machine that has it, copy `wheels/` to S3, then `%pip install --no-index --find-links wheels aws-analyzer` in the
notebook. The [guides](https://utkarsh5026.github.io/aws-analyzer/) cover each option in full.

To try what's on `main` before it's released:

```python
%pip install --upgrade "aws-analyzer @ git+https://github.com/utkarsh5026/aws-analyzer.git@main"
```

`%pip install --force-reinstall --no-deps aws-analyzer` goes back to the latest release.

</details>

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
