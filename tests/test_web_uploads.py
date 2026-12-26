"""
Uploading and copying files in the web page's S3 browser, driven in Chromium over the real app on moto: what's picked,
dropped and pasted, the path check, archives, clashes, and what reaches the bucket.
"""

from __future__ import annotations

import io
import threading
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass

import boto3
import pytest
import uvicorn
from moto import mock_aws

from aws_analyzer.s3 import S3Analyzer, S3View
from aws_analyzer.server.app import create_app
from aws_analyzer.server.demo import LOCKED_BUCKET, simulated
from aws_analyzer.server.runner import ReportRunner, Settings
from test_web_page import (
    SERVER_START_SECONDS,
    TOKEN,
    Troubles,
    _free_port,
    _page_in,
    _wait_until_started,
    chromium,  # noqa: F401
    expect,
)

pytestmark = pytest.mark.xdist_group("web_page")

BUCKET = "acme-lake"
ANOTHER = "acme-archive"
PIECE = 8 * 1024**2
AT_THE_BUCKET = f"#/s3/browse?uri=s3%3A%2F%2F{BUCKET}%2F"


@dataclass
class Served:
    """
    A server of the page and the bucket behind it.
    """

    address: str
    s3: object

    def keys(self, bucket: str = BUCKET, prefix: str = "") -> list[str]:
        found = self.s3.list_objects_v2(Bucket=bucket, Prefix=prefix)
        return [each["Key"] for each in found.get("Contents", [])]

    def text(self, key: str, bucket: str = BUCKET) -> str:
        return self.s3.get_object(Bucket=bucket, Key=key)["Body"].read().decode()


def _serve(*, uploads: bool) -> Iterator[Served]:
    with mock_aws():
        s3 = boto3.client("s3", region_name="us-east-1")
        s3.create_bucket(Bucket=BUCKET)
        s3.create_bucket(Bucket=ANOTHER)
        s3.create_bucket(Bucket=LOCKED_BUCKET)
        for key, body in {"raw/orders.csv": b"id\n1\n", "raw/same.csv": b"same", "notes.md": b"old"}.items():
            s3.put_object(Bucket=BUCKET, Key=key, Body=body)
        core = S3Analyzer(region="us-east-1")
        core._simulate = simulated
        view = S3View(core=core, mode="html", progress="off")
        settings = Settings(region="us-east-1", allow_uploads=uploads)
        port = _free_port()
        app = create_app(ReportRunner(settings, views={"s3": view}), TOKEN, cookie=f"aws_analyzer_{port}")
        server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        _wait_until_started(server)
        yield Served(f"http://127.0.0.1:{port}", s3)
        server.should_exit = True
        thread.join(timeout=SERVER_START_SECONDS)


@pytest.fixture
def served() -> Iterator[Served]:
    yield from _serve(uploads=True)


@pytest.fixture
def served_read_only() -> Iterator[Served]:
    yield from _serve(uploads=False)


@pytest.fixture
def page(chromium):  # noqa: F811
    troubles = Troubles()
    page = _page_in(chromium, troubles)
    yield page
    page.close()
    assert troubles.errors == []


def _open(page, served: Served, hash_: str = AT_THE_BUCKET) -> None:
    page.goto(f"{served.address}/?token={TOKEN}{hash_}")
    expect(page.locator(".aa-s3-rows a").first).to_be_visible()


def _file(name: str, body: bytes | str) -> dict:
    data = body.encode() if isinstance(body, str) else body
    return {"name": name, "mimeType": "application/octet-stream", "buffer": data}


def _zip(members: dict[str, str]) -> bytes:
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, text in members.items():
            archive.writestr(path, text)
    return packed.getvalue()


def _pick(page, *files: dict) -> None:
    if not page.locator(".aa-ar").count():
        page.locator(".aa-s3-upload").click()
    page.locator(".aa-ar input[aria-label=Files]").set_input_files(list(files))


def _go_to(page, path: str) -> None:
    page.locator(".aa-ar-dest input").fill(path)


def _start(page, words: str) -> None:
    button = page.locator(".aa-ar-start")
    expect(button).to_have_text(words)
    expect(button).to_be_enabled()
    button.click()


def _drop(page, selector: str, files: dict[str, str]) -> None:
    page.evaluate(
        """([selector, files]) => {
            const data = new DataTransfer();
            for (const [name, text] of Object.entries(files)) data.items.add(new File([text], name));
            const target = document.querySelector(selector);
            for (const type of ["dragover", "drop"])
                target.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer: data}));
        }""",
        [selector, files],
    )


def test_files_are_laid_out_then_sent_where_the_path_check_says(page, served):
    _open(page, served)
    _pick(page, _file("a.csv", "id\n1\n"), _file(".env", "SECRET=1"))
    said = page.locator(".aa-ar-said")
    expect(said).to_contain_text("This bucket exists. 1 file and 1 folder in it now.")

    _go_to(page, "s3://acme-lkae/raw/")
    expect(said).to_contain_text("There's no bucket called acme-lkae.")
    expect(page.locator(".aa-ar-start")).to_be_disabled()
    said.get_by_role("button", name=f"s3://{BUCKET}/").click()
    expect(said).to_contain_text("This bucket exists.")

    _go_to(page, f"s3://{BUCKET}/new/week/")
    expect(said).to_contain_text("This folder doesn't exist yet. new/week/ will be created.")
    expect(page.locator(".aa-ar-tree")).to_contain_text("Often holds passwords")
    expect(page.locator(".aa-ar-what")).to_contain_text("Nothing is overwritten.")

    _start(page, "Upload 1 file")
    expect(page.locator(".aa-tray")).to_contain_text("1 file uploaded")
    assert served.keys(prefix="new/") == ["new/week/a.csv"]
    page.locator(".aa-tray").get_by_role("link", name="Open the folder").click()
    expect(page.locator(".aa-s3-rows")).to_contain_text("a.csv")


def test_a_folder_is_filled_in_from_whats_there(page, served):
    _open(page, served)
    _pick(page, _file("a.csv", "1"))
    _go_to(page, f"s3://{BUCKET}/r")
    expect(page.locator(".aa-ar-suggestions")).to_contain_text("raw/")
    page.locator(".aa-ar-dest input").press("Tab")
    expect(page.locator(".aa-ar-dest input")).to_have_value(f"s3://{BUCKET}/raw/")


def test_a_zip_opens_to_its_files_and_can_stay_zipped(page, served):
    _open(page, served)
    packed = _zip({"export/orders/mon.csv": "id\n1\n" * 400, "export/readme.md": "hi", "../evil.txt": "no"})
    _pick(page, _file("export.zip", packed))
    card = page.locator(".aa-ar-card")
    expect(card).to_contain_text("2 files inside")
    expect(card).to_contain_text("1 entry left out")

    card.get_by_role("button", name="Keep it zipped").click()
    expect(page.locator(".aa-ar-start")).to_have_text("Upload 1 file")
    card.get_by_role("button", name="Unpack it").click()
    card.get_by_role("button", name="Into export/").click()
    _start(page, "Upload 2 files")
    expect(page.locator(".aa-tray")).to_contain_text("2 files uploaded")
    assert served.keys(prefix="export") == ["export/orders/mon.csv", "export/readme.md"]
    assert served.text("export/orders/mon.csv") == "id\n1\n" * 400
    assert not [key for key in served.keys() if "evil" in key]


def test_a_taken_name_keeps_both_unless_replacing_is_picked(page, served):
    _open(page, served, AT_THE_BUCKET + "raw%2F")
    _pick(page, _file("orders.csv", "id\n2\n"), _file("same.csv", "same"))
    tree = page.locator(".aa-ar-tree")
    expect(tree).to_contain_text("Yours goes in as orders-2.csv.")
    expect(tree).to_contain_text("Already there")
    tree.get_by_role("button", name="Replace").click()
    expect(page.locator(".aa-ar-what")).to_contain_text("1 file will be gone for good.")
    tree.get_by_role("button", name="Keep both").click()
    _start(page, "Upload 1 file")
    expect(page.locator(".aa-tray")).to_contain_text("1 file uploaded")
    assert served.text("raw/orders.csv") == "id\n1\n"
    assert served.text("raw/orders-2.csv") == "id\n2\n"


def test_a_name_taken_while_you_looked_is_left_alone(page, served):
    _open(page, served)
    _pick(page, _file("late.csv", "mine"))
    expect(page.locator(".aa-ar-start")).to_be_enabled()
    served.s3.put_object(Bucket=BUCKET, Key="late.csv", Body=b"theirs")
    _start(page, "Upload 1 file")
    expect(page.locator(".aa-tray")).to_contain_text("it was left alone")
    assert served.text("late.csv") == "theirs"


def test_a_big_file_goes_in_pieces_and_a_lost_piece_is_sent_again(page, served):
    lost = []

    def lose_once(route):
        if lost:
            route.continue_()
            return
        lost.append(route.request.url)
        route.abort()

    page.route("**/api/s3/uploads/*/2", lose_once)
    _open(page, served)
    body = bytes(range(256)) * (PIECE // 256) * 2 + b"end"
    _pick(page, _file("big.bin", body))
    _start(page, "Upload 1 file")
    expect(page.locator(".aa-tray")).to_contain_text("1 file uploaded")
    assert lost
    assert served.s3.get_object(Bucket=BUCKET, Key="big.bin")["Body"].read() == body


def test_stopping_leaves_nothing_half_sent(page, served):
    held = []
    page.route("**/api/s3/uploads/*/2", lambda route: held.append(route))
    _open(page, served)
    _pick(page, _file("big.bin", b"x" * (PIECE * 2)))
    _start(page, "Upload 1 file")
    tray = page.locator(".aa-tray")
    expect(tray).to_contain_text("50%")
    tray.get_by_role("button", name="Pause").click()
    expect(tray).to_contain_text("It carries on from here.")
    with page.expect_response(lambda answer: answer.request.method == "DELETE"):
        tray.get_by_role("button", name="Stop").click()
    expect(tray).to_contain_text("Stopped: 0 of 1 file uploaded")
    assert "big.bin" not in served.keys()
    assert not served.s3.list_multipart_uploads(Bucket=BUCKET).get("Uploads")


def test_files_dropped_on_a_folder_go_into_it(page, served):
    _open(page, served)
    _drop(page, f'[data-folder="s3://{BUCKET}/raw/"]', {"<img src=x onerror=alert(1)>.csv": "1"})
    expect(page.locator(".aa-ar-dest input")).to_have_value(f"s3://{BUCKET}/raw/")
    expect(page.locator(".aa-ar-tree")).to_contain_text("<img src=x onerror=alert(1)>.csv")
    _start(page, "Upload 1 file")
    expect(page.locator(".aa-tray")).to_contain_text("1 file uploaded")
    assert "raw/<img src=x onerror=alert(1)>.csv" in served.keys()


def test_ticked_lines_are_copied_to_another_bucket(page, served):
    _open(page, served)
    page.get_by_label("Pick every line shown").check()
    page.get_by_role("button", name="Copy to…").click()
    expect(page.locator(".aa-ar-title")).to_contain_text("where they are now")
    expect(page.locator(".aa-ar-start")).to_be_disabled()
    _go_to(page, f"s3://{ANOTHER}/kept/")
    _start(page, "Copy 3 files")
    expect(page.locator(".aa-tray")).to_contain_text("3 files copied")
    assert served.keys(ANOTHER) == ["kept/notes.md", "kept/raw/orders.csv", "kept/raw/same.csv"]
    assert len(served.keys()) == 3


def test_ctrl_c_and_ctrl_v_copy_lines_to_the_folder_on_screen(page, served):
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    _open(page, served)
    page.get_by_label("Pick notes.md").check(force=True)
    page.keyboard.press("Control+c")
    expect(page.locator(".aa-ar-clip")).to_contain_text("1 line copied.")
    page.locator(".aa-s3-rows a", has_text="raw").click()
    expect(page.locator(".aa-s3-rows")).to_contain_text("orders.csv")
    page.keyboard.press("Control+v")
    _start(page, "Copy 1 file")
    expect(page.locator(".aa-tray")).to_contain_text("1 file copied")
    assert served.text("raw/notes.md") == "old"


def test_a_line_dragged_onto_a_folder_is_copied_there(page, served):
    _open(page, served)
    page.locator(".aa-s3-rows a", has_text="notes.md").drag_to(page.locator(".aa-s3-rows a", has_text="raw"))
    expect(page.locator(".aa-ar-dest input")).to_have_value(f"s3://{BUCKET}/raw/")
    expect(page.locator(".aa-ar-start")).to_have_text("Copy 1 file")


def test_what_was_chosen_is_kept_while_a_file_is_looked_at(page, served):
    _open(page, served)
    _pick(page, _file("a.csv", "1"), _file("b.csv", "2"))
    page.get_by_label("Send b.csv").uncheck()
    page.locator(".aa-s3-rows a", has_text="notes.md").click()
    expect(page.locator(".aa-ar")).to_be_hidden()
    page.go_back()
    expect(page.locator(".aa-ar-start")).to_have_text("Upload 1 file")


def test_without_the_flag_the_page_says_how_to_turn_uploads_on(page, served_read_only):
    _open(page, served_read_only)
    page.get_by_label("Pick notes.md").check(force=True)
    expect(page.get_by_role("button", name="Copy to…")).to_have_count(0)
    _drop(page, ".aa-s3-rows", {"a.csv": "1"})
    expect(page.locator(".aa-ar")).to_contain_text("aws-analyzer serve --allow-uploads")
    assert "a.csv" not in served_read_only.keys()


def test_nothing_is_sent_when_a_permission_is_missing_unless_told_to_try(page, served):
    _open(page, served)
    _pick(page, _file("a.csv", "id\n1\n"))
    expect(page.locator(".aa-pf summary").first).to_contain_text("You have the permission this needs")
    _go_to(page, f"s3://{LOCKED_BUCKET}/in/")
    check = page.locator("section.aa-pf")
    expect(check).to_contain_text("Upload not started: the permission it needs is missing")
    expect(check).to_contain_text("s3:PutObject to put the files there.")
    expect(check.locator("pre")).to_contain_text(f"arn:aws:s3:::{LOCKED_BUCKET}/in/*")
    expect(page.locator(".aa-ar-start")).to_be_disabled()
    assert served.keys(LOCKED_BUCKET) == []
    page.locator(".aa-ar-anyway").click()
    expect(page.locator(".aa-tray")).to_contain_text("1 file uploaded")
    assert served.keys(LOCKED_BUCKET) == ["in/a.csv"]
