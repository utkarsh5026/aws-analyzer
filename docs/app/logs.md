---
title: "CloudWatch Logs in the browser"
description: "How to read every CloudWatch log group in one list in aws-analyzer: search by word or JSON field, see which errors are new, follow one request through every service, and see what logs cost."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/cloudwatch.svg" alt="" width="32" height="32"> CloudWatch Logs</p>

# CloudWatch Logs: every log in one place { #logs }

*CloudWatch Logs* shows what everything you run just wrote in one place, which errors are new, and where one request went.
{ .lede }

<div class="quick" markdown>

Questions it answers
{ .qgroup }

-   [What did everything I run just log, and what keeps failing?](#logs) <span class="how">CloudWatch Logs</span>
-   [Where did this request go?](#logs-request) <span class="how">*Follow a request*, there</span>
-   [What do my logs cost?](#log-groups) <span class="how">its Log groups tab</span>

</div>

![CloudWatch Logs in the browser, on its Lines tab: a search box, the last hour, Live, and chips for Errors only and each kind of log group; a verdict that counts the error lines, their log groups and the problems behind them; When it went wrong, red bars for the errors over the hour with a row of dots under them for each error, some marked New; then the lines of every service in one list, beside Fields to filter by](../images/browser-logs-light.webp#only-light){ width="1280" height="1400" loading=lazy }
![CloudWatch Logs in the browser, on its Lines tab: a search box, the last hour, Live, and chips for Errors only and each kind of log group; a verdict that counts the error lines, their log groups and the problems behind them; When it went wrong, red bars for the errors over the hour with a row of dots under them for each error, some marked New; then the lines of every service in one list, beside Fields to filter by](../images/browser-logs-dark.webp#only-dark){ width="1280" height="1400" loading=lazy }

The last hour of every busy log group, on demo data.
{ .muted }

Everything on AWS that writes a log writes it to CloudWatch, but each function, container and API gets a **log group** of its own, and AWS's console opens one at a time. When an order fails somewhere between an API, a function and a container, the lines that explain it are in three places. This page reads them together.

- **When it went wrong** has a row for each error, with a dot whenever it was logged. *New* means it wasn't logged in as much time before. The same error counts once: IDs, times and numbers don't make two errors different. Click one to see only its lines.
- **Drag across the bars** to look at one stretch, then *Read only this time* to read that stretch by itself.
- **Kinds of line** sorts thousands of lines into what they say, with how often each was written. Hide the noisy ones, or look at the rarest first.
- **Fields to filter by** counts the values in JSON lines, and puts first the ones the errors share. Click one to search for it.
- **Each line's badge** is its level: red for an error, amber for a warning, green for something that worked, blue for information, violet for debug detail. Request and trace IDs are in violet, to spot and follow.
- **A click on a line** opens the whole message, its fields and the lines around it. <kbd>↑</kbd> and <kbd>↓</kbd> go from line to line.
- **Live** adds new lines as they're written, every 10 seconds, from up to 10 log groups, for 15 minutes. *Pause* holds the list still while you read, and says how many lines are waiting. Stop it and the lines stay; start it again and it goes on where it stopped.

Without a choice, it reads the 25 log groups that were sent the most lines this week. Narrow it to a kind (Lambda, ECS, RDS...), or tick the ones you want in *Log groups*. The search, the time and the log groups are in the address, so a link brings back the same view.

??? more "What you can type in the search"

    All the words must be in a line, in any case.

    | Type | To find |
    | --- | --- |
    | `timeout orders` | lines with both words |
    | `"timed out"` | the words together |
    | `-retrying` | lines without the word |
    | `denied OR throttled` | lines with either |
    | `status:504` | JSON lines whose `status` is 504 |
    | `duration>1000` | JSON lines whose `duration` is over 1000 (also `>=`, `<`, `<=`) |
    | `user.plan:"free trial"` | a field inside another, with a space in its value |
    | `-status:200` | leaves those lines out |

??? more "What it reads, and what it can miss"

    It asks CloudWatch's `FilterLogEvents` for each log group's newest lines, a slice of time at a time, going back until it has the whole time or enough lines. A busy log group can hold more than that: its errors are then read further back on their own, so they're all counted, and the page says from where its other lines are missing. If even the errors were too many, the count says *At least*. A log group that couldn't be read says why.

    `FilterLogEvents` and `GetLogEvents` cost nothing. It doesn't use Logs Insights, which bills each GB it scans, or Live Tail, which bills by the minute. Log groups in the Infrequent Access class (now called Essentials) can't be read this way; they're listed, with their cost, and marked.

    A line counts as an error by its level (`ERROR`, `"level": "error"`), an exception's name, a timeout, or an HTTP 5xx status. It counts as *OK* only when its level is `SUCCESS` or it logs an HTTP 2xx status; what its words say never makes it one.

## Follow one request { #logs-request }

Paste a request's ID, or click *Follow this request* on a line, to see where it went and where it failed.
{ .gist }

![The Follow a request tab: a request's ID, a verdict that says it failed in checkout-api 30 seconds in; Where it went, a bar for checkout-api and one for payments-worker on one clock with 29 seconds of nothing logged shaded; then its five lines in order, each with how far into the request it was written](../images/browser-logs-request-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The Follow a request tab: a request's ID, a verdict that says it failed in checkout-api 30 seconds in; Where it went, a bar for checkout-api and one for payments-worker on one clock with 29 seconds of nothing logged shaded; then its five lines in order, each with how far into the request it was written](../images/browser-logs-request-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A payment that failed, on demo data.
{ .muted }

Every log group that wrote about the request gets a bar on one clock, so you see which service was busy when. The longest silence is shaded: it's usually where the time went. Below, its lines are in order, each with how far into the request it was written. Without an ID, the tab lists the requests that failed in the last day.

??? more "How it follows a request"

    It searches up to 50 log groups for the ID. When a line that names it also names another request, correlation or trace ID, it searches for that one too, and says so under *How it was followed*. A Lambda run it finds is read whole, since a function's own lines rarely repeat the ID. A service that logs none of these IDs can't be found.

## What logs cost { #log-groups }

The *Log groups* tab says what each log group keeps, for how long, and what that costs, the dearest first.
{ .gist }

![The Log groups tab: a verdict that says what logs cost a month and that 12 log groups keep every line for ever; the number of log groups, what they store and cost; a line per log group with how long it keeps lines, its size, a week of lines and its cost, /ecs/checkout-api opened on the aws logs put-retention-policy command that deletes old ones](../images/browser-log-groups-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Log groups tab: a verdict that says what logs cost a month and that 12 log groups keep every line for ever; the number of log groups, what they store and cost; a line per log group with how long it keeps lines, its size, a week of lines and its cost, /ecs/checkout-api opened on the aws logs put-retention-policy command that deletes old ones](../images/browser-log-groups-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The log groups on demo data, the dearest one open.
{ .muted }

A log group keeps every line for ever unless it's told not to, so its bill only grows. Each one that does has the `aws logs put-retention-policy` command to copy, which deletes lines older than the days you give; the page never runs it. The cost is an estimate from us-east-1 list prices: storage, plus what a week of new lines comes to in a month. The week's numbers are CloudWatch metrics, two for each log group, which cost $0.01 per 1,000 to read.
