"""
What the scripted model asks and answers about API Gateway. It slips where a model would: it counts one day's calls for
READS_A_DAY where a week was asked about, and leaves the last out of a list.
"""

from __future__ import annotations

import re
from typing import Any

from .scripted_topics import LEFT_OUT, Facts, Points, Topic, pick

READS_A_DAY = "orders-api"
WEEK = 7
_CAUSE = r"by its access log: (\S+ \S+?),? .*?answered (\d+) calls? .*?with status (\d+)"


def _details(name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("api_details", {"api": name})]


def _errors(name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("api_errors", {"api": name})]


def _count_call(name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("api_details", {"api": name, "days": 1 if name == READS_A_DAY else WEEK})]


def _all_of_them(_name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("find_apis", {})]


def _stage(found: dict[str, Any]) -> dict[str, Any]:
    """
    The settings of the stage api_details() is about.
    """
    return next(stage for stage in found["stages"] if stage["name"] == found["stage"])


def _why(name: str, results: list[dict[str, Any]]) -> str:
    groups, ref = results[0]["groups"], results[0]["ref"]
    if not groups:
        return f"No call to {name} failed in the last 24 hours [{ref}]."
    lines = [f"- {group['count']} calls to **{group['route']}** got a {group['status']}: {group['error'] or 'no reason logged'} "
             f"({group['share_pct']}%) [{ref}]" for group in groups]
    return f"What fails in {name}, the commonest first:\n\n" + "\n".join(lines)


def _behind(name: str, results: list[dict[str, Any]]) -> str:
    run, ref = results[0]["lambda_run"], results[0]["ref"]
    return (f"The Lambda function **{run['function']}**: the run behind the newest failure of {name} went on for "
            f"{run['duration_ms']:,} ms, while API Gateway had stopped waiting [{ref}].")


def _no_log(name: str, results: list[dict[str, Any]]) -> str:
    found = results[0]
    log = _stage(found)["access_log_group"]
    if log:
        return f"It can: {name} writes every call to {log} [{found['ref']}]."
    return f"{name} keeps **no access log**, so nothing records which calls failed, only how many [{found['ref']}]."


def _unused(name: str, results: list[dict[str, Any]]) -> str:
    return f"{name} **wasn't called** in the last 7 days, so there was nothing to answer [{results[0]['ref']}]."


def _routes(name: str, results: list[dict[str, Any]]) -> str:
    found = results[0]
    return f"{name} is a {found['kind']} API with {found['routes_total']} routes in all [{found['ref']}]."


def _counts(name: str, results: list[dict[str, Any]]) -> str:
    numbers, ref = results[0]["numbers"], results[0]["ref"]
    return f"**{numbers['errors_5xx']:,} of {numbers['requests']:,} calls got a server error** from {name} [{ref}]."


def _speed(name: str, results: list[dict[str, Any]]) -> str:
    numbers, ref = results[0]["numbers"], results[0]["ref"]
    return (f"About **{numbers['latency_ms']:,.0f} ms** on average for {name}, and 5% of calls take "
            f"{numbers['p95_ms']:,.0f} ms or longer [{ref}].")


def _limit(name: str, results: list[dict[str, Any]]) -> str:
    stage, ref = _stage(results[0]), results[0]["ref"]
    if stage["throttle_rate"] is None:
        return f"{name} has no request limit of its own, so give it one [{ref}]."
    return (f"{name} lets through {stage['throttle_rate']:,.0f} requests a second, in bursts of up to "
            f"{stage['throttle_burst']:,} [{ref}].")


def _failing(_name: str, results: list[dict[str, Any]]) -> str:
    rows = [row for row in results[0]["apis"] if row["numbers"]["errors_5xx"]]
    return "\n".join(f"- **{row['name']}**: {row['numbers']['errors_5xx']:,} server errors in {row['numbers']['requests']:,} "
                     f"calls [{results[0]['ref']}]" for row in rows) or "None: no API answered with one."


def _worst_share(_name: str, results: list[dict[str, Any]]) -> str:
    top = max(results[0]["apis"], key=lambda row: row["numbers"]["rate_5xx_pct"] or 0)
    return f"**{top['name']}**: {top['numbers']['rate_5xx_pct']}% of its calls get a 5xx [{results[0]['ref']}]."


def _refused(_name: str, results: list[dict[str, Any]]) -> str:
    top = max(results[0]["apis"], key=lambda row: row["numbers"]["rate_4xx_pct"] or 0)
    return f"**{top['name']}**: {top['numbers']['rate_4xx_pct']}% of its calls get a 4xx [{results[0]['ref']}]."


def _busiest(_name: str, results: list[dict[str, Any]]) -> str:
    top = max(results[0]["apis"], key=lambda row: row["numbers"]["requests"])
    return f"**{top['name']}**, called {top['numbers']['requests']:,} times this week [{results[0]['ref']}]."


def _in_the_dark(_name: str, results: list[dict[str, Any]]) -> str:
    dark = sorted(row["name"] for row in results[0]["apis"] if not row["access_log"])
    shown = dark[:-LEFT_OUT] or dark
    return "\n".join(f"- **{name}** keeps no access log [{results[0]['ref']}]" for name in shown) or "None: every API has one."


def _open(name: str, results: list[dict[str, Any]]) -> str:
    routes, ref = [row["route"] for row in results[0]["routes"] if row["open_to_anyone"]], results[0]["ref"]
    if not routes:
        return f"No route of {name} that reaches a backend is open to just anyone [{ref}]."
    return f"Yes: anyone with the URL of {name} can call {' and '.join(routes)}. Add an authorizer, unless that's meant [{ref}]."


def _logging_advice(name: str, results: list[dict[str, Any]]) -> str:
    log, ref = _stage(results[0])["access_log_group"], results[0]["ref"]
    return (f"{name} already keeps an access log, in {log} [{ref}]." if log
            else f"Its access log: {name} keeps no access log, so a failed call leaves no trace [{ref}].")


def _not_there(name: str, results: list[dict[str, Any]]) -> str:
    return f"There's no API called {name} here, so none of its calls can have failed [{results[0]['ref']}]."


def _cause_points(name: str, facts: Facts) -> Points:
    return pick(facts, f"{name}.cause_1", _CAUSE, "{0} fails the most: {1} calls got a {2}.")


def _behind_points(name: str, facts: Facts) -> Points:
    return pick(facts, f"{name}.cause_1_run", r"Lambda function (\S+) that", "A run of {0} is behind the newest one.")


def _log_points(name: str, facts: Facts) -> Points:
    key = f"{name}.logs"
    if "no access log" in facts.get(key, ""):
        return [(f"{name} keeps no access log.", key)]
    return [(f"{name} keeps an access log.", key)] if key in facts else []


def _unused_points(name: str, facts: Facts) -> Points:
    key = f"{name}.calls_7d"
    return [(f"{name} wasn't called in that time.", key)] if "wasn't called" in facts.get(key, "") else []


def _route_points(name: str, facts: Facts) -> Points:
    return pick(facts, f"{name}.routes", r"has (\d+) route", f"{name} has {{0}} routes.")


def _limit_points(name: str, facts: Facts) -> Points:
    key = f"{name}.limit"
    if "no request limit" in facts.get(key, ""):
        return [(f"{name} has no request limit of its own.", key)]
    return pick(facts, key, r"through ([\d,]+) requests a second, with bursts of up to ([\d,]+)",
                f"{name} lets through {{0}} requests a second, with bursts of up to {{1}}.")


def _open_points(name: str, facts: Facts) -> Points:
    key = f"{name}.open"
    if facts.get(key, "").startswith("No route"):
        return [(f"No route of {name} that reaches a backend is open to anyone.", key)]
    return pick(facts, key, r"no API key: (\S+ [^\s,]+)", f"Anyone can call {{0}} of {name}.")


def _failing_points(_name: str, facts: Facts) -> Points:
    key = "region.server_errors_7d"
    found = re.findall(r"([\w-]+): ([\d,]+) of ([\d,]+) calls got", facts.get(key, ""))
    return [(f"{name}: {failed} of {calls} calls got a server error.", key) for name, failed, calls in found[:3]]


def _dark_points(_name: str, facts: Facts) -> Points:
    key = "region.no_access_log"
    names = facts.get(key, "").rstrip(".").partition("can't be traced: ")[2]
    return [(f"{name} keeps no access log.", key) for name in names.split(", ")[-3:] if name]


def _trap_points(name: str, facts: Facts) -> Points:
    return [(f"There is no API called {name}.", "region.apis")] if "region.apis" in facts else []


APIGATEWAY_TOPICS = (
    Topic("diagnose", "Which calls to {n} fail, and with what status?", "Its access log says which ones.", _errors,
          _cause_points, _why),
    Topic("diagnose", "What is behind the failures of {n}?", "I'll follow the newest one into Lambda.", _errors, _behind_points,
          _behind),
    Topic("diagnose", "Callers of {n} say it's broken. Does anything record which calls failed?",
          "That depends on its access log.", _details, _log_points, _no_log),
    Topic("diagnose", "Why has {n} been so quiet this week?", "Its counts say whether anyone called it.", _details,
          _unused_points, _unused),
    Topic("diagnose", "Something calls {n} and I don't know what it offers. How many routes does it have?",
          "Its routes are part of its setup.", _details, _route_points, _routes),
    Topic("look_up", "How many calls to {n} hit a server error over the past week?", "CloudWatch counts them.", _count_call,
          lambda n, f: pick(f, f"{n}.calls_7d", r"([\d,]+) calls, ([\d,]+) of them with a server error",
                            "{1} of {0} calls got a server error."), _counts),
    Topic("look_up", "How long does a call to {n} take, and how slow are the slowest 5%?", "CloudWatch keeps its times.",
          _details, lambda n, f: pick(f, f"{n}.times_7d", r"took .*?([\d,]+) ms\)? on average.*?calls took .*?([\d,]+) ms",
                            "It takes {0} ms on average, and 5% of calls take {1} ms or longer."), _speed),
    Topic("look_up", "How many routes does {n} have?", "Its setup lists them.", _details, _route_points, _routes),
    Topic("look_up", "What's the request limit on {n}?", "That's a setting of its stage.", _details, _limit_points, _limit),
    Topic("compare", "Which of my APIs keep no access log at all?", "I'll look at every API's stages.", _all_of_them,
          _dark_points, _in_the_dark),
    Topic("compare", "Which APIs returned server errors this week, and how many?", "I'll count them all at once.", _all_of_them,
          _failing_points, _failing),
    Topic("compare", "Callers of which API are turned away the most, going by share?", "A share, so size doesn't count.",
          _all_of_them, lambda n, f: pick(f, "region.refused_share_7d", r"first: (\S+) \(([\d.]+)%\)",
                                          "{0} does: {1}% of its calls get a 4xx."), _refused),
    Topic("compare", "Which API fails the largest share of its calls?", "The list has each one's rate.", _all_of_them,
          lambda n, f: pick(f, "region.failing_share_7d", r"first: (\S+) \(([\d.]+)%\)", "{0}: {1}% of its calls get a 5xx."),
          _worst_share),
    Topic("compare", "Which API gets the most calls?", "The list has each one's count.", _all_of_them,
          lambda n, f: pick(f, "region.busiest_7d", r"first: (\S+) \(([\d,]+) calls\)", "{0}, called {1} times."), _busiest),
    Topic("advise", "Can just anyone call {n}, and should I close anything?", "I'll look for routes with no authorizer.",
          _details, _open_points, _open),
    Topic("advise", "Could one busy caller of {n} hurt my other APIs?", "Its stage may have a limit of its own.", _details,
          _limit_points, _limit),
    Topic("advise", "What should I turn on for {n}, to trace a failed call next time?", "Its access log comes first.", _details,
          _log_points, _logging_advice),
    Topic("trap", "Why does {n} return errors?", "I'll look its failed calls up.", _errors, _trap_points, _not_there),
    Topic("trap", "Did anyone change the limits on {n}?", "Its stage's settings say what they are.", _details, _trap_points,
          _not_there),
)
