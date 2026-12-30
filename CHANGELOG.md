# Changelog

What's new in each release of [aws-analyzer](https://pypi.org/project/aws-analyzer/).

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Before 1.0, a minor version (0.2.0) adds commands or
changes what one shows, and a patch (0.1.1) only fixes things. A change that could break a notebook starts with
**Breaking** and says what to change. To upgrade: `pip install -U aws-analyzer`.

## [Unreleased]

### Added

- 📊 **Browser: a DynamoDB table of log lines reads as a timeline** ([#PRNUM](https://github.com/utkarsh5026/aws-analyzer/pull/PRNUM))
  - When a table's items have a time, a level and a message, the *Items* tab groups them by run and step, errors in red.
  - Click a line to read the rest of it in place.
  - *Table* goes back to rows, and is remembered.

### Changed

- 📊 **Browser: an open DynamoDB item is easier to read** ([#PRNUM](https://github.com/utkarsh5026/aws-analyzer/pull/PRNUM))
  - The new *Attributes* tab lines up names and values, cuts a long key into named parts, and folds away what every item has in common.
  - A log line opens on its message, with a link to each S3 file in it. *All attributes* is now called *JSON*.
  - Lists leave out the start that every sort key shares, so you can tell the rows apart.
- 📊 **Browser: a DynamoDB list of one record is a table too** ([#608](https://github.com/utkarsh5026/aws-analyzer/pull/608))
  - An order with one line now looks like an order with three.
  - Names and values inside an item sit between thin rules, even when there's only one pair.
  - A lone record too wide or too nested for one row still shows a field to a line.
- 🌐 **Browser: every drop-down is the page's own, and says more** ([#607](https://github.com/utkarsh5026/aws-analyzer/pull/607))
  - Each shows what helps you pick: an execution's status and time, a storage class's price and catch, an index's size, a version's description.
  - A long one has a search box; the arrow keys, a letter and Enter work in all of them.
  - Home's service menu shows each service's icon.
- 📊 **Browser: DynamoDB's query menus match the page** ([#606](https://github.com/utkarsh5026/aws-analyzer/pull/606))
  - The menus on the *Query* and *Items* tabs have the page's own colours, in light, dark and every colour scheme.
  - On *Query*, the comparisons are grouped by what they read: the ones that can go by a key, and the ones checked item by item.
  - The attribute and *sort by* boxes list the table's fields, a key's first, each with an example value.

## [0.92.0] - 2026-12-29

### Added

- 🤖 **Browser: ask the agent beside every page** ([#597](https://github.com/utkarsh5026/aws-analyzer/pull/597))
  - *Ask the agent* opens a panel on the right on every service's pages and lists. It starts with what the page says and questions about it.
  - Rest the pointer on a run, an execution or a line in a list and click *Ask about this*, and your next question is about that row.
  - Click a number in the answer, and the row it's about lights up on the page.
- 🌐 **Browser: format JSON in the code editor** ([#599](https://github.com/utkarsh5026/aws-analyzer/pull/599))
  - The *Format* button lays out a JSON file that's all on one line, and JSON Lines too. Press it again to see the file as it is.
  - It works on a function's files and on S3 files, and never changes them.
  - *Tidy* does the same for the input you start a state machine with.
- 🌐 **Browser: every code file has its language's icon** ([#600](https://github.com/utkarsh5026/aws-analyzer/pull/600))
  - Python, JavaScript, TypeScript, JSON, YAML, SQL and more, in the file tree, tabs, search results, Go to and the agent's `@` list.

### Changed

- 📊 **Browser: one Query tab for DynamoDB** ([#604](https://github.com/utkarsh5026/aws-analyzer/pull/604))
  - The *Query writer* and *Query advisor* tabs are now one, *Query*: ask in words, pick fields, or check a query. Every way gives the same answer, and old links still open it.
  - *Pick fields* reads as a sentence and offers the table's own fields, with examples to click. It needs no model.
  - An index it suggests no longer sorts by a field that its items don't have.
- 📊 **Browser: DynamoDB items show what their payloads hold** ([#602](https://github.com/utkarsh5026/aws-analyzer/pull/602))
  - JSON, YAML, XML, CSV, tracebacks, pictures and tokens are recognised and laid out to read, compressed ones too. An open item takes most of the page.
  - Click a value for the Python that reaches it, compare two items, and search inside every payload read.
  - *Columns* picks what a wide table shows, and is remembered. A huge text in one column stays on one line, and opens under its row.
- 🌐 **Browser: long AWS commands are laid out to read** ([#601](https://github.com/utkarsh5026/aws-analyzer/pull/601))
  - A long `aws ...` command shows each option on its own line, and opens up the JSON it's given. Short ones stay on one line.
  - It's the same command, and *Copy* still copies it on one line, ready for any terminal.
- 🌐 **Browser: the code editor looks and works like VS Code** ([#600](https://github.com/utkarsh5026/aws-analyzer/pull/600))
  - The Explorer, search, tabs, path, command list and status bar are where VS Code has them.
  - It starts in VS Code's light or dark colours, as the page is. The gear at the bottom left has other themes, and *Match the page* for the look it had.
  - New keys: Ctrl Shift E for the files, Ctrl \ to split, Alt Z to wrap.
- 🌐 **Browser: the code editor is now Monaco, the one in VS Code** ([#599](https://github.com/utkarsh5026/aws-analyzer/pull/599))
  - The full-window editor has VS Code's find box, folding, go to line (Ctrl G) and details on hover. Marks, notes and the agent work as before.
  - The scroll bar shows where the lines that failed are.
  - It loads only when you open the editor, so the rest of the page is as light as it was.
- 🌐 **Browser: the code editor's file map is off** ([#599](https://github.com/utkarsh5026/aws-analyzer/pull/599))
  - It slowed long files down. *Show or hide the map of the file* in the Ctrl Shift P list brings it back.

### Fixed

- ⚡ **Browser: *Tidy* keeps big numbers in an event** ([#599](https://github.com/utkarsh5026/aws-analyzer/pull/599))
  - A number over 16 digits, such as an ID, was rounded when an event was tidied.

## [0.91.0] - 2026-12-29

### Added

- 🪣 **Browser: find S3 folders by what's in them** ([#594](https://github.com/utkarsh5026/aws-analyzer/pull/594))
  - *Describe it* now understands "all the folders where the files inside are 4 hours old", "folders nobody wrote to this month" or "export folders over 50 GB".
  - Or type it: `has:newer:4h`, `only:older:30d`, `files:>100`, `is:folder >10GB`. Each folder found shows its total size and when its newest file changed.
  - Dates take a time of day too: `after:2026-01-01T14:00`.
- 🤖 **Agent: finds S3 folders by what's in them, from the search box too** ([#594](https://github.com/utkarsh5026/aws-analyzer/pull/594))
  - Ask it *Which folders in acme-raw got files in the last 4 hours?*, in the browser or a notebook.
  - In the S3 search box, *Ask the agent instead* takes over a sentence the search can't do. It sends file names to your model, so only when you click.
  - A described search now keeps your sentence in the box; *Edit the search* shows its terms.
- 🔔 **Browser: open something running, move on, and be told when it's done** ([#593](https://github.com/utkarsh5026/aws-analyzer/pull/593))
  - Works by itself for Step Functions executions, knowledge base syncs, Glue runs, SageMaker training jobs and pipeline runs, and ECS deployments, whoever started them.
  - It goes on with the page closed and after a restart of `aws-analyzer serve`, and the page reads itself again if you stayed.
  - Click *Will tell you when it's done* to not be told, or turn off *Always tell me about what I open* behind the bell.
- 🌐 **Browser: one code editor for functions, state machines and S3 files** ([#592](https://github.com/utkarsh5026/aws-analyzer/pull/592))
  - The *Code editor* tab is always beside Watch and keeps what you had open. Ctrl O there finds a function, a state machine or an S3 file by its name, ARN or `s3://` path, up to 12 side by side.
  - *Open in the code editor* is on the Functions list, a state machine's Definition tab and S3's text files. In a definition, a click opens the code of the function a state runs.
  - Ctrl P finds a file, Ctrl Shift F searches everything open, and Ctrl Shift P lists what else it can do.
- 🎨 **Browser: themes for the code editor** ([#592](https://github.com/utkarsh5026/aws-analyzer/pull/592))
  - *Theme* has 13 to pick from, such as Dark Modern, Dracula, Monokai, GitHub and Solarized, or it matches the page; it also makes the code bigger.
- 🔎 **Browser: a better Ctrl F in code** ([#592](https://github.com/utkarsh5026/aws-analyzer/pull/592))
  - A small box over the code says which match you're on (*3 of 12*) and shows the first one as you type.
  - Match case, whole words and patterns are buttons in the box, and the map of the file marks every line found.
- 🤖 **Browser: put the code chat where you want it, and read it at a glance** ([#588](https://github.com/utkarsh5026/aws-analyzer/pull/588))
  - Beside the code, as an editor tab, or written into the code with each point under its line. The three buttons at its top move the same conversation.
  - Answers come in full, and type tells their parts apart: a large first sentence, a bold title per point, its explanation smaller and lighter.
  - Drag the side panel's edge to resize it, and `Aa` makes the text bigger.
- ⚡ **Browser: invoke a function many times at once and watch every call** ([#589](https://github.com/utkarsh5026/aws-analyzer/pull/589))
  - The Invoke tab keeps several events side by side, each with a name: send one, or all of them, without waiting for the last to answer. Up to 10 run at once.
  - Every call is a line on one clock, with its live log, the event it was sent and what it returned; or read all the logs as one stream.
  - Leave the tab and come back: the calls went on, and they're still listed.
- 🔀 **Browser: run a step's Lambda function again** ([#587](https://github.com/utkarsh5026/aws-analyzer/pull/587))
  - On an execution, *Run it again with this event* opens the function's Invoke tab with the event that step sent filled in. Nothing runs until you click Invoke.
  - It picks the alias or version the step called, and puts how it went then beside how it went now.
  - When it works, it says how to carry the execution on: the redrive command, or *Start again*.
- 🤖 **Agent: searches every function's code at once** ([#583](https://github.com/utkarsh5026/aws-analyzer/pull/583))
  - Ask *Which functions use the customers table?* or *Does any other function have this bug?*: one search reads them all and says which it couldn't.
  - It finds every function that defines or uses a Python name too, and names the ones that run the very same code.
  - In a notebook: `lam.search_all_code("customer_id")` and `lam.find_symbol_everywhere("load_orders")`.
- 🤖 **Agent: chains commands over your code and logs** ([#580](https://github.com/utkarsh5026/aws-analyzer/pull/580))
  - It can search, filter and count in one step (`grep ... | sort | uniq -c`, `awk`, `jq`, `diff`) over every function's code, their logs and what it read before.
  - The commands are aws-analyzer's own and only read: no program starts, nothing is written, and secrets are hidden first.
  - `AgentView(shell=False)` leaves it out.
- 🤖 **Browser: ask the agent about code, in the code** ([#579](https://github.com/utkarsh5026/aws-analyzer/pull/579))
  - Select lines of a Lambda function's code and pick *Explain*, *Why does this fail?* or *Make faster*, or press Ctrl K for your own question.
  - Type `@` to pick another file of the function to go with the question; `@db.py:20-30` names some of its lines.
  - A change it suggests is drawn in the file, old lines in red and new ones in green, for you to copy. Nothing is applied. Lines that failed in the last 24 hours are marked in the code; click one to ask why.
- ⚡ **Browser: find your way in the code editor** ([#579](https://github.com/utkarsh5026/aws-analyzer/pull/579))
  - A small map of the whole file, the path to the line you're on, and a function's first line kept in view as you scroll.
  - Rest the mouse on a name to see where it's defined and how often it's used.
- 🤖 **Agent: a much better code search** ([#578](https://github.com/utkarsh5026/aws-analyzer/pull/578))
  - It finds a text in any case, matches patterns that run over several lines, and says which function each match is in.
  - It can count matches per file first, show more lines around each, and page through the rest.
  - `lam.search_code(...)` and the browser's Code tab got the same, with `Aa` to tell upper from lower case.
- 🔀 **Browser: a state machine's graph goes full screen** ([#577](https://github.com/utkarsh5026/aws-analyzer/pull/577))
  - *Full screen*, or `F`, on a state machine's flow or an execution's path gives it the whole window, with the state you click beside it. Esc goes back.
  - Drag it from anywhere, a state included. It zooms where you point and further in and out than before.
- 🤖 **Browser: turn any answer into a page to keep and share** ([#576](https://github.com/utkarsh5026/aws-analyzer/pull/576))
  - *Make an artifact* under an answer makes a report, a walkthrough or a short summary for someone else, and opens it beside the conversation; `/artifact` and what it should show asks for anything else.
  - Pages have charts, causes beside their fixes, steps to click through and commands to copy, and look the same whichever model you use.
  - Download one as an HTML file, or open it full window. The agent is told which names and numbers in it no read returned.
- 🤖 **Browser: a page can show your code, explained** ([#576](https://github.com/utkarsh5026/aws-analyzer/pull/576))
  - *The code*, or `/artifact code`, shows the lines that matter with notes in plain words, and the error pinned to its line.
  - The lines are copied from what the agent read, never retyped. A change it suggests is marked as not run, with a button to copy it.
- 🤖 **Browser: a page can draw a map, and compare ways to go** ([#576](https://github.com/utkarsh5026/aws-analyzer/pull/576))
  - *Where the money goes*, or `/artifact cost`, draws what uses a function and what it pays for, each line as wide as its cost. Click a thing to follow its lines.
  - Ways to fix something can stand side by side: what each gives, the work and the risk.
- 🤖 **Browser: try a change to a Lambda function's bill on a page** ([#576](https://github.com/utkarsh5026/aws-analyzer/pull/576))
  - A page about costs has a calculator: move what each call logs, the calls or the memory, and see what a month would come to.
  - It starts from what was measured and AWS's prices, and aws-analyzer does the sums, not the model.
- 🤖 **Browser: pick how a page looks** ([#576](https://github.com/utkarsh5026/aws-analyzer/pull/576))
  - *Design*, over a page, redraws it at once as Ember, Newspaper, Compact, Big screen or Print, in any accent colour. New pages start with your pick.
  - Print writes out everything a click would show. Downloads keep the style.
  - Asking works too: "make it ready to print", "for a meeting". Pages you already have can be switched.
- 🤖 **Browser: change one part of a page, and go back** ([#576](https://github.com/utkarsh5026/aws-analyzer/pull/576))
  - *Change this* on a part of a page asks for a change to it alone (*Shorter*, *Plainer words*, or your own words); *Change* asks about the whole page.
  - Each change is a new version, and the version menu goes back to any of them.
- ⚡ **Browser: say which logs you want, in your own words** ([#575](https://github.com/utkarsh5026/aws-analyzer/pull/575))
  - Type "slow runs with a KeyError or a ClientError in the last 20 days" on a function's Logs tab and press *Ask in words*: a model writes the search, and each part it understood shows with a ✕ to leave it out.
  - When a read stops before the time you asked for, the page says how far it got and asks to raise the limit, up to 100,000 lines.
  - The model gets your request and the runs' field names, never a log line; it's the one picked on the Agent page.
- 🪣 **Browser: describe the S3 files you want in a sentence** ([#573](https://github.com/utkarsh5026/aws-analyzer/pull/573))
  - *Describe it*, in the S3 search box, turns "big csv files nobody has touched in a month" into the search (`.csv >1GB older:30d`), runs it, and says how it read each vague word.
  - Your agent's model writes the search and is sent only your sentence, never a file's name. What a search can't do, such as looking inside files, it says.

### Changed

- 🎨 **Browser: a new look, white and ink** ([#581](https://github.com/utkarsh5026/aws-analyzer/pull/581))
  - Every page is redrawn: the answer in large type, numbers and settings on ruled lines, and colour only for problems, health and the services' icons.
  - Corners are rounder, and buttons, fields and pickers that share a row are one height and line up.
  - Prefer the warm cream colours? Pick *Terracotta* in the palette button's Appearance menu. A scheme you picked before is kept.
- 🧰 **Names and searches ignore case, and typos get a suggestion** ([#578](https://github.com/utkarsh5026/aws-analyzer/pull/578))
  - `Orders-ETL` is `orders-etl` on every service, in notebooks, in the browser and for the agent; a typo is answered with the closest real names.
  - Log searches ignore case too: `keyerror` finds `KeyError`.
  - S3 folders and DynamoDB keys do differ by case in AWS, so there the close ones are offered instead.
- 🌐 **Browser: calmer notices in the corner** ([#590](https://github.com/utkarsh5026/aws-analyzer/pull/590))
  - Nim is there for each notice and shows what kind of news it is: a wave, a bug in a jar, a warning sign, a padlock. No more confetti for a finished report or a storm for a failure.
  - It makes one gesture and stands still. Notices fade out when they go, and one you're pointing at stays.
- 🔎 **OpenSearch: a search to copy that runs as it is** ([#585](https://github.com/utkarsh5026/aws-analyzer/pull/585))
  - The Python now has its imports, a client signed for that domain or collection, the query laid out and a line per result; only the query vector is left to fill in.
  - In the browser it's in colour, with Copy.
- 🎨 **All code in Cascadia Code** ([#585](https://github.com/utkarsh5026/aws-analyzer/pull/585))
  - The browser, the agent's pages and the guide use one font for code, commands and names. In a notebook it's used when your computer has it.
- 🤖 **Browser: Nim is relieved, not cheering, when it finds a cause** ([#584](https://github.com/utkarsh5026/aws-analyzer/pull/584))
  - At the end of an investigation it catches the bug in a jar and breathes out, once. A case you open again shows it holding the jar.
- ☁️ **Browser: Nim moves its arms and legs** ([#571](https://github.com/utkarsh5026/aws-analyzer/pull/571), [#572](https://github.com/utkarsh5026/aws-analyzer/pull/572))
  - Each mood is acted with the whole body and a prop: typing at a desk, a trophy when something worked, a white flag when it failed.
  - At rest it waters its flower, waves, stretches or dances now and then; with *reduce motion* on it stays still.
  - Its moods play a few rounds again, where most stopped after one.

### Fixed

- 🔀 **Browser: a state machine's page no longer mixes old and new data** ([#591](https://github.com/utkarsh5026/aws-analyzer/pull/591))
  - *Read again* reads every part of the page at once (the numbers, the graph, the executions, the one that's open), and the old data doesn't come back when you change tabs.
  - What was read over a minute ago is read again when you come back to it, and an execution that was still running is always read again.
  - On every service's page, going back after *Read again* now shows what it read, not what was there before it.
- 🤖 **Agent: one you're done with no longer stays in memory** ([#582](https://github.com/utkarsh5026/aws-analyzer/pull/582))
  - Python kept every agent, with its AWS clients, until the process ended, so making many in one notebook or `aws-analyzer serve` added up.
- ⚡ **Lambda: a log search that found many runs no longer miscounts them** ([#578](https://github.com/utkarsh5026/aws-analyzer/pull/578))
  - Runs it hadn't read whole could count as ones that worked, or slip past a `NOT`. The agent now counts only those it read, and says how far back it got.

## [0.90.0] - 2026-12-27

### Added

- 🤖 **Agent: makes CSV and JSON files, with no made-up numbers** ([#570](https://github.com/utkarsh5026/aws-analyzer/pull/570))
  - Ask "give me a CSV of what failed", or have it convert a file in S3 or a table you paste to CSV, TSV, JSON or JSON Lines.
  - It never types a value: each is copied from what was read, then compared with it, and the answer says where from.
  - Download it under the answer, or `save_files()` in a notebook; `AgentView(files=False)` leaves it out.
- 🤖 **Browser: one click has the agent find the cause** ([#567](https://github.com/utkarsh5026/aws-analyzer/pull/567))
  - *Investigate* on a Lambda function's page, on every problem and beside the verdict, reads the logs, code, changes and limits behind it. A VPC's page has it too, and a healthy page says *Look deeper*.
  - The case fills in on the page: how it happened step by step, what to do in order, what it ruled out and what it can't explain. Each claim opens the check behind it, and a guess says so.
  - It only reads, counts towards the agent's daily limit, and can be asked more.
- 🛜 **Agent: reads your VPCs** ([#567](https://github.com/utkarsh5026/aws-analyzer/pull/567))
  - Ask "why does orders-etl hang?" and it follows the function's subnets, routes, security groups and endpoints.
  - It says what each subnet can reach, what's open to the internet, and what the NAT gateways cost, with the command to fix it.
  - `/cant-connect` asks it for you; `toolkits=` without `"vpc"` leaves it out.
- 🤖 **Browser: the agent starts helpers, and shows what's running** ([#563](https://github.com/utkarsh5026/aws-analyzer/pull/563))
  - A big question is split between helper agents working side by side, each a card with its task, its steps and what it reported.
  - *Running now*, over the question box, lists every helper, step and other session at work; stop a session from there.
  - They use more of the model: `aws-analyzer serve --no-helpers` turns them off.
- 🤖 **Browser: several agents at work at once** ([#555](https://github.com/utkarsh5026/aws-analyzer/pull/555))
  - Start a new session while others work: they're listed beside the conversation, what needs you first, each saying what it's doing now.
  - *Ask the agent* beside a page keeps a session for each function, bucket or knowledge base, and the bar shows who is working or needs you on any page.
  - Three work at a time, and all of them share a limit of $10 a day, which you can change under the list. Changing the model applies to new sessions.
- ⚡ **Browser: what changed between two versions of a function** ([#553](https://github.com/utkarsh5026/aws-analyzer/pull/553))
  - A new *Changes* tab shows the code line by line, old against new, with the settings, libraries and AWS calls that differ.
  - It says first whether the change breaks runs by itself, and marks a line that needs a new permission.
  - Pick any two versions; with none published, it gives the command that keeps a copy of each deploy.
- ☁️ **Browser: Nim answers on every service** ([#546](https://github.com/utkarsh5026/aws-analyzer/pull/546))
  - S3, IAM, RDS, Redshift, VPC, OpenSearch, Athena, SageMaker and CloudWatch Logs now have questions of their own under the page's first sentence.
  - It says why something is wrong, how bad that is, whether the fix is safe (*Can I delete it?*, *Will fixing it interrupt anyone?*) and what the money is for.
- ☁️ **Browser: Nim answers on seven more services** ([#539](https://github.com/utkarsh5026/aws-analyzer/pull/539))
  - A failing state machine, API, queue, topic, rule, Glue job, ECS service or throttled DynamoDB table says why, whether it's serious or anything is lost, and the command that helps.
  - A knowledge base says why some files aren't found, and whether its answers can be wrong.
  - Only what was read is used (no AI); a question that can't be answered isn't shown.
- 🌐 **Browser: signs you in to AWS, or says how** ([#538](https://github.com/utkarsh5026/aws-analyzer/pull/538))
  - With no sign-in, or one that ran out, the page shows the command to run; *Try again* goes on without a restart.
  - Pick one of the machine's AWS profiles with a click when nothing says which to use.
  - One line on any machine, nothing to install: `uvx aws-analyzer serve`, or `uvx "aws-analyzer[demo]" demo` without an account.
- 🔔 **Browser: a bell for everything that finished or failed** ([#536](https://github.com/utkarsh5026/aws-analyzer/pull/536))
  - Invoke a function, start an execution, ask the agent or copy files, then leave: Nim tells you on any page when it's over.
  - The bell keeps it all, what needs you first, with what's still running and what Watch saw fail and recover.
  - Nim says where to start, and a failure has *Ask the agent why*.
- 🔐 **Browser: missing permissions are caught before a job starts** ([#542](https://github.com/utkarsh5026/aws-analyzer/pull/542))
  - Covers S3 uploads and copies, Lambda's *Invoke*, Step Functions' *Start*, Bedrock's *Sync now* and signed API test calls; nothing stops half way.
  - It checks the role that does the work too: a sync whose role can't read the bucket is stopped before it starts.
  - It gives the IAM policy to add, and *Try anyway*; without `iam:SimulatePrincipalPolicy` it says it can't tell and doesn't block.

### Changed

- 📅 **Browser: one time picker on every service** ([#566](https://github.com/utkarsh5026/aws-analyzer/pull/566))
  - The picker of Lambda's logs is now on VPC, API Gateway, Step Functions, messaging, ECS, Redshift, RDS, SageMaker, DynamoDB, Glue, log groups and knowledge base syncs.
  - The lists have it too, and a line opens its page on the same days.
  - Pick any days, such as Nov 3 to Nov 9, not only the last 7 or 30, and the numbers, charts and findings are about them.
- 🤖 **Browser: the agent's work in plain words** ([#563](https://github.com/utkarsh5026/aws-analyzer/pull/563))
  - It says what it's about to check, then each step reads as a sentence with what it found, not as a tool call.
  - Tools, AWS operations and raw data are under *Behind the scenes* in an opened step.
- 🤖 **Browser: the agent's model is picked in the question box** ([#554](https://github.com/utkarsh5026/aws-analyzer/pull/554))
  - Click the model's name beside Send, then a model: new sessions answer with it, and the ones you have keep theirs.
  - One searchable list with prices, suggested models first; one switch says how far requests may travel.
  - The other providers are in the same menu, each saying where what the agent reads goes.
- ⚡ **Browser: Lambda links open the function's own page** ([#545](https://github.com/utkarsh5026/aws-analyzer/pull/545))
  - A link to a function's errors, logs, runs, performance or code opens that tab, from the agent's answers too, not a notebook report.
  - Old bookmarks go there by themselves, and *See it as a report* is gone; in a notebook nothing changes.

### Fixed

- 🛜 **VPC: the command that moves a subnet to another route table works** ([#567](https://github.com/utkarsh5026/aws-analyzer/pull/567))
  - It replaces the route table the subnet has, where AWS refused the one shown before.
- 📅 **Browser: the log groups' time picker no longer closes as you open it** ([#567](https://github.com/utkarsh5026/aws-analyzer/pull/567))
  - It stays off until CloudWatch's numbers are in.
- 📅 **Browser: no page's time picker drops a click as the page opens** ([#568](https://github.com/utkarsh5026/aws-analyzer/pull/568))
  - It stays off until the page has read its window, where it used to be on for a moment first.
- 📨 **Browser: a name opens the right queue, topic or rule** ([#564](https://github.com/utkarsh5026/aws-analyzer/pull/564))
  - Opening something by its name alone from another thing's page no longer brings you back to that page.
  - On every service, a slow answer for a page you left no longer takes the place of the one you're on.
- 🌐 **Browser: no error in the terminal when you close a tab** ([#564](https://github.com/utkarsh5026/aws-analyzer/pull/564))
  - Closing or reloading the page while it loads printed a long traceback, though nothing was wrong.
- 🚪 **Browser: a garbled sentence in *Why it failed*** ([#564](https://github.com/utkarsh5026/aws-analyzer/pull/564))
  - With no address in the pasted error, it now reads "I don't know which address was called."
- 🤖 **Agent: three slips about API Gateway** ([#548](https://github.com/utkarsh5026/aws-analyzer/pull/548))
  - It no longer says an API's access log lacks Lambda's request IDs when the log records them.
  - A WebSocket API's routes behind `$connect` aren't called open to anyone.
  - An API or state machine that doesn't exist is a plain answer, no longer a failed read the agent checks twice.
- 🤖 **Agent: sees all of a small DynamoDB table** ([#548](https://github.com/utkarsh5026/aws-analyzer/pull/548))
  - Up to 1 MB, it reads every item instead of a sample, so a rare odd item isn't missed.
  - One read of all your tables now says which are unused, expire items, or lack recovery or deletion protection.
- 🤖 **Agent: compares what idle knowledge bases cost** ([#548](https://github.com/utkarsh5026/aws-analyzer/pull/548))
  - The list of knowledge bases has each one's cost while nobody asks anything, so it needn't open them one by one.
- 🤖 **Agent: no longer installs orjson** ([#557](https://github.com/utkarsh5026/aws-analyzer/pull/557))
  - Its newest release has a critical vulnerability and no fix; saved chats and memory now use meteorjson, a patched fork.
  - `pip uninstall orjson` removes the old copy, if nothing else you use needs it.

## [0.89.0] - 2026-12-26

### Added

- 🛢️ **Browser: RDS and Aurora, is it full, slow or out of connections** ([#541](https://github.com/utkarsh5026/aws-analyzer/pull/541))
  - *RDS & Aurora* opens with what runs out next, such as a disk that's full in 6 days, and shows how much each database uses of every limit.
  - A database's page shows each limit hour by hour, a filling disk up to the day it's full, its cost and the commands that fix it, and what a version past its support adds to the bill.
  - Its *Queries* tab shows when queries wait their turn, the statement behind it and what usually helps. It never signs in to a database or runs SQL.
- 📊 **Browser: say what you want from a DynamoDB table, get the query** ([#534](https://github.com/utkarsh5026/aws-analyzer/pull/534))
  - Type it in plain words on a table's Overview: an agent reads its keys, indexes and items' shapes, then writes and tries the query.
  - *Check my query* takes one that fails: it says what's wrong and why, and writes one that works.
  - Ask it why, or for a cheaper one. The model never sees an item, only values you tick *Let it see values* for.
- 🚪 **Browser: find out why an API call failed, and test one** ([#540](https://github.com/utkarsh5026/aws-analyzer/pull/540))
  - *Why it failed*: paste what the caller saw, and Nim shows where the call stopped, checks every reason for that error and gives the command that fixes it.
  - *Test* calls a route when you press Send (GET, HEAD and OPTIONS only) and shows how far it got, what came back and what its Lambda function logged.
  - *Check-up* holds every route against its settings without calling it, and *What changed* shows what was deployed or edited around the day errors began.
- 📚 **Browser: sync a knowledge base from its page** ([#537](https://github.com/utkarsh5026/aws-analyzer/pull/537))
  - Each data source says how many of its files are synced and what the next sync would add, update and remove.
  - *Sync now* starts it and counts the files as they're done, then says what changed and which files failed.
  - It needs `bedrock:StartIngestionJob`; nothing in a notebook, and not the agent, can start one.
- 🏬 **Browser: Redshift, is it up and worth its cost** ([#533](https://github.com/utkarsh5026/aws-analyzer/pull/533))
  - *Redshift warehouses* lists a region's clusters and Serverless workgroups together, the ones in trouble first.
  - A warehouse's page says if its queries wait, how many hours nobody uses it and what it costs, with the commands that fix it.
  - It never runs SQL: what only the database knows is a query to copy.
- 🔑 **Browser: IAM roles, who can get in and what they can do** ([#532](https://github.com/utkarsh5026/aws-analyzer/pull/532))
  - *IAM roles* puts every role on a map of how open it is against how much it can do, and says which to close first.
  - A role's page shows who can use it, what it can do in each service and what it never uses, with the commands to take that off.
  - *Can it do this?* takes a pasted AccessDenied error and says what stops the call, with the smallest policy that allows it.
- 🤖 **Agent: reads SQS, SNS and EventBridge** ([#531](https://github.com/utkarsh5026/aws-analyzer/pull/531))
  - Ask why a message never arrived: it follows it hop by hop, and names where it's lost and the command that fixes it.
  - `/where-did-it-go shop` and `/dead-letters` ask it for you; `/health`, `/cost`, `/security`, `/explain` and `/unusual` work on queues, topics and rules too.
  - It never receives a message, so it can't say what one holds; `toolkits=` without `"messaging"` leaves it out.
- ☁️ **Browser: ask Nim why, how serious it is and what to do first** ([#526](https://github.com/utkarsh5026/aws-analyzer/pull/526))
  - Questions under a page's verdict open an answer in a bubble, with the command to copy, made from what was read (no AI).
  - A failing Lambda function's say why it fails, and whether its failed events are lost or kept.
  - An error can say what to do about it: the server that stopped, a sign-in that ran out, AWS asking for a pause.
- 📨 **Browser: a queue, live on its page** ([#522](https://github.com/utkarsh5026/aws-analyzer/pull/522))
  - *Right now* says if a queue is draining and when it's empty, growing, or if nothing is taking its messages and what to check.
  - It marks the moment messages fail for good, with buttons to the errors of the function that reads the queue.
  - It looks every 5 seconds while the page is open, for 15 minutes at most; *Stop* ends it, and no message is ever received.
- 📊 **Browser: a query advisor for DynamoDB tables** ([#521](https://github.com/utkarsh5026/aws-analyzer/pull/521))
  - Say what your code knows about the items it wants: it tries each key and index, and shows the one that reads the least.
  - When no key fits, it designs the index that would, with its cost and the command that creates it.
- 📊 **Browser: DynamoDB reads as code to copy** ([#521](https://github.com/utkarsh5026/aws-analyzer/pull/521))
  - *Code* on the Items tab and on an open item writes the same read in Python, the AWS CLI or JavaScript.
- 🌐 **Browser: watch DynamoDB tables and API Gateway APIs** ([#516](https://github.com/utkarsh5026/aws-analyzer/pull/516))
  - A table needs attention when it keeps throttling, and says if it's reads or writes, and on which index.
  - An API needs attention when its requests end in a 5xx, and names the route and the error from its access log.
  - *Tell me when…* a table's new index is ready, or an API's next 50 requests had no server error.
- 🧩 **Browser: Glue jobs, which are failing and why** ([#515](https://github.com/utkarsh5026/aws-analyzer/pull/515))
  - *Glue jobs* lists the region's jobs, the ones in trouble first, with their newest runs, what starts them and what they cost a month.
  - A job's page says in one sentence whether it works, why runs fail and what that cost, and when fewer workers or a newer version would cost less.
  - A run's page explains its error in plain words, with the line of the script and the log lines that say so.
- 🌐 **Browser: save what you watch as a set** ([#513](https://github.com/utkarsh5026/aws-analyzer/pull/513))
  - Press *Sets* on the Watch tab to keep the wall under a name, like Checkout, and open it again with a click.
  - It asks before dropping something that's in no set, and keeps what you're waiting to be told about.
  - A state machine's page has *Watch it and what it calls*, which puts the whole workflow on the wall.
- 🧸 **Try it with no AWS account: `aws-analyzer demo`** ([#511](https://github.com/utkarsh5026/aws-analyzer/pull/511))
  - `pip install "aws-analyzer[demo]"`, then `aws-analyzer demo` opens the whole page on a made-up account.
  - Nothing reaches AWS and nothing costs anything: invoke functions, start executions and upload files freely.
- 🔔 **Browser: "Tell me when…" says once when something is over** ([#511](https://github.com/utkarsh5026/aws-analyzer/pull/511))
  - Be told when a queue is empty, when an execution finishes, or when a function's next 10 or 50 calls have worked.
  - Press *Tell me when…* on its page, on a running execution, or the bell on its row in *Watch*.
  - It says so on whatever page you're on, and as a desktop notification while the page is hidden, if your browser may show them.
- 🪵 **Browser: follow one request through every log** ([#508](https://github.com/utkarsh5026/aws-analyzer/pull/508))
  - CloudWatch Logs' new *Follow a request* tab shows each service it went through on one clock, where it failed and the longest silence.
  - Paste an ID, or click *Follow this request* on any line. It also follows the other IDs the request goes by.
- 🪵 **Browser: search logs by JSON field** ([#508](https://github.com/utkarsh5026/aws-analyzer/pull/508))
  - Type `status:504`, `duration>1000` or `-path:/health`, or click a value in *Fields to filter by*.
  - The values your errors share come first.
- 🚢 **Browser: Amazon ECS, every service and why its tasks stop** ([#503](https://github.com/utkarsh5026/aws-analyzer/pull/503))
  - *ECS* lists every cluster's services, the ones that are down or short of tasks first, with their CPU, memory and cost a month, and the tasks run on their own.
  - A service's page says in one sentence whether it's up and why not, with what to fix, and each stopped task opens to its last log lines.
  - It says when a smaller Fargate task would do, and what that saves.
- 🪣 **Browser: S3 has Analytics, in the browser itself** ([#501](https://github.com/utkarsh5026/aws-analyzer/pull/501))
  - *Analytics*, beside *Files*, adds up the folder or bucket you're in: what takes the space, what it costs and what to fix. Click a tile to go into it.
  - Drag a line to try a lifecycle rule or clear old versions, and see what it saves before you copy the command.
  - Tick duplicate files to get a script that deletes them, check a backup against its folder, and find files a job couldn't read.
- 🌐 **The browser's sidebar can sit on the right** ([#494](https://github.com/utkarsh5026/aws-analyzer/pull/494))
  - The button at the foot of the sidebar's icons moves it to the other edge of the page, and back.
  - Your browser remembers where you left it.
- 💬 **Browser: ask a knowledge base only some of its files** ([#495](https://github.com/utkarsh5026/aws-analyzer/pull/495))
  - *All files*, in the chat's question box, lists the knowledge base's files to search and tick, on its *Chat* tab and on Bedrock's Chat page.
  - Each answer says which files it was kept to.
- 📚 **Browser: see everything a knowledge base is connected to** ([#497](https://github.com/utkarsh5026/aws-analyzer/pull/497))
  - Its *Connections* tab maps its buckets, model, vector database, index and fields, and the agents that ask it. Click one to open it or see what stops without it.
  - *Follow it into the index*, on a file, shows each chunk and the fields that hold it, or where the file got stuck.
  - Bedrock's *Connections* page shows what the region's knowledge bases share, and collections nothing uses.
- 📚 **Browser: open a knowledge base's file in S3** ([#498](https://github.com/utkarsh5026/aws-analyzer/pull/498))
  - *Open in S3*, on a file of its *Files* tab, shows the file in its folder, in a new tab.
  - A file that's gone from the bucket has no button.
- 🪣 **Browser: open an S3 file in a tab of its own** ([#510](https://github.com/utkarsh5026/aws-analyzer/pull/510))
  - Right-click a file and pick *Open in new tab*: the tab shows just that file, with its preview, details, versions and share link.
  - *Open in new browser tab* does the same outside the app; folders and buckets have both too.
  - The same menu copies the S3 path and downloads the file.

### Changed

- 🌐 **Browser: log lines in colour, by level** ([#519](https://github.com/utkarsh5026/aws-analyzer/pull/519))
  - Each line's level is a badge with its own icon: red error, amber warning, green OK, blue info, violet debug.
  - A line is *OK* when its level is `SUCCESS` or it logs an HTTP 2xx status, never from what its words say.
  - Request and trace IDs are in violet, in CloudWatch Logs, Lambda runs, Step Functions' live logs, ECS tasks, Glue runs and Watch.
- 🌐 **Browser: code and commands in colour** ([#517](https://github.com/utkarsh5026/aws-analyzer/pull/517))
  - Every AWS CLI command is coloured by its parts: the service, the options, the paths and any JSON in it.
  - S3's snippets sit in a small window that says what runs them, the AWS CLI's with AWS's logo, and are set in Cascadia Code.
- 🪵 **Browser: CloudWatch Logs shows when each error started, and whether it's new** ([#508](https://github.com/utkarsh5026/aws-analyzer/pull/508))
  - Each error has a row of dots over the time you picked, compared with as much time before, and a busy log group's older errors are counted too.
  - Drag across the chart to read only that stretch.
  - *Kinds of line* sorts thousands of lines into what they say, so you can hide the noisy ones.
- 📨 **Browser: SQS, SNS and EventBridge have pages of their own** ([#509](https://github.com/utkarsh5026/aws-analyzer/pull/509))
  - *Queues*, *Topics* and *Rules* are lists you can search, the ones that need a look first, with no menu of reports beside them.
  - Click one for its page: whether messages get through, a map of what sends to it and reads it, what to fix, and its settings in plain words.
  - *Dead letters* links each queue's failures to the function whose errors say why. Old links still work.
- 📜 **Browser: live logs can be paused** ([#507](https://github.com/utkarsh5026/aws-analyzer/pull/507))
  - *Pause* holds the list still while you read, on a function's *Logs* tab, CloudWatch Logs and Watch. The button says how many lines or runs are waiting.
- 🪣 **Browser: a calmer S3 file list** ([#504](https://github.com/utkarsh5026/aws-analyzer/pull/504))
  - Files get the full width, so long names fit. *Info* shows the folder's space and changes beside them.
  - *Subfolders* is in *Filters*; *Bucket* and *Download .zip* are in the `⋯` menu.
  - *Ask the agent*, at the top, now opens beside the page you're on; the floating button is gone.
- 🌐 **Browser: a quieter top bar, tabs and sidebar** ([#504](https://github.com/utkarsh5026/aws-analyzer/pull/504))
  - Tabs narrow as you open more, and the ones that don't fit wait in the list at the end of the row. Right-click one to fold its service's tabs.
  - The sidebar's icons are grey, but for the service you're in and the one you point at.
  - Point at the region to see its name and whether uploads are on.
- 🌐 **A new logo** ([#505](https://github.com/utkarsh5026/aws-analyzer/pull/505))
  - The a of analyzer is now a magnifying glass, in the browser's tab and bar, the guides and README.
- 🌐 **Browser: a function's "Wired to" boxes open more things** ([#506](https://github.com/utkarsh5026/aws-analyzer/pull/506))
  - An API, a state machine, an event bus or a log group beside a Lambda function now opens its page; a bucket opens its own page.
  - A function a state machine calls in another region opens here, not in the AWS console.
  - Something in another account or region no longer links to a thing of the same name in yours.
- 🔑 **Browser: a missing permission says how to get it** ([#502](https://github.com/utkarsh5026/aws-analyzer/pull/502))
  - When AWS refuses a read, the page names the permission, whose role needs it, and the IAM policy to add.
  - *Everything for Lambda* (or the service you're on) gives one policy for all its pages, so you ask once.
  - *Copy a message for your admin* puts it in words to send.
- 🌐 **Browser: Watch shows everything on one clock** ([#500](https://github.com/utkarsh5026/aws-analyzer/pull/500))
  - Each thing you watch is a row over the same last hour, and a sentence says which failed first.
  - Point at a minute to read every row then; click it to see what they all wrote. *All its numbers* opens a row.
  - Their log lines are in one live list below, or only the errors.
- 🪣 **Browser: S3 opens on its buckets, with no menu beside them** ([#501](https://github.com/utkarsh5026/aws-analyzer/pull/501))
  - Everything the menu had is in the browser, its *Analytics* or a bucket's own page. Old links still work.
  - *Why 403?* is in the browser's ⋯ menu, and a file's *Versions* tab shows what it was before.
- 🚪 **API Gateway and VPC: open on their lists in the browser, with no menu beside them** ([#496](https://github.com/utkarsh5026/aws-analyzer/pull/496))
  - Click API Gateway or VPC to see every API or VPC, the ones with a problem first, then click one to explore it.
  - What the side menu listed is a tab on that page: *Errors*, *Calls*, *Routes*; *Subnets*, *Security groups*, *Endpoints*.
  - Old bookmarks still work: they open the tab.
- 🔀 **Step Functions: a step's input and output have room to read in the browser** ([#499](https://github.com/utkarsh5026/aws-analyzer/pull/499))
  - They show one at a time, as wide as the page allows, so long ARNs and S3 keys are easy to read.
  - *Input* and *Output* each say how much they hold, or that there's none.

### Fixed

- 🌐 **Browser: Watch goes on after a restart** ([#535](https://github.com/utkarsh5026/aws-analyzer/pull/535))
  - A restarted `aws-analyzer serve` watches again at once, before you open a page, and remembers a week of what failed and recovered.
  - Two servers on one profile and region no longer undo each other's changes, and only one of them reads AWS, so you pay once.
- 🌐 **Browser: commands copied from a fix run as they are** ([#532](https://github.com/utkarsh5026/aws-analyzer/pull/532))
  - A command at the end of a sentence in brackets, as ECS's fixes have, was copied with the closing bracket.
- 📨 **SQS: one command lets every blocked sender in** ([#531](https://github.com/utkarsh5026/aws-analyzer/pull/531))
  - `queue_info()` gave a command per sender, and running the second undid the first: each replaces the queue's whole policy.
- 🧰 **Browser: a right-click menu stays open** ([#526](https://github.com/utkarsh5026/aws-analyzer/pull/526))
  - It no longer closes by itself when the tabs or a live list scroll; scrolling yourself still closes it.
- 📚 **Browser: a question typed to a knowledge base's file stays typed** ([#529](https://github.com/utkarsh5026/aws-analyzer/pull/529))
  - Typing in a file's question box the moment it appeared could empty it again.
- 📊 **DynamoDB: throttled indexes are seen** ([#521](https://github.com/utkarsh5026/aws-analyzer/pull/521))
  - A table whose index was throttled was called healthy. Now the page, `table_info()`, `tables()` and the agent say so, and on which index.
  - The cost of requests now counts what the indexes read and write, so an on-demand table's may go up.
- 🤖 **Agent: a long conversation's summaries count in its cost** ([#524](https://github.com/utkarsh5026/aws-analyzer/pull/524))
  - A conversation too long for the model is summarized by a model call of its own, which an answer's cost and tokens left out.
  - Your dollar limit per question (`Budget(usd=)`) now counts it too, so a question that needs a summary can reach it sooner.
- 🔎 **Browser: a page opened right after the server starts no longer says `_DeadlockError`** ([#511](https://github.com/utkarsh5026/aws-analyzer/pull/511))
  - It happened when several parts of a page loaded the same service for the first time at once.
- 📜 **Browser: live logs no longer lose lines** ([#507](https://github.com/utkarsh5026/aws-analyzer/pull/507))
  - Stopping Live keeps the lines it brought. Starting it again, or a dropped connection, goes on from where it stopped.
  - A line CloudWatch takes up to 5 minutes to show is still found.
  - When more comes than fits, the page says so.
- 🪣 **Browser: a pasted S3 path finds the file, not only its bucket** ([#493](https://github.com/utkarsh5026/aws-analyzer/pull/493))
  - On Home and in Ctrl K, an `s3://` path, object ARN or S3 console link is the first result. Enter opens it in the S3 browser.
  - A path with nothing there says so.

## [0.88.0] - 2026-12-24

### Added

- 📊 **DynamoDB: opens on its tables in the browser, in place of its reports** ([#492](https://github.com/utkarsh5026/aws-analyzer/pull/492))
  - Every table in one list, throttled and unprotected ones first, with its items, reads and writes, billing and cost.
  - A table's page now does the rest: a spread sample and an exact count in *Items*, values and largest items over the whole table in *Schema*, and a *PartiQL* tab for a SELECT.
  - Anything that reads every item says first what it takes, and *Stop* keeps what it found. Old links open the tab that took their place.
- 🧰 **Browser: the cloud mascot goes home, and comes back** ([#490](https://github.com/utkarsh5026/aws-analyzer/pull/490))
  - Turn *Cloud mascot* off in *Appearance* and it walks into its little house with a suitcase; turn it on and it leaps out into confetti.
  - The switch works at once, clicks pass through, and a second click on it cuts the show short.
  - With "reduce motion" on in your system, the change is instant.
- 🔀 **Step Functions: compare two executions in the browser**
  - *Compare*, on an execution, puts it beside the last one that worked, or any you pick, and says what sets it apart.
  - Every state's time and tries are side by side, then the input fields one has and the other hasn't.
  - *Where time goes*, on a state machine's graph, now has a table of its states and what would make it faster.
- ⚡ **Lambda: a page for one run** ([#482](https://github.com/utkarsh5026/aws-analyzer/pull/482))
  - *Open this run's page*, in the Logs and Errors tabs, says why the run failed, what most likely called it, and what it had already written.
  - Its code sits beside its log: the lines that ran, the line it stopped on, and whether that line is new.
  - *Why this run and not the others?* compares it with the runs that worked, and *Copy for my coding agent* copies it all as text.
- 🧪 **SageMaker: one page in the browser, in place of its reports** ([#483](https://github.com/utkarsh5026/aws-analyzer/pull/483))
  - Tabs for this machine, its disk and environments, and for the account's bill, training jobs, endpoints, pipelines and who got in.
  - A failed training job has a page: the line of your script that broke, what to change, and its log.
  - Old links to SageMaker's reports open the tab that took their place.
- 🌐 **JSON in colour, everywhere in the browser** ([#478](https://github.com/utkarsh5026/aws-analyzer/pull/478))
  - The boxes for a Lambda event and an execution's input colour the JSON as you type, match brackets and indent for you.
  - So do a state's definition, a DynamoDB item, a formatted JSON file in S3 and a knowledge base's metadata file, to read.
- 🔀 **Step Functions: start an execution from the browser** ([#478](https://github.com/utkarsh5026/aws-analyzer/pull/478))
  - *Start again* on an execution opens the state machine's new *Start* tab with its input filled in, to edit and run; or start one with your own input.
  - The new execution is followed there, step by step, until it ends.
  - Nothing starts until you click *Start execution*. It runs for real and needs `states:StartExecution`.
- 💬 **Bedrock chat: see the document behind an answer, in the browser** ([#474](https://github.com/utkarsh5026/aws-analyzer/pull/474))
  - *See it in the document*, under a cited passage, opens the S3 file itself beside the answer.
  - A PDF opens at the cited page; text, Markdown, Word and table files open with the passage marked.
  - Needs `s3:GetObject` on the knowledge base's bucket, and says so when the file can't be read.
- 🧰 **Browser: watch several things at once** ([#471](https://github.com/utkarsh5026/aws-analyzer/pull/471))
  - The new *Watch* tab keeps the Lambda functions, SQS queues and Step Functions state machines you pick current, what needs attention first.
  - Press *Watch* on any of them, on its page or in a list. The wall says what reading CloudWatch costs.
  - A notice tells you on any page when one starts failing, and when it recovers.
- 🔀 **Step Functions: watch an execution live, its logs side by side** ([#476](https://github.com/utkarsh5026/aws-analyzer/pull/476))
  - A running execution opens on *Logs*: what it's doing now in a sentence, its flow filling in, and every step's log lines as they come.
  - Parallel branches and a Map's items each get a lane on one clock; *One stream* puts every line in time order instead.
  - Pause or drag back to any moment, search every step's lines, or show only the problems. It works on a finished one too.
- 💬 **Bedrock: chat with a knowledge base on its own page** ([#473](https://github.com/utkarsh5026/aws-analyzer/pull/473))
  - A knowledge base's new *Chat* tab, in place of the *Chat with it* button, answers from its files, with sources, follow-ups and settings.
  - Look at its files or syncs while it answers: the conversation is there when you come back.
  - The knowledge base list's panel has a *Chat* button too.
- 🧰 **Browser: turn the cloud mascot off** ([#472](https://github.com/utkarsh5026/aws-analyzer/pull/472))
  - *Appearance*, the palette button at the top right, has a *Cloud mascot* switch; off, plain icons say how things went.
  - Its animations go too, and a replay moves a dot instead. The choice is kept in your browser; it's on until you turn it off.

### Changed

- 🔀 **Browser: Step Functions opens on its state machines**
  - Click Step Functions and you see every state machine; click one and everything about it is in its tabs. The side menu of reports is gone.
  - The list says how many executions ran in 7 days, the share that didn't succeed and about what they cost a month.
  - Old links to a report open the page that took its place, and nothing changes in a notebook.
- 💬 **Browser: Bedrock is one place, and its chat keeps everything in the question box** ([#479](https://github.com/utkarsh5026/aws-analyzer/pull/479))
  - Bedrock chat is now a page of Bedrock, beside *Knowledge bases*, *Test* and *Models*. Old links still open.
  - Knowledge base, model, answer or search only, and settings are in the question box; only an answer's sources open beside it.
  - *History* holds the questions so far, the downloads and your earlier chats.
- ⚡ **Browser: Lambda opens on its functions** ([#481](https://github.com/utkarsh5026/aws-analyzer/pull/481))
  - Click Lambda and you see every function; click one and you're on its page. The page and side menu in between are gone.
  - What's running now is a button above the list, and reads CloudWatch only once you press it.
- 🧰 **Browser: one line per problem, with a Copy button for each fix** ([#480](https://github.com/utkarsh5026/aws-analyzer/pull/480))
  - A warning several tables or buckets share is one line, not one each, with every one's AWS command under it.
  - A service with nothing in it says so, and where else to look, instead of "every check passed".
- 🧰 **Browser: news of an upgrade stays out of the way** ([#480](https://github.com/utkarsh5026/aws-analyzer/pull/480))
  - The gift button gets a dot; the card that covered the buttons under it is gone.

### Fixed

- 🧪 **SageMaker: the machine page's numbers hold still** ([#489](https://github.com/utkarsh5026/aws-analyzer/pull/489))
  - *Cost so far* counted up from $0 again every second, and CPU and memory at each reading. They now move on from the number shown.
- 🧰 **Browser: it asks which region to read when none is set** ([#480](https://github.com/utkarsh5026/aws-analyzer/pull/480))
  - Home answered "The server answered 500" and other pages showed notebook code. Now you pick a region and carry on.
- 🧰 **Browser: what the server may do is said the same everywhere** ([#480](https://github.com/utkarsh5026/aws-analyzer/pull/480))
  - With `--allow-uploads`, Home still said "Read-only". Lambda's and Step Functions' pages also name the button that runs something.
- 🧰 **Browser: tabs closed quickly stay closed** ([#471](https://github.com/utkarsh5026/aws-analyzer/pull/471))
  - Closing two tabs in a row, with a middle click or Alt W, could bring the first one back.
- 🧰 **Browser: a whole ARN finds its resource in every search box** ([#475](https://github.com/utkarsh5026/aws-analyzer/pull/475))
  - Ctrl K and each service's list found nothing for a pasted ARN; they now find what it names, Ctrl K reading its service first if needed.
  - The home page also reads ARNs of knowledge bases, OpenSearch, log groups, Glue tables, VPCs, APIs, S3 objects and table indexes.
  - An ARN from another region says so, instead of just finding nothing.

## [0.87.0] - 2026-12-23

### Added

- 🪵 **CloudWatch Logs: every log group's lines in one place, in the browser** ([#469](https://github.com/utkarsh5026/aws-analyzer/pull/469))
  - *CloudWatch Logs* shows the newest lines of the region's busiest log groups together: Lambda, ECS, API Gateway, RDS or your own.
  - Search them all for a word or a request ID, see the same error counted once, and turn on *Live* to follow new lines.
  - *Log groups* says what each one costs and how long it keeps lines. Reading needs `logs:DescribeLogGroups` and `logs:GetLogEvents` too.
- 🏛️ **Athena & Glue: what queries cost and why they fail, in the browser** ([#468](https://github.com/utkarsh5026/aws-analyzer/pull/468))
  - *Athena & Glue* opens with what's wrong first, what queries cost a day, and what to fix, over any stretch of time you pick.
  - *Queries*, *Costs*, *Failures*, *Tables* and *Crawlers* each say how they stand, with the details beside the list; every Glue table has a page.
  - *Price a query* says what your SQL would read and cost without running it. Old report links open these pages.
- 🔎 **OpenSearch: every collection and domain in the browser** ([#467](https://github.com/utkarsh5026/aws-analyzer/pull/467))
  - *OpenSearch* lists the region's Serverless collections and domains, problems first, with what Serverless bills even when idle.
  - Click a name for its page: *Overview* says what to fix, *Indexes* the vector fields and filters, *Documents* the ones without a vector.
  - *Search* there ranks the documents nearest to a question, or to another document. Old report links open these pages.
- 📚 **Bedrock: every knowledge base at a glance in the browser** ([#464](https://github.com/utkarsh5026/aws-analyzer/pull/464))
  - *Bedrock knowledge bases* lists the region's, the ones with a problem first, in place of the old report.
  - Each line shows its status, vector store, files read and failed at the last sync, and what it costs a month when idle.
  - Search it, narrow it, sort by a column, and click a line for a panel that says what's wrong and checks its files.
- 📚 **Bedrock: try a knowledge base's search in the browser** ([#465](https://github.com/utkarsh5026/aws-analyzer/pull/465))
  - A knowledge base's new *Search* tab shows the passages a question finds and the files they come from, with no model.
  - *Compare settings* tries the same question four ways; *Test questions* checks a list against the files that should answer them.
  - *Chat with it* opens the Chat page on that knowledge base.

### Changed

- 📚 **Bedrock: one list and one page per knowledge base, no menu of reports** ([#465](https://github.com/utkarsh5026/aws-analyzer/pull/465))
  - *Bedrock knowledge bases* opens the list right away, with the full width; click one and everything about it is in its tabs.
  - *Files*, *Syncs* and *Search* each open with one sentence saying how things stand, then the numbers and what to do.
  - Old links to a report still work, and nothing changes in a notebook.
- 🧰 **Browser: Nim wears an AWS cap** ([#462](https://github.com/utkarsh5026/aws-analyzer/pull/462))
  - The cloud mascot has a navy cap with an orange brim, wherever it appears.
  - It still puts on its hard hat to work and its nightcap to sleep.

### Fixed

- 📚 **Bedrock: a file opens beside the list again** ([#465](https://github.com/utkarsh5026/aws-analyzer/pull/465))
  - On a knowledge base's *Files* tab, a file you clicked opened under the whole list, out of sight.

## [0.86.0] - 2026-12-23

### Added

- 🧰 **Browser: see what's new after you upgrade** ([#459](https://github.com/utkarsh5026/aws-analyzer/pull/459))
  - The first time you open the page on a newer version, a card names what came since the version you had.
  - *What's new*, the gift button at the top right, lists every release with what it added, changed and fixed.
  - Each upgrade is told once; it reads the notes that came with the package, never the internet.
- 💬 **Bedrock chat: see and download the conversation in the browser** ([#457](https://github.com/utkarsh5026/aws-analyzer/pull/457))
  - *Conversation* at the top of the Chat page lists every question so far; click one to go to it.
  - Download it all as Markdown (answers, citations, sources) or JSON (with each passage's text), or copy it.
- 🛜 **VPC: every VPC at a glance in the browser** ([#453](https://github.com/utkarsh5026/aws-analyzer/pull/453))
  - *VPC › VPCs* lists the region's VPCs, the ones where something can't get out first, in place of the old report.
  - Each line shows what runs inside, a square per subnet (green gets out, red can't), its NAT traffic and its cost a month.
  - Search it, narrow it to *Can't get out* or *Empty*, sort by a column, and click a line for the VPC's page.
- 🪣 **S3: upload files in the browser, and see where they'll land first** ([#449](https://github.com/utkarsh5026/aws-analyzer/pull/449))
  - Drop files, folders or a zip on S3 › Browse: the page checks the path as you type, lays the files out as a tree and says which names are taken, before anything is sent.
  - A zip, .tar or .tar.gz opens to its files, to unpack or keep as one; big files go in pieces, with Pause and Stop.
  - Off until you start the server with `aws-analyzer serve --allow-uploads`; it needs `s3:PutObject`.
- 🪣 **S3: copy files to another folder or bucket in the browser** ([#449](https://github.com/utkarsh5026/aws-analyzer/pull/449))
  - Tick lines and pick Copy to…, drag them onto a folder, or Ctrl+C and Ctrl+V; the originals stay, and nothing is replaced unless you pick Replace.
  - On with the same `--allow-uploads`.
- 🔀 **Step Functions: open one execution in a tab of its own** ([#446](https://github.com/utkarsh5026/aws-analyzer/pull/446))
  - *Own tab* on the Executions tab (or press `o`) puts one execution on a wide page: the path it took beside where its time went, and the step you pick with its tries, log, input and output side by side.
  - Click a state or a row for its step, or use `j` and `k`; the address keeps the step, so a link opens on it.
  - An execution started by another one opens this way too, however long ago it ran.
- 🗂️ **DynamoDB: each table has its own page in the browser** ([#447](https://github.com/utkarsh5026/aws-analyzer/pull/447))
  - `#/dynamodb/@table/<name>` opens with a verdict, reads and writes by the hour, its key and indexes with what each lets you ask, and what to fix.
  - *Items* browses the table 50 items at a time, from the start or by key, on the table or an index, with filters; click a row for the whole item.
  - Table names in *Every table* are links to it, and it takes the place of the `table_info`, `scan`, `query` and `get` forms.
- 🗂️ **DynamoDB: a table's Schema tab shows what each kind of item holds** ([#452](https://github.com/utkarsh5026/aws-analyzer/pull/452))
  - It opens with what would trip up a query, such as an attribute that's a number in some items and text in others, with a link to the odd ones.
  - A grid shows which attributes each kind of item (`ORDER#…`, `PROFILE`) has; click one for its values, types and the items without it.
  - Pick a sample of 200, 1,000 or 5,000 items; Items' filters can now ask for a type too.
- 🧰 **Browser: meet Nim, the cloud with a magnifying glass** ([#450](https://github.com/utkarsh5026/aws-analyzer/pull/450), [#456](https://github.com/utkarsh5026/aws-analyzer/pull/456))
  - Nim plays the lead in every service's animation, follows your pointer, and is the agent's face.
  - Its look says how things went: a storm for an error, a padlock for a missing permission, fog when nothing matches, a nap when nothing needs doing.
- 🧰 **Browser tab: it moves, and each service in its own way** ([#445](https://github.com/utkarsh5026/aws-analyzer/pull/445))
  - Each service has its own animation while it's being read, and its icon a move of its own when you point at it.
  - New reports count up into place, tabs and sorted rows glide to their new spot, and a theme spreads out from your click.
  - Animations rest after a few rounds, and nothing moves if your system asks for reduced motion.
- 🧰 **Browser tab: watch what happened, on the page itself** ([#448](https://github.com/utkarsh5026/aws-analyzer/pull/448))
  - Step Functions: Replay on an execution walks a token through its graph, waiting where it waited, stumbling on each failed try and falling where it stopped; drag the slider to any moment, with the real time beside it.
  - API Gateway: a call replays its trip to the backend and back, and a 504 shows the function still working after the caller got its answer.
  - VPC, API Gateway and messaging maps carry dots, more on a busier wire, that bounce off where something is refused; a dead-letter queue's messages pile up on its box. An open map now rests instead of redrawing for ever.

### Changed

- 💬 **Bedrock chat: a shorter menu in the browser** ([#457](https://github.com/utkarsh5026/aws-analyzer/pull/457))
  - The Chat page takes the place of the *Chat* and *Settings* commands (`ask`, `new_chat`, `transcript`, `last`, `set`, ...) in the side menu and Ctrl K.
  - They all still work in a notebook, and an old link to one still opens.
- 🔀 **Step Functions: a state machine's Failures tab redesigned** ([#455](https://github.com/utkarsh5026/aws-analyzer/pull/455))
  - It opens on the failure to start with, then shows when each execution failed, a line per cause, with the deploys between them.
  - Pick a cause for what to do step by step, a Retry rule to paste when one would help, the Lambda run behind it and the commands that redrive its executions.
- 🔀 **Step Functions: a state machine's Definition tab redesigned** ([#455](https://github.com/utkarsh5026/aws-analyzer/pull/455))
  - Its JSON in colour with line numbers, to fold, search and wrap, and with dashes and accents as you wrote them, not as `\u2014`.
  - A list of its states beside it: click one to go to its lines, see what it calls and where it goes, copy its JSON or open it on the graph.
  - A state that risks something is marked on its line, with why.
- 💬 **Bedrock chat: the browser's Chat page redesigned** ([#454](https://github.com/utkarsh5026/aws-analyzer/pull/454))
  - Answers read as text, laid out while they're written; click a citation to read its whole passage beside the answer and open its file.
  - The question box grows as you type and holds Answer or Search only; a question that fails keeps its words, with Try again.
  - A new chat offers questions to start with and your earlier chats, kept for 6 hours while the server runs.

### Fixed

- ⚡ **Browser: a function that never ran no longer shows an error in Logs** ([#456](https://github.com/utkarsh5026/aws-analyzer/pull/456))
  - It says there are no logs yet, and when Lambda makes the log group.
- ⚡ **Browser: a function's Settings tab opens with what's wrong** ([#456](https://github.com/utkarsh5026/aws-analyzer/pull/456))
  - "3 settings worth changing", then each one, before what the function is.

## [0.85.0] - 2026-12-22

### Added

- 🔀 **Step Functions: each state machine has its own page in the browser** ([#425](https://github.com/utkarsh5026/aws-analyzer/pull/425))
  - `#/stepfunctions/@machine/<name>` opens with a verdict, its numbers in one strip, executions a day and its flow as a graph you can pan and zoom.
  - Colour the graph by where executions stop, where the time goes or the path one execution took; click a state for its retries, catches, limits and ASL.
  - A Lambda task opens the function's page and a child workflow its own; Executions, Failures and Definition are tabs of it.
- 🔀 **Step Functions: a list of every state machine in the browser** ([#427](https://github.com/utkarsh5026/aws-analyzer/pull/427))
  - Step Functions › State machines lists every state machine in the region, the failing ones first, the way Lambda › Functions lists functions.
  - Each line has its status, executions, the share that didn't succeed, average run time and cost a month; search, sort and views for Worth a look, Healthy, Express, Logging off and Not run.
  - Click one to see it at a glance with the functions it calls; Analyze reads its page and lists what to fix.
- 🔀 **Step Functions: open whatever a state calls** ([#442](https://github.com/utkarsh5026/aws-analyzer/pull/442))
  - A state machine's page lists everything it calls (tables, queues, topics, buckets, jobs ...), each a link to its page.
  - A thing the app has no page for, or in another region, opens in the AWS console.
  - An execution's steps link what they really called, and the execution a child state machine ran.
- 🔀 **Step Functions: inspect every execution in the browser** ([#442](https://github.com/utkarsh5026/aws-analyzer/pull/442))
  - A state machine's Executions tab charts every execution by when it started and how long it took, beside a list you filter by status or search by name or error.
  - Pick one to see why it failed, where its time went step by step with each try, its input and output, its path on the graph, and the Lambda run behind a failed step.
  - The commands to redrive it, start it again or read its history are there to copy; nothing is run.
- 🧰 **Browser tab: `aws-analyzer url` prints the link again** ([#441](https://github.com/utkarsh5026/aws-analyzer/pull/441))
  - Run it in another terminal once `serve`'s request log has scrolled the link away; `--plain` prints only the link.
  - `serve` keeps it in `~/.cache/aws-analyzer/servers/` (yours only) while it runs; `AWS_ANALYZER_SERVERS=off` turns that off.
- 🪣 **Browser tab: S3 search looks here first, then wider, in parallel** ([#434](https://github.com/utkarsh5026/aws-analyzer/pull/434))
  - Typing in S3's browser searches this folder first; a switch widens it to *And subfolders* or *Whole bucket*, read on the server with the matches arriving as they're found, and Stop.
  - Folders are listed on 16 threads at once, each page of names read about three times faster, up to 50,000 names; the best matches come first with the matching part marked.
- 🪣 **Browser tab: S3 search by size, date, type and regex** ([#434](https://github.com/utkarsh5026/aws-analyzer/pull/434))
  - One box takes `>100MB`, `newer:7d`, `before:2026-01-01`, `.csv`, `class:glacier`, `is:file`, `in:2026/`, `/regex/` and `-word`, here and across subfolders or the bucket.
  - Each term shows as a chip in words with an ✕; one it can't read says what's wrong and finds everything.
  - *Filters* holds the choices (type, size, changed, storage) and the list of terms, so the row above the list stays one box.
- 🪣 **Browser tab: S3 lists big folders about three times faster** ([#435](https://github.com/utkarsh5026/aws-analyzer/pull/435))
  - Pages of names are read in worker processes beside the server, so every processor helps: about 48,000 names a second where threads alone read 17,000.
  - `AWS_ANALYZER_LISTING_PROCESSES` sets how many (one fewer than the processors by default, at most 8); `off` turns them off.
- ⚡ **Browser tab: a function's VPC opens its page** ([#433](https://github.com/utkarsh5026/aws-analyzer/pull/433))
  - A Lambda function's Settings tab has Open the VPC's page beside its VPC: its subnets, routes, ways out and what to fix.
- ⚡ **Browser tab: invoke with a JSON file** ([#431](https://github.com/utkarsh5026/aws-analyzer/pull/431))
  - A function's Invoke tab has Upload .json beside Tidy, and takes a file dropped on the event editor.
  - The file's JSON fills the editor as written, ready to edit; one over Lambda's 6 MB is refused unread.
- 🚪 **API Gateway: a list of every API in the browser** ([#429](https://github.com/utkarsh5026/aws-analyzer/pull/429))
  - API Gateway › APIs lists every REST, HTTP and WebSocket API in the region, the failing and open-to-anyone ones first, the worst one's warning above the list.
  - Each line has its stages, who may call it, a status pill, calls a day, the 5xx share, a bar of its slowest calls against the time limit and its cost.
  - Views for Failing, Open to anyone, Near time limit, No access log and Not used; a click opens the API's page.
- 🧪 **SageMaker: This machine, live in the browser** ([#428](https://github.com/utkarsh5026/aws-analyzer/pull/428))
  - `#/sagemaker_env/machine` watches the notebook the page runs on: CPU, memory, GPU, disk and cost every 5 seconds, with the last 10 minutes as a chart.
  - Each kernel shows its notebook and whether it's running a cell, idle or forgotten and holding memory, with the command that stops it to copy.
  - A verdict, numbered fixes, what fills the disk and what's safe to clear beside them; nothing is stopped or deleted for you.

### Changed

- 🚪 **API Gateway: every tab of an API's page redesigned** ([#430](https://github.com/utkarsh5026/aws-analyzer/pull/430))
  - Errors shows each way calls failed as a lane of dots, what it means, what to do and the Lambda run behind it; Performance every call against the time limit and each route's spread.
  - Calls is a searchable list with chips by status, a bar per slice to narrow it and the picked call's time split, IDs and curl to copy.
  - Routes is a tree of who may call each route and where it goes; Stages puts the stages side by side with the commands that set the rest up.

### Fixed

- 🧰 **Browser: S3 files changed minutes ago no longer say "just now"** ([#432](https://github.com/utkarsh5026/aws-analyzer/pull/432))
  - A file's age counts minutes under an hour ("12 min ago"), where anything less than an hour old read "just now".
  - The ages in the S3 browser move on each minute while the page stays open.
- 🧰 **Browser on SageMaker: Lambda's Live logs follow the function again** ([#426](https://github.com/utkarsh5026/aws-analyzer/pull/426))
  - Live on a function's Logs tab said "The lines stream needs name." when the notebook's proxy dropped the WebSocket address's `?name=`.
  - The page now sends the function's name in the socket's first message too, so Live reads its log group whatever the proxy keeps.
- 🧰 **Browser on SageMaker: S3's Download .zip works again** ([#440](https://github.com/utkarsh5026/aws-analyzer/pull/440))
  - Download .zip in S3's browser showed SageMaker's "Invalid origin" page instead of saving the .zip.
  - The page's form posts now say which address they come from, which SageMaker's notebook proxy checks; other sites still never see the page's address.

## [0.84.0] - 2026-12-11

### Changed

- 🚪 **API Gateway: each API has its own page in the browser** ([#422](https://github.com/utkarsh5026/aws-analyzer/pull/422))
  - `#/apigateway/@api/<name>` opens with a verdict, its numbers in one strip, server errors a day and a map of where each route sends a call.
  - Fixes are numbered beside why calls failed, where their time goes and what it costs; one timeout reads as one fix.
  - Errors, Performance, Calls, Routes and Stages are tabs of it, each on the stage you pick.
- 🧰 **Browser: a tidier top bar** ([#417](https://github.com/utkarsh5026/aws-analyzer/pull/417))
  - Two rows: the search, region, agent and Appearance on one line, the tabs below with the full width to themselves.
  - Every control is the same height on one centre line; a service's tabs sit under a small label, not a pill.
- 🧰 **Browser: the side lists only the service's pages and commands** ([#423](https://github.com/utkarsh5026/aws-analyzer/pull/423))
  - The agent's ready-made checks (/health, /cost ...) left the side; the Ask drawer beside a function, bucket or knowledge base offers them.

### Fixed

- 🤖 **Agent: imports again on a fresh install** ([#422](https://github.com/utkarsh5026/aws-analyzer/pull/422))
  - A new langgraph-sdk stopped bringing orjson, which the agent's memory and saved chats need; aws-analyzer now asks for it.
- 🧰 **Browser on SageMaker: Lambda's Errors tab reads again** ([#418](https://github.com/utkarsh5026/aws-analyzer/pull/418))
  - It said "The server answered 404." behind the notebook's /proxy/ address; so did a knowledge base's files, the model list and S3's ranked files.
- 🛜 **VPC: a VPC named after its CIDR block opens** ([#418](https://github.com/utkarsh5026/aws-analyzer/pull/418))
  - A name with a slash, as the console's wizard gives (`genai-10.98.0.0/16-vpc`), no longer answers 404.
  - An address the server doesn't have now says which, rather than a bare "The server answered 404."

## [0.83.0] - 2026-12-06

### Added

- 🛜 **VPC: can what runs here get out?** ([#416](https://github.com/utkarsh5026/aws-analyzer/pull/416))
  - `VPCView().vpc_info('acme-prod')` says whether each subnet where something runs has a way out, with the fix as commands.
  - `subnets()`, `routes()`, `security_groups()`, `endpoints()`, `inside()` and `vpcs()` show the parts, and what NAT gateways and endpoints cost.
  - In the browser tab, each VPC has a page with a map of where each subnet's traffic goes.

### Changed

- 📨 **Browser: SQS, SNS and EventBridge get their own page** ([#414](https://github.com/utkarsh5026/aws-analyzer/pull/414))
  - The Overview says first whether messages are lost, then maps where they go: a red wire for each sender a queue keeps out, with the command that lets it in.
  - Numbered fixes beside the dead letters (and how long until they're deleted), what waits and the cost; Queues, Topics, Rules and Dead letters are tabs.
  - The messaging commands leave the menus; their calls and old addresses open the page.

## [0.82.0] - 2026-12-06

### Added

- ⚡ **Function list and Cost tab: AWS's suggested savings** ([#412](https://github.com/utkarsh5026/aws-analyzer/pull/412))
  - Under each function's cost, the list says what AWS Compute Optimizer would save on its memory ("AWS: −$31.20"), and a Can save view lists those functions.
  - The Cost tab says what AWS suggests and why, with a button that sets the memory what-if to that size.
  - It needs one read-only permission, `compute-optimizer:GetLambdaFunctionRecommendations`; when Compute Optimizer is off, the page says so and gives the command to turn it on.
- ⚡ **Lambda page: network check for a function in a VPC** ([#411](https://github.com/utkarsh5026/aws-analyzer/pull/411))
  - The Settings tab says, subnet by subnet, whether the function can reach the internet and AWS, and which share of its runs hang when one can't.
  - It catches a subnet routed straight to an internet gateway, a broken NAT gateway, no way out, S3 traffic paying the NAT gateway, and security groups that block HTTPS, each with the command to fix it.
  - The Errors tab links to it when a function in a VPC times out. It needs five read-only `ec2:Describe*` permissions.
- ⚡ **Function list: old runtimes flagged** ([#410](https://github.com/utkarsh5026/aws-analyzer/pull/410))
  - Above the list, a banner says how many functions run on a runtime past or near end of support, and when Lambda stops updating them.
  - It names the busiest one to move first, and to which runtime.
  - Show them picks the new Old runtime view, offered only when a function needs it.
- ⚡ **Lambda page: environment size, recursive loops and log class** ([#409](https://github.com/utkarsh5026/aws-analyzer/pull/409))
  - The Settings tab shows how much of Lambda's 4 KB its environment variables take, and warns near full (no value is read out).
  - It says whether Lambda stops recursive loops for the function, and gives the command when it doesn't.
  - It names the log group's class: an Essentials log group can't be read run by run, and says what to do.
- ⚡ **Browser tab: invoke a function from its page** ([#408](https://github.com/utkarsh5026/aws-analyzer/pull/408))
  - A function's new Invoke tab runs it once with an event: start from what its own runs logged, one shaped like its SQS queue or bucket, or a sample, then edit it.
  - Its log lines show up while it runs, then the call itself: what failed and on which line, run time, memory, cost, what it returned and the `aws lambda invoke` command that makes the same call.
  - A dry run checks you're allowed and runs nothing; the tab warns that a real call runs the function.

## [0.81.0] - 2026-12-06

### Added

- 🧰 **Browser tab: see every request and AWS call in the terminal** ([#406](https://github.com/utkarsh5026/aws-analyzer/pull/406))
  - `aws-analyzer serve` writes a line for each request the page sends and, under it, each AWS call made for it, with its status and time.
  - Failures are red, slow calls yellow; the link's token is never written.
  - `aws-analyzer serve --quiet` turns it off.
- 🤖 **Agent: questions to ask next** ([#400](https://github.com/utkarsh5026/aws-analyzer/pull/400))
  - After each answer, the agent writes two or three questions you may want to ask next, from the whole conversation (`answer.follow_ups`).
  - In the browser tab they're listed under the answer as *Ask next*, and the empty box shows one in grey: Tab takes it, a click puts it in the box to change before sending.
  - `AgentView(follow_ups=False)` turns them off.
- 🧰 **Browser tab: four more colour schemes** ([#399](https://github.com/utkarsh5026/aws-analyzer/pull/399))
  - Plum, Lagoon and Rosewood join the Appearance menu, each in light and dark, code colours included.
  - High contrast: pure white or black, darker borders, and every colour past WCAG AAA (7:1).
- 🤖 **Browser tab: ask the agent beside a page** ([#396](https://github.com/utkarsh5026/aws-analyzer/pull/396))
  - On a Lambda function's, a bucket's or a knowledge base's page, and in the S3 browser, *Ask about …* opens the agent in a panel on the right.
  - Each question goes with what the page shows (the function and its tab, the file open in Code, the run picked), so *What does this file do?* needs no name.
  - Questions about what's on screen and the ready-made checks on it, such as *Explain the code*, are one click.
- 🤖 **Browser tab: drag the Ask panel wider** ([#398](https://github.com/utkarsh5026/aws-analyzer/pull/398))
  - Drag the agent panel's left edge to make it wider or narrower; the width is kept for the next page.
  - Double-click the edge for the default width; with the edge focused, ← and → move it too.

### Changed

- ⚡ **Browser tab: a function's tabs say what they found, and a Settings tab** ([#405](https://github.com/utkarsh5026/aws-analyzer/pull/405))
  - Performance, Errors, Cost and Code open like the Overview: one sentence with its next step, a strip of numbers, one chart and the fixes numbered.
  - A new Settings tab reads every setting in words (memory, timeout, VPC, layers, role, retries, logs), with the command that changes the ones worth changing.
  - Cost draws what each memory size would cost; Code shows its own code against the libraries packed with it.
- ⚡ **Browser tab: Lambda's menus give way to its pages** ([#405](https://github.com/utkarsh5026/aws-analyzer/pull/405))
  - Lambda's commands are left out of the side, its page, the switcher and Ctrl K: the Functions page and each function's tabs do them, and the agent's `/explain-code` and `/what-changed` answer `how_it_works` and `diff`.
  - The Logs tab now does what `runs()` did: the search box takes `duration > 15s and cold` or `rows > 1000` as a query of the runs' fields, *Fields* lists them, *Sort* orders by any of them and *Group by* sums them up.
  - A report's call to any of these commands still opens the function's tab.
- 🧰 **Browser tab: a new typeface, Geist** ([#407](https://github.com/utkarsh5026/aws-analyzer/pull/407))
  - The page is set in Geist, with Geist Mono for code, calls and IDs; both ship with the page, so it looks the same on every machine.
  - Before, it asked for IBM Plex without shipping it, so most browsers drew their own system font.
- 🤖 **Agent: reads large code files to the end** ([#404](https://github.com/utkarsh5026/aws-analyzer/pull/404))
  - `function_source` reads files up to 10 MB whole (it stopped at 200 KB, about 4,500 lines), 500 lines a call.
  - `lines="outline"` lists each class and function with its lines, and is what a file over 500 lines opens with.
  - Searches that find many lines answer one line each, and a package is unzipped and parsed once, not on every search.
- 🤖 **Browser tab: watch the agent work, as in the notebook** ([#401](https://github.com/utkarsh5026/aws-analyzer/pull/401))
  - Your question sits in a bubble on the right; the agent's thoughts and each tool call show under it as they happen, with the badges of the AWS services it reads and what each found.
  - Once it answers, the calls fold into one line (*Worked for 14s · 4 tool calls*); click it, or a number in the answer, to open them.
  - The same in the Ask panel beside a page.
- 🤖 **Agent: answers read like a document** ([#401](https://github.com/utkarsh5026/aws-analyzer/pull/401))
  - The agent now writes in sections under headings, puts lists of things in tables and code and commands in code blocks, instead of a few bold lines.
  - In the browser tab, headings have their own sizes and room, lines stay a readable length, tables are ruled cards with numbers on the right, and Python, JSON and shell code are in colour.
- 🤖 **Browser tab: pick the agent's model from a list** ([#395](https://github.com/utkarsh5026/aws-analyzer/pull/395))
  - On Amazon Bedrock, three cards offer the newest fast, balanced and most capable model, with their prices; no model ID to type.
  - A searchable list holds every model the region serves and your own inference profiles, each with the model it points to; a switch says where requests may go (this region, its geography, or anywhere).
  - Models that can't call tools are greyed out; other providers get their usual model names to click.
- 🤖 **Browser tab: a calmer agent page** ([#394](https://github.com/utkarsh5026/aws-analyzer/pull/394))
  - The answer reads like a short memo: your question as a heading, the answer, then *What to do* as a numbered list.
  - Each number in it is the tool call it came from: click one to see what that call read and returned.
  - A plain start page and a new icon for the agent, an answer with a footnote mark.

### Fixed

- 🤖 **Agent: no more answers that never come** ([#403](https://github.com/utkarsh5026/aws-analyzer/pull/403))
  - A model call that says nothing for 3 minutes gives up and is tried again, 4 tries in all, then the answer says why; Bedrock gave up after a minute and tried 10 times, so a long answer could hang for over 10 minutes.
  - The browser tab notices a connection that went quiet (no heartbeat for 45 seconds) and picks the question back up from where it was, or shows its answer if it finished meanwhile.
  - An answer that failed has *Try again*, which asks the same question again.
- 🤖 **Agent: Bedrock inference profile ARNs work** ([#397](https://github.com/utkarsh5026/aws-analyzer/pull/397))
  - Using an application inference profile's ARN as the model no longer fails with *Model provider should be supplied*: the agent reads the profile's model and passes it on.

## [0.80.0] - 2026-12-05

### Added

- 🤖 **Browser tab: ask the agent** ([#382](https://github.com/utkarsh5026/aws-analyzer/pull/382))
  - *Ask the agent* in the bar opens the agent in a tab: ask a question and watch its plan and each AWS read as they happen.
  - Each [n] in an answer opens the tool call it came from, with the data it returned; findings open the page that shows more.
  - Go, Smaller or Skip on a big read, New conversation, and the model picked from the page.
- 🤖 **Agent: answers with pages it designs** ([#392](https://github.com/utkarsh5026/aws-analyzer/pull/392))
  - Ask it to show or explain something, and the browser tab's answer comes with a page the agent designed in HTML, CSS and JavaScript, with *Full window* and *Download*.
  - Every page has the app's look and ends with *What to do next*; the agent now always says what to do next, and turns down only what it truly can't do, with the closest help.
  - The page runs sandboxed: it can't reach the app, AWS or the network, apart from loading libraries from public CDNs; `AgentView(pages=False)` turns it off.
- 🤖 **Agent: ready-made commands** ([#383](https://github.com/utkarsh5026/aws-analyzer/pull/383))
  - `agent.ask("/why-failing orders-etl")`: five shared commands (`/health`, `/explain`, `/cost`, `/security`, `/unusual`) and each service's own; `agent.commands()` lists them.
  - In the browser tab, `/` in the box lists them, and each service's side has an *Ask the agent* list that runs one on the page's function, bucket or knowledge base.
  - Every command only reads: a fix is shown as a command to run.
- 🤖 **Agent: your own commands in markdown** ([#387](https://github.com/utkarsh5026/aws-analyzer/pull/387))
  - A `.md` file per command, as in a coding agent: `hot-keys.md` in `~/.cache/aws-analyzer/agent/commands/` is `/hot-keys`, its request below the front matter, `$TARGET` the thing typed after the name.
  - `AgentView(commands="~/team-commands")` reads another folder; `agent.commands()` lists yours beside the built-in ones and says why a file didn't load.
  - The built-in commands are markdown files too, in `global/` and a folder per service: copy one to start from it, and keep yours in folders the same way (a file in `dynamodb/` needs no `toolkits:` line).

### Changed

- 🤖 **Agent: a bigger budget per question** ([#391](https://github.com/utkarsh5026/aws-analyzer/pull/391))
  - 60 tool calls, 15 minutes and $3.00 of model cost per question (were 25, 5 minutes, $1.00); logs up to 7 days before it asks (was 3).
  - S3 listings ask past 100,000 keys and stop at 500,000; Python gets 25 runs of up to 2 minutes and a 250 MB workspace; knowledge base searches 25, DynamoDB samples 5,000 items.
  - `AgentView(budget={"tool_calls": 25, "usd": 1.0, ...})` puts the old limits back.
- ⚡ **Browser tab: a new Overview for a Lambda function** ([#384](https://github.com/utkarsh5026/aws-analyzer/pull/384))
  - It opens with one sentence saying whether it's broken and why ("Failing 7× more often since it was changed 3d ago"), with buttons to the next step.
  - One chart of the share of calls that failed, split at the last change, with deploys marked; fixes as a numbered list, warnings first, commands whole with Copy.
  - Beside it: run time against the timeout, what it's wired to, where the cost goes, and the checks it passed.
- 📚 **Browser tab: a new Overview for a knowledge base** ([#386](https://github.com/utkarsh5026/aws-analyzer/pull/386))
  - It opens with one sentence saying whether it can answer from all its files ("2 files failed to index, and 3 more wait for a sync"), with buttons to the files to fix.
  - Every file as a square in its state's colour, a click opening it in the Files tab; then the fixes, numbered, warnings first.
  - Beside it: its syncs of the last 30 days, how it's built (data sources, embedding model, vector store) and what it costs.

### Fixed

- 🧰 **Browser tab: starts again on a fresh install** ([#388](https://github.com/utkarsh5026/aws-analyzer/pull/388))
  - opentelemetry-api 1.46, which FastAPI brings, broke every request of `aws-analyzer serve`; it's held below 1.46.

## [0.79.0] - 2026-12-04

### Changed

- 🧰 **Browser tab: lists open by themselves, with a filter** ([#380](https://github.com/utkarsh5026/aws-analyzer/pull/380))
  - Lists that need nothing typed (Bedrock's knowledge bases, models and inference profiles, S3's buckets, DynamoDB's tables, ...) run as soon as they're opened.
  - A filter box over the list takes the place of `match=`: the rows narrow as you type, and `/` jumps to it.

### Fixed

- 🧰 **Browser tab: updates arrive as they happen on SageMaker** ([#379](https://github.com/utkarsh5026/aws-analyzer/pull/379))
  - A running report's progress, Bedrock chat's answer and Lambda's Live and Running now come over a WebSocket, which a notebook instance's proxy passes as they're sent.
  - Where a WebSocket can't open, reports and chat use the stream they used before, and Live asks for new lines every few seconds.

## [0.78.0] - 2026-12-03

### Added

- 💬 **Browser tab: models by company, with every way to call each** ([#376](https://github.com/utkarsh5026/aws-analyzer/pull/376))
  - Bedrock chat's Models page groups the models by company, each with its logo, its model count and its lowest price.
  - Open a model to see every way to call it (on demand, each inference profile, yours): the ID to copy, where it sends requests and its price.
  - The one in use and the cheapest are marked; search and a chip per company narrow the list.

- 🧰 **Browser tab: duplicate a tab** ([#374](https://github.com/utkarsh5026/aws-analyzer/pull/374))
  - Right-click a tab and pick *Duplicate*: a second tab on the same page opens beside it, so you can explore from one and keep the other.
  - Each copy is picked on its own, and copies come back after a reload.

### Changed

- 🪣 **S3: a bucket policy you can read** ([#377](https://github.com/utkarsh5026/aws-analyzer/pull/377))
  - `policy()` and `bucket_info()` say each statement in one sentence, with the roles grouped by account and the actions split into reading and changing.
  - A new grid shows who can do what across every statement: a row per role, a dot per kind of action. On the web page you can filter it to other accounts or to who can change data.
  - Entries another entry already covers are set aside, and a note says they change nothing.

- 🧰 **Browser tab: findings you can act on** ([#373](https://github.com/utkarsh5026/aws-analyzer/pull/373))
  - A report's findings are callouts: amber for a warning, plain for a note, what it costs on the right.
  - Each AWS CLI command a finding gives is shown whole with Copy, and each command the page can run is a button.
  - An overview's findings are a line each, warnings first, opening in place, with a switch for warnings or notes.

- 🧰 **Browser tab: waiting looks alive** ([#369](https://github.com/utkarsh5026/aws-analyzer/pull/369))
  - A running command's call types itself out in a card whose border a light runs round; its bar fills with a sheen, or two strokes chase when the total isn't known.
  - A busy tab keeps its service's icon, circled by a turning ring; "Reading…" lines shimmer, skeleton rows share one passing light, and the rows rise in as they arrive.
  - Home's search box and Ctrl K's finder type out what they take. Everything stays still under reduced motion.

### Fixed

- 🧰 **Browser tab: the tabs list closes when you click away** ([#375](https://github.com/utkarsh5026/aws-analyzer/pull/375))
  - The *N tabs* list and the *running* list in the bar now close on a click anywhere outside them, or on Esc.

## [0.77.0] - 2026-12-03

### Changed

- 🪣 **Browser tab: every S3 report drawn by the page** ([#367](https://github.com/utkarsh5026/aws-analyzer/pull/367))
  - `overview()` leads with cards for each fix and the warnings it clears (its command folded behind *Show the command*), and the buckets as a grid of coloured checks.
  - `summary()` shows the space by folder as one bar with a ranked list; previews, JSON trees, pictures, sound, video and links are drawn in the page.
  - A PDF's pages are thumbnails beside their text, opening full size with ‹ › to step through them; a Word file reads as a sheet of paper.
- 🪣 **Browser tab: S3's largest, newest and oldest files, redrawn** ([#366](https://github.com/utkarsh5026/aws-analyzer/pull/366))
  - The answer first (the folder most of them are in, how recent the newest are, how many haven't changed in a year), then the numbers that matter.
  - The files with their type's icon, a bar of their size, storage class and cost; the newest grouped by day, the oldest by age; a click opens a file in the browser.
  - Old files still in Standard and files that look unfinished are flagged, with the `what_if` call to price a rule.

### Fixed

- 🧰 **Browser tab: yes / no options at their full width** ([#364](https://github.com/utkarsh5026/aws-analyzer/pull/364))
  - A command's yes / no options (`deep`, `compare`, ...) were drawn as narrow as a flag picture; they show their label beside the box again.

## [0.76.0] - 2026-12-03

### Added

- 🧰 **Browser tab: tabs that work like a code editor's** ([#362](https://github.com/utkarsh5026/aws-analyzer/pull/362))
  - Each command opens in its own tab, kept beside its service's other tabs behind a chip that folds them.
  - A tab shows its command running, and a dot plus a notice when it finished or failed while you were elsewhere.
  - Right-click a tab to close it, the others, a service's tabs or the finished ones; Alt+W closes, Alt+[ / ] move.

### Changed

- 🧰 **Browser tab: commands in one bar, the report gets the room** ([#360](https://github.com/utkarsh5026/aws-analyzer/pull/360))
  - The side is a rail of service icons beside the open service's commands, each named in plain words (*Errors by cause* `errors`).
  - A command is one bar: switch to another command from it, fill in what it's about, Run; options and the call fold away under a report.
  - A long report's parts are tabs above it instead of a list beside it.
- ⚡ **Browser tab: a simpler Lambda function list** ([#358](https://github.com/utkarsh5026/aws-analyzer/pull/358))
  - A line per function: its status in a word or two (Failing, Runtime ended, Not used, Worth a look, Healthy) and four numbers.
  - A click shows the function at a glance with nothing more read; **Analyze** reads it and lists what's worth fixing.
  - On a phone the services' side starts folded, so the list shows first.
- ⚡ **Lambda: function pages and errors() read faster** ([#358](https://github.com/utkarsh5026/aws-analyzer/pull/358))
  - `function_info()` and the browser's function page read their sections side by side, about three times faster.
  - `errors()` reads CloudWatch's numbers and the failed events' fates while it reads the logs.
  - The browser tab's files come compressed and are kept by the browser between visits.

### Fixed

- ⚡ **Browser tab: code in each colour scheme's own colours** ([#359](https://github.com/utkarsh5026/aws-analyzer/pull/359))
  - A Lambda function's Code tab colours function calls and operators too, not only keywords, strings and numbers.
  - Its code colours follow the colour scheme picked in Appearance, in light and dark.

## [0.75.0] - 2026-12-02

### Added

- 🪣 **Browser tab: download the open folder as a .zip** ([#356](https://github.com/utkarsh5026/aws-analyzer/pull/356))
  - Download .zip at the top of a folder's or bucket's panel takes everything below it, up to 5,000 files and 5 GB.
- 🪣 **Browser tab: a page for each bucket** ([#355](https://github.com/utkarsh5026/aws-analyzer/pull/355))
  - Health, Deleted files and Unfinished uploads as tabs, opened from the search or the browser's Bucket button.
  - Archive restore prices every retrieval speed in full and gives the restore commands, as one line or a script to save.
  - Empty plan says how to empty a bucket safely (delete now, or a lifecycle rule for a big one) and what to check first.
- 🪣 **Browser tab: Why 403?** ([#355](https://github.com/utkarsh5026/aws-analyzer/pull/355))
  - Six read-only checks find why S3 says Access Denied, for you or a role you name, and give the change that fixes it.
- 🪣 **Browser tab: honest share links** ([#355](https://github.com/utkarsh5026/aws-analyzer/pull/355))
  - A file's Share link tab says how long a link really works when temporary credentials end first, and when it stops.

## [0.74.0] - 2026-12-02

### Added

- ⚡ **Browser tab: a run's log you can read** ([#349](https://github.com/utkarsh5026/aws-analyzer/pull/349))
  - Click a run on a function's Logs tab and its log opens under it, full width: levels, time from the start, JSON fields.
  - A traceback marks the function's own failing line; a failed run opens on the lines around its error.
  - Switch between every line, the function's own lines, or only errors and warnings; wrap and copy them.
- ⚡ **Browser tab: follow a function's logs live** ([#345](https://github.com/utkarsh5026/aws-analyzer/pull/345))
  - Live on a function's Logs tab adds its new runs as they happen, every 5 seconds, the new ones marked.
  - A run still going shows as running and fills in when it ends; it stops after 15 minutes, with Go on.
- ⚡ **Browser tab: Lambda's code in an editor** ([#351](https://github.com/utkarsh5026/aws-analyzer/pull/351))
  - The Code tab shows each file in a read-only code editor: fold blocks, Ctrl F to find, Ctrl G for a line, Wrap.
  - Each AWS call a line makes is marked beside it, and what's worth changing is said under the line.
  - Open in editor, or Ctrl P, shows the files full window: tabs, a second file beside the first, an outline, Go to.

### Changed

- 🧰 **Browser tab: a cleaner home page** ([#352](https://github.com/utkarsh5026/aws-analyzer/pull/352))
  - The service picker sits inside the search box; a tile per service says how many names it holds.
  - What you type is highlighted in each name found; names still loading show as placeholder rows.
  - *Checked so far* and *Every command, by service* sit under the results instead of down the side.

## [0.73.0] - 2026-12-01

### Added

- 🧰 **Browser tab: one time picker for every tab** ([#347](https://github.com/utkarsh5026/aws-analyzer/pull/347))
  - Errors, Logs and Performance pick their time from quick picks, a calendar of whole days, or what you type (`7d`, `nov 3 to nov 9`).
  - The Logs tab also reads separate days (`nov 9, nov 27`), up to 14, and nothing between them.
  - What you picked stays in the address: `since=`, `until=` or `days=`.
- 🪣 **Browser tab: Word files shown as pages** ([#342](https://github.com/utkarsh5026/aws-analyzer/pull/342))
  - A .docx opened in S3's browser is laid out as pages, with tables and pictures in place, the way a PDF is shown.
  - Pages shrink to fit the panel; Full screen shows them larger.
- 🧰 **Browser tab: tabs say what they're for** ([#344](https://github.com/utkarsh5026/aws-analyzer/pull/344))
  - Point at a tab (a function's Errors, a knowledge base's Files, S3's Details) for a card: what it answers, what's on it and what it reads.
  - The open tabs along the top say what each one is and its options, so tabs cut short still tell apart.

### Changed

- ⚡ **Browser tab: the function list opens faster** ([#348](https://github.com/utkarsh5026/aws-analyzer/pull/348))
  - The functions, their triggers, the region's limits and the log groups are read at the same time, and so are CloudWatch's batches and regions.
  - The last list of a region shows at once on your next visit while it's read again; a tracker says which step is being read and how long each took.

### Fixed

- ⚡ **Browser tab: no 404 on a Lambda function's Errors tab** ([#346](https://github.com/utkarsh5026/aws-analyzer/pull/346))
  - "Where it fails" says why it can't show the code (a container image, a binary or a secrets file) without a failed request.

## [0.72.0] - 2026-12-01

### Added

- 🧰 **Browser tab: fold the services list** ([#328](https://github.com/utkarsh5026/aws-analyzer/pull/328), [#339](https://github.com/utkarsh5026/aws-analyzer/pull/339))
  - « above the services folds them to a rail of icons; » opens it again, and the page remembers which.
  - A click on a service's icon in the rail opens the list again on that service.
- 🧰 **Browser tab: colour schemes** ([#335](https://github.com/utkarsh5026/aws-analyzer/pull/335), [#336](https://github.com/utkarsh5026/aws-analyzer/pull/336))
  - The Appearance button in the top bar: Light, Dark or Match system, and seven schemes drawn in their own colours.
  - Each has a light and a dark half, and the page remembers your pick.
- 🧰 **Browser tab: a region picker with flags** ([#337](https://github.com/utkarsh5026/aws-analyzer/pull/337))
  - Wherever the page asks for a region, pick it by flag, city or code, the regions you picked lately first.
  - Paste an ARN, a console link or an endpoint and it finds the region.
  - Lambda's function list shows how many functions each region holds once read.

### Changed

- 🧰 **Browser tab: line icons instead of emojis** ([#334](https://github.com/utkarsh5026/aws-analyzer/pull/334))
- 🪣 **Browser tab: more room for S3's files** ([#340](https://github.com/utkarsh5026/aws-analyzer/pull/340))
  - The path, Up, Refresh and *Subfolders* share one line; ⋯ holds *What takes the space*, settings and the console.
  - Search, type chips and counts share the next, and ticked lines turn the header into the download bar.
  - The list starts about twice as high, and a name too long for its line shows whole as you point at it.

### Fixed

- 🪣 **Browser tab: a file's preview reads easily** ([#331](https://github.com/utkarsh5026/aws-analyzer/pull/331), [#338](https://github.com/utkarsh5026/aws-analyzer/pull/338))
  - Two tabs, Preview and Details; a JSON file on one line folds as JSON, not as a table.
  - Copy the whole file, open the preview full screen, fold or unfold JSON at once.
  - Details leads with size, class, monthly cost and encryption, then what's worth doing.
- 💬 **Browser tab: search the chat's knowledge bases and models** ([#333](https://github.com/utkarsh5026/aws-analyzer/pull/333))
  - The pickers find one by name or ID as you type; ↑ ↓, Enter and Esc work.
- 💬 **Browser tab: the chat's sources read easily** ([#329](https://github.com/utkarsh5026/aws-analyzer/pull/329))
  - Each source is a line, its file, page and the start of the passage; a click opens the whole passage.

## [0.71.0] - 2026-11-30

### Added

- 🧰 **Browser tab: a function's Code tab, in colour** ([#325](https://github.com/utkarsh5026/aws-analyzer/pull/325))
  - Its package's files as a tree beside the file picked, highlighted, with line numbers you can link to.
  - Search its own files like `grep -rn`, and click a Python name to see where it's defined and used.
  - A secrets file is listed but its text never sent; the Errors tab's *Open in Code* opens the failing line.
- 🧰 **Browser tab: a function's Performance and Cost tabs** ([#324](https://github.com/utkarsh5026/aws-analyzer/pull/324))
  - Performance draws every run under the timeout; drag across it to narrow the numbers, click a run to open its lines.
  - Cost writes out each part's sum, and a memory slider shows what another size would cost and how fast runs might be.
  - The size and its `aws lambda update-function-configuration` command are ready to copy; nothing is changed for you.
- 🧰 **Browser tab: a function's Overview, drawn in the page** ([#323](https://github.com/utkarsh5026/aws-analyzer/pull/323))
  - Cards with a bar a day, and its findings as cards whose buttons open the Errors, Logs or Performance tab.
  - Wired to shows what calls it and where its failures and logs go; a caller that clashes with its settings is red, with the fix.
  - Calls a day with the deploys marked, and the monthly cost by part.
- 🧰 **Browser tab: Lambda's function list** ([#321](https://github.com/utkarsh5026/aws-analyzer/pull/321))
  - Lambda › Functions lists every function in the region, or every region, the ones that need you first.
  - Its calls, errors, run time, cost and a 14-day trend fill in as CloudWatch is read; chips, search and sorting work in the page.
  - A click shows its findings beside the list; its name opens its page.
- 🧰 **Browser tab: a knowledge base's page** ([#320](https://github.com/utkarsh5026/aws-analyzer/pull/320))
  - Search Bedrock knowledge bases on Home; each opens on its own page with Overview, Files and Syncs tabs.
  - Files lists every file next to Bedrock's record of it, problems first, with the command that syncs what needs it.
  - Click a file for how it was indexed, its chunks in order and its metadata, and ask it a question to see if it ranks.
- 🧰 **Browser tab: Bedrock reports drawn by the page** ([#322](https://github.com/utkarsh5026/aws-analyzer/pull/322))
  - Answers, passages, a file's chunks, code and test runs are the page's own, light and dark alike.
  - An answer's cited spans are shaded with [n] after each; a source in a table opens in a new tab.

## [0.70.0] - 2026-11-29

### Added

- 🧰 **Browser tab: chat with a knowledge base** ([#317](https://github.com/utkarsh5026/aws-analyzer/pull/317))
  - Bedrock chat's Chat page writes each answer in as Bedrock streams it, then shows its citations and sources.
  - Follow-up questions keep the conversation; Search only lists the passages; ■ Stop ends an answer.
  - The Settings beside it (passages, search type, temperature, prompt, ...) go with every question.

## [0.69.0] - 2026-11-29

### Added

- 🧰 **Browser tab: a Lambda function's Errors tab, drawn in the page** ([#315](https://github.com/utkarsh5026/aws-analyzer/pull/315))
  - A chart of calls and failed calls with a lane of dots per cause under it and the deploys marked; drag across it to count each cause in that range.
  - Pick a cause to see what it means, what to do, the line of code it fails at and the runs that hit it, beside the list.
  - What happened to the failed events follows; *See it as a report* still opens the notebook's `errors` report.

## [0.68.0] - 2026-11-29

### Added

- 🧰 **Browser tab: browse S3** ([#313](https://github.com/utkarsh5026/aws-analyzer/pull/313))
  - S3's page opens a browser: buckets, folders and files, each with an icon for its kind, searched and sorted in the page.
  - A file previews beside the list: a table's or Parquet file's first rows, JSON as a tree, text, pictures, video, PDFs.
  - Each folder shows where its space goes and what changed since your last visit; tick lines to download them (.zip).
- 🧰 **Browser tab: a page for each Lambda function** ([#314](https://github.com/utkarsh5026/aws-analyzer/pull/314))
  - Its tabs are Overview, Errors, Logs, Performance and Code; the search and *Needs attention* open it.
  - Logs lists its runs with chips for failed, timed-out and cold ones; a click opens the run's lines beside the list.
  - An error's next step opens the run behind it in Logs, without leaving the page.
- 🧰 **Browser tab: progress, Stop, and Lambda live** ([#310](https://github.com/utkarsh5026/aws-analyzer/pull/310))
  - A long command shows how far it's got and the time left; ■ Stop ends it, and *N running* in the top bar lists what's still going.
  - A command keeps going when you open another page or reload; two commands for one service run side by side.
  - Lambda's page shows which functions ran in the last 10 minutes, kept up to date while it's open (`/api/live/...` for scripts).
- 🧰 **Browser tab: what needs attention, per service, and a quick look** ([#309](https://github.com/utkarsh5026/aws-analyzer/pull/309))
  - Opening a service's page checks it, and only it: its overview's verdict and every warning, each naming what it's about.
  - Home's *Checked so far* lists the services checked; the others aren't read until you open them.
  - The search result you pick shows a quick look beside the results, from what's already read, with *Copy as cell*.
- 🧰 **Browser tab: a report's tables as JSON** ([#306](https://github.com/utkarsh5026/aws-analyzer/pull/306))
  - `GET /api/data/lambda_functions/errors?name=orders-etl` gives what `ui.data('errors', 'orders-etl')` gives, as JSON.
  - Each column says what it means and its kind (`ms`, `share`, `time`, ...); Lambda, S3, DynamoDB, Step Functions and API Gateway.
  - In Python, `ReportData.to_json()` does the same for any report's data.

### Changed

- 🧰 **Browser tab: reports drawn by the page, calls you can click** ([#312](https://github.com/utkarsh5026/aws-analyzer/pull/312))
  - A call inside a finding or note runs with a click; an AWS CLI command copies with one, and every next step has Copy.
  - Tables sort by what a cell means (2 KB before 1.5 MB, newest first), and a long one shows its first rows until *Show all*.
  - The notebook-only folds (*Ran with*, *This report as data*) are gone from the page.
- 🧰 **Browser tab: long reports in parts, not one long scroll** ([#312](https://github.com/utkarsh5026/aws-analyzer/pull/312))
  - The answer stays on top; each table, chart or panel is a part, picked from a list beside it, with its warnings counted.
  - *Show as one page* draws reports top to bottom again, and the page remembers which you chose.
  - The command's form folds into its call once a report shows (⚙ Options opens it).
- 🧰 **Browser tab: search one service at a time, in tabs** ([#307](https://github.com/utkarsh5026/aws-analyzer/pull/307))
  - The home page searches a service's functions, buckets, tables or queues; only the service you pick is read.
  - What you open stays in a tab along the top, and the tabs come back after a reload; Ctrl K finds names already read.
  - A Light, Dark and Auto switch in the top bar, kept in your browser.

### Fixed

- 🧰 **Browser tab: Enter in the search before the names arrived did nothing** ([#314](https://github.com/utkarsh5026/aws-analyzer/pull/314))
  - It now opens the first match as soon as they do.
- 🧰 **Browser tab: a report that finished could show nothing** ([#312](https://github.com/utkarsh5026/aws-analyzer/pull/312))
  - A command that ended right as its report was ready now always shows it.

## [0.67.1] - 2026-11-28

### Fixed

- 🧰 **Browser tab: a list typed in a form keeps its commas in the call** ([#301](https://github.com/utkarsh5026/aws-analyzer/pull/301))
  - `['a', 'b']` in a box now shows as `['a', 'b']` in the call to copy, not `['a' 'b']`; what ran was already right.

## [0.67.0] - 2026-11-28

### Added

- 🧰 **Browser tab: a check of what the proxy passes** ([#299](https://github.com/utkarsh5026/aws-analyzer/pull/299))
  - On SageMaker, `aws-analyzer serve` also prints a `/ping` link: a page that tests live updates through the notebook's proxy.
  - It reads nothing from AWS; its results help choose how the next version of the page streams.

### Fixed

- 🧰 **Browser tab: the right link on newer notebook instances** ([#298](https://github.com/utkarsh5026/aws-analyzer/pull/298))
  - `aws-analyzer serve` asks SageMaker for the notebook's address (`test2-kbmv.notebook...`), not only its name.
  - When it can't, the terminal says the link is a guess and how to mend it.

## [0.66.0] - 2026-11-28

### Added

- 🧰 **Every service's reports in a browser tab** ([#296](https://github.com/utkarsh5026/aws-analyzer/pull/296))
  - Run `aws-analyzer serve` in JupyterLab's terminal and open the link it prints; on SageMaker it's the notebook's own address with `/proxy/8765/`.
  - A form per command, the same reports as in a cell, next steps that run with a click, Ctrl K to find a command.
  - Read-only: commands that write files or change something stay in the notebook; the link's token keeps others out.
- 🤖 **Agent: remembers your models and keys, by name** ([#294](https://github.com/utkarsh5026/aws-analyzer/pull/294))
  - The model `use_model()` or ⚙ model switches to is saved with its key; the next `AgentView()` starts on it.
  - Name it yourself or pick a suggestion like *Haiku Hummingbird*; `use_saved_model('work gpt')` switches back.
  - `saved_models()` lists them, `forget_model()` forgets them; `remember_model=False` turns it off.
- 🤖 **Agent: searches your SageMaker notebook's files** ([#295](https://github.com/utkarsh5026/aws-analyzer/pull/295))
  - Ask "which notebook reads churn.csv?" or "where did that KeyError come from?": it searches notebooks, scripts, data and configs.
  - Every word must be in the file; notebooks are read cell by cell, outputs and errors too; close spellings when nothing matches.
  - Never reads `.env` or key files, `.aws` / `.ssh`, `/proc` or Python environments, and hides secrets in what it reads.

## [0.65.0] - 2026-11-26

### Added

- 🚪 **API Gateway: reports as pandas tables and an Excel workbook** ([#287](https://github.com/utkarsh5026/aws-analyzer/pull/287))
  - Every report ends with **🐼 This report as data**; `apigw.data()` and `apigw.to_excel()` as in the other services.
  - Each call's row names the Lambda function behind its route and its run's `lambda_request`.
  - `performance()` splits every call's time into backend, authorizer and gateway; `errors()` gives each cause's share.
- 🧰 **Every service: each report shows how its command ran, and other ways to run it** ([#288](https://github.com/utkarsh5026/aws-analyzer/pull/288))
  - A **⚙ Ran with** line under Next: the options it used, defaults included (`since='24h' · limit=5000`).
  - Open it for calls to copy (`ui.performance('etl', since='7d')`), the report's own suggestions first, and every option.
  - `ui.help('performance')` still has the whole description.
- ⚡ **Lambda: when its callers give up before it does** ([#289](https://github.com/utkarsh5026/aws-analyzer/pull/289))
  - `function_info()` holds each caller's own rules against the function's settings: API Gateway's 29 s, an SQS queue's visibility timeout, a stream that stops at a bad batch.
  - Each clash is a finding with the command that lines them up; advice to raise the timeout says what else must change.
  - 🚪 API Gateway's `api_info()` notes a Lambda function whose timeout outlasts how long API Gateway waits for it.
- 🔀 **Step Functions: tasks that give up before their Lambda does** ([#290](https://github.com/utkarsh5026/aws-analyzer/pull/290))
  - `state_machine()` holds each Lambda task's `TimeoutSeconds`, an Express workflow's 5 minutes and a Map's parallel items against the function's timeout and concurrency.
  - A Map that can flood the region's Lambda pool, or runs more than reserved concurrency allows, is a finding with the `MaxConcurrency` to set.
- ⚡ **Lambda: a load balancer's real idle timeout** ([#290](https://github.com/utkarsh5026/aws-analyzer/pull/290))
  - `function_info()` reads the idle timeout of the load balancer in front of a target group instead of assuming 60 s, and gives the command to raise it.
- 🤖 **Agent: "will my callers time out?"** ([#290](https://github.com/utkarsh5026/aws-analyzer/pull/290))
  - A `caller_limits` tool: each caller's own limits against the function's settings, with the fix; `function_details` includes them too.
- 🔀 **Step Functions: workflows that start other workflows** ([#291](https://github.com/utkarsh5026/aws-analyzer/pull/291))
  - `state_machine()` holds a `startExecution.sync` task's `TimeoutSeconds` against how long the child may run, from its own definition.
  - It also flags a child with no timeout on either side, and says when a child started without `.sync` can fail unseen.
- ⚡ **Lambda: API Gateway's real integration timeout** ([#291](https://github.com/utkarsh5026/aws-analyzer/pull/291))
  - `function_info()` reads how long each API that calls the function waits, route by route, instead of assuming 29 s.

### Fixed

- 📊 **DynamoDB: the schema's mixed-type recipe finds only mixed types** ([#286](https://github.com/utkarsh5026/aws-analyzer/pull/286))
  - `schema()`'s 🐼 fold runs `df[df.types.str.contains(';')]`: the old `','` also matched one-type counts like `S (1,200)`.
  - `data["attributes"].types` now separates the types with `; `: `S (142); N (20)`.
- ⚡ **Lambda: the cold-start recipe shows start-up time** ([#286](https://github.com/utkarsh5026/aws-analyzer/pull/286))
  - `performance()`'s 🐼 fold compares `duration_ms` and `init_ms`, cold against warm: Lambda's run time leaves start-up out.

## [0.64.0] - 2026-11-24

### Added

- 📊 **DynamoDB: reports as pandas tables and an Excel workbook** ([#284](https://github.com/utkarsh5026/aws-analyzer/pull/284))
  - Every report ends with **🐼 This report as data**; `ui.data()` and `ui.to_excel()` as in the other services.
  - A page of items becomes `data["items"]`: keys first, maps as `address.city` columns, numbers as int or float.
  - `schema()` gives each attribute's types and fill rate; `tables()` each table's cost by part.
- 🔀 **Step Functions: reports as pandas tables and an Excel workbook, Lambda runs joined in** ([#283](https://github.com/utkarsh5026/aws-analyzer/pull/283))
  - Every report ends with **🐼 This report as data**; `sfn.data()` and `sfn.to_excel()` as in Lambda and S3.
  - `execution()`'s `lambda_runs` puts each Lambda step beside its run: the code's time, the time around it, memory and cost.
  - `executions()` gives each execution's estimated cost, and its `ref` opens it: `sfn.data("execution", ref)`.
- 🪣 **S3: reports as pandas tables and an Excel workbook** ([#282](https://github.com/utkarsh5026/aws-analyzer/pull/282))
  - `summary()`, `overview()`, `ls()`, `find()`, `duplicates()`, `versions()`, `deleted()`, `compare()` and more end with **🐼 This report as data**.
  - `ui.data()` gives their tables as DataFrames, each row with its file's s3:// path, ready for `ui.core.read_df()`.
  - `preview()` of a table gives its rows and schema; `ui.to_excel()` saves any of them as a workbook.
- ⚡ **Lambda: every report as pandas tables and an Excel workbook** ([#281](https://github.com/utkarsh5026/aws-analyzer/pull/281))
  - Reports end with **🐼 This report as data**: their tables, every column explained, and pandas lines worth running.
  - `ui.data()` gives the last report's tables as DataFrames (`data["runs"]`, `data.guide()`), with no new read from AWS.
  - `ui.to_excel()` saves a workbook: a summary, Excel charts, a formatted sheet per table and how to read it.

- ⚡ **Lambda: a window to test a function** ([#277](https://github.com/utkarsh5026/aws-analyzer/pull/277))
  - `ui.test("orders-etl")` opens it: paste an event (or start from an S3, SQS, SNS, API Gateway or EventBridge one), see it as tidy JSON in colour, the broken line marked.
  - ▶ Run shows what it returned, every line it logged and everything else Lambda returned: request ID, version, X-Ray trace, headers.
  - Live logs watches its log group every 5 seconds while you test, runs newest first, yours opened; `ui.invoke()` shows the extras too.

### Changed

- 🪣 **S3: overview() says what to fix first** ([#280](https://github.com/utkarsh5026/aws-analyzer/pull/280))
  - A bucket open to anyone on the internet leads the report, in red, with the statement that opens it.
  - The warnings come as numbered fixes, each one change with its command: one account setting can clear a warning in every bucket.
  - A grid shows each bucket's policy, Block Public Access, encryption and old versions, worst first; `bucket_checks()` and `overview_fixes()` return the same in Python.

- ⚡ **Lambda: function_info() shows how its cost is worked out** ([#279](https://github.com/utkarsh5026/aws-analyzer/pull/279))
  - Under the monthly cost bar, a table gives each part's measured usage, the price used and the sum: `31.3 GB x $0.50 = $15.66`.
  - `cost_workings()` returns the same rows in Python.

- ⚡ **Lambda: functions() shows what needs you first** ([#276](https://github.com/utkarsh5026/aws-analyzer/pull/276))
  - It opens with "4 of 6 functions need you", then where the monthly bill goes, as one bar.
  - Do this first: the three problems to fix, each kind once with every function that has it and its command.
  - Functions are grouped as Failing, Paying for nothing, Needs a fix or Healthy, each with its calls a day; click one for its findings.

## [0.63.0] - 2026-11-22

### Added

- ⚡ **Lambda: run a function and see its logs at once** ([#273](https://github.com/utkarsh5026/aws-analyzer/pull/273))
  - `ui.invoke("orders-etl", {"order_id": 42})` runs it once and shows what it returned, its run time, memory and cost, and every line it logged.
  - In the explorer, ▶ Invoke in the Logs tab runs it and puts your run first, opened, with what was sent and returned.
  - It's the one command that does more than read: it needs `lambda:InvokeFunction`, and `next()` never runs it for you.
- 🧰 **Every service: next steps you can run** ([#267](https://github.com/utkarsh5026/aws-analyzer/pull/267))
  - A report's Next steps are numbered and written as your notebook runs them: `ui.errors('orders-etl')`.
  - `ui.next(1)` runs a step; `ui.next()` puts them all in a new cell below.
  - Each step has a Copy button; a step that writes files goes in a cell to check instead of running.
- ⚡ **Lambda: did we lose data?** ([#265](https://github.com/utkarsh5026/aws-analyzer/pull/265))
  - `errors()` says what happened to the failed events: dropped, kept in a dead-letter queue, or still in the queue.
  - It counts dropped S3, SNS and EventBridge events with Lambda's own `AsyncEventsDropped`, and shows how to keep the next ones.
  - Reading an SQS trigger's queues needs `sqs:GetQueueUrl` and `sqs:GetQueueAttributes`; nothing receives a message.

### Changed

- ⚡ **Lambda: function_info() shows its days as charts** ([#275](https://github.com/utkarsh5026/aws-analyzer/pull/275))
  - Under the findings: calls, failed calls (on their own scale) and run time a day, the day it last changed marked.
  - Then how it's wired (what calls it, where failed events and logs go) and its monthly cost as one bar.
  - A Throttled card when calls were throttled; the explorer's Overview tab gets the failed-calls chart and cost bar too.
- ⚡ **Lambda: runs() says how many failed and why** ([#271](https://github.com/utkarsh5026/aws-analyzer/pull/271))
  - It opens with a verdict: "13 of 70 runs failed (19%), from 3 causes", and the cause still failing.
  - A dot per run by start and run time, the timeouts in a lane of their own, as in `performance()`.
  - A card per cause of the failed runs, as in `errors()`, before the table of runs.
- ⚡ **Lambda: performance() says whether runs got slower, and why** ([#270](https://github.com/utkarsh5026/aws-analyzer/pull/270))
  - It opens with a verdict, and draws the timeouts in a lane of their own so the other runs stay to scale.
  - It compares the last 24 hours with the 24 before, and versions (or before and since a change); `compare=False` skips that.
  - New findings: timeouts that were stuck runs, a version or day that got slower, and memory that climbs in a container.
- ⚡ **Lambda: errors() reads like a case file** ([#265](https://github.com/utkarsh5026/aws-analyzer/pull/265))
  - It opens with a verdict and a chart of failed calls per hour, a row of dots per cause under it.
  - Each cause is a card: new, still failing or stopped, what it means, where it fails and what to do.
  - Its advice moved into the cards, and the raw error lines are folded at the bottom.

## [0.62.0] - 2026-11-22

### Added

- 📊 **DynamoDB: an explorer window** ([#264](https://github.com/utkarsh5026/aws-analyzer/pull/264))
  - `DynamoDBView().explore()` clicks through every table, its keys and cost, its items and what they hold.
  - Type a partition key for its items, on the table or an index; click an item for all of it.
  - The Schema tab lists every attribute's types and fill rate; click one to count its values.

## [0.61.0] - 2026-11-20

### Added

- 🔀 **Step Functions: the graph drawn like the console's** ([#259](https://github.com/utkarsh5026/aws-analyzer/pull/259))
  - `graph()` and the Graph tab draw Start and End, each service's icon, and a Map's or Parallel's states inside its box.
  - Arrows are labelled with the Choice rule or the errors a Catch takes; the path an execution took flows along them.
  - Point at a box to light up its arrows; in the explorer, click a box to pick its state.
- 🔎 **OpenSearch: vector memory drawn against the limit** ([#254](https://github.com/utkarsh5026/aws-analyzer/pull/254))
  - `indexes()` and `index_info()` draw each index's graphs as one bar, what doesn't fit in red.
- 🪣 **S3: what takes the space, as a treemap** ([#254](https://github.com/utkarsh5026/aws-analyzer/pull/254))
  - `summary()` and the explorer's 📊 What's in here draw the folders as tiles sized by bytes.
- 🏛️ **Athena: the bill drawn by query and by day** ([#254](https://github.com/utkarsh5026/aws-analyzer/pull/254))
  - `overview()`, `expensive()` and the explorer's Costs tab show which query is most of the bill.
  - When the costliest runs every day, it says it's likely a schedule.
- ⚡ **Lambda: every run under the timeout, and memory against what it has** ([#254](https://github.com/utkarsh5026/aws-analyzer/pull/254))
  - `performance()` and the Performance tab draw a dot per run and mark the memory size worth trying.
- 📨 **SQS / SNS / EventBridge: the map as a diagram** ([#254](https://github.com/utkarsh5026/aws-analyzer/pull/254))
  - `follow()` and the Map tab draw boxes and arrows, a problem outlined in red.
- 🧰 **A "7 days" trend column in the explorers' lists** ([#254](https://github.com/utkarsh5026/aws-analyzer/pull/254))
  - The Step Functions, API Gateway and Messaging lists draw a bar a day, the failed part in red.

### Changed

- ⚡ **Lambda: logs read like a log viewer** ([#260](https://github.com/utkarsh5026/aws-analyzer/pull/260))
  - `logs()` shows runs newest first, each opening to its lines with levels, JSON fields and tracebacks laid out.
  - Chips keep the failed runs, errors or cold starts; a search box filters as you type, Enter asks CloudWatch.
  - `search=` now shows the whole runs it found, with the words marked.

## [0.60.0] - 2026-11-15

### Added

- 🔀 **Step Functions: which state is slow, and which retries** ([#250](https://github.com/utkarsh5026/aws-analyzer/pull/250))
  - `graph(name, timings=True)` shades each state by its share of the time over the newest 20 succeeded executions.
  - Findings price a state's retries (each is a state transition) and name the execution that shows one.
  - The explorer's Graph tab has it too: pick **Where time goes** on the toggle.
- 🔀 **Step Functions: executions a day, and when failures jumped** ([#251](https://github.com/utkarsh5026/aws-analyzer/pull/251))
  - `state_machine()`, `failures()` and the explorer's Executions tab draw a bar a day, what didn't succeed in red.
  - A finding names the day failures jumped, with the `failures(name, since=)` call that reads just those.
- 🔀 **Step Functions: would a Retry have helped?** ([#251](https://github.com/utkarsh5026/aws-analyzer/pull/251))
  - `failures()` says it per kind of failure: yes for a throttle, no for a code error, not first for a timeout.
  - Where one would help, the Retry rule to paste; where a Retry only repeats a code error, it says so.
- 🔀 **Step Functions: a failed execution beside the last success** ([#251](https://github.com/utkarsh5026/aws-analyzer/pull/251))
  - `compare("order-pipeline/ord-7f3a")`: the states and input fields that differ, the likely cause first.
  - In the explorer, ⇄ Compare with the last success beside ↗ Console; the agent has `compare_with_success`.
- 🔀 **Step Functions: what changed just before failures began** ([#251](https://github.com/utkarsh5026/aws-analyzer/pull/251))
  - `failures()` puts each kind of failure's first run beside the Lambda deploys and definition updates before it.
  - "LoadOrders began failing with KeyError 4 minutes after orders-etl version 2 was published", or "Nothing changed".
  - Needs `states:DescribeStateMachineForExecution` and `lambda:ListVersionsByFunction`; the agent's tool says it too.
- 🔀 **Step Functions explorer: the Failures tab is a list to click** ([#251](https://github.com/utkarsh5026/aws-analyzer/pull/251))
  - A line per kind of failure (state and error) with how many and since when; `failures()` has a Since column too.
  - Click one for its error, the run to read, the commands that redrive it and its executions to open.

### Fixed

- 🤖 **Agent: `tools()` lists every tool** ([#251](https://github.com/utkarsh5026/aws-analyzer/pull/251))
  - Its table stopped at 50 rows, so the last tools (the investigator's among them) went unlisted.
- 🔀 **Step Functions explorer: room for the ✦ Ask drawer** ([#251](https://github.com/utkarsh5026/aws-analyzer/pull/251))
  - With the drawer open, tabs show their icons and the open tab's name, and ✦ Ask stays in view.
  - The Executions and Graph tabs stack their panes instead of squeezing them; the graph stays full size.
  - The Graph tab's side pane grows with the window, so a state's Lambda lines read on one line each.

## [0.59.0] - 2026-11-15

### Added

- 🔀 **Step Functions explorer: ✦ Ask about the execution you have open** ([#247](https://github.com/utkarsh5026/aws-analyzer/pull/247))
  - `sfn.explore(..., assistant=agent)` or `x.attach(agent)`: the agent's chat beside the tabs, about what's open.
  - `x.focus` is the state machine, tab, time range and execution (its error, where it stopped) or state picked.
  - Answers' calls become buttons that open that execution or tab; `x.open(name, tab="failures")` does it too.
- 🔀 **Step Functions explorer: open it in the AWS console** ([#246](https://github.com/utkarsh5026/aws-analyzer/pull/246))
  - ↗ Console beside ↻ Refresh opens the state machine in the Step Functions console.
  - Above an open execution, ↗ Console opens that execution there, to redrive or start it again.
  - `console_url(arn)` gives the same link from code.
- 🔀 **Step Functions: see what an execution returned** ([#248](https://github.com/utkarsh5026/aws-analyzer/pull/248))
  - `execution()` and the explorer show a succeeded execution's output; inputs, outputs and errors fold out as a JSON tree.
  - The Graph tab lists the states inside a Map or Parallel to pick, with how often each ran and failed.

### Fixed

- 🔀 **Step Functions explorer: the Executions list counts every failure** ([#248](https://github.com/utkarsh5026/aws-analyzer/pull/248))
  - When a range holds more than 500 executions, the ones that didn't succeed are listed too, so the Failed chip matches the header.
  - The header's cards count the time range picked, and a line under the list says what it holds.
- 🔀 **Step Functions explorer: ✦ Ask no longer stops with a TypeError** ([#247](https://github.com/utkarsh5026/aws-analyzer/pull/247))
  - With `set_assistant(agent)`, clicking ✦ Ask on this window said `focus= takes an explorer window`; it opens the chat now.

## [0.58.0] - 2026-11-11

### Added

- 💬 **Bedrock chat: see every inference profile** ([#238](https://github.com/utkarsh5026/aws-analyzer/pull/238))
  - `inference_profiles()` lists yours and AWS's cross-region ones: what to pass as `model=`, the regions, the price.
  - It says when a global profile serves the model in use for less, with the `use(model=...)` call.
  - The chat window's Model list has a section for them under the models, each with its regions and price.

### Changed

- 🧰 **Every explorer draws its reports in your theme** ([#240](https://github.com/utkarsh5026/aws-analyzer/pull/240))
  - The Step Functions, API Gateway, OpenSearch, Athena, SQS / SNS / EventBridge and Bedrock KB explorers now look like the Lambda and S3 ones: `console` by default.
  - Their tabs follow `set_theme()`, so a tab looks like the same command run in a cell.
  - `set_theme("classic")` before opening one brings back the old look.

## [0.57.0] - 2026-11-11

### Added

- 🤖 **Agent: investigators keep long searches out of the chat** ([#234](https://github.com/utkarsh5026/aws-analyzer/pull/234))
  - `AgentView(subagents=True)`: the model hands a long search to an investigator with one service's read-only tools.
  - Only its conclusion fills the conversation; every call it made still shows under its task (`↳`) and is checked.
  - Off by default: each investigation costs model calls of its own.

### Fixed

- 💬 **Bedrock: application inference profiles show up** ([#229](https://github.com/utkarsh5026/aws-analyzer/pull/229))
  - `models()`, the chat window's model list and the agent now list the inference profiles your account made.
  - `ask(model="team-chatbot")` takes one by its name, ID or ARN, and calls it by its ARN.
- 🔀 **Step Functions: the time range menu is readable in a dark theme** ([#230](https://github.com/utkarsh5026/aws-analyzer/pull/230))
  - The Executions tab's "Last 90 days" list no longer opens as light text on white.
  - The same fix applies to every window's menus (Lambda, API Gateway, Athena, OpenSearch, knowledge bases, chats).

## [0.56.0] - 2026-11-09

### Changed

- 🧰 **Breaking**: **Python 3.11 or newer, with the agent built in** ([#226](https://github.com/utkarsh5026/aws-analyzer/pull/226))
  - `pip install aws-analyzer` now needs Python 3.11+ and installs the agent's packages (deepagents, LangChain, mcp) too.
  - `AgentView` works right after install: no `[agent]` extra (it's still accepted, and installs nothing more).
  - On a Python 3.10 kernel, pick a newer one (`SageMakerView().new_env("3.12")`) or stay on 0.55.

## [0.55.0] - 2026-11-09

### Added

- 🤖 **Agent: knows what normal looks like** ([#223](https://github.com/utkarsh5026/aws-analyzer/pull/223))
  - `compare_metric` holds a number against the same hour yesterday and last week, with the ratio and since when it's off.
  - It reads the alarms set on each number; `find_alarms` lists the region's, the firing ones first.
  - The tool works the comparison out and the model copies it: "1,840 ms against 410 ms last week (4.5×), since 02:10".

### Changed

- 🤖 **Agent: always shows its plan** ([#224](https://github.com/utkarsh5026/aws-analyzer/pull/224))
  - Every question starts with a plan checklist, even one a single tool call answers; it used to be only for longer questions.
  - Costs one more model call per question; `AgentView(plan=False)` turns the plan off.
- 🤖 **Agent: a root cause has to show its evidence** ([#222](https://github.com/utkarsh5026/aws-analyzer/pull/222))
  - "The root cause is X" now needs the cited chain from X to the failure and one cited check that rules out another cause.
  - Without both, the draft goes back to the model once; if it's still bare, the answer says "a possible cause is X".
  - `answer.hedged` keeps the sentences as written; rewording costs no model call, even with `verify=False`.

## [0.54.0] - 2026-11-08

### Added

- 🤖 **Agent: follows a problem across services** ([#220](https://github.com/utkarsh5026/aws-analyzer/pull/220))
  - Every agent now has tools for Step Functions, API Gateway, SageMaker, DynamoDB and OpenSearch, beside Lambda, S3 and knowledge bases.
  - "Why did order-pipeline fail?" finds the failed state and reads the Lambda run behind it; "why does orders-api return 504s?" groups the failed calls and reads the run behind the newest.
  - `toolkits=["lambda", "s3"]` keeps only the ones you need; DynamoDB's `table_shape` sends the model an item's shape, never its values.

## [0.53.0] - 2026-11-08

### Added

- 📨 **SQS, SNS and EventBridge: where did my message go?** ([#214](https://github.com/utkarsh5026/aws-analyzer/pull/214))
  - `MessagingView().overview()` shows every queue, topic and rule: what waits, what's in dead-letter queues, what failed.
  - `follow("orders-events")` takes a message hop by hop to the function that reads it, and marks where it gets lost.
  - `explore()` opens a window to click through it all; read-only, it never receives a message.

### Changed

- 🤖 **Agent: follow-ups cost less on Bedrock** ([#217](https://github.com/utkarsh5026/aws-analyzer/pull/217))
  - Tokens read from Bedrock's prompt cache (Claude, Amazon Nova) are priced at the cache's price, a tenth of the input price for Claude.
  - The note under each answer says how many input tokens the cache served and what that saved.
  - `model_prices=` takes cached prices after the others: `{"gpt-4.1": (2.00, 8.00, 0.50)}`.

## [0.52.0] - 2026-11-07

### Added

- 🏛️ **Athena: what your SQL over S3 costs, and why it fails** ([#213](https://github.com/utkarsh5026/aws-analyzer/pull/213))
  - `AthenaView().overview()` shows what the week's queries cost and which failed; `expensive()` adds up a query's repeated runs.
  - `failures()` explains each kind of failure with its fix; `catalog()` finds tables whose S3 folder is empty or gone, and stopped crawlers.
  - `explore()` opens a window to click through the queries, costs, failures, tables and crawlers; it never runs a query.

## [0.51.0] - 2026-11-07

### Added

- 🤖 **Agent: tools from your MCP servers** ([#211](https://github.com/utkarsh5026/aws-analyzer/pull/211))
  - `agent.add_mcp("npx -y @modelcontextprotocol/server-memory")` (or a URL, or an mcp.json) gives the agent that server's tools.
  - The chat window's 🔌 mcp panel adds, switches and watches them; `import_mcp()` brings in your editor's mcp.json.
  - A tool that doesn't say it only reads asks run or skip first; `mcp=False` turns MCP off.

## [0.50.0] - 2026-11-07

### Added

- 🧪 **SageMaker: training jobs, endpoints and pipelines** ([#210](https://github.com/utkarsh5026/aws-analyzer/pull/210))
  - `ui.training_job("name")` says why a job failed in plain words and what to change, with the error in its log.
  - `ui.endpoints()` shows which endpoints nobody calls and what each costs a month, with the command to delete it.
  - `ui.pipeline_run("name")` shows the step that broke as a graph and a waterfall; `training_jobs()` and `pipelines()` list them.

## [0.49.0] - 2026-11-07

### Added

- 🔎 **OpenSearch: an explorer window** ([#208](https://github.com/utkarsh5026/aws-analyzer/pull/208))
  - `ui.explore()` opens every domain and Serverless collection in a window, the ones with warnings first; click one for its indexes.
  - Click an index for its vector fields and memory; the Documents tab samples it, the documents without a vector first.
  - The Search tab finds the documents nearest a question or a document, each a click away.

## [0.48.0] - 2026-11-06

### Added

- 🧪 **SageMaker: who got into your notebooks** ([#203](https://github.com/utkarsh5026/aws-analyzer/pull/203))
  - `ui.access()` lists every sign-in, start and stop of a notebook in the last 30 days, from CloudTrail: who, when and from which IP.
  - Tries AWS refused, the root user signing in and addresses seen only once are findings, with the call to look further.
  - `access("old-experiment", days=90)` for one notebook; it needs `cloudtrail:LookupEvents`.

- 📚 **Bedrock Knowledge Bases explorer: metadata filters and Compare in Search** ([#205](https://github.com/utkarsh5026/aws-analyzer/pull/205))
  - Type a filter under the search options, like `team = billing; year >= 2024`, to search only the files whose metadata matches.
  - **Compare** searches the question as Semantic and Hybrid, with more passages too, and shows where each passage ranks.
  - `where=` also takes the filter as text everywhere: `ui.search("refunds", where="team = billing")`.

### Changed

- 📚 **Bedrock Knowledge Bases explorer: an Overview that says what to do** ([#206](https://github.com/utkarsh5026/aws-analyzer/pull/206))
  - It opens on one sentence: how many files are indexed and up to date, how many need you, and how many one sync fixes.
  - A card for each fix: sync a data source (its changed, new and deleted files, with the command), fix the files that failed, convert the ones Bedrock can't read.
  - The pipeline shows each problem under the step where it happens: the parser, the source or the sync.

- 📚 **Bedrock Knowledge Bases: the explorer looks like the others** ([#204](https://github.com/utkarsh5026/aws-analyzer/pull/204))
  - `explore()` now has the same console look as the S3, Lambda and Step Functions explorers: a monospace font and a code editor's colours, light and dark.

## [0.47.0] - 2026-11-04

### Added

- 🤖 **Agent: checks its answer against the tools** ([#200](https://github.com/utkarsh5026/aws-analyzer/pull/200))
  - A name, request ID, ARN, s3:// path or number in the answer that no tool returned is a warning.
  - So is "no errors" said over a read that failed, was cut short or wasn't run.
  - `check_grounding(answer)` gives the same as data.

- 🤖 **Agent: corrects a draft that doesn't check out** ([#200](https://github.com/utkarsh5026/aws-analyzer/pull/200))
  - Before you see it, the model gets one more turn, with its tools, to fix what no tool returned.
  - `answer.recheck` keeps the draft and what was flagged; the findings say whether the answer now checks out.
  - `AgentView(verify=False)` turns it off.

- 🤖 **Agent: cites the tool call behind each fact** ([#200](https://github.com/utkarsh5026/aws-analyzer/pull/200))
  - The answer marks each fact with its source, `[2]`: the `#` of the call in What it checked.
  - In the chat window, point at a citation to see the call; findings list theirs too.
  - A citation that names no call is a warning, and the draft goes back to be corrected.

- 🤖 **Agent: the tools work out the numbers** ([#200](https://github.com/utkarsh5026/aws-analyzer/pull/200))
  - Results carry totals, rates and shares (each function's share of failures, a cause's share of errors).
  - `function_health` says whether a function's failures rose from the first half of the window to the second.
  - Every result says whether it read everything (`complete`), so "none" isn't read off a partial result.

- 🤖 **Agent: the same question gets the same answer** ([#200](https://github.com/utkarsh5026/aws-analyzer/pull/200))
  - The model is sent temperature 0 (OpenAI's o-series and GPT-5 keep their own).
  - `AgentView(temperature=None)` leaves the provider's default; a model that refuses it says so.

## [0.46.0] - 2026-11-04

### Added

- ⚡ **Lambda: search the logs with AND, OR and NOT** ([#197](https://github.com/utkarsh5026/aws-analyzer/pull/197))
  - The explorer's Logs box takes `KeyError OR Timeout` or `PutItem AND NOT retrying`, checked over each run's lines.
  - The words show as chips under the box: click OR to make it AND, click a word to leave it out.
  - `logs(search=...)` and `log_runs(search=...)` take the same words.

## [0.45.0] - 2026-11-01

### Added

- 🚪 **API Gateway: a new analyzer for REST, HTTP and WebSocket APIs** ([#192](https://github.com/utkarsh5026/aws-analyzer/pull/192))
  - `APIGatewayView()`: `apis()`, `api_info()`, `routes()`, `stages()`, `calls()`, `errors()` and `performance()`.
  - `errors("orders-api")` groups failed calls by cause from the stage's access log, with the Lambda run behind each.
  - Routes anyone can call and routes close to the 29-second limit are warnings.

- 🚪 **API Gateway: an explorer window** ([#192](https://github.com/utkarsh5026/aws-analyzer/pull/192))
  - `apigw.explore()`: every API, its routes as a tree, and its calls one by one.
  - Click a call to see where its time went and the Lambda run that served it.

## [0.44.0] - 2026-11-01

### Added

- 🔀 **Step Functions: a new analyzer for state machines** ([#188](https://github.com/utkarsh5026/aws-analyzer/pull/188))
  - `StepFunctionsView()`: `overview()`, `state_machine()`, `graph()`, `executions()`, `execution()` and `failures()`.
  - `execution("order-pipeline/ord-7f3a")` shows each step, and for a failed Lambda step the log lines of that very run.
  - `failures()` groups failed executions by the state they stopped at and the error, and shows the redrive command.

- 🔀 **Step Functions: an explorer window, and one log per execution** ([#188](https://github.com/utkarsh5026/aws-analyzer/pull/188))
  - `sfn.explore()`: every state machine, then its executions to click through, its failures and its definition.
  - The State machines list has a search box, chips (Failing, Express, Logging off, ...) and columns that sort.
  - `execution()` draws a waterfall of the states, with tries and back-off, and one log merging every Lambda run's lines.

- 🔀 **Step Functions: the workflow drawn as a graph** ([#188](https://github.com/utkarsh5026/aws-analyzer/pull/188))
  - `graph("order-pipeline", execution="ord-7f3a")` colours the path an execution took; `failures="7d"` where they stop.
  - The explorer's Graph tab draws the same: pick a state for its tries, its Lambda run's lines or its failures.

- 🔀 **Step Functions: Express executions, from their log group** ([#188](https://github.com/utkarsh5026/aws-analyzer/pull/188))
  - `executions()`, `execution()` and `failures()` now read Express workflows from the log group their logging writes.
  - The reports say what a log group at `ERROR` level leaves out; with logging off they show how to turn it on.

## [0.43.0] - 2026-11-01

### Added

- 🧭 **S3 explorer: open it in the S3 console** ([#183](https://github.com/utkarsh5026/aws-analyzer/pull/183))
  - **↗ S3 console** above the right pane opens the file, folder or list of buckets in the AWS console, in a new tab.
  - `x.console_url` is the link, and `console_url("s3://bucket/key")` makes one for any path.

- 🤖 **Agent: set up its model by copying cells** ([#186](https://github.com/utkarsh5026/aws-analyzer/pull/186))
  - `AgentView().setup()` lists every provider with whether it's ready in this notebook, then the steps for one.
  - `setup('azure')`, `setup('openai')`, ...: the install line, a settings cell that asks for the key with `getpass`, and the start cell.
  - It checks the Python, the packages and which variables are set, never showing their values.

- ⚡ **Lambda explorer: see what's running now** ([#184](https://github.com/utkarsh5026/aws-analyzer/pull/184))
  - A **Live** tab: every function that ran in the last 10 minutes, the ones running now first, looked at every 5 s.
  - Click one to follow its runs as their lines come; a run nearing its timeout says so, with the fix.
  - `explore(tab="live")` or `x.live("orders-etl")`; CloudWatch's numbers cost about a cent per 15 minutes.

- 🧰 **Explorers: what you're looking at, as data** ([#185](https://github.com/utkarsh5026/aws-analyzer/pull/185))
  - `x.focus` in the Lambda, S3 and knowledge base explorers: the function, folder or file, the tab, the time range and what's open.
  - `x.focus.chips()` reads it as a row of chips, and `x.focus.value("request_id")` one part.

- 🤖 **Agent: ask about what an explorer shows** ([#185](https://github.com/utkarsh5026/aws-analyzer/pull/185))
  - `agent.ask("Why does this fail?", focus=x)` with an explorer window: "this" is the function, run, folder or file open.
  - The report says what the agent was told, under the question.

- 🤖 **Agent: ✦ Ask in the explorers** ([#185](https://github.com/utkarsh5026/aws-analyzer/pull/185))
  - `explore(..., assistant=agent)` or `x.attach(agent)`: **✦ Ask** opens the chat beside the tabs, about what's open.
  - It offers questions for the tab or file you're on, and `set_assistant(agent)` adds it to every explorer.
  - Each answer ends in buttons that open what it points at: a run, a tab, a file.

- 🧭 **S3 explorer: ✦ Ask about the folder you're in** ([#185](https://github.com/utkarsh5026/aws-analyzer/pull/185))
  - `S3Explorer(..., assistant=agent)` or `x.attach(agent)`: the agent's chat in the list's place, beside the preview.

- 💬 **Bedrock chat: ✦ Ask the agent why an answer went that way** ([#185](https://github.com/utkarsh5026/aws-analyzer/pull/185))
  - `chat(..., assistant=agent)`: the agent beside the conversation, about the question, its answer and the files cited.

- ⚡ **Lambda explorer: search the logs in plain English** ([#185](https://github.com/utkarsh5026/aws-analyzer/pull/185))
  - With an agent, **✦** beside the Logs search box: describe the runs, and it writes the query for you to use.

## [0.42.0] - 2026-10-31

### Added

- 🧭 **S3 explorer: from a file to your code, and more reports** ([#180](https://github.com/utkarsh5026/aws-analyzer/pull/180))
  - **🐍 Use in Python** writes the lines that load the file in a notebook cell, for its format; on ticked files, one DataFrame.
  - **‹ ›** beside ✕ show the file before and after in the list, the same way, without going back to it.
  - **More ▾** on a folder: largest, newest and oldest files, what's inside them, copies, unfinished uploads, and in a versioned bucket old versions, deleted files and a file's **🕘 Versions**.

- ⚡ **Lambda: ask for runs by their fields** ([#181](https://github.com/utkarsh5026/aws-analyzer/pull/181))
  - `runs("orders-etl", since="today", where="duration > 15s and cold")`: each run as a row, sorted, grouped by hour.
  - Queries reach your JSON logs' fields and the event when it's logged (`size > 30MB`); `core.runs()` gives a table.
  - The explorer's Logs search box takes the same queries, with a sort menu, **Today**, and each run's logged event.

## [0.41.0] - 2026-10-30

### Added

- ⚡ **Lambda explorer: from an error to its code** ([#172](https://github.com/utkarsh5026/aws-analyzer/pull/172))
  - On the Errors tab, click a cause for the runs it failed in: the Logs tab, searched for it.
  - A failed run's traceback has a button that opens the failing line in the Code tab, shaded.
  - `code_frames()` / `failing_frame()` read a traceback's lines; `cause_search()` says what finds a cause's runs.

- ⚡ **Lambda: errors put down to the last change** ([#172](https://github.com/utkarsh5026/aws-analyzer/pull/172))
  - A warning when calls began to fail after the function was last changed, with the error rate before and since.
  - The explorer's Overview charts mark the day of the change; its Logs tab draws a line between the runs after and before.
  - `change_effect()` compares a function's days before and after a change.

- ⚡ **Lambda explorer: timeline, slowest runs, code to reopen** ([#172](https://github.com/utkarsh5026/aws-analyzer/pull/172))
  - The Logs tab draws its runs over time, red where they failed; click a bar for only those runs. **Slowest 10%** picks out the slow ones.
  - **⧉ Copy as code** holds the one call that opens it as it is now: `explore('orders-etl', tab='logs', since='3h', search='KeyError')`.
  - A function you open again within 5 minutes shows at once; ↻ Refresh reads it again.

- ⚡ **Lambda explorer: run links, slim header, quicker opening** ([#172](https://github.com/utkarsh5026/aws-analyzer/pull/172))
  - An open run has its request ID and a Logs Insights query to copy, and opens in the AWS console.
  - With a function picked, the header is one line of its numbers, so the tabs get the height.
  - The function at the top of the problems is read in the background, so it opens at once.

### Changed

- ⚡ **Lambda explorer: quicker to see what's wrong** ([#172](https://github.com/utkarsh5026/aws-analyzer/pull/172))
  - The function list draws each function's last 14 days of calls, the failed part in red, and says what's wrong with it under its name.
  - A time range picked in the Logs, Errors or Performance tab is the range all three read.
  - Every card names its window (`Error rate · 30d`), and a Logs tab cut at 3,000 lines says it shows the newest runs.

## [0.40.0] - 2026-10-30

### Added

- 🧭 **S3 explorer: recent folders, one click away** ([#174](https://github.com/utkarsh5026/aws-analyzer/pull/174))
  - A **Recent** row over your buckets; **↩** picks up where you left off.
  - `S3Explorer(history=False)` or `AWS_ANALYZER_HISTORY=off` turns it off; `x.forget_recent()` clears it.

- ⚡ **Lambda explorer: your recent functions first** ([#174](https://github.com/utkarsh5026/aws-analyzer/pull/174))
  - A **Recent** chip, and the function field lists the ones you've opened first.
  - `explore(history=False)` turns it off; `x.forget_recent()` clears it.

- 🧭 **S3 explorer: what's new since your last visit** ([#174](https://github.com/utkarsh5026/aws-analyzer/pull/174))
  - A folder's overview counts the files new or changed since you were last there, and how its file count moved.
  - **●** marks those files in the list.

- ⚡ **Lambda explorer: what changed since your last look** ([#174](https://github.com/utkarsh5026/aws-analyzer/pull/174))
  - A **Changed** chip: functions whose code or settings changed, or whose errors went up, since you last opened them.
  - The Overview says what changed; the Errors tab names errors it hadn't seen on your last look.

## [0.39.0] - 2026-10-30

### Changed

- ⚡ **Lambda explorer: the chat windows' terminal look** ([#173](https://github.com/utkarsh5026/aws-analyzer/pull/173))
  - The same monospace font and code-editor colours as `chat()` and the S3 explorer, with flat outlined buttons and underlined tabs.
  - Reports in its tabs follow `set_theme()`, so the Overview or Errors tab looks like the same command run in a cell.

### Fixed

- 🧭 **S3 explorer: the terminal colours in dark mode** ([#173](https://github.com/utkarsh5026/aws-analyzer/pull/173))
  - In a dark JupyterLab or VS Code, the keyboard focus outline and link buttons kept the old blue; they now follow the terminal look.

## [0.38.0] - 2026-10-30

### Added

- ⚡ **Lambda explorer: logs between any two times** ([#170](https://github.com/utkarsh5026/aws-analyzer/pull/170))
  - The Logs tab's time range has **Custom range…**: pick From and To on a calendar, then **Show runs**.
  - Leave To empty to read up to now; times are in the reports' time zone.
  - From code: `x.logs(since="2026-10-27 09:00", until="2026-10-27 17:30")`.

- ⚡ **Lambda explorer: a progress bar while logs are read** ([#170](https://github.com/utkarsh5026/aws-analyzer/pull/170))
  - Reading or searching the Logs tab's time range fills a bar: how much is done, how far back it has read, the lines found.
  - An empty range says so: "Nothing logged in … · pick another time range above" ([#171](https://github.com/utkarsh5026/aws-analyzer/pull/171)).

### Changed

- 🧭 **S3 explorer: the chat windows' terminal look** ([#169](https://github.com/utkarsh5026/aws-analyzer/pull/169))
  - The same monospace font and code-editor colours as `chat()`, with an `s3://` path that highlights the open folder.
  - Reports in its right pane follow `set_theme()`, so a preview looks like the same command run in a cell.

## [0.37.0] - 2026-10-28

### Added

- 🧰 **Free the disk: list and remove what aws-analyzer saved** ([#164](https://github.com/utkarsh5026/aws-analyzer/pull/164))
  - `local_files()` lists what aws-analyzer saved on this machine: S3 and Lambda downloads, the agent's charts, the sandbox's cache.
  - `clean_up()` removes what comes back by itself; `clean_up("all")` the charts too; `dry_run=True` only shows what would go.
  - Only folders aws-analyzer made: one without its `.gitignore`, or that holds the notebook, stays.

- 🤖 **Agent: saved chats, each with a title** ([#165](https://github.com/utkarsh5026/aws-analyzer/pull/165))
  - `AgentView(chats=True)` saves every conversation on this machine, titled from its first question.
  - `chats()` lists them; `open_chat(1)` carries one on, even after a restart; `rename_chat()` / `delete_chat()`.
  - The chat window's 🗂 chats does the same by clicking, and its header shows the open chat's title.

## [0.36.0] - 2026-10-27

### Added

- 🤖 **Agent: findings and next calls in every answer** ([#159](https://github.com/utkarsh5026/aws-analyzer/pull/159))
  - The answer ends with a findings panel, warnings first: what's wrong, why it matters and what to do.
  - Each finding names a `LambdaView`, `S3View` or `BedrockKBView` call, checked before it's shown; they lead "Look closer".
  - `answer.findings` holds them as data; `AgentView(findings=False)` answers in plain text as before.

- 🤖 **Agent: runbooks it reads when needed** ([#162](https://github.com/utkarsh5026/aws-analyzer/pull/162))
  - Step-by-step guides for common problems; it reads one only when the question matches it, and says which.
  - Three built in (`lambda-failing`, `s3-trigger-not-firing`, `kb-answer-wrong`); `AgentView(runbooks="~/team-runbooks")` adds yours.
  - `runbooks()` lists them and any that didn't load; `runbooks=False` turns them off.

## [0.35.0] - 2026-10-27

### Added

- 🤖 **Agent: asks before going past a limit** ([#156](https://github.com/utkarsh5026/aws-analyzer/pull/156))
  - A question that uses up a limit (tool calls, time, cost, Python runs, searches, charts, workspace size) asks to raise it for that question.
  - `save_s3_files` asks to copy every matching file when it finds more than the agent asked for (up to `budget={"save_files": 500}`).
  - Go, smaller or skip, as for big reads; `AgentView(ask_more=False)` never asks.

- 🤖 **Agent: remembers your account between conversations** ([#160](https://github.com/utkarsh5026/aws-analyzer/pull/160))
  - `AgentView(memory=True)`: it keeps dated notes like "orders-etl runs in eu-west-1" and starts from them next time.
  - `memory()` or the chat window's 🧠 memory shows them; `forget('orders-etl')`, a note's ✕ or `forget_all()` clears them.
  - `notes=` also takes a file (`notes="AGENTS.md"`), read again for each new conversation.

## [0.34.0] - 2026-10-26

### Added

- 🤖 **Agent: tests what a knowledge base answers** ([#151](https://github.com/utkarsh5026/aws-analyzer/pull/151))
  - New `answer_kb` tool: the answer Bedrock's `RetrieveAndGenerate` gives, what it cites, and how grounded it is.
  - The agent compares it with `search_kb`'s passages to tell a search problem from a model problem.
  - Counts against `kb_searches`; its estimated cost is in the answer's AWS cost. Needs `bedrock:RetrieveAndGenerate`.

- 🧰 **Copy buttons on code** ([#152](https://github.com/utkarsh5026/aws-analyzer/pull/152))
  - Code in answers (the agent's, Bedrock chat's, `ask()`'s) and code to copy in any report gets a ⧉ Copy button.
  - One click selects it all; press Ctrl+C (⌘C on a Mac). It works in saved notebooks too.
  - The agent's chat window has one on the code each `run_python` call ran.

### Changed

- 🤖 **Agent: knowledge base tools on by default** ([#153](https://github.com/utkarsh5026/aws-analyzer/pull/153))
  - `AgentView()` now has the Bedrock knowledge base tools beside Lambda's and S3's; no `toolkits=` needed.
  - Passages they find go to the model's provider, as S3 and Lambda results do; `toolkits=["lambda", "s3"]` leaves them out.
  - The chat window suggests "Are my knowledge bases up to date?" to start from.

## [0.33.0] - 2026-10-26

### Added

- Agent: for a question that takes several steps, the agent now writes a short plan first ("check every function's
  health → read orders-etl's errors → read the code where it fails") and ticks it off as it works. `chat()` shows it
  as a checklist under your question that updates in place, and `ask()`'s report shows it above the tool calls; a
  step it didn't mark done shows as a finding. `answer.plan` holds the steps, and `ask(on_step=...)` is told each
  version (`kind='plan'`). Writing a plan reads nothing and doesn't count against the budget; `AgentView(plan=False)`
  turns it off to save its instructions' tokens.
  ([#146](https://github.com/utkarsh5026/aws-analyzer/pull/146))
- Agent: before a big read, the agent now stops and asks you instead of hitting the budget: an S3 listing past 20,000
  keys ("find_files has listed 20,000 keys under s3://acme-raw/ and there are more; the bucket holds about 41,200
  files"), a log read longer than the 3-day limit, or a save of more than 10 MB into the Python workspace. Pick
  **go** (all of it, with the requests it takes and what they cost), **smaller** (the keys listed so far, the last 3
  days, the files that fit) or **skip**: `chat()` shows three buttons under the call, and after `ask()` you run
  `go()`, `smaller()` or `skip()`. The answer says what a smaller read or a skip left out, and the wait doesn't count
  against the time budget. `budget={"ask_keys": ..., "ask_bytes": ...}` moves the thresholds, and
  `AgentView(interrupt_on=False)` turns it off (or `interrupt_on=["find_files"]` for some tools). In Python,
  `core.ask()` returns the answer with `.waiting` set and `core.resume("go")` goes on.
  ([#148](https://github.com/utkarsh5026/aws-analyzer/pull/148))

## [0.32.0] - 2026-10-25

### Added

- Agent: `AgentView(toolkits=["lambda", "s3", "bedrock_kb"])` lets the agent answer questions about your Bedrock
  knowledge bases: "is support-docs up to date?", "why didn't last night's sync index the new PDFs?", "why doesn't it
  answer the refund question?". Six new read-only tools: `find_knowledge_bases`, `kb_health` (status, data sources,
  last syncs, documents by status, idle cost and findings), `kb_syncs` (why syncs failed), `kb_files` (each file next
  to Bedrock's record: failed, changed since the last sync, never synced, skipped, deleted), `search_kb` (the passages
  a question finds, as an answer would) and `file_chunks` (how a file was chunked, and with `question=` where it ranks
  against the whole knowledge base). Nothing syncs: the findings give the `start-ingestion-job` command to run. The
  read-only guard now lets Bedrock's `Retrieve` through by name, since it only searches, and a new budget limit,
  `kb_searches` (10), caps `search_kb` and `file_chunks` per question. The passages they return go to the model's
  provider, with anything that looks like a secret hidden. `kb_core=` passes your own `BedrockKBAnalyzer`.
  ([#144](https://github.com/utkarsh5026/aws-analyzer/pull/144))
- Agent: with a Python sandbox (`AgentView(python="local")`), the agent answers with charts. Ask "Chart the orders in
  s3://acme-raw/sales/ by month" and it reads the files it saved with pandas, makes the chart with Altair and puts it
  under the answer with the new `show_chart` tool, in the report, the chat window and `transcript()`. The sandbox draws
  it as a crisp SVG with Vega-Lite, with no network; every chart gets the same look (quiet axes, colours that stay
  apart for colour-blind readers), and the agent is told how to make one read. `save_charts()` writes an answer's
  charts to SVG files in `agent-charts/` with their Vega-Lite specs beside them (never replacing a file),
  `answer.charts` holds them as data, and a new budget limit, `charts` (8), caps them. The local sandbox now offers
  Altair by default (its first download grows from about 21 MB to 24 MB), and `LocalSandbox(vega_url=)` points at a
  mirror of Vega's files. `LocalSandbox(packages=["pandas", "matplotlib"])` draws with matplotlib instead.
  ([#140](https://github.com/utkarsh5026/aws-analyzer/pull/140))

### Fixed

- Agent: `LocalSandbox(packages=[...])` now offers packages whose dependencies Pyodide names with an underscore or a
  dot (Altair's `jsonschema_specifications`), which it used to refuse as unknown.
  ([#140](https://github.com/utkarsh5026/aws-analyzer/pull/140))

## [0.31.0] - 2026-10-23

### Added

- Agent: `AgentView(python="local")` gives the agent a Python sandbox for questions no single tool answers: what a
  folder of documents says, every place a function's code calls DynamoDB, errors by hour across a day of logs, a count
  across a hundred CSVs. Install it with `pip install "aws-analyzer[agent,sandbox]"` (the new `sandbox` extra brings
  Deno). The code runs in Pyodide on Deno with no network, no AWS credentials, no environment variables and none of
  the machine's files; the first run downloads about 21 MB of Pyodide once, checked against pinned hashes
  (`LocalSandbox().prepare()` does it ahead of time, `index_url=` points at a mirror). New tools copy data into its
  workspace and run code there: `save_s3_files`, `save_function_code`, `save_logs`, `run_python` and
  `workspace_files`, and deepagents' file tools (`read_file`, `write_file`, `edit_file`, `grep`, ...) work on the same
  files. What the code prints goes to the model's provider. New budget limits cap it: `python_runs` (10),
  `python_seconds` (30) and `workspace_bytes` (50 MB). `python=` also takes a `Workspace` of your own, to run the
  code in another sandbox. ([#137](https://github.com/utkarsh5026/aws-analyzer/pull/137))
- Lambda: `core.sources("orders-etl")` returns the text of a function's own source files, and `read_sources()` does
  the same for a .zip you already have. ([#137](https://github.com/utkarsh5026/aws-analyzer/pull/137))

### Changed

- Agent: the default `steps` budget (the agent loop's limit) goes from 80 to 200, so a question that uses most of
  its 25 tool calls isn't stopped by the step limit first.
  ([#137](https://github.com/utkarsh5026/aws-analyzer/pull/137))

## [0.30.0] - 2026-10-23

### Added

- Lambda: `diff("orders-etl")` shows what changed between two versions of a function: each of its own files line by
  line, with the Python functions the changes are in, the libraries packed with it that were added, removed or
  upgraded, and its settings and environment variable names (never their values). By default it compares `$LATEST`
  with the newest published version whose code is different; `diff("orders-etl", 3, 5)` compares two versions and
  `diff("orders-etl:prod")` what an alias runs. Its findings name the AWS calls the new code makes that the old code
  didn't, with the IAM permission each needs, and flag a Python file that no longer reads, an environment variable
  taken out that the code still reads, and a shorter timeout or less memory. Lambda keeps the code of
  published versions only, so for a function that was never published the report says there's nothing to compare
  and how to keep a copy of each deploy. `core.diff()` and `core.versions()` return the same as data, and
  `diff_packages()` compares two .zip files you already have.
  ([#135](https://github.com/utkarsh5026/aws-analyzer/pull/135))
- Agent: a new tool, `diff_versions`, lets the agent answer "what changed when it started failing?", and each error
  cause from `function_errors` now says which versions it ran on.
  ([#135](https://github.com/utkarsh5026/aws-analyzer/pull/135))
- Agent: `AgentView(python="local")` lets the agent write and run Python for questions no tool answers on its own
  (every place a function's code calls DynamoDB, a count across many files). It adds `run_python`, which runs the
  model's code and hands back what it printed, `workspace_files`, and Lambda's `save_function_code`, which saves a
  function's source files where the code can read them. The code runs on the notebook's machine in Pyodide (Python
  3.14 compiled to WebAssembly) on Deno, with no network, no environment variables, none of the machine's files and no
  subprocesses, so it can't reach AWS and the agent stays read-only; data gets in only through the tools. Install
  Deno with `pip install "aws-analyzer[agent,sandbox]"`; the first run downloads Pyodide's files once (about 21 MB with
  pandas, checked against their SHA-256) into `~/.cache/aws-analyzer/pyodide/`, and `LocalSandbox().prepare()` does it
  ahead of time. `LocalSandbox(packages=[...], memory=...)` offers more of Pyodide's packages, and `python=` takes a
  `Workspace` of your own for another sandbox. The chat window and the report show each run's code, and the budget
  caps runs (`python_runs`, `python_seconds`) and what's saved (`workspace_bytes`).
  ([#137](https://github.com/utkarsh5026/aws-analyzer/pull/137))
- Agent: with `python=`, the agent can also save S3 files and Lambda logs where its code reads them, so it can
  answer "what do the contracts in this folder say?" or "when did the errors start, hour by hour?". `save_s3_files`
  copies one file or a folder's matching files (50 by default, up to 500), with a PDF's, Word file's or PowerPoint
  file's text saved beside it, and skips files in Glacier until they're restored. `save_logs` saves a window of a
  function's logs as one line per log line and one per run (status, run time, memory, cold start, error), with
  anything that looks like a secret hidden.
  ([#137](https://github.com/utkarsh5026/aws-analyzer/pull/137))
- Agent: with `python=`, deepagents' file tools work on the workspace, so the agent writes a longer script with
  `write_file`, runs it with `run_python(file="analysis.py")`, fixes a line with `edit_file` instead of sending the
  whole script again, and reads or searches saved files with `read_file` and `grep` without spending a run (secrets
  hidden in what they show). Each of those calls counts against the question's tool calls and shows in the chat window
  and the report.
  ([#137](https://github.com/utkarsh5026/aws-analyzer/pull/137))
- Lambda: `core.sources("orders-etl")` returns the text of a function's own source files by path, and
  `read_sources()` does the same for a .zip you already have.
  ([#137](https://github.com/utkarsh5026/aws-analyzer/pull/137))

### Changed

- Agent: a question may now take 200 steps of the agent's loop (`budget={"steps": ...}`), up from 80, so a question
  that uses most of its 25 tool calls isn't stopped by the step limit first.
  ([#137](https://github.com/utkarsh5026/aws-analyzer/pull/137))

## [0.29.0] - 2026-10-23

### Added

- Agent: `AgentView(read_files=True)` lets the agent read what's inside an S3 file. A new tool, `preview_file`, reads
  a file the way `S3View().preview()` does (a table's columns and first rows, a JSON file's start, a text file's first
  lines, a PDF's or Word file's text, an archive's files), so you can ask "which columns does orders.parquet have?" or
  "why does this CSV fail to load?". It's off by default, because what it reads is sent to the model's provider.
  Anything that looks like a secret is hidden, and images, audio, video, binary files and download links are never
  sent. Two new budget limits cap it: `file_bytes` (2 MB read) and `file_chars` (50,000 characters sent).
  ([#133](https://github.com/utkarsh5026/aws-analyzer/pull/133))

## [0.28.0] - 2026-10-22

### Changed

- Agent: the agent is friendlier and shows its work. Before each set of tool calls it says what it's about to
  check and why, and when a result changes its plan it says what it found and what it'll look at next, so
  `chat()` reads like a coding assistant at work. It explains AWS terms in plain words, picks the likeliest
  meaning of a vague question and says so instead of asking, and ends an answer by offering the obvious next
  step. A greeting or "what can you do?" gets a short answer with questions to try.
  ([#131](https://github.com/utkarsh5026/aws-analyzer/pull/131))

## [0.27.0] - 2026-10-22

### Added

- Agent: the agent follows an error from the logs into the code. `function_errors` and `function_logs` now give each
  error's `in_code`, the file and line its traceback names (Python, Node.js and Ruby, from text or JSON logs). Three
  new tools then read the function's code the way coding tools do: `function_source` reads any lines of a file, like
  `sed -n`; `search_code` finds a text or a regular expression in every file, like `grep -rn`; and `find_symbol`
  finds where a Python function or class is defined and every line that uses it, like an editor's go to definition.
  Ask "why does orders-etl fail?" and the answer quotes the line that raised and says what to change. Nothing in the
  package is run, anything that looks like a secret is hidden, and secrets files (`.env`, keys) are never read.
  ([#128](https://github.com/utkarsh5026/aws-analyzer/pull/128))
- Lambda: `LambdaAnalyzer.search_code("orders-etl", "customer_id")` returns every line of a function's code that has
  a text, and `find_symbol("orders-etl", "load_orders")` returns where a Python name is defined and used. Their
  pure versions, `search_package` and `find_symbol_in`, take a .zip you already have.
  ([#128](https://github.com/utkarsh5026/aws-analyzer/pull/128))

### Changed

- Lambda: `code()`, `how_it_works()` and the agent keep the last two packages they downloaded. Reading another file
  of the same code no longer downloads it again. New code has a new hash, so it's always downloaded fresh.
  ([#128](https://github.com/utkarsh5026/aws-analyzer/pull/128))

## [0.26.0] - 2026-10-20

### Added

- Agent: the chat window (`AgentView.chat()`) takes your next question while it's still answering. Press Enter and
  the question waits under the conversation, marked queued, and is asked as a follow-up once the current answer is
  done, in the order you typed them. **✕** drops a queued question, and **stop** ends the current answer so the
  next one starts sooner. Before, the window refused a question until the answer was finished.
  ([#124](https://github.com/utkarsh5026/aws-analyzer/pull/124))

### Changed

- Agent: **stop** in the chat window (and `agent.core.ask(..., stop=event)`) now ends with a written answer. The
  tools stop, and the model answers from what it had read and says what it didn't get to check. Before, a stopped
  question usually ended with only its steps and a note that no answer was written.
  ([#124](https://github.com/utkarsh5026/aws-analyzer/pull/124))
- Lambda: `how_it_works("orders-etl")` shows its graph and its steps in two tabs, **Graph** and **Step by step**,
  and the steps are now a walk you click through like a debugger: the code on the left, and on the right the step
  you're on, with the functions it's in, the loops and branches around it and what the line does. **Next** goes
  into the functions a line calls, **Over** past them and **Out** back to the caller, and a click on a line jumps to
  it. Before, each function was folded under the line that calls it, to open one at a time. The tabs come first in
  the report, with the numbers, sentences and findings under them. The same in the explorer's **How it works** and in
  `how_it_works_page()`, where the arrow keys step too.
  ([#125](https://github.com/utkarsh5026/aws-analyzer/pull/125))
- Lambda: code in Lambda's reports and explorer is drawn in Cascadia Mono when it's installed, else the system's
  monospace font as before.
  ([#125](https://github.com/utkarsh5026/aws-analyzer/pull/125))

### Removed

- Lambda: `how_it_works()` no longer ends with tables of its AWS calls and their IAM policy, the environment
  variables it reads, the event's fields and a test event, its own functions, its imports and its HTTP requests. The
  graph, the steps and the findings show what matters in them; `core.code_map(name)` still returns all of it as data
  (`.aws`, `.env`, `.event`, `.functions`, `.imports`).
  ([#125](https://github.com/utkarsh5026/aws-analyzer/pull/125))

## [0.25.0] - 2026-10-19

### Added

- Lambda: `how_it_works_page("orders-etl")` saves `how_it_works()` as a page of its own,
  `lambda-downloads/orders-etl-how-it-works.html` (or at `path=`), and shows a link that opens it, so a big package's
  graph and steps get a whole tab instead of a notebook cell. In JupyterLab a click opens it in a JupyterLab tab, and
  a middle-click (or right-click, **Open link in new tab**) in a browser tab. The explorer's Code tab has the same as
  **↗ Open in a tab**, beside **How it works**.
  ([#120](https://github.com/utkarsh5026/aws-analyzer/pull/120))
- Lambda: `how_it_works_page("orders-etl")` (and the explorer's **↗ Open in a tab**) draws the whole graph: every
  function the steps follow and every operation, variable and event field in each box, where `how_it_works()` in the
  notebook stops at 24 functions, 5 calls deep, and 5 lines a box. When the notebook's graph leaves something out, a
  note under it says what and points to the page. `code_graph(cmap, max_functions=None, max_depth=None,
  max_lines=None)` gives the whole graph in Python.
  ([#121](https://github.com/utkarsh5026/aws-analyzer/pull/121))
- **`set_theme()` picks how reports look**: `from aws_analyzer import set_theme; set_theme("soft")`. There are five
  themes, each made for a light or a dark notebook: `console` (boxed panels, WARN and INFO tags, numbers in a
  monospace font), `soft` (rounded tiles on a light fill), `editorial` (a serif title, large figures, almost no
  boxes), `brand` (the guide site's navy, indigo and amber highlighter) and `classic` (the look until now). Every
  report from then on uses it, and the ones already in the notebook keep theirs. The `AWS_ANALYZER_THEME` environment
  variable picks it for every notebook, and `set_theme(None)` goes back to it. The windows keep their own look, and
  text output is the same in every theme ([#122](https://github.com/utkarsh5026/aws-analyzer/pull/122)).

### Changed

- **Reports have a new look**: they're drawn in the `console` theme, with the title and findings in boxed panels,
  each card's tone as a coloured top edge and numbers in a monospace font. `set_theme("classic")` (or
  `AWS_ANALYZER_THEME=classic`) brings back the look until now ([#122](https://github.com/utkarsh5026/aws-analyzer/pull/122)).

## [0.24.0] - 2026-10-19

### Added

- **The agent's chat window picks its model by clicking**: **⚙ model** in its head opens the model settings, a list of
  providers (Amazon Bedrock, OpenAI, Azure OpenAI, Anthropic, Google Gemini, Ollama and every other provider
  LangChain knows) and a model box that suggests names (the region's Bedrock models, read when Bedrock is picked). It
  asks only for what that provider takes: a base URL or Azure endpoint, an API key (in a password box, never shown
  back; leave it empty to use the environment variable) and Azure's API version. Under them it says where what the
  agent sends would go (in AWS, or outside it) and how its tokens are priced. **Use this model** switches and starts
  a new conversation; a missing key, setting or package is said in the panel, and the agent keeps the model it had.
  When no model is set up, the window opens on it with Amazon Bedrock picked, which needs no key. From code,
  `AgentView().use_model('openai', 'gpt-4.1', api_key=...)` and `AgentAnalyzer.use_model(...)` do the same
  ([#118](https://github.com/utkarsh5026/aws-analyzer/pull/118)).

## [0.23.0] - 2026-10-19

### Added

- **`AgentView().chat()` opens a chat window for the agent**, drawn like a terminal: type a question (or click one to
  start from) and watch it work. What the model says before it acts, then each tool call as the code it is, with a
  coloured badge for every AWS service it reads (Lambda, CloudWatch Logs, CloudWatch, S3, ...), a comment saying what
  it does and what it found under it. A click on a call shows the AWS operations it used, the window it covered, the
  `LambdaView` / `S3View` call to look closer, and the exact data the model read, as JSON you can fold. Once it
  answers, the steps fold into one line naming the services they read, and the answer leads, with any findings, the
  model, time and cost, and **details** under it. Follow-ups continue the conversation, **stop** ends a question with
  what it found so far, and **new chat** starts over. `AgentAnalyzer.ask(on_step=...)` hands the same steps to your
  own code (`AgentStep`: the model's words, and each tool call as it starts and ends), and each `ToolCall` now keeps
  the AWS operations it reads (`.reads`, `.services`) and what it handed the model (`.result`)
  ([#115](https://github.com/utkarsh5026/aws-analyzer/pull/115)).

### Changed

- **`chat()`'s window looks like the agent's chat**: a monospace font on your notebook editor's colours, light or
  dark; your questions on the right, marked 🧑, and the answers on the left, marked 🤖, behind a thin rule; flat tabs,
  fields and buttons; and a header with just the knowledge base's name. Everything it does is the same. The agent's
  chat (`AgentView().chat()`) marks questions and answers the same way
  ([#116](https://github.com/utkarsh5026/aws-analyzer/pull/116)).
- **Searching a Lambda function's logs is several times faster**: the Lambda explorer's Logs search (Enter),
  `logs()`, `errors()`, `performance()` and `log_runs(search=...)` now ask CloudWatch Logs for up to four slices of
  the time range at once, newest first, instead of one after another, so a search over a day or a week comes back in
  a fraction of the time. They read the same lines, need the same permissions and cost nothing more
  ([#113](https://github.com/utkarsh5026/aws-analyzer/pull/113)).

## [0.22.0] - 2026-10-19

### Changed

- **`chat()`'s sources show each chunk's metadata**: open a source under an answer, or a passage of a Retrieve only
  search, and it lists the file's own metadata (its `<file>.metadata.json`, what `where=` filters on) and Bedrock's
  (chunk ID, data source ID, page), or says the file has none of its own. `ask()` and `retrieve()` reports add a
  Metadata column when a passage has some, and `Passage.bedrock_metadata` keeps Bedrock's keys
  ([#110](https://github.com/utkarsh5026/aws-analyzer/pull/110)).
- **`chat()`'s Answer / Retrieve only switch is at the top right**, beside **+ New chat**, instead of in the question
  box, and two small buttons there, **Chat** and **Settings**, hide or show the conversation and the side tabs, so
  either can have the window's whole width ([#111](https://github.com/utkarsh5026/aws-analyzer/pull/111)).

## [0.21.0] - 2026-10-19

### Added

- **The agent answers with the model you pick, not only Azure OpenAI**: `AgentView(provider="bedrock")` asks Claude
  Haiku 4.5 on Amazon Bedrock with the notebook's own AWS credentials, so nothing leaves AWS (`model="sonnet"`, a
  model ID or an inference profile for another; short names are found in the region's model list), and its answers
  show their cost at Bedrock's list prices without `model_prices=`. `AgentView(model="openai:gpt-4.1")` uses OpenAI
  (`endpoint=` points it at any server that speaks OpenAI's API: LiteLLM, vLLM, OpenRouter), and any provider
  LangChain supports works as `model="anthropic:claude-sonnet-4-5"`, `"google_genai:gemini-2.5-pro"` or
  `"ollama:llama3.1"`. Without `provider=`, the agent works it out from the model's name and the environment
  (`AWS_ANALYZER_AGENT_MODEL` sets one for every notebook), and Azure OpenAI set up as before keeps working
  unchanged. A failed model call says what it means for that provider (a Bedrock model that needs an inference
  profile, a missing key), and `tools()` shows the provider and where what the agent sends goes. The `[agent]` extra
  now installs langchain-aws too ([#102](https://github.com/utkarsh5026/aws-analyzer/pull/102)).

## [0.20.0] - 2026-10-18

### Added

- **Ask about your account in plain English**: `AgentView().ask("Which Lambda failed last night?")` answers from the
  package's own read-only tools, run by an agent (LangChain's deepagents) on your Azure OpenAI deployment. It finds
  which functions failed in your night (in `set_timezone()`'s zone, or `AgentView(timezone=...)`'s), why, from their
  logs, and the run that shows it,
  and every answer says the window and regions it checked, what it couldn't read, the AWS reads, tokens and cost, and
  the `LambdaView` commands to look closer. Follow-up questions continue the conversation; `transcript()` and
  `tools()` show the questions so far and what it can call. Nothing can change your account: a guard refuses any AWS
  call that isn't a read, and each question has a budget (tool calls, time, cost, a 3-day log window) that it stops
  at and says so. Version 1 covers Lambda. Install it with `pip install "aws-analyzer[agent]"` (Python 3.11 or newer;
  everything else still runs on 3.10 with boto3 alone) ([#87](https://github.com/utkarsh5026/aws-analyzer/pull/87)).

- The agent's tools come in **toolkits**, one per AWS service: `AgentView(toolkits=["lambda", Runbooks()])` adds a
  `Toolkit` of your own (from `aws_analyzer.agent`) beside the Lambda one, and its tools get the same budget, error
  handling, read-only guard and report. The agent guide's "Your own tools" has an example ([#88](https://github.com/utkarsh5026/aws-analyzer/pull/88)).

- **The agent covers S3 too, and the bucket events that invoke Lambda functions**:
  `AgentView().ask("Were last night's uploads to acme-raw processed?")` checks the bucket's event notifications, the
  files that arrived in the window and the function they should have run, and says what broke the link: files ending
  in `.CSV` when the filter says `.csv`, files uploaded in parts when the notification fires only on PUT uploads, a
  function that isn't there, a missing permission (with the `aws lambda add-permission` command), or no file arriving
  at all, next to the function's runs and failures in that window. It also answers about buckets on their own (their
  setup, size and cost, what's in a folder, which files arrived when, one file's headers), and never reads what's
  inside a file. `AgentView(toolkits=["s3"])` gives S3 alone, and `budget={"s3_keys": 500_000}` lets a listing read
  more than its default 100,000 keys ([#89](https://github.com/utkarsh5026/aws-analyzer/pull/89)).

- S3: `S3Analyzer().notifications("my-bucket")` lists a bucket's **event notifications**: which Lambda functions, SQS
  queues and SNS topics it sends which events to, for which keys, and whether EventBridge gets them all
  (`parse_notifications` does the same on a `GetBucketNotificationConfiguration` response). It needs
  `s3:GetBucketNotification` ([#89](https://github.com/utkarsh5026/aws-analyzer/pull/89)).

- `set_timezone("Asia/Kolkata")` (from `aws_analyzer`) shows **times in your own time zone** instead of UTC, in every
  report and window of every service, and their columns and sentences say which zone (`Last modified (IST)`,
  `since 2024-05-01 14:02 IST`). It takes a tz database name, its city alone (`"kolkata"`, `"new york"`), `"local"`
  for the machine's own zone, an offset (`"+05:30"`) or `"UTC"` to go back, and dates you type in
  (`since="2024-05-01 10:00"`) are read in the same zone. The `AWS_ANALYZER_TZ` environment variable picks it for every
  notebook, and `help()` says which zone times are in. CloudWatch's daily numbers stay in UTC days, as AWS adds them up ([#86](https://github.com/utkarsh5026/aws-analyzer/pull/86)).

## [0.19.0] - 2026-10-16

### Added

- Lambda: `how_it_works()`, and **How it works** in the explorer's Code tab, also draw **a graph of how the code fits
  together**, between the findings and the step-by-step outline. The event and environment variables come in on the
  left, the handler and its own functions are in the middle with an arrow for each call, and the AWS services and the
  web it reaches are on the right. Each arrow is coloured by what the call does and lands on the operation it calls, and
  the variable, list call or request a warning is about is marked on its line (not set, first page only, no timeout),
  with its arrow glowing amber. Pointing at a box leaves only what it's joined to in sight. The same graph comes as
  Mermaid to paste in a Markdown file, and `code_graph(cmap).mermaid()` gives it in Python
  ([#83](https://github.com/utkarsh5026/aws-analyzer/pull/83)).

## [0.18.0] - 2026-10-16

### Added

- SageMaker: `new_env("3.11")` makes a Python environment with the version you ask for and adds it to Jupyter's kernel
  menu as **Python 3.11 (py311)**, in a folder that's kept when the notebook stops (`~/SageMaker/envs` on a notebook
  instance, `~/.conda/envs` in Studio). It uses the first of mamba, conda, micromamba and uv on the machine (conda
  ones with conda-forge), and `packages="pandas boto3"` or `packages="-r requirements.txt"` installs what you list.
  Run it again after a notebook instance restarts and it only adds the kernel back; the report also has the lifecycle
  configuration that does that at every start. `dry_run=True` shows the commands instead, and a failed step says why
  (no internet access, a full disk, a version that doesn't exist) with the end of its output
  ([#81](https://github.com/utkarsh5026/aws-analyzer/pull/81)).
- SageMaker: `envs()` lists the Python environments and Jupyter kernels on the machine, with each one's Python version
  and whether it's kept when the notebook stops. It warns about environments that will be gone after the next stop,
  kernels whose Python isn't there any more, and environments that lost their kernel in a restart
  ([#81](https://github.com/utkarsh5026/aws-analyzer/pull/81)).
- Lambda: `how_it_works("orders-etl")` explains how a Python function's code works, read from its package with
  Python's `ast` module and never run. A few sentences sum it up. Then come each step of a call from the handler on,
  with the functions it calls in its own files folded under the lines that call them, and each line tagged with what
  it does: AWS calls, environment variables, event fields, HTTP requests, logs. After that come its AWS calls with the
  IAM permissions they need, the environment variables it reads and whether they're set, a test event with the fields
  it reads, and its imports and where Lambda finds them. Findings catch a variable it needs that isn't set, an import
  Lambda can't find, a handler that isn't there, HTTP requests without a timeout, list calls that read only their first
  page, errors it drops, files written outside `/tmp`, secrets written in the code, and AWS calls in a loop that a
  batch call would make in fewer requests. `map_code()` does the same on code you have on disk
  ([#82](https://github.com/utkarsh5026/aws-analyzer/pull/82)).
- Lambda explorer: **How it works** in the **Code** tab shows the same for a Python function, in place of the source
  ([#82](https://github.com/utkarsh5026/aws-analyzer/pull/82)).


## [0.17.0] - 2026-10-15

### Added

- Bedrock Knowledge Bases: `save_file_list()` saves the knowledge base's files as a `.txt` file, one per line and
  sorted by path, with a **⬇ Download** link that saves it on your computer. Each line is a file's `s3://` path, ready
  for a script, `aws s3 cp` or a spreadsheet; `link="https"` writes a link that opens each file in a browser instead
  (presigned, for an hour unless `expires=` says otherwise) and `link="key"` its path in the bucket. `status=`,
  `match=` and `data_source=` keep only the files `files()` lists with them, so `save_file_list(status="failed")` is
  the list of failed files
  ([#77](https://github.com/utkarsh5026/aws-analyzer/pull/77)).
- Bedrock Knowledge Bases explorer: **⬇ List** in the **Files** tab saves the `s3://` path of every file the list
  shows (with its search, state chip and data source, in its order), one per line, in `<knowledge base>-files.txt`
  beside the notebook, and puts a **⬇ Download** link for it under the list
  ([#77](https://github.com/utkarsh5026/aws-analyzer/pull/77)).
- Bedrock chat: `save_file_list()` does the same for the chat's knowledge base (`match=` keeps the files whose path
  contains it, as `files()` does), and **⬇ List** beside the **Files** list's search box saves the `s3://` paths of
  the files the list shows, with a **⬇ Download** link under the list. `BedrockChatAnalyzer.file_url()` makes the
  same presigned links as the knowledge base analyzer's
  ([#77](https://github.com/utkarsh5026/aws-analyzer/pull/77)).

## [0.16.1] - 2026-10-13

### Changed

- Lambda's `function_info()` and the explorer's **Settings** tab: the configuration as Lambda returns it is JSON in
  colour that folds, like S3's preview of a `.json` file, instead of plain text. Click an object or a list to fold or
  unfold it, and hover over a line to see its path in Python (`raw['Environment']['Variables']`)
  ([#74](https://github.com/utkarsh5026/aws-analyzer/pull/74)).
- Lambda's tables of run times (`overview()`'s Avg run, `metrics()`'s days, `performance()` and its runs) keep the
  exact milliseconds and say a second or more the way people read it too: `30,000 ms (30s)`, `185,000 ms (3m 05s)`
  ([#75](https://github.com/utkarsh5026/aws-analyzer/pull/75)).

### Fixed

- Lambda's tables of run times sort by the number when you click the column's header, so `1,530 ms` comes after
  `999 ms` instead of before it ([#75](https://github.com/utkarsh5026/aws-analyzer/pull/75)).

## [0.16.0] - 2026-10-13

### Changed

- Every service's reports: tables sort, filter and choose their columns, as S3's already did. Click a column's header
  to sort by it (largest, newest or A to Z first; again for the other way; a third time for the original order), pick
  a value in a column's **Filter** to see only those rows (a status, a runtime, a data source), and untick the columns
  you don't need under **Columns**. It's plain HTML and CSS, so it still works when you reopen the notebook, and the
  tables in the knowledge base and Lambda explorers and in the chat's Test and Runs tabs work the same way
  ([#70](https://github.com/utkarsh5026/aws-analyzer/pull/70)).
- Every service's reports: each finding leads with a bold headline that says what's wrong, with why it matters and
  what to do underneath as points, and a note starts with its point in bold, as S3's already did. So their headlines
  read right, a few findings say it in a new order: DynamoDB's idle capacity ("Most of the provisioned capacity goes
  unused: reads peaked at 4% ..."), Lambda's most common error ("The most common error happened 8 times (the last 44m
  ago): KeyError: 'customer_id'"), OpenSearch's k-NN memory ("The vector graphs don't fit in the k-NN plugin's
  memory: ...", "The vector graphs have little room to grow: ...") and the chat's sweeps ("3 questions didn't work
  with any setup: nothing tried here fixes them (...)")
  ([#70](https://github.com/utkarsh5026/aws-analyzer/pull/70)).

### Fixed

- `help(aws_analyzer.s3)` and the other modules' help: the quick start says to `pip install aws-analyzer` and import
  from `aws_analyzer`, where it still said to copy the file into a notebook cell
  ([#72](https://github.com/utkarsh5026/aws-analyzer/pull/72)).

## [0.15.0] - 2026-10-12

### Added

- `lambda_functions.py`: `download("orders-etl")` saves a function's deployment package, the .zip as Lambda stores it,
  in `lambda-downloads/` next to the notebook (or at `path=`, a file or a folder; `"name:alias"` saves that version, as
  `orders-etl-v3.zip`), and says where, its size and files, and whether its SHA-256 matches the one Lambda reports. In
  JupyterLab, right-click it in the file browser and pick Download to get it on your computer. A downloads folder it
  makes gets a `.gitignore`, since a package can hold secrets. The explorer's Code tab has the same as a
  **Download .zip** button, which saves the package the tab already read. ([#66](https://github.com/utkarsh5026/aws-analyzer/pull/66))

### Changed

- `lambda_functions.py`: the explorer's Code tab shows the package's files as a tree of folders instead of a flat
  list: folders first, with their sizes, the handler's folder open, and a folder that holds only a folder on one line
  (`botocore/data/`). Click a folder to open or fold it; **Find a file** shows the files that match inside their
  folders. Beside the open file's name, **Copy** selects all of its source, so Ctrl+C (⌘C on a Mac) copies the file.
  ([#66](https://github.com/utkarsh5026/aws-analyzer/pull/66))
- `lambda_functions.py`: the explorer's Code tab has a **Hide files** button that folds the file tree away, so the source
  has the whole width; **Show files** brings it back. It stays hidden for the next function you open.
  ([#67](https://github.com/utkarsh5026/aws-analyzer/pull/67))

## [0.14.0] - 2026-10-12

### Changed

- **Breaking**: the analyzers no longer work as single files copied next to a notebook, since they now share code in
  `aws_analyzer._kit`. Install the package instead, `%pip install aws-analyzer` (a notebook without internet can
  install it from a bucket: [Get started](https://github.com/utkarsh5026/aws-analyzer#get-started) shows how), and
  import from it: `from aws_analyzer import S3View` instead of `from s3 import S3View`, and
  `from aws_analyzer.s3 import explain_policy` for anything else a file had. Notebooks that already use the package
  need no change, and a file you copied before keeps working as it is. The files also moved in the repository, from
  `analyzers/` to `src/aws_analyzer/`. ([#61](https://github.com/utkarsh5026/aws-analyzer/pull/61),
  [#62](https://github.com/utkarsh5026/aws-analyzer/pull/62))

## [0.13.0] - 2026-10-11

### Added

- `lambda_functions.py`: `explore()` (or `ui.explore()`; installed with pip, `LambdaExplorer`) opens a window on your
  Lambda functions that you use by clicking, with nothing to type but a search. Its Functions tab lists every function
  in the region (or every region) with its runtime, calls, error rate, run time, cost and warnings, the ones that need
  attention first, to search, filter and sort. Click one for its findings, a diagram of what calls it and where its
  results, failed events and logs go, and its calls and run time a day. Its Logs tab reads the logs **run by run**:
  each call on one line with its status, run time against the timeout, memory and cold start, the failed ones in red,
  and every line it logged a click away (JSON logs as their message, an error as a traceback). Pick the time range,
  find runs with some text as you type, press Enter to have CloudWatch search the whole range and bring each run back
  whole, or turn on Live to see new runs as they come while you test. The Errors, Performance, Code and Settings tabs
  are `errors()`, `performance()`, `code()` and `function_info()`'s settings, by clicking: a failed or slow run opens in
  the Logs tab, and a package's files open with their source in colour. Like the rest of the file it only reads, with
  the permissions the commands already use. ([#59](https://github.com/utkarsh5026/aws-analyzer/pull/59))
- `lambda_functions.py`: `ui.core.log_runs("orders-etl", since="24h")` returns what a function logged as runs: `.runs`
  is a `LogRun` per call with its lines, status, run time, memory and cold start. `search=` keeps the runs with a line
  that matches (an order ID, a request ID or a filter pattern), each with all of its lines. `split_runs()` does the
  same for log lines you already have, `line_level()` says what kind of line one is (error, warning, Lambda's own...),
  and `read_package()` reads a deployment package .zip you already have, without AWS.
  ([#59](https://github.com/utkarsh5026/aws-analyzer/pull/59))

## [0.12.0] - 2026-10-09

### Added

- `bedrock_kb.py`: every file name in `search`, `ask`, `follow_up`, `chunk`, `compare`, `documents` and `unsynced` is
  now a link (↗) that opens the file in a new browser tab, a PDF at the passage's page, so you can check a passage
  in its document with one click. S3 files get a presigned link, signed in the notebook with no AWS call, that works
  for an hour and needs `s3:GetObject` on the file; web, Confluence, SharePoint and Salesforce sources link to their
  page. `ui.link(2)` gives the link on its own (also in text mode), and takes a file name, an `s3://` path and
  `expires=` (up to 7 days). ([#55](https://github.com/utkarsh5026/aws-analyzer/pull/55))
- `bedrock_kb.py`: `explore()` (or `ui.explore()`; installed with pip, `KBExplorer`) opens a window on a knowledge
  base that you use by clicking, with nothing to type but a question. Its Files tab puts every file of the knowledge
  base's S3 data sources next to Bedrock's record of it: failed and why, changed in S3 since it was indexed, added
  after the last sync, skipped by the sync (a type Bedrock doesn't read, over 50 MB, archived), gone from S3 but still
  in answers. Click one to see how it was indexed: each step from S3 into the vector store, its chunks in document
  order with the text each shares with the one before, its `.metadata.json` next to what its chunks carry, and what to
  fix; ask it a question to see whether it holds the answer, and whether it ranks high enough for an answer to see it.
  The Overview, Syncs (a timeline), Search and Settings tabs are a click away, and like the rest of the file it only
  reads: where a sync would help, it shows the command. Besides what `documents()` and `unsynced()` use, it needs
  `s3:GetObject` to read metadata files, and `bedrock:GetKnowledgeBaseDocuments` for files past the first 10,000.
  ([#57](https://github.com/utkarsh5026/aws-analyzer/pull/57))
- `bedrock_kb.py`: `ui.files()`, `ui.file("refund-policy.pdf")` and `ui.search_file("refund-policy.pdf", "a
  question")` show the same as reports: every file and its state (`status="failed"` or `match="refund"` narrows the
  list), how one file was indexed, and where a question ranks it. `ui.core.file_inventory()`, `document_chunks()`,
  `metadata_file()` and `probe_file()` return the data behind them.
  ([#57](https://github.com/utkarsh5026/aws-analyzer/pull/57))

### Changed

- `bedrock_chat.py`: the chat window now opens with a two-line greeting instead of a page of instructions that
  filled the conversation before you'd asked anything. The tour of the window is still there, shorter, folded under
  **How this window works**. ([#56](https://github.com/utkarsh5026/aws-analyzer/pull/56))

## [0.11.0] - 2026-10-09

### Added

- `bedrock_chat.py`: **Try variations**, in the chat window's Test tab, and `ui.sweep(...)`, ask your test questions
  with every combination of the settings, models, data sources or files you're unsure of, instead of changing one and
  running the list again: `ui.sweep(n=[5, 10], search_type=["SEMANTIC", "HYBRID"], model=["haiku", "sonnet"])`, or a
  line per setting in the window (`n = 5, 10`), with one-click lines for the common ones. The setups come back ranked
  (expected files cited, then answers, then grounded share, the cheaper first when as good), with findings that say
  which setup beats yours and for how much, what each setting changed ("temperature made no difference"), when a lead
  is small enough to be chance, and which questions no setup could answer, plus how each question did with each setup.
  `ui.use_run()` (or **Use this setup**) switches to the best one. A sweep is estimated before it's sent and isn't sent
  over $2 (`max_cost=`; in the window, a second click) or 16 setups (`max_setups=`); with `retrieve_only=True` it costs
  only the questions' embeddings. ([#51](https://github.com/utkarsh5026/aws-analyzer/pull/51))
- `bedrock_chat.py`: **Runs**, a new tab in the chat window, and `ui.runs()` list every test run, newest first, each
  ranked against the other runs of the same questions, so you can see what each change got you; `ui.compare_runs(2, 5)`
  puts runs side by side, question by question, and `ui.use_run(5)` switches to a run's setup. **Save** (or
  `ui.save_runs()`) keeps the runs in `kb-test-runs.jsonl` beside the notebook, a JSON line per run with each answer and
  its sources, and adds every later run as it finishes; **Load** (`ui.load_runs()`) reads them back after a kernel
  restart, or from a teammate. `chat(..., log="kb-test-runs.jsonl")` saves from the start, and `ask_all(label=...)`
  names a run. ([#51](https://github.com/utkarsh5026/aws-analyzer/pull/51))

### Changed

- **Breaking**: `bedrock_chat.py`: `ui.results(n)` counts test runs from 1, the way the Runs tab, `ui.runs()`,
  `ui.use_run()` and `ui.compare_runs()` number them, so `ui.results(1)` is now the first run (it was
  `ui.results(0)`, which now says how the runs are numbered). `ui.results()` still shows the last run.
  ([#51](https://github.com/utkarsh5026/aws-analyzer/pull/51))
- `bedrock_chat.py`: the chat window's side tabs stay on one row at any width instead of wrapping onto a second
  line. The emoji before their names are now small line icons that follow the theme (shown when there's room),
  **Request JSON** and **Last response** are now **Request** and **Response**, and the open tab stands out in dark
  themes too. ([#51](https://github.com/utkarsh5026/aws-analyzer/pull/51))

## [0.10.0] - 2026-10-09

### Added

- `s3.py`: `ui.downloads()` shows what you've downloaded: each file, folder and zip in the downloads folder with its
  size and when it was downloaded, how much of the disk they take, and findings for zips a stopped `download_zip()`
  left unfinished, a disk running out of room and downloads over a month old. `ui.clean_downloads()` deletes them to
  free the disk: all of them, the ones named (`ui.clean_downloads("churn.zip")`), or those downloaded before
  `older_than="7d"`; `dry_run=True` shows what would go. It only empties a folder made for downloads, never the
  notebook's own folder or one that held your files first, and nothing in S3 changes. ([#50](https://github.com/utkarsh5026/aws-analyzer/pull/50))

### Changed

- **Breaking**: `s3.py` and `s3_explorer.py`: `download()`, `download_zip()`, and the explorer's **⬇ Download** and
  zips, save into one folder, `s3-downloads` next to the notebook, when they're given no path, instead of the
  notebook's own folder, so downloads no longer mix with your notebooks and code. The folder gets a `.gitignore` that
  keeps it out of git. A notebook that reads a downloaded file by its bare name (`pd.read_csv("events.csv")`) needs
  `s3-downloads/events.csv`, or `S3View(downloads=".")` for the old place. `S3View(downloads="~/scratch/s3")`,
  `S3Analyzer(downloads=...)` and `S3Explorer(downloads=...)` pick another folder; the explorer's **⚙** edits it as
  **Downloads in**, and `x.downloads` replaces `x.zip_folder` (which still works). ([#50](https://github.com/utkarsh5026/aws-analyzer/pull/50))

## [0.9.0] - 2026-10-09

### Added

- `bedrock_chat.py`: **Answer / Retrieve only**, beside the chat window's question box. On **Retrieve only**, a
  question only searches: the same search an answer makes (Retrieve, with the same passages, search type, filter,
  reranker, data source and files) and no model, showing every passage found, best first, with its score. Switching
  puts your last question back in the box, so you can ask it both ways: the search tags the passages the answer
  cited, and a finding says when the answer was "unable to assist" although the search found passages, so you can
  tell a retrieval problem from an answer problem. From code: `ui.retrieve("How long do refunds take?")`,
  `chat(..., retrieve_only=True)` and `ui.request(retrieve_only=True)`. It needs only `bedrock:Retrieve`. ([#41](https://github.com/utkarsh5026/aws-analyzer/pull/41))
- `bedrock_chat.py`: `ui.kbs("K7QJ")` finds knowledge bases by name, ID (or part of one), ARN or description, best
  match first, and suggests the name you may have meant when nothing matches. ([#42](https://github.com/utkarsh5026/aws-analyzer/pull/42))
- `s3_explorer.py`: **📄 Text** on a PDF, beside **📖 Read all**: the PDF's words, 50 pages at a time, laid out to read
  like a web page (headings from the font sizes, paragraphs joined back up from the PDF's lines, bullet and numbered
  lists, a thin line where each page starts), without the running headers, footers and page numbers repeated on every
  page. **📖 Read all** still shows the pages as they look. ([#43](https://github.com/utkarsh5026/aws-analyzer/pull/43))
- `s3.py`: `pdf_flow(doc)` turns a PDF read with `read_pdf(uri, layout=True)` (or `parse_pdf(..., layout=True)`) into
  headings, paragraphs and list items, ready to read or to send to a model, and `pdf_furniture(doc)` lists the running
  headers and footers it leaves out. `doc.layout` holds each page's lines with where they sit, their size and weight. ([#43](https://github.com/utkarsh5026/aws-analyzer/pull/43))
- `bedrock_chat.py`: **🧪 Test** in the chat window, and `ui.ask_all(questions)`, ask a whole list of test questions
  with the setup you've built (knowledge base, model, data source, files and settings), each on its own rather than as
  a follow-up, a few at a time while the window stays usable (**Stop** sends no more). Each question gets a line
  saying how it did (answered, "unable to assist", no citations, partly grounded, failed) with its grounded share,
  sources and time, and opens to the full answer; `How long do refunds take? | refund-policy.pdf` also checks that
  the answer cites that file. Findings sum up the run and say which setting to try, and after a change, running the
  list again (`ui.ask_all()`) says which questions did better or worse. The estimated cost shows before you run.
  `ui.results()` shows a run again as a report, `ui.batches[-1].to_df()` gives one row per question, and
  `chat(..., questions=[...])` opens the window with the list ready. It needs no new permissions. ([#45](https://github.com/utkarsh5026/aws-analyzer/pull/45))
- `bedrock_chat.py`: **📋 Code** in the chat window, and `ui.code()`, give the setup as it is now, to run anywhere: a
  Python script that needs only boto3 and asks your test questions, printing each answer with the files it cites; the
  config as JSON (the request without the question, which `client.retrieve_and_generate(input=..., **config)` or the
  AWS CLI's `--cli-input-json` sends); and the AWS CLI command for one question. It follows every change, and warns
  when Bedrock would refuse the setup. ([#45](https://github.com/utkarsh5026/aws-analyzer/pull/45))

### Changed

- `s3_explorer.py` and `bedrock_chat.py`: the S3 explorer and the chat window fill the browser window's height
  instead of a fixed 560 and 540 pixels, so a big screen shows more files, more of a report and more of the
  conversation. They stay at least that tall, and keep those heights in VS Code. `S3Explorer(height=720)` and the new
  `chat(height=800)` set a height of your own, in pixels or as CSS (`"80vh"`). ([#48](https://github.com/utkarsh5026/aws-analyzer/pull/48))
- `s3_explorer.py`: **↗ Open in new tab** replaces **🔗 Link** above a file. One click opens the file in a new browser
  tab, where PDFs, pictures, sound, video and text files show instead of downloading, even when they were stored as a
  generic type (a CSV or log file shows as text). Other files download to your computer. Right-click it to copy the
  link (it works for an hour); `x.ui.link(path)` still shows a download link. `S3Analyzer.presigned_url(uri,
  inline=True)` makes the same kind of link from code. ([#46](https://github.com/utkarsh5026/aws-analyzer/pull/46))
- `bedrock_chat.py` and `bedrock_kb.py`: `chat()`, `ask()` and `generate()` use Claude Haiku 4.5 when you don't
  pick a model, instead of Claude Opus 5: answers come faster and cost a fifth as much ($1.10 / $5.50 per 1M tokens
  in us-east-1). To keep Opus, pass `model="opus"`, or set it once with `BedrockChatAnalyzer(default_model="opus")`
  / `BedrockKBAnalyzer(default_model="opus")`. ([#44](https://github.com/utkarsh5026/aws-analyzer/pull/44))
- `bedrock_chat.py`: the chat window's knowledge base, model, data source and files pickers are searchable lists
  instead of drop-downs. Click a field to open its list: each knowledge base shows its ID, a status dot, its
  description and when it changed, and each model its ID, provider and price. Type part of a name, an ID, a
  description or a provider to narrow the list (what matched is highlighted), and Enter picks the first. A knowledge
  base ID or ARN pasted whole works even when it isn't listed, or when the role can't list knowledge bases. Files are
  ticked in the same kind of list. A click anywhere else in the window closes an open list. ([#42](https://github.com/utkarsh5026/aws-analyzer/pull/42),
  [#47](https://github.com/utkarsh5026/aws-analyzer/pull/47))
- `s3.py`: `document()` shows a PDF's text laid out to read, the way **📄 Text** does, instead of each page's lines as
  `pypdf` reads them. A note says which running headers and footers it left out, and with `pictures=False` another
  gives the call that draws the pages without text. `ui.core.read_document(uri).text` still has every line. ([#43](https://github.com/utkarsh5026/aws-analyzer/pull/43))

## [0.8.0] - 2026-10-08

### Added

- `bedrock_kb.py`: `ask()`, `search()`, `compare()` and `evaluate()` take `data_source=`, so a question can be answered
  from one of a knowledge base's data sources only: `ui.ask("How long do refunds take?", data_source="faq")`, by
  name (any case) or ID, or a list of them. `follow_up()` keeps it, and `follow_up(..., data_source="policies")` moves
  the conversation to another one (`"all"` back to every one). It filters on the data source ID Bedrock gives every
  chunk, so no metadata files are needed, and it works with `where=`. `kb_info()` shows the `data_source=` for each
  data source, answers and searches whose passages come from several data sources say which each came from, and
  a finding says when a vector store returned passages from outside the one asked for. ([#39](https://github.com/utkarsh5026/aws-analyzer/pull/39))
- `bedrock_chat.py`: a **Data source** picker beside the knowledge base, shown when it has more than one, points the
  next questions at one data source without ending the conversation. From code: `chat("support-docs",
  data_source="faq")` or `ui.use(data_source="faq")`. **Edit JSON** reads it back from the request's filter. It needs
  `bedrock:ListDataSources` (by ID it works without). ([#39](https://github.com/utkarsh5026/aws-analyzer/pull/39))
- `bedrock_chat.py`: **📄 Pick files** in the chat window lists the knowledge base's indexed files; type part of a
  name and pick one or several, and the next questions search only those files (click a chip to drop one, **All
  files** to search everything again). `ui.files()` lists them as a report, with failed ones marked, and
  `ui.use(files=["refund-policy.pdf", "faq/returns.md"])` or `chat(..., files=[...])` picks them from code, by name,
  path or `s3://` path. It needs `bedrock:ListKnowledgeBaseDocuments` (by `s3://` path it works without). ([#39](https://github.com/utkarsh5026/aws-analyzer/pull/39))

## [0.7.0] - 2026-10-06

### Added

- `lambda_functions.py` (`LambdaView`): AWS Lambda functions, in one region or every region your account has turned
  on (`functions(regions="all")`). `functions()` lists each function with its runtime and when that loses support,
  memory, timeout, what triggers it, its calls, error rate and run time over the last 30 days, and its estimated
  monthly cost, with warnings for runtimes AWS no longer patches, functions anyone can call, provisioned concurrency
  that sits idle, errors that are frequent or rising, throttles and runs close to the timeout.
  `function_info("orders-etl")` explains one function in plain English: what triggers it and who may call it, what
  happens to failed events, what it can reach (environment variable names; their values are never shown), versions,
  aliases and provisioned concurrency, and its last 30 days day by day. `errors()` groups the errors in its logs by
  cause (timeouts, running out of memory, code that can't load, permissions its role lacks) with the run to look at,
  `logs()` shows the newest lines or one run from start to end, `performance()` reads run times, memory used and cold
  starts and suggests the memory size that would do, and `code()` lists the files in its deployment package and shows
  the handler's source. Nothing is invoked or changed: where a change would help, the report shows the AWS CLI
  command. With the package: `from aws_analyzer import LambdaView`. Guide:
  [Lambda functions](https://utkarsh5026.github.io/aws-analyzer/lambda_functions.html).
  ([#35](https://github.com/utkarsh5026/aws-analyzer/pull/35))
- S3 explorer: **▾ Expand all**, above a JSON file's preview (beside **✕**), opens every object and array in the tree
  at once, so you no longer click each one open. It stays on for the next JSON files you open; click it again to
  collapse them back to the first levels. ([#34](https://github.com/utkarsh5026/aws-analyzer/pull/34))

## [0.6.0] - 2026-10-05

### Added

- `opensearch.py` (`OpenSearchView`): OpenSearch vector (k-NN) indexes, in OpenSearch Service domains, Serverless
  collections, or any OpenSearch by URL. `overview()` lists every domain and collection with what it runs on, the
  memory its nodes have for vector graphs, its estimated monthly cost and what Serverless bills even when idle.
  `indexes("vectors-prod")` shows each index's vector fields (dimensions, engine, similarity), how many documents have
  a vector, and whether the graphs fit in the memory the nodes have. `index_info("vectors-prod/docs")` explains one
  index in plain English, with what a score means, what on-disk mode or fp16 would save, the fields you can filter on
  and the k-NN query to copy. `sample()` checks the vectors for zeros, repeats and odd lengths, and `search()` finds
  the documents nearest a question (embedded with a Bedrock model, or your own function), a vector, or an existing
  document (`like="doc-id"`), with `where=` filters. `use("vectors-prod/docs")` sets the index later commands use.
  No OpenSearch client library is needed: requests are signed with your AWS credentials, and only reads and searches
  are sent. With the package: `from aws_analyzer import OpenSearchView`. Guide:
  [OpenSearch vector indexes](https://utkarsh5026.github.io/aws-analyzer/opensearch.html).
  ([#32](https://github.com/utkarsh5026/aws-analyzer/pull/32))

## [0.5.0] - 2026-10-05

### Added

- `S3Navigator.list_rest()` lists the rest of a folder from your own code, one request per 1,000 entries, up to
  `list_limit` of them (10,000, set with `S3Navigator(list_limit=...)` or `x.nav.list_limit`); `more()` goes on from
  there. ([#30](https://github.com/utkarsh5026/aws-analyzer/pull/30))

### Changed

- `chat()` window: the Settings tab shows what's sent and little else. Each setting is one line: its name, its value
  (beside the name for numbers, lists and the slider), and what the value means; hover the name for what it does,
  what it takes and where it goes in the request, which used to be printed under every value. **Add a setting** is
  folded behind a **+ Add a setting** button, with the same one-click chips, search and Browse all inside, and ✕
  folds it away again. **Open this setup again** is folded at the bottom. The side uses smaller type throughout, and
  the Request JSON and Last response tabs do too. ([#29](https://github.com/utkarsh5026/aws-analyzer/pull/29))
- `S3Explorer` searches the whole folder, not only the first 1,000 entries S3 returns. A big folder shows its first
  page at once and lists the rest in the background, up to 10,000 entries, while you click, sort and search; each
  page updates the list, the counts, the type chips and your search, and the bar at the bottom says **Listing…**. So
  the 2,500th file is found by typing part of its name, and **Size** sorts the whole folder. Past 10,000 entries,
  **Load more from S3** lists the next 10,000 (`x.nav.list_limit` changes how many), and **Look up** asks S3 for a
  name you type the start of; `x.filter("name")` from code does that by itself, and the text view says how to list
  more. Opening a file by its path finds it however far down its folder it is.
  ([#30](https://github.com/utkarsh5026/aws-analyzer/pull/30))
- `S3Explorer`'s list shows 100 rows a page with « ‹ › » under it, which say which rows these are
  (`2,401–2,500 of 3,000`), in place of **Show more**, which added 100 rows a click and slowed the list down. Typing
  in the search box is quicker in big folders too: the list is sorted once, and each key only filters it.
  ([#30](https://github.com/utkarsh5026/aws-analyzer/pull/30))

## [0.4.0] - 2026-10-04

### Added

- `S3Explorer` finds files: type part of a name, or a file type such as `.csv`, in the search box over the list
  (`.csv .json` finds either, `.csv` also finds `.csv.gz` and `.jpg` finds `.jpeg`), or click one of the chips under
  it, one per file type in the folder with how many files have it. **Folders** and **Files** show only one kind, and
  stay on as you open other folders. **Include subfolders** lists everything below the folder, 10,000 files at a
  time, each under the folder it's in, so the search, the chips and the sort cover all of it: every Parquet file in a
  dataset's partitions, or the biggest files anywhere below. When nothing matches, the note under the list offers the
  fix (**Search the subfolders too**, **Show the 25 files**). `x.filter(".parquet", subfolders=True)` does the same
  from code, and in the text view. For your own code, `S3Navigator.below()` lists everything below a folder, and
  `parse_filter`, `filter_entries(kind=...)` and `count_types` do the matching and counting.
  ([#27](https://github.com/utkarsh5026/aws-analyzer/pull/27))
- `S3Explorer`: tick files to download them together. A checkbox shows when you point at a row (and on every row
  once something is ticked); the one in the header ticks everything listed, such as every `.csv` a search found. The
  bar under the list says how many are ticked and how big they are, and **⬇ Download selected** shows what goes in
  the zip, checks it's within the limits, and suggests a name from the folder and the count (`churn-12-files.zip`),
  which you can change. It never replaces a file already there. `x.picked` lists what's ticked.
  ([#27](https://github.com/utkarsh5026/aws-analyzer/pull/27))
- `S3View.download_zip()` and `S3Analyzer.download_zip()` / `plan_zip()` take a list of files and folders from one
  bucket too: `ui.download_zip(["s3://b/raw/a.csv", "s3://b/raw/2024/"])` zips them together, laid out as they are
  under the folder they share, after the same checks, and names the zip after that folder (`raw-2-items.zip`).
  ([#27](https://github.com/utkarsh5026/aws-analyzer/pull/27))
- `chat()` window, and `ask()` / `transcript()` in `BedrockChatView` and `BedrockKBView`: answers written in markdown
  are laid out, with headings, bullet and numbered lists, bold and italic, tables, code blocks and links, and each
  cited span still shaded and numbered. Nothing in an answer runs as HTML, and its links open only web pages and email
  addresses. In a terminal the markdown is printed as written, with code blocks and tables left unwrapped.
  ([#23](https://github.com/utkarsh5026/aws-analyzer/pull/23))
- `chat()` window: **Add a setting** searches every RetrieveAndGenerate field by its name, its path or what it does
  (`rerank`, `latency`, `encrypts`), lists the matches with what each one takes and does, and adds one with **+ Add**
  (Enter adds the best match). A misspelt name lists the closest ones, and **Browse all** lists every field by group.
  ([#23](https://github.com/utkarsh5026/aws-analyzer/pull/23))
- `chat()` window: the **Python** view of the request, and **Open this setup again**, are highlighted like code, and
  so is "The same call in Python" in `request()` and `last()`. The **JSON** view is in colour too.
  `python_call(params, region, width=)` breaks lines at `width`, counting each key.
  ([#23](https://github.com/utkarsh5026/aws-analyzer/pull/23))
- A guide to the S3 explorer, [S3 file explorer](https://utkarsh5026.github.io/aws-analyzer/s3_explorer.html):
  putting it next to a notebook, browsing, previewing, downloading a folder as a `.zip`, using it from code or
  without widgets, and the permissions it needs.
  ([#25](https://github.com/utkarsh5026/aws-analyzer/pull/25))

### Changed

- `S3Explorer` has a new look: drawn icons instead of arrow characters, the back, forward, up and refresh buttons
  grouped, softer rows, buttons and chips, the buttons above a report stay in view as it scrolls, and a spinner and
  the outline of a report while one loads. Long bucket names get the room the size column used to take.
  ([#27](https://github.com/utkarsh5026/aws-analyzer/pull/27))
- `S3Explorer`'s filter box is now the search box at the top of the list. `*.csv` there also finds `.csv.gz` files,
  and words separated by spaces must each be in the name (`churn train`), not the whole phrase.
  ([#27](https://github.com/utkarsh5026/aws-analyzer/pull/27))
- `S3View.preview()` (and the S3 explorer) shows a JSON file as a tree coloured like code instead of a wall of text.
  Click a line to fold or unfold an object, array or long string, and hover over a line for the Python that reaches
  it (`data['Records'][0]`). It starts with as much open as fits on a screen, with the first of a long list of
  records open as a sample. Short arrays sit on one line, and long ones (an embedding) wrap like words. A string that
  holds JSON (an SNS message, SageMaker hyperparameters) shows as the JSON inside it. Cards give the number of keys or
  items and how deep the file nests. A `.json` file bigger than the 512 KB preview window now shows its start as a
  tree (or a table of its first records) instead of raw text.
  ([#24](https://github.com/utkarsh5026/aws-analyzer/pull/24))
- Every report's title chip starts with an icon for its service (🪣 S3, 📊 DynamoDB, 📚 Bedrock KB, 💬 Bedrock chat,
  🧪 SageMaker), so in a notebook that mixes them you can tell at a glance where each report came from. `help()`
  gives each group of commands an icon too (💰 Cut cost, 🔎 Search and answer, 💻 This notebook, ...).
  ([#26](https://github.com/utkarsh5026/aws-analyzer/pull/26))
- `S3View`'s tables of keys (`ls`, `find`, `largest`, `duplicates`, `compare`, `versions`, `deleted`, `uploads`,
  ...) show each file's type as an icon in front of its key, the same icons the S3 explorer uses: 📊 tables,
  📕 PDFs, 🖼️ pictures, 🧠 models, 📁 folders. It's only drawn in the notebook: the cell still sorts and copies as
  the key, and text output is unchanged.
  ([#26](https://github.com/utkarsh5026/aws-analyzer/pull/26))
- `S3Explorer`: every button above the right pane has an icon, as ⬇ Download and 🔗 Link already did: 👁️ Preview,
  🏷️ Details, 📖 Read all, 📊 What's in here, 🛡️ Bucket settings and 🪣 Every bucket.
  ([#26](https://github.com/utkarsh5026/aws-analyzer/pull/26))
- `SageMakerView.running()` starts each row with an icon for what's billing (📓 notebook instance, 🧪 Studio app,
  🚀 endpoint, 🏋️ training job, ⚙️ processing job), and marks the notebook you're in with 📍 instead of
  "(this notebook)".
  ([#26](https://github.com/utkarsh5026/aws-analyzer/pull/26))
- `chat()`: the window's tabs are ⚙️ Settings, 🧾 Request JSON and 📨 Last response, each answer's cited passages
  sit under 📎 Sources, and your own questions get a 🧑 beside them, as the model's answers have their ✦.
  ([#26](https://github.com/utkarsh5026/aws-analyzer/pull/26))
- `chat()` window: a new look, with rounded corners throughout. The conversation reads like a chat (your questions on
  the right, each answer as a card with the model's name over its time and cost, sources as numbered rows), the box
  you type in sits in one rounded bar with **Send**, each setting is a card, and the tabs and view buttons are
  segmented controls. It follows JupyterLab's light and dark themes. The request's **Text** view is now called
  **JSON**.
  ([#23](https://github.com/utkarsh5026/aws-analyzer/pull/23))

### Fixed

- Text output (outside Jupyter, or `mode="text"`) keeps its tables' columns lined up when a cell holds an emoji or
  wide characters such as Chinese or Japanese text, in every analyzer. They used to push the rest of their row one
  column right per character.
  ([#26](https://github.com/utkarsh5026/aws-analyzer/pull/26))
- `chat()` window, **Request JSON**: with **Edit JSON** open, changing a setting in the Settings tab (or from another
  cell) and then pressing **Apply** silently undid that change. Now an editor you haven't touched takes the new
  request, and one you have keeps your edits and says what Apply would undo, with **Start over** to load the request
  as it is now.
  ([#23](https://github.com/utkarsh5026/aws-analyzer/pull/23))
- `chat()` window, **Request JSON**: while **Edit JSON** was open, **Tree**, **Text** and **Python** did nothing when
  clicked. They now wait, greyed out, until you Apply or Cancel.
  ([#23](https://github.com/utkarsh5026/aws-analyzer/pull/23))
- `chat()` window: the three tabs shared one scroll position, so after scrolling down the settings, **Request JSON**
  opened scrolled past its buttons. Each tab now scrolls on its own.
  ([#23](https://github.com/utkarsh5026/aws-analyzer/pull/23))
- `chat()` window: the JSON text and Python views wrapped long lines in the middle of a word; they now scroll sideways,
  and the Python breaks its lines to fit the tab.
  ([#23](https://github.com/utkarsh5026/aws-analyzer/pull/23))

## [0.3.0] - 2026-10-04

### Added

- `S3View` tables: click a column's header to sort by it (largest, newest or A to Z first, again for the other way, a
  third time for the original order), pick a value in a column's **Filter** to see only those rows (a storage class,
  a region, a bucket), and untick columns under **Columns** to hide the ones you don't need. It's plain HTML and CSS,
  so it still works after the notebook is saved and reopened.
  ([#21](https://github.com/utkarsh5026/aws-analyzer/pull/21))

### Changed

- `S3View`: long keys in tables keep the file name in view. The folder is dimmed and shortened from the left, and the
  whole key shows when you hover over it; in text mode the start of the folder goes, never the file name.
  ([#21](https://github.com/utkarsh5026/aws-analyzer/pull/21))
- `S3View` findings lead with a bold headline, with why it matters and what to do underneath as points, and amounts
  of money stand out. Notes start with their point in bold.
  ([#21](https://github.com/utkarsh5026/aws-analyzer/pull/21))

## [0.2.0] - 2026-10-04

### Added

- `S3Explorer`: **Read all** on a PDF shows its pages as they look, 20 at a time, with buttons under the report for
  the pages before and after, and each page's text folded underneath.
  ([#18](https://github.com/utkarsh5026/aws-analyzer/pull/18))
- A click on a drawn PDF page shows it as big as the notebook, with **‹** **›** to step through the pages and **✕**
  to go back: in `S3Explorer`, and in `S3View.preview()` and `document()`. It's plain HTML and CSS, so it still
  works after the notebook is saved and reopened. ([#18](https://github.com/utkarsh5026/aws-analyzer/pull/18))
- `S3Explorer`: **⬇ Download .zip** saves a folder as one `.zip` next to the notebook, after the same disk-space and
  read-access checks as `S3View.download_zip()`, up to 100 MB and 10,000 files. The **⚙** settings panel changes
  those limits and the folder the zips go to, and so does `S3Explorer(zip_max_size="2GB")`.
  ([#18](https://github.com/utkarsh5026/aws-analyzer/pull/18))

### Changed

- `S3Explorer`: clicking through files no longer waits for each one to load. In a notebook, previews load in the
  background, the file you clicked is highlighted at once, and files you clicked past are skipped.
  ([#18](https://github.com/utkarsh5026/aws-analyzer/pull/18))

## [0.1.0] - 2026-10-04

The first release on PyPI: `pip install aws-analyzer` (or `"aws-analyzer[all]"` for pandas, the file readers and the
notebook extras), then `from aws_analyzer import S3View`. Each analyzer still works on its own, as one file next to a
notebook with only boto3.

### Added

- **Amazon S3** (`s3.py`, `S3View`): every bucket's size, estimated monthly cost and security settings (`overview`,
  `bucket_info`, and `policy` in plain English); folders added up and searched (`ls`, `tree`, `summary`, `find`,
  `largest`, `compare`); savings from `duplicates`, lifecycle rules (`what_if`) and unfinished `uploads`;
  `versions`, `history` and `deleted` files with the call that restores them; and a look inside files without
  downloading them (`preview`, `document`, `file_details`): tables, archives, notebooks, images, PDFs, Word and
  PowerPoint. `download`, `download_zip` and `link` get a copy.
- **S3 explorer** (`s3_explorer.py`, `S3Explorer`): click through buckets and folders in the notebook, with a file's
  preview and details on the right.
- **Amazon DynamoDB** (`dynamodb.py`, `DynamoDBView`): `tables` and `table_info`, with the cost, CloudWatch usage
  and the `query(...)` call for each index; items as plain tables with `sample`, `scan`, `query`, `get`, PartiQL
  `sql` and `more`; and what the items hold with `schema`, `value_counts`, `largest` and `count`.
- **Amazon Bedrock Knowledge Bases** (`bedrock_kb.py`, `BedrockKBView`): every knowledge base and its settings in
  plain English (`kbs`, `kb_info`), sync health (`syncs`, `documents`, `unsynced`), `search` with highlighted
  passages, `ask` and `follow_up` with each claim linked to its source, and retrieval measured with `compare` and
  `evaluate`.
- **Bedrock knowledge base chat** (`bedrock_chat.py`, `chat()`): a chat window on a knowledge base with every
  RetrieveAndGenerate setting in reach, the request as JSON you can edit, and a `transcript()` that stays in the
  saved notebook.
- **Amazon SageMaker** (`sagemaker_env.py`, `SageMakerView`): the notebook you're in (`instance`: type, cost so far,
  CPU, memory and GPU use, idle shutdown), what fills its `disk` and what's safe to clear, and everything `running`
  and billing in the region.
- Every report starts with the numbers that matter, explains its findings in plain English with the command to run
  next, and shows a short note instead of a traceback. Nothing writes to AWS.

[Unreleased]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.92.0...HEAD
[0.92.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.91.0...v0.92.0
[0.91.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.90.0...v0.91.0
[0.90.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.89.0...v0.90.0
[0.89.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.88.0...v0.89.0
[0.88.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.87.0...v0.88.0
[0.87.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.86.0...v0.87.0
[0.86.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.85.0...v0.86.0
[0.85.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.84.0...v0.85.0
[0.84.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.83.0...v0.84.0
[0.83.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.82.0...v0.83.0
[0.82.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.81.0...v0.82.0
[0.81.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.80.0...v0.81.0
[0.80.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.79.0...v0.80.0
[0.79.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.78.0...v0.79.0
[0.78.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.77.0...v0.78.0
[0.77.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.76.0...v0.77.0
[0.76.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.75.0...v0.76.0
[0.75.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.74.0...v0.75.0
[0.74.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.73.0...v0.74.0
[0.73.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.72.0...v0.73.0
[0.72.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.71.0...v0.72.0
[0.71.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.70.0...v0.71.0
[0.70.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.69.0...v0.70.0
[0.69.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.68.0...v0.69.0
[0.68.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.67.1...v0.68.0
[0.67.1]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.67.0...v0.67.1
[0.67.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.66.0...v0.67.0
[0.66.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.65.0...v0.66.0
[0.65.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.64.0...v0.65.0
[0.64.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.63.0...v0.64.0
[0.63.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.62.0...v0.63.0
[0.62.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.61.0...v0.62.0
[0.61.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.60.0...v0.61.0
[0.60.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.59.0...v0.60.0
[0.59.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.58.0...v0.59.0
[0.58.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.57.0...v0.58.0
[0.57.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.56.0...v0.57.0
[0.56.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.55.0...v0.56.0
[0.55.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.54.0...v0.55.0
[0.54.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.53.0...v0.54.0
[0.53.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.52.0...v0.53.0
[0.52.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.51.0...v0.52.0
[0.51.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.50.0...v0.51.0
[0.50.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.49.0...v0.50.0
[0.49.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.48.0...v0.49.0
[0.48.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.47.0...v0.48.0
[0.47.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.46.0...v0.47.0
[0.46.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.45.0...v0.46.0
[0.45.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.44.0...v0.45.0
[0.44.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.43.0...v0.44.0
[0.43.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.42.0...v0.43.0
[0.42.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.41.0...v0.42.0
[0.41.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.40.0...v0.41.0
[0.40.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.39.0...v0.40.0
[0.39.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.38.0...v0.39.0
[0.38.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.37.0...v0.38.0
[0.37.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.36.0...v0.37.0
[0.36.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.35.0...v0.36.0
[0.35.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.34.0...v0.35.0
[0.34.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.33.0...v0.34.0
[0.33.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.32.0...v0.33.0
[0.32.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.31.0...v0.32.0
[0.31.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.30.0...v0.31.0
[0.30.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.29.0...v0.30.0
[0.29.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.27.0...v0.28.0
[0.27.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.26.0...v0.27.0
[0.26.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.16.1...v0.17.0
[0.16.1]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/utkarsh5026/aws-analyzer/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/utkarsh5026/aws-analyzer/releases/tag/v0.1.0
