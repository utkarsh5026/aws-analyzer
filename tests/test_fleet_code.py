"""
Searching every function's code at once: LambdaAnalyzer's search_all_code() and find_symbol_everywhere() on moto's
functions, and what the agent's search_code('*') and find_symbol('*') answer from them.
"""

from __future__ import annotations

import json

import boto3
import pytest
from botocore.exceptions import ClientError
from moto import mock_aws
from test_lambda_functions import REGION, lambda_clients, zipped

from aws_analyzer.agent import AgentAnalyzer
from aws_analyzer.lambda_functions import LambdaAnalyzer
from aws_analyzer.lambda_functions.analysis.fleet_code import own_sources

BILLING = zipped({
    "app.py": "import stripe\nfrom shared import charge\n\n\ndef handler(event, context):\n    return charge(event)\n",
    "shared.py": "def charge(event):\n    return event['Customer_ID']\n",
    "stripe/__init__.py": "API = 'v1'\n", "stripe-9.0.dist-info/METADATA": "Name: stripe\n",
    ".env": "KEY=customer_id-hunter2\n",
})
REPORTS = zipped({"app.py": "def handler(event, context):\n    print(event['customer_id'])\n    return 'customer_id'\n"})
WEB = zipped({"app.js": "exports.handler = async (e) => {\n  return charge(e.customerId)\n}\n"})
BINARY = zipped({"bootstrap": "\x00\x01binary"})
FUNCTIONS = {
    "billing-eu": (BILLING, "python3.12"), "billing-us": (BILLING, "python3.12"), "reports": (REPORTS, "python3.12"),
    "web": (WEB, "nodejs22.x"), "go-tool": (BINARY, "provided.al2023"),
}


@pytest.fixture
def core():
    """
    An analyzer over FUNCTIONS, whose `downloads` lists the functions whose package it downloaded.
    """
    with mock_aws():
        role = boto3.client("iam").create_role(RoleName="r", AssumeRolePolicyDocument="{}")["Role"]["Arn"]
        client = boto3.client("lambda", region_name=REGION)
        for name, (code, runtime) in FUNCTIONS.items():
            client.create_function(FunctionName=name, Runtime=runtime, Role=role, Handler="app.handler",
                                   Code={"ZipFile": code})
        core = LambdaAnalyzer(region=REGION, clients={"lambda": lambda_clients()})
        links = {}
        read_function = core.function

        def function(name, region=None):
            fn = read_function(name, region=region)
            fn.code_location = f"https://code/{name}"
            links[fn.code_location] = name
            return fn

        def download(url, most):
            core.downloads_made.append(links[url])
            return FUNCTIONS[links[url]][0]

        core.downloads_made, core.function, core._download = [], function, download
        yield core


@pytest.fixture
def tools(core):
    """
    The agent's tools reading through `core`, by name.
    """
    agent = AgentAnalyzer(region=REGION, toolkits=["lambda"], lambda_core=core, interrupt_on=False)
    return {tool.__name__: tool for tool in agent.tools()}


def _names(sweep):
    return [(each.search.function.name, each.search.total, each.same_code) for each in sweep.found]


def test_every_functions_code_is_searched_at_once(core):
    found = core.search_all_code("CUSTOMER_id")
    assert _names(found) == [("reports", 2, []), ("billing-eu", 1, ["billing-us"])]
    assert (found.functions, found.searched, found.total, found.functions_found) == (5, 4, 3, 3)
    assert [(each.name, "no source files" in each.why) for each in found.unread] == [("go-tool", True)]
    assert not core.search_all_code("customer_ID", match_case=True).found


def test_code_that_functions_share_is_downloaded_once_and_kept(core):
    core.search_all_code("customer_id")
    assert sorted(core.downloads_made) == ["billing-eu", "go-tool", "reports", "web"]
    core.search_all_code("charge")
    core.find_symbol_everywhere("charge")
    assert len(core.downloads_made) == 4


def test_new_code_is_downloaded_again(core, monkeypatch):
    newer = zipped({"app.py": "def handler(event, context):\n    return 1\n"})
    core.search_all_code("customer_id")
    boto3.client("lambda", region_name=REGION).update_function_code(FunctionName="reports", ZipFile=newer)
    monkeypatch.setitem(FUNCTIONS, "reports", (newer, "python3.12"))
    before = len(core.downloads_made)
    core.search_all_code("customer_id", match="reports")
    assert core.downloads_made[before:] == ["reports"]
    assert not core.search_all_code("customer_id", match="reports").found


def test_only_the_functions_asked_for_are_read(core):
    found = core.search_all_code("customer_id", match="BILLING-*, reprots")
    assert found.functions == 2 and found.missing == {"reprots": ["reports"]}
    assert core.downloads_made == ["billing-eu"]


def test_a_name_is_that_function_and_not_the_ones_that_hold_it(core):
    boto3.client("lambda", region_name=REGION).create_function(
        FunctionName="reports-old", Runtime="python3.12", Handler="app.handler", Code={"ZipFile": REPORTS},
        Role=core.function("reports").role)
    assert core.search_all_code("x", match="reports,").functions == 1
    assert core.search_all_code("x", match="report").functions == 2


def test_libraries_are_searched_when_named_and_secrets_never(core):
    assert not core.search_all_code("API = 'v1'").found
    assert _names(core.search_all_code("API = 'v1'", files="stripe/")) == [("billing-eu", 1, ["billing-us"])]
    everything = core.search_all_code("hunter2", files="*")
    assert not everything.found and everything.functions == 5


def test_limits_name_the_functions_they_left_out(core):
    slow = core.search_all_code("customer_id", seconds=-1)
    assert slow.searched == 0 and len(slow.unread) == 5 and "search again to go on" in slow.unread[0].why
    assert not slow.is_complete
    heavy = core.search_all_code("customer_id", max_total=len(REPORTS))
    assert "billing-us" in {each.name for each in heavy.unread} and "one search downloads" in str(heavy.unread)
    assert {each.name for each in core.search_all_code("x", max_size=10).unread} == set(FUNCTIONS)


def test_a_function_that_cant_be_read_doesnt_stop_the_others(core):
    readable = core.function

    def function(name, region=None):
        if name == "reports":
            raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "GetFunction")
        return readable(name, region=region)

    core.function = function
    found = core.search_all_code("customer_id")
    assert _names(found) == [("billing-eu", 1, ["billing-us"])]
    assert ("reports", "AccessDeniedException") in {(each.name, each.why) for each in found.unread}


def test_a_typo_offers_the_closest_word_in_any_functions_code(core):
    assert core.search_all_code("custmer_id").did_you_mean[0].lower() == "customer_id"
    assert core.find_symbol_everywhere("chrage").did_you_mean == ["charge"]


def test_a_pattern_that_cant_be_read_is_refused_before_any_download(core):
    for call in (lambda: core.search_all_code("(", regex=True), lambda: core.search_all_code("(a+)+", regex=True),
                 lambda: core.search_all_code(" "), lambda: core.find_symbol_everywhere("not a name")):
        with pytest.raises(ValueError):
            call()
    assert not core.downloads_made


def test_a_name_is_followed_through_every_python_function(core):
    found = core.find_symbol_everywhere("Charge")
    [billing] = found.found
    assert billing.same_code == ["billing-us"] and billing.report.definitions[0].file == "shared.py"
    assert billing.report.total_uses == 2 and found.other_runtimes == 2 and found.is_complete


def test_progress_counts_the_packages_read(core):
    ticks = []
    core.search_all_code("customer_id", progress=lambda done, total: ticks.append((done, total)))
    assert ticks == [(1, 4), (2, 4), (3, 4), (4, 4)]


def test_only_a_packages_own_source_is_kept(core):
    small = own_sources(core.function("billing-eu"), BILLING)
    assert b"hunter2" not in small and b"stripe/__init__" not in small and b"shared.py" in small


def test_the_agent_searches_every_function_in_one_call(core, tools):
    answer = tools["search_code"]("*", "customer_id")
    assert [row["function"] for row in answer["matches"]] == ["reports", "billing-eu"]
    assert answer["matches"][1]["same_code_in"] == ["billing-us"] and answer["functions_matched"] == 3
    assert answer["matches"][1]["files"][0]["in"] == {"charge": [2]}
    [(why, unread)] = answer["not_searched"].items()
    assert "no source files" in why and unread == {"functions": 1, "names": ["go-tool"]}
    assert answer["complete"] is False
    assert "hunter2" not in json.dumps(tools["search_code"]("*", "customer_id", files="*"))


def test_the_agents_search_over_some_functions_is_complete_and_can_list_files(tools):
    answer = tools["search_code"]("billing-*,reports", "customer_id", show="files")
    assert answer["complete"] and answer["matches"][0] == {"function": "reports", "matches": 2, "files": {"app.py": 2}}
    missing = tools["search_code"]("reprots,web", "customer_id")
    assert missing["no_such_function"] == {"reprots": {"close_names": ["reports"]}}
    assert "find_functions" in tools["search_code"]("nope-*", "x")["hint"]


def test_the_note_under_an_answer_says_what_a_search_missed(core, tools):
    from aws_analyzer.agent.answers import ToolCall, _coverage_findings
    from aws_analyzer.agent.budget import Budget

    answer = tools["search_code"]("*", "customer_id")
    call = ToolCall("search_code", {"function": "*", "text": "customer_id"}, first="function",
                    coverage={"cut_short": True, "stopped_at": answer["stopped_at"]})
    [(_, note)] = _coverage_findings(call, Budget())
    assert "didn't cover everything: 1 function not read (it holds no source files" in note
    assert "line limit" not in note


def test_the_agents_search_over_many_functions_pages(core, tools, monkeypatch):
    monkeypatch.setattr("aws_analyzer.agent.toolkits.lambda_fleet.FUNCTIONS_AN_ANSWER", 1)
    first = tools["search_code"]("billing-*,reports", "customer_id")
    assert first["next_start"] == 2 and first["more_functions"] == 1 and not first["complete"]
    last = tools["search_code"]("billing-*,reports", "customer_id", start=first["next_start"])
    assert [row["function"] for row in last["matches"]] == ["billing-eu"] and "next_start" not in last


def test_the_agent_follows_a_name_through_every_function(tools):
    answer = tools["find_symbol"]("*", "charge")
    [billing] = answer["matches"]
    assert billing["definitions"][0]["file"] == "shared.py" and billing["same_code_in"] == ["billing-us"]
    assert answer["not_python"].startswith("2 functions") and answer["complete"]
    assert tools["find_symbol"]("*", "chrage")["did_you_mean"] == ["charge"]


def test_the_agent_says_when_the_functions_cant_be_listed(core, tools):
    def refused(region=None, match=None):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "ListFunctions")

    core.list_functions = refused
    answer = tools["search_code"]("*", "x")
    assert "lambda:ListFunctions" in answer["errors"][f"{REGION}:list"] and not answer["complete"]
