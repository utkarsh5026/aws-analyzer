---
order: 5
description: Numbers off their normal against yesterday and last week, and alarms firing.
title: What's unusual
services: lambda s3 bedrock_kb stepfunctions apigateway sagemaker dynamodb opensearch messaging
toolkits: cloudwatch
target: optional
---
## With a target

Is anything about the $KIND $TARGET unusual right now? Compare its numbers with the same hour yesterday and last week (compare_metric), check its alarms (find_alarms), and say what's off and since when.

## Without one

Is anything unusual in my $SERVICE right now? Start with the alarms firing (find_alarms), then compare the busiest or most important resources' numbers with yesterday and last week (compare_metric).
