---
order: 1
description: What needs attention now, worst first, and what to do about each.
title: Health check
services: lambda s3 bedrock_kb stepfunctions apigateway sagemaker dynamodb opensearch messaging vpc
target: optional
---
## With a target

Check the health of the $KIND $TARGET: is it working as it should right now, and what needs attention?

## Without one

Check the health of my $SERVICE: which need attention now, worst first, and why?

## On lambda

Start with function_health over the last 24 hours: failures, throttles, runs near their timeout and runtimes near end of support; then function_errors for the worst one.

## On s3

Use bucket_details for each bucket: public access, encryption, versioning without lifecycle rules, unfinished multipart uploads and notifications that point nowhere.

## On bedrock_kb

Use kb_health and kb_syncs: failed or stale syncs, files that failed to index or changed since the last sync.

## On stepfunctions

Use find_state_machines and state_machine_failures over the last 24 hours: what fails, where, and the Lambda run behind a failed step.

## On apigateway

Use find_apis and api_errors over the last 24 hours: 4xx and 5xx rates, latency near the 29 s limit, stages without access logs.

## On sagemaker

Use sagemaker_running, training_jobs (failed ones) and sagemaker_endpoints (errors, idle ones still billed).

## On dynamodb

Use find_tables and table_details: throttling, capacity mode against traffic, backups and point-in-time recovery.

## On opensearch

Use find_vector_stores, store_indexes and index_details: cluster health, replicas, and indexes whose vectors look wrong (check_vectors).

## On messaging

Use messaging_health and dead_letters: messages waiting unread or close to expiring, failed deliveries, senders a policy keeps out; then why the readers of a queue with dead letters fail.

## On vpc

Use find_vpcs, then vpc_details on each VPC where something runs: subnets with no way out and what's stranded there, security groups open to the internet, addresses running out.
