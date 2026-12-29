---
title: "Amazon DynamoDB in the browser"
description: "How to read DynamoDB in aws-analyzer: the table list, throttling and backups, browsing items, the schema, a query advisor and a query writer in plain words."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/dynamodb.svg" alt="" width="32" height="32"> Amazon DynamoDB</p>

# See which table needs you, and get the items you want

Every table with its status and cost. Each has a page that says how you can ask it for items, shows them, and writes the query for you.
{ .lede }

## Every DynamoDB table, at a glance { #tables }

DynamoDB opens on one list of every table in the region, the ones in trouble first, with what each holds, how busy it is and what it costs.
{ .gist }

![DynamoDB's table list in the browser: 4 tables, 4 worth a look, about $36.06 a month; a banner saying that sessions had 12 write throttle events in the last 24 hours, with Open sessions; a search box and the views All, Throttled, Worth a look, No backups and Provisioned; a line per table with its key, status, items, reads and writes an hour, billing and cost a month: sessions throttled, orders, counters and inventory without backups](../images/browser-tables-light.webp#only-light){ width="1280" height="720" loading=lazy }
![DynamoDB's table list in the browser: 4 tables, 4 worth a look, about $36.06 a month; a banner saying that sessions had 12 write throttle events in the last 24 hours, with Open sessions; a search box and the views All, Throttled, Worth a look, No backups and Provisioned; a line per table with its key, status, items, reads and writes an hour, billing and cost a month: sessions throttled, orders, counters and inventory without backups](../images/browser-tables-dark.webp#only-dark){ width="1280" height="720" loading=lazy }

The table list on demo data, the throttled one first.
{ .muted }

It reads in two steps, so the names show at once: first each table's settings, then its last 24 hours from CloudWatch, or the days you pick with the [time picker](around.md#time). No item is read. The server keeps what it read for 5 minutes; *Read again* reads it afresh.

- **The status** is the worst thing about the table: Throttled, Near its limit, No backups, Worth fixing, Unused or Healthy.
- **The views and the search** narrow the list, by name, key or index, and a column header sorts it.
- **A click on a line** opens the [table's page](#table), where everything else about it is.

## A DynamoDB table's page { #table }

Each DynamoDB table has a page of its own: whether it's healthy, how you can ask it for items, and the items themselves.
{ .gist }

![A DynamoDB table's page in the browser, sessions on its Overview tab: the verdict that 12 requests were throttled in the last 24 hours, with Write a query and Browse items; a strip of its 200 items, the units read and written with a line by the hour, 4% of its capacity used at its busiest, 12 throttled requests and $33.21 a month; how you can ask it for items, by session_id; the throttles as the first thing to fix, and beside it how the table is set up](../images/browser-table-light.webp#only-light){ width="1280" height="960" loading=lazy }
![A DynamoDB table's page in the browser, sessions on its Overview tab: the verdict that 12 requests were throttled in the last 24 hours, with Write a query and Browse items; a strip of its 200 items, the units read and written with a line by the hour, 4% of its capacity used at its busiest, 12 throttled requests and $33.21 a month; how you can ask it for items, by session_id; the throttles as the first thing to fix, and beside it how the table is set up](../images/browser-table-dark.webp#only-dark){ width="1280" height="960" loading=lazy }

The sessions table's Overview, throttled although its capacity is mostly unused.
{ .muted }

Open one from the [list](#tables), from the search, or from whatever uses it, such as a state machine's step.

**Overview** says in a sentence what matters most, then has a box for a query in plain words (the *Query writer*, below), then *How you can ask it for items*: DynamoDB only finds items quickly by a key, so it lists the table's own key and each index, with what giving that key gets you, how much it was used in the last day, and whether it was throttled. *Browse* opens the Items tab on it. The fixes are numbered below, beside how the table is set up and what it costs. This tab reads no items.

![The orders table's Items tab: the table's key pk is USER#7, any sk; 11 items for 1 read unit, a row each with pk, sk, status, created, total, amount and note, then What it holds: event is JSON with subject OrderPlaced, answer is XML, routing is YAML, packing_list is CSV with 2 rows, rows is JSON with 24 rows of 99 columns](../images/browser-items-light.webp#only-light){ width="1280" height="720" loading=lazy }
![The orders table's Items tab: the table's key pk is USER#7, any sk; 11 items for 1 read unit, a row each with pk, sk, status, created, total, amount and note, then What it holds: event is JSON with subject OrderPlaced, answer is XML, routing is YAML, packing_list is CSV with 2 rows, rows is JSON with 24 rows of 99 columns](../images/browser-items-dark.webp#only-dark){ width="1280" height="720" loading=lazy }

One customer's orders, and what each one's payloads hold.
{ .muted }

**Items** shows what's in the table, 50 items at a time.

- **Leave the key empty** to read from the start (a Scan). Or give a partition key to read only its items (a Query), narrowed by the sort key if you like. The menu on the left switches between the table's key and an index's.
- **Filter** keeps the items whose other attributes match. DynamoDB filters after it reads, so a filtered page stops after 5,000 items read and says how many it read; *More items* carries on.
- **What it holds** says what's inside the attributes that hold more than a value: JSON, YAML, XML, CSV, a traceback, a picture, a signed token, or any of them compressed. It's worked out from the value itself, never its name.
- **Find in these items** (or press <kbd>/</kbd>) looks inside those payloads too, compressed ones included, in the items read so far.
- **Columns** picks which attributes the list shows, and remembers it for each table. Until you pick, it shows the ones most items have.
- **The three dots** hold the rest: the same read as code (Python, AWS CLI, JavaScript or a notebook cell), an exact count, a look across the whole table, and a box to paste a payload of your own in.

![An order open beside the list of the others: its status, created, total, amount and note, then its event read as JSON: Type, TopicArn with an Open link, Subject, and Message, a text holding JSON of its own, opened in place to the order, its customer and a table of its lines](../images/browser-item-light.webp#only-light){ width="1280" height="800" loading=lazy }
![An order open beside the list of the others: its status, created, total, amount and note, then its event read as JSON: Type, TopicArn with an Open link, Subject, and Message, a text holding JSON of its own, opened in place to the order, its customer and a table of its lines](../images/browser-item-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

An event with JSON inside its JSON, opened in place.
{ .muted }

**A click on a row** opens the item, with a tab for each payload.

- **Payloads are laid out to read.** Lists become tables, and text that holds more JSON opens in its place. A traceback starts at its error and marks where your code stopped. Long lists of numbers are drawn as a line.
- **Big ones stay readable.** A table of 100 columns shows the 7 that tell its rows apart and says what's the same in every row; *Columns* adds others, and is remembered. A row unfolds to all its values.
- **One huge column keeps to its place.** A very long text takes the width that's left, on one line with its size, so the other columns stay in view. A click opens all of it under its row, as it does for a nested value or JSON in a cell.
- **Click any value** for the Python that reaches it, through every layer of decoding, ready to copy. *Items with this* finds the others that have it.
- **Compare** puts the payload beside another item's and lists only what changed.
- **All attributes** is the whole item with each attribute's type, and **Code** is how to read it. An underlined value, such as its status, opens every item that has it.
- <kbd>↑</kbd> and <kbd>↓</kbd> go to the next item, and <kbd>Esc</kbd> goes back to the list. The address holds what's open, so a reload or a bookmark shows the same item.

![The orders table's Query writer: asked for the latest failed orders, newest first, it answers that it asks the index by-status and nothing else, with Why this way?, Make it cheaper and What could go wrong? to ask next; beside it the query: 8 items found, 8 read, 1 read unit, under $0.01 for a thousand runs, and its code in Python, AWS CLI or JavaScript](../images/browser-query-writer-light.webp#only-light){ width="1280" height="960" loading=lazy }
![The orders table's Query writer: asked for the latest failed orders, newest first, it answers that it asks the index by-status and nothing else, with Why this way?, Make it cheaper and What could go wrong? to ask next; beside it the query: 8 items found, 8 read, 1 read unit, under $0.01 for a thousand runs, and its code in Python, AWS CLI or JavaScript](../images/browser-query-writer-dark.webp#only-dark){ width="1280" height="960" loading=lazy }

Asked in plain words, tried on the table, then shown.
{ .muted }

**Query writer** turns what you want into the query that gets it. Type it on the Overview (*Say what you want, get the query*) or in the tab, as complicated as you like: "the ten customers who spent the most in six months".

- **An agent does the work.** It reads the table's keys, its indexes and the shape of its items, writes the reads, and tries each one, so a query you're shown has already run on your table. Open *Worked for…* to see what it did.
- **The query comes with its numbers**: what it finds, what it reads to find it, and what a thousand runs cost. *See what it finds* shows the items.
- **When one read can't do it**, since DynamoDB doesn't join, group or add up, it shows each read and a Python program that puts them together. The page tries the reads, but doesn't run that program: test it before you rely on it.
- **Ask it anything next**: *Why this way?*, *Make it cheaper*, *What could go wrong?*, or your own words. Each change is a new version, and the earlier ones stay a click away.

![The orders table's Query writer checking a query: the pasted query and its ValidationException on the left; on the right What was wrong, numbered: it gives status to the table, whose keys are pk and sk, and it has no start date and no order, each with why and what the new query does instead; then the query that works](../images/browser-query-check-light.webp#only-light){ width="1280" height="960" loading=lazy }
![The orders table's Query writer checking a query: the pasted query and its ValidationException on the left; on the right What was wrong, numbered: it gives status to the table, whose keys are pk and sk, and it has no start date and no order, each with why and what the new query does instead; then the query that works](../images/browser-query-check-dark.webp#only-dark){ width="1280" height="960" loading=lazy }

A query that DynamoDB refuses: what's wrong, why, and one that works.
{ .muted }

**Check my query** is for one that fails, or finds the wrong items. Paste it with its error: it says what's wrong, why DynamoDB behaves that way, and writes one that works.

- **It needs a model**, the one you set up on the [Agent page](agent.md#agent), and each question costs what that model charges.
- **What the model sees**: names, types and counts, never an item. It does see what you type or paste. *Let it see values* also lets it look at how an attribute's values are written (`FAILED` or `failed`); it's off until you tick it, table by table.
- **It only reads.** An index it suggests is a command for you to copy, with about what it would cost.

![The orders table's Query advisor: I know status is failed, and want 5 of them by created, highest or newest first; the verdict Query the index by-status, with See these items; 5 items read for 1 read unit; the query as Python, with AWS CLI and JavaScript beside it; and why the table's own key can't answer it](../images/browser-advisor-light.webp#only-light){ width="1280" height="1240" loading=lazy }
![The orders table's Query advisor: I know status is failed, and want 5 of them by created, highest or newest first; the verdict Query the index by-status, with See these items; 5 items read for 1 read unit; the query as Python, with AWS CLI and JavaScript beside it; and why the table's own key can't answer it](../images/browser-advisor-dark.webp#only-dark){ width="1280" height="1240" loading=lazy }

The five newest failed orders: which index to ask, and the code that asks it.
{ .muted }

**Query advisor** answers "how should my code ask for this?". Say what your program knows about the items, with an example value, how many it wants and in what order.

- **It tries each key that fits** on your example, so what it says a way reads is what it did read, and puts the cheapest first. Reading the whole table is beside it, to compare.
- **It says why the other keys can't**: one needs an exact value you don't have, or an index doesn't copy an attribute you ask about.
- **When no key fits**, it designs the index that would, with what it would hold, about what it would cost a month, and the command that creates it. The page never runs that command.
- **It reads a little of the table**: up to about 1 MB for each way it tries, and at most 200 items to design an index. It says how many read units that took.

![The orders table's Schema tab: the verdict that amount is a number in 366 items but a string in 1, with See the odd items; 408 items read for 120 read units; 3 kinds of item, 14 attributes, the largest item 330 KB; a grid of each attribute's type and which of ORDER, PROFILE and EXPORT items have it; beside it status open, its values shipped 54%, paid 33%, refunded 6% and failed 5%](../images/browser-schema-light.webp#only-light){ width="1280" height="960" loading=lazy }
![The orders table's Schema tab: the verdict that amount is a number in 366 items but a string in 1, with See the odd items; 408 items read for 120 read units; 3 kinds of item, 14 attributes, the largest item 330 KB; a grid of each attribute's type and which of ORDER, PROFILE and EXPORT items have it; beside it status open, its values shipped 54%, paid 33%, refunded 6% and failed 5%](../images/browser-schema-dark.webp#only-dark){ width="1280" height="960" loading=lazy }

The kinds of item in the orders table, with status open.
{ .muted }

**Schema** says what the items look like, from a sample of about 1,000 spread across the table (200 or 5,000 with a click; the line under the verdict says what it cost).

- **A column per kind of item.** Tables often keep different things side by side, told apart by their keys: `ORDER#1`, `PROFILE`. The grid shows which attributes each kind has, and in how many of its items. Click a kind to keep only its attributes.
- **What will trip up a query** comes first: an attribute that's a number in some items and text in others, since a filter matches one type and skips the rest. *See the odd items* opens them in Items.
- **A click on an attribute** shows its types and its commonest values, each a link to the items that hold it, and the items that lack it.
- **When the sample isn't enough**, count an attribute's values, or look for the largest items, over the first 10,000 items, 100,000 or every one. *Stop* ends it and keeps what it found.

![The orders table's PartiQL tab: Start from By pk, By status on by-status or Any items; a SELECT in colour with a ? for the key, USER#1 in its box; Run, beside a note that it asks by pk, so it reads only the items with that key; and the 13 items it found as rows](../images/browser-partiql-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The orders table's PartiQL tab: Start from By pk, By status on by-status or Any items; a SELECT in colour with a ? for the key, USER#1 in its box; Run, beside a note that it asks by pk, so it reads only the items with that key; and the 13 items it found as rows](../images/browser-partiql-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

One customer's orders, asked for in PartiQL.
{ .muted }

**PartiQL** runs a SELECT you write, with a box for each `?` in it. The line beside *Run* says whether it asks by a key or goes through the whole table, which is what decides its cost. Only a SELECT is sent: this page never changes a table.
