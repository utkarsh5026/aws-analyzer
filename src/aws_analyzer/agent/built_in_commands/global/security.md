---
order: 4
description: Exposure, permissions and settings worth tightening, read-only.
title: Security review
services: lambda s3 bedrock_kb stepfunctions apigateway sagemaker dynamodb opensearch messaging vpc
target: optional
---
## With a target

Review the security of the $KIND $TARGET: who and what can reach it, whether anything is public or broader than it needs to be, secrets in the wrong place, and encryption.

## Without one

Review the security of my $SERVICE: anything public or exposed, permissions broader than needed, secrets in the wrong place, encryption and logging gaps. Worst first.

## On lambda

Use function_details: resource policies open to everyone, function URLs without auth, secrets in environment variable names, the execution role; search_code for hard-coded keys.

## On s3

Use bucket_details: Block Public Access, bucket policy and ACLs, encryption, versioning, access logging.

## On bedrock_kb

Use kb_health and kb_files: what the data sources hold and who the role lets read them.

## On stepfunctions

Use state_machine_details: its role, logging, and inputs passed on to other services.

## On apigateway

Use api_details: routes without an authorizer, API keys, throttling, access logs.

## On sagemaker

Use sagemaker_running and sagemaker_endpoints: network isolation, root access, internet access, encryption; search_notebook_files for keys in notebooks.

## On dynamodb

Use table_details: encryption key, point-in-time recovery, deletion protection.

## On opensearch

Use find_vector_stores: access policies, network and encryption settings.

## On messaging

Use messaging_health, queue_details and topic_details: queues without encryption, keys SNS and EventBridge can't use, subscriptions to addresses outside the company. Say that the tools don't show a whole access policy.

## On vpc

Use vpc_security: rules open to the whole internet and what uses them, then flow logs from vpc_details. Say that network ACLs aren't read.
