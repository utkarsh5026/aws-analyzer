"""
CloudWatch Logs across a region: the search language, how a line is read, repeated errors, the reads that go back from
now in growing slices, and what the log groups cost.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

import boto3
import pytest
from botocore.exceptions import ClientError
from moto import mock_aws

import fake_logs
from aws_analyzer.cloudwatch_logs import (
    CloudWatchLogsAnalyzer, DayLogs, GroupRead, LogGroup, LogLine, busiest_groups, found_lines, group_findings,
    group_problems, groups_verdict, line_buckets, line_headline, lines_verdict, monthly_cost, parse_line_query,
    read_line, short_name, signature_of, totals_of,
)
from aws_analyzer.cloudwatch_logs import analyzer as analyzer_module
from aws_analyzer.cloudwatch_logs.helpers import function_of, group_kind

NOW = datetime.now(timezone.utc).replace(microsecond=0)
GB = 1024 ** 3


@pytest.mark.parametrize("name, kind, short, function", [
    ("/aws/lambda/orders-etl", "lambda", "orders-etl", "orders-etl"),
    ("API-Gateway-Execution-Logs_a1b2/prod", "apigateway", "a1b2/prod", ""),
    ("/aws/vendedlogs/states/nightly", "stepfunctions", "nightly", ""),
    ("/acme/import", "other", "/acme/import", ""),
    ("/aws/lambda/", "lambda", "/aws/lambda/", "/aws/lambda/"),
])
def test_a_log_groups_name_says_what_wrote_it(name, kind, short, function):
    assert (group_kind(name).key, short_name(name), function_of(name)) == (kind, short, function)


@pytest.mark.parametrize("text, line, is_match", [
    ("", "anything", True),
    ("timeout orders", "Orders: a TIMEOUT", True),
    ("timeout orders", "a timeout", False),
    ('"timed out"', "Task timed out after 3 s", True),
    ('"timed out"', "out it timed", False),
    ("timeout -retrying", "timeout, retrying", False),
    ("denied OR throttled", "Throttled", True),
    ("-debug", "INFO fine", True),
    ("-debug", "DEBUG noise", False),
    ('error -"known issue"', "error: a known issue", False),
    ("OR", "anything", True),
    ('"unfinished', "an unfinished line", True),
])
def test_searching_is_by_words_in_any_case(text, line, is_match):
    assert parse_line_query(text).matches(line) is is_match


QUERY_CASES = Path(__file__).resolve().parents[1] / "web" / "src" / "lib" / "lineQuery.cases.json"
QUERIES = ("", "timeout orders", '"timed out" -retrying', "denied OR throttled", "-debug", '"unfinished', "OR", "--x",
           '-"known issue" error', "Zürich")
QUERIED = ("Orders: a TIMEOUT", "Task timed out after 3 s, retrying", "Task timed out after 3 s", "Throttled",
           "DEBUG error x", "ERROR a known issue", "an unfinished line", "ZÜRICH")


def _query_cases() -> list[dict]:
    return [{"search": text, "words": parse_line_query(text).words,
             "matching": {line: parse_line_query(text).matches(line) for line in QUERIED}} for text in QUERIES]


def test_the_page_searches_live_lines_as_the_server_does():
    """
    lineQuery.test.ts checks the page's own reading of a search against this file. After the search changes, write it
    again: python -c "import sys; sys.path[:0] = ['src', 'tests']; import test_cloudwatch_logs as t; t.write_query_cases()"
    """
    assert json.loads(QUERY_CASES.read_text()) == _query_cases()


def write_query_cases() -> None:
    QUERY_CASES.write_text(json.dumps(_query_cases(), indent=2, ensure_ascii=False) + "\n")


def _as_python(pattern: str) -> re.Pattern:
    """
    A CloudWatch %regex% pattern as Python's: the syntax it takes is a subset.
    """
    assert pattern.startswith("%") and pattern.endswith("%") and "(" not in pattern
    return re.compile(pattern[1:-1])


@pytest.mark.parametrize("text", ["keyerror", "KeyError: 'amount'", "a.b OR c|d", '"100% [x]" -no', "one longerword"])
def test_cloudwatch_is_sent_a_pattern_that_loses_no_line_the_search_wants(text):
    query = parse_line_query(text)
    for line in ("KEYERROR: 'AMOUNT' a.b c|d 100% [x] one LongerWord", "keyerror: 'amount' A.B 100% [X] ONE longerword"):
        assert query.matches(line) and _as_python(query.pattern()).search(line)
    assert not _as_python(query.pattern()).search("nothing here")


def test_a_search_cloudwatch_cannot_narrow_reads_every_line():
    assert parse_line_query("").pattern() == ""
    assert parse_line_query("-debug").pattern() == ""
    assert parse_line_query("timeout OR -debug").pattern() == ""
    assert parse_line_query("naïve").pattern() == ""
    assert parse_line_query(" OR ".join(f"word{n}" * 9 for n in range(40))).pattern() == ""
    assert parse_line_query("").pattern(errors_only=True).startswith("%[Ee][Rr]")


@pytest.mark.parametrize("message", [
    "[ERROR] KeyError: 'amount'", "Task timed out after 3.00 seconds", "Traceback (most recent call last):\n  x\nBoom",
    '{"level": "error", "message": "x"}', '{"status":"502","routeKey":"GET /a"}', '{"status": 503}',
    '1.2.3.4 - - [x] "GET / HTTP/1.1" 500 12 -', "ValueError: bad", "level=error msg=x", "FATAL: no",
])
def test_what_is_read_as_an_error_is_asked_of_cloudwatch(message):
    assert read_line(message).level == "error"
    assert _as_python(parse_line_query("").pattern(errors_only=True)).search(message)


@pytest.mark.parametrize("message, level", [
    ("START RequestId: 1 Version: $LATEST", "platform"),
    ("INFO finished with 0 ERROR lines", "info"),
    ("[WARNING] slow", "warn"),
    ("just a line", ""),
    ("the errors were fixed", ""),
    ('{"status": 404}', "warn"),
    ('{"status": 200, "message": "ok"}', ""),
    ('{"message": "x", "errorType": "-"}', ""),
    ('{"message": "x", "errorType": "Boom"}', "error"),
    ("{not json}", ""),
    ("[1, 2]", ""),
])
def test_a_lines_level(message, level):
    assert read_line(message).level == level


def test_a_text_line_says_its_message_without_what_is_written_before_it():
    request = "8f5ce35b-1111-4222-8333-444455556666"
    read = read_line(f"[ERROR]\t2026-12-01T10:00:00.123Z\t{request}\tKeyError: 'amount'\nTraceback ...")
    assert read.request_id == request
    assert line_headline(read.body) == "KeyError: 'amount'"
    assert line_headline(read_line("Traceback (most recent call last):\n  File\nValueError: no").body) == "ValueError: no"
    assert read_line(request).body == request


def test_a_json_lines_message_and_the_fields_left():
    read = read_line(json.dumps({"level": "ERROR", "message": "no stock", "requestId": "r-1", "sku": "A1",
                                 "errorType": "StockError"}))
    assert (read.body, read.request_id, read.fields) == ("StockError: no stock", "r-1", {"sku": "A1"})
    call = read_line(json.dumps({"status": 502, "httpMethod": "POST", "resourcePath": "/orders", "ip": "1.2.3.4"}))
    assert (call.body, call.fields) == ("502 POST /orders", {"ip": "1.2.3.4"})
    run = read_line(json.dumps({"type": "platform.report", "record": {"requestId": "r-2", "status": "success"}}))
    assert (run.level, run.body, run.request_id) == ("platform", "platform.report success", "r-2")


def test_lines_of_the_same_problem_share_a_signature():
    ids = ("8f5ce35b-1111-4222-8333-444455556666", "00000000-1111-4222-8333-444455556666")
    first, second = (signature_of(f"Timeout after {n}.5 s for {request}") for n, request in zip((3, 41), ids))
    assert first == second == "Timeout after <n> s for <id>"
    assert signature_of("read s3://raw/17.csv on EC2 in 3 s") == "read s3://raw/<n>.csv on EC2 in <n> s"
    assert signature_of("KeyError: 'amount'") != signature_of("KeyError: 'price'")


def _read(group: str, *messages: str, **more: object) -> GroupRead:
    lines = [LogLine(NOW - timedelta(minutes=index), group, "s", text, f"{group}{index}")
             for index, text in enumerate(messages)]
    return GroupRead(group, lines, NOW - timedelta(hours=1), **more)


def test_the_same_error_in_two_groups_is_one_problem():
    reads = [_read("/a", "ERROR boom 1", "ERROR boom 2", "INFO fine"), _read("/b", "ERROR boom 3", "ERROR other")]
    found = found_lines(reads)
    problems = group_problems(found)
    assert [(p.count, p.signature, p.groups) for p in problems] == [
        (3, "boom <n>", {"/a": 2, "/b": 1}), (1, "other", {"/b": 1})]
    assert problems[0].last == NOW and problems[0].first == NOW - timedelta(minutes=1)
    totals = totals_of(reads, found)
    verdict = lines_verdict(parse_line_query(""), totals, errors_only=False)
    assert verdict.tone == "bad" and verdict.headline == "4 error lines in 2 log groups, from 2 problems"
    assert verdict.detail == "Most repeated (3×), in /a: boom 3."


def test_a_verdict_never_says_nothing_when_a_group_was_left_unread():
    query = parse_line_query("needle")
    whole = lines_verdict(query, totals_of([_read("/a")], []), errors_only=True)
    assert (whole.tone, whole.headline) == ("ok", "No error line matching this search in the 1 log group searched")
    partial = lines_verdict(query, totals_of([_read("/a", cut_short=True)], []), errors_only=True)
    assert partial.tone == "warn" and "among the lines read" in partial.headline and "oldest lines" in partial.detail
    refused = lines_verdict(query, totals_of([GroupRead("/a", error="AccessDeniedException")], []), errors_only=False)
    assert refused.headline == "None of the log groups could be read"
    assert lines_verdict(query, totals_of([], []), errors_only=False).headline == "No log group to search"
    some = [_read("/a", "a needle", cut_short=True)]
    assert lines_verdict(query, totals_of(some, found_lines(some)), errors_only=False).headline == (
        "At least 1 line in 1 log group, none of them an error")


def test_lines_are_counted_in_slices_of_the_window():
    found = found_lines([_read("/a", "ERROR x", "INFO y", "INFO z")])
    buckets = line_buckets(found, NOW - timedelta(minutes=4), NOW, buckets=4)
    assert [(bucket.lines, bucket.errors) for bucket in buckets] == [(0, 0), (0, 0), (1, 0), (2, 1)]


def _group(name: str, stored: int, lines: float = 0, **more: object) -> LogGroup:
    daily = [DayLogs(NOW, lines, lines * 1000) for _ in range(7)]
    return LogGroup(name, stored_bytes=stored, daily=daily, **more)


def test_the_busiest_groups_are_searched_first():
    groups = [_group("quiet", 9 * GB), _group("busy", 1, 50), _group("some", 1, 5), _group("ia", 1, 99,
                                                                                         log_class="ESSENTIALS")]
    assert [group.name for group in busiest_groups(groups)] == ["busy", "some"]
    assert [group.name for group in busiest_groups([LogGroup("a", stored_bytes=1), LogGroup("b", stored_bytes=2)])] == [
        "b", "a"]


def test_a_group_that_keeps_every_line_is_told_how_to_stop():
    group = LogGroup("/acme/x", stored_bytes=100 * GB)
    (level, message), = group_findings(group)
    assert level == "info" and "costing $3.00/month" in message
    assert message.endswith("aws logs put-retention-policy --log-group-name '/acme/x' --retention-in-days 30")
    assert not group_findings(LogGroup("/x", retention_days=7))
    assert "Essentials" in group_findings(LogGroup("/x", retention_days=7, log_class="INFREQUENT_ACCESS"))[0][1]
    assert "Delivery" in group_findings(LogGroup("/x", retention_days=2, log_class="DELIVERY"))[0][1]


def test_what_logs_cost():
    group = LogGroup("x", stored_bytes=10 * GB, daily=[DayLogs(NOW, 1, GB)] * 7)
    assert monthly_cost(group) == pytest.approx(30 * 0.5 + 0.3)
    assert monthly_cost(group, {"ingestion_gb": 1.0}) == pytest.approx(30.3)
    assert monthly_cost(LogGroup("x")) is None
    verdict = groups_verdict([group, _group("y", 0, retention_days=3)])
    assert verdict.tone == "warn" and verdict.headline == "Logs cost about $15.30 a month across 2 log groups"
    assert verdict.detail == "x is 100% of it. 1 log group keeps every line for ever."
    assert groups_verdict([]).headline == "No log groups in this region"


@pytest.fixture
def core(monkeypatch):
    with mock_aws():
        fake_logs.seed(NOW)
        yield CloudWatchLogsAnalyzer(region="us-east-1")


def _listed(core: CloudWatchLogsAnalyzer) -> dict[str, LogGroup]:
    listing = core.groups()
    core.add_activity(listing)
    assert not listing.errors
    return {group.name: group for group in listing.groups}


def test_the_groups_and_what_they_were_sent(core):
    groups = _listed(core)
    assert set(groups) == set(fake_logs.GROUPS)
    checkout = groups[fake_logs.CHECKOUT]
    assert checkout.stored_bytes == 212 * GB and checkout.retention_days is None and len(checkout.daily) == 7
    assert checkout.lines == pytest.approx(410_000 * 6.6, rel=0.1)
    assert groups[fake_logs.POSTGRES].retention_days == 90
    assert core.metrics_read == 2 * len(groups)
    assert [group.name for group in busiest_groups(list(groups.values()), most=2)] == [
        fake_logs.CHECKOUT, fake_logs.PAYMENTS]


def test_one_request_followed_through_two_services(core):
    start, end = core.time_range("24h")
    reads = core.read_lines(list(_listed(core).values()), start, end, search=fake_logs.FAILED_REQUEST)
    found = found_lines(reads)
    assert {each.line.group for each in found} == {fake_logs.CHECKOUT, fake_logs.PAYMENTS}
    assert not any(read.cut_short or read.error for read in reads)
    assert all(read.covered_from <= start + timedelta(seconds=1) for read in reads)


def test_only_errors_and_the_newest_when_there_are_more(core):
    group = _listed(core)[fake_logs.CHECKOUT]
    start, end = core.time_range("24h")
    everything, = core.read_lines([group], start, end, errors_only=True)
    assert everything.lines and all(read_line(line.message).level == "error" for line in everything.lines)
    newest, = core.read_lines([group], start, end, errors_only=True, limit=3)
    assert newest.lines == everything.lines[-3:] and newest.cut_short
    assert newest.covered_from == newest.lines[0].time


class _Paged:
    """
    A Logs client over lines a second apart whose FilterLogEvents hands back `page` of a window's lines at a time, the
    oldest first, as AWS does.
    """

    def __init__(self, count: int, page: int):
        self.times = [int((NOW - timedelta(seconds=n)).timestamp() * 1000) for n in range(count)][::-1]
        self.page, self.windows = page, []

    def filter_log_events(self, **asked):
        self.windows.append((asked["startTime"], asked["endTime"]))
        held = [at for at in self.times if asked["startTime"] <= at <= asked["endTime"]]
        begin = int(asked.get("nextToken", 0))
        events = [{"timestamp": at, "message": f"line {at}", "eventId": str(at)} for at in held[begin:begin + self.page]]
        more = {"nextToken": str(begin + self.page)} if begin + self.page < len(held) else {}
        return {"events": events, **more}


def test_a_busy_group_is_read_back_from_now_without_holes():
    client = _Paged(20_000, page=100)
    core = CloudWatchLogsAnalyzer(region="us-east-1", client=client)
    read, = core.read_lines([LogGroup("/busy")], NOW - timedelta(hours=5), NOW, limit=300)
    times = [int(line.time.timestamp() * 1000) for line in read.lines]
    assert times == client.times[-300:] and read.cut_short


def test_reading_stops_at_its_requests_and_says_how_far_back_it_got(monkeypatch):
    monkeypatch.setattr(analyzer_module, "_MOST_REQUESTS", 6)
    client = _Paged(20_000, page=100)
    core = CloudWatchLogsAnalyzer(region="us-east-1", client=client)
    read, = core.read_lines([LogGroup("/busy")], NOW - timedelta(hours=5), NOW, search="nowhere")
    assert read.cut_short and not read.lines and read.requests <= 6
    assert read.covered_from is None or NOW - timedelta(hours=1) < read.covered_from < NOW


def test_a_quiet_group_is_read_in_one_request():
    client = _Paged(5, page=100)
    core = CloudWatchLogsAnalyzer(region="us-east-1", client=client)
    read, = core.read_lines([_group("/quiet", 0)], NOW - timedelta(days=7), NOW)
    assert len(read.lines) == 5 and len(client.windows) == 1 and not read.cut_short


def test_a_group_that_cannot_be_read_does_not_stop_the_others(core):
    start, end = core.time_range("1h")
    missing, there = core.read_lines([LogGroup("/gone"), LogGroup(fake_logs.CHECKOUT)], start, end)
    assert missing.error == "ResourceNotFoundException" and not missing.cut_short
    assert there.lines and not there.error


def test_activity_that_is_refused_is_noted(core):
    class Refusing:
        def get_paginator(self, _):
            raise ClientError({"Error": {"Code": "AccessDeniedException"}}, "GetMetricData")

    core._clients["cloudwatch"] = Refusing()
    listing = core.groups()
    core.add_activity(listing)
    assert listing.errors == {"activity": "AccessDeniedException"} and listing.groups[0].daily is None


def test_the_lines_beside_one(core):
    """
    AWS leaves out a line at endTime and moto keeps it, so moto gives one line fewer before the moment asked for.
    """
    start, end = core.time_range("24h")
    line = core.read_lines([LogGroup(fake_logs.CHECKOUT)], start, end, search="timed out")[0].lines[-1]
    around = core.lines_around(line.group, line.stream, line.time, each=3)
    assert len(around) == 5 and around == sorted(around, key=lambda each: each.time)
    assert around[2].message == line.message


def test_a_window_that_ends_before_it_starts():
    with pytest.raises(ValueError, match="before until="):
        CloudWatchLogsAnalyzer.time_range("1h", "2h")


def test_a_region_without_log_groups():
    with mock_aws():
        core = CloudWatchLogsAnalyzer(boto3.Session(region_name="eu-west-1"))
        listing = core.groups()
        core.add_activity(listing)
        assert listing.groups == [] and core.metrics_read == 0


def test_an_error_nodejs_writes_as_an_object_reads_as_its_message():
    line = read_line('{"level": "ERROR", "message": {"errorType": "TypeError", "errorMessage": "no total"}}')
    assert (line.level, line.body) == ("error", "TypeError: no total")
    assert line.fields["message"] == {"errorType": "TypeError", "errorMessage": "no total"}


def test_an_access_log_line_says_its_method_once():
    assert read_line('{"status": "200", "httpMethod": "GET", "routeKey": "GET /search"}').body == "200 GET /search"
    assert read_line('{"status": 504, "httpMethod": "POST", "path": "/orders"}').body == "504 POST /orders"
