---
title: "Finding your way"
description: "How to find things in aws-analyzer: the search on Home, Ctrl K, tabs, what needs attention per service, running a command, next steps, colours and what moves."
---

<p class="eyebrow plain">Finding your way</p>

# Find anything, and keep it open

Search one service at a time, see what needs attention as you open it, and keep each thing you find in a tab of its own.
{ .lede }

<div class="quick" markdown>

Questions it answers
{ .qgroup }

-   [How do I find a function or a bucket?](#search) <span class="how">the search on Home</span>
-   [Why one service at a time?](#search) <span class="how">only what you pick is read</span>
-   [What can I see before opening it?](#look) <span class="how">the quick look</span>
-   [What needs fixing in a service?](#attention) <span class="how">open its page</span>
-   [Can I keep several open?](#tabs) <span class="how">tabs</span>
-   [What did the upgrade bring?](#whats-new) <span class="how">the gift button</span>
-   [How do I run a command?](#run) <span class="how">a form, or type the call</span>
-   [How long will it take? Can I stop it?](#jobs) <span class="how">the progress line, ■ Stop</span>
-   [A report is long: can I skip to a part?](#parts) <span class="how">the list of parts beside it</span>
-   [Can I run a report's next step?](#next) <span class="how">Run beside it</span>
-   [How do I jump to something quickly?](#find) <span class="how">Ctrl K</span>
-   [Is there a dark mode, or other colours?](#tabs) <span class="how">Light, Dark or Auto, and Colours</span>

</div>

## Search one service at a time { #search }

The home page is a search box: pick a service in the box or from the tiles under it, type part of a name, and open what it finds.
{ .gist }

Only the service you pick is read, with the one listing call its report would make anyway (Lambda's ListFunctions, S3's ListBuckets, DynamoDB's ListTables, ...). The server keeps the names for an hour, so searching again, from any tab, asks AWS nothing; ↻ Read again reads them afresh.

- **Services already read** carry a green dot on their tile with how many names they hold, and their matches show under the results as *from memory · no new reads*.
- **Services not read yet** say so on their tile: reading one is always a click you chose.
- **What you typed** is highlighted in each name found.
- **Pasting** an `s3://` path, an ARN or a console link picks its service and searches for its name. A path to a file or folder in S3 is the first result: Enter opens it in the S3 browser. When it's in another region than the one being read, a line says so. A whole ARN works in Ctrl K and in each service's list too.
- **↑ ↓ and Enter** open a match from the keyboard, even when pressed before the names have arrived. A Lambda function opens [its own page](lambda.md#function); anything else, until it has a page of its own, opens its service's main report for it (`bucket_info`, `table_info`, ...).

Search covers Lambda, S3, DynamoDB, Step Functions, API Gateway, and SQS queues and SNS topics. The other services' commands are under *Every command, by service*, at the bottom of the page.

## A quick look before you open it { #look }

The result you pick shows a preview beside the results, made from what's already been read: it asks AWS nothing.
{ .gist }

Click a line, or move with ↑ ↓, and the quick look shows what the listing said about it (a function's runtime, handler, memory, timeout and last change; a bucket's region and when it was made; an API's kind and ID), and what its service's check found about it, when the service has been checked. A service not checked yet says so, with a link to its page. Open (or Enter) shows its page or report in this tab, ↗ New tab in another, and *Copy as cell* copies the same report as a line for a notebook (`ui.function_info('orders-etl')`).

## What needs attention, per service { #attention }

Opening a service's page checks it, and only it: the page leads with what needs attention there. Most services (Lambda, Bedrock knowledge bases, OpenSearch, Athena, ...) open straight on a page of their own that says it, and S3 says it in *Analytics* while no bucket is open.
{ .gist }

![S3's Analytics with no bucket open: the path All buckets with Files and Analytics beside it, Analytics on; a strip of numbers and a map of every bucket by what it stores; then Needs attention in S3, 3 warnings, and each warning with what it means and the buckets it names: turn on Block Public Access for the account, turn on default encryption, expire old versions](../images/browser-attention-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![S3's Analytics with no bucket open: the path All buckets with Files and Analytics beside it, Analytics on; a strip of numbers and a map of every bucket by what it stores; then Needs attention in S3, 3 warnings, and each warning with what it means and the buckets it names: turn on Block Public Access for the account, turn on default encryption, expire old versions](../images/browser-attention-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

S3's Analytics of every bucket says what its check found; each bucket's name opens its page.
{ .muted }

The check is the service's own overview, the report you'd run first in a notebook: S3's `overview()`, Step Functions' and SQS / SNS / EventBridge's `overview()`, and so on. The page shows its verdict and cards, then every warning and note, worst first, each naming the resources it's about. *See the whole report* shows that report without running it again, and ↻ Check again runs it afresh. The server keeps a check for 15 minutes.

A warning that several resources share is one line, with each one's AWS command under it and a Copy button beside each. A service with nothing in it says so ("No S3 buckets"), and where else to look, rather than that its checks passed.

Home's *Checked so far* lists the services checked and what each found, and says how many haven't been checked: nothing is read until you open a service.

??? more "What a check reads, and what it costs"

    The same as the overview it runs, in a notebook: S3's reads each bucket's settings and size, Step Functions' each state machine's CloudWatch numbers. CloudWatch's GetMetricData is the one call that costs anything, a fraction of a cent for most accounts; each report's note says how many metrics it read.

## Jump anywhere with Ctrl K { #find }

Ctrl K (⌘K on a Mac) finds a name already read, or any command of any service, without asking AWS.
{ .gist }

![Ctrl K open over a function's page: orders typed, and the functions whose names hold it, orders-etl first, each with its service's icon](../images/browser-find-light.webp#only-light){ width="1280" height="800" loading=lazy }
![Ctrl K open over a function's page: orders typed, and the functions whose names hold it, orders-etl first, each with its service's icon](../images/browser-find-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

Ctrl K with *orders* typed: the functions whose names were read earlier.
{ .muted }

## Tabs, and light or dark { #tabs }

What you open stays open in a tab along the top, and the tabs come back when you reload the page.
{ .gist }

Opening something from Home adds a tab; moving inside a tab (a next step, another command) keeps to it, and ↗ New tab beside a result opens one more. A tab is named for what it shows (`orders-etl`, or `orders-etl · errors` for another of its commands); ✕ closes it, and Home and [Watch](watch.md#watch) are always there. Past twenty tabs, the oldest closes to make room.

Tabs narrow as you open more. The ones that still don't fit wait in the list at the end of the row, which says how many (*2 more*) and holds every open tab by service. Right-click a tab to duplicate it, close it or its neighbours, or fold its service's tabs into one label; click the label to open them again.

The top bar names the region the page reads. Point at it to see the region's place and whether uploads are on.

The palette button at the right of the top bar opens the Appearance menu, where every choice is a small picture of the page. Light, Dark and Match system set the page's colours, reports included; Match system follows your system. Below them, a tile per colour scheme, drawn in its own colours, picks the page's colours, each in light and dark: White (the one it starts with: ink on white, colour only for problems), Terracotta (warm cream), Graphite, Deep teal, Indigo night, Mono (greys, colour only for problems), Moss, Nordic steel, Plum, Lagoon, Rosewood and High contrast (pure white or black, every colour past WCAG AAA). The *Cloud mascot* switch under them [turns Nim off](nim.md#mascot). These choices are kept in your browser.

**The sidebar on the other side.** The button at the foot of the sidebar's icons moves it to the right edge of the page, and back to the left. « folds it down to its icons, which are grey but for the service you're in and the one you point at. Your browser remembers both.

## Run a command { #run }

Open a service under *Every command, by service*, then a command; fill in its form and press Run, or type the call as you would in a cell.
{ .gist }

Each command's page has its description (the same as `help('errors')`), a box per option with its default shown in grey, and the call those boxes make, as you'd write it in a notebook: `errors('orders-etl', since='7d')`. Copy puts it on the clipboard with `ui.` in front. Prefer typing? Edit the call itself and press Run: it takes the same values a cell does (strings, numbers, lists, `True`), and nothing else in it runs.

Values are read the way the notebook reads them: `7d`, `10MB`, `s3://bucket/prefix` and console links are fine as typed, and a number in a box whose default is a number becomes one (`1,000` too).

Once a report shows, the form folds into its call so the report starts higher: ⚙ Options opens the boxes again.

### Lists open by themselves, with a filter { #lists }

A list (Bedrock's inference profiles, S3's buckets, ...) needs nothing typed, so it runs as soon as you open it, with no Run to press.
{ .gist }

A filter box sits over the list in place of its `match=` option: type and the rows narrow as you type, `global claude`
keeping the rows that hold both words, and the line beside it says how many are left (`4 of 11`). Press `/` to jump to
it. What you typed stays in the address, so a reload or a bookmark keeps it, and the list isn't read again for it:
Run again on the status line reads it afresh. A link that carries `match=` (`inference_profiles('claude')`) opens the whole list with
`claude` already in the box.

Commands that write files or change something (`download`, `invoke`, `new_env`, `to_excel`, ...) aren't on the page: run those in the notebook, where you see the code before it runs. Neither are the notebook windows (`explore()`, `chat()`), which are widgets.

## Long reports, in parts { #parts }

A long report opens in parts: its answer on top, then one part at a time, picked from the tabs above it.
{ .gist }

![The setup of gdpr-export, a function in eu-west-1, in parts: the cards across the top, python3.11, 512 MB, 120 s, 1,452 calls and $0.18 a month; under them the parts as tabs, from Findings with one warning to Configuration, What triggers it picked; the part picked, a table with the SQS queue Lambda reads](../images/browser-parts-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The setup of gdpr-export, a function in eu-west-1, in parts: the cards across the top, python3.11, 512 MB, 120 s, 1,452 calls and $0.18 a month; under them the parts as tabs, from Findings with one warning to Configuration, What triggers it picked; the part picked, a table with the SQS queue Lambda reads](../images/browser-parts-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

`function_info('gdpr-export', region='eu-west-1')` in parts, on *What triggers it*.
{ .muted }

The verdict and the cards stay on top, so the answer is always in view. Each table, chart or panel of the report is a tab, named by its title, with a count where it holds warnings; ↑ and ↓ move through it, and *Next part* under each part goes on to the next. The next steps sit under whichever part is open. A report of one or two parts is drawn as it is.

Rather scroll? *Show as one page* draws every report top to bottom, as in a notebook cell, and the page remembers it; *Show in parts* goes back.

## Long commands: progress, and Stop { #jobs }

A command runs in the background: the page shows how far it's got, Stop ends it, and it keeps going while you look at something else.
{ .gist }

![An S3 summary running in the browser: under its form, Running summary('s3://demo-lake/') for 6 s with a Stop button, and a progress line, Scanning, 1,000 objects, 6 s, 161 a second; in the top bar, 1 running, opened to list the same command with its progress and its own Stop](../images/browser-jobs-light.webp#only-light){ width="1280" height="800" loading=lazy }
![An S3 summary running in the browser: under its form, Running summary('s3://demo-lake/') for 6 s with a Stop button, and a progress line, Scanning, 1,000 objects, 6 s, 161 a second; in the top bar, 1 running, opened to list the same command with its progress and its own Stop](../images/browser-jobs-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

A summary of a big bucket, a few seconds in, with the list of what's running opened from the top bar.
{ .muted }

The progress line is the notebook's: what it's reading, how many so far (of how many, when the command knows), the time, the rate, and the time left. ■ Stop ends the command at its next step: a long scan stops where it is, and the page says so; run it again, or ask for less (a narrower prefix, `limit=`). A report a command shows as it goes appears at once, before the command ends.

Move to another page, or reload, and the command goes on: *N running* in the top bar lists every command still running, with its progress and a Stop, and a click opens it where its report will be. Two commands for the same service run side by side.

## Next steps, with a click { #next }

A report's Next steps each get a Run button: it opens the step on its own page, or runs it here when it has none.
{ .gist }

A call inside a finding or a note works the same way: click it to open or run it. An AWS CLI command, or a call to something the page doesn't offer, copies with a click instead, ready for a terminal or a notebook cell. Copy beside a step does the same. A long AWS command is shown with each option on its own line; Copy gives the same command on one line.

![The end of gdpr-export's setup: the Next box with three steps, performance, code and logs of gdpr-export in eu-west-1, each with a Run button, a Copy button and what it shows](../images/browser-next-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The end of gdpr-export's setup: the Next box with three steps, performance, code and logs of gdpr-export in eu-west-1, each with a Run button, a Copy button and what it shows](../images/browser-next-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The next steps of `function_info('gdpr-export', region='eu-west-1')`. For a function in the page's own region, Run opens the step's tab.
{ .muted }

Back and forward go between the reports you've opened, and show each again without asking AWS; ↻ Run again reads it afresh.

## Pick the time to read { #time }

Wherever a page reads a stretch of time, the same button says which, "Last 24 hours" over its exact times in UTC, and a click opens the time picker. It works the same on every service.
{ .gist }

- **Quick picks** read at once: the last 15 minutes, hour, 6 or 24 hours, today, yesterday, the last 3, 7, 14 or 30 days, or last month.
- **The calendar** takes a range of whole days: click its first day, then its last, and Apply. Days a version was deployed are underlined on the Errors tab.
- **Separate days**, on the Logs tab, reads only the days you tick (up to 14), each a whole UTC day, and nothing between them: the runs of each deploy day, say.
- **Type it** if that's quicker: `7d`, `90m`, `yesterday`, `nov 3 to nov 9`, or `nov 9, nov 27` for separate days. The picker says what it understood, and Enter reads it.

The lists count by whole days (every function, table, VPC, ...), and so do a thing's own numbers: a VPC, an API, a queue, a database, a Lambda function's Overview and Cost. There the picker leaves out what's shorter than a day, and what's longer than the page reads:

| Page | The longest it reads |
| --- | --- |
| A knowledge base's Syncs | 365 days |
| Lambda's functions, Overview and Cost, VPC, messaging, a state machine's Executions and Failures, SageMaker, Glue jobs, log groups | 90 days |
| APIs, an API's Overview and What changed, state machines and a machine's Overview, DynamoDB's tables and a table's Overview | 30 days |
| ECS, Redshift, RDS and Aurora | 14 days |
| An RDS database's Queries | 7 days |

Pick days that are over and the numbers, charts and sentences are about them. Settings, and what's running or waiting, are always as they are now: a line under the picker says so.

The address keeps what you picked (`since=7d`, `since=2026-11-03&until=2026-11-09`, `days=2026-11-09,2026-11-27`), so back, reload and bookmarks read the same time again. A window stays as you go from tab to tab of a page, and a line in a list opens its page on the list's days.

## What's new after an upgrade { #whats-new }

After `pip install -U aws-analyzer`, the page says what the new version brought.
{ .gist }

Start `aws-analyzer serve` again after the upgrade and open its link: the gift button at the top right has a dot. It opens *What's new* in a tab, which says how many changes came since the version you had and lists them release by release, the ones new to you marked. Opening it takes the dot away; nothing pops up over what you came for.

The gift button opens the same page whenever you like. The notes come with the package, so nothing is fetched from the internet. The version you last saw is kept in your browser, so another browser, or one whose site data was cleared, doesn't know which version you had.
