---
title: "Permissions"
description: "Which AWS permissions aws-analyzer needs for each service, the four actions that change something and only when you click, and what it never does."
---

<p class="eyebrow plain">Permissions</p>

# Permissions and what it reads { #permissions }

It reads with the AWS sign-in the terminal has, and only reads. Give it the permissions of the services you want to look at: a missing one shows as a note saying which, and everything else still works.
{ .lede }

## What each service needs { #by-service }

Each guide has an IAM policy to copy, and it's the same for the browser and a notebook:

[S3](../s3.md#permissions), [DynamoDB](../dynamodb.md#permissions), [Lambda](../lambda_functions.md#permissions), [Step Functions](../stepfunctions.md#permissions), [API Gateway](../apigateway.md#permissions), [SQS, SNS and EventBridge](../messaging.md#permissions), [VPC](../vpc.md#permissions), [Athena](../athena.md#permissions), [Bedrock](../bedrock_kb.md#permissions), [OpenSearch](../opensearch.md#permissions), [SageMaker](../sagemaker_env.md#permissions).

These services are only in the browser:

| Service | What it reads with |
|---|---|
| **CloudWatch Logs** | `logs:DescribeLogGroups`, `logs:FilterLogEvents`, `logs:GetLogEvents`, `cloudwatch:GetMetricData` |
| **ECS** | `ecs:ListClusters`, `ecs:DescribeClusters`, `ecs:ListServices`, `ecs:DescribeServices`, `ecs:DescribeTaskDefinition`, `ecs:ListTasks`, `ecs:DescribeTasks`, `cloudwatch:GetMetricData`, `logs:GetLogEvents` |
| **Glue jobs** | `glue:GetJobs`, `glue:GetJob`, `glue:ListJobs`, `glue:GetJobRuns`, `glue:GetJobRun`, `glue:GetTriggers`, `cloudwatch:GetMetricData`, `logs:DescribeLogStreams`, `logs:GetLogEvents` |
| **RDS and Aurora** | `rds:DescribeDBInstances`, `rds:DescribeDBClusters`, `rds:DescribeDBMajorEngineVersions`, `rds:DescribePendingMaintenanceActions`, `rds:DescribeDBParameters`, `rds:DescribeDBClusterParameters`, `rds:DescribeEvents`, `cloudwatch:GetMetricData`, `pi:DescribeDimensionKeys`, `pi:GetResourceMetrics` |
| **Redshift** | `redshift:DescribeClusters`, `redshift:DescribeReservedNodes`, `redshift:DescribeLoggingStatus`, `redshift:DescribeEvents`, `redshift:ListRecommendations`, `redshift-serverless:ListWorkgroups`, `redshift-serverless:ListNamespaces`, `redshift-serverless:ListUsageLimits`, `cloudwatch:GetMetricData` |
| **IAM roles** | `iam:GetAccountAuthorizationDetails`, `iam:ListRoles`, `iam:GetRole`, `iam:ListAttachedRolePolicies`, `iam:ListRolePolicies`, `iam:GetRolePolicy`, `iam:GetPolicy`, `iam:GetPolicyVersion`, `iam:GenerateServiceLastAccessedDetails`, `iam:GetServiceLastAccessedDetails`, `iam:SimulatePrincipalPolicy` |

On SageMaker the sign-in is the notebook's execution role. On a notebook instance, `aws-analyzer serve` also calls `sagemaker:DescribeNotebookInstance` once at start, for the notebook's address.

## When one is missing { #missing-permission }

**When a permission is missing**, the page says which one, whose role needs it and on what, with the IAM policy to add. *Just this* allows only what was refused; *Everything for Lambda* (or the service you're on) allows all its pages read, so you ask once. *Copy a message for your admin* puts the policy in a message to send. When another policy blocks it (a service control policy, a permissions boundary), the page says so, because adding a permission isn't enough then.

## What can change something { #writes }

Three buttons run something in your account, each only when you click it. Leave their permissions out of the role and the page can only read.

| Button | Permission |
|---|---|
| A function's *Invoke* tab | `lambda:InvokeFunction` |
| A state machine's [*Start* tab](stepfunctions.md#start) | `states:StartExecution` |
| A knowledge base's [*Sync now*](bedrock.md#kb-syncs) | `bedrock:StartIngestionJob` |

!!! warning ""

    With `--allow-uploads` the page can also write to S3, which needs `s3:PutObject` and `s3:AbortMultipartUpload` on the bucket, `s3:PutObjectTagging` to copy files that have tags, and `kms:GenerateDataKey` and `kms:Decrypt` when the bucket uses its own KMS key. Anyone with the link can then upload as you, so share it with care. The [check before it starts](#permission-check) asks with `iam:SimulatePrincipalPolicy`, `iam:GetRole`, `kms:GetKeyPolicy`, `s3:GetBucketPolicy` and `s3:GetEncryptionConfiguration`; without them it says it can't tell.

## What it never does { #never }

It never changes or deletes anything in AWS by itself (the commands that do are shown to copy, and the Views only read), saves no files but the list of what you [watch](watch.md#watch), and never sends anything off the machine except to AWS and to your browser. The live streams read what the explorers' Live tabs read: Lambda's CloudWatch numbers (GetMetricData) and log lines (FilterLogEvents), an SQS queue's counts (GetQueueUrl, GetQueueAttributes; never ReceiveMessage, which would hide a message from its readers), and the SageMaker machine's own files.

## Checked before it starts { #permission-check }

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
| An S3 [upload or copy](s3.md#s3-upload) | Reading, writing, tags and the KMS key, on the real files | |
| *Invoke* a Lambda function | `lambda:InvokeFunction` on the function, or the alias or version you pick | |
| [*Start*](stepfunctions.md#start) an execution | `states:StartExecution` | Each call its states make: functions, tables, topics, queues |
| [*Sync now*](bedrock.md#kb-syncs) | `bedrock:StartIngestionJob` | Reading the files, calling the embedding model, writing to the vector store |
| A signed [*Test*](apigateway.md#api-why) call | `execute-api:Invoke` on the route, with the API's own policy | |

A state machine may never reach some of its states: they come after a choice, or only when something fails. A permission missing there is a warning, and you can still start.

??? more "How it knows, and what it can't see"

    Nothing is tried. IAM's policy simulator (`iam:SimulatePrincipalPolicy`) works out the answer from your policies, your permissions boundary and your organization's policies, for a few of the real files: one for each folder and kind of file, 8 at most. The bucket's own policy and the KMS key's are read beside it, since the simulator leaves them out.

    Lambda is asked in its own way: a *dry run*, which checks you against every policy and doesn't run the function.

    When only the tag permissions are missing, it looks at the first 200 files for tags, since a copy without tags doesn't need them.

    Except for Lambda's dry run, it can't see a policy put on your session when you signed in, or one on your network's VPC endpoint. Those can still refuse. For a role, it doesn't read the policies on what it reaches (a bucket's, a queue's), a function whose name is only known as the execution runs, or a state that borrows another role.
