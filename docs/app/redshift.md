---
title: "Amazon Redshift in the browser"
description: "How to see which Redshift clusters and Serverless workgroups are down, full or unused in aws-analyzer, and what pausing one would save."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/redshift.svg" alt="" width="32" height="32"> Amazon Redshift</p>

# Redshift: is it up, and is it worth its cost? { #redshift }

Every Redshift warehouse in the region, clusters and Serverless in one list, the ones that need you first.
{ .lede }

![Redshift warehouses in the browser: a banner saying adhoc's queries are turned off because its weekly limit is used; then a line per cluster and Serverless workgroup, orders-dw whose queries wait, ml-sandbox that nobody uses, legacy-dw with a nearly full disk, each with how much it's in use, how long queries wait, its data and its cost a month](../images/browser-redshift-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![Redshift warehouses in the browser: a banner saying adhoc's queries are turned off because its weekly limit is used; then a line per cluster and Serverless workgroup, orders-dw whose queries wait, ml-sandbox that nobody uses, legacy-dw with a nearly full disk, each with how much it's in use, how long queries wait, its data and its cost a month](../images/browser-redshift-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The warehouses of a region, on demo data.
{ .muted }

Redshift is a database built for big questions over a lot of rows. AWS sells it in two ways, and they bill differently:

- A **cluster** is a set of machines, called nodes, that are yours. You pay for every hour they're on, whether or not anyone asks anything.
- A **Serverless workgroup** has no machines to pick. You pay for the compute each query uses, measured in **RPU-hours**, and nothing while it's quiet.

So the question to ask of a cluster is *are we using what we pay for?*, and of a workgroup *what stops it from spending too much?* The list answers both:

- **Status** says it in a word or two, with the reason under it: *Queries off, its limit for the week is used up*, *Queries wait, 34% of their time in line*, *Not used, nobody connected in 7 days*.
- **In use** is the share of the week's hours in which someone was connected.
- **Queries wait** is how much of queries' time went on waiting for their turn, not on working.
- **Data** is how much it stores, and for a cluster how full its disk is.

*Billed while idle* keeps the clusters that sit unused for much of the week. Click a warehouse to open its page, or paste its name, ARN or console link in the search.

## A warehouse's page { #redshift-warehouse }

How it stands in one sentence, then what to fix first.
{ .gist }

![The page of the Redshift cluster orders-dw: the verdict that it's up but queries spend 34% of their time waiting in line; waiting, CPU, disk, use and cost; its CPU hour by hour for a week; the fixes beside where its queries' time goes](../images/browser-redshift-warehouse-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of the Redshift cluster orders-dw: the verdict that it's up but queries spend 34% of their time waiting in line; waiting, CPU, disk, use and cost; its CPU hour by hour for a week; the fixes beside where its queries' time goes](../images/browser-redshift-warehouse-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A cluster whose queries queue in the daytime, on demo data.
{ .muted }

The chart shows how hard it worked, hour by hour: a cluster's CPU and disk, or the RPU-hours a workgroup used. The strip under it is empty in the hours nobody was connected. On a cluster, those gaps are money: its page says what pausing it then would save, with the command.

Under it are the fixes, worst first: a disk that's nearly full, health checks that failed, queries that wait or fail, a spending limit that's used up or missing, a public address, no encryption, no snapshots, and nodes that cost less for the same size.

*Events* is what Redshift wrote about a cluster in the last 14 days. *Settings* has its address, network, roles, snapshots and limits.

## Which queries are slow { #redshift-queries }

A slow query either waited for its turn or had a lot to do, and the fix is different.
{ .gist }

![The Queries tab of orders-dw: where queries' time went with waiting in red, how long they take, what Redshift's Advisor suggests with the SQL to copy, and questions to ask the database](../images/browser-redshift-queries-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The Queries tab of orders-dw: where queries' time went with waiting in red, how long they take, what Redshift's Advisor suggests with the SQL to copy, and questions to ask the database](../images/browser-redshift-queries-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

Where queries' time went, on demo data.
{ .muted }

When waiting is a big part, more queries arrive at once than the warehouse runs side by side, so tuning one query won't help much. When it's small, look at the queries and their tables. That's what Redshift's own Advisor does: its suggestions are here with the SQL to copy.

CloudWatch only has totals. Which query was slow, and whose it was, is known by the database alone, so *Ask the database* has the SQL for it.

!!! tip "Worth knowing"

    The page never runs a query. It would need a database login, and on Serverless every query is billed. Copy the SQL into Redshift's query editor instead. Without the `sys:monitor` role you see only your own queries there.

??? more "What it reads, and what it costs"

    It reads each warehouse's settings, which is free, and a week of its CloudWatch numbers ($0.01 per 1,000 metrics).

    Costs are estimates from us-east-1 list prices. If you reserved nodes you pay less, and the page says so. Redshift Spectrum, extra concurrency scaling and snapshots you keep aren't in them. A paused cluster's cost shows as not known: only its storage is billed, and CloudWatch says how much that is only while it runs.

    It only reads: nothing here pauses, resizes or changes a warehouse. Fixes are commands to copy. In a script, `GET /api/redshift/warehouses?step=usage` answers the list, and `GET /api/redshift/warehouse?ref=cluster/orders-dw` a warehouse's page.
