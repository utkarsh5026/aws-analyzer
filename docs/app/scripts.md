---
title: "For scripts"
description: "How to read an aws-analyzer report as JSON over HTTP, and how to follow its jobs and live streams from a script."
---

<p class="eyebrow plain">For scripts</p>

# Use the page from a script

Any report as JSON, and long commands as jobs you can follow or stop.
{ .lede }

## A report's data, as JSON { #data }

For Lambda, S3, DynamoDB, Step Functions and API Gateway, the server also hands back the tables a report is drawn from, as JSON: what `ui.data('errors', 'orders-etl')` gives in a notebook.
{ .gist }

Ask for a command with its options as the query, or for a call as you'd write it in a cell, and send the page's token in the `X-AWS-Analyzer-Token` header (the page holds it in `<meta name="aws-analyzer-token">`):

```text title="Two ways to ask"
GET /api/data/lambda_functions/errors?name=orders-etl&since=7d
GET /api/data/lambda_functions?call=errors('orders-etl', since='7d')
```

The answer holds the call that ran and, under `data`, the report's title, verdict, cards and findings, then each table: what one row is, each column's meaning and kind (`ms`, `share` from 0 to 1, `time`, `count`, ...) and its rows, times in ISO 8601 UTC. Nothing is drawn, and nothing is written.

??? more "When there's nothing to give"

    A report that's only a note (a bucket that isn't there, a permission the role hasn't got) answers 422 with the note's words in `message`, and so does a service whose reports don't come as data yet. A command the page doesn't offer (`download`, `invoke`, ...) answers 400.

## Jobs and live streams, for scripts { #streams }

What the page uses is there for a script too, with the same token: commands as jobs, and the live streams.
{ .gist }

```text title="A command as a job, and the live streams"
POST   /api/jobs                       {"service": "s3", "call": "summary('s3://demo-lake/')"}
GET    /api/jobs/<id>/events?token=... its progress, each report and its end, as Server-Sent Events
WS     /api/jobs/<id>/socket?after=0   the same as JSON messages; send {"token": "..."} first
DELETE /api/jobs/<id>                  stop it at its next step
GET    /api/live                       the live streams there are
GET    /api/live/lambda_functions/activity?token=...
GET    /api/live/lambda_functions/lines?name=orders-etl&token=...
GET    /api/live/cloudwatch_logs/lines?q=timeout&since=2026-12-24T10:00:00Z&token=...    since: go on from there
GET    /api/live/messaging/queue?name=orders&token=...
GET    /api/live/sagemaker_env/machine?token=...
WS     /api/live/lambda_functions/lines/socket?name=orders-etl    the same over a WebSocket; send {"token": "..."} first
GET    /api/live/lambda_functions/lines/poll?name=orders-etl&after=3   the same as JSON, for a proxy that refuses both
```

A job's events are numbered, so a stream opened late, or again, gets what it missed (`Last-Event-ID`, or `?after=`), and ends with `done`. A live stream sends `sample` every few seconds (`note` when a read fails, and it goes on) and `done` after 15 minutes. A report also comes as blocks of JSON (`reports` in `POST /api/run`'s answer and in a job's `report` events), drawn with `GET /api/style/<service>`'s CSS.

??? more "Why Server-Sent Events"

    The notebook's proxy (jupyter-server-proxy) streams an answer only when it's asked for as `text/event-stream`, which is what a browser's EventSource asks for; anything else arrives in one piece when it ends. An EventSource also reconnects by itself and says what it got last. An EventSource can't add a header, so a stream takes the token as `?token=`.

    A SageMaker notebook instance's proxy holds a stream back until it ends, though, and passes a WebSocket as it goes. So the page follows a job and a live stream over its WebSocket (`/api/jobs/<id>/socket`, `/api/live/<service>/<feed>/socket`: the token as the first message, then `{number, kind, data}` messages, `done` last).

    Where a socket can't open, a job's events come as the stream, and a live stream, which can run for 15 minutes, as plain JSON the page asks for again and again (`.../poll?after=<n>`, which waits up to 10 seconds for a new message), also when a socket's first message hasn't come in 6 seconds. So Live works either way.
