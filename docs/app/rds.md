---
title: "Amazon RDS and Aurora in the browser"
description: "How to see which RDS and Aurora databases are filling up, slow or out of connections in aws-analyzer, and which queries keep them busy."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/rds.svg" alt="" width="32" height="32"> Amazon RDS and Aurora</p>

# RDS and Aurora: is it full, slow or out of connections? { #rds }

Every database in the region, instances and Aurora clusters in one list, the ones about to run out of something first.
{ .lede }

![RDS databases in the browser: three drums for what runs out next, orders-db with 6 days until its disk is full, search-api at 100% of its capacity and sessions-db at 93% of its connections, beside the bill split by database; then a line per database with how much it uses of its storage, connections, memory, CPU and disk speed](../images/browser-rds-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![RDS databases in the browser: three drums for what runs out next, orders-db with 6 days until its disk is full, search-api at 100% of its capacity and sessions-db at 93% of its connections, beside the bill split by database; then a line per database with how much it uses of its storage, connections, memory, CPU and disk speed](../images/browser-rds-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The databases of a region, on demo data.
{ .muted }

A database runs on a machine of a fixed size, so nearly everything that goes wrong with it is one of a few things running out:

- **Storage**: a full disk stops the database until it's given more.
- **Connections**: each one takes memory, so there's a most it allows. Past it, new ones are refused.
- **Memory**: what doesn't fit is read from disk, which is far slower.
- **CPU** and **disk speed**: past their most, queries queue.
- **Capacity**: how far Aurora Serverless may scale up.

**Runs out next** puts the most urgent on top, each as a drum filled as far as it's used. Under it, a line per database says how much it uses of each limit in its busiest hours of the last 7 days (or the [days you pick](around.md#time)), in red where there's little left. **Status** says what that means: *Filling up, full in about 6 days*, *Few connections left, 93% used*, *Not used, nobody connected in 7 days*.

*Near a limit* keeps the ones that need room soon. Click a database to open its page, or paste its name, ARN or console link in the search.

## A database's page { #rds-database }

How it stands in one sentence, then everything it could run out of, side by side.
{ .gist }

![The page of the PostgreSQL database orders-db: the verdict that its disk is full in about 6 days at this rate; every limit in a list with its week as a small line; a drum 89% full beside its disk hour by hour, drawn on to the day it's full; the fixes beside the statements that keep it busy](../images/browser-rds-database-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of the PostgreSQL database orders-db: the verdict that its disk is full in about 6 days at this rate; every limit in a list with its week as a small line; a drum 89% full beside its disk hour by hour, drawn on to the day it's full; the fixes beside the statements that keep it busy](../images/browser-rds-database-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A database whose disk fills, on demo data.
{ .muted }

Click a limit to see it hour by hour. The drum and the chart share one scale: the rim is the most the database may use, and the level is how much it does when it's busiest. A disk that fills is drawn on to the day it's full. The dots under the chart are what RDS wrote about it, such as a failover. An Aurora cluster has a line per instance.

Under it are the fixes, worst first, each with its command: a disk to grow, connections or memory that run short, a copy that falls behind, a version past its support, no backups, a public address, a certificate that ends, and an instance twice the size it needs.

!!! tip "Worth knowing"

    A version past its standard support still runs, but AWS bills it for every vCPU, every hour. On a small database that can cost more than the database. Its page says how much, and which versions it can move to.

*Events* is what RDS wrote about it in the last 14 days, and the updates that wait. *Settings* has its address with the command to connect, its disk, backups, network and roles, and opens its logs when it sends them to CloudWatch.

## Which queries keep it busy { #rds-queries }

When its queries wait their turn, which statement is behind it, and what to try first.
{ .gist }

![The Queries tab of orders-db: one statement is 58% of its load, mostly reading the disk; a day of its load stacked by what sessions waited for, over the line of its 2 vCPUs in working hours; the statements behind it by their share, and beside them the one picked with how often it runs, where its time goes and what would help](../images/browser-rds-queries-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The Queries tab of orders-db: one statement is 58% of its load, mostly reading the disk; a day of its load stacked by what sessions waited for, over the line of its 2 vCPUs in working hours; the statements behind it by their share, and beside them the one picked with how often it runs, where its time goes and what would help](../images/browser-rds-queries-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

What kept a database busy over the last day, on demo data.
{ .muted }

*Load* is how many sessions were working or waiting at the same moment. The dashed line is the database's vCPUs, the most it can run at once, so when the load is above it (in red) some of them wait. The colours say why it's slow: reading the disk, using the CPU, or waiting for a lock another statement holds.

Click a statement to draw its own part of the load as the dark line. Beside the list is how often it runs, how long each run takes, what usually helps, and how busy the worst moment would be without it. If that brings the load under the line, fix the statement before you pay for a bigger instance. *See how it runs* has its `EXPLAIN` to copy, which shows the plan without running it.

This comes from Performance Insights, which RDS records when it's turned on. A week of it is free. Where it's off, the tab has the command that turns it on. Statements come with their values taken out, so no customer's data is on the page.

*Ask the database* has SQL to copy for what only the database knows: who holds the connections, what's been running longest, what blocks what, and which tables take the space.

??? more "What it reads, and what it costs"

    It reads each database's settings, which is free, and a week of its CloudWatch numbers ($0.01 per 1,000 metrics). The most connections it allows is worked out from its parameter group, so it's marked *about*.

    Costs are estimates from us-east-1 list prices. With reserved instances you pay less. Backups past the free size, data sent out and CPU credits aren't in them. An engine with no price here, such as Oracle or SQL Server, shows its cost as not known.

    It never signs in to a database or runs SQL, and nothing here starts, stops or changes one. Fixes are commands to copy. In a script, `GET /api/rds/databases?step=usage` answers the list, `GET /api/rds/database?ref=instance/orders-db` a database's page, and `GET /api/rds/load?ref=instance/orders-db` its statements and its load over time.
