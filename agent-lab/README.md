# Agent Lab

A site of its own that tests [aws-analyzer](../README.md)'s agent on your AWS account as it is right now, and shows you
everything as it happens.

It's a separate project: aws-analyzer never imports it, isn't shipped with it and doesn't link to it. The lab installs
aws-analyzer the way anyone would, because its agent is what's being tested.

![A test that has ended: 7 of 8 answers right, why the other one is wrong, every question on one time chart, and that answer followed from the account through what its tools returned to what it said](images/end.webp)

## Try it

One command, from the repository's root. It tests the agent on your own account, and only reads it:

```bash
make lab                                  # ARGS="--region eu-west-1 --profile dev" for another region or profile
make lab ARGS="--demo"                    # a made-up account with a scripted model: no AWS account, no key
```

The first time, it installs what it needs into a folder of its own (`.agent-lab/`); after that it starts at once.
Without make (Windows), it's `python makefile.py lab`. To install it into an environment of yours instead:

```bash
pip install -e ".[demo]" -e agent-lab
agent-lab                                 # the same options: --demo, --region, --profile, --port
```

Open the link it prints. If the agent has no model yet, the first page asks for one (Amazon Bedrock, OpenAI, Azure
OpenAI, Anthropic, ...). Fill in the sentence, starting with what to ask about (your
Lambda functions, S3 buckets, Step Functions state machines, API Gateway APIs, DynamoDB tables or Bedrock knowledge
bases), press **Run the test** and watch.

### With Azure OpenAI

Pick **Azure OpenAI** on the first page and give it your resource's endpoint (`https://<resource>.openai.azure.com`),
the name of your deployment (not the model's) and a key. Or set them before you start:

```bash
export AZURE_OPENAI_ENDPOINT="https://<resource>.openai.azure.com"
export AZURE_OPENAI_DEPLOYMENT="<deployment>"
export AZURE_OPENAI_API_KEY="..."
make lab
```

The deployment's model has to be able to call tools. A test makes several calls at once, so if Azure says it's over its
rate limit, let fewer agents work side by side or raise the deployment's tokens per minute.

## How it decides what's right

Nobody knows the right answers about your account beforehand, so each test works them out first:

1. **Facts.** Plain code, not a model, reads what you picked and writes down short sentences. For Lambda, the
   functions, their CloudWatch numbers and their errors: "orders-etl: 50 of 1,673 calls failed in the last 24 hours".
   For S3, every bucket's size and settings, then what the files in a few of them add up to: "demo-lake holds 1,123
   files, 3.9 MB in all". For Step Functions, the state machines and their counts, then why a few of them fail, followed
   from the execution to the state it stopped at and the Lambda run behind it: "3 executions stopped at LoadOrders (the
   Lambda function orders-etl) with KeyError". For API Gateway, every API's setup and counts, then what its access log
   says about the calls that failed, followed to the Lambda run behind them: "POST /orders, which goes to the Lambda
   function orders-etl, answered 36 calls with status 504". For DynamoDB, every table's setup, use and throttles, then
   what the items of the small ones look like: "126 requests to user-events were throttled: 0 on the table itself, 126
   writes on its index by-kind". For Bedrock knowledge bases, how each is set up and synced, then which files searches miss
   or find an old version of: "support-docs has 44 files: 2 failed to index, 1 changed since they were indexed".
2. **Questions.** A model turns those facts into questions someone would ask, each with the points a right answer
   makes. A point holding a number, a name, a path or an error its facts don't is thrown away, so the model can't
   invent an answer. Some questions are traps about a function, a table or whatever you picked that doesn't exist.
3. **Answers.** The agent answers each question with its own tools. It never sees the facts or the points.
4. **Marks.** The model compares each answer with the points, and must quote the answer's own words for every mark. A
   quote that isn't there counts for nothing. Counts that move by themselves are read again before an answer is called
   wrong.
5. **The marker is tested too**, on answers known to be right and wrong. The page says so when it fails.

6. **Causes.** Code, not a model, then works out why an answer isn't right, by following the values in it.

## Why an answer went wrong

A wrong answer isn't always the model's doing: its tool may have told it something else, or nothing at all. So each
point an answer got wrong or left out is followed from the account, through what the agent's tools returned, to what it
said, and the page marks the link that broke:

![An answer that suggests 208 MB: the fact and the tool's result both say 256 MB, and the link from the tools to the answer is marked as broken](images/why.webp)

**Why answers went wrong** adds these up over the test, with whose doing each is, what to do about it, and the questions
to open. A click on a cause shows only its questions.

| Cause | Whose | Means |
| --- | --- | --- |
| Made up | The model | No tool returned what it says |
| Took the wrong value | The model | Its tools returned the right value, and it said another one they returned |
| Worked it out itself | The model | No tool returned its number as such; it was counted or worked out from what they did return |
| Left out | The model | Its tools returned it, and the answer doesn't say it |
| Read another time window | The model | It read a week where the question asks about a day |
| Used the wrong tool | The model | Its calls didn't return it, and another question's call did |
| Never looked | The model | It answered without a tool call |
| It failed | The model | It stopped with an error before it answered |
| The tool says otherwise | The tools | It repeated its tool, and the lab read something else from the same account |
| No tool returned it | The tools | No call in the whole test returned it, so the agent may have no way to know |
| A read failed or stopped early | The tools | A missing permission, or a limit |
| The question names no time window | The test | The fact covers a day, the agent read a week, and the question didn't say which |
| The marker may be wrong | The test | The answer seems to say it after all |
| The marker couldn't settle it | The test | It quoted no words of the answer for its mark |
| Not traced | Nobody's yet | Only words differ, with no number or name to follow |

It compares values (numbers, names, errors, paths, times), however each is written: 44,405 ms is 44.4 s. That makes a cause
a strong hint with its evidence beside it, not proof: the places it names are shown, and a click opens the tool call. A
name in a tool's result counts as returned, even where the result doesn't say what the point says about it.

**What's true in the account**, at the end of the page, lists the facts by what they're about, each with the questions that
rest on it and how they went. A fact that several questions got wrong is worth reading twice.

## Reading the chart

![A test under way: three agents at work, each question a bar that grows as time passes](images/live.webp)

Every question is a row against one clock: a thin line while it waits, a light bar while the agent thinks, dark blocks
where it reads AWS, stripes while it's marked, then its verdict. Click a row to see the answer beside the points, with
the quoted words highlighted. While a test runs the page follows whichever question is being worked on, until you
click one.

| Verdict | Means |
| --- | --- |
| Right | It makes every point, and says nothing untrue |
| Incomplete | What it says is right, but it left something out |
| Missed it | Nothing untrue, but it doesn't answer the question |
| Wrong | It says something the account contradicts |
| Check it | The marker couldn't settle it, so read this one yourself |
| No answer | The agent failed first |

## What to know

- **Lambda, S3, Step Functions, API Gateway, DynamoDB and Bedrock knowledge bases so far.** Another service is a `<service>_facts.py` in `agent_lab/trials/`, its line in
  `FACT_READERS`, and its words in `SERVICES` (`lab.py`).
- **What leaves AWS.** For Lambda: function names, settings and error messages. For S3: bucket, folder and file names,
  sizes and settings, never what's in a file. For Step Functions: state machine, state and execution names, settings,
  error messages and the names of an input's fields, but not their values. For API Gateway: API, route and function
  names, settings, status codes and error messages, never who called. For DynamoDB: table, index and attribute names,
  settings, sizes and the types and key shapes of items, but not their values. For Bedrock knowledge bases: their names,
  data sources, file names, settings, sync counts and error messages, never what's in the documents. They go to the model you pick, to write the
  questions and mark the answers.
- **Big S3 accounts are read in part.** Up to 8 buckets are looked at closely, and one with more than 20,000 files isn't
  listed, so no question asks about its files. With more than 60 buckets, none compares them all. The page says what was
  left out.
- **Step Functions is read a week back.** Up to 8 state machines are looked at closely, the newest 50 failures of each.
  An Express workflow with logging off keeps no record of its executions, so nothing is asked about why they fail.
- **API Gateway says why only with an access log.** Counts cover a week and failed calls the last 24 hours. An API whose
  stage keeps no access log is only asked about its setup and counts, and APIs that share a name aren't looked at
  closely.
- **DynamoDB's items are read only from small tables**: at most 5,000 items and 1 MB, and not while its reads are being
  turned away. That takes up to 128 read units a table each time the facts are read, which a test does up to 11 times. Of a
  larger table, no question asks about its items. Up to 8 tables are looked at closely.
- **Knowledge bases are tested on their files and syncs, not on their answers.** Whether a search found the right passage
  is a matter of opinion, so no question asks it. The agent may still choose to search one, or to ask it, which runs a
  Bedrock model in your account and shows it passages. Up to 8 are looked at closely, and one with more than 5,000 files
  has none of them counted.
- **It costs what the models cost.** Set a limit on the first page; it only holds for a model whose price is known.
- **Marks come from a model.** Use a stronger one to mark than to answer when you can, and ask 20 questions or more
  before you compare two models.
- **Tests are kept until the lab stops**, the newest 20.

## Working on it

```bash
cd agent-lab
python -m pytest                          # the engine, the server and the page (in Chromium, when there is one)
cd web && npm ci && npm run check         # types, Biome, Vitest
npm run build                             # into agent_lab/site/, which is committed
```

`agent_lab/trials/` is the testing, with no web in it; `lab.py` holds the tests a running lab has; `app.py` is the
server; `web/` is the page (Preact and TypeScript).
