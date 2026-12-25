"""
Agent Lab: a site of its own that tests aws-analyzer's agent on your AWS account as it is right now. A model writes
questions from facts just read from AWS, the agent answers them with its own tools, and the marks say how often it's
right, all of it shown as it happens.

It's a separate project from aws-analyzer, which it installs and tests like any other user of it: aws-analyzer never
imports the lab, and neither its notebook commands nor its web page know the lab is there.

- trials/: the testing itself, with no web in it (its docstring says how a test works).
- lab.py: the tests a running lab holds, one at a time, each a TestRun whose events the page follows.
- events.py: what each event says to the page, as JSON.
- app.py: the site's server; cli.py: `agent-lab`, which starts it; site/: the built page (from web/).
- demo.py and scripted_model.py: `agent-lab --demo`, a made-up account and a scripted model, no AWS or key needed.
"""

from __future__ import annotations

__version__ = "0.1.0"
