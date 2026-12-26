"""
Uploading files to S3 and copying them inside it: the plan (names taken, folders there, what they set off), the path
check, S3Writer on moto, and the server's routes, which are off without --allow-uploads.
"""

from __future__ import annotations

import time

import boto3
import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer._kit.preflight import ALLOWED, PolicyAnswer
from aws_analyzer.s3 import S3Analyzer, S3View
from aws_analyzer.s3 import writer as writer_module
from aws_analyzer.s3.analysis import arrivals
from aws_analyzer.s3.analysis.arrivals import BAD, NEW, SAME, TAKEN, Incoming, folders_of, numbered_key, path_problem
from aws_analyzer.s3.analysis.destination import EXISTS, FRESH, NO_BUCKET, NOWHERE, UNREADABLE, edits_between, near_name
from aws_analyzer.s3.writer import CopyAsked, NameTaken, ObjectPlace, S3Writer, content_type
from aws_analyzer.server import cli, s3_uploads
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}
LAKE = "acme-lake"
MODELS = "acme-models"
REGION = "us-east-1"
MB = 1024 * 1024
FUNCTION_ARN = "arn:aws:lambda:us-east-1:123456789012:function:orders-etl"


@pytest.fixture
def aws():
    with mock_aws():
        s3 = boto3.client("s3", region_name=REGION)
        for bucket in (LAKE, MODELS):
            s3.create_bucket(Bucket=bucket)
        s3.put_object(Bucket=LAKE, Key="raw/orders/a.csv", Body=b"id\n1\n", ContentType="text/csv",
                      Metadata={"owner": "sales"})
        s3.put_object(Bucket=LAKE, Key="raw/orders/backfill/b.csv", Body=b"id\n2\n")
        s3.put_object(Bucket=LAKE, Key="raw/events/e.json", Body=b"{}")
        yield s3


@pytest.fixture
def core(aws):
    core = S3Analyzer(region=REGION)
    core._simulate = lambda principal, actions, resource: dict.fromkeys(actions, PolicyAnswer(ALLOWED))
    return core


def _client(core: S3Analyzer, *, allow_uploads: bool = True) -> TestClient:
    settings = Settings(region=REGION, allow_uploads=allow_uploads)
    runner = ReportRunner(settings, views={"s3": S3View(core, mode="html", progress="off")})
    app = create_app(runner, TOKEN)
    app.state.jobs = runner.jobs
    return TestClient(app)


@pytest.fixture
def client(core):
    return _client(core)


def _body(s3, key: str, bucket: str = LAKE) -> bytes:
    return s3.get_object(Bucket=bucket, Key=key)["Body"].read()


def _finished(client: TestClient, job: str) -> list:
    """
    A job's events once it has ended.
    """
    running = client.app.state.jobs.get(job)
    deadline = time.monotonic() + 20
    while running.is_running and time.monotonic() < deadline:
        time.sleep(0.02)
    assert not running.is_running, "the job didn't end"
    return running.events_after(0)


def test_a_numbered_name_keeps_the_files_type():
    assert numbered_key("raw/orders.csv", 2) == "raw/orders-2.csv"
    assert numbered_key("raw/orders.csv.gz", 2) == "raw/orders-2.csv.gz"
    assert numbered_key("model.v7.tar.gz", 3) == "model.v7-3.tar.gz"
    assert numbered_key("raw/.env", 2) == "raw/.env-2"
    assert numbered_key("README", 2) == "README-2"


def test_a_path_that_could_land_outside_the_folder_is_refused():
    for path in ("../up.csv", "a/../../b.csv", "/etc/passwd", "a//b.csv", "./a.csv", "a/", "", "a\nb.csv"):
        assert path_problem(path), path
    assert not path_problem("2026/orders é.csv")
    assert folders_of(["a/b/c.csv", "a/d.csv"]) == ["a/", "a/b/"]


def test_a_near_miss_is_a_letter_or_two_away_and_never_another_number():
    assert edits_between("ordres", "orders") == 1
    assert near_name("ordres", ["events", "orders"]) == "orders"
    assert near_name("raws", ["raw"]) == "raw"
    assert near_name("2025", ["2026", "2024"]) == ""
    assert near_name("ab", ["xy"]) == ""


def test_the_destination_says_what_is_there(core):
    there = core.destination(f"s3://{LAKE}/raw/orders/")
    assert (there.state, there.folders, there.files) == (EXISTS, 1, 1)
    assert there.suggestions == [f"s3://{LAKE}/raw/orders/backfill/"]

    typo = core.destination(f"s3://{LAKE}/raw/ordres/2026/")
    assert typo.state == FRESH and typo.meant == f"s3://{LAKE}/raw/orders/2026/"
    assert [step.exists for step in typo.steps] == [True, True, False, False]

    half = core.destination(f"{LAKE}/raw/ev")
    assert half.state == FRESH and half.suggestions == [f"s3://{LAKE}/raw/events/"]
    assert core.destination(f"s3://{LAKE}/raw/orders/a.csv").is_file


def test_the_destination_says_when_there_is_no_bucket_or_no_path(core):
    missing = core.destination("s3://acme-lakes/raw/")
    assert missing.state == NO_BUCKET and missing.meant == f"s3://{LAKE}/"
    nowhere = core.destination("s3://")
    assert nowhere.state == NOWHERE and nowhere.suggestions == [f"s3://{LAKE}/", f"s3://{MODELS}/"]
    assert core.destination(f"s3://{LAKE}/raw/../x/").state == UNREADABLE


def test_the_plan_finds_the_names_taken_and_a_free_one_beside_each(core, aws):
    aws.put_object(Bucket=LAKE, Key="raw/orders/a-2.csv", Body=b"x")
    files = [Incoming("a.csv", 9), Incoming("new.csv", 5), Incoming("new.csv", 6), Incoming("../out.csv", 1),
             Incoming("backfill/b.csv", 5), Incoming("2026/c.csv", 1)]
    plan = core.plan_arrivals(f"s3://{LAKE}/raw/orders", files)
    assert [file.state for file in plan.files] == [TAKEN, NEW, TAKEN, BAD, TAKEN, NEW]
    assert plan.files[0].free_key == "raw/orders/a-3.csv" and plan.files[0].there_size == 5
    assert plan.files[2].free_key == "raw/orders/new-2.csv"
    assert plan.folders_there == ["backfill/"] and plan.versioning == "Disabled"


def test_the_plan_looks_a_name_up_in_a_folder_too_big_to_list(core, aws, monkeypatch):
    for number in range(12):
        aws.put_object(Bucket=LAKE, Key=f"many/{number:02}.csv", Body=b"x")
    listed = core.client.list_objects_v2
    monkeypatch.setattr(core.client, "list_objects_v2", lambda **params: listed(**{"MaxKeys": 2, **params}))
    assert set(core.files_there(LAKE, ["many/00.csv", "many/11.csv", "many/zz.csv"])) == {"many/00.csv", "many/11.csv"}


def test_the_plan_says_what_the_files_set_off(core, monkeypatch):
    rules = [arrivals.EventNotification("Lambda function", FUNCTION_ARN, ["s3:ObjectCreated:Put"], "raw/", ".csv"),
             arrivals.EventNotification("EventBridge"),
             arrivals.EventNotification("SQS queue", "arn:aws:sqs:us-east-1:1:gone", ["s3:ObjectRemoved:*"])]
    monkeypatch.setattr(core, "notifications", lambda bucket: rules)
    uploads = core.plan_arrivals(f"s3://{LAKE}/raw/", [Incoming("x.csv", 1)]).triggers
    assert [(each.name, each.on_whole, each.on_parts) for each in uploads] == [("orders-etl", True, False),
                                                                              ("EventBridge", True, True)]
    copies = core.plan_arrivals(f"s3://{LAKE}/raw/", [Incoming("x.csv", 1)], kind="copy").triggers
    assert [each.name for each in copies] == ["EventBridge"]


def test_a_file_that_is_there_already_isnt_copied_again(core):
    picks = core.copy_sources([f"s3://{LAKE}/raw/orders/"], 100)
    assert [each.path for each in picks] == ["orders/a.csv", "orders/backfill/b.csv"]
    assert {file.state for file in core.plan_arrivals(f"s3://{LAKE}/raw/", picks, kind="copy").files} == {SAME}
    archived = Incoming("x.csv", 1, f"s3://{LAKE}/x.csv", storage_class="GLACIER")
    assert "restored" in core.plan_arrivals(f"s3://{MODELS}/", [archived], kind="copy").files[0].why


def test_a_name_that_is_taken_is_left_alone_unless_told_to_replace_it(core, aws):
    writer, place = S3Writer(core), ObjectPlace(LAKE, "raw/orders/a.csv")
    with pytest.raises(NameTaken):
        writer.put_file(place, b"mine")
    assert _body(aws, place.key) == b"id\n1\n"
    writer.put_file(place, b"mine", replace=True)
    assert _body(aws, place.key) == b"mine"
    writer.put_file(place, b"mine")
    with pytest.raises(ValueError):
        writer.put_file(ObjectPlace(LAKE, "raw/../x"), b"")


def test_the_type_comes_from_the_name():
    assert content_type("a.csv") == "text/csv" and content_type("a.csv.gz") == "application/gzip"
    assert content_type("a.unheard-of") == "application/octet-stream"


def test_a_copy_keeps_what_the_file_says_about_itself(core, aws):
    writer = S3Writer(core)
    asked = CopyAsked(ObjectPlace(LAKE, "raw/orders/a.csv"), ObjectPlace(MODELS, "in/a.csv"), 5, "STANDARD_IA")
    writer.copy_file(asked)
    head = aws.head_object(Bucket=MODELS, Key="in/a.csv")
    assert head["Metadata"] == {"owner": "sales"} and head["StorageClass"] == "STANDARD_IA"
    assert _body(aws, "raw/orders/a.csv") == b"id\n1\n"
    with pytest.raises(NameTaken):
        writer.copy_file(asked)


def test_a_copy_without_s3s_own_check_looks_first(core, aws, monkeypatch):
    writer = S3Writer(core)
    monkeypatch.setattr(writer, "_can_refuse_taken", lambda client: False)
    with pytest.raises(NameTaken):
        writer.copy_file(CopyAsked(ObjectPlace(LAKE, "raw/events/e.json"), ObjectPlace(LAKE, "raw/orders/a.csv"), 2))
    assert _body(aws, "raw/orders/a.csv") == b"id\n1\n"


def test_a_big_copy_goes_in_parts_and_keeps_its_tags(core, aws, monkeypatch):
    body = b"x" * (11 * MB)
    aws.put_object(Bucket=LAKE, Key="big.bin", Body=body, Metadata={"run": "7"}, Tagging="team=ml")
    monkeypatch.setattr(writer_module, "ONE_COPY_BYTES", MB)
    monkeypatch.setattr(writer_module, "COPY_PART_BYTES", 5 * MB)
    done: list[int] = []
    S3Writer(core).copy_file(CopyAsked(ObjectPlace(LAKE, "big.bin"), ObjectPlace(MODELS, "big.bin"), len(body)),
                             on_bytes=done.append)
    assert sorted(done) == [MB, 5 * MB, 5 * MB] and _body(aws, "big.bin", MODELS) == body
    assert aws.head_object(Bucket=MODELS, Key="big.bin")["Metadata"] == {"run": "7"}
    assert aws.get_object_tagging(Bucket=MODELS, Key="big.bin")["TagSet"] == [{"Key": "team", "Value": "ml"}]


def test_a_big_copy_that_fails_leaves_no_parts_behind(core, aws, monkeypatch):
    aws.put_object(Bucket=LAKE, Key="big.bin", Body=b"x" * (6 * MB))
    monkeypatch.setattr(writer_module, "ONE_COPY_BYTES", MB)
    monkeypatch.setattr(writer_module, "COPY_PART_BYTES", 5 * MB)
    writer = S3Writer(core)

    def refuse(*args, **kwargs):
        raise ClientError({"Error": {"Code": "SlowDown"}}, "CompleteMultipartUpload")

    monkeypatch.setattr(writer, "finish_parts", refuse)
    with pytest.raises(ClientError):
        writer.copy_file(CopyAsked(ObjectPlace(LAKE, "big.bin"), ObjectPlace(MODELS, "big.bin"), 6 * MB))
    assert not aws.list_multipart_uploads(Bucket=MODELS).get("Uploads")


WRITE_ROUTES = [("post", "/api/s3/upload-plan", {"destination": f"s3://{LAKE}/", "files": []}),
                ("post", f"/api/s3/upload?bucket={LAKE}&key=x.csv", None),
                ("post", "/api/s3/uploads", {"bucket": LAKE, "key": "x.csv", "size": 9}),
                ("post", "/api/s3/copy-plan", {"destination": f"s3://{LAKE}/", "uris": [f"s3://{LAKE}/raw/"]}),
                ("post", "/api/s3/copy", {"bucket": LAKE, "files": [
                    {"source": f"s3://{LAKE}/raw/events/e.json", "key": "e.json", "size": 2}]})]


def test_nothing_is_written_unless_the_server_was_told_it_may(core, aws):
    before = aws.list_objects_v2(Bucket=LAKE)["KeyCount"]
    closed = _client(core, allow_uploads=False)
    assert closed.get("/api/catalog", headers=HEADERS).json()["uploads"] is False
    for method, path, body in WRITE_ROUTES:
        answer = getattr(closed, method)(path, json=body, headers=HEADERS)
        assert answer.status_code == 403 and "--allow-uploads" in answer.json()["message"], path
    assert aws.list_objects_v2(Bucket=LAKE)["KeyCount"] == before


def test_every_write_needs_the_pages_token(client, aws):
    for method, path, body in WRITE_ROUTES:
        assert getattr(client, method)(path, json=body).status_code == 403, path
        assert getattr(client, method)(f"{path}{'&' if '?' in path else '?'}token={TOKEN}", json=body).status_code == 403
    assert client.get("/api/s3/destination?path=x").status_code == 403


def test_a_small_file_goes_whole(client, aws):
    params = {"bucket": LAKE, "key": "raw/new folder/é&=.csv"}
    assert client.post("/api/s3/upload", params=params, content=b"id\n9\n", headers=HEADERS).json() == {"sent": 5}
    assert _body(aws, params["key"]) == b"id\n9\n"
    again = client.post("/api/s3/upload", params=params, content=b"other", headers=HEADERS)
    assert again.status_code == 409 and "left alone" in again.json()["message"]
    client.post("/api/s3/upload", params={**params, "replace": "true"}, content=b"other", headers=HEADERS)
    assert _body(aws, params["key"]) == b"other"
    huge = client.post("/api/s3/upload", params=params, content=b"x" * (8 * MB + 1), headers=HEADERS)
    assert huge.status_code == 413


def _start(client: TestClient, key: str, size: int, **extra: object) -> dict:
    return client.post("/api/s3/uploads", json={"bucket": LAKE, "key": key, "size": size, **extra},
                       headers=HEADERS).json()


def test_a_big_file_goes_in_pieces_in_any_order(client, aws):
    body = bytes(range(256)) * (4096 * 10)
    opened = _start(client, "raw/big.bin", len(body))
    piece = opened["piece_bytes"]
    assert opened["pieces"] == 2
    path = f"/api/s3/uploads/{opened['id']}"
    early = client.post(f"{path}/finish", headers=HEADERS)
    assert early.status_code == 400 and "2 pieces" in early.json()["message"]
    assert client.post(f"{path}/2", content=body[piece:-1], headers=HEADERS).status_code == 400
    client.post(f"{path}/2", content=body[piece:], headers=HEADERS)
    assert client.post(f"{path}/1", content=body[:piece], headers=HEADERS).json() == {"sent": len(body)}
    assert client.post(f"{path}/finish", headers=HEADERS).json() == {"finished": True}
    assert _body(aws, "raw/big.bin") == body
    assert client.post(f"{path}/finish", headers=HEADERS).status_code == 410


def _open_uploads(s3) -> list:
    return s3.list_multipart_uploads(Bucket=LAKE).get("Uploads", [])


def test_an_upload_given_up_leaves_no_pieces_in_s3(core, aws, monkeypatch):
    with _client(core) as client:
        dropped = _start(client, "raw/one.bin", 9 * MB)
        assert len(_open_uploads(aws)) == 1
        client.delete(f"/api/s3/uploads/{dropped['id']}", headers=HEADERS)
        assert not _open_uploads(aws)

        _start(client, "raw/two.bin", 9 * MB)
        monkeypatch.setattr(s3_uploads, "IDLE_SECONDS", 0)
        _start(client, "raw/three.bin", 9 * MB)
        assert [each["Key"] for each in _open_uploads(aws)] == ["raw/three.bin"]
    assert not _open_uploads(aws)


def test_someone_elses_file_isnt_overwritten_when_a_big_one_ends(client, aws):
    opened = _start(client, "raw/late.bin", 5)
    client.post(f"/api/s3/uploads/{opened['id']}/1", content=b"12345", headers=HEADERS)
    aws.put_object(Bucket=LAKE, Key="raw/late.bin", Body=b"theirs")
    assert client.post(f"/api/s3/uploads/{opened['id']}/finish", headers=HEADERS).status_code == 409
    assert _body(aws, "raw/late.bin") == b"theirs" and not _open_uploads(aws)


def test_a_role_that_cant_write_is_told_what_it_needs(client, core, monkeypatch):
    def denied(**params):
        raise ClientError({"Error": {"Code": "AccessDenied"}}, "PutObject")

    monkeypatch.setattr(core.client, "put_object", denied)
    answer = client.post("/api/s3/upload", params={"bucket": LAKE, "key": "x.csv"}, content=b"x", headers=HEADERS)
    assert answer.status_code == 403 and "s3:PutObject" in answer.json()["message"]


def test_picked_files_are_copied_as_a_job(client, aws):
    plan = client.post("/api/s3/copy-plan", headers=HEADERS,
                       json={"destination": f"s3://{MODELS}/in/", "uris": [f"s3://{LAKE}/raw/orders/"]}).json()
    assert [file["key"] for file in plan["files"]] == ["in/orders/a.csv", "in/orders/backfill/b.csv"]
    aws.put_object(Bucket=MODELS, Key="in/orders/a.csv", Body=b"theirs")
    files = [{name: file[name] for name in ("source", "key", "size", "storage_class")} for file in plan["files"]]
    job = client.post("/api/s3/copy", json={"bucket": MODELS, "files": files}, headers=HEADERS).json()
    events = _finished(client, job["id"])
    kinds = [event.kind for event in events]
    assert kinds[-2:] == ["finished", "done"] and "failed" in kinds
    assert events[-2].data == {"files": 1, "bytes": 5, "failed": 1, "left": 0}
    assert _body(aws, "in/orders/a.csv", MODELS) == b"theirs"
    assert _body(aws, "in/orders/backfill/b.csv", MODELS) == b"id\n2\n"


def test_a_file_isnt_copied_onto_itself(client):
    uri = f"s3://{LAKE}/raw/events/e.json"
    files = [{"source": uri, "key": "raw/events/e.json", "size": 2, "replace": True}]
    assert client.post("/api/s3/copy", json={"bucket": LAKE, "files": files}, headers=HEADERS).status_code == 400


def test_the_plan_and_the_path_check_answer_the_page(client):
    there = client.get("/api/s3/destination", params={"path": f"s3://{LAKE}/raw/"}, headers=HEADERS).json()
    assert there["state"] == "exists" and there["folders"] == 2
    plan = client.post("/api/s3/upload-plan", headers=HEADERS, json={
        "destination": f"s3://{LAKE}/raw/orders/", "files": [{"path": "a.csv", "size": 1}]}).json()
    assert plan["files"][0]["state"] == "taken" and plan["parts_over"] == 8 * MB
    lost = client.post("/api/s3/upload-plan", headers=HEADERS,
                       json={"destination": "s3://no-such-bucket-here/", "files": [{"path": "a", "size": 1}]})
    assert lost.status_code == 404


def test_the_terminal_says_when_the_page_may_write():
    assert cli._parser().parse_args(["serve"]).allow_uploads is False
    assert cli._parser().parse_args(["serve", "--allow-uploads"]).allow_uploads is True
    assert "read-only" in cli._what_it_may_do(Settings())
    assert "never delete" in cli._what_it_may_do(Settings(allow_uploads=True))
