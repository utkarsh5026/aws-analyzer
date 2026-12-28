---
title: "Amazon OpenSearch in the browser"
description: "How to check OpenSearch domains and Serverless collections in aws-analyzer: cost, access, indexes, documents without a vector, and nearest neighbours."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/opensearch.svg" alt="" width="32" height="32"> Amazon OpenSearch</p>

# See which vector store is healthy, and what search misses

Every domain and collection with what it costs. Each has a page with its indexes, its documents and the ones vector search can never find.
{ .lede }

## OpenSearch: every collection and domain, at a glance { #opensearch }

OpenSearch, in the browser, is one list of the region's Serverless collections and domains, the ones open to anyone or in trouble first, with what they cost.
{ .gist }

![The OpenSearch list in the browser: 3 collections and 3 domains in us-east-1; what Serverless bills, $1,068.72 a month for 6.1 OCU with a limit of 20; a search box and the views All, Worth a look, Serverless and Domains; a line each with its status, what it runs on and who can reach it, search-legacy Open to anyone first; vectors-prod picked, with a panel of its facts and 3 things worth fixing](../images/browser-stores-light.webp#only-light){ width="1280" height="900" loading=lazy }
![The OpenSearch list in the browser: 3 collections and 3 domains in us-east-1; what Serverless bills, $1,068.72 a month for 6.1 OCU with a limit of 20; a search box and the views All, Worth a look, Serverless and Domains; a line each with its status, what it runs on and who can reach it, search-legacy Open to anyone first; vectors-prod picked, with a panel of its facts and 3 things worth fixing](../images/browser-stores-dark.webp#only-dark){ width="1280" height="900" loading=lazy }

The OpenSearch list on demo data, vectors-prod picked and analyzed.
{ .muted }

Over the list, what Serverless bills in the region: the OCUs it charges with no traffic at all, what it used over the last day, and your account's limit. Then a line each: its status, what it runs on, who can reach it, when it was made and what it costs a month.

- **The views** keep the ones worth a look, the Serverless collections or the domains; the search looks in names, IDs, kinds and who can reach them.
- **A click on a line** opens a panel beside the list. *Analyze* there reads its indexes and lists what to fix.
- **A click on a name** opens its page. An address typed in the search box (`https://localhost:9200`), then Enter, opens that one's.

## An OpenSearch collection's or domain's page { #store }

Everything about one collection or domain, in four tabs: is it healthy, how is each index set up, what's in it, and what does it find.
{ .gist }

![The page of the vectors-prod domain: the verdict that its vectors need more memory than its nodes have, 15.7 GB against 12.0 GB; documents, documents without a vector, size on disk, memory and cost; then its four indexes, each with its vector field, documents, size and status](../images/browser-store-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The page of the vectors-prod domain: the verdict that its vectors need more memory than its nodes have, 15.7 GB against 12.0 GB; documents, documents without a vector, size on disk, memory and cost; then its four indexes, each with its vector field, documents, size and status](../images/browser-store-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The vectors-prod domain on demo data.
{ .muted }

- **Overview** says how it stands in one sentence, then its numbers, its indexes, what to fix first with the command for each, how it's set up and what it costs.
- **Indexes** shows each index's vector field, the memory it needs, the fields to filter on and a whole Python script to copy that searches it, with its imports and a signed client.
- **Documents** looks at a sample and marks the documents with no vector, one that's all zeros, or a repeat of another's. *Without a vector* shows only those search never finds.
- **Search** asks a question and ranks the documents nearest to it. *More like this* finds the ones nearest to a document instead.

![The Documents tab of vectors-prod on the support-docs index, narrowed to lang = de: the verdict, how many documents have a vector, their dimensions, length and repeats; a list of documents, each with its text, fields and how its vector looks; and one open beside the list with its source, text, vector and fields](../images/browser-store-documents-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Documents tab of vectors-prod on the support-docs index, narrowed to lang = de: the verdict, how many documents have a vector, their dimensions, length and repeats; a list of documents, each with its text, fields and how its vector looks; and one open beside the list with its source, text, vector and fields](../images/browser-store-documents-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The Documents tab, one document open beside the list.
{ .muted }

The filter boxes take plain conditions with `;` between them: `lang = en; year >= 2024; title contains refund; embedding is missing`. Everything asked is in the address, so a link or a reload shows the same.

!!! tip "Worth knowing"
    A question has to be embedded by the model that embedded the documents, which costs a fraction of a cent on Amazon Bedrock. When several models fit the index, the page asks which; when none does, *Nearest documents* on a document still works, with no model.

??? more "What it can read"
    The list and the Overview's settings need only AWS's own read permissions. Reading inside an index also needs the domain's access policy, or the collection's data access policy, to let you in, and a network path to it: a VPC-only one can be read only from that VPC. When it can't be read, the page says why and shows the rest. See [OpenSearch's permissions](../opensearch.md#permissions).
