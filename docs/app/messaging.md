---
title: "SQS, SNS and EventBridge in the browser"
description: "How to see where a message went in aws-analyzer: the map of queues, topics and rules, the policies that keep a sender out, dead-letter queues, and a page for each."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/messaging.svg" alt="" width="32" height="32"> SQS, SNS and EventBridge</p>

# SQS, SNS & EventBridge: where messages go, and where they stop { #messaging }

One page for a region's queues, topics and rules: what's losing messages, who is kept out, and what to change.
{ .lede }

![The Queues tab in the browser: the verdict that 4 of 10 queues need a look; a search box and chips; then every queue with how it stands, what waits, how old the oldest message is, what came in, what reads it, where its failures go and its cost, orders-dlq with 42 failed messages first](../images/browser-messaging-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Queues tab in the browser: the verdict that 4 of 10 queues need a look; a search box and chips; then every queue with how it stands, what waits, how old the oldest message is, what came in, what reads it, where its failures go and its cost, orders-dlq with 42 failed messages first](../images/browser-messaging-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The Queues tab on demo data, the ones that need a look first.
{ .muted }

- **Overview** says how the region stands in one sentence, then draws where messages go: a red wire is a sender that a policy or key keeps out, with the command that lets it in below.
- **Queues**, **Topics** and **Rules** list every one, with its numbers and what's on the other side of it. Type to search, or pick a chip.
- **Dead letters** shows each queue that catches failures, how long its oldest message has left, the function whose errors say why, and the command that moves the messages back.

## A queue's, topic's or rule's page { #messaging-thing }

A click on a name opens its page: whether messages get through, what sends to it and what reads it, what to fix, and each setting with what it means.

![The page of the orders queue: the verdict that it keeps up but messages that failed for good wait in orders-dlq; what waits, what came in and what was handled, the 42 failed and the cost; and a map from the rule that sends to it to the function that reads it and the queue that catches its failures](../images/browser-messaging-queue-light.webp#only-light){ width="1280" height="1240" loading=lazy }
![The page of the orders queue: the verdict that it keeps up but messages that failed for good wait in orders-dlq; what waits, what came in and what was handled, the 42 failed and the cost; and a map from the rule that sends to it to the function that reads it and the queue that catches its failures](../images/browser-messaging-queue-dark.webp#only-dark){ width="1280" height="1240" loading=lazy }

`orders` keeps up, but 42 messages failed three times and wait in its dead-letter queue.
{ .muted }

**A queue is followed live.** Its *Right now* panel looks every 5 seconds, so you can send a message, or deploy a fix, and see what happens:

- **Is it keeping up?** Draining and when it will be empty, growing and how fast, or holding level.
- **Is anything reading it?** When messages wait and none is being worked on, it says what to check: no function reads it, or the function's trigger is off.
- **Did my message fail?** The moment one lands in the dead-letter queue is marked in red, with a button to the errors of the function that reads the queue.

It stops after 15 minutes, or when you press *Stop*. SQS's counts are approximate and can lag by up to a minute, so give a change that long.

??? more "What following a queue reads"
    Every look is one GetQueueAttributes request for the queue and one for its dead-letter queue, about 1,440 requests an hour, or $0.0006. Who reads it (ListEventSourceMappings) and how old its oldest message is (one CloudWatch metric) are read once a minute.

!!! tip "Worth knowing"
    The messages themselves are never shown. Receiving one hides it from its readers and counts as a try, so these pages use only counts, ages and settings, and every fix is a command to copy.
