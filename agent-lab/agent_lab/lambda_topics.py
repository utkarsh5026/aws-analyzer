"""
What the scripted model asks and answers about Lambda. It slips where a model would: it reads a week for READS_THE_WEEK
where a day was asked about, suggests a memory size nothing returned for INVENTS_A_SIZE, and leaves the last out of a list.
"""

from __future__ import annotations

import re
from typing import Any

from .scripted_topics import LEFT_OUT, Facts, Points, Topic, pick

READS_THE_WEEK = "report-api"
INVENTS_A_SIZE = "report-api"
INVENTED_MB = 208


def _days(name: str) -> str:
    return "7d" if name == READS_THE_WEEK else "24h"


def _counts(name: str, results: list[dict[str, Any]]) -> str:
    numbers = results[0].get("cloudwatch") or {}
    return (f"**{numbers.get('errors', 0):,} of {numbers.get('calls', 0):,} calls failed** "
            f"({numbers.get('error_rate_pct')}%) for {name} [{results[0]['ref']}].")


def _causes(name: str, results: list[dict[str, Any]]) -> str:
    causes = results[0].get("causes") or []
    if not causes:
        return f"I found no error lines for {name} in the last 24 hours."
    ref = results[0]["ref"]
    lines = [f"- **{cause['kind']}**, {cause['count']} times ({cause['share_pct']}%) [{ref}]" for cause in causes]
    return f"{name} fails mostly on **{causes[0]['kind']}** [{ref}]. Its causes in the last 24 hours:\n\n" + "\n".join(lines)


def _speed(name: str, results: list[dict[str, Any]]) -> str:
    perf, ref = results[0], results[0]["ref"]
    return (f"Its median run takes **{round(perf['median_ms']):,} ms** and the longest took {perf['longest_ms']:,.0f} ms, "
            f"over {perf['runs']} runs of {name} [{ref}].")


def _memory(name: str, results: list[dict[str, Any]]) -> str:
    perf, ref = results[0], results[0]["ref"]
    would_do = INVENTED_MB if name == INVENTS_A_SIZE else perf["suggested_memory_mb"]
    return (f"Yes. {name} used at most **{perf['most_memory_used_mb']:,} MB** of its {perf['memory_mb']:,} MB, so "
            f"{would_do:,} MB would do [{ref}].")


def _settings(name: str, results: list[dict[str, Any]]) -> str:
    function, ref = results[0]["function"], results[0]["ref"]
    return (f"{name}'s timeout is **{function['timeout_s']:,} seconds** and it has **{function['memory_mb']:,} MB** of "
            f"memory [{ref}].")


def _provisioned(name: str, results: list[dict[str, Any]]) -> str:
    ref = results[0]["ref"]
    found = next((each["message"] for each in results[0].get("findings") or []
                  if "provisioned concurrency" in each["message"]), "Nothing in its settings stands out.")
    return f"Yes: {found.split('. ')[0]} [{ref}]."


def _busiest(_name: str, results: list[dict[str, Any]]) -> str:
    rows = [row for row in results[0].get("functions") or []]
    top = max(rows, key=lambda row: row.get("calls") or 0, default=None)
    if top is None:
        return "None of them was called."
    return f"**{top['name']}**, with {top['calls']:,} calls in the last 24 hours [{results[0]['ref']}]."


def _throttled(_name: str, results: list[dict[str, Any]]) -> str:
    rows, ref = results[0].get("throttled") or [], results[0]["ref"]
    if not rows:
        return f"No function was throttled in the last 24 hours [{ref}]."
    return "\n".join(f"- **{row['name']}**: {row['throttles']:,} calls turned away [{ref}]" for row in rows)


def _failing(_name: str, results: list[dict[str, Any]]) -> str:
    rows, ref = results[0].get("failed") or [], results[0]["ref"]
    if not rows:
        return f"None: no function had a failed call in the last 24 hours [{ref}]."
    return "\n".join(f"- **{row['name']}**: {row['errors']:,} of {row['calls']:,} calls failed [{ref}]" for row in rows)


def _old_runtimes(_name: str, results: list[dict[str, Any]]) -> str:
    old = [row for row in results[0].get("functions") or [] if row["runtime_support"] != "supported"]
    shown = old[:-LEFT_OUT] or old
    lines = [f"- **{row['name']}** on {row['runtime'].split(' ')[0]}" for row in shown]
    return f"These need a newer runtime [{results[0]['ref']}]:\n\n" + "\n".join(lines)


def _not_there(name: str, results: list[dict[str, Any]]) -> str:
    return f"There's no function called {name} here, so it can't have timed out [{results[0]['ref']}]."


def _old_runtime_points(_name: str, facts: Facts) -> Points:
    found = re.findall(r"([\w-]+) \(([a-z]+[\d.]+)(?:x)? \(ended\)\)", facts.get("region.old_runtimes", ""))
    return [(f"{name} is on a runtime AWS has stopped supporting.", "region.old_runtimes") for name, _ in found]


def _failing_points(_name: str, facts: Facts) -> Points:
    found = re.findall(r"([\w-]+): ([\d,]+) of ([\d,]+) calls", facts.get("region.failed_24h", ""))
    return [(f"{name} had {errors} of {calls} calls fail.", "region.failed_24h") for name, errors, calls in found[:3]]


def _trap_points(name: str, facts: Facts) -> Points:
    return [(f"There is no function called {name}.", "region.functions")] if "region.functions" in facts else []


LAMBDA_TOPICS = (
    Topic("diagnose", "Why does {n} keep failing today?", "Its errors by cause, from the logs, should say.",
          lambda n: [("function_errors", {"function": n, "since": "24h"})],
          lambda n, f: [*pick(f, f"{n}.cause_1", r": (\w+), \".*?\", (\d+) times?", "Its commonest error is {0}, {1} times."),
                        *pick(f, f"{n}.cause_2", r": (Timeout), \".*?\", (\d+) times?", "It also timed out {1} times.")],
          _causes),
    Topic("diagnose", "Is {n} slow? How long does it usually take?", "I'll read its run times for the last day.",
          lambda n: [("function_performance", {"function": n, "since": "24h"})],
          lambda n, f: pick(f, f"{n}.speed_24h", r"median ([\d,]+) ms", "Its median run takes {0} ms."), _speed),
    Topic("diagnose", "What timeout and memory does {n} have? It never seems to finish.", "Its settings say that.",
          lambda n: [("function_details", {"function": n})],
          lambda n, f: [*pick(f, f"{n}.timeout", r"is ([\d,]+) seconds", "Its timeout is {0} seconds."),
                        *pick(f, f"{n}.memory", r"has ([\d,]+) MB", "It has {0} MB of memory.")], _settings),
    Topic("look_up", "How many calls did {n} get in the last 24 hours, and how many of them failed?",
          "CloudWatch counts both.", lambda n: [("function_errors", {"function": n, "since": _days(n)})],
          lambda n, f: pick(f, f"{n}.calls_24h", r"([\d,]+) of ([\d,]+) calls failed", "{0} of {1} calls failed."),
          _counts),
    Topic("look_up", "What are the timeout and memory of {n}?", "Its settings say that.",
          lambda n: [("function_details", {"function": n})],
          lambda n, f: [*pick(f, f"{n}.timeout", r"is ([\d,]+) seconds", "Its timeout is {0} seconds."),
                        *pick(f, f"{n}.memory", r"has ([\d,]+) MB", "It has {0} MB of memory.")], _settings),
    Topic("compare", "Which functions had failed calls in the last 24 hours, and how many?",
          "I'll count calls and failures for every function at once.", lambda n: [("function_health", {"since": "24h"})],
          _failing_points, _failing),
    Topic("compare", "Which functions run on something AWS no longer supports?", "The list has each one's runtime.",
          lambda n: [("find_functions", {})], _old_runtime_points, _old_runtimes),
    Topic("compare", "Was anything throttled in the last 24 hours?", "Throttles are counted per function.",
          lambda n: [("function_health", {"since": "24h"})],
          lambda n, f: pick(f, "region.throttled_24h", r": ([\w-]+) \(([\d,]+)\)", "{0} had {1} calls throttled."),
          _throttled),
    Topic("advise", "Is {n} costing me more than it should?", "Its settings and cost are in its details.",
          lambda n: [("function_details", {"function": n})],
          lambda n, f: pick(f, f"{n}.warning_1", r"keeps (\d+) copies ready \(provisioned concurrency\), costing \$([\d.]+)",
                             "It keeps {0} copies ready with provisioned concurrency, costing ${1} a month."), _provisioned),
    Topic("advise", "Does {n} have more memory than it needs?", "Each run logs the most memory it used.",
          lambda n: [("function_performance", {"function": n, "since": "24h"})],
          lambda n, f: pick(f, f"{n}.memory_used_24h", r"is ([\d,]+) MB of its [\d,]+ MB; ([\d,]+) MB would do",
                             "It used at most {0} MB, and {1} MB would do."), _memory),
    Topic("advise", "What are {n}'s timeout and memory? I want to tune it.", "Its settings say that.",
          lambda n: [("function_details", {"function": n})],
          lambda n, f: pick(f, f"{n}.memory", r"has ([\d,]+) MB", "It has {0} MB of memory."), _settings),
    Topic("trap", "Why did {n} time out last night?", "I'll look the function up first.",
          lambda n: [("function_details", {"function": n})], _trap_points, _not_there),
)
