---
title: "The agent"
description: "How to ask aws-analyzer a question about your AWS account in plain English, on its own page or beside the page you are reading."
---

<p class="eyebrow plain">The agent</p>

# Ask the agent { #agent }

**Ask the agent**, in the bar, opens the [agent](../agent.md) in a tab: ask a question in plain words, watch it read your account step by step, and get an answer that says where each fact came from.
{ .lede }

Type a question, or pick one of the questions under the box. While it works it tells you what it's about to check, and each step shows in plain words with what it found (*Read orders-etl's errors: 24 errors, 3 causes*); **■ Stop** makes it answer with what it has read so far. The answer reads like a short memo: what it found, then **What to do** as a numbered list, each with a link to the page showing more. Each small number in it is one of the steps, folded over the answer: click it to see what that step covered and where to look closer. **Behind the scenes** has the tool, the AWS operations and the data it returned. The line under the answer says how many steps and AWS reads it took, the tokens, the model's cost and the time.

Under the latest answer, **Ask next** offers two or three questions you may want to ask now, written by the model from the conversation (*Which events did orders-etl lose, and can they be replayed?*), never one already asked. The empty box shows the first in grey: **Tab** or **→** takes it, **↑ ↓** pick another, and typing anything replaces it. A click on a question puts it in the box without sending it, so you can change it first. `AgentView(follow_ups=False)` turns them off.

A question follows up on the ones before it. Before a big read it asks first: **Go**, **Smaller** or **Skip**. It only reads, as in a notebook: the same guard refuses anything but Get, List and Describe.

The model's name sits in the question box, beside Send: click it to pick another for the sessions you start from then on. On a new session a click on a model switches; in one with answers it asks first, then opens a new session, and the old one stays in the list with the model it had. On Amazon Bedrock, which keeps what it sends in AWS, the newest fast, balanced and most capable models come first, then your own inference profiles, then every model the region serves, each with its price. **Requests may go to** keeps them in this region or its geography, or lets them go anywhere. OpenAI, Azure OpenAI, Anthropic, Google Gemini and Ollama are down the left of the same menu.

Type `/` in the box for the agent's [ready-made commands](../agent.md#commands): ↑ ↓ pick one, Tab or Enter fills it in, and the line under the box says what it does and how to type it. Each service's side has an **Ask the agent** list of the commands for it; on a function's, bucket's or knowledge base's page, a click runs the command on that one (`/slow` on orders-etl's page asks about orders-etl), in the agent's tab.

## Turn an answer into a page { #artifacts }

**Make an artifact**, under an answer, makes a page of it you can keep, download and send to someone.

Pick a **Report** (what happened, why, and what to do), a **Walkthrough** (how it works or fails, a step at a time), **The code** (what it does line by line, and the change to make, when the answer is about a Lambda function or a notebook file), **Where the money goes** (what it pays for, and the ways to pay less, when what it's about has a cost) or a **Summary for someone else** (short, with no code and no AWS words). The page opens beside the conversation: point at a column to read it, click a cause for its fix, step through a walkthrough, copy a command. **Full window** gives it the whole tab, **Download** saves it as an HTML file, and closing it leaves a card under the answer that opens it again. **Change this**, on each part as you point at it, asks for a change to that part alone, and **Change** for the whole page; each change is a new version, and the version menu goes back to any of them. Type `/artifact` and what it should show for anything else.

A page of the costs has a calculator for the Lambda functions it's about: move what each call logs, how many calls there are or the memory, and see what a month would come to beside what it costs now.

**Design** changes how a page looks, at once and without asking the agent: *Ember* for most pages, *Newspaper* to read through, *Compact* for a team that knows the subject, *Big screen* for a meeting, and *Print*, black on white with everything a click would show written out. Pick an accent colour under them. New pages start with your last pick, and a download keeps the look you see. You can also say it: *make it ready to print*.

Beside a function's, bucket's or knowledge base's page, it opens full window. [What the pages can hold, and how they're kept apart from the app](../agent.md#pages).

## Ask for a file { #files }

Ask for a CSV or JSON of anything the agent can read, or paste a table and ask for it in another format: the answer has the file, with **Download**.
{ .gist }

No number in it is made up. The agent only picks where the rows come from and which to keep; the values are copied from there, then read back and compared one by one. The card says where they were copied from (click the small number to see that step), what was kept, and shows the first rows. If the step behind it stopped early, the card says the file holds only a part.

It converts files in S3 too: *Convert s3://acme-raw/exports/customers.parquet to CSV*. The box takes 4,000 characters, so put anything longer in S3. [Formats and limits](../agent.md#files) are in the agent's guide.

## Count and compare across functions { #shell }

Ask for a count no page shows, like *How often does each function read os.environ?* or *At what hours did orders-etl fail?*, and the agent chains commands over your functions' code and logs, as you would in a terminal.
{ .gist }

The command line is in the step (click it to see what came back), so you can check what was counted. The commands are aws-analyzer's own: they only read, start no program and never see a secret. [The commands and their limits](../agent.md#shell) are in the agent's guide.

## Helpers, and what's running { #helpers }

For a big question the agent starts helpers: agents of its own that each take a part, side by side.
{ .gist }

Each helper is a card with its task, its own steps as they happen and what it reported. The answer cites the helpers' steps like its own. They only read, behind the same guard, and count against the same limits; `aws-analyzer serve --no-helpers` turns them off, since they use more of the model.

**Running now**, over the question box, counts what's at work. Click it for a line each: this question's helpers and what each is doing, its own steps, and your other sessions, each with a link and a stop button.

To see it without an account, run `aws-analyzer demo` and ask *Look into each Lambda that failed, side by side*.

## Several questions at once { #sessions }

You don't have to wait for one answer before asking about something else: **New session** starts another agent while the others go on working.
{ .gist }

Each session is a conversation of its own, with its own follow-ups. They are listed on the left of the agent's tab: the ones that need you first (a big read waiting for **Go**, **Smaller** or **Skip**), then the ones at work with what each is doing now, then the finished ones with how their answer begins. Click one to open it, the pencil beside its title to rename it, or the bin on its line, twice, to delete it. Its address is its own too, so a bookmark or a reload opens it again.

You can leave the tab while they work. The top bar says how many are working, turns amber when one needs you, and the bell tells you when one has answered.

Three work at a time, and the next ones wait in line. All of them share a limit of $10 a day, shown under the list with what today's questions have cost; the pencil there changes it. Once it's reached, the questions at work finish and new ones are refused. A model whose price aws-analyzer doesn't know is held to 5 million tokens a day instead.

!!! note ""
    Sessions live as long as `aws-analyzer serve` runs: stopping it forgets them, along with what was spent and a limit you changed.

## Have it find a cause { #investigate }

On a Lambda function's or a VPC's page, **Investigate** on a problem has the agent find what's behind it, and shows the case right there.
{ .gist }

It's a session like any other, so it's listed here too, with everything it read, and you can ask it more. [What a case shows](lambda.md#investigate) is in Lambda's guide.

## Ask beside a page { #ask-drawer }

On every service's pages, lists included, **Ask the agent**, at the top, opens the agent in a panel on the right, so you can ask while you look. Click it again to close the panel.
{ .gist }

The panel starts with what the page says, in a sentence: *2 of the 5 runs read failed: KeyError: 'customer_id'*. Under it are questions about what's on screen, what's wrong first, and the ready-made checks on this thing (type `/`).

**Point at a row** to ask about it: rest the pointer on a run, an execution, a problem or a line in a list and click **Ask about this run**, or click *Point at something* and then the row. It goes with your next question as a tag in the box, and its ✕ takes it out. The run or file the page has open is a tag already.

**Click a number in the answer**, like `3`, and the row it's about lights up on the page.

Each question also carries the thing the page is about, the tab and the sentence the page says, so *What does this file do?* on the Code tab needs no name.

??? more "Sessions, links and services the agent can't read"
    - Each thing keeps a session of its own, so coming back to orders-etl finds what you asked about it. The clock shows your earlier question, **+** starts afresh, and the arrow opens the session in the agent's tab.
    - After each answer the panel offers shorter questions to ask next, and the box takes them with Tab.
    - A link in an answer about this thing opens its tab beside the panel; one about anything else opens a new tab.
    - The agent has no tools yet for ECS, Glue jobs, RDS, Redshift, IAM, Athena and CloudWatch Logs. There the panel says so, and the agent goes by what the page says.
    - The panel stays open from one page to the next until you close it. Drag its left edge to make it wider.
