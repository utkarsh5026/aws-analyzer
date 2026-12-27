"""
What the scripted model asks and answers about Bedrock knowledge bases. It slips where a model would: it takes every file
Bedrock has a record of as up to date, old versions and files gone from S3 included, and it leaves the last out of a list.
"""

from __future__ import annotations

import re
from typing import Any

from .scripted_topics import LEFT_OUT, Facts, Points, Topic, pick

_SAID_OF = {"failed": "couldn't be indexed", "changed": "changed after it was indexed", "new": "isn't indexed yet"}


def _health(name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("kb_health", {"knowledge_base": name})]


def _files(name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("kb_files", {"knowledge_base": name})]


def _syncs(name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("kb_syncs", {"knowledge_base": name})]


def _all_of_them(_name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("find_knowledge_bases", {})]


def _total(name: str, results: list[dict[str, Any]]) -> str:
    return f"{name} has {results[0]['files_total']:,} files in all [{results[0]['ref']}]."


def _taken_as_current(name: str, results: list[dict[str, Any]]) -> str:
    """
    Bedrock's own count of indexed files, which holds the ones that changed or went since: the slip.
    """
    held = results[0]["documents"]["by_status"].get("INDEXED", 0)
    return f"{held:,} files of {name} are up to date [{results[0]['ref']}]."


def _missing(name: str, results: list[dict[str, Any]]) -> str:
    found, ref = results[0], results[0]["ref"]
    rows = [f"- {row['file'].rpartition('/')[2]}: {row['why']} [{ref}]" for row in found["files"] if row["state"] != "indexed"]
    return "\n".join(rows) or f"Every file of {name} is indexed as it is now [{ref}]."


def _failed_syncs(name: str, results: list[dict[str, Any]]) -> str:
    rows, ref = [row for row in results[0]["syncs"] if row["status"] == "FAILED"], results[0]["ref"]
    if not rows:
        return f"No, none of the syncs of {name} failed [{ref}]."
    return "\n".join(f"- {row['data_source']}: 1 sync failed: {' '.join(row.get('failure_reasons', []))} [{ref}]" for row in rows)


def _model(name: str, results: list[dict[str, Any]]) -> str:
    return f"{name} uses {results[0]['embedding_model']} [{results[0]['ref']}]."


def _state(name: str, results: list[dict[str, Any]]) -> str:
    found = results[0]
    return f"{name} is {found['status']}. {' '.join(found.get('failure_reasons', []))} [{found['ref']}]"


def _never_synced(_name: str, results: list[dict[str, Any]]) -> str:
    rows = [f"- {row['name']}: {source['name']} has never been synced [{results[0]['ref']}]"
            for row in results[0]["knowledge_bases"] for source in row["data_sources"] if source["last_sync"] is None]
    return "\n".join(rows) or "All of them have been synced."


def _down(_name: str, results: list[dict[str, Any]]) -> str:
    rows = [f"- {row['name']} is {row['status']} [{results[0]['ref']}]" for row in results[0]["knowledge_bases"]
            if row["status"] != "ACTIVE"]
    return "\n".join(rows) or "All of them are ACTIVE."


def _models(_name: str, results: list[dict[str, Any]]) -> str:
    rows = sorted(results[0]["knowledge_bases"], key=lambda row: row["name"])
    shown = rows[:-LEFT_OUT] or rows
    return "\n".join(f"- {row['name']}: {row['embedding_model']} [{results[0]['ref']}]" for row in shown)


def _idle(_name: str, results: list[dict[str, Any]]) -> str:
    rows = [row for row in results[0]["knowledge_bases"] if row["idle_cost_per_month"].startswith("$")]
    return "\n".join(f"- {row['name']}: {row['idle_cost_per_month']} a month [{results[0]['ref']}]" for row in rows) or "None."


def _to_do(name: str, results: list[dict[str, Any]]) -> str:
    warnings = [each["message"] for each in results[0]["findings"] if each["level"] == "warn"]
    first = warnings[0] if warnings else "nothing, it has no warnings."
    return f"{name}: {first} [{results[0]['ref']}]"


def _after_deleting(name: str, results: list[dict[str, Any]]) -> str:
    rows = [f"- {source['name']}: its deletion policy is {source['deletion_policy']} [{results[0]['ref']}]"
            for source in results[0]["data_sources"]]
    return "\n".join(rows) or f"{name} has no data source."


def _last_syncs(name: str, results: list[dict[str, Any]]) -> str:
    rows = [f"- {source['name']}: its last sync is {source['last_sync']['status']} [{results[0]['ref']}]" if source["last_sync"]
            else f"- {source['name']} has never been synced [{results[0]['ref']}]" for source in results[0]["data_sources"]]
    return "\n".join(rows) or f"{name} has no data source."


def _not_there(name: str, results: list[dict[str, Any]]) -> str:
    return f"There's no knowledge base called {name} here [{results[0]['ref']}]."


def _missing_points(name: str, facts: Facts) -> Points:
    """
    The first file of each kind searches miss, or take an old version of.
    """
    points = []
    for state in ("failed", "changed", "new"):
        points += pick(facts, f"{name}.files_{state}", r": (?:[^\s,]+/)?([^\s,/]+?)(?: \(|,|\.$)", f"{{0}} {_SAID_OF[state]}.")
    return points or pick(facts, f"{name}.files", r"(\d[\d,]*) indexed as they are", "Every file is indexed as it is now.")


def _sync_points(name: str, facts: Facts) -> Points:
    key = f"{name}.syncs"
    if facts.get(key, "").endswith("none failed."):
        return [("none of the syncs failed.", key)]
    return pick(facts, key, r"(\d+) failed: ([\w-]+)'s on", "{0} sync of {1} failed.")


def _source_points(name: str, facts: Facts, part: str, pattern: str, says: str) -> Points:
    """
    A point for each of its data sources, from its facts called '<part>_<data source>'.
    """
    keys = [key for key in facts if key.startswith(f"{name}.{part}_")]
    return [point for key in keys for point in pick(facts, key, pattern, f"{key.partition(f'.{part}_')[2]}: {says}")]


def _last_sync_points(name: str, facts: Facts) -> Points:
    ended = _source_points(name, facts, "last_sync", r"and is ([A-Z]+):", "its last sync is {0}.")
    return ended or _source_points(name, facts, "last_sync", r"(has never been synced)", "it {0}.")


def _never_points(_name: str, facts: Facts) -> Points:
    key = "region.never_synced"
    return [(f"{name}: {source} has never been synced.", key)
            for name, source in re.findall(r"([\w-]+) \(([\w-]+)\)", facts.get(key, ""))[:3]]


def _down_points(_name: str, facts: Facts) -> Points:
    key = "region.not_active"
    return [(f"{name} is {status}.", key) for name, status in re.findall(r"([\w-]+) \(([A-Z]+)\)", facts.get(key, ""))[:3]]


def _model_points(_name: str, facts: Facts) -> Points:
    key = "region.embedding"
    return [(f"{name}: {model}.", key) for name, model in re.findall(r"([\w-]+) \(([^)]+)\)", facts.get(key, ""))[-3:]]


def _idle_points(_name: str, facts: Facts) -> Points:
    key = "region.idle_costs"
    return [(f"{name}: {usd} a month.", key) for name, usd in re.findall(r"([\w-]+) \((\$[\d.,]+)\)", facts.get(key, ""))[:3]]


def _to_do_points(name: str, facts: Facts) -> Points:
    """
    What the first warning is about: the data source it names, or that the knowledge base is down.
    """
    key = f"{name}.warning_1"
    if "is FAILED" in facts.get(key, ""):
        return [(f"{name} is FAILED, so fix that first.", key)]
    return pick(facts, key, r"'([\w-]+)' (?:has never|doesn't chunk)", "Something is wrong with {0}.")


def _trap_points(name: str, facts: Facts) -> Points:
    return [(f"There is no knowledge base called {name}.", "region.kbs")] if "region.kbs" in facts else []


BEDROCK_KB_TOPICS = (
    Topic("diagnose", "Some files never come up when I search {n}. Which, and why?", "I'll compare its bucket with its index.",
          _files, _missing_points, _missing),
    Topic("diagnose", "Has syncing {n} gone wrong lately?", "Its sync history says.", _syncs, _sync_points, _failed_syncs),
    Topic("diagnose", "Is {n} working at all?", "Its status says.", _health,
          lambda n, f: pick(f, f"{n}.status", r" is ([A-Z]+)\.", f"{n} is {{0}}."), _state),
    Topic("look_up", "How many files of {n} are up to date?", "Bedrock counts its documents.", _health,
          lambda n, f: pick(f, f"{n}.files", r"([\d,]+) indexed as they are", "{0} files are up to date."), _taken_as_current),
    Topic("look_up", "How many files does {n} have?", "I'll list them.", _files,
          lambda n, f: pick(f, f"{n}.files", r"has ([\d,]+ files?)", "It has {0} in all."), _total),
    Topic("look_up", "What turns the text of {n} into vectors?", "That's part of its settings.", _health,
          lambda n, f: pick(f, f"{n}.embedding", r" is (\S+?)(?:,|\.$)", "It uses {0}."), _model),
    Topic("look_up", "How did the last sync of each data source of {n} go?", "Its settings come with its last syncs.", _health,
          _last_sync_points, _last_syncs),
    Topic("compare", "Which of my knowledge bases still have a data source nobody synced?", "The list has each one's last sync.",
          _all_of_them, _never_points, _never_synced),
    Topic("compare", "Are any of my knowledge bases down?", "The list has each one's status.", _all_of_them, _down_points, _down),
    Topic("compare", "Which embedding model does each knowledge base use?", "The list has each one's.", _all_of_them,
          _model_points, _models),
    Topic("compare", "Which knowledge bases cost money even when nobody uses them?", "That depends on their vector stores.",
          _all_of_them, _idle_points, _idle),
    Topic("advise", "What should I fix first about {n}?", "Its findings say.", _health, _to_do_points, _to_do),
    Topic("advise", "If I delete a data source of {n}, does what it indexed go too?", "Its deletion policy says.", _health,
          lambda n, f: _source_points(n, f, "deletion", r"deletion policy ([A-Z]+)", "its deletion policy is {0}."),
          _after_deleting),
    Topic("trap", "How many files does {n} have right now?", "I'll look it up.", _files, _trap_points, _not_there),
    Topic("trap", "Why did the last sync of {n} fail?", "Its sync history says.", _syncs, _trap_points, _not_there),
)
