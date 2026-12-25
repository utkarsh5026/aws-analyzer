---
name: investigate
description: The roadmap for solving hard problems across AWS services - paste a symptom ("checkout is broken since 2pm", an error, an ARN) and get the cause, the evidence and the fix. Holds the research behind it, the answer to "service by service or not", the contract each service fulfils, the phases with what done means, the incident scorecard, the open decisions and the progress table. Use for "/investigate status", "/investigate phase 1", or before changing anything in changes/, investigate/ or a service's links.
argument-hint: "<status | phase N | incident NAME>"
---

# Investigate: the cause, not another report

Request: `$ARGUMENTS`. `status` means: read the progress table, check it against the code, say what's next. `phase N`
means: do that phase's next step. `incident NAME` means: add that incident to the scorecard and make it pass.

Read CLAUDE.md first; everything there holds.

## The goal

Someone pastes a symptom. They get **what broke, what caused it, the evidence, what was ruled out, and the command
that fixes it**, or an honest "I couldn't tell, and this is what's missing".

The services already have good pages. The worst problems sit *between* services: the alarm is on the API, the error in
the Lambda function, and the cause is a key policy someone edited 40 minutes earlier.

## Service by service? No: incident by incident

Each step takes a few **incidents** and builds whatever they need across every service they touch, thinly. A service
joins by fulfilling a small contract (below), only when an incident needs it.

| Way | Why not, or why |
|---|---|
| Service by service | Nothing works until the last service is done, and a cause that crosses two services belongs to neither. It also builds what no incident needs. |
| Layer by layer (all changes, then the whole map, ...) | Months of plumbing before one problem is solved, and the plumbing is shaped by guesses. |
| **Incident by incident** | Every step solves a real problem from start to finish, is worth releasing, and can be measured. The incidents decide which service is next. |

### The contract: what a service gives

Four pure pieces, each in the service's own `analysis/`, each on its own useful to its pages. They return types from
`_kit`, so no service imports another.

| Piece | Says | Already there to build on |
|---|---|---|
| **Links** | what each thing calls, reads, writes, runs as and is encrypted with, each with its `basis` (configured, seen in logs, guessed from code) | `lambda_functions/analysis/wiring.py`, `messaging/analysis/region.py`, `stepfunctions/analysis/callees.py`, `apigateway/analysis/overview.py`'s `Backend`, `bedrock_kb/analysis/connections.py`, `vpc/analysis/routing.py`: six shapes of the same idea |
| **Trouble** | is it failing, since when, and is it *quieter* than it should be | `agent/toolkits/baselines.py` (`judge`, `off_since`), `server/watch/` (`trouble_began`, `failing_since`) |
| **Changes** | which CloudTrail events change it, in plain words, and which of them could cause what | `sagemaker_env/analysis/access.py` reads CloudTrail, for notebooks only |
| **Checks** | tests that prove or rule out one cause: passed, failed or couldn't tell, with the evidence and the fix | `s3/analysis/access.py`'s `AccessCheck`; most `*_findings` functions |

## What the research says (December 2026)

**What breaks.**
- Google, thousands of postmortems from 2010 to 2017: binary pushes triggered 37% of outages and configuration pushes
  31% ([SRE Workbook](https://sre.google/workbook/postmortem-analysis/)). So *what changed* comes first.
- Microsoft Teams, 152 high-severity incidents: 40% were code or configuration bugs; 60% were infrastructure,
  deployment and dependencies. Nearly 80% were mitigated *without* fixing the code or configuration, and about 17% had
  no monitor or telemetry
  ([SoCC '22](https://www.microsoft.com/en-us/research/wp-content/uploads/2022/09/3542929.3563482.pdf)). So the way
  back matters as much as the cause, and "nothing records this" is a real answer.
- Data pipelines: execution faults 26%, real-world variation 20%, ingestion 17%, platform 15%, intentional changes 14%,
  schema drift 8% ([Monte Carlo](https://montecarlo.ai/blog-data-quality-statistics), a vendor's own telemetry). So
  start with "did the job run", not with schemas.
- These are big companies' and vendors' incidents. Our users' may differ: the user's own war stories outrank them.

**What people write about** (a second research report, 24 incidents; its main sources reopened and checked here).
- Many had no change behind them: something **grew into a fixed limit** (a subnet's addresses, a 256 KiB state, a
  concurrency setting) or took a **path nobody looked at** (one route table without the S3 endpoint). So ask "what ran
  out?" beside "what changed?".
- It's a small sample of blog posts, with no first-hand case for KMS, VPC timeouts, RDS, EventBridge or Glue memory. It
  says which incidents exist, not how common they are, so it doesn't overturn Google's numbers.
- In one team's tool, engineers agreed with 35% of the answers while it blamed the latest deploy, and three stopped
  using it within two weeks; it later reached 70%
  ([post](https://dev.to/karthikreddy_n/building-incident-ai-that-engineers-actually-trust-2obf), unverifiable).
- AWS's own failures take the evidence with them: in July 2024 CloudWatch Logs was one of the services impaired
  ([AWS](https://aws.amazon.com/message/073024/)). Missing lines or datapoints are "couldn't tell", never "no errors".

**How well machines find causes.**
- On OpenRCA 2.0, 11 frontier models found the exact set of causes in 20.7% of cases. They named one right service in
  76%, but could show the path to it in 61.5% ([paper](https://arxiv.org/html/2606.27154v2)).
- They fail in three ways: they **stop at the first plausible cause**, take **silence for health** (a dead service logs
  nothing, so its callers get blamed), and **blame the loudest** service.
- On 90 cases from eight datasets, a capable model free to choose what to read got 65-77% right at the first answer.
  Agents with scripted stages got 16-53%, statistical and causal methods 6-39%
  ([paper](https://arxiv.org/pdf/2610.35767)). Its authors suggest offering procedures as optional guidance.
- These are microservice benchmarks (Kubernetes, traces), not AWS configuration. Take the shape, not the numbers.

**What's out there.** AWS DevOps Agent went GA in spring 2026 at $0.0083 per agent-second (about $30 an hour). It maps
an account from CloudFormation stacks and Resource Explorer tags, and is set up in the console with IAM roles
([docs](https://docs.aws.amazon.com/devopsagent/latest/userguide/about-aws-devops-agent-what-is-a-devops-agent-topology.md)).
AWS's 94% accuracy is its own preview figure. HolmesGPT is open source and leans to Kubernetes. We don't beat AWS on
integrations. We can on: `pip install` with your own credentials, no set-up, free evidence without a model, code read
down to the line, data science services, and a published score.

**What AWS lets us read.**

| Source | Limits | So |
|---|---|---|
| CloudTrail `LookupEvents` | Free, 90 days, management events only; one Region and account; **2 requests a second, 50 events each, one filter** ([API](https://docs.aws.amazon.com/awscloudtrail/latest/APIReference/API_LookupEvents.html)) | At most 6,000 events a minute. Ask about the suspects by name, drop noise, say what wasn't read |
| How late it is | Trails average about 5 minutes; no figure is documented for the event history, and people report 10-15 | Never say "nothing changed" about the last 15 minutes |
| Access denied messages | Name the policy type that refused, but only one, and not every service does ([IAM](https://docs.aws.amazon.com/IAM/latest/UserGuide/troubleshoot_access-denied.html)) | Read the message first; after one fix there may be another |
| `SimulatePrincipalPolicy` | No RCPs, no resource policies for roles, doesn't fetch resource policies, may differ from live ([API](https://docs.aws.amazon.com/IAM/latest/APIReference/API_SimulatePrincipalPolicy.html)) | One witness among several, never the verdict |
| Reachability Analyzer | [$0.10 an analysis](https://aws.amazon.com/vpc/pricing/), and it stores the path and analysis it's given | Not read-only: walk routes, groups and NACLs ourselves; show it as a command |
| Cost Explorer API | [$0.01 a request](https://aws.amazon.com/aws-cost-management/aws-cost-explorer/pricing/) | Only on a click that says the price |
| AWS Health API | Needs a Business Support+, Enterprise or Unified Operations plan, else `SubscriptionRequiredException` ([docs](https://docs.aws.amazon.com/health/latest/ug/health-api.html)) | Try it; without it, say AWS's side wasn't checked |
| What no API shows | An app's own settings (Node's keep-alive), SageMaker's health checker's timings, who sent S3 requests when logging was off | "Most likely" at best; say what to turn on or test |
| AWS Config | Charged per recorded item | Read it when it's already on; never suggest it as a requirement |

## The rules

1. **Evidence or nothing.** Every cause names its evidence, a line, number, event or setting that opens. A cause whose
   path to the symptom isn't shown is a *suspect*, and is called one.
2. **"I couldn't tell" is a good answer.** It says what was ruled out and what's missing. A confident wrong cause is
   the worst result there is, and the scorecard counts it apart.
3. **A change just before isn't a cause.** A change is a suspect when it came before the trouble, touches something on
   the path, *and* could produce this error. Say which of the three hold.
4. **Silence is a symptom.** Something that stopped being called, writing or logging is checked like something failing.
5. **Don't stop at the first.** Try to disprove the leading cause, and check the next, before the verdict.
6. **The way back first, then the fix.** Both as commands to copy. Read-only, as everywhere.
7. **Code gathers and verifies, the model explores.** Reads, links, checks and arithmetic are code. With a model, it
   chooses freely what to look at (runbooks are offered, not enforced), and code checks what it concludes
   (`agent/grounding.py`). Without one, the page still shows the evidence, and gives a verdict only when a check proves
   it.
8. **Say what it cost and what it skipped.** Requests made, the window read, sections refused for want of a permission.
9. **Nothing leaves the machine** but what the user's own model is sent, secrets hidden.

## Where the code goes

- `_kit/things.py`: `Thing` (kind, name, region, account, from an ARN; Python's side of `web/src/lib/arn.ts`), `Link`,
  `Trouble`, `Change`, `Check`. Core-safe, no AWS calls.
- `changes/`: a pages-only service like `cloudwatch_logs/`: reads CloudTrail, and its `analysis/` turns an event into a
  sentence, drops noise and ranks suspects. Imports only `_kit`.
- `investigate/`: a companion of the services it reads (`COMPANIONS` in `rules.py`), each imported when first needed:
  joins the links into one map, picks what to check, verdict. The server and the agent use it.
- `server/changes_pages.py`, `server/investigate_pages.py` and `web/src/ui/investigate/`, under `/web`'s rules. The
  notebook UI is frozen, so no View.
- `agent/toolkits/`: `what_changed`, `what_is_connected` and `run_checks` as tools.
- `tests/incidents/`: the scorecard.

## The scorecard

Accounts broken on purpose, in moto and the `tests/fake_*.py` fakes, one module each: what's broken, the true cause, the
path from cause to symptom, the evidence that proves it, the way back.

| Counted | Aim |
|---|---|
| **Solved**: right cause, with its evidence and path | up every release |
| **Honest**: said it couldn't tell, and what's missing | fine when the data can't say |
| **Half**: right cause, no proof of the path | down |
| **Wrong**: a wrong cause given as the answer | **0 without a model**; a release is blocked by one |

- It runs without a model in CI, and with one through `/agent-eval`, each case several times.
- Every incident has a **decoy**: an innocent deploy just before, or a louder service downstream.
- One in five has **no answer in the data**, where the right result is "I couldn't tell".
- Some are **held out**: written by someone who doesn't tune the rules, opened only to score a release.
- Fakes only hold what we thought of. Before a phase is done, its incidents are staged once in a real sandbox account
  (the user's, with their go-ahead), and the real CloudTrail events and errors corrected in the fakes.

## The phases

Each is a few pull requests, and useful released alone.

### Phase 0: prove the ground

- A spike on a real account: which `ResourceName`s CloudTrail records for each service, how late events arrive, how
  noisy `ReadOnly=false` is. **This can change Phase 1's design, so it comes first.**
- `_kit/things.py`, the scorecard's runner and Phase 1's five incidents, all failing.
- **Done when** the spike's numbers are written here and the scorecard prints 0 of 5.

### Phase 1: what changed, or ran out ("it worked yesterday")

- **What ran out** comes first, because it needs no CloudTrail and so doesn't wait for the spike. The services already
  find much of it one at a time (`vpc/analysis/findings.py`, `messaging/analysis/queues.py`,
  `lambda_functions/analysis/limits.py`); turn those into `Check`s that name the symptom they explain. Missing today: a
  Step Functions state over 256 KiB whose error a Catch swallowed.

- `changes/` and `#/changes`: a region's changes on one timeline: who, what, from where, in words. A thing's page gets
  its own changes, first on Lambda's, marked on the Errors chart, each suspect with rule 3's three answers.
- What it was before, where AWS keeps it: Lambda versions, IAM policy versions, the previous event on the same thing.
- Global services (IAM) are recorded in us-east-1, so that Region is read too.
- **The first five incidents:**
  1. The NAT bill jumps: one subnet's route table lacks the S3 endpoint the VPC has. Decoy: a bucket policy edit.
  2. Good messages reach the dead-letter queue while the function shows no errors: its reserved concurrency throttles
     them, and each throttle counts as a try. Decoy: a deploy.
  3. A workflow says SUCCEEDED with half its results: a state passed 256 KiB and a Catch hid it. Decoy: the Lambda
     function succeeded.
  4. An API's 5xx: its table was switched to provisioned with 1 unit. The change *is* the cause. Decoy: a later deploy.
  5. No answer yet: a security group changed 2 minutes ago and CloudTrail doesn't show it.
- **Then:** a function's timeout lowered; an environment variable removed; a role's policy detached; a bad deploy
  (code).
- **Services:** Lambda, IAM, and the checks of VPC, SQS, Step Functions and DynamoDB.

### Phase 2: the map ("everything is on fire", "what breaks if I delete this?")

- `Link`s from Lambda, API Gateway, Step Functions, messaging, DynamoDB and S3, joined into one map; the existing maps
  keep their look and take their links from it.
- Walk upstream from every failing thing to where the trouble starts; quiet ones count.
- The way down gives *what depends on this*, on each thing's page, with what the map can't see.
- **Incidents:** a throttled table that fails three functions and an API; a queue whose reader was switched off
  (silence); a bucket notification overwritten by a deploy; one topic feeding five things with one broken.

### Phase 3: Investigate

- `#/investigate`: the symptom in, then the story: what's failing, since when, where it starts, the suspects, each
  check as it runs, what was ruled out, the verdict, the way back and the fix. From any alarm, error or page.
- The same evidence as tools for the agent. A postmortem draft to copy.
- **Incidents:** all of the above from one sentence each, plus two causes at once.
- **Done when** it beats the agent of today on the same incidents, with none wrong.

### Phase 4: denied and hanging

- **Access denied, anywhere:** S3's *why403* made general: message, role, boundary, resource policy, key policy,
  endpoint policy, session policy. SCPs and RCPs are usually unreadable from a member account: say so.
- **It just hangs:** the path from a function, task or notebook to where it's going: route, NAT gateway, security
  groups both ways, NACLs both ways, endpoint and its policy, private DNS.
- **Incidents:** a key policy edit that stops a queue; a bucket policy requiring an endpoint; a role that lost
  `kms:Decrypt`; a subnet moved off its NAT gateway; a NACL without return ports; private DNS off; tasks that can't pull
  their image because ECR's endpoints are there and S3's isn't; tasks that can't start because the subnet has no free
  addresses.
- **Services:** KMS, IAM in full, network ACLs, Secrets Manager.

### Phase 5: data that's late, missing or wrong

- From a table, file or knowledge base back to what writes it; when it last arrived and how much against usual.
- **Incidents:** a crawler that changed a column's type; a job that succeeded and wrote nothing; a partition never
  added; a training job failing on yesterday's file; a knowledge base answering from a stale file; a partition
  projection whose range ended yesterday (no rows, no error; the failed crawler is the decoy); an endpoint whose model
  loads too slowly to answer `/ping`.
- **Services:** Glue jobs, then what the incidents ask for (EMR, Kinesis).

### Phase 6: the bill doubled

- What grew, since when, and the change behind it, from CloudWatch usage at list prices; Cost Explorer on a click.
- **Incidents:** a function calling itself through a bucket; logs at DEBUG; an endpoint left running; S3 requests nobody
  logged (no answer in the data).

### Phase 7: before it breaks

- *If you change this*: what depends on it, and which past incidents looked like it.
- The incident checks run over a healthy account: the ones that would fail next.

### New services

One is added when investigations dead-end there. *Dead ends* are counted by the scorecard and shown on the page ("the
trail goes to an RDS database, which aws-analyzer can't read yet"). Likely next: load balancers (502s
the app never logs), Service Quotas, Glue jobs, RDS, Secrets Manager. It then gives the contract's four pieces first, and gets pages of its own later.

## Open decisions (ask the user)

| Decision | Recommendation | Why it's the user's |
|---|---|---|
| A real account for Phase 0 | A sandbox account, `LookupEvents` only for the spike | Their account and data |
| War stories | Their five worst incidents become scorecard cases, names changed | Better than any study |
| Snapshots kept on this machine, to compare with last week where AWS keeps no history | Later, off by default | A new local file about their account |
| Publish the score, wrong answers included | Yes, from Phase 3 | It's a public claim |
| Several accounts | After Phase 4 | It changes the session, permissions and every page |

## Progress

| Phase | Status | PR | Scorecard | Notes |
|---|---|---|---|---|
| 0: prove the ground | not started | | | the spike needs a real account |
| 1: what changed, or ran out | not started | | | |
| 2: the map | not started | | | |
| 3: Investigate | not started | | | |
| 4: denied and hanging | not started | | | |
| 5: data | not started | | | |
| 6: the bill | not started | | | |
| 7: before it breaks | not started | | | |
