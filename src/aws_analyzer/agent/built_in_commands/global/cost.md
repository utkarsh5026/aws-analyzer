---
order: 3
description: What it costs, what drives the cost, and the cheapest safe changes.
title: Cost review
services: lambda s3 bedrock_kb stepfunctions apigateway sagemaker dynamodb opensearch messaging vpc
target: optional
---
## With a target

What does the $KIND $TARGET cost, what drives that cost, and what could make it cheaper without breaking anything?

## Without one

Where does the money go in my $SERVICE? Rank what costs most, what drives it, and the cheapest safe savings, each with its estimate.

## On lambda

Use function_health and function_performance: memory against what runs use, duration, provisioned concurrency, log volume and retention.

## On s3

Use bucket_details and folder_summary: storage classes, old data in Standard, noncurrent versions, unfinished multipart uploads and missing lifecycle rules.

## On bedrock_kb

Use kb_health: the vector store behind it, how often it syncs and how much it holds.

## On stepfunctions

Use find_state_machines and state_machine_details: Standard against Express, state transitions per execution, retries that loop.

## On apigateway

Use find_apis and api_details: REST against HTTP APIs, caches, request volume.

## On sagemaker

Use sagemaker_running and sagemaker_endpoints: what's running now, its hourly price, idle endpoints and oversized instances.

## On dynamodb

Use table_details: capacity mode against traffic, unused indexes, item size, backups.

## On opensearch

Use find_vector_stores and index_details: instance types, replicas, OCUs and storage.

## On messaging

Use messaging_health and queue_details: empty receives without long polling, topics published to with no subscriptions, and request volume. EventBridge's events aren't in the estimate: say so.

## On vpc

Use vpc_details: NAT gateways' hours and GB, S3 or DynamoDB traffic paying a NAT gateway when a gateway endpoint is free, NAT gateways nothing uses, and interface endpoints.
