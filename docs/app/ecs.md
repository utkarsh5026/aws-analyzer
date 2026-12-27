---
title: "Amazon ECS in the browser"
description: "How to see which ECS services are down or short of tasks in aws-analyzer, why a task stopped, and what Fargate costs."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/ecs.svg" alt="" width="32" height="32"> Amazon ECS</p>

# ECS: which services are down, and why { #ecs }

Every ECS service in the region, whichever cluster it's in, the ones in trouble first.
{ .lede }

![ECS in the browser: a banner saying prod/search-indexer can't find room for a task; then a line per service, search-indexer down with 0 of 2 tasks, checkout-api short of tasks after running out of memory, staging's checkout-api with a failed deployment, each with its tasks as squares, its CPU and memory at their highest and its cost a month](../images/browser-ecs-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![ECS in the browser: a banner saying prod/search-indexer can't find room for a task; then a line per service, search-indexer down with 0 of 2 tasks, checkout-api short of tasks after running out of memory, staging's checkout-api with a failed deployment, each with its tasks as squares, its CPU and memory at their highest and its cost a month](../images/browser-ecs-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The services of two clusters on demo data.
{ .muted }

An ECS **service** keeps a number of copies of your container running, each copy a **task**. When a task dies, ECS starts another, so a broken service can look busy while nothing works. This page says which services have fewer tasks than they should, and why.

- **Status** says it in a word or two, with the reason under it: *Down, no room for its tasks*, *Short of tasks, ran out of memory*, *Deployment failed, couldn't pull the image*.
- **Tasks** draws each one as a square: filled is running, dashed is starting, red is missing.
- **CPU and memory, highest** are the most any hour of the last 7 days, or of the [days you pick](around.md#time), reached, as a share of what a task has. Memory at 100% gets a task killed.
- **$ / month** is Fargate's price for the tasks it wants now, running all month. A service on your own EC2 instances has none: it costs what the instances do.
- **Tasks run on their own**, under the list, are the ones no service keeps: a scheduled job, a migration. Click one to see how it ended and what it logged.

Click a service to open its page, or paste its ARN or console link in the search.

## A service's page { #ecs-service }

Whether it's up in one sentence, then what to fix first.
{ .gist }

![The page of the ECS service checkout-api: the verdict that only 2 of 4 tasks run because its tasks ran out of memory; tasks running and failed, memory at 100%, CPU and cost; memory climbing to its limit over 7 days, with a mark where each version began; the fixes beside its versions and what it costs](../images/browser-ecs-service-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of the ECS service checkout-api: the verdict that only 2 of 4 tasks run because its tasks ran out of memory; tasks running and failed, memory at 100%, CPU and cost; memory climbing to its limit over 7 days, with a mark where each version began; the fixes beside its versions and what it costs](../images/browser-ecs-service-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The Overview of a service whose new version runs out of memory, on demo data.
{ .muted }

The chart puts CPU and memory against what a task has, with a mark where each version began, so you can see whether a new version changed something. Under it are the fixes, worst first: tasks that fail, a failed deployment, an environment variable that looks like a password in plain text, a container that keeps no logs, or a task bigger than it needs to be, with what a smaller one would save.

*Events* has each deployment and what ECS itself wrote about the service. *Settings* has its containers, images, network and roles, with the names of its environment variables and secrets, never a value.

## Why a task stopped { #ecs-tasks }

Each stopped task says why in plain words, and opens to the last lines it wrote.
{ .gist }

![The Tasks tab: six tasks that ran out of memory, the newest open on what that means, what to do and the last lines it wrote, a price cache growing to 987 MB; then the two running](../images/browser-ecs-tasks-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The Tasks tab: six tasks that ran out of memory, the newest open on what that means, what to do and the last lines it wrote, a price cache growing to 987 MB; then the two running](../images/browser-ecs-tasks-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A task that ran out of memory, and what it logged last, on demo data.
{ .muted }

ECS's own words ("Essential container in task exited") rarely say what happened, so the page works it out from the exit code and the reason: it ran out of memory, crashed, couldn't pull its image, couldn't read a secret, or failed its health check. Stops that are routine, such as a deployment replacing a task, are listed apart.

!!! tip "Worth knowing"

    ECS forgets a stopped task after about an hour, and keeps a service's last 100 messages. A task that failed last night isn't here, but its lines are still in its log group: *All its logs* opens it in [CloudWatch Logs](logs.md#logs).

??? more "What it reads, and what it costs"

    The list reads each cluster's services, their task definitions and the tasks that stopped lately, which is free, then two CloudWatch metrics per service ($0.01 per 1,000). A task's last lines are read only when you open it, from the log group its `awslogs` settings name; a container that sends its logs elsewhere says so.

    Costs are estimates from us-east-1 list prices for vCPU, memory and extra storage. Load balancers, data transfer and public addresses aren't in them, and Fargate Spot is shown at the on-demand price, which is more than you pay.

    It only reads: nothing here starts, stops or changes a service or a task. In a script, `GET /api/ecs/services?step=usage` answers the list, `GET /api/ecs/service?ref=prod/checkout-api` a service's page and `GET /api/ecs/task-log?cluster=prod&task=<id>` a task's last lines.
