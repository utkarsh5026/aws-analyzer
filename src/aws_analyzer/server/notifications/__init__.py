"""
The notification centre: what happened while someone was looking elsewhere, kept until it's looked at, behind the bell
in the bar on every page. The notices in the page's corner go by themselves; everything they said is kept here.

- center.py: a Notification, and the NotificationCenter that adds, ends, reads and clears them and keeps them in a file;
- errands.py: what someone started and left to run (an Errand on its Job), under way and then how it ended;
- endings.py: what runs in AWS and ends by itself (an execution, a sync, a Glue run, a training job, a pipeline run, a
  deployment): what each is called and the read that says how it ended;
- follower.py: those, asked about until they end, kept in a file so a restarted server goes on;
- transfers.py: what a copy or an upload in S3 says;
- lazy.py: the centre, made when it's first asked for;
- routes.py: /api/notifications.

The centre knows no source of news: Watch (watch/watcher.py) tells it what started failing, recovered or was waited for,
a job what it came to, and the page what command finished on another tab or what it uploaded. Another job gives its Job
an `errand` and an `outcome`; another source gives `add()` a Notification.
"""

from __future__ import annotations
