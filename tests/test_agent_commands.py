"""
The agent's commands (agent/commands.py): the catalog, which an agent offers, how typed text is read and what the
model is sent, and ask('/name ...') end to end with a scripted model.
"""

from __future__ import annotations

import pytest

from aws_analyzer._kit.errors import _Hint
from aws_analyzer.agent import COMMANDS, AgentCommand, expand_command, offered_commands, parse_command
from aws_analyzer.agent.chats import answer_from_record, answer_record
from aws_analyzer.agent.commands import (
    ANSWER_RULE,
    READ_ONLY_RULE,
    SHARED_COMMANDS,
    SHARED_FOCUS,
    TARGET_KINDS,
    find_command,
    usage,
)
from aws_analyzer.agent.toolkits import DEFAULT_TOOLKITS, TOOLKITS

from test_agent import NOW, aws, make, says, scripted, seeded  # noqa: F401

EVERY = [*DEFAULT_TOOLKITS, "runbooks"]


def test_every_command_is_named_well_and_needs_only_known_toolkits():
    names = [command.name for command in COMMANDS]
    assert len(names) == len(set(names))
    for command in COMMANDS:
        assert parse_command(f"/{command.name}") == (command.name, "")
        assert set(command.toolkits) <= set(TOOLKITS), command.name
        assert command.title and command.about and (command.about_one or command.about_all), command.name
        assert command.target in ("", "optional", "required"), command.name
        if command.needs_target:
            assert "{target}" in command.about_one and not command.about_all, command.name
        if command.about_all:
            assert "{target}" not in command.about_all, command.name


def test_every_tool_a_command_names_is_one_the_agent_has():
    from aws_analyzer.agent import AgentAnalyzer

    core = AgentAnalyzer(region="us-east-1", toolkits=list(DEFAULT_TOOLKITS))
    offered = {tool.__name__ for toolkit in core.toolkits for tool in toolkit.tools()}
    defined = {name for toolkit in core.toolkits for name in vars(type(toolkit)) if not name.startswith("_")}
    tools = offered | (defined & {"preview_file", "s3_triggers"}) | {"read_runbook"}
    for command in COMMANDS:
        for service in TARGET_KINDS:
            for text in (command.about_one, command.about_all, SHARED_FOCUS.get((command.name, service), "")):
                for word in text.replace("(", " ").replace(")", " ").replace(",", " ").split():
                    if "_" in word and word.strip(".:;").islower() and "{" not in word:
                        assert word.strip(".:;'") in tools, (command.name, word)


def test_every_runbook_a_command_follows_is_built_in():
    from aws_analyzer.agent.runbooks import BUILT_IN

    for command in COMMANDS:
        if command.runbook:
            assert (BUILT_IN / command.runbook / "SKILL.md").is_file(), command.name


def test_an_agent_offers_the_shared_commands_and_its_services_own():
    lambda_only = [command.name for command in offered_commands(["lambda"])]
    assert lambda_only[:4] == ["health", "explain", "cost", "security"]
    assert "unusual" not in lambda_only
    assert {"why-failing", "slow", "explain-code"} <= set(lambda_only)
    assert "where-space-goes" not in lambda_only and "trigger-check" not in lambda_only

    on_s3 = [command.name for command in offered_commands(EVERY, "s3")]
    assert on_s3 == ["health", "explain", "cost", "security", "unusual", "where-space-goes", "recent-uploads",
                     "trigger-check"]
    assert "trigger-check" not in [command.name for command in offered_commands(["s3"])]
    assert len(offered_commands(EVERY)) == len(COMMANDS)


def test_a_service_command_reads_as_its_request_with_the_rules():
    asked = expand_command("/why-failing orders-etl since the 2pm deploy", EVERY)
    assert asked.command.name == "why-failing" and asked.service == "lambda"
    assert (asked.target, asked.extra) == ("orders-etl", "since the 2pm deploy")
    assert asked.label == "/why-failing orders-etl -- since the 2pm deploy"
    lines = asked.prompt.splitlines()
    assert lines[0] == "Command: /why-failing orders-etl -- since the 2pm deploy"
    assert lines[1].startswith("Why is the function `orders-etl` failing?")
    assert "Read the runbook 'lambda-failing' first (read_runbook) and follow it." in lines
    assert "Look closely at this too: since the 2pm deploy" in lines
    assert lines[-2:] == [READ_ONLY_RULE, ANSWER_RULE]


def test_without_a_target_a_command_asks_about_every_one():
    asked = expand_command("/why-failing", EVERY)
    assert asked.target == "" and asked.label == "/why-failing"
    assert "Which Lambda functions are failing" in asked.prompt


def test_the_runbook_is_named_only_when_the_agent_can_read_runbooks():
    assert "read_runbook" not in expand_command("/why-failing", ["lambda"]).prompt


def test_a_shared_command_is_worded_for_the_service_it_runs_on():
    on_bucket = expand_command("/health", EVERY, service="s3", target="acme-raw")
    assert on_bucket.label == "/health acme-raw" and on_bucket.service == "s3"
    assert "Check the health of the bucket `acme-raw`" in on_bucket.prompt
    assert SHARED_FOCUS[("health", "s3")] in on_bucket.prompt
    assert SHARED_FOCUS[("health", "lambda")] not in on_bucket.prompt

    everywhere = expand_command("/cost", EVERY)
    assert "every service you have tools for" in everywhere.prompt
    assert f"- Lambda functions: {SHARED_FOCUS[('cost', 'lambda')]}" in everywhere.prompt
    assert f"- S3 buckets: {SHARED_FOCUS[('cost', 's3')]}" in everywhere.prompt


def test_a_typed_target_wins_and_two_dashes_keep_the_pages():
    assert expand_command("/slow report-api", EVERY, service="lambda", target="orders-etl").target == "report-api"
    kept = expand_command("/slow -- only cold starts", EVERY, service="lambda", target="orders-etl")
    assert (kept.target, kept.extra, kept.label) == ("orders-etl", "only cold starts",
                                                     "/slow orders-etl -- only cold starts")
    assert expand_command(kept.label, EVERY).prompt == kept.prompt


def test_a_command_with_no_target_keeps_every_word_as_extra():
    asked = expand_command("/running-now only the GPU ones", EVERY, target="ignored")
    assert (asked.target, asked.extra, asked.label) == ("", "only the GPU ones", "/running-now only the GPU ones")


def test_text_that_isnt_a_command_is_left_alone():
    assert expand_command("Why is orders-etl failing?", EVERY) is None
    assert expand_command("/ not a name", EVERY) is None
    assert parse_command("/Health  acme ") == ("health", "acme")


def test_a_wrong_command_says_what_to_type_instead():
    with pytest.raises(_Hint, match=r"no command /explain-cod .*Try /explain-code"):
        expand_command("/explain-cod orders-etl", EVERY)
    with pytest.raises(_Hint, match=r"no command /where-space-goes"):
        expand_command("/where-space-goes acme", ["lambda"])
    with pytest.raises(_Hint, match=r"/explain-code is about one function: type /explain-code function"):
        expand_command("/explain-code", EVERY)
    with pytest.raises(_Hint, match=r"/unusual can't run on DynamoDB tables"):
        expand_command("/unusual", ["s3", "cloudwatch"], service="dynamodb")


def test_usage_says_how_to_type_it():
    assert usage(find_command("health"), "s3") == "/health [bucket]"
    assert usage(find_command("explain-code")) == "/explain-code function"
    assert usage(find_command("running-now")) == "/running-now"
    assert all(isinstance(command, AgentCommand) for command in SHARED_COMMANDS)


def test_ask_sends_the_commands_request_and_keeps_it_as_typed(seeded):  # noqa: F811
    model = scripted(says("**etl-nightly** fails on a KeyError."))
    core = make(model)
    answer = core.ask("/why-failing etl-nightly", now=NOW)
    assert answer.question == "/why-failing etl-nightly" and answer.command == "why-failing"
    sent = model.prompts[0][-1].content
    assert "Why is the function `etl-nightly` failing?" in sent and READ_ONLY_RULE in sent
    assert answer_from_record(answer_record(answer)).command == "why-failing"
    assert [command.name for command in core.commands("lambda")][-1] == "throttles"


def test_ask_takes_the_pages_service_and_target(seeded):  # noqa: F811
    model = scripted(says("Healthy."))
    core = make(model)
    answer = core.ask("/health", service="lambda", target="etl-nightly", now=NOW)
    assert answer.question == "/health etl-nightly"
    assert "Check the health of the function `etl-nightly`" in model.prompts[0][-1].content


def test_a_plain_question_has_no_command(seeded):  # noqa: F811
    core = make(scripted(says("Fine.")))
    assert core.ask("Is etl-nightly ok?", now=NOW).command == ""
