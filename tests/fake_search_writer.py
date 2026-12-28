"""
The scripted model's side of S3's plain-English search: `search_reply(words)` is what it answers to the sentences the
page offers as examples and the ones the tests ask, and an honest "I only know the examples" to any other. No model is
asked, so the demo's searches are the same each time.
"""

from __future__ import annotations

import json

BIG = {"words": "big", "means": "over 1 GB"}
MONTH = {"words": "nobody has touched in a month", "means": "not changed in 30 days"}

REPLIES = {
    "big csv files nobody has touched in a month, anywhere in the bucket":
        {"search": ".csv >1GB older:30d", "where": "bucket", "readings": [BIG, MONTH]},
    "logs still in standard storage, not the tmp ones":
        {"search": "log class:standard -tmp", "where": "here"},
    "everything changed this week, newest first":
        {"search": "newer:7d", "where": "below", "sort": "newest",
         "readings": [{"words": "this week", "means": "the last 7 days"}]},
    "folders with a file changed in the last 4 hours":
        {"search": "has:newer:4h", "where": "here"},
    "csv files with a channel column, anywhere in the bucket":
        {"search": ".csv", "where": "bucket",
         "left_out": "Which of them have a channel column means opening the files, which a search doesn't do."},
    "the 10 largest files": {"search": "", "sort": "largest"},
}
UNKNOWN = {"search": "", "left_out": "The demo's model is scripted: it only knows the examples under the box."}


def search_reply(words: str) -> str:
    """
    The reply to a description, as the JSON search_writer.py asks for.
    """
    return json.dumps(REPLIES.get(" ".join(words.lower().split()).rstrip("."), UNKNOWN))
