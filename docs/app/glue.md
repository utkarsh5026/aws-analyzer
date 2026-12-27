---
title: "AWS Glue jobs in the browser"
description: "How to see which Glue jobs fail, why a run failed with the line of the script, and what each job costs, in aws-analyzer."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/glue.svg" alt="" width="32" height="32"> AWS Glue jobs</p>

# Glue jobs: which are failing, and why { #glue-jobs }

Every Glue job in the region, the ones in trouble first, with what they cost.
{ .lede }

![Glue jobs in the browser: a banner saying orders-daily-etl fails because the column discount_code isn't there; then a line per job, orders-daily-etl failing 8 runs in a row, inventory-snapshot on a Glue version that's gone, clickstream-sessions failing sometimes, ml-features-build slower than usual, each with its newest runs as bars, what starts it, how long it takes and its cost a month](../images/browser-glue-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![Glue jobs in the browser: a banner saying orders-daily-etl fails because the column discount_code isn't there; then a line per job, orders-daily-etl failing 8 runs in a row, inventory-snapshot on a Glue version that's gone, clickstream-sessions failing sometimes, ml-features-build slower than usual, each with its newest runs as bars, what starts it, how long it takes and its cost a month](../images/browser-glue-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The jobs of a region, on demo data.
{ .muted }

A Glue **job** is a script AWS runs for you on machines it calls **workers**. This page says which jobs work, and what the others need.

- **Status** says it in a word or two, with the reason under it: *Failing, 8 runs in a row*, *Can't run, Glue 2.0 is gone*, *Slower than usual*, *Switched off, its trigger is off*.
- **Newest runs** draws each run as a bar, as tall as it took: green worked, red failed, outlined is still going.
- **Starts** is the trigger in words: *every day at 02:15 UTC*, *after partner-feed-load*. *Nothing in Glue* means a person or another service starts it.
- **$ / month** is an estimate, from what its runs cost over the last 7 days, or the [days you pick](around.md#time).

Click a job to open its page, or paste its name, ARN or console link in the search. Tables and crawlers are on [Athena & Glue](athena.md#athena).

## A job's page { #glue-job }

Whether it works in one sentence, then what to fix first.
{ .gist }

![The page of the Glue job orders-daily-etl: the verdict that its last 8 runs failed because the column discount_code isn't there; runs, failed runs, how long one takes and what it costs; a bar per run, three that worked and eight short red ones; the fixes beside what starts it](../images/browser-glue-job-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of the Glue job orders-daily-etl: the verdict that its last 8 runs failed because the column discount_code isn't there; runs, failed runs, how long one takes and what it costs; a bar per run, three that worked and eight short red ones; the fixes beside what starts it](../images/browser-glue-job-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A job that broke when its script was saved, on demo data.
{ .muted }

The chart has a bar for each run, against how long one usually takes. Click a bar to open that run, or pick another time: Glue remembers runs for 90 days.

Under it are the fixes, worst first: each reason runs fail, with what those runs cost; what changed just before it began to fail; retries that never help; a Glue version that's out of support; a timeout that lets a stuck run bill for two days; a password in plain text. A job with metrics on also says when it pays for workers it doesn't use, with how many to try.

*Runs* lists them all, by outcome or by reason. *Settings* has its script, workers, role and connections, and the names of its arguments. Values you set yourself are never shown.

## Why a run failed { #glue-run }

The error in plain words, the line of the script it names, and the lines of its log that say so.
{ .gist }

![The page of one failed Glue run: it failed because the column discount_code isn't there; how long it took, its cost and workers; Glue's own message with a link to line 41 of the script; what to do, and beside it the last run that worked and what changed since](../images/browser-glue-run-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of one failed Glue run: it failed because the column discount_code isn't there; how long it took, its cost and workers; Glue's own message with a link to line 41 of the script; what to do, and beside it the last run that worked and what changed since](../images/browser-glue-run-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A run that failed, on demo data.
{ .muted }

Spark's errors are long and wrapped in Java's, so the page picks out what matters: ran out of memory, a missing column or table, no permission, nothing to read, a library that isn't installed. Beside it is the last run that worked, and what changed since.

Its log opens at the end, with the lines that say what went wrong marked. With `--enable-metrics` on the job, a chart shows how much memory and CPU the run used.

!!! tip "Worth knowing"

    Glue doesn't record what was changed, only when a job was last saved. The page can say *the job's settings or script were saved* between the run that worked and the one that didn't, but a script replaced straight in S3 leaves no trace here.

??? more "What it reads, and what it costs"

    The list reads the jobs, their triggers and their newest runs, which is free. A job's page also reads the CloudWatch metrics of its newest measured run, and a run's page its own ($0.01 per 1,000 metrics). A log is read only when you open its run.

    Costs are estimates from us-east-1 list prices per DPU-hour, billed by the second with a one-minute minimum. S3, data transfer, logs and crawlers aren't in them.

    It only reads: nothing here starts, stops or changes a job. Fixes are commands to copy. In a script, `GET /api/glue/jobs?step=runs` answers the list, `GET /api/glue/job?name=orders-daily-etl` a job's page, and `GET /api/glue/run?job=orders-daily-etl&run=<id>` a run's.
