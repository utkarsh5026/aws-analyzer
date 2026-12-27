---
order: 2
description: What it is, what it does, what it's wired to and how it's set up, in plain words.
title: Explain it
services: lambda s3 bedrock_kb stepfunctions apigateway sagemaker dynamodb opensearch messaging vpc
target: optional
---
## With a target

Explain the $KIND $TARGET to someone new to it: what it is for, what it does, what calls it and what it calls, how it's set up, and anything surprising about it.

## Without one

Give me a map of my $SERVICE: what's there, what each one seems to be for, how they connect, and which matter most.

## On lambda

Use function_details for settings and triggers, function_code / function_source for what the handler does, and caller_limits for what calls it.

## On s3

Use bucket_details and folder_summary: what's stored where, file types, how it's laid out, and s3_triggers for what reacts to uploads.

## On bedrock_kb

Use kb_health, kb_files and kb_syncs: its data sources, how files are chunked and indexed, the model and vector store behind it.

## On stepfunctions

Use state_machine_details: its states in order, the services each calls, retries, catches and timeouts.

## On apigateway

Use api_details: its routes, what each integrates with, authorizers and stages.

## On sagemaker

Use sagemaker_running, training_jobs, sagemaker_endpoints and sagemaker_pipelines.

## On dynamodb

Use table_details and table_shape: keys, indexes and the query each serves, item shapes and sizes.

## On opensearch

Use store_indexes and index_details: mappings, vector fields, dimensions and engine.

## On messaging

Use follow_message from it: what sends to it, every hop after it and what reads it in the end; then queue_details, topic_details or rule_details for its settings.

## On vpc

Use vpc_details and vpc_subnets: what runs in it, which subnets are public, how each private one gets out, and which endpoints keep traffic inside.
