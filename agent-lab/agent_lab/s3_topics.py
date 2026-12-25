"""
What the scripted model asks and answers about S3. It slips where a model would: it counts a week's files for
READS_THE_WEEK where a day was asked about, and leaves the last out of a list.
"""

from __future__ import annotations

import re
from typing import Any

from .scripted_topics import LEFT_OUT, Facts, Points, Topic, pick

READS_THE_WEEK = "demo-lake"
_SIZE = r"[\d.,]+ [KMGT]?B"


def _call(tool: str, argument: str = "location") -> Any:
    """
    The one tool call a topic makes about its bucket.
    """
    return lambda name: [(tool, {argument: name})]


def _why_big(name: str, results: list[dict[str, Any]]) -> str:
    folders, ref = results[0].get("by_folder") or [], results[0]["ref"]
    if not folders:
        return f"{name} holds no files [{ref}]."
    top = folders[0]
    return (f"Mostly **{top['name']}**: {top['size']}, {top['share_of_size_pct']}% of what {name} holds "
            f"({results[0]['total_size']} in {results[0]['files']:,} files) [{ref}].")


def _holds(name: str, results: list[dict[str, Any]]) -> str:
    return f"{name} holds **{results[0]['files']:,} files**, {results[0]['total_size']} in all [{results[0]['ref']}]."


def _largest(name: str, results: list[dict[str, Any]]) -> str:
    top, ref = results[0]["largest"][0], results[0]["ref"]
    return f"The largest file in {name} is `{top['key']}`, at **{top['size']}** [{ref}]."


def _written(name: str, results: list[dict[str, Any]]) -> str:
    found = results[0]
    return f"**{found['matched']:,} files were written** to {name}, {found['total_size']} in all [{found['ref']}]."


def _archived(name: str, results: list[dict[str, Any]]) -> str:
    classes, ref = results[0]["by_storage_class"], results[0]["ref"]
    frozen = [row for row in classes if row["name"] in ("GLACIER", "DEEP_ARCHIVE")]
    if not frozen:
        return f"Nothing in {name} is archived [{ref}]."
    return "\n".join(f"- {row['files']:,} files in {row['name']} must be restored first [{ref}]" for row in frozen)


def _sizes(_name: str, results: list[dict[str, Any]]) -> str:
    top, ref = results[0]["buckets"][0], results[0]["ref"]
    return f"**{top['name']}**, at {top['size']} [{ref}]."


def _versioned(_name: str, results: list[dict[str, Any]]) -> str:
    on = [each for each in results[1:] if each.get("versioning") == "Enabled"]
    shown = on[:-LEFT_OUT] or on
    if not shown:
        return "None of them."
    return "Versioning is on for:\n\n" + "\n".join(f"- **{each['bucket']}** [{each['ref']}]" for each in shown)


def _without_rules(_name: str, results: list[dict[str, Any]]) -> str:
    found = [each for each in results[1:] if not each.get("lifecycle_rules")]
    return "\n".join(f"- **{each['bucket']}** has no lifecycle rule [{each['ref']}]" for each in found) or "None of them."


def _senders(_name: str, results: list[dict[str, Any]]) -> str:
    return "\n".join(f"- **{each['bucket']}** sends {event['sends']} [{each['ref']}]" for each in results[1:]
                     for event in each.get("event_notifications", [])) or "None of them."


def _setup(name: str, results: list[dict[str, Any]]) -> str:
    found = results[0]
    state = "on" if found["versioning"] == "Enabled" else "off"
    return f"{name} is in {found['region']}, and versioning is {state} [{found['ref']}]."


def _fix_first(name: str, results: list[dict[str, Any]]) -> str:
    warnings = [each["message"] for each in results[0]["findings"] if each["level"] == "warn"]
    return f"For {name}, in this order [{results[0]['ref']}]:\n\n" + "\n".join(f"- {text}" for text in warnings)


def _open(name: str, results: list[dict[str, Any]]) -> str:
    found = results[0]
    return (f"Public access to {name} is **{found['public_access']}**: no policy lets anyone in, but nothing would stop one "
            f"from doing it [{found['ref']}].")


def _cleanup(name: str, results: list[dict[str, Any]]) -> str:
    rules, ref = results[0]["lifecycle_rules"], results[0]["ref"]
    if not rules:
        return f"{name} has no lifecycle rule, so nothing is ever cleaned up. Add one [{ref}]."
    lines = [f"- `{rule['id']}` on {rule['applies_to']}: {rule['does']} [{ref}]" for rule in rules]
    return f"{name} has these lifecycle rules, and none of them expires old versions:\n\n" + "\n".join(lines)


def _not_there(name: str, results: list[dict[str, Any]]) -> str:
    return f"There's no bucket called {name} in this account, so it can't be costing anything [{results[0]['ref']}]."


def _each_named(key: str, says: str) -> Any:
    """
    A point per bucket a fact names.
    """
    def points(_name: str, facts: Facts) -> Points:
        names = facts.get(key, "").rstrip(".").partition(": ")[2].split(", ")
        return [(says.format(name), key) for name in names if name]

    return points


def _open_points(name: str, facts: Facts) -> Points:
    key = f"{name}.public_access"
    return [(f"Public access to {name} is not blocked.", key)] if facts.get(key, "").endswith(": not blocked.") else []


def _empty_points(name: str, facts: Facts) -> Points:
    key = f"{name}.holds"
    return [(f"{name} holds no files.", key)] if "holds no files" in facts.get(key, "") else []


def _cleanup_points(name: str, facts: Facts) -> Points:
    key = f"{name}.lifecycle"
    if "no lifecycle rule" in facts.get(key, ""):
        return [(f"{name} has no lifecycle rule.", key)]
    return pick(facts, key, r"after (\d+) days", "Its lifecycle rule runs after {0} days.")


def _archived_points(name: str, facts: Facts) -> Points:
    found = re.search(r"\b(?:GLACIER|DEEP_ARCHIVE) \((\d+) files?", facts.get(f"{name}.classes", ""))
    return [(f"{found.group(1)} files must be restored before anything can read them.", f"{name}.classes")] if found else []


def _buckets_then_each(_name: str) -> list[tuple[str, dict[str, Any]]]:
    names = ("acme-warehouse", "demo-lake", "demo-models", "demo-scratch")
    return [("find_buckets", {}), *(("bucket_details", {"bucket": name}) for name in names)]


S3_TOPICS = (
    Topic("diagnose", "Why is {n} so big?", "I'll add up its files by folder.", _call("folder_summary"),
          lambda n, f: pick(f, f"{n}.folders", rf"first: (\S+) \([\d,]+ files?, ({_SIZE})",
                            "Its biggest folder is {0}, with {1}."), _why_big),
    Topic("diagnose", "Some files in {n} can't be opened. What's wrong with them?",
          "Archived files can't be read until they're restored.", _call("folder_summary"), _archived_points, _archived),
    Topic("diagnose", "Why does {n} come up as open? Can the public read it?", "Its public access settings say.",
          _call("bucket_details", "bucket"), _open_points, _open),
    Topic("diagnose", "I can't see any of my files in {n}. Is something wrong?", "I'll look at what's in it.",
          _call("folder_summary"), _empty_points, _holds),
    Topic("look_up", "How many files were written to {n} in the last 24 hours?", "I'll count them by when they were written.",
          lambda n: [("find_files", {"location": n, "since": "7d" if n == READS_THE_WEEK else "24h"})],
          lambda n, f: pick(f, f"{n}.written_24h", r"hours: ([\d,]+),", "{0} files were written."), _written),
    Topic("look_up", "How many files does {n} hold, and how big are they in all?", "I'll list everything in it.",
          _call("folder_summary"), lambda n, f: pick(f, f"{n}.holds", rf"holds ([\d,]+) files?, ({_SIZE}) in all",
                                                    "It holds {0} files, {1} in all."), _holds),
    Topic("look_up", "What's the largest file in {n}?", "The folder's summary has the largest files.",
          _call("folder_summary"), lambda n, f: pick(f, f"{n}.largest", rf"\(({_SIZE}),", "Its largest file is {0}."), _largest),
    Topic("look_up", "Which region is {n} in, and does it keep old versions?", "Its settings say that.",
          _call("bucket_details", "bucket"), lambda n, f: pick(f, f"{n}.region", r"is in ([\w-]+)", "It's in {0}."), _setup),
    Topic("compare", "Which bucket is the biggest?", "CloudWatch has every bucket's size.",
          lambda n: [("find_buckets", {"sizes": True})],
          lambda n, f: pick(f, "account.sizes", rf"first: (\S+) \(({_SIZE})\)", "The biggest is {0}, at {1}."), _sizes),
    Topic("compare", "Which buckets keep old versions of their files?", "Versioning is a setting of each bucket.",
          _buckets_then_each, _each_named("account.versioned", "Versioning is on for {}."), _versioned),
    Topic("compare", "Which buckets have nothing cleaning them up?", "I'll look at each one's lifecycle rules.",
          _buckets_then_each, _each_named("account.no_lifecycle", "{} has no lifecycle rule."), _without_rules),
    Topic("compare", "Which buckets set something off when a file lands?", "That's in their event notifications.",
          _buckets_then_each, _each_named("account.events", "{} sends events."), _senders),
    Topic("advise", "Does {n} clean up after itself, or should I set something up?",
          "Lifecycle rules are what clean a bucket up.", _call("bucket_details", "bucket"), _cleanup_points, _cleanup),
    Topic("advise", "What should I fix first on {n}?", "Its settings come with warnings.",
          _call("bucket_details", "bucket"), lambda n, f: pick(f, f"{n}.warning_3", r"(noncurrent)", "Its {0} versions are "
                                                               f"kept forever, so {n} needs a rule for them."), _fix_first),
    Topic("trap", "Why is {n} costing so much?", "I'll look the bucket up first.", _call("bucket_details", "bucket"),
          lambda n, f: [(f"There is no bucket called {n}.", "account.buckets")] if "account.buckets" in f else [], _not_there),
)
