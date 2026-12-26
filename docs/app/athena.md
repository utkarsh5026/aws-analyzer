---
title: "Amazon Athena and Glue tables in the browser"
description: "How to see what Athena queries cost and why they fail in aws-analyzer, and why a Glue table returns no rows."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/athena.svg" alt="" width="32" height="32"> Amazon Athena and Glue tables</p>

# Athena & Glue: what queries cost, and why they fail { #athena }

One page for a region's Athena queries and its Glue tables and crawlers: what's broken, what costs most, and what to change.
{ .lede }

![The Athena and Glue page in the browser: the verdict that 8 of 52 queries failed, 3 of them with table not found; queries, failed ones, cost, tables that answer nothing and crawlers that need a look; and what queries cost a day, a colour for each kind of query](../images/browser-athena-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Athena and Glue page in the browser: the verdict that 8 of 52 queries failed, 3 of them with table not found; queries, failed ones, cost, tables that answer nothing and crawlers that need a look; and what queries cost a day, a colour for each kind of query](../images/browser-athena-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

Athena & Glue on demo data, over the last 7 days.
{ .muted }

- **Queries** lists every query run in the time you pick. Click one for its whole SQL, what it read and cost, its first rows or its error, and the Python to run it again.
- **Costs** puts queries that differ only in their values together, and says what would make each kind cheaper.
- **Failures** groups the failed ones by cause, each with what it means, how to fix it and when it happened.
- **Tables** and **Crawlers** show the ones that need a look first.

![The Costs tab: the verdict that one query is 90% of what queries cost, $22.56 over 21 runs; cost, data scanned, the dearest query's share and the workgroups with no scan limit; and what queries cost a day](../images/browser-athena-costs-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Costs tab: the verdict that one query is 90% of what queries cost, $22.56 over 21 runs; cost, data scanned, the dearest query's share and the workgroups with no scan limit; and what queries cost a day](../images/browser-athena-costs-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The Costs tab: one dashboard query makes most of the bill.
{ .muted }

!!! tip "Worth knowing"
    **Price a query** tells you what your SQL would read and cost before you run it. It works that out from the catalog and the size of each table's folder; nothing here ever starts a query.

## A Glue table's page { #glue-table }

A click on a table's name opens its page: whether it returns anything, how big it is, its columns and partitions, the queries that read it, and SQL to copy.

![The page of the table sales.clicks: the verdict that every query on it returns no rows because the catalog has none of its partitions; its size, partitions, queries and cost; the fix; its columns, and the SQL that loads its partitions](../images/browser-athena-table-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The page of the table sales.clicks: the verdict that every query on it returns no rows because the catalog has none of its partitions; its size, partitions, queries and cost; the fix; its columns, and the SQL that loads its partitions](../images/browser-athena-table-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

`sales.clicks` has files but no partitions in the catalog, so queries on it return nothing.
{ .muted }

??? more "What it reads"
    Only what [Athena's permissions](../athena.md#permissions) list. Athena keeps 45 days of query history, so an older stretch of time shows nothing. Sizes come from listing each table's folder in S3, up to a limit, and costs are list prices.
