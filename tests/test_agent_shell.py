"""
The agent's shell: its commands give what the real ones give (tests/shell_commands.txt, written by bash, GNU's tools,
mawk and jq on the same files), it forgives how a name is typed, it can't write, start a program or show a secret, and
over the demo account it reads functions' code, their logs and the conversation's earlier results.
"""

from __future__ import annotations

import json
import re
import time
from pathlib import Path

import pytest
from test_agent import aws, calls, make, says, scripted, seeded  # noqa: F401

from aws_analyzer.agent import AgentAnalyzer, summarize_shell
from aws_analyzer.agent.shell import FileInfo, FileSet, Meter, ShellAnswer, ShellError, ShellFolder, Tree, run_line
from aws_analyzer.agent.shell.tree import LIBRARY, SECRET

COMMANDS = Path(__file__).with_name("shell_commands.txt")


class Folder(ShellFolder):
    """
    /d: files in memory, some of them a library's or secret, `broken` ones that can't be read.
    """

    name = "d"
    about = "some files"

    def __init__(self, files: dict[str, str], kinds: dict[str, str] | None = None, cut_short: str = ""):
        self.files = files
        self.kinds = kinds or {}
        self.cut_short = cut_short

    def names(self, above):
        return {}

    def open(self, names):
        return (), FileSet({name: FileInfo(len(text), self.kinds.get(name, "")) for name, text in self.files.items()},
                           self.files.__getitem__, self.cut_short)


def read_recorded() -> tuple[dict[str, str], list[tuple[str, str]]]:
    """
    (each file's text, each command with what the real tools wrote) in shell_commands.txt.
    """
    parts = re.split(r"(?m)^([@$]) (.*)\n", COMMANDS.read_text())[1:]
    found = list(zip(parts[::3], parts[1::3], parts[2::3]))
    return {name: text for mark, name, text in found if mark == "@"}, [(name, text) for mark, name, text in found if mark == "$"]


FILES, RECORDED = read_recorded()


def squeezed(text: str) -> list[str]:
    """
    Lines without their padding: uniq -c and wc pad their counts differently from one version to the next.
    """
    return [" ".join(line.split()) for line in text.rstrip("\n").split("\n")]


def sh(command: str, files: dict[str, str] | None = None, **settings) -> ShellAnswer:
    return run_line(Tree([Folder(FILES if files is None else files, **settings)]), f"cd /d; {command}")


@pytest.mark.parametrize("command,expected", RECORDED, ids=[command for command, _ in RECORDED])
def test_a_command_gives_what_the_real_one_gives(command, expected):
    answer = sh(command)
    assert squeezed("\n".join(answer.lines)) == squeezed(expected) and not answer.problems


def test_a_search_that_finds_nothing_in_that_case_is_tried_in_any():
    answer = sh("grep -rn orders_table .")
    assert answer.lines == ["./app.py:2:TABLE = os.environ['ORDERS_TABLE']"]
    assert "in that case" in answer.notes[0]
    exact = sh("grep -n TABLE lib/tickets.py")
    assert exact.lines == ["2:table = 'TICKETS_TABLE'"] and not exact.notes


def test_a_search_that_finds_nothing_names_words_spelled_like_it():
    answer = sh("grep -rn open_tiket .")
    assert not answer.lines and not answer.is_ok and "open_ticket" in answer.notes[-1]


@pytest.mark.parametrize("command,near", [
    ("cat APP.PY", None), ("cat Lib/Tickets.py", None), ("cat ap.py", "app.py"), ("cat lib/tikets.py", "tickets.py"),
    ("grpe x app.py", "grep")])
def test_names_are_found_in_any_case_and_a_typo_gets_the_closest(command, near):
    answer = sh(command)
    if near is None:
        assert answer.lines and not answer.problems
    else:
        assert not answer.lines and near in answer.problems[0]


@pytest.mark.parametrize("command,why", [
    ("rm app.py", "only reads"), ("mv app.py b.py", "only reads"), ("tee out", "only reads"), ("sed -i s/a/b/ app.py", ""),
    ("cat app.py > out", "can't write"), ("cat app.py >> out", "can't write"), ("python app.py", "can't start programs"),
    ("curl https://example.com", "can't start programs"), ("bash -c ls", "can't start programs"), ("aws s3 ls", "can't start programs"),
    ("echo $(cat app.py)", ""), ("echo `cat app.py`", ""), ("echo $HOME", ""), ("for f in *.py; do cat $f; done", ""),
    ("cat app.py &", ""), ("awk 'BEGIN {system(\"id\")}'", ""), ("awk '{print > \"out\"}' app.py", ""),
    ("awk '{print | \"sh\"}' app.py", ""), ("find . -delete", ""), ("find . -exec rm {} \\;", ""),
    ("sed 'w out' app.py", ""), ("sed 's/a/b/e' app.py", ""), ("echo app.py | xargs rm", "only reads"),
    ("jq 'env' s.json", ""), ("jq '$ENV' s.json", ""), ("jq 'input_filename' s.json", ""), ("sort -o out app.py", "")])
def test_nothing_writes_starts_a_program_or_reads_the_machine(command, why):
    answer = sh(command)
    assert answer.problems and why in answer.problems[0], answer


def test_no_path_leads_to_the_machine_s_own_files():
    for path in ("/etc/passwd", "../../etc/passwd", "/d/../../etc/passwd", "~/.aws/credentials", "/proc/self/environ"):
        answer = sh(f"cat '{path}'")
        assert not answer.lines and answer.problems, path


SECRETS = {"app.py": "import os\nPASSWORD = 'hunter2'\nx = 1\nkey = 'AKIAABCDEFGHIJKLMNOP'\n",
           ".env": "TOKEN=hunter3\n", "k.pem": "-----BEGIN PRIVATE KEY-----\nabc\ndef\n-----END PRIVATE KEY-----\n",
           "lib/big.py": "import app\n"}
KINDS = {".env": SECRET, "k.pem": SECRET, "lib/big.py": LIBRARY}


@pytest.mark.parametrize("command", [
    "cat app.py", "grep -o \"'.*'\" app.py", "cut -d= -f2 app.py", "sed 's/PASSWORD//; s/=//' app.py", "awk '{print $3}' app.py",
    "cat app.py | tr -d \"'=\" | rev", "cat app.py | tr 'a-z' 'b-za'", "cat .env", "cat ./.env k.pem", "grep -r hunter .",
    "grep -rh '' . .env", "find . -name '.*' | xargs cat", "cat .e*", "diff app.py .env", "sort .env", "jq -R . .env"])
def test_no_command_gets_a_secret_out(command):
    text = json.dumps(vars(sh(command, SECRETS, kinds=KINDS)))
    for secret in ("hunter2", "hunter3", "2retnuh", "ivoufs2", "AKIAABCD", "abc\\n"):
        assert secret not in text


def test_a_search_says_what_it_left_out_and_reads_it_when_named():
    answer = sh("grep -rn import .", SECRETS, kinds=KINDS)
    assert answer.lines == ["./app.py:1:import os"]
    assert "1 library file" in answer.notes[0] and "2 secrets files (never read)" in answer.notes[0]
    assert sh("grep -rn import lib", SECRETS, kinds=KINDS).lines == ["lib/big.py:1:import app"]


def test_line_numbers_stay_when_a_secret_is_hidden():
    assert sh("grep -n 'x = 1' app.py", SECRETS).lines == ["3:x = 1"]
    key = {"k.txt": SECRETS["k.pem"] + "after = 1\n"}
    assert sh("grep -n after k.txt", key).lines == ["5:after = 1"] and "abc" not in "".join(sh("cat k.txt", key).lines)


def test_what_happens_after_a_command_that_went_wrong():
    counted = sh("cat nope.py | wc -l")
    assert counted.lines == ["0"] and "nope.py" in counted.problems[0]
    assert sh("cat nope.py || echo gone").lines == ["gone"]
    assert sh("cat nope.py && echo there").lines == []
    assert sh("cat nope.py; echo next").lines == ["next"]
    partly = sh("cat nope.py n.csv | head -1")
    assert partly.lines == ["name,errors,ms"] and "nope.py" in partly.problems[0]


def test_a_long_output_says_how_much_there_was():
    answer = sh("cat big", {"big": "line\n" * 5000})
    assert len(answer.lines) <= 400 and answer.total == 5000 and answer.cut_short
    counted = sh("cat big | wc -l", {"big": "line\n" * 5000})
    assert counted.lines == ["5000"] and not counted.cut_short


def test_a_place_read_in_part_says_so():
    assert sh("wc -l app.py", cut_short="only the newest lines were read").cut_short == ["only the newest lines were read"]


def test_an_awk_pattern_that_isnt_closed_is_refused_at_once():
    started = time.monotonic()
    assert "isn't closed" in sh(f"awk '/{'[]' * 1500}' log.txt").problems[0]
    assert time.monotonic() - started < 2
    assert sh("awk '/[/]c [45]/' log.txt").lines == ["GET /c 404 3ms"]


class Packages(ShellFolder):
    """
    /pkgs: a folder per function, two of which can't be read.
    """

    name = "pkgs"
    about = "a folder per function"
    depth = 1

    def names(self, above):
        return dict.fromkeys(("etl", "image", "locked"), "")

    def open(self, names):
        if names[0] != "etl":
            raise ShellError("no code to download.")
        return names, FileSet({"app.py": FileInfo(10)}, lambda _: "import os\n")


def test_a_function_that_cant_be_read_doesnt_stop_a_search_over_all_of_them():
    answer = run_line(Tree([Packages()]), "grep -rn import /pkgs")
    assert answer.lines == ["/pkgs/etl/app.py:1:import os"] and not answer.problems
    assert answer.cut_short == ["couldn't read image, locked (no code to download)"]
    assert "no code to download" in run_line(Tree([Packages()]), "cat /pkgs/image/app.py").problems[0]


def test_a_line_that_runs_too_long_is_stopped():
    tree = Tree([Folder({"big": "aaaaaaaaaaaaaaaaaaaaaaaa b\n" * 20_000})])
    started = time.monotonic()
    slow = run_line(tree, "awk '{gsub(/a/, \"b\")} 1' /d/big | sort | uniq -c", meter=Meter(seconds=0.01))
    assert "stopped after 0.01 s" in slow.problems[0] and not slow.lines
    refused = run_line(tree, "grep -E '(a+)+$' /d/big", meter=Meter(seconds=0.3))
    assert refused.problems and time.monotonic() - started < 10


@pytest.mark.parametrize("command", ["", "   ", "|", "ls |", "| wc", "grep", "awk '{print", "jq '.a[' s.json", "sed 's/a' app.py",
                                     "echo 'open", "grep '[' app.py", "awk 'BEGIN {print 1/0}'", "xargs xargs xargs ls",
                                     "cut app.py", "head -n x app.py", "sort -k app.py", "grep -E '(' app.py", "ls --nope"])
def test_a_command_written_wrong_is_explained_not_raised(command):
    try:
        answer = sh(command) if command.strip() else run_line(Tree([Folder(FILES)]), command)
    except ShellError as exc:
        pytest.fail(f"{command!r} raised {exc}")
    assert answer.problems and all(len(problem) < 700 for problem in answer.problems)


def test_the_agent_chains_commands_over_code_logs_and_its_results(seeded):  # noqa: F811
    model = scripted(
        calls(("function_health", {"since": "2h"})),
        calls(("shell", {"command": "jq -r '.failed[].name' /results/1.json"})),
        calls(("shell", {"command": "ls /results"})),
        says("etl-nightly failed [2]."))
    answer = make(model, toolkits=["lambda"]).ask("What failed?")
    first, second = answer.calls[1:]
    assert first.code.startswith("jq -r") and first.brief[7:].startswith("jq -r")
    assert "etl-nightly" in first.result["output"].split() and first.result["complete"] is True
    assert second.result["output"].splitlines()[0].startswith("1.json") and "3.json" not in second.result["output"]
    assert not answer.error


def test_another_conversation_s_results_arent_there(seeded):  # noqa: F811
    model = scripted(calls(("function_health", {})), says("ok"), calls(("shell", {"command": "cat /results/1.json"})), says("no"))
    core = make(model, toolkits=["lambda"])
    core.ask("What failed?")
    core.new_conversation()
    assert "there's no 1.json" in core.ask("And now?").calls[0].result["error"]


def test_the_shell_can_be_left_out_and_a_session_s_agent_keeps_it():
    without = AgentAnalyzer(region="us-east-1", toolkits=["lambda"], shell=False)
    assert "shell" not in {tool.__name__ for tool in without.tools()} and "\nShell\n" not in without.instructions()
    core = AgentAnalyzer(region="us-east-1", toolkits=["lambda"])
    assert "grep, egrep" in core.instructions() and core.reads["shell"][0] == "lambda:GetFunction"
    assert AgentAnalyzer(region="us-east-1", toolkits=["s3"]).reads["shell"] == ()


def test_what_the_model_reads():
    whole = summarize_shell(ShellAnswer(["a", "b"], 2))
    assert whole == {"output": "a\nb", "lines": 2, "_summary": "2 lines"}
    part = summarize_shell(ShellAnswer(["a"], 900, notes=["n"], problems=["p"], cut_short=["x", "y"]))
    assert part["error"] == "p" and part["cut_short"] is True and part["stopped_at"] == "x; y" and part["notes"] == ["n"]
    assert summarize_shell(ShellAnswer(is_ok=False))["_summary"] == "nothing matched"
