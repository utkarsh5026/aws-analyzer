---
title: "Amazon Bedrock in the browser"
description: "How to check Bedrock knowledge bases in aws-analyzer: files that failed to index, syncs, connections and search quality."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/bedrock.svg" alt="" width="32" height="32"> Amazon Bedrock</p>

# See which files a knowledge base can search

See which files can be searched and which never will be, what the knowledge base is connected to, and whether its search finds the right passages.
{ .lede }

<div class="quick" markdown>

Questions it answers
{ .qgroup }

-   [Which knowledge base needs attention?](#kbs) <span class="how">Bedrock › Knowledge bases</span>
-   [Which files of a knowledge base aren't searchable, and why?](#kb) <span class="how">its Files tab</span>
-   [What is a knowledge base connected to?](#kb-connections) <span class="how">its Connections tab</span>
-   [Does anything still use this vector database?](#kb-region) <span class="how">Bedrock › Connections</span>

</div>

## Every knowledge base, at a glance { #kbs }

Bedrock opens on one list of every knowledge base in the region, the ones that can't answer first, with how its last sync went.
{ .gist }

![The knowledge base list in the browser: 4 knowledge bases in us-east-1, 4 worth a look; a search box and the views All, Worth a look, Healthy and Nothing to search; a line per knowledge base with its vector store, status, files and failed files: legacy-faq Failed, support-docs Files failed with 2 of 260, sales-playbooks Never synced, hr-policies Worth a look; support-docs picked, with a panel saying that 2 documents failed to index, its vector store, embedding model, last sync, idle cost of $350.40 a month, its data sources and 5 things worth fixing](../images/browser-kbs-light.webp#only-light){ width="1280" height="900" loading=lazy }
![The knowledge base list in the browser: 4 knowledge bases in us-east-1, 4 worth a look; a search box and the views All, Worth a look, Healthy and Nothing to search; a line per knowledge base with its vector store, status, files and failed files: legacy-faq Failed, support-docs Files failed with 2 of 260, sales-playbooks Never synced, hr-policies Worth a look; support-docs picked, with a panel saying that 2 documents failed to index, its vector store, embedding model, last sync, idle cost of $350.40 a month, its data sources and 5 things worth fixing](../images/browser-kbs-dark.webp#only-dark){ width="1280" height="900" loading=lazy }

The knowledge base list on demo data, support-docs picked and analyzed.
{ .muted }

A line per knowledge base: its name, vector store and data sources, its status in a word or two (Failed, Sync failed, Files failed, Never synced, Empty, Worth a look, Healthy), how many files its last sync read and couldn't index, when it last synced, and what its vector store costs a month when no one asks it anything.

It reads in two steps, so the names show at once: first the knowledge bases, then each one's settings, data sources and latest syncs. The files are counted by those syncs, not listed from S3, so a file added since then shows only on the knowledge base's own page. The server keeps what it read for 5 minutes; *Read again* reads it afresh.

- **The views** show all of them, those worth a look, the healthy ones and those with nothing to search yet.
- **The search** looks in names, IDs, descriptions, embedding models, vector stores and data sources, buckets included.
- **A click on a line** opens a panel beside the list. *Analyze* there compares its files with S3 and lists what to fix.
- **A click on a name** opens the [knowledge base's page](#kb).

### What the knowledge bases share { #kb-region }

![Bedrock's Connections page in the browser: 4 knowledge bases and 5 vector databases, 1 of them used by no knowledge base here; the views Everything, What's broken, Unused and Shared; a map of the buckets, the knowledge bases, their vector databases and the models that make their vectors, with titan-embed-text picked and a panel saying which three knowledge bases stop answering without it](../images/browser-kb-region-light.webp#only-light){ width="1280" height="800" loading=lazy }
![Bedrock's Connections page in the browser: 4 knowledge bases and 5 vector databases, 1 of them used by no knowledge base here; the views Everything, What's broken, Unused and Shared; a map of the buckets, the knowledge bases, their vector databases and the models that make their vectors, with titan-embed-text picked and a panel saying which three knowledge bases stop answering without it](../images/browser-kb-region-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

Bedrock's Connections page: what three knowledge bases lose without one model.
{ .muted }

**Connections**, beside the list, puts the whole region on one map, anything shared drawn once. Look here before you delete something: the panel names the knowledge bases that would stop answering. *Unused* keeps lit the vector collections no knowledge base points at, which are paid for around the clock.

## A knowledge base's page { #kb }

A knowledge base's page shows every file next to Bedrock's record of it, and opens one to show how it was indexed, chunk by chunk.
{ .gist }

![support-docs's Files tab in the browser: the list of files, problems first: 2 failed, then one each that changed since the sync, isn't synced yet, was skipped, was deleted from S3 and is ignored, then the indexed ones, each with its state, path and size; warranty.pdf is open beside it with Copy path, Open in S3 and Follow it into the index: Indexed and searchable, its size, when it changed and was indexed, the note that no issues were found, a box to ask it a question, and How it was indexed, from stored in S3 to stored as vectors](../images/browser-kb-light.webp#only-light){ width="1280" height="800" loading=lazy }
![support-docs's Files tab in the browser: the list of files, problems first: 2 failed, then one each that changed since the sync, isn't synced yet, was skipped, was deleted from S3 and is ignored, then the indexed ones, each with its state, path and size; warranty.pdf is open beside it with Copy path, Open in S3 and Follow it into the index: Indexed and searchable, its size, when it changed and was indexed, the note that no issues were found, a box to ask it a question, and How it was indexed, from stored in S3 to stored as vectors](../images/browser-kb-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

support-docs's files, problems first, with warranty.pdf open beside them.
{ .muted }

Pick one in the [list](#kbs), or search for it on Home: everything about it is in its tabs. **Overview** says in one sentence whether it can answer from all its files ("2 files failed to index, and 3 more wait for a sync"), then draws every file as a square in its state's colour (click one to open it in Files), the fixes numbered, worst first, and beside them its syncs of the last 30 days, how it's built and what it costs. **Syncs** says how the last ones went, draws the last 30 days on a line per data source, and lists what each sync added, changed and deleted, why it failed, and [starts the next one](#kb-syncs). **Search** [tries its search](#kb-search), and **Chat** [asks it questions](#kb-chat). **Files** lists every file of its S3 and custom data sources, problems first: failed, changed in S3 since the sync, not synced yet, skipped, deleted from S3, ignored, indexed. Above the list are what's wrong and a **Sync now** button for each data source that needs a sync. The chips and the search (`.pdf` keeps PDFs) narrow the list without reading again, and **↻ Read again** lists the files afresh.

Click a file to open it beside the list, ‹ › to step through, Esc to close. You see what its state means, how it went from S3 into the vector store a step at a time, and its chunks in document order: a bar per chunk by size (click one to read it), each with its page and the text it repeats from the one before marked. Its metadata file is checked too. **Open in S3** shows the file itself in its folder, in a new tab (a file that's gone from the bucket has no button). Type a question it should answer and press **Ask** to see its own best passages and where it ranks among the whole knowledge base's. The file and the question go in the address, so you can link to them.

### What it's connected to { #kb-connections }

The **Connections** tab draws everything the knowledge base touches on one map, left to right as a file becomes an answer.
{ .gist }

![support-docs's Connections tab in the browser: 2 data sources feed OpenSearch Serverless, and 2 agents ask it; a map in four columns, support-docs-bucket and help.acme.example, how each is cut into chunks and titan-embed-text, the collection kb-support holding its index and the three fields inside it, and support-agent, shop-assistant and the Lambda function support-agent-actions; the index is picked, so a panel beside the map shows its 13,420 entries and buttons to open it](../images/browser-kb-connections-light.webp#only-light){ width="1280" height="800" loading=lazy }
![support-docs's Connections tab in the browser: 2 data sources feed OpenSearch Serverless, and 2 agents ask it; a map in four columns, support-docs-bucket and help.acme.example, how each is cut into chunks and titan-embed-text, the collection kb-support holding its index and the three fields inside it, and support-agent, shop-assistant and the Lambda function support-agent-actions; the index is picked, so a panel beside the map shows its 13,420 entries and buttons to open it](../images/browser-kb-connections-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

support-docs's Connections tab, its index picked.
{ .muted }

Point at anything to light up what feeds it and what it feeds. Click it for what it is, what stops if it goes away, and a button that opens it: the bucket in the S3 browser, the index and its documents, the Lambda function and its errors.

- **The vector database** shows the index inside it and each field inside that, with what fills it.
- **Who asks it** lists the Bedrock agents that search it, and the Lambda functions they run. Code of yours that calls Bedrock directly can't be listed: Bedrock keeps no record of it.
- **Runs as an IAM role**, under the map, checks whether the role's policies allow what the knowledge base needs. A bucket's own policy, a KMS key or a collection's data access policy can still refuse it.

??? more "What it checks in the index"
    For OpenSearch, the page also reads the index itself: how many entries it holds, each field's type, and whether the vector field takes as many numbers as the model makes. A mismatch is why every sync fails, so it's shown as a problem. Other vector stores show what Bedrock's settings say about them.

### Follow a file into the index { #kb-follow }

![warranty.pdf followed into the index in the browser: It got all the way; four stages side by side, the file with its folder and size, cut into 5 chunks with the second picked, turned into 1,024 numbers by titan-embed-text, and stored in the index, where the picked chunk's text and metadata show under the names of the fields that hold them](../images/browser-kb-follow-light.webp#only-light){ width="1280" height="800" loading=lazy }
![warranty.pdf followed into the index in the browser: It got all the way; four stages side by side, the file with its folder and size, cut into 5 chunks with the second picked, turned into 1,024 numbers by titan-embed-text, and stored in the index, where the picked chunk's text and metadata show under the names of the fields that hold them](../images/browser-kb-follow-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

warranty.pdf's way into the index, its second chunk picked.
{ .muted }

Open a file on the Files tab, then **Follow it into the index**. Pick a chunk to see its own entry: which field holds its text, and what's in its metadata. A file that didn't get all the way stops where it stopped, with the reason, and the sync command to copy when a sync is what it needs.

### Sync it, and see how its syncs went { #kb-syncs }

See how many of a data source's files are synced, bring the rest in with a click, and follow it file by file.
{ .gist }

![support-docs's Syncs tab in the browser: The last sync of docs-s3 left 2 files out, last synced 1d ago, with a Failed files button; last sync 1 d ago, 6 syncs in 30 days with 1 failed, 72 files changed, a sync usually takes 39 min and 3 files wait for the next; then Sync with your files: docs-s3 has 37 of 44 files synced, its next sync adds 1, updates 1, removes 1 and tries 2 that failed again, and help-center keeps no list of its files, each with a Sync now button](../images/browser-kb-syncs-light.webp#only-light){ width="1280" height="800" loading=lazy }
![support-docs's Syncs tab in the browser: The last sync of docs-s3 left 2 files out, last synced 1d ago, with a Failed files button; last sync 1 d ago, 6 syncs in 30 days with 1 failed, 72 files changed, a sync usually takes 39 min and 3 files wait for the next; then Sync with your files: docs-s3 has 37 of 44 files synced, its next sync adds 1, updates 1, removes 1 and tries 2 that failed again, and help-center keeps no list of its files, each with a Sync now button](../images/browser-kb-syncs-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

support-docs's Syncs tab: how many files are synced, and what the next sync would do.
{ .muted }

Each data source has a line: how many of its files are synced, when it last was, and what the next sync would add, update, remove or try again. Files of a type Bedrock can't read are counted apart, since no sync brings them in. A web source or a connector keeps no list of its files, so only a sync can tell what changed there.

Press **Sync now** to start one. While it runs you see how many files it has looked at and how many of the changed ones are done; then what it added, updated and removed, how many failed, and a link to those with Bedrock's reason. A sync already running, started here or anywhere else, shows the same way. You can leave the page: the sync goes on in Bedrock.

- **It costs** what Bedrock's models charge to read and embed the files that changed. Files already up to date aren't embedded again.
- **It's [checked first](permissions.md#permission-check).** You need `bedrock:StartIngestionJob`, and the knowledge base's role needs to read the files, call the model and write to the store. If something is missing, the sync doesn't start and the page says what.
- **One click starts one sync.** Bedrock runs one at a time per data source, so a second is refused, in words.
- **Or run it yourself** folds out the AWS CLI command that does the same.

Below is a dot per sync of the last 30 days, or of the [days you pick](around.md#time), as big as what it changed, then what to fix and every sync with what it did.

### Try its search { #kb-search }

![support-docs's Search tab in the browser: Search picked beside Compare settings and Test questions, the question How long do refunds take?, the options Passages 5, Search Bedrock decides, Data source All of them, Metadata and Rerank, then the answer, refund-policy.pdf, page 3 matches best, with 5 passages from 4 files, the best score 0.80, and the passages with the question's words marked beside the files they come from](../images/browser-kb-search-light.webp#only-light){ width="1280" height="800" loading=lazy }
![support-docs's Search tab in the browser: Search picked beside Compare settings and Test questions, the question How long do refunds take?, the options Passages 5, Search Bedrock decides, Data source All of them, Metadata and Rerank, then the answer, refund-policy.pdf, page 3 matches best, with 5 passages from 4 files, the best score 0.80, and the passages with the question's words marked beside the files they come from](../images/browser-kb-search-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

support-docs's Search tab, asked how long refunds take.
{ .muted }

**Search** asks the knowledge base without a model, so you see what an answer would be written from. Three ways to try it:

- **Search** says which file matches best, then shows the passages, best first, each with its score and your words marked. A file's name opens it on the Files tab.
- **Compare settings** asks the same question by meaning, and by meaning with keywords, 5 and 10 passages each, and shows where each passage ranks under each setting, and what a setting adds.
- **Test questions** takes a line per question, `How long do refunds take? | refund-policy.pdf`, and says how many find the right file and where it ranks, the ones that miss first.

Narrow any of them to one data source, or to files whose metadata matches (`team = billing; year >= 2024`). The question is in the address, so a link asks it again.

### Chat with it { #kb-chat }

![support-docs's Chat tab in the browser: History and New chat under the page's tabs; the question How do refunds work? and its answer with citations 1 to 3, a chip for each source, and how much is grounded, the cost and the time; citation 1 is picked, so the Sources panel beside it shows refund-policy.pdf's passage whole; the question box waits at the bottom for a follow-up, with the model, Answer and the settings in it](../images/browser-kb-chat-light.webp#only-light){ width="1280" height="800" loading=lazy }
![support-docs's Chat tab in the browser: History and New chat under the page's tabs; the question How do refunds work? and its answer with citations 1 to 3, a chip for each source, and how much is grounded, the cost and the time; citation 1 is picked, so the Sources panel beside it shows refund-policy.pdf's passage whole; the question box waits at the bottom for a follow-up, with the model, Answer and the settings in it](../images/browser-kb-chat-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

support-docs's Chat tab: a click on a citation opens the passage behind it.
{ .muted }

**Chat** is the whole [Chat page](bedrock_chat.md#chat) on this knowledge base: answers written as you watch, citations, follow-up questions, [the files it looks in](bedrock_chat.md#chat-files), the model and the settings. Look at another tab while it answers and come back: the conversation is still there, and so is the answer. The list's panel has a **Chat** button that opens it, and **Ask it in the chat** on the Search tab puts your question in its box.

!!! tip "Worth knowing"
    Opening a file reads its chunks with one Retrieve, and asking it a question costs two. The file list is kept for five minutes, so stepping through files reads only each file.
