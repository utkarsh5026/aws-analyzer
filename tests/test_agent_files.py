"""
The files the agent makes (agent/made_files/, toolkits/file_tools.py): save_file copies values from a check, an S3 file
or pasted data and compares each with its source, so a file never holds a value the model wrote. Also: kept with a
saved chat, written by save_files(), and served as a download with the page's cookie.
"""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone

import boto3
import pytest
from fastapi.testclient import TestClient
from test_agent import aws, calls, make, says, scripted, seeded, system_text  # noqa: F401

from aws_analyzer.agent import AgentAnswer, AgentFile, AgentView, Budget, FileToolkit
from aws_analyzer.agent.chats import answer_from_record, answer_record
from aws_analyzer.agent.made_files import (
    FileRecipe, find_table, follow_recipe, join_tables, made_file, parse_text, pasted_data, write_files,
)
from aws_analyzer.agent.made_files.writing import check_file, file_name
from aws_analyzer.agent.sessions import SessionState
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
COOKIE = "aws_analyzer_8765"
BUCKET = "acme-raw"
FAILED = {"function": "etl", "failed": [{"name": "a", "usage": {"mb": 3}, "errors": 7}, {"name": "b", "errors": 12}]}


def convert(text: str, kind: str, name: str, *, path: str = "", **recipe) -> AgentFile:
    data, notes = parse_text(text, kind)
    table = find_table(data, "the source", path=path, notes=notes, is_text=kind not in ("json", "jsonl"))
    return made_file(name, table, FileRecipe(**recipe))


def rows_of(file: AgentFile) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(file.data.decode())))


def test_csv_to_json_makes_numbers_only_where_no_digit_changes():
    file = convert("id,calls,price\n007,10,1.50\n008,,2\n", "csv", "out.json")
    assert json.loads(file.data) == [{"id": "007", "calls": 10, "price": "1.50"},
                                     {"id": "008", "calls": None, "price": "2"}]
    assert file.checked == 6 and (file.rows, file.source_rows) == (2, 2)
    assert "calls are written as numbers" in file.notes[0] and "price stayed text" in file.notes[1]


def test_json_to_csv_flattens_what_is_nested_and_keeps_every_digit():
    source = '[{"id": 12345678901234567890, "at": {"mb": 0.1}, "tags": ["a", "é"]}, {"id": 2, "ok": true, "none": null}]'
    file = convert(source, "json", "out.csv")
    assert rows_of(file) == [
        {"id": "12345678901234567890", "at.mb": "0.1", "tags": '["a", "é"]', "ok": "", "none": ""},
        {"id": "2", "at.mb": "", "tags": "", "ok": "true", "none": ""}]
    assert convert(source, "json", "same.jsonl").data.count(b"\n") == 2


def test_a_json_number_a_float_would_round_keeps_its_digits():
    assert b"3.14159265358979323846" in convert('[{"pi": 3.14159265358979323846}]', "json", "pi.csv").data


@pytest.mark.parametrize("text, kind, why", [
    ("a,b\n1,2,3\n", "csv", "Line 2 has 3 cells"),
    ('{"a": 1, "a": 2}', "json", "'a' twice"),
    ('[{"a": 1]', "json", "isn't valid JSON"),
    ('{"a": 1}\nnope\n', "jsonl", "Line 2 isn't JSON"),
])
def test_what_cant_be_read_for_certain_is_refused(text, kind, why):
    with pytest.raises(ValueError, match=why):
        convert(text, kind, "out.json")


def test_a_recipe_picks_renames_filters_and_sorts():
    table = find_table(FAILED, "check [1]")
    file = made_file("x.csv", table, FileRecipe(("fn = function", "name", "usage.mb", "failed calls = errors"),
                                            ("errors > 5",), "errors", True, 1))
    assert rows_of(file) == [{"fn": "etl", "name": "b", "usage.mb": "", "failed calls": "12"}]
    assert file.steps == ["kept the 2 rows where errors > 5", "sorted by errors, highest first",
                          "took the first 1 of those 2 rows",
                          "renamed columns: fn is its function, failed calls is its errors"]


@pytest.mark.parametrize("recipe, why", [
    (FileRecipe(columns=("eror",)), "Did you mean 'errors'.*can't be written by hand"),
    (FileRecipe(columns=("total = 19",)), "no '19' column"),
    (FileRecipe(columns=("name", "name")), "Two columns"),
    (FileRecipe(where=("errors > 100",)), "no rows"),
    (FileRecipe(where=("name > 3",)), "can't be told"),
    (FileRecipe(where=("errors",)), "isn't a condition"),
    (FileRecipe(sort_by="when"), "no 'when' column"),
])
def test_a_recipe_never_adds_a_value(recipe, why):
    with pytest.raises(ValueError, match=why):
        made_file("x.csv", find_table(FAILED, "check [1]"), recipe)


@pytest.mark.parametrize("held, why", [
    (b"name,errors\na,7\nb,13\n", "errors in row 2"),
    (b"name,errors\na,7\n", "holds 1 row"),
    (b"name,calls\na,7\nb,12\n", "columns"),
])
def test_a_file_that_differs_from_its_source_is_caught(held, why):
    table = find_table(FAILED, "check [1]")
    picked = follow_recipe(table, FileRecipe(("name", "errors")), is_flat=True)
    assert check_file(b"name,errors\na,7\nb,12\n", "csv", table, picked) == 4
    with pytest.raises(ValueError, match=why):
        check_file(held, "csv", table, picked)


def test_several_lists_need_a_path_and_a_list_cut_short_says_so():
    data = {"failed": [{"n": 1}], "slow": [{"n": 2}], "failed_more": 4}
    with pytest.raises(ValueError, match=r"failed \(1 row: n\), slow \(1 row: n\)"):
        find_table(data, "check [1]")
    with pytest.raises(ValueError, match="nothing at path='late'"):
        find_table(data, "check [1]", path="late")
    table = find_table(data, "check [1]", path="failed")
    assert table.origin == "check [1], its failed list" and "counts 4 more" in table.partial
    assert join_tables([table, find_table(data, "check [2]", path="slow")]).rows == [{"n": 1}, {"n": 2}]
    nested = {"functions": [{"name": "a", "causes": [{"k": 1}, {"k": 2}]}, {"name": "b", "causes": [{"k": 3}]}]}
    inside = find_table(nested, "x", path="functions.causes")
    assert [row["k"] for row in inside.rows] == [1, 2, 3] and [a["name"] for a in inside.around] == ["a", "a", "b"]


@pytest.mark.parametrize("message, rows", [
    ("As JSON please:\nname,score\nann,3\nbob,4\nthanks", [{"name": "ann", "score": "3"}, {"name": "bob", "score": "4"}]),
    ("```csv\na;b\n1;2\n``` to json", [{"a": "1", "b": "2"}]),
    ("| a | b |\n|---|:-:|\n| 1 | x y |\nas csv", [{"a": "1", "b": "x y"}]),
    ('this to csv: [{"a": 1}, {"a": 2}]', [{"a": 1}, {"a": 2}]),
])
def test_pasted_data_is_found_in_the_message(message, rows):
    assert pasted_data(message)[0] == rows


def test_pasted_data_that_is_ambiguous_is_refused_and_a_plain_question_has_none():
    assert pasted_data("Which functions failed today?") is None
    with pytest.raises(ValueError, match="several pieces"):
        pasted_data('{"a": 1} and then {"b": 2}')


def test_names_are_safe_and_formulas_are_warned_about(tmp_path):
    assert file_name("../reports/Failed: today.CSV") == "Failed today.csv"
    with pytest.raises(ValueError, match="must end in"):
        file_name("report.xlsx")
    file = convert('[{"a": "=HYPERLINK(1)", "b": -3}]', "json", "a.csv")
    assert "One cell starts with =" in file.notes[0]
    assert [path.name for path in write_files([file, file], tmp_path)] == ["a.csv", "a-2.csv"]
    assert (tmp_path / "a-2.csv").read_bytes() == file.data and len(list(tmp_path.iterdir())) == 2


@pytest.mark.usefixtures("seeded")
def test_save_file_copies_a_checks_rows_and_the_model_never_gives_a_value():
    model = scripted(
        calls(("function_health", {"since": "2h"})),
        calls(("save_file", {"name": "failed.csv", "source": "1", "path": "failed", "columns": ["name", "errors"]})),
        says("The failed functions are in **failed.csv** [2]."),
    )
    answer = make(model, findings=False).ask("Give me a CSV of what failed")

    assert [file.name for file in answer.files] == ["failed.csv"]
    assert rows_of(answer.files[0]) == [{"name": "etl-nightly", "errors": "40"}]
    assert answer.files[0].refs == [1] and answer.files[0].checked == 2 and not answer.files[0].partial
    told = answer.calls[1].result
    assert told["rows"] == 1 and "40" not in json.dumps({k: v for k, v in told.items() if k != "window"})
    assert "save_file(name, source, ...)" in system_text(model)


@pytest.mark.usefixtures("seeded")
@pytest.mark.parametrize("args, why", [
    ({"name": "x.csv", "source": "name,errors\netl,41"}, "can't be written by hand"),
    ({"name": "x.csv", "source": "9"}, "no result with ref 9"),
    ({"name": "x.csv", "source": "question"}, "no table or JSON"),
    ({"name": "x.csv", "source": "workspace:out.csv"}, "no Python workspace"),
    ({"name": "x.csv", "source": "1", "path": "failed", "columns": ["errors = 41"]}, "no '41' column"),
])
def test_a_source_that_holds_no_data_is_an_error_the_model_reads(args, why):
    model = scripted(calls(("function_health", {"since": "2h"})), calls(("save_file", args)), says("Sorry."))
    answer = make(model, findings=False).ask("Give me a CSV")
    assert answer.files == [] and why in answer.calls[1].error


@pytest.mark.usefixtures("seeded")
def test_a_check_that_failed_or_is_no_data_makes_no_file():
    model = scripted(
        calls(("function_errors", {"function": "no-such-function"})),
        calls(("save_file", {"name": "x.csv", "source": "1"})),
        calls(("save_file", {"name": "x.csv", "source": "2"})),
        says("Sorry."),
    )
    answer = make(model, findings=False).ask("Give me a CSV")
    assert answer.files == []
    assert "didn't work" in answer.calls[1].error and "isn't data that was read" in answer.calls[2].error


@pytest.mark.usefixtures("seeded")
def test_an_earlier_answers_check_and_earlier_pasted_data_can_be_saved():
    model = scripted(
        calls(("function_health", {"since": "2h"})), says("etl-nightly failed."),
        calls(("save_file", {"name": "failed.json", "source": "[1]", "path": "failed"}),
              ("save_file", {"name": "scores.json", "source": "question"})),
        says("Both are below."),
    )
    core = make(model, findings=False)
    core.ask("What failed? Later I'll want this as JSON too:\nname,score\nann,3\nbob,4")
    answer = core.ask("Now give me both as JSON")
    files = {file.name: json.loads(file.data) for file in answer.files}
    assert files["failed.json"][0]["errors"] == 40
    assert files["scores.json"] == [{"name": "ann", "score": 3}, {"name": "bob", "score": 4}]


@pytest.mark.usefixtures("seeded")
def test_an_s3_file_is_converted_whole_and_its_values_are_not_shown_to_the_model():
    s3 = boto3.client("s3", region_name="us-east-1")
    s3.create_bucket(Bucket=BUCKET)
    s3.put_object(Bucket=BUCKET, Key="people.csv", Body=b"name,id\nZo\xc3\xab Quill,0042\nBo,7\n")
    model = scripted(calls(("save_file", {"name": "people.json", "source": f"s3://{BUCKET}/people.csv"})), says("Done."))
    answer = make(model, findings=False).ask("Convert it to JSON")
    assert json.loads(answer.files[0].data) == [{"name": "Zoë Quill", "id": "0042"}, {"name": "Bo", "id": "7"}]
    assert "Quill" not in json.dumps(answer.calls[0].result, ensure_ascii=False)
    assert answer.aws_calls.get("s3:GetObject")


@pytest.mark.usefixtures("seeded")
def test_parquet_and_excel_keep_their_own_values():
    pd = pytest.importorskip("pandas")
    pytest.importorskip("pyarrow")
    frame = pd.DataFrame({"n": pd.array([1, None, 3], dtype="Int64"), "at": [datetime(2026, 1, 2, tzinfo=timezone.utc)] * 3})
    parquet, book = io.BytesIO(), io.BytesIO()
    frame.to_parquet(parquet)
    with pd.ExcelWriter(book) as writer:
        pd.DataFrame({"code": ["NA", None], "n": [1, 2]}).to_excel(writer, sheet_name="Jan", index=False)
        pd.DataFrame({"code": ["x"], "n": [3]}).to_excel(writer, sheet_name="Feb", index=False)
    s3 = boto3.client("s3", region_name="us-east-1")
    s3.create_bucket(Bucket=BUCKET)
    s3.put_object(Bucket=BUCKET, Key="a.parquet", Body=parquet.getvalue())
    s3.put_object(Bucket=BUCKET, Key="b.xlsx", Body=book.getvalue())
    model = scripted(
        calls(("save_file", {"name": "a.csv", "source": f"s3://{BUCKET}/a.parquet"}),
              ("save_file", {"name": "b.json", "source": f"s3://{BUCKET}/b.xlsx", "path": "Jan"}),
              ("save_file", {"name": "c.json", "source": f"s3://{BUCKET}/b.xlsx"})),
        says("Done."))
    core = make(model, findings=False)
    answer = core.ask("Convert them")
    files = {file.name: file for file in answer.files}
    assert [row["n"] for row in rows_of(files["a.csv"])] == ["1", "", "3"]
    assert rows_of(files["a.csv"])[0]["at"].startswith("2026-01-02T00:00:00")
    assert json.loads(files["b.json"].data) == [{"code": "NA", "n": 1}, {"code": None, "n": 2}]
    assert "c.json" not in files and any("say which with path=" in (call.error or "") for call in answer.calls)
    with pytest.raises(ValueError, match="read whole"):
        core.toolkit("s3").analyzer.read_data(f"s3://{BUCKET}/a.parquet", max_bytes=10, max_rows=10)
    with pytest.raises(ValueError, match="3 rows"):
        core.toolkit("s3").analyzer.read_data(f"s3://{BUCKET}/a.parquet", max_bytes=10**6, max_rows=2)


@pytest.mark.usefixtures("seeded")
def test_the_same_name_replaces_a_file_and_the_budget_caps_the_rest():
    one = {"source": "question"}
    model = scripted(
        calls(("save_file", {"name": "one.csv", **one})),
        calls(("save_file", {"name": "one.csv", "limit": 1, **one})),
        calls(("save_file", {"name": "two.csv", **one})),
        says("Done."),
    )
    core = make(model, findings=False, budget=Budget(files=1), ask_more=False)
    answer = core.ask("As CSV:\n[{\"a\": 1}, {\"a\": 2}]")
    assert [(file.name, file.rows) for file in answer.files] == [("one.csv", 1)]
    assert answer.calls[-1].refused == "files"


@pytest.mark.usefixtures("seeded")
def test_files_false_leaves_the_tool_out():
    assert not any(isinstance(kit, FileToolkit) for kit in make(files=False).toolkits)
    assert any(isinstance(kit, FileToolkit) for kit in make().toolkits)


def test_a_saved_chat_keeps_its_files_with_their_bytes_and_ids():
    file = made_file("x.csv", find_table(FAILED, "check [1]"), FileRecipe())
    kept = answer_from_record(answer_record(AgentAnswer("q", text="a", files=[file]))).files
    assert kept == [file]


@pytest.mark.usefixtures("seeded")
def test_a_notebook_shows_a_file_and_saves_it(capsys, tmp_path):
    view = AgentView(mode="text", progress="off", core=make(findings=False))
    file = made_file("x.csv", find_table(FAILED, "check [1]", partial="check [1] didn't read everything"), FileRecipe())
    view.core.history.append(AgentAnswer("q", text="See x.csv.", files=[file]))
    view._show(view._answer_blocks(view.core.history[0]))
    shown = capsys.readouterr().out
    assert "x.csv" in shown and "all the same" in shown and "only a part" in shown and "save_files()" in shown
    view.save_files(tmp_path / "out")
    assert "Files saved" in capsys.readouterr().out and (tmp_path / "out" / "x.csv").read_bytes() == file.data


@pytest.fixture
def served(request):
    request.getfixturevalue("seeded")
    view = AgentView(mode="html", progress="off", core=make(findings=False))
    file = made_file("what failed.csv", find_table(FAILED, "check [1]"), FileRecipe())
    view.core.history.append(AgentAnswer("q", text="See it.", files=[file], thread=view.core.thread))
    app = create_app(ReportRunner(Settings(region="us-east-1")), TOKEN, cookie=COOKIE, agent=view)
    board = app.state.agent_sessions.board
    session = board.new_session("q")
    session.view, session.state = view, SessionState.DONE
    board._sessions[session.id] = session
    with TestClient(app) as client:
        yield client, file, session.id


def test_the_turn_describes_its_files_and_the_cookie_downloads_them(served):
    client, file, session_id = served
    turn = client.get(f"/api/agent/sessions/{session_id}", headers={TOKEN_HEADER: TOKEN}).json()["turns"][-1]
    assert turn["files"][0]["id"] == file.id and turn["files"][0]["checked"] == file.checked
    assert turn["files"][0]["preview"] == file.preview and "data" not in turn["files"][0]

    assert client.get(f"/api/agent/files/{file.id}?token={TOKEN}").status_code == 403
    client.cookies.set(COOKIE, TOKEN)
    saved = client.get(f"/api/agent/files/{file.id}")
    assert saved.content == file.data and saved.headers["content-type"].startswith("text/csv")
    assert saved.headers["content-disposition"] == "attachment; filename*=UTF-8''what%20failed.csv"
    assert saved.headers["x-content-type-options"] == "nosniff"
    assert client.get("/api/agent/files/nope").status_code == 404
