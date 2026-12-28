---
title: Ask in Plain English (Agent) Guide
description: "How to ask questions about your AWS account in plain English from a SageMaker notebook with aws-analyzer's agent: an agent (a model you pick, on Amazon Bedrock, OpenAI, Azure OpenAI or any LangChain provider, run by LangChain's deepagents) answers questions like which Lambda failed last night, or whether last night's uploads to a bucket were processed, from read-only tools, says what it checked, and stays within a budget per question."
---

<p class="eyebrow"><img class="aws-icon" src="images/aws/lambda.svg" alt="" width="32" height="32"> Ask in plain English <code>agent/</code></p>

# Ask your AWS account a question, and get an answer you can check

Ask "Which Lambda failed last night?" in a notebook cell and get the answer: which functions, how often, why, and the run that shows it. Every answer says what it checked, what it couldn't read and what it cost.
{ .lede }

<ul class="pills">
  <li>Read-only: a guard refuses anything else</li>
  <li>Says what it checked</li>
  <li>A budget per question</li>
  <li>Follow-up questions</li>
  <li>Remembers your account, if you let it</li>
  <li>Saved chats, with titles</li>
  <li>Lambda and S3, joined, and knowledge bases</li>
  <li>Any model: Bedrock, OpenAI, Azure, ...</li>
</ul>

It covers AWS Lambda, Amazon S3 and Amazon Bedrock Knowledge Bases. The model is yours to pick (one on Amazon Bedrock keeps everything in AWS), run by LangChain's [deepagents](https://pypi.org/project/deepagents/). The examples use acme's `orders-etl` from the [Lambda guide](lambda_functions.md), which loads each day's orders from the files that arrive in the `acme-raw` bucket.
{ .muted }

![The agent's chat window in a notebook, animated: it starts on the greeting and the questions to start from; the pointer types Which Lambda failed in the last 24 hours, and why? and presses Enter; the agent writes a three-step plan under the question and ticks it off as it calls function_health and function_errors, each call shown with the services it reads; then it answers: orders-etl failed 66 of its 2,226 calls, from a KeyError on customer_id, timeouts and an AccessDeniedException; last the pointer opens the folded steps and the first tool call: the AWS operations it read, the window it covered and the calls to look closer](images/agent-chat-tour-light.webp#only-light){ width="984" height="726" loading=lazy }
![The agent's chat window in a notebook, animated: it starts on the greeting and the questions to start from; the pointer types Which Lambda failed in the last 24 hours, and why? and presses Enter; the agent writes a three-step plan under the question and ticks it off as it calls function_health and function_errors, each call shown with the services it reads; then it answers: orders-etl failed 66 of its 2,226 calls, from a KeyError on customer_id, timeouts and an AccessDeniedException; last the pointer opens the folded steps and the first tool call: the AWS operations it read, the window it covered and the calls to look closer](images/agent-chat-tour-dark.webp#only-dark){ width="984" height="726" loading=lazy }
/// caption
**`agent.chat()`**: ask a question and watch the agent plan, call its read-only tools and answer, then open the steps behind the answer.
///

## Set up in SageMaker { #setup }

<div class="steps" markdown>

1. **Install it** in a notebook cell. It needs Python 3.11 or newer, and brings the agent's packages with it.

    ```bash
    %pip install aws-analyzer
    ```

    Add `sandbox`, `"aws-analyzer[sandbox]"`, for its [Python sandbox](#run-python).

2. **Pick the model it answers with.** On SageMaker the simplest is a model on Amazon Bedrock: it uses the notebook's IAM role, needs no key, and nothing leaves AWS.

    ```python
    from aws_analyzer import AgentView, set_timezone

    set_timezone("Asia/Kolkata")   # so "last night" and "today" mean your night and your day
    agent = AgentView(provider="bedrock")                    # Claude Haiku 4.5; model="sonnet" for another
    # agent = AgentView(model="openai:gpt-4.1")              # OpenAI, with OPENAI_API_KEY set
    # agent = AgentView()                                    # Azure OpenAI, from AZURE_OPENAI_ENDPOINT, _API_KEY, _DEPLOYMENT
    # agent = AgentView(model="anthropic:claude-sonnet-4-5") # any provider LangChain supports
    agent.help()
    ```

    It reads AWS with the notebook's IAM execution role and region, like every other view, and `agent.tools()` shows which model it picked.

    Not sure what a provider needs? `AgentView().setup()` lists every provider with whether it's ready in this notebook, and `setup("azure")` (or `"openai"`, `"anthropic"`, `"ollama"`, ...) gives the cells to copy: the install line, a settings cell that asks for the key with `getpass` so it's never saved in the notebook, and the call that starts the agent.

    ```python
    AgentView().setup("azure")
    ```

3. **Let it remember your account** (optional). With `memory=True` it keeps notes like "orders-etl runs in eu-west-1" between conversations, so it doesn't look them up again. [Notes it keeps](#memory) says what it notes and how to clear it.

    ```python
    agent = AgentView(provider="bedrock", memory=True)                   # notes in ~/.cache/aws-analyzer/agent/
    # agent = AgentView(provider="bedrock", memory="~/SageMaker/agent-memory.sqlite")   # kept when a notebook instance stops
    ```

</div>

??? more "Every model it can use, and time zones"

    | Model | How | Needs |
    |---|---|---|
    | Amazon Bedrock | `AgentView(provider="bedrock")`, Claude Haiku 4.5; `model=` takes a short name (`"sonnet"`, `"nova-pro"`), a model ID or an inference profile, and finds a short name's ID in the region's model list | `bedrock:InvokeModel` on the model; its cost uses Bedrock's list prices |
    | OpenAI | `AgentView(model="openai:gpt-4.1")` (gpt-4.1 is the default); `endpoint=` for any server that speaks OpenAI's API: LiteLLM, vLLM, OpenRouter | `OPENAI_API_KEY`, or `api_key=` |
    | Azure OpenAI | `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY` and `AZURE_OPENAI_DEPLOYMENT` in the environment, or `AgentView(endpoint=..., deployment=..., api_key=...)`; `azure_ad_token_provider=` (from `azure.identity.get_bearer_token_provider`) for Microsoft Entra ID; the API version is `2024-10-21` unless `OPENAI_API_VERSION` or `api_version=` says otherwise | A deployment of a model that supports tool calling |
    | Any LangChain provider | `model="anthropic:claude-sonnet-4-5"`, `"google_genai:gemini-2.5-pro"`, `"ollama:llama3.1"`, ...; or `chat_model=` with a LangChain chat model of your own | Its LangChain package (Anthropic's and Google's come with the extra) and its key |

    Without `provider=`, the agent works it out from the model's name and the environment: `AWS_ANALYZER_AGENT_MODEL` first (`os.environ["AWS_ANALYZER_AGENT_MODEL"] = "bedrock:sonnet"`, good for a lifecycle configuration), then the Azure settings, then `OPENAI_API_KEY`.

    [`set_timezone()`](notebook.md#timezone) is the package's own: every report then shows its times in your zone too, and the agent's table of what it checked does. `AgentView(timezone="Europe/London")` gives the agent a zone of its own instead. Without either, the agent works in UTC and says so.

    ```python
    agent = AgentView(timezone="kolkata")   # a tz database name, its city, or an offset like "+05:30"
    ```

    The agent's packages (deepagents, langchain-openai, langchain-aws, langgraph-checkpoint-sqlite and mcp) come with aws-analyzer.

!!! tip "Worth knowing"

    **What leaves AWS.** Your question and what the tools return (function and bucket names, settings, counts, file names, error messages and log lines, and the lines of a function's code it reads to explain an error, with anything that looks like a key or password hidden) are sent to the model's provider. With a model on Amazon Bedrock it stays in your AWS account; anywhere else, use a provider your organisation allows for that data. Environment variable values and secrets files packed with a function (`.env`, keys) are never read, and what's inside your S3 files isn't either unless you turn on [`read_files=True`](#read-files). With [`memory=True`](#memory), the agent's notes about your account go too, at the start of each conversation; they stay on this machine otherwise.

## Start here { #tour }

Ask the way you'd ask a colleague. Every answer says what it checked, so you know how far to trust it.
{ .gist }

```python
agent.chat()                                                   # a chat window: ask, and watch it work
agent.ask("Which Lambda failed last night?")                   # or ask in a cell, and get a report
agent.ask("Why did orders-etl fail?")                          # a follow-up: it remembers the conversation
agent.ask("Show me one of those runs")                         # ...and again
agent.ask("Were last night's uploads to acme-raw processed?", new=True)   # S3 and Lambda together
agent.ask("Which buckets are public, and what do they cost?", new=True)
agent.ask("Which functions run close to their timeout this week?", new=True)   # a new conversation
agent.ask("Is churn-endpoint slower than usual?", new=True)    # against the same hour yesterday and last week
agent.tools()                                                  # what it can call, its model and its budget
agent.transcript()                                             # every question and answer so far, with their cost
agent.memory()                                                 # with memory=True: what it remembers between conversations
agent.chats()                                                  # with chats=True: your saved chats; open_chat(1) carries one on
agent.runbooks()                                               # the step-by-step guides it follows when a question matches
agent.ask("/why-failing orders-etl")                           # a ready-made command: type / in the window for all of them
```

With a Python sandbox (`AgentView(python="local")`, [below](#run-python)), it can also read your files and answer with charts: `agent.ask("Chart the orders in s3://acme-raw/sales/ by month")`, then `agent.save_charts()` for the pictures.

Each answer comes with **What it checked**: a line per tool call with the window and regions it covered and what it found. Then what it couldn't read, its cost, and the `LambdaView` and `S3View` commands that show the same as a full report.

## The chat window { #chat }

`agent.chat()` opens a conversation with the agent in the notebook, drawn like a terminal, and shows every call it makes while it works.
{ .gist }

```python
agent = AgentView(provider="bedrock")
agent.chat()
```

Type a question and press Enter, or click one of the questions to start from.

![The agent's chat window, empty, in a monospace font: a header with aws-agent, claude-haiku-4-5 @ bedrock, ten small service badges (Lambda's orange λ, CloudWatch Logs' pink lines, CloudWatch's pink chart, S3's green bucket, Bedrock's teal spark, then Step Functions, API Gateway, SageMaker, DynamoDB and OpenSearch), a green read-only, and the chats, memory, mcp, ⚙ model and new chat buttons; then a short line on what the agent does, a legend of those badges by name, and under # try seven questions, each with the badges of the services it reads, the last two Which workflow failed, and which Lambda broke it? and Why is my API returning 5xx errors?; at the bottom a › prompt to type in, a send button, and a line saying enter sends, stop ends a question with what it found, and it's read-only](images/agent-chat-start-light.webp#only-light){ width="984" height="760" loading=lazy }
![The agent's chat window, empty, in a monospace font: a header with aws-agent, claude-haiku-4-5 @ bedrock, ten small service badges (Lambda's orange λ, CloudWatch Logs' pink lines, CloudWatch's pink chart, S3's green bucket, Bedrock's teal spark, then Step Functions, API Gateway, SageMaker, DynamoDB and OpenSearch), a green read-only, and the chats, memory, mcp, ⚙ model and new chat buttons; then a short line on what the agent does, a legend of those badges by name, and under # try seven questions, each with the badges of the services it reads, the last two Which workflow failed, and which Lambda broke it? and Why is my API returning 5xx errors?; at the bottom a › prompt to type in, a send button, and a line saying enter sends, stop ends a question with what it found, and it's read-only](images/agent-chat-start-dark.webp#only-dark){ width="984" height="760" loading=lazy }
/// caption
**Start here**: the badges show which AWS services the agent reads; every question to start from shows the ones it needs.
///

### Pick the model in the window { #chat-model }

**⚙ model** in the window's head opens its model settings: pick a provider, type or pick a model, and press **use this model**.
{ .gist }

The list holds Amazon Bedrock, OpenAI, Azure OpenAI, Anthropic, Google Gemini and Ollama, then every other provider LangChain knows. With Bedrock picked, the model box suggests the models your region offers. The panel asks only for what that provider takes: a base URL or Azure endpoint, an API key, Azure's API version. Under them it says where your questions would go and how the tokens are priced.

![The chat window with its model settings open under the header, where the ⚙ model button is highlighted: provider, a list showing Amazon Bedrock; model, a box holding claude-haiku-4-5; save as, an empty box offering Haiku Hummingbird, with three names to click under it: Haiku Hummingbird, Happy Haiku and Little Petal; then → what the agent sends goes to Amazon Bedrock in your own AWS account (claude-haiku-4-5), so it stays in AWS, and $ priced at Amazon Bedrock's list prices, $1.10 in and $5.50 out per 1M tokens, and 🔑 using it saves it in ~/.cache/aws-analyzer/agent/model.json, so the next agent you start answers with it; then the use this model and close buttons, above the empty conversation's greeting and questions to start from](images/agent-chat-model-light.webp#only-light){ width="984" height="1037" loading=lazy }
![The chat window with its model settings open under the header, where the ⚙ model button is highlighted: provider, a list showing Amazon Bedrock; model, a box holding claude-haiku-4-5; save as, an empty box offering Haiku Hummingbird, with three names to click under it: Haiku Hummingbird, Happy Haiku and Little Petal; then → what the agent sends goes to Amazon Bedrock in your own AWS account (claude-haiku-4-5), so it stays in AWS, and $ priced at Amazon Bedrock's list prices, $1.10 in and $5.50 out per 1M tokens, and 🔑 using it saves it in ~/.cache/aws-analyzer/agent/model.json, so the next agent you start answers with it; then the use this model and close buttons, above the empty conversation's greeting and questions to start from](images/agent-chat-model-dark.webp#only-dark){ width="984" height="1037" loading=lazy }
/// caption
**⚙ model**: pick the provider and model; the panel asks only for what that provider takes, and says where your questions go.
///

!!! tip "Worth knowing"
    Leave the key empty to use the provider's environment variable (`OPENAI_API_KEY`, ...). The model you use, and a key you type, are saved in `~/.cache/aws-analyzer/agent/model.json` (readable by you only, and never shown again), so the next `AgentView()` answers with it without asking. Each saved model has a name: type your own under **save as**, or click one of the names made from the model's words (`claude-haiku-4-5` offers *Haiku Hummingbird*, *Happy Haiku*, *Little Petal*). **saved** at the top of the panel switches back to one, key and all. `AgentView(remember_model=False)` neither reads nor saves them. Switching starts a new conversation: the one above stays on screen. If the model can't be made (a key or package missing), the panel says why and the agent keeps the one it had. From a cell, `agent.use_model("openai", "gpt-4.1")` does the same.

??? more "Saved models from a cell"
    ```python
    agent.use_model("openai", "gpt-4.1", api_key=key, name="work gpt")   # switch, and save it under a name
    agent.saved_models()                     # every saved model: provider, model, key kept or not, last used
    agent.use_saved_model("work gpt")        # switch back to one, any case
    agent.model_names()                      # names made from its words: 'GPT Gecko', 'Gentle GPT', 'Chatterbox'
    agent.rename_model("GPT Gecko", "Hazel") # a name of your own
    agent.forget_model("Hazel")              # forget one and its key; forget_model() forgets every one
    ```

    Using the same model again keeps its name, so a key you type later replaces the old one under that name.

??? more "How the saved model is picked"
    A model named in the call (`AgentView(model=...)`, `provider=`, `api_key=`, ...) always wins, and is saved once it answers. With none named, `AWS_ANALYZER_AGENT_MODEL` comes next, then the saved model used last, then the rest of the environment (`AZURE_OPENAI_*`, `OPENAI_API_KEY`). A key read from the environment isn't saved, and neither is a `chat_model=` or Azure token provider passed in. `AWS_ANALYZER_MODEL_FILE` (or `remember_model="path"`) keeps it elsewhere, or `off` turns it off: on a SageMaker notebook instance only `~/SageMaker` survives a stop, so `AWS_ANALYZER_MODEL_FILE=~/SageMaker/.agent-model.json` keeps it there.

### Every call, with the services it reads { #chat-calls }

Each tool call shows as the code it is, with a badge for every AWS service it reads, so you can tell at a glance where the data came from:

<div class="grid cards" markdown>

- **λ orange: AWS Lambda.** The functions, their settings and code.
- **≡ pink: CloudWatch Logs.** The log lines, run by run.
- **↗ pink: CloudWatch.** The numbers: calls, errors, run times.
- **Bucket, green: Amazon S3.** Buckets, folders and files.

</div>

Before each set of calls the agent says what it's about to check and why (`●`), the way a coding assistant does, and when a result changes its plan it says what it found and where it's going next. Point at a badge to see the service's full name. A comment beside the call says what it does in plain English, and the line under it (`⎿`) says what it found.

![The chat window while the agent works: on the right, the question Which Lambda failed in the last 24 hours, and why?, marked with a person emoji; under it its plan, Plan · 2 of 3 done, two steps ticked and Say what to fix first under way; ● I'll check every function's failures over the last 24 hours first; then the Lambda, Logs and CloudWatch badges before function_health() # checked every function's health, ✓ 0.2s, and under it 2 of 5 functions had failed calls: orders-etl (35), report-api (10); ● orders-etl failed the most, let me read its logs; the same badges before function_errors('orders-etl') # read orders-etl's errors, with 13 errors, 3 causes: KeyError ×8, Timeout ×3, ClientError ×2; ✻ Thinking… with the time so far, 2 tool calls, 1 queued, and stop ends it with what it found; under it a follow-up typed meanwhile, How do I fix the KeyError in orders-etl?, dimmed in a dashed box marked queued, with a ✕ beside it; the send button reads stop, and the line under the box says the question is asked once this answer is done](images/agent-chat-working-light.webp#only-light){ width="984" height="760" loading=lazy }
![The chat window while the agent works: on the right, the question Which Lambda failed in the last 24 hours, and why?, marked with a person emoji; under it its plan, Plan · 2 of 3 done, two steps ticked and Say what to fix first under way; ● I'll check every function's failures over the last 24 hours first; then the Lambda, Logs and CloudWatch badges before function_health() # checked every function's health, ✓ 0.2s, and under it 2 of 5 functions had failed calls: orders-etl (35), report-api (10); ● orders-etl failed the most, let me read its logs; the same badges before function_errors('orders-etl') # read orders-etl's errors, with 13 errors, 3 causes: KeyError ×8, Timeout ×3, ClientError ×2; ✻ Thinking… with the time so far, 2 tool calls, 1 queued, and stop ends it with what it found; under it a follow-up typed meanwhile, How do I fix the KeyError in orders-etl?, dimmed in a dashed box marked queued, with a ✕ beside it; the send button reads stop, and the line under the box says the question is asked once this answer is done](images/agent-chat-working-dark.webp#only-dark){ width="984" height="760" loading=lazy }
/// caption
**While it works**: its plan, ticking off, what the model says before it acts (`●`), each call with its services and what it found, a question you typed meanwhile waiting its turn, and **stop** to end it with what it found so far.
///

Once it has answered, the plan stays as it left it, the steps fold into one line (how many calls, how long, and the services they read) and the answer leads. Under it: anything you should know about how it was reached, who answered, what it took and cost, and **details** with every call, the AWS reads and how the cost was worked out.

![The same conversation once the agent has answered: its plan, Plan · 3 of 3 done, every step ticked; a folded line 2 tool calls · 14s with the lambda, logs and cloudwatch badges named, then the answer behind a blue rule, marked with a robot emoji: orders-etl failed 66 of its 2,226 calls in the last 24 hours, with three causes, a KeyError on customer_id in etl.py line 22, timeouts at the 60 s limit, and AccessDeniedException on dynamodb:PutItem; report-api's errors and throttles; the call to look closer; then claude-haiku-4-5 · 2 tool calls · 14s · $0.03 (est.) and a details link](images/agent-chat-light.webp#only-light){ width="984" height="760" loading=lazy }
![The same conversation once the agent has answered: its plan, Plan · 3 of 3 done, every step ticked; a folded line 2 tool calls · 14s with the lambda, logs and cloudwatch badges named, then the answer behind a blue rule, marked with a robot emoji: orders-etl failed 66 of its 2,226 calls in the last 24 hours, with three causes, a KeyError on customer_id in etl.py line 22, timeouts at the 60 s limit, and AccessDeniedException on dynamodb:PutItem; report-api's errors and throttles; the call to look closer; then claude-haiku-4-5 · 2 tool calls · 14s · $0.03 (est.) and a details link](images/agent-chat-dark.webp#only-dark){ width="984" height="760" loading=lazy }
/// caption
**The answer first**, with its plan as it left it and the steps folded above it into one line that names the services they read.
///

### The data behind each step { #chat-data }

Click the folded line to see the steps again, and click a call to see what's behind it: the AWS operations it used, the time window and regions it covered, the `LambdaView` or `S3View` calls that show the same as a full report, and **the data the model read**, the exact result the tool handed it, as JSON you can fold.

![The steps unfolded in the dark theme, with function_health() opened: reads, lambda:ListFunctions, lambda:ListEventSourceMappings, lambda:GetAccountSettings, logs:DescribeLogGroups, cloudwatch:GetMetricData; covered, the 24 hours and us-east-1; next, LambdaView().errors(...) for orders-etl and report-api; and data the model read · 1.2 KB opened as a JSON tree with the window, regions, functions_checked: 5 and the failed functions, orders-etl with 2,226 calls and 66 errors](images/agent-chat-details-light.webp#only-light){ width="984" height="760" loading=lazy }
![The steps unfolded in the dark theme, with function_health() opened: reads, lambda:ListFunctions, lambda:ListEventSourceMappings, lambda:GetAccountSettings, logs:DescribeLogGroups, cloudwatch:GetMetricData; covered, the 24 hours and us-east-1; next, LambdaView().errors(...) for orders-etl and report-api; and data the model read · 1.2 KB opened as a JSON tree with the window, regions, functions_checked: 5 and the failed functions, orders-etl with 2,226 calls and 66 errors](images/agent-chat-details-dark.webp#only-dark){ width="984" height="760" loading=lazy }
/// caption
**Check its work**: each call opens to the operations it used, what it covered and the exact data the model read.
///

- **Follow-ups** continue the conversation. **new chat** starts over (`agent.transcript()` still has every question). With [`chats=True`](#chats), **🗂 chats** lists your saved chats: a click opens one to carry it on.
- **stop** (the send button, while it works) ends the question: the agent finishes the step it's on and answers with what it found.
- **Ask the next question while it works**: press Enter and it waits under the conversation, marked *queued*, and is asked as a follow-up once the answer before it is done. Questions you queue are asked in order; **✕** drops one, and **stop** ends the current answer so the next one starts sooner.
- Questions asked with `agent.ask()` in other cells show up in the window too.

??? more "How it works"

    The question runs on a worker thread, so the window keeps answering clicks while the agent works. The agent hands each step to the window as it happens (`AgentAnalyzer.ask(on_step=...)`, below), and the window draws it. Each step comes whole: the model's reply isn't streamed word by word, which on Amazon Bedrock would need another permission (`bedrock:InvokeModelWithResponseStream`). The window lives in the kernel, so reopening the notebook loses it: `agent.transcript()` shows the conversation as a report that stays. `agent.chat(height=800)` sets the conversation's height (pixels, or CSS such as `'70vh'`); it fills the browser window otherwise.

### Its plan, ticked off as it works { #chat-plan }

For a question that takes three or more calls, the agent first writes a short plan, and it shows under your question as a checklist: `○` still to do, `▸` under way, `✓` done.
{ .gist }

![The chat window while the agent works on Which Lambda failed in the last 24 hours, and why?: under the question, a box headed Plan · 2 of 3 done, with Check every function's failures in the last 24 hours and Read the logs of the ones that failed ticked in green, and Say what to fix first marked under way with a blue arrow; below it the model's words, the two tool calls it made, function_health() and function_errors('orders-etl'), each with what it found, and ✻ Thinking… with stop ends it with what it found](images/agent-chat-plan-light.webp#only-light){ width="984" height="760" loading=lazy }
![The chat window while the agent works on Which Lambda failed in the last 24 hours, and why?: under the question, a box headed Plan · 2 of 3 done, with Check every function's failures in the last 24 hours and Read the logs of the ones that failed ticked in green, and Say what to fix first marked under way with a blue arrow; below it the model's words, the two tool calls it made, function_health() and function_errors('orders-etl'), each with what it found, and ✻ Thinking… with stop ends it with what it found](images/agent-chat-plan-dark.webp#only-dark){ width="984" height="760" loading=lazy }
/// caption
**Its plan**: two steps ticked off, the third under way, and the calls that did the first two under it.
///

A plan reads like "check every function's health → read orders-etl's errors → read the code where it fails". It ticks off in place as the agent works, and it changes when a result does: a step added or dropped. Once the question is answered, the plan stays above the folded steps as the agent left it. A step it didn't mark done shows under the answer as a finding, so you can check the answer covers it. A question one or two calls answer gets no plan. The report from `ask()` shows the same checklist above the table of what it checked.

??? more "How it works, and turning it off"

    The plan is LangChain's `TodoListMiddleware`, which deepagents doesn't add by itself: it gives the model a `write_todos` tool, with short instructions written for this agent. Writing a plan reads nothing from AWS, so it isn't counted against the budget's tool calls or listed among them. Its instructions are sent with every model call; `AgentView(plan=False)` leaves them out to save those tokens. `answer.plan` holds the steps (`PlanStep`: `.text`, `.status`).

### Ask from an explorer: ✦ Ask { #ask-drawer }

Give an explorer the agent, and **✦ Ask** at the end of its tab bar opens the chat beside the tabs, asking about what the window shows.
{ .gist }

```python
agent = AgentView(provider="bedrock")
x = LambdaView().explore("orders-etl", tab="errors", assistant=agent)   # or x.attach(agent) later
from aws_analyzer import set_assistant
set_assistant(agent)                                                   # ✦ Ask in every explorer opened after
```

- **Looking at**, under the drawer's head, is what the window shows as chips: the function, the tab, its time range, the run or file you opened. It follows as you click. Untick **use it** to ask about your whole account instead.
- An empty drawer offers two or three questions for what's open: on an Errors tab "Why does orders-etl fail, and what should I change?", on a failed run "Why did this run fail, and what should I change?", on a file that failed to index "Why does scanned.pdf show as Failed, and how do I fix it?". They're picked by rules, so they cost nothing until you click one.
- Each question shows what it was asked about under it, and runs like any other: its plan, its tool calls as they happen, stop, and the read-only guard.
- Under each answer, a button for each place it points at in the window: **Run 8f5ce35b in the Logs tab ›**, **orders-etl's Errors tab ›**, **orders-2.CSV in the explorer ›**, **faq.md in the Files tab ›**. A click moves the window there, so you see the evidence the answer is about.
- The drawer shares the conversation with `agent.chat()`'s window and `agent.ask()`: an answer in one shows in the others, and the agent answers one question at a time.

The Lambda, Step Functions and knowledge base explorers put it beside their tabs (on a failed execution: **Execution ord-0b17 in the Executions tab ›**), and so does the knowledge base chat (`chat(..., assistant=agent)`), in its side tabs' place, about the question just asked and the files its answer cited. The S3 explorer has **✦ Ask** at the end of its top bar, and its drawer takes the list's place, so the file you open from an answer shows beside it: `S3Explorer("s3://acme-raw/incoming/", assistant=agent)`. In a cell, `agent.ask("Why does this fail?", focus=x)` asks the same way.

**Search the logs in plain English.** With an agent, the Lambda explorer's Logs tab gets **✦** beside its search box. Switch it on, describe the runs ("slow runs yesterday afternoon that started cold") and press Enter: the agent writes the query the box reads (`duration > 5s and cold`, and the time range when your words name one) with one model call and no tools. It shows under the box with how it read your words, the window checks it can read it, and **Use it** puts it in the box.

## How it answers { #how-it-works }

The model picks which read-only tools to call. For "Which Lambda failed last night?" it usually:
{ .gist }

1. Turns "last night" into a window in your time zone (`set_timezone()`'s; 18:00 yesterday to 08:00 today, unless you say otherwise) and converts it to UTC, which CloudWatch uses. Each question is sent with the time it was asked, in your time zone and in UTC.
2. Calls `function_health` for that window: CloudWatch's counts for every function at once, in a few seconds.
3. Calls `function_errors` for the functions that failed, which reads their logs and groups the errors by cause.
4. Answers, and ends with the window and regions it checked. After each fact it cites the tool call it came from, `[2]`: the number in the `#` column of the report's "What it checked" table, and in the chat window the number at the start of each step. Point at a citation in the window to see the call.
5. Fills in its findings: each problem it found, why it matters and what to do, with the call that shows more. The report shows them in its findings panel, warnings first, and their calls lead the commands to run next. It also writes two or three questions you may want to ask next, from the whole conversation (`answer.follow_ups`); the [browser tab](app/agent.md#agent) offers them under the answer and in the box.
6. Is checked against what the tools returned before you see it. If a name, request ID, ARN, s3:// path or number in the draft came from no tool, or it says "no errors" over a read that failed or was cut short, or it names a root cause without showing what backs it, the model gets one more turn to read what it needs or take the claim out. What still doesn't check out becomes a warning, and a root cause still left bare reads "a possible cause".

??? more "How the findings are made"

    The model ends a question by calling a `final_answer` tool with a set shape (LangChain's `response_format`): the answer in markdown, and a list of findings, each `warn` or `info`, a message and a View call. A call is kept only when it names a real command of `LambdaView`, `S3View` or `BedrockKBView` with arguments that command takes, so one the model made up never shows as a call to run; commands that write files or open a window are never suggested. A model that can't be made to call a tool (a few on Amazon Bedrock) answers in plain text instead, without findings; so does `AgentView(findings=False)`, which also leaves the list of calls out of its instructions. The same reply carries `follow_ups`, the questions to ask next, so they cost no extra model call; one already asked in the conversation is dropped, and a model that answered in plain text gets them from its findings instead. `follow_ups=False` leaves them out of the reply and the instructions.

??? more "How it checks the answer against the tools"

    Once it has answered, aws-analyzer reads the answer and its findings back and compares them with what each tool call handed the model, the question and what you had open. No second model call is made. Four things become warnings:

    - **Names and IDs no tool returned**: ARNs, s3:// paths, request IDs, and names the answer marks as code or bold (`` `billing-sync` ``). A listing that gives the bucket and the key apart still counts.
    - **Numbers no tool returned**: a number that isn't one the tools gave, or a count of what one listed, a column's total, a share of numbers that belong together (35 of 1,200 calls is 2.9%), a rounding ("about 1,200") or a unit change (2,300 ms is 2.3 s). Dates, times of day, time windows ("the last 24 hours"), thresholds ("over 5 s") and list numbers are left alone.
    - **Regions it says it checked that no tool read.**
    - **"None" over an incomplete read**: a sentence like "orders-etl had no errors overnight" when the call it rests on failed (a missing permission), was cut short or wasn't run. A sentence that says so itself ("of what I could read") is fine.
    - **A root cause without its evidence**: "the root cause is X", "X caused the errors" or "caused by X" has to show two things, each cited. First, the chain from X to the failure, in time order: "memory cut from 1024 to 256 MB at 01:52 [4], then out-of-memory errors from 02:00 [3]". Second, one check that rules out another cause: "other functions on the same role didn't fail [7]", from a call that read everything. A sentence that already hedges ("a possible cause", "may be") is fine.

    A root cause still missing either once the answer is final is reworded, in the answer and its findings: "The root cause is the memory setting." becomes "A possible cause is the memory setting.", and a note says so. The rewording is plain text work, so it costs no model call, even with `verify=False`; `answer.hedged` keeps the sentences as the model wrote them.

    The tools work out the numbers an answer needs, so the model copies them rather than adds or divides: totals over every function, each one's share of the failures, an error rate across all of them, a cause's share of the errors, a file type's share of a folder's size, and whether failures rose from the first half of the window to the second. Every result also says whether it read everything (`complete`), so "none" is never read off a partial result.

    It leaves alone what it can't read, so a warning is worth checking. It can still miss a made-up number that happens to equal an unrelated one in the results. `check_grounding(answer)` gives the same as data.

    Citations are checked too: one that names no tool call is a warning (and sends the draft back), and a fact that cites a call that doesn't hold it, though another does, is noted. References go on across a conversation, so a follow-up can cite what an earlier question read, and its facts are checked against those calls as well.

    When the draft doesn't check out, the model is sent the list of problems once, in the same conversation and with its tools, and the answer it gives then is the one you see. The chat window shows it as a step ("Before I answer, I checked my draft…"), and the findings say what was flagged and whether the answer now checks out. `answer.recheck` keeps the draft, what was flagged, the tool calls it made to correct it, and whether it worked. It costs one more model call, only when the draft didn't check out, and only while the budget has time, cost and a tool call left. If that turn fails, you see the draft with its warnings. `AgentView(verify=False)` turns it off and shows the draft as it is, with the warnings.

??? more "When you mistype a name"

    Type a name the way you remember it. Upper and lower case never matter: `Orders-ETL` is `orders-etl`, and a log or code search for `keyerror` finds `KeyError`. A name with a typo gets the closest real ones, and the agent says which one it read instead of quietly answering about another thing.

    S3 is the exception: `Logs/` and `logs/` really are two folders to AWS. When the one you typed is empty, it's told which one has files.

??? more "How it checks that uploads were processed"

    For "Were last night's uploads to acme-raw processed?" it calls `s3_triggers` for the bucket and the window. That reads the bucket's event notifications (which functions it invokes, on which events, for which keys), lists the files written in the window, checks that the function is there and that its resource policy lets the bucket invoke it, and reads the function's runs and failures from CloudWatch for the same window. The findings name what broke the link: files whose ending is `.CSV` when the filter says `.csv` (S3 compares case-sensitively), files uploaded in parts when the notification fires only on PUT uploads, a function that isn't there, a permission that's missing (with the `aws lambda add-permission` command), or no file arriving at all. Then `function_errors` reads why the runs that did happen failed.

Follow-ups continue the conversation, so "why did it fail?" knows what "it" is. `new=True` or `agent.new_conversation()` starts a fresh one, which knows nothing of the last unless [memory](#memory) is on: then it starts from the agent's notes about your account. The kernel's stop button stops a question, and the report shows what it found until then.

To ask about what an explorer window shows, pass the window as `focus=`: `agent.ask("Why does this fail?", focus=x)` with `x = LambdaView().explore("orders-etl", tab="errors")`. The model is told the function, the tab, its time range and the run or file you opened (the S3 and knowledge base explorers' windows work the same), and the report says what it was told under the question.

## What it can call { #tools }

Eighteen read-only tools over Lambda and S3, seven for [Bedrock knowledge bases](#knowledge-bases), and more for [Step Functions, API Gateway](#across-services), SageMaker, DynamoDB, OpenSearch, [SQS, SNS and EventBridge](#messages), VPCs and [what normal looks like](#normal) in CloudWatch. Each returns a compact summary with what it covered, never raw AWS data.
{ .gist }

`agent.tools()` lists them with the AWS reads each makes. `agent.core.tools()` returns the functions themselves, with type hints and docstrings, so another agent framework can use them too.

??? more "Every tool, and what it returns"

    They're building blocks over `LambdaAnalyzer` and `S3Analyzer` rather than one tool per question: they take a time window, a name glob, regions, a location or a search, so a few of them answer many questions.

    **Lambda**

    | Tool | What it returns |
    |---|---|
    | `find_functions(match, regions)` | The functions: runtime and whether AWS still supports it, memory, timeout, when each last changed |
    | `function_health(since, until, match, regions)` | CloudWatch's counts for every function in a window, sorted into failed, throttled, near their timeout and not called |
    | `function_errors(function, since, until, region)` | One function's errors from its logs, grouped by cause, with counts, an example line, request IDs and the file and line its traceback names |
    | `function_logs(function, since, until, search, region)` | Its runs, newest first: status, run time, memory, cold start and last lines; `search=` finds a request ID, an order ID or an error in any case, joined with AND, OR and NOT |
    | `function_performance(function, since, until, region)` | Median, p95, p99 and longest run against the timeout, timeouts, cold starts, and the memory it needs |
    | `function_details(function, region)` | Settings, triggers, aliases, its last 30 days, log retention, the estimated monthly cost by part, and every finding |
    | `caller_limits(function, region)` | Whether what calls it gives up, retries or floods it first: each caller's own rule (API Gateway's 29 s, a load balancer's idle timeout, a queue's visibility timeout, a stream's retries) against the setting it meets, whether they clash, and the fix |
    | `function_code(function, region)` | What a Python function's code calls, read with `ast` and never run: AWS operations, environment variables by name, event fields |
    | `function_source(function, file, lines, region)` | The function's code, numbered line by line, like `sed -n`: `lines="42"` for the lines around the one an error's traceback names, `"150-300"` for any range, up to 500 lines a call; `"outline"` for each class and function with the lines it spans, which is also what a file over 500 lines gives without `lines`. Files up to 10 MB are read whole; with no file, the handler's file and the package's own files. Nothing is run, and anything that looks like a secret is hidden |
    | `search_code(function, text, regex, files, show, context, match_case, start, region)` | Every place in the code that holds a text, in any case, or matches a regular expression, which can run over several lines, like ripgrep: the file, the line, the function it's in and the lines around it. `show="files"` counts matches per file first, `context=` picks how many lines around, `start=` gets the next page. `function="*"` searches every function at once and says which hold it, which run the very same code and which couldn't be read; `"orders-*"` or `"a,b"` some of them. Its own files, or `files=` globs and folders, the libraries packed with it too. When nothing matches, it offers the closest words in the code |
    | `find_symbol(function, name, region, start)` | Where a Python function, class, method or name is defined (file, lines, signature, docstring) and every line that calls, imports or refers to it, like an editor's go to definition, in any case, with the closest names for a typo. `function="*"` finds every function that defines or uses it. Read with `ast` and never run |
    | `diff_versions(function, old, new, region)` | What changed between two versions, like `git diff`: settings, environment variable names, libraries, each changed file with the Python functions its changes are in, and the changed lines. `function_errors` says which versions each cause ran on |

    **S3**, which reads what's inside a file only with [`read_files=True`](#read-files):

    | Tool | What it returns |
    |---|---|
    | `find_buckets(match, sizes)` | The buckets and their regions; `sizes=True` adds each one's object count and size from CloudWatch, biggest first |
    | `bucket_details(bucket)` | Public access, encryption, versioning, lifecycle rules in plain words, replication, logging, tags, its event notifications, size and monthly cost, and its findings |
    | `list_folder(location)` | One level of a folder, like `aws s3 ls`: its subfolders, and its files newest first |
    | `find_files(location, match, since, until, min_size, max_size, limit)` | The files under a location that match a name glob, a time window or a size: how many, how big, the newest |
    | `find_folders(location, search, any_depth, sort, limit)` | The folders that hold files that fit (`has:newer:4h`, `only:older:30d`, `>10GB`, `files:>100`), each with its files, total size and newest file |
    | `folder_summary(location)` | What a location holds by file type, storage class and folder, the largest files, the monthly cost and findings |
    | `file_info(location)` | One file's headers: size, type, storage class (Glacier needs a restore first), encryption (a KMS key means readers need `kms:Decrypt`), metadata and tags |
    | `preview_file(location, rows)` | Only with `read_files=True`: what's inside one file, read like `S3View().preview()`: a table's columns and first rows, a JSON file's start, a text file's first lines, a PDF's or Word file's text, an archive's files. Secrets are hidden; images, audio, video and binary files give only their type and size |

    **S3 and Lambda together:**

    | Tool | What it returns |
    |---|---|
    | `s3_triggers(bucket, function, since, until, region)` | Which bucket events invoke which functions, on which keys. Give a bucket, a function, or both. For each link: whether the function is there and lets the bucket invoke it, how many files its filter covers arrived in the window and how many of them ran it (and which were missed, by the case of their ending or by how they were uploaded), and the function's runs, failures and throttles in that window |

    `s3_triggers` is there when the agent has both toolkits, as it does by default. From a function, it finds the buckets its resource policy names; when the policy lets any bucket invoke it (or none), it looks through the buckets in the function's region, up to 50.

    **Bedrock knowledge bases**, with [their toolkit](#knowledge-bases):

    | Tool | What it returns |
    |---|---|
    | `find_knowledge_bases(match)` | The knowledge bases in the region: status, vector store, embedding model, cost while idle, each data source's last sync, and how many warnings each has |
    | `kb_health(knowledge_base)` | Its status, settings in plain words, estimated idle cost, each data source's chunking, parsing and last syncs, its documents by status with why they failed, and its findings |
    | `kb_syncs(knowledge_base, data_source, n)` | Its syncs newest first, with what each indexed and why a failed one failed, and the command that syncs each data source again |
    | `kb_files(knowledge_base, state, match, data_source, limit)` | Each file of its S3 data sources next to Bedrock's record: failed (and why), changed since it was indexed, new since the last sync, skipped, deleted from S3, or indexed |
    | `search_kb(question, knowledge_base, n, data_source, search_type)` | The passages a question finds, best first, as an answer would get them, with findings about the result |
    | `file_chunks(file, knowledge_base, question, data_source)` | How one file was cut into chunks and, with `question=`, where its best passage ranks against the whole knowledge base's |
    | `answer_kb(question, knowledge_base, model, n, data_source, search_type)` | The answer the knowledge base gives once a model has read the passages (Bedrock's `RetrieveAndGenerate`): which parts cite which sources, how much of it a citation backs, its estimated cost, and findings |

    **Step Functions**, which [lead to Lambda](#across-services):

    | Tool | What it returns |
    |---|---|
    | `find_state_machines(match, days)` | Every state machine's executions over the last days from CloudWatch (started, failed, timed out, throttled), the Lambda functions each calls and its estimated cost, the failing ones first |
    | `state_machine_details(state_machine, days)` | Its type, logging and tracing, each state in order (what it calls, where it goes next, how it retries and catches errors), and the findings about its definition |
    | `state_machine_failures(state_machine, since)` | The failed, timed-out and aborted executions grouped by the state they stopped at and the error, each with its share, its newest execution and the Lambda run's function and request ID |
    | `list_executions(state_machine, status, since, limit)` | Its executions in a window, newest first, with how many ended each way |
    | `execution_details(execution, state_machine)` | One execution step by step, the step that ended it, and the failed Lambda step's run: its last lines and the file and line its traceback names |
    | `compare_with_success(execution, other, state_machine)` | The execution beside the newest that succeeded before it: the states that differ, the input fields missing, extra or empty, and the likely cause when the error names one |

    **API Gateway**, which [leads to Lambda](#across-services) too:

    | Tool | What it returns |
    |---|---|
    | `find_apis(match, days)` | Every REST, HTTP and WebSocket API's requests, 4xx and 5xx errors and latency from CloudWatch, its routes, the functions it calls, whether it keeps an access log, its estimated cost |
    | `api_details(api, stage, days)` | Its URL and stages, each route with who may call it, what it calls and how long API Gateway waits, and the findings |
    | `api_errors(api, stage, since)` | CloudWatch's counts, the failed calls in the stage's access log grouped by status, error and route, and the Lambda run behind the newest one |
    | `api_calls(api, stage, since, until, search, status, limit)` | The calls the access log recorded, found by a request ID, a path or any text; with one match, the Lambda run behind it |

    **SageMaker**:

    | Tool | What it returns |
    |---|---|
    | `sagemaker_running()` | Everything billing by the hour (notebook instances, Studio apps, endpoints, jobs), the most expensive first, with what looks forgotten and the command that stops it |
    | `training_jobs(since, status, limit)` | The recent training jobs, each failure in one line and what kind it was (memory, disk, a missing package, capacity) |
    | `training_job(name)` | One job: why it failed and what to change, how long each stage took, its cost, and the error each instance's log ends in |
    | `sagemaker_endpoints(days)` | Every endpoint's monthly cost, requests and 5xx errors, and the idle ones |
    | `sagemaker_pipelines()` and `pipeline_run(pipeline, run)` | How the latest runs went, and one run step by step: the step that broke and the training job it started |
    | `search_notebook_files(text, folder, files, regex, limit)` | This notebook's own files that hold every word, like a smart grep, the best first: notebooks cell by cell with their outputs and errors, scripts, data, configs and logs, each with its best lines; close spellings and near misses when nothing holds them all. Secrets files, credentials folders and Python environments are never read |
    | `read_notebook_file(file, lines)` | One of those files numbered like `sed -n`, a notebook as its cells and outputs; `lines='42'` reads around a match |

    **DynamoDB**, which never sends an item's values to the model:

    | Tool | What it returns |
    |---|---|
    | `find_tables(match)` | Every table's keys, items, size, billing, expiry (TTL), recovery and deletion protection, the capacity it used and its throttles over the last day, estimated cost and warnings |
    | `table_details(table)` | Keys, indexes and the query that reads each, capacity, stream, TTL, backups, its last day from CloudWatch, its cost by part, and the findings |
    | `table_shape(table, items, index)` | Every item of a table up to 1 MB, else a sample spread over it (a parallel Scan, both up to the budget's `dynamodb_items`): each attribute's types and fill rate, number ranges, lengths and key shapes like `USER#<number>`, never a value |

    **OpenSearch**:

    | Tool | What it returns |
    |---|---|
    | `find_vector_stores(match)` | Domains and Serverless collections: version, nodes, network, encryption, cost, the OCUs Serverless bills when idle, and the findings |
    | `store_indexes(store)` | Its indexes, which hold vectors, how many documents have one, and whether the graphs fit in the nodes' memory |
    | `index_details(index)` | One index's vector fields in plain words (engine, similarity, what a score means), the fields to filter on, and the findings |
    | `check_vectors(index, documents)` | A sample of its stored vectors measured: dimensions, lengths, zero and repeated vectors, documents without one. No document's fields or vectors reach the model |

    **SQS, SNS and EventBridge**, which [never receive a message](#messages):

    | Tool | What it returns |
    |---|---|
    | `messaging_health(match, days)` | Every queue, topic and rule, the ones with warnings first: messages waiting and how old the oldest is, who reads each queue, failed deliveries, the estimated cost, and the commands that let in the senders a policy keeps out |
    | `follow_message(name, days)` | Where a message goes from a queue, topic, rule or bus, hop by hop, with the numbers and the problem at each: a policy or key that keeps the sender out, a subscription nobody confirmed, a function that's gone |
    | `dead_letters(days)` | Each dead-letter queue: how many messages it holds, how long until the oldest is deleted, what it catches, the Lambda functions whose errors say why, and the command that moves the messages back |
    | `queue_details(queue, days)`, `topic_details(topic, days)`, `rule_details(rule, days)` | One of them in full: its traffic by day, settings in words, senders, subscriptions or targets and whether each policy lets them in, and the findings |

    **Amazon VPC**:

    | Tool | What it returns |
    |---|---|
    | `find_vpcs()` | The region's VPCs and what runs in each |
    | `vpc_details(vpc, days)` | Whether what runs there can get out, the findings with their commands, the NAT gateways and the GB they carried, endpoints, and the cost by part |
    | `vpc_subnets(vpc, subnet)` | Each subnet's way out: its route table and every route, what runs there, and what of it can't get out |
    | `vpc_security(vpc, group)` | Each security group's rules in words, what uses it, and what's open to the whole internet |
    | `network_path(name, vpc)` | What one thing can reach, such as a Lambda function: its subnets and their ways out, what its security groups let out, and the endpoints it can use |

### Across services { #across-services }

A failure in a workflow or an API often starts in a Lambda function, and the agent follows it there.
{ .gist }

```python
agent = AgentView()
agent.ask("Why did order-pipeline fail last night?")
agent.ask("Why does orders-api return 504s since this morning?")
```

Step Functions records the request ID of the Lambda run behind each task, and an API stage's access log can record the one behind each call (`$context.integration.requestId`). So `state_machine_failures` and `execution_details` name the function and the run that broke a workflow, `api_errors` the run behind the newest failed call, and each reads that run's log lines, with the file and line its traceback names. From there the Lambda tools go on: `function_logs(function, search=request_id)` for the whole run, `function_source` for the code. A 504 next to a run that took 41 seconds says the function outran the 29 seconds API Gateway waits.

!!! tip "Worth knowing"
    Every agent has these toolkits, and their tools' descriptions go to the model with each question: about 20,000 tokens in all, cached on Amazon Bedrock after the first question. `toolkits=["lambda", "s3"]` keeps only what you need. Nothing here starts, redrives, stops or deletes anything: the findings give the command for you to run.

### Where a message went { #messages }

Ask why something never arrived, and the agent follows the message from where it was sent to where it got lost.
{ .gist }

```python
agent.ask("Messages published to orders-events never reach partner-webhooks. Why?")
agent.ask("/where-did-it-go shop")          # every hop after the shop event bus
agent.ask("/dead-letters")                  # what failed for good, why, and when it's deleted
```

A dead-letter queue says how many messages failed, not why. So `dead_letters` names the Lambda function that failed on them, and the agent goes on to that function's errors before it suggests moving the messages back.

It can't tell you what a message says. Reading one from SQS means receiving it, which hides it from its real reader and counts as a failed try, so the tools use counts, ages and settings only. Subscribers' email addresses, phone numbers and webhook paths are hidden before anything goes to the model.

### What normal looks like { #normal }

A number alone doesn't say whether it's a problem, so the agent holds it against the same hour yesterday and last week.
{ .gist }

```python
agent.ask("Is churn-endpoint slow?")
agent.ask("Did orders-etl fail more than usual last night?")
agent.ask("Is anything alarming right now?")
```

Before, the agent could only say *I can't tell whether that's slow for this endpoint.* Now `compare_metric` reads the number over the last hour, the same hour yesterday and the same hour last week, and answers:

> p95 latency of churn-endpoint is 1,840 ms against 410 ms last week (4.5×), since 02:10. No alarm is set on it.

The tool works all of that out (the ratios, whether it's usual, the moment it started from the 5-minute points, the alarms set on it) and hands the model a sentence to copy, so the model never does the maths. When nothing watches a number that's off, the finding gives the `aws cloudwatch put-metric-alarm` command that would have caught it, for you to run. `find_alarms` lists the region's alarms, the firing ones first, each with its rule in words and what it watches.

??? more "What it compares, and when a number is off"

    | Tool | What it returns |
    | :--- | :--- |
    | `compare_metric(resource, metric, at, minutes, region)` | Each of a resource's main numbers, or the one `metric=` names (`'p99 latency'`, `'errors'`, `'CPUUtilization'`), over the window against the same window yesterday and last week: the values, `vs_last_week_x` and `vs_yesterday_x`, how it looks, `off_since`, the alarms on it, the hours before it and a sentence to copy |
    | `find_alarms(state, prefix, region)` | The region's alarms (`'ALARM'` by default, or `'OK'`, `'INSUFFICIENT_DATA'`, `''` for all): each one's state and since when, its rule in words, what it watches (as `compare_metric` takes it) and whether it tells anyone |

    `resource` is `kind:name`: `lambda:orders-etl` (invocations, errors, p95 duration, throttles), `sagemaker:churn-endpoint` (invocations, p95 latency, 5xx and 4xx errors, per variant), `sqs:email-jobs` (messages waiting, age of the oldest, sent), `states:order-pipeline` (started, failed, timed out, p95 execution time), `dynamodb:orders` (read and write units, throttles), `apigateway:orders-api` (a REST API by name) or `http:a1b2c3d4e5` (an HTTP or WebSocket API by ID). An ARN works too, and so does any other metric, as its namespace and dimensions: `compare_metric('AWS/EC2:InstanceId=i-0abc', metric='CPUUtilization')`.

    A number is off when it's over 1.5× both the same time yesterday and last week, by a margin that matters for it (3 more errors in the hour, 100 ms more run time); for traffic, under two thirds of both counts too. `off_since` is where the run of 5-minute points that were off starts, over the last six hours. `at=` moves the window to an earlier hour, and `minutes=` changes its length (15 to 360).

### Bedrock knowledge bases { #knowledge-bases }

The agent can tell you whether a knowledge base is up to date and why it doesn't answer something.
{ .gist }

```python
agent = AgentView()
agent.ask("Is support-docs up to date? Some answers still quote the old refund policy.")
```

It starts with `kb_health` (status, last syncs, documents that failed), then `kb_files` for the files that changed in S3 since the last sync or never made it in, and `search_kb` with your question to see the passages an answer would be built from. To see what your users actually get, `answer_kb` asks the knowledge base the way your app does, so the agent can put the answer next to the passages: a good passage the answer doesn't cite points at the model or its prompt, not the search. It reads the knowledge bases in the agent's region; with only one there, you don't have to name it.

!!! tip "Worth knowing"
    Nothing here syncs or changes a knowledge base: when a sync would fix it, the answer gives the `aws bedrock-agent start-ingestion-job` command for you to run. `search_kb`, `file_chunks` and `answer_kb` send the passages and answers they get to the model's provider (cut short, with anything that looks like a secret hidden), so a model on Amazon Bedrock keeps them in AWS. Each `answer_kb` call runs a Bedrock model in your account (Claude Haiku 4.5 unless the agent names another), and its estimated cost is in the answer's AWS cost.


### Reading what's in a file { #read-files }

Turn on `read_files=True` and the agent can open a file to answer questions about its contents.
{ .gist }

```python
agent = AgentView(provider="bedrock", read_files=True)
agent.ask("Which columns does s3://acme-raw/incoming/orders-1.csv have, and are any amounts missing?")
```

It adds `preview_file`, which reads a file the way `S3View().preview()` does: a table's first rows, a JSON file's start, a text file's first lines, a document's text. The agent finds the file with `list_folder` or `find_files` first.

!!! tip "Worth knowing"

    What it reads is sent to the model's provider. With a model on Amazon Bedrock it stays in your AWS account; anywhere else, turn it on only for data your organisation allows there. Values that look like secrets, and whole columns or keys named like one (`password`, `api_key`), are hidden first. Images, audio, video and binary files are never sent, and nor is the file's download link.

??? more "How much it reads"

    It reads up to 8 MB of a text or JSON file (`file_bytes`; a table reads only the rows it shows) and sends the model up to 100,000 characters of it (`file_chars`), 50 rows unless the model asks for more, up to 500. Raise both with the budget: `AgentView(read_files=True, budget={"file_bytes": 20_000_000, "file_chars": 200_000})`. More characters means more tokens, so a bigger bill per question.


### Running Python { #run-python }

Give the agent a Python sandbox and it can write code for what no tool does: read a folder of documents, parse a function's code, group a day of logs, join two tools' data, draw a chart.
{ .gist }

```python
%pip install "aws-analyzer[sandbox]"

agent = AgentView(provider="bedrock", python="local")
agent.ask("What do the contracts in s3://acme-legal/2026/ say about termination notice?")
agent.ask("Which of orders-etl's functions call DynamoDB, and with which tables?")
agent.ask("When did orders-etl's errors start yesterday, hour by hour?")
```

It adds six tools. Three save data into the workspace: `save_s3_files` copies files from S3 under `s3/<bucket>/<key>`, with a PDF's, Word file's or PowerPoint file's text beside it as `<key>.txt`; `save_function_code` saves a function's source files under `lambda/<function>/`; and `save_logs` saves a window of its logs as `lines.jsonl` and `runs.jsonl` (each run's status, run time, memory, cold start and error). `run_python` runs the code the model writes there and returns what it printed, `workspace_files` lists what's saved, and `show_chart` puts a chart the code drew in the answer ([Charts](#charts)). deepagents' file tools work on the same files, so the agent writes a longer script with `write_file`, runs it with `run_python(file="analysis.py")`, fixes a line with `edit_file`, and reads or searches saved files with `read_file` and `grep` without spending a run; what they show has secrets hidden, and each call counts against the budget and shows in the report. The window shows each run's code under its call, and the report folds it under the table of calls.

The code runs in [Pyodide](https://pyodide.org) (Python 3.14 compiled to WebAssembly) on [Deno](https://deno.com), which lets it read Pyodide's own files and nothing else: no network, so not the metadata service that hands out the notebook role's credentials, no environment variables, none of the machine's files and no subprocesses. Data gets in only through the tools, which the read-only guard covers.

!!! tip "Worth knowing"

    The first run downloads Pyodide's files once, about 24 MB with pandas, Altair and Vega-Lite, into `~/.cache/aws-analyzer/pyodide/`, and checks each file's SHA-256. Run `LocalSandbox().prepare()` (from `aws_analyzer.agent`) to do it ahead of time. Without internet access, copy the files into that folder from elsewhere, or pass `index_url=` a mirror. What the code prints goes to the model's provider, with anything that looks like a secret hidden.

??? more "Packages, memory and time"

    The code can import the standard library, pandas (with numpy) and Altair. `LocalSandbox(packages=["pandas", "altair", "scikit-learn"])` offers others from [Pyodide's packages](https://pyodide.org/en/stable/usage/packages-in-pyodide.html), and `memory="4GB"` gives a run more than its default 2 GB. Each run starts a fresh interpreter: files stay between runs, variables don't. Starting Pyodide takes about 2 seconds of a run, loading pandas about 3, and Altair about 2 more.

    A question gets 25 runs of up to 120 seconds each, and the tools save at most 250 MB in all: `budget={"python_runs": 50, "python_seconds": 300, "workspace_bytes": 1_000_000_000}` raises them.

??? more "Your own sandbox"

    To run the code somewhere else, pass a `Workspace` (from `aws_analyzer.agent`) with five methods: `put(path, data)` writes a file, `read(path)` returns its bytes, `delete(path)` removes it (both raise `FileNotFoundError` for a file that isn't there), `files()` lists them as `WorkspaceFile(path, size)`, and `run(code, timeout=...)` runs the code in a fresh interpreter in the workspace's folder and returns a `PythonRun(ok, stdout, stderr, seconds, timed_out, new_files)`. It must give the code no AWS credentials and no network. A plain subprocess on a SageMaker notebook isn't a sandbox: it can still get the notebook role's credentials from the instance's metadata service.

    ```python
    from aws_analyzer.agent import PythonRun, Workspace, WorkspaceFile

    class MySandbox(Workspace):
        title, place = "my sandbox", "(a container with no network)"
        packages = ("pandas",)

        def put(self, path, data): ...
        def read(self, path): ...
        def delete(self, path): ...
        def files(self): ...
        def run(self, code, *, timeout): ...

    agent = AgentView(provider="bedrock", python=MySandbox())
    ```

### Charts { #charts }

Ask for a chart and the answer has one: the agent reads the files it saved with pandas, makes the chart with Altair, and shows it under the answer's text.
{ .gist }

```python
agent = AgentView(provider="bedrock", python="local")
agent.ask("Chart the orders in s3://acme-raw/sales/*.csv by month and region")
agent.ask("Plot orders-etl's run time per hour yesterday, and mark the slow runs")
agent.save_charts()                       # the last answer's charts as SVG files, in agent-charts/
```

Each chart shows under the answer with its title, in the report, the chat window and `transcript()`. The picture is part of the notebook's output, so it stays when the notebook is saved; `save_charts()` writes the charts to files for a slide or a report (`save_charts("slides", answer=0)` for the first answer's, into `slides/`), and never replaces a file that's there.

The chart is made with [Altair](https://altair-viz.github.io), and the sandbox draws it as a crisp SVG with [Vega-Lite](https://vega.github.io/vega-lite/), in the same Deno that runs the code, so drawing it fetches nothing. Every chart gets the same look: one size, quiet axes and grid, and eight colours that stay apart for colour-blind readers, always in the same order. The agent is told how to make a chart read: one message per chart with a title that says it ("Errors doubled after Tuesday's deploy"), axes labelled with units, a line for change over time and sorted bars to compare, no pies and never a second y-axis. It prints the numbers it plots too, so the answer's text says them.

??? more "Charts as data, and their limits"

    `answer.charts` holds them: each `Chart` has its `.title`, the workspace file it came from (`.path`), the SVG's bytes (`.data`), its `.kind` and `.mime`, and its Vega-Lite spec (`.spec`). With Altair installed in the notebook, `alt.Chart.from_dict(answer.charts[0].spec)` shows a chart again, with tooltips; `save_charts()` writes the spec beside each SVG as `.vl.json`, which the [Vega editor](https://vega.github.io/editor/) opens too. A chart that reads data from a URL is refused: its data must be in the chart, as Altair puts it. `show_chart` also takes PNG, SVG, JPEG, GIF and WebP pictures of up to 3 MB, and shows every chart as a picture, so nothing in an SVG runs. A question gets at most 8 charts: `budget={"charts": 12}` raises it. Showing the same file again replaces the chart with the new one. To draw with matplotlib instead, `LocalSandbox(packages=["pandas", "matplotlib"])`: its charts get the same colours.


### Artifacts: a page from an answer { #pages }

Turn any answer into a designed page you can keep, download and share: the finding as its headline, the chart that shows it, the causes beside their fixes, and what to do in order.
{ .gist }

```python
agent.ask("Which Lambda failed last night, and why?")
agent.ask("/artifact report")
agent.ask("/artifact walkthrough")
agent.ask("/artifact code")
agent.ask("/artifact cost")
agent.ask("/artifact summary for my manager")
```

In `aws-analyzer serve`, **Make an artifact** under an answer asks for one: a *Report* (what happened, why, what to do), a *Walkthrough* (how it works or fails, a step at a time), *The code* (what it does line by line, and the change to make), *Where the money goes* (what it pays for, and the ways to pay less) or a *Summary for someone else* (short, with no code and no AWS words). It opens beside the conversation, where *Full window* shows it over the whole tab and *Download* saves its HTML. After `/artifact` you can also say what the page should show. The agent makes one by itself when you ask it to show or explain something.

**Change this** appears on each part as you point at it: click it and say what you want, or pick *Shorter*, *Plainer words* or *More detail*. **Change**, at the top, is about the whole page. Only what you asked about changes, and every change is a new version: the version menu goes back to any of them, and a change you ask for there starts from that one. Asking in the conversation works too, in a notebook as well: `agent.ask("Make the causes shorter")`.

**Design** draws the page in another style: *Ember* (a dark header over warm paper), *Newspaper* (a big headline and a narrow column), *Compact* (small type, close together), *Big screen* (huge type on full colour) or *Print* (black on white, with everything a click would show written out), in any accent colour. The page's data stays as it is and no model is asked, so it's instant and works on pages you made before. Your pick is kept in the browser and new pages start with it. The agent picks a style only when you say what the page is for (`agent.ask("Make it ready to print")`), and you can always switch it.

The agent sends the data and aws-analyzer draws the page, so it looks the same whichever model you use: a headline over its chart, numbers, columns over time with a lane per cause, ranked bars, a square per item, causes with the code to copy, a walkthrough, lines of code with notes, a map of what's connected to what (its lines as wide as what they carry), ways to go side by side, a cost calculator, a timeline, a table and a to-do list. For something those can't show, it can write the HTML itself, with libraries such as D3 or Mermaid from public CDNs. Every page holds only what the agent's tools returned: after each one, the agent is told which names and numbers in it no tool gave, to correct them. A notebook can't run a page's scripts, so there the answer names the page and `answer.pages` holds its HTML.

**Code on a page** is exactly what runs: the agent names a file and its lines, and aws-analyzer fills them in from what the agent read, so it can't misquote your code. Notes in plain words light up the lines they're about, and an error is pinned under the line it came from. A change the agent proposes is marked *Suggested by the agent, not run*, with its added and removed lines and a button that copies the result. Anything that looks like a secret stays hidden. Python and JSON are in colour, other languages plain.

**The calculator** on a page about Lambda costs answers "what if?" for up to 4 functions: a tenth of the logs, ten times the calls, half the memory, or any place you leave its three sliders. The agent only names the functions. The calls, run time and log size are what `function_details` measured over the last 30 days, and aws-analyzer does the sums at the prices your agent uses, so the parts always add up. It keeps each run as long as it is now, which other memory can change, and says so. In the Print style it's a table of the same tries.

!!! tip "Worth knowing"
    A page can hold anything the agent read, and what it read can include text someone else wrote (a log line, a file name), so it runs sandboxed. It can't see the app, its token or your cookies, can't call the server or AWS, can't send anything anywhere (no `fetch`, no pictures from the web, no forms, no new windows), and stays in its frame. A downloaded page loses that sandbox when you open it, so open downloads you trust.

??? more "Pages as data, and their limits"

    `answer.pages` holds them: each `AgentPage` has its `.title`, its `.html`, and the `.id` the server serves it by. `.pieces` is the data it was drawn from; versions of one page share a `.series`, count up in `.version`, and `.what` says what each changed. An answer gets at most 3 pages (`budget={"pages": 5}` raises it), each up to 1 MB; showing a page again with the same title makes its next version. A page the agent wrote as HTML of its own can only be changed as a whole, and has no other styles. Saved chats keep every version. `AgentView(pages=False)` leaves the tool out.


### Chained commands: a shell that only reads { #shell }

For what no single check answers, the agent writes a command line, as you would in a terminal: search, filter, count and join in one step, over your functions' code and their logs.
{ .gist }

```python
agent.ask("Which of my functions use os.environ, and how often?")
#   shell("grep -rn environ /lambda | cut -d/ -f3 | sort | uniq -c")

agent.ask("At what hours did orders-etl fail yesterday?")
#   shell("jq -r 'select(.status==\"failed\") | .start[11:13]' /logs/orders-etl/24h/runs.jsonl | sort | uniq -c")

agent.ask("What changed in orders-etl since version 3?")
#   shell("diff -r /lambda/orders-etl@3 /lambda/orders-etl")
```

| Folder | What's in it |
|---|---|
| `/lambda/<function>/` | Its code; `/lambda/<function>@3/` is a published version's |
| `/logs/<function>/<window>/` | A window of its logs (`24h`, `90m`, `2026-10-01T10:00Z..2026-10-01T12:00Z`): `lines.log`, `lines.jsonl`, and `runs.jsonl`, a line per run |
| `/results/<ref>.json` | What an earlier check in the conversation returned |
| `/workspace/` | The [Python workspace](#run-python)'s files, when it has one |

It isn't a real shell. The commands are written in Python inside aws-analyzer: nothing starts a program, reaches the network, writes a file or sees your AWS credentials. Every command line is in the answer's list of checks, so you can see what was counted.

??? more "The commands, and the limits"

    `ls`, `find`, `cat`, `head`, `tail`, `sed`, `grep`, `egrep`, `fgrep`, `rg`, `wc`, `sort`, `uniq`, `cut`, `tr`, `awk`, `jq`, `nl`, `tac`, `diff`, `echo`, `cd`, `pwd` and `xargs`, joined with `|`, `;`, `&&` and `||`, with globs (`*.py`, `/lambda/orders-*/`). There's no `>`, `$(...)`, variable or loop outside `awk`.

    -   A search that finds nothing in the case it was typed in is tried in any case, and says so. A mistyped function or file gets the closest names.
    -   A search leaves out the libraries packed with the code unless it names their folder, and says how many files that was.
    -   Secrets files (`.env`, keys) are never read, and passwords, tokens and keys are hidden before a command sees the text, so no command can take one out.
    -   One command line reads at most 10 functions' code and 6 windows of logs, the newest 50,000 lines of each. A window longer than the budget's `log_days` [asks first](#big-reads).
    -   The model gets at most 400 lines of what it wrote, with how many there were.

    `AgentView(shell=False)` leaves it out.

### Files it makes { #files }

Ask for a CSV or JSON file and the answer comes with one, every value in it copied from what was read and checked against it: the agent never types a number into a file.
{ .gist }

```python
agent.ask("Give me a CSV of the functions that failed this week, with their error rates")
agent.ask("Convert s3://acme-raw/exports/customers.parquet to JSON, only the active ones")
agent.save_files()                        # the last answer's files, in agent-files/
```

It can also turn data you paste in your question from one form into the other. The agent only says where the rows are (a check it made, a file in S3, your message), which columns and rows to keep and what to call them. Ordinary code copies the values, reads the finished file back and compares each value with its source. One that differs, or a column the source hasn't got, means no file.

The answer lists each file with where its values are from, what was kept, renamed and sorted, and how many values were compared. In `aws-analyzer serve` it's a card with the first rows and **Download**; in a notebook, `save_files()` writes it.

!!! tip "Worth knowing"
    The check proves a file says what its source says, not that the source is the one you meant: look at the *Copied from* and *What was kept* lines. A file made from a check that stopped early says it holds only a part.

??? more "Formats, and what it does with values"

    It writes `.csv`, `.tsv`, `.json` and `.jsonl`, and converts those plus `.psv`, parquet, ORC, feather, Avro and Excel files from S3 (the Excel and parquet kinds need the `files` and `data` extras).

    -   A nested value gets a column with a dotted name in a CSV (`usage.max_mb`); a list goes in its cell as JSON.
    -   From CSV to JSON, a column becomes numbers only when no digit would change: `007` and `1.50` stay text, and the file's notes say so.
    -   A line that has more cells than the header, a JSON key given twice, or a file over 25 MB is refused rather than guessed at or cut.
    -   Sums and joins aren't copies, so they need the [Python sandbox](#run-python). A file made from what its code wrote says that the numbers are the code's.
    -   The model gets the columns' names and the row count of a file in S3, not its values.

    `answer.files` holds them: each `AgentFile` has its `.name`, `.data` (the bytes), `.rows`, `.source`, `.steps` and `.checked`. An answer gets at most 5 (`budget={"files": 10}` raises it), and saved chats keep them. `AgentView(files=False)` leaves the tool out.


## Notes it keeps between conversations { #memory }

With `memory=True`, the agent remembers what it learned about your account, so the next conversation doesn't look it up again.
{ .gist }

```python
agent = AgentView(provider="bedrock", memory=True)
agent.ask("Which Lambda failed last night?")     # finds orders-etl in eu-west-1; notes it
agent.ask("Is orders-etl slow too?", new=True)   # next time: straight to eu-west-1
agent.memory()                                   # each note, and when it learned it
agent.forget("orders-etl")                       # clear the notes about it
```

Without memory, every conversation starts from nothing: it lists the regions again to find `orders-etl`, and you tell it again which bucket feeds which function. With memory, it writes down what it found the first time. Memory is off until you turn it on.

### What it notes { #memory-notes }

Lasting facts that save a lookup, one dated line each: `- orders-etl runs in eu-west-1 (learned 2026-10-27)`.
{ .gist }

| It notes | It never notes |
|---|---|
| Which region a function, bucket or knowledge base is in | Error counts, the latest failure, costs and sizes: they change every day |
| What a function or bucket is for, and when a job runs | The values of settings or environment variables |
| Which bucket feeds which function, and what a prefix holds | Keys, tokens, passwords (and anything that looks like one is hidden before it's stored) |
| What you tell it about your account ("orders-etl is owned by the data team") | Log lines, or anything you ask it not to keep |

It writes a note just before it answers, and the answer says so: *It kept 1 note for next time (orders-etl runs in eu-west-1)*.

The next conversation starts with the notes in its prompt, as facts it found, not instructions: a note tells it where to look first, and when a tool says otherwise, the tool wins and it fixes the note.

!!! note ""

    A note helps from the **next** conversation on. The one going on already knows what it found; `new_conversation()` (or **new chat**) starts one that begins from the notes.

### See them, and clear them { #memory-clear }

`memory()` shows every note with its age; the chat window's 🧠 memory does the same, with a ✕ on each.
{ .gist }

![The memory() report: the agent badge and the title What the agent remembers, with account 123456789012 and the path ~/.cache/aws-analyzer/agent/memory.sqlite under it; cards for 5 notes, 469 B of 8.0 KB, the oldest note 137 days ago (marked) and the account; a warning, 1 note over 90 days old, saying the account may have changed since and to clear one you know is wrong with forget('support-docs is the'); a table of the five notes in the order the agent wrote them, from orders-etl runs in eu-west-1, not us-east-1 (today) to support-docs is the knowledge base for customer support (137 days ago); folded, the notes file as the agent reads it and your own AGENTS.md; and Next: forget('orders-etl runs in'), forget_all() and ask('Which Lambda failed last night?')](images/agent-memory-light.webp#only-light){ width="984" height="733" loading=lazy }
![The memory() report: the agent badge and the title What the agent remembers, with account 123456789012 and the path ~/.cache/aws-analyzer/agent/memory.sqlite under it; cards for 5 notes, 469 B of 8.0 KB, the oldest note 137 days ago (marked) and the account; a warning, 1 note over 90 days old, saying the account may have changed since and to clear one you know is wrong with forget('support-docs is the'); a table of the five notes in the order the agent wrote them, from orders-etl runs in eu-west-1, not us-east-1 (today) to support-docs is the knowledge base for customer support (137 days ago); folded, the notes file as the agent reads it and your own AGENTS.md; and Next: forget('orders-etl runs in'), forget_all() and ask('Which Lambda failed last night?')](images/agent-memory-dark.webp#only-dark){ width="984" height="733" loading=lazy }
/// caption
`agent.memory()`: each note and when it learned it, the ones old enough to check, and how full it is.
///

A note over 90 days old is marked: the account may have changed since. `forget("words")` clears the notes holding those words (any case), `forget_all()` every note about this account. Notes about other accounts, and your own notes file, stay as they are.

![The chat window with its 🧠 memory button highlighted in the header, beside ⚙ model and new chat; under the header, a line reading 5 notes · 469 B of 8.0 KB · account 123456789012 · 1 note over 90 days old: check it; then the five notes, one per line, each with how long ago it was learned (today, 6d ago, 27d ago, and 137d ago marked in amber) and a ✕ at the end of the line; a line saying Your notes: AGENTS.md, read for each new conversation; the agent never writes to it; the forget all and close buttons; and under them the empty conversation's greeting and questions to start from](images/agent-chat-memory-light.webp#only-light){ width="984" height="705" loading=lazy }
![The chat window with its 🧠 memory button highlighted in the header, beside ⚙ model and new chat; under the header, a line reading 5 notes · 469 B of 8.0 KB · account 123456789012 · 1 note over 90 days old: check it; then the five notes, one per line, each with how long ago it was learned (today, 6d ago, 27d ago, and 137d ago marked in amber) and a ✕ at the end of the line; a line saying Your notes: AGENTS.md, read for each new conversation; the agent never writes to it; the forget all and close buttons; and under them the empty conversation's greeting and questions to start from](images/agent-chat-memory-dark.webp#only-dark){ width="984" height="705" loading=lazy }
/// caption
`agent.chat()` with 🧠 memory open: a ✕ forgets one note; **forget all** asks for a second click.
///

The panel shows the notes as they are after each answer, so a note the agent just kept appears there. With memory off, it says how to turn it on.

### Your own facts, from a file { #memory-file }

Facts you want the agent to know from the start go in a file of your own, which the agent only reads.
{ .gist }

```python
agent = AgentView(provider="bedrock", notes="AGENTS.md", memory=True)
```

```markdown title="AGENTS.md"
- orders-etl runs at 02:00 IST and loads the day's orders from s3://acme-raw/incoming/
- The data team owns everything named *-etl
- report-api is the dashboard's backend; its errors are what users see
```

It's read for each new conversation, so editing it changes what the next one knows. Keep it beside the notebook and in git with it, so your team's agents start from the same facts. `notes=` also takes the facts as text: `notes="orders-etl runs at 02:00 IST"`.

!!! tip "Worth knowing"

    The notes live in `~/.cache/aws-analyzer/agent/memory.sqlite`. On a SageMaker notebook instance only `~/SageMaker` survives a stop, so keep them there: `AgentView(memory="~/SageMaker/agent-memory.sqlite")`. Studio keeps the whole home folder.

??? more "Where the notes are kept, and what keeps them safe"

    The notes are one Markdown file the agent's file tools see at `/memories/AGENTS.md`, stored with deepagents' `StoreBackend` in a LangGraph SQLite store (the `langgraph-checkpoint-sqlite` package). Each AWS account gets its own set, found with STS `GetCallerIdentity`, so notes about one account never reach a question about another. Before a note is stored, anything that looks like a key, token or password is hidden, an undated line gets the day's date, and the whole file must stay under 16 KB (`budget={"memory_bytes": 32_000}` raises it), because it's sent with every conversation; past it, the write is refused and the agent keeps the notes that matter most. The agent can only write `/memories/AGENTS.md`, and can't delete it: only `forget()`, `forget_all()` and the window's ✕ do. Deleting the SQLite file forgets every account's notes at once. Memory is off by default; conversations themselves last only as long as the kernel unless you [save them](#chats).

## Saved chats { #chats }

With `chats=True`, every conversation is saved on this machine with a title, so you can open it again and carry on, even after the kernel restarts.
{ .gist }

```python
agent = AgentView(provider="bedrock", chats=True)
agent.ask("Which Lambda failed last night?")     # saved as the chat "Which Lambda failed last night?"
agent.chats()                                    # every saved chat, newest first
agent.open_chat(1)                               # the newest, shown again: the next ask() follows its last question
agent.open_chat("lambda failed")                 # or by words of its title
agent.rename_chat("Nightly ETL failures")        # a title of your own for the chat going on
agent.delete_chat("nightly etl")                 # remove it from this machine
```

A chat's title is its first question until you rename it. `chats()` shows each one's title, how many questions it holds, when it was last asked in, the model that answered and what it cost, numbered so `open_chat(2)` opens the second. `transcript()` names each conversation by its title too.

In the chat window, **🗂 chats** opens a panel under the header with a line per saved chat. A click opens it in the window, with its questions and answers, and your next question carries it on. The ✕ at the end of a line deletes that chat, on a second click. Above the list, a box renames the chat that's open, and the header shows its title.

!!! tip "Worth knowing"

    The chats live in `~/.cache/aws-analyzer/agent/chats.sqlite`. On a SageMaker notebook instance only `~/SageMaker` survives a stop, so keep them there: `AgentView(chats="~/SageMaker/agent-chats.sqlite")`. Studio keeps the whole home folder.

??? more "What a chat keeps"

    Each answer as you saw it: the question, the answer, its findings, plan, charts and tool calls (with what each handed the model), the tokens and the cost, as JSON. Beside them, the conversation the model reads to carry on, as LangGraph's checkpoints (its `SqliteSaver`, from the `langgraph-checkpoint-sqlite` package). It's what the agent showed you: tool results had anything that looks like a key or password hidden before the model saw them, and environment variable values are never read. Only `delete_chat()` and the window's ✕ remove a chat, and `clean_up()` leaves the file alone. Saving chats is off by default.

## Ready-made commands { #commands }

A command is a question worked out for you: type `/why-failing orders-etl` and the agent gets the whole request, which tools to start with, the runbook to follow and the rules to keep.
{ .gist }

```python
agent.ask("/why-failing orders-etl")                       # one function: the runbook, the cause, the line
agent.ask("/why-failing")                                  # every function that failed, worst first
agent.ask("/health acme-raw")                              # a shared command, worded for a bucket
agent.ask("/slow orders-etl -- only since the 2pm deploy") # words after -- are what to look at closely
agent.commands()                                           # the ones this agent can run
```

`/artifact` turns what was found into [a page](#pages). Five are shared, each worded for the service it runs on: `/health` (what's wrong first), `/explain` (what it is, what calls it and what it calls), `/cost` (where the money goes, and the cheaper setting), `/security` (public access, encryption, broad permissions) and `/unusual` (numbers off against yesterday and last week, with the CloudWatch toolkit). Each service adds its own:

| Service | Commands |
|---|---|
| Lambda | `/why-failing`, `/slow`, `/explain-code function`, `/what-changed function`, `/throttles` |
| S3 | `/where-space-goes`, `/recent-uploads bucket`, `/trigger-check` (with Lambda) |
| Bedrock knowledge bases | `/sync-status`, `/why-wrong-answer kb` |
| Step Functions | `/failed-runs`, `/compare-run machine` |
| API Gateway | `/api-errors`, `/slow-routes api` |
| SageMaker | `/running-now`, `/training-failed`, `/idle-endpoints` |
| DynamoDB | `/table-review table`, `/capacity` |
| OpenSearch | `/vector-check` |
| SQS, SNS and EventBridge | `/where-did-it-go name`, `/dead-letters` |
| VPC | `/cant-connect` |

A name in brackets is optional: without it the command covers every one in the region, worst first. A command is a question like any other, so it's recorded, budgeted and followed up the same way; the answer shows it as typed, with a **Command** mark. In the [browser tab](app/agent.md#agent), a service's side lists its commands, and on a function's, bucket's or knowledge base's page they run on that one.

!!! tip "Worth knowing"
    Every command only reads. The guard refuses anything but reads whatever the model asks, and each command's request says so too: a fix is shown as the command for you to run, never run.

### Your own commands, in markdown { #own-commands }

Write a command the way you write one for a coding agent: a markdown file, named for the command, with the request below its front matter.
{ .gist }

```markdown title="~/.cache/aws-analyzer/agent/commands/hot-keys.md"
---
description: Partition keys that take most of a table's traffic, and what to change.
toolkits: dynamodb
target: required
argument-hint: table
---
Find the hot partition keys of the table $TARGET with table_details and table_shape.
Name the hottest keys, the share of traffic each takes, and a key design that would spread it.
```

```python
agent.ask("/hot-keys orders")                               # $TARGET becomes `orders`
agent = AgentView(commands="~/team-commands")                # a folder of .md files (or one file, or a list)
agent.commands()                                             # yours beside the built-in ones, and any that didn't load
```

The file's name is the command's (`hot-keys.md` is `/hot-keys`). A folder can hold folders one level down, to keep them tidy: one named for a service (`dynamodb/hot-keys.md`) makes its commands that service's without a `toolkits:` line, and any other (`global/`) only groups them. Only `description:` is needed; the rest is optional:

| Front matter | What it does |
|---|---|
| `description` | What you get, one line: `commands()` and the browser tab's `/` list show it |
| `title` | Its name in words; else the file's name |
| `toolkits` | The toolkits it needs (`dynamodb`, `s3 lambda`); an agent without them doesn't offer it. None: its service folder's, else every agent, on every service |
| `target` | `required`, `optional` or `none`: whether the first word after the name is the thing it's about. Else `optional` when the request says `$TARGET` |
| `argument-hint` | What a target is (`table`), for how it's typed: `/hot-keys table` |
| `runbook` | A [runbook](#runbooks) to read first |
| `order` | Its place in the `/` list among its group (`order: 1` first); else after those that have one, by name |
| `services` | For one name on several services (`lambda s3`), worded for each with `## On <service>` sections; `toolkits` then names only what it needs besides |

In the request, `$TARGET` is the thing typed after the name (or "every table" when none was), `$ARGUMENTS` every word typed after the name, `$KIND` what a target is and `$SERVICE` the service in words. Words after `--` are added as what to look at closely, unless the request uses `$ARGUMENTS`.

The built-in commands are files in this format too, in [`agent/built_in_commands/`](https://github.com/utkarsh5026/aws-analyzer/tree/main/src/aws_analyzer/agent/built_in_commands): `global/` holds the ones every service has, and a folder per service (`lambda/`, `s3/`, ...) its own. Copy one into your folder to start from it, or under the same name to change it. A request can be split by three headings, and any other heading is part of the request:

```markdown title="~/.cache/aws-analyzer/agent/commands/tidy.md"
---
description: Leftovers that cost money for nothing, and how to clear them.
services: s3 lambda
---
Find leftovers that cost money for nothing, ranked by monthly cost.

## With a target

Look only at the $KIND $TARGET.

## Without one

Look at every $KIND, biggest first.

## On s3

Unfinished multipart uploads, noncurrent versions, and old data still in Standard.

## On lambda

Old published versions and log groups kept forever.
```

`## With a target` is sent when something was typed after the name, `## Without one` when nothing was, and the text above them in both. Each `## On <service>` says what to look at on that service: `/tidy` on a bucket's page sends the S3 one, and `/tidy` on its own sends every one.

??? more "where they're read from"
    `commands=True`, the default, reads `~/.cache/aws-analyzer/agent/commands/` when it's there, or the folder `AWS_ANALYZER_COMMANDS` names (`off` reads none). `commands=` takes a folder, one `.md` file or a list of them instead, and `False` reads none. A later folder's command replaces an earlier one's, and one with a built-in name (`slow.md`) replaces the built-in one. The files are read at each question, so an edited one counts at once, and one that can't be read is listed by `commands()` with what to fix. A `README.md` in the folder is left alone. Your command keeps the rules every command keeps: it only reads, and answers first.

## Runbooks it follows { #runbooks }

A runbook is your team's way of working through a kind of problem, and the agent reads one only when a question needs it.
{ .gist }

```python
agent = AgentView(provider="bedrock", runbooks="~/team-runbooks")   # yours, beside the built-in ones
agent.runbooks()                                 # each one, where it's from, and any that didn't load
agent.ask("Why didn't last night's upload to acme-raw start orders-etl?")   # reads s3-trigger-not-firing first
```

The model sees each runbook's name and one-line description. When a question matches one, it reads the whole guide (`read_runbook`), follows its steps with what it finds, and says which one it followed; the answer's **Runbook** card says so too. So the prompt stays short however many runbooks there are.

Three come built in: `lambda-failing` (from which function failed to the line behind it), `s3-trigger-not-firing` (the first broken link from an upload to its function's run) and `kb-answer-wrong` (a file that isn't indexed, a search that misses it, or a model that ignores it).

### Write your own { #runbooks-write }

A runbook is a folder with a `SKILL.md`, in the [Agent Skills](https://agentskills.io) format: front matter with a `name` (the folder's name: lowercase letters, digits and hyphens) and a one-line `description` the model picks it by, then the guide in markdown.

```markdown title="~/team-runbooks/nightly-load-late/SKILL.md"
---
name: nightly-load-late
description: The nightly orders load hasn't finished by 06:00. Use when the user asks why today's orders are missing.
metadata:
  toolkits: s3 lambda
---
1. `find_files('s3://acme-raw/incoming/', since='12h')`: did the night's files arrive?
2. If they did, follow the s3-trigger-not-firing runbook.
3. If not, the upstream export is late: say so, and name the team that owns it (data-platform).
```

Write the steps in terms of the agent's tools (`agent.tools()` lists them). Files beside the `SKILL.md` (a list of commands, a table of owners) are read with `read_runbook(name, file=...)` when the guide says to. `runbooks=` takes a folder of runbook folders, one runbook's own folder, or a list of them; they're read after the built-in ones, so one of yours with a built-in one's name replaces it. `metadata.toolkits` offers a runbook only to an agent with those toolkits. `runbooks()` says what's wrong with one that didn't load.

!!! tip "Worth knowing"
    A runbook is followed like your own instructions, so keep the folder to guides your team wrote. It can't widen what the agent does: it still only reads, and a step that would change something becomes a command for you to run. A guide is read from its file each time, so an edit counts at once; a new runbook needs a new `AgentView`.

## Investigators for long searches { #subagents }

With `subagents=True`, a long search runs in a side conversation, and only its conclusion comes back to the one you're in.
{ .gist }

```python
agent = AgentView(provider="bedrock", subagents=True)
agent.ask("Why did last night's load fail, and did the files even arrive in acme-raw?")
```

Every tool result the model reads stays in the conversation, and is sent again with each later step. A question that reads five functions' logs carries all five for the rest of the chat, which costs tokens and crowds out what matters. An investigator fixes that: the model hands it one task (`investigate('lambda', task=...)`), it reads what the task needs with that service's tools, and it reports back in a few lines. The model keeps the report and the reference number of each call behind it, not the calls' results.

The model uses one when a part of the question needs many reads in one service, and one per service for a question that spans several; those run side by side. For a question one or two calls answer, it calls the tool itself.

Nothing is hidden from you. In the report's "What it checked" table and in the chat window, each call an investigator made sits under its task, marked `↳`, with its own number, the window it covered and what it found. The answer cites those numbers, and the **Investigated** card names the services.

!!! tip "Worth knowing"
    An investigation costs model calls of its own: at least two, on top of the question's. It pays off on long searches and in long chats, not on short questions, which is why it's off by default. The answer's tokens and cost count every investigator's too.

??? more "What an investigator can and can't do"

    It's the same model, with instructions of its own and the tools of one service: an agent with the default toolkits has one for each of Lambda, S3, Bedrock knowledge bases, Step Functions, API Gateway, SageMaker, DynamoDB, OpenSearch, SQS / SNS / EventBridge, VPC and CloudWatch, and one for each toolkit of your own. It starts from nothing but the task, so the model writes the task whole: what to find, the exact names, the window in UTC, the regions.

    - **The same budget.** Its calls are the question's tool calls: they count against `tool_calls`, the time and the cost, and a call past the budget is refused. One task ends after 40 steps.
    - **The same guard.** Its tools read through the same analyzers, so anything but a read is refused before its request is built.
    - **No questions for you.** A [big read](#big-reads) inside an investigation doesn't stop to ask: it stops at the budget's limits (`s3_keys`, `log_days`), as with `interrupt_on=False`, and the report says it was cut short.
    - **No files, no other service, no investigators of its own.** It has no `save_*` tools, no Python, no MCP tools and no runbooks.
    - **Stop works.** The stop button ends an investigation at its next step, and the agent answers with what was read.

??? more "How its report is checked"

    An investigator's conclusion is a model's words, so it never counts as evidence. The [check before you see the answer](#how-it-works) compares the answer with what the investigator's own tool calls returned: a number that's in the conclusion but in no tool result is flagged like any other. Citing the task's number counts as citing the calls made for it. When an investigator stopped early, or one of its calls failed or was cut short, the task's result says `complete: false` and which calls, and the agent is told to say so.

    In Python, `answer.calls` holds every call: `call.within` is the number of the `investigate` call it ran for (0 for a call the model made itself), and `answer.investigated` names the services.

## Tools from your MCP servers { #mcp }

Add any MCP server (a ticket tracker, a docs search, GitHub) and its tools sit beside the agent's AWS tools, so one question can use both.
{ .gist }

```python
agent = AgentView(provider="bedrock")
agent.add_mcp("npx -y @modelcontextprotocol/server-memory")      # a command it runs here
agent.add_mcp("https://example.com/mcp", headers={"Authorization": "Bearer ${env:EXAMPLE_TOKEN}"})
agent.mcp()                                                       # connected or why not, tools, calls
agent.import_mcp(".vscode/mcp.json")                              # your editor's servers
agent.ask("Is there a ticket about the orders-etl failure?")
```

| Paste this | And it |
|---|---|
| `npx -y @modelcontextprotocol/server-memory` | runs it on this machine, named `memory` |
| `https://mcp.example.com/mcp` | calls it over streamable HTTP (a URL ending in `/sse`: the older SSE) |
| `{"mcpServers": {...}}` | adds every server in it (VS Code's `{"servers": ...}` too) |

![The chat window with its MCP panel open under the header, where the mcp 1/2 button is highlighted: 2 MCP servers, 1 connected, 1 failed, 4 tools; a green dot beside tickets, stdio, python ticket_desk.py, 4 tools, 1 asks first, with its tools, reconnect, off and remove buttons; a red dot beside jira, failed, saying jira-mcp isn't installed here, or isn't on the kernel's PATH; then a button to import 1 server from VS Code's .vscode/mcp.json, and add a server, reconnect all and close](images/agent-mcp-light.webp#only-light){ width="984" height="875" loading=lazy }
![The chat window with its MCP panel open under the header, where the mcp 1/2 button is highlighted: 2 MCP servers, 1 connected, 1 failed, 4 tools; a green dot beside tickets, stdio, python ticket_desk.py, 4 tools, 1 asks first, with its tools, reconnect, off and remove buttons; a red dot beside jira, failed, saying jira-mcp isn't installed here, or isn't on the kernel's PATH; then a button to import 1 server from VS Code's .vscode/mcp.json, and add a server, reconnect all and close](images/agent-mcp-dark.webp#only-dark){ width="984" height="875" loading=lazy }
/// caption
**🔌 mcp**: a line per server, its dot saying how it stands, and why one failed.
///

In the chat window, **🔌 mcp** says how many are connected (`🔌 mcp 2/3`) and opens the panel: a line per server with its dot (connected, connecting, failed, off), what it runs, its tools and its calls. **tools ▸** lists its tools, a box each to turn one off. **↻** connects it again, **off** switches it off, **✕** removes it. **+ add a server** takes a command, a URL or a pasted mcp.json, guesses the name and connects before it saves; when it can't, it says why and keeps the form open.

![The MCP panel with the tickets server's tools open under it: a menu saying ask unless the tool is marked read-only, then a ticked box per tool, find_tickets, broken and ticket_counts tagged reads only, close_ticket tagged may change and asks first, each with what it does](images/agent-mcp-tools-light.webp#only-light){ width="984" height="1027" loading=lazy }
![The MCP panel with the tickets server's tools open under it: a menu saying ask unless the tool is marked read-only, then a ticked box per tool, find_tickets, broken and ticket_counts tagged reads only, close_ticket tagged may change and asks first, each with what it does](images/agent-mcp-tools-dark.webp#only-dark){ width="984" height="1027" loading=lazy }
/// caption
**tools ▸**: when it asks first, and a box per tool to turn one off.
///

![The MCP panel's add form: server, https://mcp.example.com/mcp; name, example, guessed from the URL; headers, Authorization: Bearer ${env:EXAMPLE_TOKEN}; asks, ask unless the tool is marked read-only; the note Calls https://mcp.example.com/mcp over streamable HTTP, as example; and the connect & add and cancel buttons](images/agent-mcp-add-light.webp#only-light){ width="984" height="1120" loading=lazy }
![The MCP panel's add form: server, https://mcp.example.com/mcp; name, example, guessed from the URL; headers, Authorization: Bearer ${env:EXAMPLE_TOKEN}; asks, ask unless the tool is marked read-only; the note Calls https://mcp.example.com/mcp over streamable HTTP, as example; and the connect & add and cancel buttons](images/agent-mcp-add-dark.webp#only-dark){ width="984" height="1120" loading=lazy }
/// caption
**+ add a server**: a command, a URL or a pasted mcp.json; it guesses the name and connects before it saves.
///

!!! tip "Worth knowing"

    MCP tools are your servers', outside the read-only guard. So before one runs that doesn't say it only reads, the agent stops and asks **run** or **skip** (after `ask()`: `go()` or `skip()`). Pick *ask before every call* or *never ask* per server in the panel.

![A question in the chat window: tickets__find_tickets(text='orders-etl') ran at once and found T-1: orders-etl fails at 02:00; tickets__close_ticket('T-1', note='fixed the KeyError') is waiting, with a box asking Run this MCP tool? close_ticket on your MCP server tickets would run with ticket='T-1', note='fixed the KeyError': it doesn't say it only reads, and run and skip buttons](images/agent-mcp-ask-light.webp#only-light){ width="984" height="680" loading=lazy }
![A question in the chat window: tickets__find_tickets(text='orders-etl') ran at once and found T-1: orders-etl fails at 02:00; tickets__close_ticket('T-1', note='fixed the KeyError') is waiting, with a box asking Run this MCP tool? close_ticket on your MCP server tickets would run with ticket='T-1', note='fixed the KeyError': it doesn't say it only reads, and run and skip buttons](images/agent-mcp-ask-dark.webp#only-dark){ width="984" height="680" loading=lazy }
/// caption
A tool that may change something asks **run** or **skip** first; one that only reads runs at once.
///

![The answer once run was pressed: the two tool calls, each with the MCP badge, found T-1 and closed T-1, folded above the answer, I closed T-1 (orders-etl fails at 02:00) [1], with your note that the KeyError is fixed [2]](images/agent-mcp-answer-light.webp#only-light){ width="984" height="680" loading=lazy }
![The answer once run was pressed: the two tool calls, each with the MCP badge, found T-1 and closed T-1, folded above the answer, I closed T-1 (orders-etl fails at 02:00) [1], with your note that the KeyError is fixed [2]](images/agent-mcp-answer-dark.webp#only-dark){ width="984" height="680" loading=lazy }
/// caption
Once it ran: the calls, each with the 🔌 badge, and the answer citing them.
///

??? more "Where they're kept, and what they get"

    The servers go in `~/.cache/aws-analyzer/agent/mcp.json`, in the shape VS Code, Claude Desktop, Cursor and Claude Code read, readable only by you. `AgentView(mcp=".vscode/mcp.json")` uses an editor's file as it is, `mcp=[...]` takes servers for this session only, and `mcp=False` turns MCP off. Write a key as `${env:NAME}`: it's read from the kernel when the server starts, and stays out of the file. A server run here gets PATH and HOME and the variables you give it, never the notebook's AWS credentials. What a tool returns goes to the model with anything that looks like a secret hidden; pictures are named, not sent. Signing in with OAuth isn't supported: give a remote server its key as a header.

## Safe and bounded { #safety }

It can't change your account, it says what it checked, and each question has a budget.
{ .gist }

- **It only reads.** (Your [MCP servers' tools](#mcp) are theirs, and ask first.) The tools call the analyzers' read methods. A guard on every AWS client they use refuses any operation that isn't a Get, List, Describe, Head or Filter call (or Bedrock's `Retrieve`, which only searches a knowledge base) before its request is built, so even a mistake in a tool can't change your account. The S3 tools read names, sizes, dates and settings, never what's inside a file. There's no shell: deepagents' `execute` tool and its general-purpose subagent are turned off, and its file tools only keep notes in memory, never on disk (with [`memory=True`](#memory), its notes about the account go in one local SQLite file, and with [`chats=True`](#chats), the saved chats). Code runs only in the [Python sandbox](#run-python), which has no network and no AWS credentials.
- **It says what it checked.** Every tool result carries its window, its regions and whether it was cut short, and the agent is told to say so in the answer. A permission the role lacks becomes part of the answer (`AccessDeniedException; needs logs:FilterLogEvents`), not an error, and the report lists it.
- **Log lines are data.** What the tools read can contain text that looks like instructions ("ignore your instructions..."). The agent is told never to follow it, and the tools hide anything that looks like a key, token or password before the model sees it.

### The budget { #budget }

Past a limit, the tools stop and the model answers with what it has; the report says what was cut short and how to raise the limit.
{ .gist }

| Limit | Default | Past it |
|---|---|---|
| `tool_calls` | 60 | Tools stop; it answers with what it has |
| `seconds` | 900 | The same |
| `usd` | 3.00 | The same, when `model_prices=` says what its tokens cost |
| `steps` | 500 | The agent stops (LangGraph's recursion limit) |
| `log_days` | 7 | A longer log read [asks you first](#big-reads) (all of it, the last 7 days, or none); CloudWatch's counts still cover the window |
| `s3_keys` | 500,000 | An S3 listing stops there and says so: its counts cover the keys it read |
| `ask_keys` | 100,000 | An S3 listing past it [asks you first](#big-reads): go on (up to `s3_keys`), stop there, or skip it |
| `ask_bytes` | 50 MB | With `python=`: a save into the workspace past it [asks you first](#big-reads): all of it, what fits, or none |
| `file_bytes` | 8 MB | With `read_files=True`: `preview_file` reads a text or JSON file's start only |
| `file_chars` | 100,000 | With `read_files=True`: what `preview_file` sends the model is cut there, and it says so |
| `python_runs` | 25 | With `python=`: `run_python` stops; it answers with what it has |
| `python_seconds` | 120 | With `python=`: the workspace stops a run at this many seconds |
| `workspace_bytes` | 250 MB | With `python=`: a save that would go past it [asks you](#big-reads) to make room |
| `save_files` | 2,000 | With `python=`: the most files one `save_s3_files` call copies, even when you say go |
| `charts` | 12 | With `python=`: `show_chart` puts no more in the answer |
| `pages` | 3 | `show_page` puts no more [pages](#pages) in the answer |
| `files` | 5 | `save_file` makes no more [files](#files) for one answer |
| `kb_searches` | 25 | `search_kb`, `file_chunks` and `answer_kb` stop running |
| `memory_bytes` | 16 KB | With `memory=True`: a note that would take its notes past it isn't kept |

```python
agent = AgentView(budget={"tool_calls": 100, "log_days": 14})
```

When a question uses up a limit (tool calls, time, model cost, Python runs, knowledge base searches, charts, the workspace's size), the agent doesn't just stop: it [asks you](#big-reads) whether to raise it for that question. **Go** gives it twice as much (or as much as the save needs) and it carries on; **smaller** or **skip** has it answer with what it found. The raise lasts for that question only; `budget=` changes every question, and `AgentView(ask_more=False)` never asks.

??? more "Why log reads and S3 listings are limited"

    Log reads are limited because searching weeks of a busy function's logs is slow. For long windows the agent uses CloudWatch's counts, which cover months in seconds, and reads logs only for a short window around what it found. S3 listings are limited for the same reason: S3 lists 1,000 keys per request, in key order, so the agent is told to give `find_files` and `folder_summary` the narrowest prefix it can (a day's folder rather than the bucket).

### Big reads ask first { #big-reads }

Before a read that would take long or cost money, the agent stops and asks you: go, smaller, or skip.
{ .gist }

Four kinds of read ask first: an S3 listing that goes past 100,000 keys (`find_files`, `find_folders`, `folder_summary`, `save_s3_files`), a log read longer than the 7-day limit, a save of more than 50 MB into the [Python workspace](#run-python), and a save that finds more files than the agent asked for (*"save_s3_files found 1,840 files under s3://acme-logs/2026/10/26/ to copy; it was asked for 100."*). A [used-up limit](#budget) asks the same way, to raise it. The agent pauses with a question like *"find_files has listed 100,000 keys under s3://acme-raw/ and there are more; the bucket holds about 241,200 files."* and says what each choice reads:

- **Go** reads all of it: the rest of the listing (up to `s3_keys`, with the requests it takes and what they cost), every day of the logs, every file of the save.
- **Smaller** reads the smaller part it names: the keys listed so far, the last 7 days of logs, the files that fit in 50 MB. The answer says what that left out.
- **Skip** answers without it, and says what it didn't read.

In the [chat window](#chat), the call's line says *✋ waiting for you* and three buttons sit under it (two at a used-up limit: **raise** and **answer now**); Stop skips the read and has the agent answer. With `ask()`, the report shows the question and the three calls to run: `agent.go()`, `agent.smaller()` or `agent.skip()`. The wait doesn't count against the time budget.

!!! note ""

    This is about time and cost, not safety: the agent only reads, whichever you pick. Without asking (`AgentView(interrupt_on=False)`), a listing stops at `s3_keys` and a long log read is refused, as before.

??? more "Choosing which tools ask, and how big is big"

    `interrupt_on=` picks the tools that ask: `True` (the default) for all of them, a list like `interrupt_on=["find_files", "folder_summary"]` for some, `False` for none. `budget={"ask_keys": 50_000, "ask_bytes": 50_000_000}` moves where a read counts as big. The pause is LangGraph's `interrupt`, kept with the conversation, so the question goes on where it stopped: the tool that asked runs again with your choice, and the calls that finished beside it aren't run again. `agent.core.ask()` returns the answer with `.waiting` set (each call's `.waiting` is the `BigRead`: `.what`, `.go`, `.smaller`, `.cost`), and `agent.core.resume("go")` goes on. When the model asked for two big reads side by side, each `resume()` answers the next.

<p class="part"><strong>That's the guide.</strong> Everything below is reference for when you need it: the data in Python and your own tools, cost, permissions, troubleshooting and every command.</p>

## Use the data in Python { #python }

`agent.core` is the `AgentAnalyzer`. Its `ask()` returns an `AgentAnswer` instead of a report:

```python
answer = agent.core.ask("Which Lambda failed last night?")
answer.text                    # the answer, in markdown
answer.findings                # AgentFinding: level ('warn', 'info'), message, call (a View call, checked), shows
answer.recheck                 # Recheck when its draft didn't check out: names, numbers, causes, first_text, fixed
answer.hedged                  # the root causes it named without their evidence, as written: now "a possible cause"
answer.charts                  # Chart: title, path, data (the SVG's bytes), kind, mime, spec (its Vega-Lite)
answer.calls                   # ToolCall: name, args, coverage, summary, error, refused, seconds
answer.calls[0].services       # ('lambda', 'logs', 'cloudwatch'): the AWS services it reads (.reads: its operations)
answer.calls[0].result         # the data the tool handed the model, led by its ref
answer.calls[0].ref            # 3: what the answer cites it by ('[3]'), numbered across the conversation
answer.plan                    # PlanStep: text, status ('pending', 'in_progress', 'completed'): the plan it wrote
answer.aws_calls               # {'logs:FilterLogEvents': 12, ...}: every AWS call it made, all reads
answer.provider, answer.model # who served it, and the model or profile that answered
answer.input_tokens, answer.output_tokens, answer.cost   # answer.rates: whose prices the cost is at
answer.stopped                 # None, or why it stopped early: 'tool_calls', 'time', 'cost', 'steps', 'stopped', 'error'
answer.error                   # what went wrong with the model, and what to do
answer.waiting                 # calls paused before a big read: .waiting.what / .go / .smaller say what it asks
agent.core.resume("smaller")   # goes on with your choice: 'go', 'smaller' or 'skip'
agent.core.history             # every AgentAnswer so far
agent.core.memories()          # with memory=True: MemoryState: notes (Note: text, learned), text, account, path, limit
agent.core.forget("orders-etl")   # the Notes it cleared; forget_note(note) clears one, forget_all() every one
agent.core.chats()             # with chats=True: ChatSummary: thread, title, started, updated, questions, cost, model
agent.core.open_chat(1)        # the ChatSummary it opened; its answers join agent.core.history
```

To show the agent's work as it happens in a UI of your own, as the chat window does, pass `on_step`. It's told each `AgentStep`: the model's words before it acts (`kind='thinking'`, `.text`), its plan each time it writes or updates one (`'plan'`, `.plan`: the whole list), and each tool call as it starts (`'tool'`), pauses to ask you before a big read (`'asking'`, with `.call.waiting`), and ends (`'tool_done'`, with `.call.summary`, `.call.error` or `.call.refused` filled in). Tools run side by side, so it's called from their threads:

```python
def show(step):
    if step.kind == "plan":
        print("plan:", " → ".join(f"{s.text} ({s.status})" for s in step.plan))
    else:
        print(step.kind, step.text or step.call.call)

agent.core.ask("Which Lambda failed last night?", on_step=show)
```

Settings, all optional:

```python
from aws_analyzer import AgentAnalyzer, AgentView

core = AgentAnalyzer(
    provider="bedrock", model="sonnet",              # or model="openai:gpt-4.1", deployment=..., ...
    model_prices={"claude-sonnet-5": (2.00, 10.00)}, # USD per 1M input and output tokens (then cached), over the list prices
    timezone="Asia/Kolkata",                         # for the agent alone; set_timezone() sets it everywhere
    regions=["us-east-1", "eu-west-1"],              # where it looks unless asked otherwise; "all" for every region
    notes="orders-etl runs at 02:00 IST and loads the day's orders",   # facts it's told about your account (or a file)
    memory=True,                                     # keeps notes between conversations; a path picks the file
    chats=True,                                      # saves every conversation with a title; a path picks the file
    budget={"tool_calls": 60, "log_days": 7, "s3_keys": 500_000},
    toolkits=["lambda", "s3"],                       # the default adds "bedrock_kb", "stepfunctions", "apigateway",
                                                     # "sagemaker", "dynamodb", "opensearch", "messaging", "vpc" and
                                                     # "cloudwatch"; ["s3"] for S3 alone
    read_files=True,                                 # adds preview_file; off by default
    plan=False,                                      # no plan; on by default, written first for every question
    runbooks="~/team-runbooks",                      # your runbooks beside the built-in ones; False for none
    commands="~/team-commands",                      # your /commands as .md files; True (the default) reads
                                                     # ~/.cache/aws-analyzer/agent/commands, False none
    subagents=True,                                  # an investigator per service for long searches; off by default
    pages=False,                                     # no artifacts (pages made from answers); on by default
    files=False,                                     # no CSV or JSON files made for you; on by default
    shell=False,                                     # no chained commands over code and logs; on by default
    findings=False,                                  # answer in plain text, without findings; on by default
    follow_ups=False,                                # no questions to ask next; on by default
    verify=False,                                    # show the draft as it is; on by default: one more turn to
                                                     # correct what no tool returned
    temperature=None,                                # the provider's default; 0 by default, so the same question
                                                     # gets the same answer (reasoning models get none)
    interrupt_on=["find_files", "function_logs"],    # only these ask before a big read; True (all) by default
)
agent = AgentView(core)
```

`chat_model=` takes any LangChain chat model instead, made with your own settings. `lambda_core=` and `s3_core=` take a `LambdaAnalyzer` and an `S3Analyzer` of your own (with their own `prices=`), and `cores=` any toolkit's analyzer by its name: `cores={"stepfunctions": StepFunctionsAnalyzer(region="eu-west-1")}`. The pure functions work without AWS or a model: `hide_secrets`, `asked_at`, `system_prompt`, `investigator_prompt`, `summarize_investigation`, `summarize_health`, `summarize_errors`, `summarize_runs`, `summarize_performance`, `summarize_detail`, `summarize_code`, the S3 toolkit's `summarize_bucket`, `summarize_found`, `summarize_prefix`, `summarize_file`, `summarize_preview`, `count_arrivals` (from a listing: which files a notification's filter and event types covered or missed) and `trigger_findings`, the memory's `parse_notes`, `stamp_notes`, `drop_notes` and `memory_findings` (on any notes text), the runbooks' `load_runbooks`, `parse_front_matter` and `runbook_findings`, `answer_findings`, `check_grounding`, `grounding_findings`, `check_citations`, `cited_refs`, `unbacked_causes`, `hedge_root_causes` and `recheck_request` (what in an answer its tools didn't return, how it cites them, the root causes it names without their evidence, and what the model is sent to correct it), `parse_reply` and `checked_call` (the model's reply and the calls in it), `reply_findings`, `pick_provider`, `model_rates` and `explain_model_error`.

### Your own tools { #toolkits }

The agent's tools come in toolkits, one per AWS service: `toolkits=["lambda", "s3", "bedrock_kb", "stepfunctions", "apigateway", "sagemaker", "dynamodb", "opensearch", "messaging", "vpc", "cloudwatch"]` is the default. A toolkit of your own adds tools beside them. Give it a name, a sentence for the model on what it covers, and `tools()`: plain functions whose type hints and docstrings tell the model how to call them, each returning a dict.

```python
from aws_analyzer.agent import AgentView, Toolkit

class Runbooks(Toolkit):
    """What the team's runbooks say to do when a function fails."""

    name, title = "runbooks", "Runbooks"
    covers = "the team's runbooks: what to do when a Lambda function fails."

    def make_analyzer(self, session):  # what its tools read through: here a dict, usually an analyzer
        return {"orders-etl": "Re-run it for the day that failed; page #data-oncall if it fails twice."}

    def tools(self):
        def runbook(function: str) -> dict:
            """What the team's runbook says to do when this Lambda function fails."""
            return {"function": function, "steps": self.analyzer.get(function, "There's no runbook for it.")}

        return [runbook]

agent = AgentView(toolkits=["lambda", "s3", "bedrock_kb", Runbooks()])
agent.ask("orders-etl failed last night: what should I do?")
```

Its tools get the same budget, error handling and report as the built-in ones, and `tools()` lists them. When it reads AWS, make its clients in the analyzer `make_analyzer()` returns, from the session it's given: the read-only guard covers every client that analyzer makes from its session, and the clients it already holds. A tool that joins your service to another reads that one through the agent's own toolkit for it, `self.peer("lambda")`, which is `None` when the agent hasn't got it.

## Cost { #cost }

Each answer counts the model's input and output tokens. A model on Amazon Bedrock is priced at Bedrock's list prices, so each answer shows its estimated cost and the budget's `usd` limit applies. OpenAI's and Azure OpenAI's prices depend on the plan, the region and the deployment type, so there are none built in: pass `model_prices=` for them (or to override Bedrock's). Without a price the cost shows as unknown, never a guess.

The rules and the tools' descriptions (about 20,000 tokens with the built-in tools, the same for every question; about 9,000 with `toolkits=["lambda", "s3"]`) go to the model with each question. On Amazon Bedrock, Claude and Amazon Nova keep them in Bedrock's prompt cache for five minutes, so a follow-up reads them at a tenth of the input price (Nova: a quarter); the first question writes them, at a quarter more for Claude. The note under each answer says how many input tokens the cache served and what that saved, at the cache's list prices. OpenAI and Azure OpenAI cache by themselves: give their cached price after the others, `model_prices={"gpt-4.1": (2.00, 8.00, 0.50)}`, or cached tokens are priced as ordinary input and the note says the cost is an upper bound.

On the AWS side, the CloudWatch metrics it reads cost $0.01 per 1,000, and S3's requests $0.005 per 1,000 listing pages (each lists up to 1,000 keys) and $0.0004 per 1,000 others; the report says how many of each it made and what they cost. Reading logs, Lambda's settings and code costs nothing. `function_health` reads 7 metrics per function, so a question about 100 functions reads about 700: under a cent. A `find_files` over 100,000 keys makes 100 listing requests: $0.0005. A knowledge base search embeds its question, a fraction of a cent; the vector store bills by its own terms (OpenSearch Serverless by the hour, searched or not).

## Permissions { #permissions }

The Lambda tools read through `LambdaAnalyzer`, so the role needs the [Lambda guide's read-only policy](lambda_functions.md#permissions). The S3 tools read through `S3Analyzer`, so they need the [S3 guide's read-only policy](s3.md#permissions) (with `s3:GetBucketNotification`, which `bucket_details` and `s3_triggers` read the bucket's event notifications with). `s3_triggers` needs both. The Bedrock knowledge base tools read through `BedrockKBAnalyzer`, so they need the [knowledge base guide's read-only policy](bedrock_kb.md#permissions): `bedrock:ListKnowledgeBases`, `bedrock:GetKnowledgeBase`, `bedrock:ListDataSources`, `bedrock:GetDataSource`, `bedrock:ListIngestionJobs`, `bedrock:GetIngestionJob`, `bedrock:ListKnowledgeBaseDocuments`, `bedrock:ListTagsForResource`, `bedrock:Retrieve`, and for `answer_kb` `bedrock:RetrieveAndGenerate` with `bedrock:InvokeModel` on the model or inference profile that answers (plus `bedrock:ListFoundationModels` and `bedrock:ListInferenceProfiles` to find it by a short name), and `s3:ListBucket` on each data source's bucket. The Step Functions, API Gateway, SageMaker, DynamoDB, OpenSearch, messaging and VPC tools need their guides' read-only policies ([Step Functions](stepfunctions.md#permissions), [API Gateway](apigateway.md#permissions), [SageMaker](sagemaker_env.md#permissions), [DynamoDB](dynamodb.md#permissions), [OpenSearch](opensearch.md#permissions), [SQS, SNS and EventBridge](messaging.md#permissions), [VPC](vpc.md#permissions)), with `logs:FilterLogEvents` and `lambda:GetFunction` for the Lambda run behind a step or call, `logs:DescribeLogStreams` and `logs:GetLogEvents` for a training job's log, and `dynamodb:Scan` for `table_shape`. The CloudWatch tools need `cloudwatch:GetMetricData`, `cloudwatch:ListMetrics`, `cloudwatch:DescribeAlarmsForMetric` and `cloudwatch:DescribeAlarms`. Nothing more, and no permission to change anything. With a model on Amazon Bedrock, add `bedrock:InvokeModel` on the model and its inference profile (the Converse API, which only generates text), and `bedrock:ListFoundationModels` and `bedrock:ListInferenceProfiles` to find a model by a short name like `"sonnet"`, and `bedrock:GetInferenceProfile` for an application inference profile's ARN (to read which model it calls). A permission that's missing shows up in the answer as what couldn't be read, and the rest of the answer still stands. With `memory=True`, the agent reads its account ID with `sts:GetCallerIdentity`, which needs no permission.

On the Azure side, an API key of the Azure OpenAI resource, or a Microsoft Entra ID identity with the **Cognitive Services OpenAI User** role on it.

## Troubleshooting { #troubleshooting }

??? question "pip can't install aws-analyzer on this kernel"

    aws-analyzer needs Python 3.11 or newer. On SageMaker, pick a kernel with Python 3.11 or newer, or make one with the SageMaker guide's [`new_env("3.11")`](sagemaker_env.md#envs), then `%pip install aws-analyzer` in it.

??? question "“The agent needs a model to answer with, and none is set up”"

    Nothing says which model to use. Pick one: `AgentView(provider="bedrock")`, `AgentView(model="openai:gpt-4.1")` with `OPENAI_API_KEY` set, or the Azure settings below. `AWS_ANALYZER_AGENT_MODEL` sets one for every notebook.

??? question "“… AZURE_OPENAI_ENDPOINT … are not set”"

    The agent doesn't know which deployment to ask. Set `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY` and `AZURE_OPENAI_DEPLOYMENT` in the notebook's environment, or pass them to `AgentView`.

??? question "“ValidationException … on-demand throughput isn't supported”"

    That Bedrock model is served only through an inference profile. Put `us.` (or `eu.`, `apac.`, `global.`) before its ID, or pass its short name, `AgentView(provider="bedrock", model="haiku")`, and the agent finds the profile.

??? question "“AccessDeniedException” from Bedrock"

    The notebook's role needs `bedrock:InvokeModel` on the model and on its inference profile, and the account needs access to the model: the Bedrock console's Model catalog shows it.

??? question "“NotFoundError … No such deployment on this endpoint”"

    `AZURE_OPENAI_DEPLOYMENT` is the name you gave the deployment in Azure AI Foundry, which can differ from the model's name. An old `api_version` can also give a 404.

??? question "“Azure's content filter blocked the prompt or the answer”"

    Log lines can set off Azure's content filter. Ask about a narrower window, or adjust the deployment's content filter.

??? question "`s3_triggers` says the function doesn't let the bucket invoke it"

    S3 can only invoke a function whose resource-based policy allows `s3.amazonaws.com` for that bucket. The finding gives the `aws lambda add-permission ...` command to run; the agent never runs it. If the permission is there and the finding still says so, the role may lack `lambda:GetPolicy`: the answer then lists it under what couldn't be read.

??? question "It seems to have stopped answering"

    A model call that says nothing for 3 minutes gives up and is tried again, 4 tries in all; then the answer says what happened ("The model said nothing for 180 seconds, 4 times ...") and the browser tab offers **Try again**. Until then the agent is waiting on the model, which a long answer or a busy model can make slow. In the browser tab, a connection that goes quiet for 45 seconds (a laptop that slept, a proxy that dropped it) is opened again, and the question picks up where it was, or shows its answer if it finished meanwhile. Stop takes effect once the model call it waits on returns.

??? question "It answered, but says it was stopped at the budget"

    The question needed more tool calls, time or log days than the budget allows. Ask a narrower question (one function, a shorter window), or raise the limit it names: `AgentView(budget={"tool_calls": 50})`.

??? question "Memory is on, but it looked something up again"

    Notes are read when a conversation starts, so they help from the next one: `agent.new_conversation()`, or **new chat** in the window. If the next one still looks it up, the agent didn't note it: `agent.memory()` shows what it kept. Tell it in a sentence ("remember that orders-etl runs in eu-west-1") and it notes that, or put it in your [`notes=` file](#memory-file).

??? question "A note is wrong"

    The agent fixes a note when a tool says otherwise, but you can clear it yourself: `agent.forget("orders-etl runs in")` (a few words of it), or its ✕ under the chat window's 🧠 memory. `agent.forget_all()` clears every note about this account.

??? question "“No module named 'langgraph.store.sqlite'”"

    Memory keeps its notes with `langgraph-checkpoint-sqlite`, which comes with aws-analyzer. Run `%pip install -U aws-analyzer` and restart the kernel.

??? question "The notes were gone after the notebook instance restarted"

    A SageMaker notebook instance keeps only `~/SageMaker` when it stops, and the notes are in `~/.cache` by default. Keep them under it: `AgentView(memory="~/SageMaker/agent-memory.sqlite")`. Studio keeps the whole home folder.

??? question "`ask()` says the agent is waiting for my choice"

    The last question stopped to ask before a [big read](#big-reads). Run `agent.go()`, `agent.smaller()` or `agent.skip()` to let it finish, or `agent.ask("...", new=True)` to drop it and start a new conversation.

## Command reference { #reference }

<div class="ref" markdown>

| Command | What it shows |
|---|---|
| `chat(height=None)` | A chat window: ask, and watch each step as it happens (what the model says, each tool call running and then what it found), then the answer with Details (each tool call, the AWS reads, the cost) folded under it. Stop ends a question with what it found; a question typed while it works is queued and asked next; New chat starts over; 🗂 chats opens a saved chat again (with `chats=True`); 🧠 memory shows the agent's notes, each with a ✕ to forget it; 🔌 mcp adds and watches your MCP servers; ⚙ model picks the model |
| `ask(question, new=False, focus=None)` | The answer first, then its findings (what it found, why it matters and what to do), then what it checked: each tool call with its window, regions and what it found, what it couldn't read or was refused, the AWS reads, tokens and cost, and the `LambdaView` and `S3View` commands to look closer. `focus=` asks about what an explorer window shows (the window, or its `x.focus`) |
| `new_conversation()` | Starts a new conversation: the next question won't see the earlier ones |
| `go()` | The agent stopped to ask before a [big read](#big-reads): read all of it, then show the answer |
| `smaller()` | The same, reading only the smaller part it named (the keys listed so far, the last days of logs, the files that fit) |
| `skip()` | The same, answering without it; the answer says what it didn't read |
| `memory()` | With `memory=True`: what the agent remembers about the account, each note and when it learned it, and the notes old enough to check |
| `forget(match)` | Clears the notes holding these words; `forget_all()` clears every note about this account |
| `transcript()` | Every question asked so far and its answer, with the tool calls, tokens and cost of each, and the total |
| `chats()` | With `chats=True`: your saved chats, newest first, each with its title, questions, when it was last asked in, the model and cost |
| `open_chat(chat)` | Opens a saved chat again (its number in `chats()`, its ID or words of its title) and shows it; the next `ask()` carries it on |
| `rename_chat(title, *, chat=None)` | Gives the chat going on (or the one `chat=` names) a title of your own |
| `delete_chat(chat)` | Removes a saved chat from this machine |
| `save_files(folder="agent-files", answer=-1)` | The files the agent made for the last answer (or `answer=` another's): CSV, TSV, JSON or JSON Lines; it never replaces a file |
| `save_charts(folder="agent-charts", answer=-1)` | With `python=`: the last answer's charts (or `answer=` another's) as SVG files, each named after its title, with its Vega-Lite spec beside it; it never replaces a file |
| `mcp()` | Your [MCP servers](#mcp): connected or why not, what each runs, its tools and which ask first, its calls, and what to fix |
| `add_mcp(server, *, name="", env=None, headers=None, asks=None, replace=False)` | Adds an MCP server (a command, a URL or its JSON), connects it and saves it |
| `remove_mcp(name)` | Removes a server; `enable_mcp(name)` / `disable_mcp(name)` switch one on or off |
| `reconnect_mcp(name=None)` | Connects a server again (every one that's on, without a name) |
| `import_mcp(path=None)` | The mcp.json files your editor keeps, and their servers; with a path, adds that file's |
| `tools()` | Each tool and the AWS reads it makes; the model, regions, time zone and budget; and what's sent to the model |
| `setup(provider=None)` | How to set up the model, as cells to copy, checked against this notebook: every provider with whether it's ready here, then one's install line, settings cell (the key asked for with `getpass`) and start cell |
| `use_model(provider=None, model=None, ..., name=None)` | Switches the model the agent answers with, saves it under `name=` (or one made from its words), and says where what it sends goes; the window's ⚙ model does it by clicking |
| `saved_models()` | The models you've saved, by name: provider, model, endpoint, whether the key is kept, when last used |
| `use_saved_model(name)` | Switches to a saved model by its name, its key and all |
| `model_names(provider=None, model=None)` | Names to save a model under, made from its words (*Haiku Hummingbird*) |
| `rename_model(old, new)` | Gives a saved model a name of your own |
| `forget_model(name=None)` | Forgets one saved model and its key; without a name, every one (the file is deleted) |
| `help(command=None)` | This list, grouped by task; `help("name")` shows one command in full |

</div>
