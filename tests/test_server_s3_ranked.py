"""
S3's largest, newest and oldest files as data: the pure ranking analysis (s3/analysis/ranking.py), the page built
from it (server/s3_ranked.py), and GET /api/s3/ranked on moto.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.s3 import S3Analyzer, S3View
from aws_analyzer.s3.analysis.ranking import (
    Ranking,
    leading_folder,
    looks_unfinished,
    ranking_findings,
    ranking_verdict,
    stale_in_standard,
)
from aws_analyzer.s3.models import ObjectInfo
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.s3_ranked import class_shares, ranked_page

TOKEN = "t0ken-for-tests"
BUCKET = "acme-lake"
NOW = datetime(2026, 12, 3, 12, 0, tzinfo=timezone.utc)
MB = 1024 * 1024


def _file(key: str, *, size: int = MB, days: float = 1, storage_class: str = "STANDARD") -> ObjectInfo:
    return ObjectInfo(BUCKET, key, size, NOW - timedelta(days=days), storage_class)


def _ranking(ranking: str, files: list[ObjectInfo]) -> Ranking:
    return Ranking(f"s3://{BUCKET}/", ranking, files, scanned_files=100, scanned_bytes=100 * MB)


def test_the_folder_most_files_are_in_leads_only_when_it_holds_half():
    files = [_file("logs/a.gz"), _file("logs/b.gz"), _file("raw/c.json")]
    lead = leading_folder(files)
    assert (lead.folder, lead.files, lead.size) == ("logs/", 2, 2 * MB)
    assert leading_folder([_file("a/x"), _file("b/y"), _file("c/z")]) is None
    assert leading_folder([]) is None


def test_old_files_in_standard_are_priced_now_and_archived():
    files = [_file("logs/a.gz", days=400), _file("logs/b.gz", days=800), _file("old/c", days=900, storage_class="GLACIER")]
    stale = stale_in_standard(files, NOW)
    assert [file.key for file in stale.files] == ["logs/a.gz", "logs/b.gz"]
    assert stale.folder == "logs/"
    assert 0 < stale.cost_archived < stale.cost_now
    assert stale_in_standard([_file("new")], NOW) is None


def test_an_empty_file_or_a_temporary_name_looks_unfinished():
    assert looks_unfinished(_file("tmp/empty.txt", size=0))
    assert looks_unfinished(_file("out/_temporary/0/part"))
    assert not looks_unfinished(_file("out/_SUCCESS", size=0))
    assert not looks_unfinished(_file("out/part-0.parquet"))


def test_each_ranking_leads_with_its_own_sentence():
    largest = ranking_verdict(_ranking("largest", [_file("logs/a"), _file("logs/b"), _file("x")]), NOW)
    assert largest.headline == "2 of the 3 largest files are in logs/"
    assert "3% of the 100.0 MB" in largest.detail
    newest = ranking_verdict(_ranking("newest", [_file("a", days=0.01), _file("b", days=0.02), _file("tmp/c", size=0, days=0.03)]),
                             NOW)
    assert newest.headline.startswith("3 files changed in the last hour")
    assert newest.tone == "warn"
    assert "1 file among them looks unfinished" in newest.detail
    oldest = ranking_verdict(_ranking("oldest", [_file("a", days=800), _file("b", days=30)]), NOW)
    assert oldest.headline == "1 of the 2 oldest haven't changed in over a year, the oldest 2y ago"
    assert ranking_verdict(_ranking("largest", []), NOW).headline == f"No files under s3://{BUCKET}/"


def test_findings_name_the_what_if_call_and_the_unfinished_files():
    findings = ranking_findings(_ranking("oldest", [_file("logs/a", days=800), _file("tmp/x.tmp")]), NOW)
    messages = [message for _, message in findings]
    assert "what_if('s3://acme-lake/logs/', move_after=365, to='GLACIER_IR')" in messages[0]
    assert "tmp/x.tmp" in messages[1]
    assert ranking_findings(_ranking("newest", [_file("logs/a", days=800)]), NOW) == []


def test_the_page_carries_the_files_classes_and_next_calls():
    files = [_file("logs/a", size=3 * MB, days=800), _file("logs/b", days=800), _file("arc/c", storage_class="GLACIER")]
    page = ranked_page(_ranking("largest", files), NOW, {})
    assert [share.storage_class for share in class_shares(files)] == ["STANDARD", "GLACIER"]
    assert page.top_bytes == 5 * MB
    assert page.files[0].is_stale and page.files[0].folder == "logs/"
    assert page.verdict["headline_parts"][0]["text"].startswith("2 of the 3 largest")
    assert [step.call.split("(")[0] for step in page.next] == ["summary", "what_if", "head"]
    assert page.next[0].action["command"] == "summary"


@pytest.fixture
def client():
    with mock_aws():
        s3 = boto3.client("s3", region_name="us-east-1")
        s3.create_bucket(Bucket=BUCKET)
        for index, size in enumerate([10, 3000, 200, 0]):
            s3.put_object(Bucket=BUCKET, Key=f"raw/part-{index}.json", Body=b"x" * size)
        view = S3View(S3Analyzer(region="us-east-1"), mode="html", progress="off")
        runner = ReportRunner(Settings(region="us-east-1"), views={"s3": view})
        yield TestClient(create_app(runner, TOKEN))


def _ranked(client: TestClient, **params: object):
    return client.get("/api/s3/ranked", params=params, headers={TOKEN_HEADER: TOKEN})


def test_the_largest_files_come_as_data(client):
    answer = _ranked(client, uri=f"s3://{BUCKET}/", ranking="largest", n=2)
    assert answer.status_code == 200
    page = answer.json()
    assert [file["key"] for file in page["files"]] == ["raw/part-1.json", "raw/part-2.json"]
    assert (page["scanned_files"], page["scanned_bytes"], page["top_bytes"]) == (4, 3210, 3200)
    assert page["verdict"]["headline"] == "2 of the 2 largest files are in raw/"
    assert page["read_at"].endswith("+00:00") or page["read_at"].endswith("Z")


def test_the_newest_flag_the_empty_file(client):
    page = _ranked(client, uri=f"{BUCKET}/raw/", ranking="newest").json()
    assert len(page["files"]) == 4
    assert [file["key"] for file in page["files"] if file["looks_unfinished"]] == ["raw/part-3.json"]
    assert page["findings"][0]["level"] == "warn"


def test_bad_asks_and_missing_buckets_are_refused(client):
    assert _ranked(client, uri=f"s3://{BUCKET}/", ranking="biggest").status_code == 400
    assert _ranked(client, uri=f"s3://{BUCKET}/", n=0).status_code == 400
    missing = _ranked(client, uri="s3://no-such-bucket-here/")
    assert missing.status_code == 404
    assert "no bucket" in missing.json()["message"]
    assert client.get("/api/s3/ranked", params={"uri": f"s3://{BUCKET}/"}).status_code in (401, 403)
