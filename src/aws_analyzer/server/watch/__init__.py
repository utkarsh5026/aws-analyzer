"""
Watch: the things someone keeps an eye on, all at once, on one wall (`#/watch`), and what the server does for it while
the page is on another tab or closed. The wall knows no service. Each service describes how one of its things is
watched, in one file that ends in _kind.py (kinds.py says what a description holds: only the numbers to read is
needed), and KINDS lists them; nothing else here, and nothing in the page, names a service.

- model.py: the plain data the rest speaks: a Found thing, a Metric, a Reading, a Tile, the Wall;
- kinds.py: WatchKind, what a service writes to be watched, and the judgement a kind gets without writing one;
- lambda_kind.py, queue_kind.py, machine_kind.py: Lambda functions, SQS queues and Step Functions state machines;
- failing.py (pure): when a share of failures counts as failing, for the kinds that run;
- waits.py (pure): "Tell me when...", what a service writes for something that ends to be told once;
- alerts.py (pure): when something started failing and when it recovered, said once each;
- planner.py (pure): which metrics are due, in as few GetMetricData calls as hold them;
- store.py: what's watched, kept in a small file, so it survives a closed tab and a restarted server;
- watcher.py: the thread that reads while anything is watched;
- routes.py: /api/watch.

Imports no analyzer until something is watched, so `aws_analyzer.server.app` alone still loads none.
"""

from __future__ import annotations
