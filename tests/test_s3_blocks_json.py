"""
The S3 blocks as JSON for the web page (no HTML): every report the page can run for s3 comes as blocks its components
draw, on demo.py's buckets and a bucket holding one file of each kind a preview draws (CSV, Parquet, JSON, a PDF, a
Word file, a picture, a sound); the overview's fixes with their numbers, a preview's frame as a table, a JSON file as
the tree, and a document's text and pages.
"""

from __future__ import annotations

import importlib.util
import io
import json
import sys
from pathlib import Path

import boto3
import pytest
from moto import mock_aws
from PIL import Image
from test_s3 import docx_bytes, image_bytes, pdf_bytes, wav_bytes

from aws_analyzer.s3 import S3Analyzer, S3View
from aws_analyzer.server.runner import ReportRunner, Settings

DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"
NOTEBOOK_ONLY = {"Options", "DataGuide"}
LAKE = "s3://demo-lake"
FILES = "s3://kinds"
REPORT_CALLS = [
    "buckets()", "overview()", "bucket_info('demo-lake')", "policy('demo-lake')", f"ls('{LAKE}/')",
    f"tree('{LAKE}/')", f"summary('{LAKE}/')", f"find('{LAKE}/', pattern='*.csv')",
    f"file_details('{LAKE}/curated/customers.csv')", f"largest('{LAKE}/')", f"newest('{LAKE}/')",
    f"oldest('{LAKE}/')", f"compare('{LAKE}/raw/', '{LAKE}/curated/')", f"duplicates('{LAKE}/')",
    "what_if('demo-lake')", "uploads('demo-lake')", f"versions('{LAKE}/curated/customers.csv')",
    f"history('{LAKE}/curated/customers.csv')", f"deleted('{LAKE}/')", f"head('{LAKE}/curated/customers.csv')",
    f"link('{LAKE}/curated/customers.csv')", "downloads()",
]
FILE_CALLS = [
    f"preview('{FILES}/table.csv')", f"preview('{LAKE}/curated/orders/part-00000.parquet')",
    f"preview('{FILES}/config.json')", f"preview('{FILES}/report.pdf')", f"preview('{FILES}/study.docx')",
    f"preview('{FILES}/chart.png')", f"preview('{FILES}/voice.wav')", f"document('{FILES}/report.pdf')",
    f"document('{FILES}/report.pdf', pictures=True)", f"document('{FILES}/study.docx')",
]


def _demo_module():
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    module = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = module
    spec.loader.exec_module(module)
    return module


def _put_files() -> None:
    s3 = boto3.client("s3", region_name="us-east-1")
    s3.create_bucket(Bucket="kinds")
    files = {
        "table.csv": b"id,name\n1,ann\n2,bo\n",
        "config.json": json.dumps({"name": "etl", "steps": [{"run": i} for i in range(30)]}).encode(),
        "report.pdf": pdf_bytes("Quarterly report", "Page two"),
        "study.docx": docx_bytes(),
        "chart.png": image_bytes(Image.new("RGB", (40, 30), (200, 30, 30)), "PNG"),
        "voice.wav": wav_bytes(),
    }
    for key, body in files.items():
        s3.upload_fileobj(io.BytesIO(body), "kinds", key)


@pytest.fixture(scope="module")
def runner():
    with mock_aws():
        _demo_module().seed_s3()
        _put_files()
        view = S3View(S3Analyzer(region="us-east-1"), mode="html", progress="off")
        yield ReportRunner(Settings(region="us-east-1"), views={"s3": view})


def _blocks(runner: ReportRunner, call: str) -> list[dict]:
    report = runner.run_call("s3", call)
    blocks = [block for drawn in report.reports for block in drawn["blocks"]]
    assert blocks, f"{call} drew nothing"
    return blocks


def _sent_as_html(blocks: list[dict]) -> list[str]:
    drawn_as_html = [str(block.get("block")) for block in blocks
                     if block["kind"] == "html" and block.get("block") not in NOTEBOOK_ONLY]
    with_html = [block["kind"] for block in blocks if block["kind"] != "html" and "html" in block]
    html_cells = [f"a cell of {block['title'] or 'a table'}" for block in blocks
                  if block["kind"] == "table" and _has_html_cell(block)]
    return drawn_as_html + with_html + html_cells


def _has_html_cell(table: dict) -> bool:
    return any(isinstance(cell, dict) and "html" in cell for row in table["rows"] for cell in row)


def _kinds(runner: ReportRunner, call: str) -> set[str]:
    return {block["kind"] for block in _blocks(runner, call)}


def test_no_s3_report_sends_html(runner):
    sent = {call: _sent_as_html(_blocks(runner, call)) for call in REPORT_CALLS + FILE_CALLS}
    assert {call: blocks for call, blocks in sent.items() if blocks} == {}


def test_each_kind_of_file_comes_as_its_own_block(runner):
    assert "table" in _kinds(runner, f"preview('{FILES}/table.csv')")
    assert "json" in _kinds(runner, f"preview('{FILES}/config.json')")
    assert "image" in _kinds(runner, f"preview('{FILES}/chart.png')")
    assert "media" in _kinds(runner, f"preview('{FILES}/voice.wav')")
    assert "flow" in _kinds(runner, f"document('{FILES}/study.docx')")
    assert "pages" in _kinds(runner, f"document('{FILES}/report.pdf', pictures=True)")
    assert "link" in _kinds(runner, f"link('{LAKE}/curated/customers.csv')")


def test_the_overview_sends_its_fixes_and_grid_as_data(runner):
    blocks = {block["kind"]: block for block in _blocks(runner, "overview()")}
    fixes, grid = blocks["fixes"], blocks["check_grid"]
    cleared = sum(fix["warnings"] for fix in fixes["items"])
    assert fixes["title"] == f"{len(fixes['items'])} fixes clear all {cleared} warnings"
    first = fixes["items"][0]
    assert first["bucket_count"] == 4 and first["clears"] == "clears 4 warnings in 4 buckets"
    assert any(part.get("action", {}).get("cli") for part in first["call_parts"])
    assert grid["columns"] == ["Bucket policy", "Block Public Access", "Encryption", "Old versions"]
    assert {row["bucket"] for row in grid["rows"] + grid["passing"]} == {"demo-lake", "demo-models", "demo-scratch", "kinds"}


def test_a_preview_table_and_json_tree_hold_the_files_values(runner):
    table = next(block for block in _blocks(runner, f"preview('{FILES}/table.csv')") if block["kind"] == "table")
    assert table["headers"] == ["id", "name"]
    assert table["rows"] == [[1, "ann"], [2, "bo"]]
    tree = next(block for block in _blocks(runner, f"preview('{FILES}/config.json')") if block["kind"] == "json")
    assert tree["value"]["name"] == "etl"
    assert tree["value"]["steps"][0] == {"run": 0}
    assert any("more" in note["note"] for note in tree["notes"])


def test_the_space_by_folder_comes_as_parts(runner):
    space = next(block for block in _blocks(runner, f"summary('{LAKE}/')") if block["kind"] == "treemap")
    assert space["total_text"] == "3.9 MB"
    assert space["parts"][0]["label"] == "logs/"
    assert "html" not in space


def test_a_bucket_policy_comes_as_sentences_and_a_grid(runner):
    blocks = {block["kind"]: block for block in _blocks(runner, "policy('demo-lake')")}
    statements, grid = blocks["policy_statements"], blocks["access_grid"]
    first = statements["statements"][0]
    assert first["sentence"].endswith(".") and first["groups"]
    assert {"reads", "changes", "where", "covered_resources"} <= set(first)
    assert [column["key"] for column in grid["columns"]][:3] == ["Read", "List", "Write"]
    assert all(len(row["cells"]) == len(grid["columns"]) for group in grid["groups"] for row in group["rows"])
    assert grid["label"] == "Access by principal (every statement merged)"
    assert "policy_statements" in _kinds(runner, "bucket_info('demo-lake')")
