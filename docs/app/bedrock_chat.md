---
title: "Amazon Bedrock in the browser"
description: "How to chat with a Bedrock knowledge base in aws-analyzer: sources beside each answer, which files it looks in, settings, tests of your own questions, and models."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/bedrock.svg" alt="" width="32" height="32"> Amazon Bedrock</p>

# Chat with a knowledge base { #chat }

Bedrock's **Chat** page asks a knowledge base questions and writes each answer in as Bedrock streams it, then shows which passages it cites.
{ .lede }

<div class="quick" markdown>

Questions it answers
{ .qgroup }

-   [Can I ask a knowledge base questions?](#chat) <span class="how">Bedrock › Chat</span>
-   [Can I change how it searches and answers?](#chat-settings) <span class="how">the Settings beside it</span>
-   [Which models can I use, and what's the cheapest way to call each?](#chat-models) <span class="how">Bedrock › Models</span>

</div>

![Bedrock's Chat page: the tabs Knowledge bases, Chat, Test and Models at the top, with History and New chat; the question How do refunds work? on the right and its answer under it, with citations 1 to 3 in the text, a chip for each source, and the model, how much is grounded, the cost and the time; citation 2 is picked, so the Sources panel beside the answer shows each cited passage whole, warranty.pdf marked, each with a button to see it in its document; the question box at the bottom holds the knowledge base support-docs, the model Claude Haiku 4.5, Answer and the settings](../images/browser-chat-light.webp#only-light){ width="1280" height="800" loading=lazy }
![Bedrock's Chat page: the tabs Knowledge bases, Chat, Test and Models at the top, with History and New chat; the question How do refunds work? on the right and its answer under it, with citations 1 to 3 in the text, a chip for each source, and the model, how much is grounded, the cost and the time; citation 2 is picked, so the Sources panel beside the answer shows each cited passage whole, warranty.pdf marked, each with a button to see it in its document; the question box at the bottom holds the knowledge base support-docs, the model Claude Haiku 4.5, Answer and the settings](../images/browser-chat-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

A click on a citation opens the passage behind it, beside the answer.
{ .muted }

Everything a question is asked with is in the question box: the knowledge base, which of its files, the model, whether you want an answer, and the settings. Type a question and press Enter (Shift+Enter starts a new line). The answer is laid out while it's being written, and you can already type the next question. The round button stops it.

Each citation is a small number in the text. Click one, or a source under the answer, to read the whole passage beside it. Under them: the model, how much of the answer is grounded in its sources, the estimated cost and the time. A note appears when something is worth checking, such as an answer that isn't grounded.

- **Answer** or **Search only**, in the question box: Search only asks Retrieve, for every passage the question finds, with no answer.
- **All passages found**, under an answer, searches for the same question, to see what the answer left out. **Answer it**, under a search, does the opposite.
- **Try again** asks a question that failed or was stopped once more, as you wrote it.
- **↑** in an empty box brings back your last question.

A question follows up on the ones before it, in one Bedrock session, as `ask()` does in a notebook. **New chat** starts over, and so does picking another knowledge base. **History** lists the earlier chats to pick up again: the server keeps each for 6 hours, while it runs.

## Ask only some of its files { #chat-files }

**All files**, in the question box, opens the knowledge base's indexed files: tick the ones your questions should look in.
{ .gist }

- Search by name or folder; Enter ticks the first match. A file that isn't listed can be added by pasting its whole `s3://` path.
- The button then names the file, or how many, and so does the line under each answer (*only refund-policy.pdf*).
- It applies from the next question on, in the same conversation. **All files**, in the box, goes back to all of them, and so does picking another knowledge base.

Only S3 and custom data sources keep a list of their files, so a web crawler's pages aren't in it, and the box says so. Listing them needs `bedrock:ListDataSources` and `bedrock:ListKnowledgeBaseDocuments`.

## See the document behind an answer { #chat-document }

**See it in the document**, under a passage, opens the file itself beside the answer, at the place the passage comes from.
{ .gist }

![Bedrock's Chat page with a source's document open beside the answer: the question How do refunds work? and its answer on the left, citation 1 picked; on the right the Document panel with a number per source, refund-policy.pdf, page 3, links to open it in S3 and download it, the cited passage, and the PDF itself open at page 3](../images/browser-chat-document-light.webp#only-light){ width="1280" height="800" loading=lazy }
![Bedrock's Chat page with a source's document open beside the answer: the question How do refunds work? and its answer on the left, citation 1 picked; on the right the Document panel with a number per source, refund-policy.pdf, page 3, links to open it in S3 and download it, the cited passage, and the PDF itself open at page 3](../images/browser-chat-document-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The PDF an answer cites, open at the page the passage is on.
{ .muted }

- **A PDF** opens at the passage's page, when Bedrock recorded one. The passage isn't marked on the page, so it stays above the file to compare.
- **Text, Markdown, Word and table files** open with the passage marked and scrolled to. If its words aren't there, the panel says so: often the file changed since the knowledge base last synced it.
- **The numbers** at the top step through the answer's other sources. Once a document is open, the next citation you click opens its document too, and **All passages** goes back.
- **Open in S3** shows it in its folder, and **Download** saves it. A source that isn't in S3, such as a web page, has **Open the page** instead.

The file is read from S3 with your own role, so this needs `s3:GetObject` on the knowledge base's bucket.

## See or download the conversation { #chat-download }

**History**, at the top right, lists every question so far, each a click away, and has the whole conversation to keep.

- **Markdown** downloads it to read or share: each question, its answer with its citations, and the sources they name.
- **JSON** downloads it for code: the same, with each passage's text and the settings each question was sent with.
- **Copy all** copies the Markdown.

## Settings { #chat-settings }

The sliders button in the question box, with how many settings are in use, opens what every question is sent with. The common ones (passages, search type, metadata filter, reranker, temperature, top P, max answer tokens, prompt template) are a click away. The search box finds any of the others that this boto3 can send with RetrieveAndGenerate. Each setting says what it does and what it takes. A value that can't be sent is reported before anything is asked. Settings are kept in your browser, and **Reset** goes back to the ones a new chat starts with.

!!! tip "Worth knowing"
    Every question is a RetrieveAndGenerate call: the model's tokens are billed as for any Bedrock call. The cost under each answer is an estimate from its length, since Bedrock doesn't report tokens for it.

## Test it on your own questions { #chat-test }

Bedrock's **Test** page has the commands that ask a list of questions and compare setups.
{ .gist }

- **Set up** picks the knowledge base, model and settings the tests ask with. They're the tests' own: the question box's aren't used here.
- **Ask** sends a list of questions with one setup, or with every combination of the settings you name.
- **Compare** shows earlier runs, one beside another, and what changed between them.

Asking calls the model once per question, so it costs what that many questions cost in the chat.

## Which model, and how it's called { #chat-models }

Bedrock's **Models** page lists the models you can use in the region by company, each with every way to call it and what each costs.
{ .gist }

Each company comes with its logo, how many models it has and its lowest price, and then its models, the newest of each family first. Beside each model is a tag for each way to call it: **This region** (on demand), a cross-region inference profile (**US**, **Asia Pacific**, **Global**, ...) or one your account made. The one `models()` uses has a stronger border. Click a model to see each way's ID to pass as `model=` with Copy, where it sends requests and its price per 1M tokens in and out. The one in use and the cheapest are marked, and a line says which to pick. A Global profile is often cheaper but can send requests to any region. The search box and the company chips narrow the list without asking AWS again; **List again** reads it afresh.
