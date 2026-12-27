"""
The agent's commands (agent/commands.py): the catalog, which an agent offers, how typed text is read and what the
model is sent, and ask('/name ...') end to end with a scripted model.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from aws_analyzer._kit.errors import _Hint
from aws_analyzer.agent import (
    COMMANDS,
    AgentCommand,
    AgentView,
    command_from_text,
    expand_command,
    load_commands,
    offered_commands,
    parse_command,
)
from aws_analyzer.agent.command_files import (
    BUILT_IN,
    BUILT_IN_SOURCE,
    GLOBAL_FOLDER,
    CommandSource,
    command_sources,
    split_sections,
)
from aws_analyzer.agent.chats import answer_from_record, answer_record
from aws_analyzer.agent.commands import (
    ANSWER_RULE,
    READ_ONLY_RULE,
    TARGET_KINDS,
    find_command,
    usage,
    with_added,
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
        assert command.title and command.about and command.request(has_target=True), command.name
        assert command.target in ("", "optional", "required"), command.name
        assert command.source == BUILT_IN_SOURCE and command.path.endswith(f"{command.name}.md"), command.name
        if command.needs_target:
            assert "$TARGET" in command.request(has_target=True) and not command.body_all, command.name
        assert "$TARGET" not in command.body_all, command.name
        assert set(dict(command.focus)) <= set(command.services), command.name


def test_every_built_in_command_is_a_markdown_file_that_loads():
    files = sorted(path.stem for path in BUILT_IN.glob("*/*.md"))
    assert files == sorted(command.name for command in COMMANDS)
    assert len(files) == 29
    assert not list(BUILT_IN.glob("*.md"))


def test_each_built_in_command_sits_in_global_or_its_services_folder():
    for command in COMMANDS:
        folder = Path(command.path).parent.name
        if command.is_shared or command.is_general:
            assert folder == GLOBAL_FOLDER, command.name
        else:
            assert folder == command.toolkits[0] and folder in TARGET_KINDS, command.name


def test_a_command_in_a_service_folder_is_that_services(tmp_path):
    (tmp_path / "dynamodb").mkdir()
    (tmp_path / "global").mkdir()
    (tmp_path / "dynamodb" / "hot-keys.md").write_text("---\ndescription: Hot keys.\n---\nFind hot keys.")
    (tmp_path / "dynamodb" / "both.md").write_text("---\ndescription: B.\ntoolkits: s3 lambda\n---\nx")
    (tmp_path / "global" / "tidy.md").write_text("---\ndescription: Leftovers.\n---\nFind leftovers.")
    shelf = load_commands([CommandSource("yours", tmp_path)])
    found = {command.name: command for command in shelf.commands}
    assert not shelf.problems
    assert found["hot-keys"].toolkits == ("dynamodb",)
    assert found["both"].toolkits == ("s3", "lambda")
    assert found["tidy"].is_general
    assert [each.name for each in offered_commands(["s3"], added=shelf.commands)][-1] == "tidy"


def test_every_tool_a_command_names_is_one_the_agent_has():
    from aws_analyzer.agent import AgentAnalyzer

    core = AgentAnalyzer(region="us-east-1", toolkits=list(DEFAULT_TOOLKITS))
    offered = {tool.__name__ for toolkit in core.toolkits for tool in toolkit.tools()}
    defined = {name for toolkit in core.toolkits for name in vars(type(toolkit)) if not name.startswith("_")}
    tools = offered | (defined & {"preview_file", "s3_triggers"}) | {"read_runbook"}
    for command in COMMANDS:
        for service in TARGET_KINDS:
            for text in (command.body_one, command.body_all, command.body, command.focus_on(service)):
                for word in text.replace("(", " ").replace(")", " ").replace(",", " ").split():
                    if "_" in word and word.strip(".:;").islower() and "$" not in word:
                        assert word.strip(".:;'") in tools, (command.name, word)


def test_every_runbook_a_command_follows_is_built_in():
    from aws_analyzer.agent.runbooks import BUILT_IN

    for command in COMMANDS:
        if command.runbook:
            assert (BUILT_IN / command.runbook / "SKILL.md").is_file(), command.name


def test_an_agent_offers_the_shared_commands_and_its_services_own():
    lambda_only = [command.name for command in offered_commands(["lambda"])]
    assert lambda_only[:6] == ["health", "explain", "cost", "security", "artifact", "why-failing"]
    assert "unusual" not in lambda_only
    assert {"why-failing", "slow", "explain-code"} <= set(lambda_only)
    assert "where-space-goes" not in lambda_only and "trigger-check" not in lambda_only

    on_s3 = [command.name for command in offered_commands(EVERY, "s3")]
    assert on_s3 == ["health", "explain", "cost", "security", "unusual", "artifact", "where-space-goes",
                     "recent-uploads", "trigger-check"]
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
    health = find_command("health")
    assert health.focus_on("s3") in on_bucket.prompt
    assert health.focus_on("lambda") not in on_bucket.prompt

    everywhere = expand_command("/cost", EVERY)
    assert "every service you have tools for" in everywhere.prompt
    cost = find_command("cost")
    assert f"- Lambda functions: {cost.focus_on('lambda')}" in everywhere.prompt
    assert f"- S3 buckets: {cost.focus_on('s3')}" in everywhere.prompt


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
    assert all(isinstance(command, AgentCommand) for command in COMMANDS)


def test_ask_sends_the_commands_request_and_keeps_it_as_typed(seeded):  # noqa: F811
    model = scripted(says("**etl-nightly** fails on a KeyError."))
    core = make(model)
    answer = core.ask("/why-failing etl-nightly", now=NOW)
    assert answer.question == "/why-failing etl-nightly" and answer.command == "why-failing"
    sent = model.prompts[0][-1].content
    assert "Why is the function `etl-nightly` failing?" in sent and READ_ONLY_RULE in sent
    assert answer_from_record(answer_record(answer)).command == "why-failing"
    own = [command.name for command in core.commands("lambda") if command.toolkits == ("lambda",)]
    assert own[0] == "why-failing"


def test_ask_takes_the_pages_service_and_target(seeded):  # noqa: F811
    model = scripted(says("Healthy."))
    core = make(model)
    answer = core.ask("/health", service="lambda", target="etl-nightly", now=NOW)
    assert answer.question == "/health etl-nightly"
    assert "Check the health of the function `etl-nightly`" in model.prompts[0][-1].content


def test_a_plain_question_has_no_command(seeded):  # noqa: F811
    core = make(scripted(says("Fine.")))
    assert core.ask("Is etl-nightly ok?", now=NOW).command == ""


HOT_KEYS = """---
description: Partition keys that take most of a table's traffic.
toolkits: dynamodb
target: required
argument-hint: table
---
Find the hot partition keys of the table $TARGET with table_details and table_shape.
"""

RECAP = """---
description: A short recap of the conversation so far.
---
Recap what we found so far in five bullets. Focus on: $ARGUMENTS
"""


def write_commands(folder, **files):
    folder.mkdir(exist_ok=True)
    for name, text in files.items():
        (folder / f"{name.replace('_', '-')}.md").write_text(text)
    return folder


def test_a_markdown_file_is_a_command_named_for_it():
    command = command_from_text(HOT_KEYS, name="hot-keys", source="mine", path="/x/hot-keys.md")
    assert (command.name, command.title, command.toolkits, command.target, command.kind) == (
        "hot-keys", "Hot keys", ("dynamodb",), "required", "table")
    assert command.about == "Partition keys that take most of a table's traffic." and command.source == "mine"
    assert usage(command) == "/hot-keys table" and not command.is_shared and not command.is_general


def test_the_body_decides_whether_a_target_is_taken_unless_front_matter_says():
    says_target = "---\ndescription: d\n---\nLook at $TARGET."
    assert command_from_text(says_target, name="a", source="s").target == "optional"
    assert command_from_text(RECAP, name="recap", source="s").target == ""
    with pytest.raises(ValueError, match="required, optional or none"):
        command_from_text("---\ndescription: d\ntarget: maybe\n---\nx", name="a", source="s")


@pytest.mark.parametrize("text, name, wrong", [
    ("Just text, no front matter.", "a", "front matter"),
    ("---\ntitle: t\n---\nx", "a", "no description"),
    ("---\ndescription: d\n---\n", "a", "no request"),
    (RECAP, "Hot_Keys", "can't be typed"),
    ("---\ndescription: d\n---\nx\n## On lamda\ny", "a", "'lamda' isn't a service"),
    ("---\ndescription: d\norder: first\n---\nx", "a", "its order is 'first'"),
])
def test_a_command_file_that_isnt_right_says_what_to_fix(text, name, wrong):
    with pytest.raises(ValueError, match=wrong):
        command_from_text(text, name=name, source="s")


TIDY = """---
description: Leftovers worth deleting.
---
Find leftovers that cost money for nothing.

## With a target

Look only at the $KIND $TARGET.

## Without one

Look at every $KIND, biggest first.

## On s3

Unfinished multipart uploads and noncurrent versions.

## On lambda

Old versions and log groups kept forever.

## Notes

Rank by monthly cost.
"""


def test_a_body_splits_into_a_request_with_and_without_a_target_and_one_per_service():
    command = command_from_text(TIDY, name="tidy", source="mine")
    assert command.is_shared and command.services == ("s3", "lambda") and command.target == "optional"
    assert command.focus_on("s3") == "Unfinished multipart uploads and noncurrent versions."
    assert split_sections(TIDY.split("---\n", 2)[2]).lead == ["Find leftovers that cost money for nothing.", ""]

    on_bucket = expand_command("/tidy acme-raw", ["s3", "lambda"], service="s3", added=[command])
    assert "Find leftovers that cost money for nothing.\n\nLook only at the bucket `acme-raw`." in on_bucket.prompt
    assert "noncurrent versions" in on_bucket.prompt and "Old versions" not in on_bucket.prompt
    assert "Look at every" not in on_bucket.prompt

    everywhere = expand_command("/tidy", ["s3", "lambda"], added=[command])
    assert "Look at every resource, biggest first." in everywhere.prompt
    assert "- S3 buckets: Unfinished" in everywhere.prompt and "- Lambda functions: Old versions" in everywhere.prompt
    assert "## Notes\n\nRank by monthly cost." in command.focus_on("lambda")
    assert [each.name for each in offered_commands(["dynamodb"], added=[command])].count("tidy") == 0


def test_a_markdown_command_fills_in_its_words_and_keeps_the_rules():
    hot = command_from_text(HOT_KEYS, name="hot-keys", source="mine")
    asked = expand_command("/hot-keys orders -- since Monday", [*EVERY], added=[hot])
    assert asked.label == "/hot-keys orders -- since Monday" and asked.service == "dynamodb"
    assert "hot partition keys of the table `orders`" in asked.prompt
    assert "Look closely at this too: since Monday" in asked.prompt
    assert READ_ONLY_RULE in asked.prompt and ANSWER_RULE in asked.prompt
    with pytest.raises(_Hint, match="about one table: type /hot-keys table"):
        expand_command("/hot-keys", EVERY, added=[hot])


def test_arguments_take_every_word_and_a_command_needing_no_toolkit_runs_anywhere():
    recap = command_from_text(RECAP, name="recap", source="mine")
    asked = expand_command("/recap the timeouts", ["lambda"], service="lambda", added=[recap])
    assert "Focus on: the timeouts" in asked.prompt and "Look closely" not in asked.prompt
    assert recap in offered_commands(["s3"], "s3", added=[recap])


def test_a_command_needing_a_toolkit_the_agent_lacks_isnt_offered():
    hot = command_from_text(HOT_KEYS, name="hot-keys", source="mine")
    assert hot not in offered_commands(["lambda"], added=[hot])
    with pytest.raises(_Hint, match="no command /hot-keys"):
        expand_command("/hot-keys orders", ["lambda"], added=[hot])


def test_a_file_with_a_built_in_name_replaces_it_in_its_place():
    mine = command_from_text("---\ndescription: Mine.\ntoolkits: lambda\n---\nMy own check.", name="slow",
                             source="mine")
    merged = with_added([mine])
    assert len(merged) == len(COMMANDS) and merged[[c.name for c in COMMANDS].index("slow")] is mine
    assert "My own check." in expand_command("/slow", EVERY, added=[mine]).prompt


def test_load_commands_reads_a_folder_and_says_why_a_file_didnt_load(tmp_path):
    folder = write_commands(tmp_path / "team", hot_keys=HOT_KEYS, recap=RECAP, broken="no front matter")
    (folder / "README.md").write_text("About these commands.")
    later = write_commands(tmp_path / "mine", recap=RECAP.replace("five", "three"))
    shelf = load_commands(command_sources([folder, later / "recap.md", tmp_path / "gone"]))
    assert [c.name for c in shelf.commands] == ["hot-keys", "recap"]
    assert "three bullets" in shelf.commands[1].body and shelf.commands[1].source == "recap.md"
    problems = {p.path.rsplit("/", 1)[-1]: p.message for p in shelf.problems}
    assert set(problems) == {"broken.md", "gone"} and "front matter" in problems["broken.md"]


def test_the_default_folder_is_read_only_when_its_there_and_off_turns_it_off(tmp_path, monkeypatch):
    monkeypatch.setenv("AWS_ANALYZER_COMMANDS", "off")
    assert command_sources(True) == []
    monkeypatch.setenv("AWS_ANALYZER_COMMANDS", str(tmp_path / "nothing"))
    assert [p.message for p in load_commands(command_sources(True)).problems] == [
        "there's no folder or file there: check the path given to commands="]
    monkeypatch.delenv("AWS_ANALYZER_COMMANDS")
    monkeypatch.setenv("HOME", str(tmp_path))
    default = command_sources(True)
    assert default[0].default and load_commands(default).problems == []
    assert command_sources(False) == []


def test_ask_runs_a_markdown_command_read_at_each_question(seeded, tmp_path):  # noqa: F811
    folder = write_commands(tmp_path / "cmds", recap=RECAP)
    model = scripted(says("Five bullets."), says("Three bullets."))
    core = make(model, commands=folder)
    answer = core.ask("/recap errors", now=NOW)
    assert answer.command == "recap" and "Focus on: errors" in model.prompts[0][-1].content
    (folder / "recap.md").write_text(RECAP.replace("five", "three"))
    core.ask("/recap", now=NOW)
    assert "three bullets" in model.prompts[1][-1].content
    assert "recap" in [c.name for c in core.commands("s3")]


def test_the_commands_report_lists_yours_and_what_didnt_load(seeded, tmp_path, capsys):  # noqa: F811
    folder = write_commands(tmp_path / "cmds", recap=RECAP, hot_keys=HOT_KEYS, broken="nope")
    view = AgentView(make(commands=folder, toolkits=["lambda"]), mode="text")
    view.commands()
    out = capsys.readouterr().out
    assert "/recap" in out and "/why-failing" in out and "cmds" in out
    assert "broken.md isn't a command" in out and "/hot-keys isn't offered: it needs the dynamodb" in out
    view.commands("lambda")
    assert "/where-space-goes" not in capsys.readouterr().out
