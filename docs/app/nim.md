---
title: "Nim"
description: "What the small cloud on aws-analyzer pages means, the questions it answers without an AI model, what else moves on the page, and how to turn it all off."
---

<p class="eyebrow plain">Nim</p>

# Meet Nim, the cloud that says how things went { #motion }

Nim, a small cloud with a magnifying glass, does each service's job while you wait: it dives into a bucket for files on
S3, wakes sleeping functions on Lambda, hops through a workflow on Step Functions and finds the way out of a subnet on
VPC. The scene plays for as long as that service is being read, then rests; point at it to see it again, or click it to
make it jump.
{ .lede }

In a suit, a tie and a navy AWS cap for work, Nim's weather says how things went before you read the words, at the top of a service's page and beside the sentence that
opens a function's, table's or API's own page. Click it there to cheer it up for a moment. At rest it blinks, glances about
or stretches now and then, and is still in between:

| Nim | What it means |
| --- | --- |
| Asleep in its nightcap | Nothing needs doing |
| A hard hat and gears | It's working on what you asked |
| A teary blue cloud, or a purple storm | There are warnings, or problems; a storm is also any error with no weather of its own |
| Sun and confetti | The function you invoked, or the question you asked, came out well |
| Fog and a question mark | Nothing matches your search, or the thing isn't there |
| A padlock | AWS said no: [the permission that's missing](permissions.md#missing-permission), with the policy to add |
| A pulled plug | The page can't reach its server: check `aws-analyzer serve` is still running |
| Heavy eyes beside an hourglass | A read has gone on for more than 12 seconds, or AWS asked the page to slow down |
| An empty box and a moth | There's nothing here: an empty folder, no runs in the time you picked |

<span id="ask-nim"></span>**Ask it what the weather means.** Where there's something to act on, the sentence at the top of a page has questions
under it. Click one and Nim answers in a bubble, with the command to copy when there is one; click it again to put the
bubble away:

- **What do I do first?** The most urgent of the page's fixes, and how many are left after it.
- **Why is it failing?** On a Lambda function: the error behind most of its failures, the line it fails at and what to do. It reads the function's error logs from the last 7 days when you ask, not before.
- **Is it serious?** On a Lambda function: whether the events that failed are lost, kept in a queue or tried again.
- The other services have their own, in the table below.
- On an error: how to get a stopped server back, sign in again, or what to check when a name isn't found.

| On the page of | Nim can say |
| --- | --- |
| A Step Functions state machine | Which state its executions stop at and why, and whether they can be picked up from there (a *redrive*) or have to start over |
| An API Gateway API | Which route fails and how, and whether the work may have been done although the caller got an error |
| An SQS queue, SNS topic or EventBridge rule | Why messages failed, can't get in or aren't read, and whether anything is lost or something keeps it |
| A Glue job | What stops it, the script's line, and how long what it writes has been out of date |
| An ECS service | Why its tasks stop, and whether anything still runs for its users |
| A DynamoDB table | Whether throttling comes from its capacity or from one busy key, and what a throttled write needs from your code |
| A Bedrock knowledge base | Why some files aren't found, and whether its answers can come from files that changed or are gone |
| An S3 folder's Analytics | What its storage bill is for, and whether its old files can be moved to a cheaper class safely |
| An IAM role | Who can get in and how bad that is, what breaks if you close it, and whether an unused one can be deleted |
| An RDS or Aurora database | How soon a filling disk stops it, whether the fix interrupts anyone, and why an old version costs extra |
| A Redshift warehouse | Why queries wait, what an idle one costs, and whether it's safe to pause |
| A VPC | Why a function can't reach the internet and how many of its runs that hits, whether strangers can get in, and what the bill is for |
| An OpenSearch domain, collection or index | Why search misses some documents, and what an empty one costs |
| Athena | Why queries fail and whether you paid for them, why a table returns no rows, and how to spend less |
| SageMaker's tabs | What you can delete from a full disk, what stopping a notebook loses, and what a failed training job lost |
| CloudWatch Logs | Whether an error is still happening and where to look first, and what a retention would delete |

The answers are worked out from what the page read, with no AI model, so nothing you ask leaves your machine but the
reads of your own AWS account. A question that can't be answered isn't shown.

<span id="mascot"></span>**Rather not have a mascot?** Open the Appearance menu (the palette button at the top right) and turn off
*Cloud mascot*. Plain icons in the same colours say how things went, the services' scenes go, a wait shows a turning
ring, the agent gets a plain mark, and a replay moves a dot. Your browser remembers it; turn it back on in the same place.

Nim doesn't just vanish: a little house floats up, and it waves, walks in with its suitcase and shuts the door. Turn it
back on and it leaps out of the same door into confetti, then takes its place on the page. That's about four seconds
each way, and nothing waits for it: the switch works at once, you can click through the show, and a second click on the
switch cuts it short. With "reduce motion" on in your system, the change is instant.

**Replay an execution or a call.** On a Step Functions execution, **Replay** (on its own page, **Replay it**) opens its graph and walks Nim along the
path it took. It stays on each state for as long as that ran, stumbles when a try failed, waits out each back-off, and
cheers at the end or falls over where it stopped. On an API Gateway call, **Replay the call** sends Nim to the backend
and back; when API Gateway gave up first, the caller gets its 504 while a second Nim stays at the function, still at work. Long
stretches are shortened so any replay takes seconds, and the clock beside the slider shows the real time. Drag the
slider to stop at any moment.

**The dots on a map are its traffic.** On the VPC, API Gateway and messaging maps, dots go the way things go: more on a
busier wire, red ones bouncing off where they're refused, and a dead-letter queue's messages piled on its box. They go
for a few rounds, then rest; point at the map to see them again.

To stop all of it, turn on "reduce motion" in your system's accessibility settings: the page follows it, and the
scenes become still pictures, the maps carry no dots, and a replay goes from state to state without gliding.
