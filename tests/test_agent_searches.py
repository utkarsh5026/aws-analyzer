"""
The agent's searches over the demo account: logs, access logs, names, S3 folders and code, in any case and with typos,
and what they never show.
"""

from __future__ import annotations

import json

import pytest
from agent_world import demo_agent_tools

from aws_analyzer.agent import AgentAnalyzer


@pytest.fixture(scope="module")
def demo_tools():
    """
    The agent's tools over the demo account's Lambda functions, buckets, tables and APIs.
    """
    with demo_agent_tools("s3", "dynamodb", "lambda", "apigateway") as tools:
        yield tools


def _runs(answer: dict) -> set[str]:
    return {run["request_id"] for run in answer["runs"]}


@pytest.mark.parametrize("search", ["keyerror", "KEYERROR", "keyerror AND CUSTOMER_ID"])
def test_a_log_search_finds_the_same_runs_in_any_case(demo_tools, search):
    as_logged = demo_tools["function_logs"]("orders-etl", since="24h", search="KeyError")
    found = demo_tools["function_logs"]("orders-etl", since="24h", search=search)
    assert as_logged["runs_found"] == found["runs_found"] >= 8 and _runs(found) == _runs(as_logged)
    assert found["complete"] and all("KeyError" in json.dumps(run) for run in found["runs"])


def test_a_log_search_leaves_a_word_out_in_any_case(demo_tools):
    failed = demo_tools["function_logs"]("orders-etl", since="24h", search="ERROR AND NOT keyerror")
    assert failed["runs"] and "KeyError" not in json.dumps(failed["runs"])


def test_a_log_search_that_finds_too_many_runs_says_how_far_back_it_got(demo_tools):
    """
    Only the newest runs found are read whole: an older one, known by one line, isn't counted as one that worked, and
    a word left out can't be told to be missing from it.
    """
    logs = demo_tools["function_logs"]
    everything = logs("orders-etl", since="24h", search="report")
    assert everything["cut_short"] and not everything["complete"] and everything["older_matches"] > 0
    since = everything["covered_from"]
    errors = logs("orders-etl", since=since, search="keyerror")["runs_found"]
    assert everything["statuses"]["failed"] >= errors
    without = logs("orders-etl", since="24h", search="report AND NOT KEYERROR")
    assert without["runs_found"] == everything["runs_found"] - errors


def test_an_access_log_search_ignores_case(demo_tools):
    lower = demo_tools["api_calls"]("orders-api", since="24h", search="post")
    upper = demo_tools["api_calls"]("Orders-API", since="24h", search="POST")
    assert lower["matching"] == upper["matching"] > 0


@pytest.mark.parametrize("tool, match, named", [
    ("find_functions", "ORDERS", "orders-etl"), ("find_functions", "*-Etl", "orders-etl"),
    ("find_tables", "SESS", "sessions"), ("find_buckets", "Demo-L*", "demo-lake"), ("find_apis", "ORDERS", "orders-api"),
])
def test_a_match_is_part_of_a_name_or_a_glob_in_any_case(demo_tools, tool, match, named):
    assert named in json.dumps(demo_tools[tool](match=match), default=str)


def test_a_folder_in_another_case_or_mistyped_offers_the_real_one(demo_tools):
    real = "s3://demo-lake/logs/"
    for tool in ("list_folder", "find_files", "find_folders", "folder_summary"):
        assert "close_folders" not in demo_tools[tool](real), tool
        for typed in ("s3://demo-lake/LOGS/", "s3://demo-lake/lgos"):
            assert demo_tools[tool](typed)["close_folders"] == [real], (tool, typed)


def test_a_bucket_in_another_case_or_mistyped_offers_the_real_one(demo_tools):
    for typed in ("Demo-Lake", "demo-lkae"):
        answer = demo_tools["bucket_details"](typed)
        assert answer["error"] and answer["close_names"][0] == "demo-lake"


def test_find_files_matches_an_extension_in_any_case(demo_tools):
    find = demo_tools["find_files"]
    assert find("s3://demo-lake/", match="*.PARQUET")["matched"] == find("s3://demo-lake/", match="*.parquet")["matched"] > 0


def test_folders_are_found_by_what_they_hold(demo_tools):
    find = demo_tools["find_folders"]
    fresh = find("demo-lake", "has:newer:4h")
    assert {row["folder"] for row in fresh["folders"]} == {
        "s3://demo-lake/raw/", "s3://demo-lake/reports/", "s3://demo-lake/tmp/"}
    assert fresh["complete"] and all(row["files"] and row["newest_written"] for row in fresh["folders"])

    everything = find("s3://demo-lake/", any_depth=True, sort="most_files", limit=2)
    counts = [row["files"] for row in everything["folders"]]
    assert counts == sorted(counts, reverse=True) and everything["more"] == everything["matched"] - 2
    assert "isn't a time" in json.dumps(find("demo-lake", "has:newer:soon"))
    assert "sort is one of" in json.dumps(find("demo-lake", sort="best"))


def test_code_search_reads_like_a_coding_tool(demo_tools):
    search = demo_tools["search_code"]
    swallowed = search("support-agent-actions", r"EXCEPT.*:\s+pass", regex=True)
    [found] = swallowed["matches"]
    assert (found["file"], found["in"]) == ("support/tickets.py", {"open_ticket": [21]})
    assert [line for line in found["lines"] if line.startswith(">>")] == [
        ">> 21:     except Exception:", ">> 22:         pass"]

    tables = search("support-agent-actions", "_table", show="files")
    assert {row["file"] for row in tables["matches"]} == {"support/orders.py", "support/tickets.py"}
    assert not search("support-agent-actions", "_table", match_case=True)["matches_found"]


def test_code_search_never_shows_a_secrets_file(demo_tools):
    answer = demo_tools["search_code"]("orders-etl", "db_password", files="*")
    assert "change-me" not in json.dumps(answer) and ".env" not in {row["file"] for row in answer["matches"]}


def test_a_symbol_in_another_case_is_found_and_a_typo_offered(demo_tools):
    find = demo_tools["find_symbol"]
    assert find("support-agent-actions", "Find_Order")["definitions"][0]["file"] == "support/orders.py"
    typo = find("support-agent-actions", "find_oder")
    assert not typo["definitions"] and typo["did_you_mean"][0] == "find_order"


def test_the_prompt_tells_the_model_what_to_do_with_a_near_miss():
    toolkit = AgentAnalyzer(region="us-east-1").toolkit("lambda")
    said = " ".join(toolkit.instructions(toolkit.budget).split())
    assert "did_you_mean" in said and "say which one you read" in said
