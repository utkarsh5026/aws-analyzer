"""
A stand-in for the model behind /artifact, on demo.py's Lambda functions: `next_artifact_step(messages)` is what a
model would do next to make the page asked for (report, walkthrough, code, cost or summary), from the function whose errors the
conversation read. What it hasn't read it reads first, and every name and number on its pages comes from the results.
Asked to change a page (Change this), it can make a part shorter, take it out or draw it all in another style, and says so when asked for more.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any

_ASKED = re.compile(r"What was asked for: *(\w*)")
_KINDS = ("walkthrough", "summary", "code", "cost")
_FAILING_LINE = "table.put_item("
_SHOWN_FROM = "def handler("
_CHANGE = re.compile(r'^The user has your page "(?P<page>.*)" \(version (?P<version>\d+)\) open', re.MULTILINE)
_SAID = re.compile(r"^What they said: (.*)$", re.MULTILINE)
_PICKED = re.compile(r"^They picked piece (\d+)", re.MULTILINE)
_HELD = re.compile(r"^(?:Piece \d+|Its pieces):\n(.*)$", re.MULTILINE)
_STYLES = {"print": "print", "meeting": "big-screen", "newspaper": "newspaper", "compact": "compact"}
_CANT = ("I left the page as it was. This demo's answers are scripted, so here I can only make a part shorter, "
         "remove it or change the style. With a real model, ask for any change.")
_FIXES = {
    "KeyError": {
        "name": "Rows with no customer ID", "fix": "Set those rows aside instead of stopping",
        "why": "One row without `customer_id` ends the whole run. Keep the bad rows, and carry on with the rest.",
        "code": 'customer_id = row.get("customer_id")\nif not customer_id:\n    skipped.append(row)\n    continue\n'
                'table.put_item(Item={"pk": customer_id, "sk": row["order_id"]})',
        "after": "Then load the files that failed again.",
    },
    "Timeout": {
        "name": "Runs cut off at the time limit", "fix": "Give it more time, then find the slow part",
        "why": "Lambda stopped these runs part way, so what they were loading is only half done.",
    },
    "ClientError": {
        "name": "Not allowed to write to the table", "error": "AccessDeniedException on PutItem", "fix": "Let its role write to the table",
        "why": "The function's role has no permission to put items in the table it writes to.",
        "after": "Add `dynamodb:PutItem` on the table to the role's policy in IAM.",
    },
}


@dataclass
class ArtifactMove:
    """
    What the stand-in does next: the calls it makes, or the answer it ends with (`text`).
    """

    text: str = ""
    calls: list[tuple[str, dict[str, Any]]] = field(default_factory=list)


def _latest(messages: list[Any], tool: str) -> dict[str, Any] | None:
    """
    The first good result of a tool in the conversation's latest question that called it, None when none did.
    """
    found: dict[str, Any] | None = None
    fresh = True
    for message in messages:
        if message.type == "human":
            fresh = True
        elif message.type == "tool" and message.name == tool:
            result = json.loads(message.content)
            if "error" not in result and (fresh or found is None):
                found, fresh = result, False
    return found


def _causes(errors: dict[str, Any]) -> list[dict[str, Any]]:
    drawn = []
    for cause in errors["causes"]:
        known = _FIXES.get(cause["kind"], {"name": cause["kind"], "fix": "Read one of these runs"})
        drawn.append({"error": cause["message"], **known, "count": cause["count"]})
        if cause["kind"] == "Timeout":
            drawn[-1]["command"] = (f"aws lambda update-function-configuration --function-name {errors['function']} "
                                    f"--region {errors['region']} --timeout 120")
    return drawn


def _chart(errors: dict[str, Any]) -> dict[str, Any]:
    over_time = errors["over_time"]
    lanes = [{"name": drawn["name"], "values": cause["over_time"]}
             for drawn, cause in zip(_causes(errors), errors["causes"])]
    return {"start": over_time["start"], "step_minutes": over_time["step_minutes"], "values": over_time["failed"],
            "what": "failed calls", "of": over_time["calls"], "of_what": "calls", "lanes": lanes}


def _source(errors: dict[str, Any]) -> dict[str, Any]:
    window = errors["window"]
    return {"piece": "source", "text": f"{errors['function']} in {errors['region']}, from {window['from']} to "
                                       f"{window['to']}. Counts are CloudWatch's; causes are from its logs."}


def _report(errors: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
    name, counts, causes = errors["function"], errors["cloudwatch"], _causes(errors)
    logged = sum(cause["count"] for cause in causes)
    return f"Why {name} is failing", [
        {"piece": "hero", "headline": f"{name} failed {counts['errors']} times in a day, and it's speeding up",
         "text": f"That's {counts['error_rate_pct']}% of its {counts['calls']:,} calls. "
                 f"{causes[0]['name']} cause most of the errors it logged.", "chart": _chart(errors)},
        {"piece": "causes", "title": "Three separate problems, and one is most of it",
         "text": f"{logged} failed calls left an error in the logs. These are their causes.", "causes": causes},
        {"piece": "todo", "steps": [
            {"do": "Set aside rows with no customer ID", "gain": f"stops {causes[0]['count']} of {logged} errors",
             "how": "Change `etl.py` line 22 and deploy."},
            *[{"do": cause["fix"], "gain": f"stops {cause['count']} of {logged}"} for cause in causes[1:]]]},
        _source(errors)]


def _summary(errors: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
    counts, causes = errors["cloudwatch"], _causes(errors)
    return f"{errors['function']}, in short", [
        {"piece": "hero", "headline": "Some orders aren't being loaded, and we know why",
         "text": "The job that loads the day's orders stops when an order arrives without a customer ID."},
        {"piece": "whole", "title": "How big it is", "text": "Every time the job ran in the last 24 hours.", "parts": [
            {"name": "ran fine", "count": counts["calls"] - counts["errors"], "tone": "ok"},
            {"name": "failed", "count": counts["errors"], "tone": "bad", "note": "Their orders may be missing."}]},
        {"piece": "todo", "title": "What happens next", "steps": [
            {"do": "Make the job skip those orders and keep them", "gain": "small code change"},
            {"do": "Load the orders that failed again", "gain": "after the change"},
            {"do": "Find out why the customer ID is missing", "gain": f"seen {causes[0]['count']} times"}]},
        _source(errors)]


def _walkthrough(errors: dict[str, Any], details: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
    name = errors["function"]
    bucket = next(each["source"] for each in details["triggers"] if each["kind"] == "S3 bucket")
    queue = next(each["source"] for each in details["triggers"] if each["kind"] == "SQS queue")
    function = {"name": name, "kind": "Lambda function", "service": "lambda"}
    return f"What happens when {name} fails", [
        {"piece": "hero", "headline": "A failed file is forgotten. A failed message comes back.",
         "text": f"Both go to {name}. What sent it decides what happens when it fails."},
        {"piece": "walkthrough", "title": "Follow one", "paths": [
            {"name": "A file", "thing": "file",
             "stops": [{"name": bucket, "kind": "S3 bucket", "service": "s3"}, function,
                       {"name": "Nowhere", "kind": "nothing keeps it"}],
             "steps": [
                 {"at": 1, "title": "A file of orders arrives", "text": f"S3 tells {name} there's a new file. It "
                                                                        "doesn't wait to hear whether it worked."},
                 {"at": 2, "title": "The run fails", "tone": "bad",
                  "text": "One order has no customer ID, so the run stops part way through the file."},
                 {"at": 2, "title": "Lambda tries it again, twice", "tone": "bad",
                  "text": "The file hasn't changed, so it fails the same way."},
                 {"at": 3, "title": "The event is dropped", "tone": "bad",
                  "text": f"No one is told. The file is still in {bucket}, but nothing will load it."}]},
            {"name": "A message", "thing": "message",
             "stops": [{"name": queue, "kind": "SQS queue", "service": "sqs"}, function],
             "steps": [
                 {"at": 1, "title": "A message waits in the queue",
                  "text": f"The queue keeps it until {name} says it's done."},
                 {"at": 2, "title": "The run fails", "tone": "bad", "text": "The queue isn't told it's done."},
                 {"at": 1, "title": "It goes back to the queue", "tone": "ok",
                  "text": "After a while the queue hands it out again, so nothing is lost yet."}]}]},
        {"piece": "todo", "title": "Keep the next one", "steps": [
            {"do": "Send events that fail every try to a queue", "gain": "nothing is dropped",
             "command": f"aws lambda put-function-event-invoke-config --function-name {name} --region "
                        f"{errors['region']} --destination-config "
                        "'{\"OnFailure\":{\"Destination\":\"<your queue's ARN>\"}}'"}]},
        _source(errors)]


def _line_of(lines: list[str], text: str) -> int:
    """
    The number of the first line read that holds `text`.
    """
    return next(int(line.removeprefix(">> ").split(":")[0]) for line in lines if text in line)


def _code(errors: dict[str, Any], source: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
    name, file, lines, causes = errors["function"], source["file"], source["lines"], _causes(errors)
    failing, first = _line_of(lines, _FAILING_LINE), _line_of(lines, _SHOWN_FROM)
    logged = sum(cause["count"] for cause in causes)
    part = {"piece": "code", "file": file, "function": name, "lines": f"{first}-{source['total_lines']}"}
    return f"The code behind {name}'s errors", [
        {"piece": "hero", "headline": "One row without a customer ID stops the whole file",
         "text": f"{name} loads a file of orders one row at a time. Line {failing} expects every row to have a customer "
                 f"ID, and {causes[0]['count']} runs in the last 24 hours met one that didn't."},
        {**part, "title": "What the code does, step by step",
         "failed": {"line": failing, "text": f"{causes[0]['error']}, {causes[0]['count']} times in the last 24 hours"},
         "notes": [
             {"lines": f"{first}-{first + 2}", "title": "Takes one message at a time",
              "text": "Each message says which file of orders to load."},
             {"lines": f"{first + 3}-{first + 4}", "title": "Fetches the file",
              "text": "The message holds a bucket and a key. S3 returns the file they name."},
             {"lines": first + 5, "title": "Reads all of it into memory",
              "text": "The whole file becomes a list of rows, so a very big file needs a lot of memory."},
             {"lines": f"{first + 6}-{failing - 1}", "title": "Adds the row to the database",
              "text": "This happens before the next line can fail, so a row can be in the database and not in DynamoDB."},
             {"lines": failing, "title": "Writes the same row to DynamoDB", "tone": "bad",
              "text": '`row["customer_id"]` fails when a row has no customer ID, and nothing here catches it. The rows '
                      "after it are never saved."}]},
        {**part, "title": "Skip that row, and carry on with the rest",
         "text": "Rows without a customer ID are set aside before anything is saved, and the log says how many.",
         "changes": [
             {"after": first + 1, "with": "    skipped = []"},
             {"after": failing - 2, "with": '                if not row.get("customer_id"):\n'
                                            "                    skipped.append(row)\n                    continue"},
             {"lines": failing + 2, "with": '    print(f"loaded {loaded} orders, skipped {len(skipped)}")'}]},
        {"piece": "todo", "steps": [
            {"do": "Make the change and deploy it", "gain": f"stops {causes[0]['count']} of {logged} errors"},
            {"do": "Decide where skipped rows should go", "gain": "so they aren't lost",
             "how": "The change only counts them. A file in S3 would keep them."},
            {"do": "Load the files that failed again", "gain": "after the change",
             "how": "Rows saved before a failure may be added twice, so check for them first."}]},
        _source(errors)]


def _dollars(amount: float) -> str:
    return f"${amount:,.2f}"


def _cost(details: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
    name, cost = details["function"]["name"], details["monthly_cost_usd"]
    running = round(cost["compute"] + cost["requests"], 2)
    kinds = {"SQS queue": "sqs", "S3 bucket": "s3"}
    callers = [{"name": each["source"], "kind": each["kind"], "service": kinds.get(each["kind"], "")}
               for each in details["triggers"]]
    paid = [("Running it", "lambda", running), ("Writing logs", "logs", cost["logs"]),
            ("Keeping logs", "logs", cost["log_storage"])]
    return f"Where {name}'s money goes", [
        {"piece": "hero", "headline": "Writing logs costs more than running the code",
         "text": f"{name} costs about {_dollars(cost['total'])} a month. {_dollars(cost['logs'])} of it pays for log "
                 "lines."},
        {"piece": "map", "title": "Follow the money", "what": "cost a month",
         "columns": [callers, [{"name": name, "service": "lambda", "note": f"{_dollars(cost['total'])} a month"}],
                     [{"name": label, "service": service, "note": _dollars(amount)} for label, service, amount in paid]],
         "links": [*[{"from": each["name"], "to": name, "text": "calls it"} for each in callers],
                   *[{"from": name, "to": label, "amount": amount, "shown": f"{_dollars(amount)} a month"}
                     for label, _service, amount in paid]]},
        {"piece": "compare", "title": "Two ways to cut it, and only one touches the big number", "options": [
            {"name": "Log less on each call", "big": f"up to {_dollars(cost['logs'])}", "best": True,
             "what": "a month saved. Logs are charged as they arrive, so fewer lines is the only thing that lowers this.",
             "points": [{"label": "Work", "text": "Find what writes so much. Debug settings and libraries are the usual cause."},
                        {"label": "Risk", "text": "You may miss a line you need. Keep the errors."}]},
            {"name": "Delete logs after 30 days", "big": f"up to {_dollars(cost['log_storage'])}",
             "what": "a month saved, and it stops the pile growing.",
             "points": [{"label": "Work", "text": "One command."},
                        {"label": "Risk", "text": "Older logs are gone for good."}],
             "command": f"aws logs put-retention-policy --log-group-name /aws/lambda/{name} --region "
                        f"{details['function']['region']} --retention-in-days 30"}]},
        {"piece": "calculator", "title": "Try a change before you make it", "functions": [name]},
        {"piece": "source", "text": f"{name} in {details['function']['region']}. An {cost['basis']}."}]


def _missing(messages: list[Any], kind: str) -> list[tuple[str, dict[str, Any]]]:
    """
    What the page needs and the conversation hasn't read yet.
    """
    errors = _latest(messages, "function_errors")
    if kind == "cost" and _latest(messages, "function_details") is None:
        return [("function_details", {"function": errors["function"] if errors else "orders-etl"})]
    if errors is None and kind != "cost":
        return [("function_errors", {"function": "orders-etl", "since": "24h"})]
    if kind == "walkthrough" and _latest(messages, "function_details") is None:
        return [("function_details", {"function": errors["function"]})]
    if kind == "code" and _latest(messages, "function_source") is None:
        return [("function_source", {"function": errors["function"]})]
    return []


def _shorter(piece: dict[str, Any]) -> dict[str, Any]:
    """
    A piece with only what it can't do without: no line under its title, and no asides in its lists.
    """
    kept = {key: value for key, value in piece.items() if key not in ("text", "chart") or piece["piece"] in ("source", "text")}
    if "chart" in piece:
        kept["chart"] = {key: value for key, value in piece["chart"].items() if key != "lanes"}
    if piece["piece"] == "causes":
        kept["causes"] = [{key: value for key, value in cause.items() if key not in ("why", "after", "error")}
                          for cause in piece["causes"]]
    if piece["piece"] == "todo":
        kept["steps"] = [{key: value for key, value in step.items() if key != "how"} for step in piece["steps"]]
    return kept


def _restyled(page: str, version: int, style: str, is_made: bool) -> ArtifactMove:
    """
    The whole page in another style, its pieces left as they are.
    """
    if is_made:
        return ArtifactMove(text=f"**{page}** has a new version in another style. What it says is as it was.")
    changed = {"page": page, "version": version, "what": f"In the {style} style", "style": style}
    return ArtifactMove(calls=[("change_page", changed)])


def _next_change(asked: str, page: str, version: int, is_made: bool) -> ArtifactMove:
    """
    The next move of a change to a page: the call that makes it, then a sentence saying what changed.
    """
    said = _SAID.search(asked).group(1).lower()
    picked = _PICKED.search(asked)
    first = int(picked.group(1)) if picked else 1
    style = next((key for word, key in _STYLES.items() if word in said), "")
    if style:
        return _restyled(page, version, style, is_made)
    is_removal = picked is not None and ("remove" in said or "take it out" in said)
    if not is_removal and "short" not in said:
        return ArtifactMove(text=_CANT)
    what = "Took a part out" if is_removal else ("Shorter part" if picked else "Shorter throughout")
    if is_made:
        return ArtifactMove(text=f"**{page}** has a new version: {what.lower()}. The rest is as it was.")
    held = json.loads(_HELD.search(asked).group(1))
    pieces = [held] if picked else held
    changes = ([{"at": first, "remove": True}] if is_removal
               else [{"at": at, "with": _shorter(piece)} for at, piece in enumerate(pieces, start=first)])
    return ArtifactMove(calls=[("change_page", {"page": page, "version": version, "what": what, "changes": changes})])


def next_artifact_step(messages: list[Any]) -> ArtifactMove | None:
    """
    The next move towards the page the last question asks for, or the change to one; None when it asks for neither.
    """
    start = max(i for i, message in enumerate(messages) if message.type == "human")
    asked = str(messages[start].content)
    change = _CHANGE.search(asked)
    if change:
        is_made = any(message.type == "tool" and message.name == "change_page" for message in messages[start:])
        return _next_change(asked, change["page"], int(change["version"]), is_made)
    if "Command: /artifact" not in asked:
        return None
    word = _ASKED.search(asked)
    kind = word.group(1).lower() if word and word.group(1).lower() in _KINDS else "report"

    missing = _missing(messages, kind)
    if missing:
        return ArtifactMove(calls=missing)
    errors = _latest(messages, "function_errors")
    if kind == "walkthrough":
        title, pieces = _walkthrough(errors, _latest(messages, "function_details"))
    elif kind == "cost":
        title, pieces = _cost(_latest(messages, "function_details"))
    elif kind == "code":
        title, pieces = _code(errors, _latest(messages, "function_source"))
    else:
        title, pieces = (_summary if kind == "summary" else _report)(errors)
    if any(message.type == "tool" and message.name == "show_page" for message in messages[start:]):
        return ArtifactMove(text=f"**{title}** is beside this conversation. It only holds what I read here.")
    return ArtifactMove(calls=[("show_page", {"title": title, "pieces": pieces})])
