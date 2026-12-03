import base64
import dataclasses
import gzip
import hashlib
import io
import itertools
import json
import os
import pickle
import re
import shutil
import sys
import tarfile
import time
import types
import wave
import zipfile
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from zoneinfo import ZoneInfo

import boto3
import fastavro
import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.feather as feather
import pyarrow.orc as orc
import pyarrow.parquet as pq
import openpyxl
import pypdf
import pytest
from botocore.exceptions import ClientError
from moto import mock_aws
from PIL import Image

from aws_analyzer import s3 as s3mod
from aws_analyzer import set_timezone
from aws_analyzer._kit import jsontree, render
from aws_analyzer._kit import view as viewmod
from aws_analyzer._kit.blocks import _Cards, _Findings, _Next, _Report, _Table, _Text, _Title, _Tone
from aws_analyzer._kit.deps import _require
from aws_analyzer._kit.fmt import _duration
from aws_analyzer._kit.jsontree import _JsonTree
from aws_analyzer._kit.progress import _progress_text
from aws_analyzer._kit.render import _call, _prose
from aws_analyzer._kit.view import _commands, _friendly_errors
from aws_analyzer.s3.analysis import downloads as downloads_analysis
from aws_analyzer.s3.analysis.downloads import _nice_size
from aws_analyzer.s3.analyzer import downloads as downloads_reads
from aws_analyzer.s3.analyzer import streams
from aws_analyzer.s3.blocks import _Flow, _Pages
from aws_analyzer.s3.helpers import _restore_note
from aws_analyzer.s3.readers.data import _json_lines_start, _json_prefix, _json_shape
from aws_analyzer.s3.readers.formats import _browser_type
from aws_analyzer.s3.style import _render_html
from aws_analyzer.s3.view import files as file_commands
from aws_analyzer.s3.view.files import _flow_items, _web_picture
from aws_analyzer.s3 import (
    GB,
    KB,
    MB,
    TB,
    CHECK_COLUMNS,
    BucketConfig,
    Document,
    DownloadsFolder,
    FileDetails,
    FileDetailsReport,
    LocalDownload,
    ObjectInfo,
    PdfLine,
    PdfPage,
    Picture,
    S3Analyzer,
    S3View,
    Stat,
    ZipPlan,
    build_folder_tree,
    bucket_checks,
    bucket_findings,
    cloudwatch_cost,
    compare_objects,
    describe_file,
    detect_format,
    downloads_findings,
    duplicate_findings,
    duplicate_folders,
    access_grid,
    action_kinds,
    covered_findings,
    explain_policy,
    summarize_statements,
    file_details_findings,
    file_extension,
    files_to_hash,
    find_duplicate_groups,
    folder_of,
    group_duplicates,
    human_money,
    human_size,
    make_filter,
    object_monthly_cost,
    objects_to_df,
    overview_fixes,
    overview_verdict,
    parse_avro,
    parse_docx,
    parse_pdf,
    parse_pptx,
    parse_s3_uri,
    parse_size,
    parse_time,
    pdf_flow,
    parse_notifications,
    pdf_furniture,
    policy_findings,
    render_pdf_pages,
    simulate_lifecycle_objects,
    sniff_format,
    storage_type_class,
    summarize_objects,
    summary_findings,
    zip_checks,
    zip_findings,
)

NOW = datetime(2025, 1, 1, tzinfo=timezone.utc)
CSV = b"id,name,score\n1,a,0.5\n2,b,0.7\n3,c,0.9\n"
BUCKET = "data-lake"


def obj(key, size, days_old=0.0, storage_class="STANDARD", etag="etag"):
    return ObjectInfo(
        "b", key, size, NOW - timedelta(days=days_old), storage_class, etag
    )


def monthly(size, storage_class):
    cost = object_monthly_cost(size, storage_class)
    assert cost is not None, f"no list price for {storage_class}"
    return cost


# ----------------------------------------------------------------------------- helpers


@pytest.mark.parametrize(
    "uri, expected",
    [
        ("s3://bucket/a/b.csv", ("bucket", "a/b.csv")),
        ("s3a://bucket/", ("bucket", "")),
        ("bucket", ("bucket", "")),
        ("  bucket/prefix/  ", ("bucket", "prefix/")),
    ],
)
def test_parse_s3_uri(uri, expected):
    assert parse_s3_uri(uri) == expected


def test_parse_s3_uri_rejects_missing_bucket():
    with pytest.raises(ValueError):
        parse_s3_uri("s3://")


@pytest.mark.parametrize(
    "value, expected",
    [
        (1024, 1024),
        ("10MB", 10 * MB),
        ("1.5 GiB", int(1.5 * GB)),
        ("512k", 512 * 1024),
        ("7b", 7),
        (None, None),
    ],
)
def test_parse_size(value, expected):
    assert parse_size(value) == expected


def test_parse_size_rejects_garbage():
    with pytest.raises(ValueError):
        parse_size("ten megs")


def test_parse_time():
    assert parse_time("7d", now=NOW) == NOW - timedelta(days=7)
    assert parse_time("12h", now=NOW) == NOW - timedelta(hours=12)
    assert parse_time("2024-05-01") == datetime(2024, 5, 1, tzinfo=timezone.utc)
    naive = parse_time(datetime(2024, 5, 1, 10))
    assert naive is not None and naive.tzinfo == timezone.utc
    assert parse_time("2024-05-01T10:00:00Z") == datetime(
        2024, 5, 1, 10, tzinfo=timezone.utc
    )


def test_human_money():
    assert human_money(12.346) == "$12.35"
    assert human_money(0.004) == "<$0.01"
    assert human_money(0) == "$0.00"
    assert human_money(12345.6) == "$12,346"
    assert human_money(-3) == "-$3.00"
    assert human_money(None) == "-"


def test_human_size():
    assert human_size(0) == "0 B"
    assert human_size(1536) == "1.5 KB"
    assert human_size(5 * TB) == "5.0 TB"
    assert human_size(3 * 1024 * TB) == "3.0 PB"
    assert human_size(None) == "-"


@pytest.mark.parametrize(
    "key, expected",
    [
        ("a/data.csv", "csv"),
        ("a/data.CSV.GZ", "csv.gz"),
        ("a/part-0.snappy.parquet", "parquet"),
        ("a/README", "(none)"),
        ("a/.env", "(none)"),
        ("a/", "(folder marker)"),
        ("a/x.2024.gz", "gz"),
    ],
)
def test_file_extension(key, expected):
    assert file_extension(key) == expected


@pytest.mark.parametrize(
    "key, expected",
    [
        ("x.csv.gz", ("csv", "gz")),
        ("logs.gz", (None, "gz")),
        ("p.snappy.parquet", ("parquet", None)),
        ("a/b.jsonl.bz2", ("jsonl", "bz2")),
        ("README", (None, None)),
        ("img.PNG", ("image", None)),
        ("model.tar.gz", ("tar", "gz")),
        ("m.tgz", ("tar", "gz")),
        ("x.csv.zst", ("csv", "zst")),
        ("x.gzip", (None, "gz")),
        ("t.orc", ("orc", None)),
        ("t.feather", ("arrow", None)),
        ("e.avro", ("avro", None)),
        ("b.xlsx", ("excel", None)),
        ("d.psv", ("psv", None)),
        ("a.npy", ("npy", None)),
        ("w.safetensors", ("safetensors", None)),
        ("nb.ipynb", ("notebook", None)),
        ("s.mp3", ("audio", None)),
        ("v.mp4", ("video", None)),
        ("d.pdf", ("pdf", None)),
        ("m.pth", ("torch", None)),
        ("m.pkl", ("pickle", None)),
        ("r.docx", ("docx", None)),
        ("d.pptx", ("pptx", None)),
        ("old.DOC", ("oldoffice", None)),
        ("s.ppt", ("oldoffice", None)),
    ],
)
def test_detect_format(key, expected):
    assert detect_format(key) == expected


@pytest.mark.parametrize(
    "head, expected",
    [
        (b"PAR1\x15\x04", ("parquet", None)),
        (b"ORC\x0a", ("orc", None)),
        (b"ARROW1\x00\x00", ("arrow", None)),
        (b"Obj\x01\x04", ("avro", None)),
        (b"\x93NUMPY\x01\x00", ("npy", None)),
        (b"%PDF-1.7", ("pdf", None)),
        (b"PK\x03\x04", ("zip", None)),
        (b"\x89PNG\r\n\x1a\n", ("image", None)),
        (b"\xff\xd8\xff\xe0", ("image", None)),
        (b"\x1f\x8b\x08", (None, "gz")),
        (b"BZh91AY", (None, "bz2")),
        (b"\xfd7zXZ\x00", (None, "xz")),
        (b"\x28\xb5\x2f\xfd", (None, "zst")),
        (b'  {"a": 1}', ("json", None)),
        (b"[1, 2]", ("json", None)),
        (bytes(257) + b"ustar", ("tar", None)),
        (b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1\x00", ("oldoffice", None)),
        (b"id,name\n1,a", (None, None)),
        (b"BZhello", (None, None)),
        (b"", (None, None)),
    ],
)
def test_sniff_format(head, expected):
    assert sniff_format(head) == expected


def test_folder_of():
    assert folder_of("p/a/b/c.csv", "p/", 1) == "a/"
    assert folder_of("p/a/b/c.csv", "p/", 2) == "a/b/"
    assert folder_of("p/c.csv", "p/", 2) == ""


# ------------------------------------------------------------------- pure analysis


def sample_objects():
    return [
        obj("p/a/1.csv", 100, days_old=1),
        obj("p/a/2.csv", 2 * MB, days_old=400),
        obj("p/b/x.parquet", 0, days_old=10),
        obj("p/root.txt", 5, days_old=0.5),
        obj("p/b/", 0),  # folder marker
    ]


def test_summarize_objects():
    s = summarize_objects(sample_objects(), "s3://b/p/", now=NOW, top_n=2)
    assert (s.object_count, s.folder_markers, s.empty_count) == (4, 1, 1)
    assert s.total_size == 100 + 2 * MB + 5
    assert (s.min_size, s.max_size) == (0, 2 * MB)
    assert set(s.by_folder) == {"a/", "b/", ""}
    assert list(s.by_folder)[0] == "a/"  # sorted by size
    assert s.by_extension["csv"].count == 2
    assert s.size_histogram["0 B (empty)"].count == 1
    assert s.size_histogram["< 1 KB"].count == 2
    assert s.size_histogram["1 - 10 MB"].count == 1
    assert [
        s.age_histogram[k].count
        for k in ("< 1 day", "1 - 7 days", "1 - 4 weeks", "1 - 3 years")
    ] == [1, 1, 1, 1]
    assert [o.size for o in s.largest] == [2 * MB, 100]
    assert (s.cold_standard.count, s.cold_standard.size) == (1, 2 * MB)
    assert (
        s.oldest
        and s.oldest.key == "p/a/2.csv"
        and s.newest
        and s.newest.key == "p/root.txt"
    )
    assert s.uri == "s3://b/p/"


def test_summarize_objects_limit_marks_truncated():
    s = summarize_objects(sample_objects(), "s3://b/p/", now=NOW, limit=2)
    assert s.truncated and s.object_count == 2


def test_summarize_objects_empty():
    s = summarize_objects([], "s3://b/nothing/")
    assert s.object_count == 0 and s.largest == [] and s.avg_size == 0


def test_build_folder_tree():
    objects = [
        obj("p/a/x/1.csv", 10),
        obj("p/a/y/2.csv", 20),
        obj("p/a/3.csv", 30),
        obj("p/top.txt", 1),
    ]
    tree = build_folder_tree(objects, "s3://b/p/", depth=2)
    assert list(tree.folders) == ["", "a/", "a/x/", "a/y/"]
    assert tree.folders["a/"].size == 60 and tree.folders["a/"].count == 3
    assert tree.folders[""].size == 1
    assert (tree.total.count, tree.total.size) == (4, 61)
    assert tree.files == {}


def test_build_folder_tree_files():
    objects = [obj(f"p/a/{i}.csv", 10) for i in range(5)] + [
        obj("p/a/x/deep/1.csv", 7),
        obj("p/top.txt", 1),
    ]
    tree = build_folder_tree(objects, "s3://b/p/", depth=2, files=3)
    assert [o.key for o in tree.files["a/"]] == ["p/a/0.csv", "p/a/1.csv", "p/a/2.csv"]
    assert (tree.direct["a/"].count, tree.direct["a/"].size) == (5, 50)
    assert [o.key for o in tree.files[""]] == ["p/top.txt"]
    assert "a/x/deep/" not in tree.files  # below depth: counted in a/x/, not listed


def test_make_filter():
    objects = [
        obj("d/a.csv", 10, 1),
        obj("d/b.csv.gz", 20 * MB, 30),
        obj("d/sub/c.parquet", 5, 2, "GLACIER"),
    ]

    def keys(**kw):
        return [o.key for o in objects if make_filter(**kw)(o)]

    assert keys(pattern="*.csv") == ["d/a.csv"]
    assert keys(pattern="d/sub/*") == ["d/sub/c.parquet"]
    assert keys(extensions="csv") == ["d/a.csv", "d/b.csv.gz"]
    assert keys(extensions=[".csv.gz"]) == ["d/b.csv.gz"]
    assert keys(min_size="1MB") == ["d/b.csv.gz"]
    assert keys(max_size=10) == ["d/a.csv", "d/sub/c.parquet"]
    assert keys(storage_classes="glacier") == ["d/sub/c.parquet"]
    assert keys(regex=r"/sub/") == ["d/sub/c.parquet"]
    assert keys(modified_after=NOW - timedelta(days=3)) == [
        "d/a.csv",
        "d/sub/c.parquet",
    ]
    assert keys(modified_before=NOW - timedelta(days=3)) == ["d/b.csv.gz"]
    assert keys(extensions="csv", min_size="1MB") == ["d/b.csv.gz"]


def test_find_duplicate_groups():
    objects = [
        obj("a", 10, etag="x"),
        obj("b", 10, etag="x"),
        obj("c", 10, etag="y"),
        obj("d", 500, etag="z"),
        obj("e", 500, etag="z"),
        obj("f", 500, etag="z"),
        obj("g", 0, etag="e0"),
        obj("h", 0, etag="e0"),
    ]
    groups = find_duplicate_groups(objects)
    assert [[o.key for o in g] for g in groups] == [
        ["d", "e", "f"],
        ["a", "b"],
    ]  # zero-byte skipped
    assert find_duplicate_groups(objects, min_size="100") == [groups[0]]


def test_files_to_hash():
    objects = [
        obj("a/1", 10, etag="x"),
        obj("a/2", 10, etag="x"),
        obj("b/1", 10, etag="y"),  # 2 ETags: read one each
        obj("c/1", 99, etag="z"),
        obj("c/2", 99, etag="z"),  # one ETag: already known to match
        obj("d/1", 7, etag="p"),
        obj("g/1", 7, storage_class="GLACIER", etag="q"),
        obj("g/2", 7, etag="q"),
        obj("u", 5, etag="u"),
    ]  # no other file of this size
    plan = files_to_hash(objects)
    assert [[o.key for o in files] for files in plan] == [
        ["a/1", "b/1"],
        ["d/1", "g/2"],
    ]  # the readable one
    assert sorted(len(files) for files in files_to_hash(objects, method="strict")) == [
        2,
        3,
        3,
    ]
    assert files_to_hash(objects, method="etag") == []
    assert files_to_hash(objects, min_size="8B") == plan[:1]
    with pytest.raises(ValueError, match="method must be"):
        files_to_hash(objects, method="md5")


def test_group_duplicates_merges_etags_by_content_hash():
    objects = [
        obj("raw/a.csv", 100, days_old=5, etag="e1"),
        obj("raw/b.csv", 100, days_old=1, etag="e1"),
        obj(
            "copy/a.csv", 100, days_old=9, etag="e2-2"
        ),  # uploaded in parts: another ETag
        obj("raw/c.csv", 100, etag="e3"),
        obj("raw/d.csv", 100, etag="e4"),
        obj("old/a.csv", 100, days_old=400, storage_class="GLACIER", etag="e1"),
        obj("raw/unique.csv", 7, etag="e5"),
        obj("raw/", 0, etag="m"),
    ]
    hashes = {
        "s3://b/raw/a.csv": "h1",
        "s3://b/copy/a.csv": "h1",
        "s3://b/raw/c.csv": "h2",
    }
    report = group_duplicates(objects, "s3://b/", hashes=hashes)
    [group] = report.groups
    # Keep: readable (not GLACIER), in the folder with the smallest share of copies (raw/), then the oldest.
    assert [o.key for o in group.objects] == [
        "raw/a.csv",
        "raw/b.csv",
        "copy/a.csv",
        "old/a.csv",
    ]
    assert (
        group.matched_by == "SHA-256 + ETag"
        and group.sha256 == "h1"
        and group.reclaimable == 300
    )
    assert group.monthly_cost == pytest.approx(
        monthly(100, "STANDARD") * 2 + monthly(100, "GLACIER")
    )
    assert (report.scanned.count, report.candidates.count, report.candidates.size) == (
        7,
        6,
        600,
    )
    assert (
        report.not_compared.count == 1
    )  # raw/d.csv: same size, another ETag, not read
    assert report.files_by_folder == {"raw/": 5, "copy/": 1, "old/": 1}
    assert (
        group_duplicates(
            objects, hashes=hashes, distinct=["s3://b/raw/d.csv"]
        ).not_compared.count
        == 0
    )

    by_etag = group_duplicates(objects, "s3://b/")
    assert [(g.matched_by, len(g.objects)) for g in by_etag.groups] == [("ETag", 3)]
    assert by_etag.not_compared.count == 6
    strict = {f"s3://b/{key}": "h1" for key in ("raw/a.csv", "raw/b.csv", "copy/a.csv")}
    assert (
        group_duplicates(objects[:3], hashes=strict).groups[0].matched_by == "SHA-256"
    )
    assert (
        group_duplicates(objects, hashes=strict).groups[0].matched_by
        == "SHA-256 + ETag"
    )  # + the GLACIER one
    df = report.to_df()
    assert (
        list(df.role) == ["keep", "copy", "copy", "copy"]
        and set(df.group) == {1}
        and df.sha256[0] == "h1"
    )
    assert group_duplicates([]).groups == []


def test_duplicate_folders_and_findings():
    objects = [
        obj("backfill/1.gz", 10, etag="a"),
        obj("backfill/2.gz", 20, etag="b"),
        obj("events/d1/1.gz", 10, etag="a"),
        obj("events/d1/x.gz", 30, etag="x"),
        obj("events/d2/2.gz", 20, etag="b"),
        obj("events/d2/y.gz", 40, etag="y"),
        obj("same/a.csv", 5, etag="s"),
        obj("same/a (1).csv", 5, etag="s"),
    ]
    report = group_duplicates(objects, "s3://b/")
    folders = {f.folder: f for f in duplicate_folders(report)}
    backfill, same = folders["backfill/"], folders["same/"]
    assert backfill.all_copies and (backfill.files, backfill.duplicated.size) == (2, 30)
    assert backfill.elsewhere == {"events/d1/": 1, "events/d2/": 1}
    assert (
        not folders["events/d1/"].all_copies
        and folders["events/d1/"].duplicated.count == 1
    )
    assert (same.outside, same.elsewhere, same.all_copies) == (
        0,
        {"same/": 2},
        False,
    )  # copies within one folder
    assert all(
        g.keep.key.startswith(("events/", "same/")) for g in report.groups
    )  # the folder of copies empties
    text = "\n".join(
        f"{level}: {message}" for level, message in duplicate_findings(report)
    )
    assert "info: 3 redundant copies take 35 B" in text and "Keep suggests" in text
    assert (
        "backfill/ holds only copies: all 2 of its files (30 B) are identical to files in events/d1/ and "
        "events/d2/"
    ) in text
    assert "same/ holds only copies" not in text and "method='strict'" in text

    mirror = group_duplicates(
        [
            obj("a/1", 2 * GB, etag="1"),
            obj("b/1", 2 * GB, etag="1"),
            obj("c/1", 5, etag="p"),
            obj("c/2", 5, etag="q"),
        ],
        "s3://b/",
    )
    mirror.versioning, mirror.truncated = "Enabled", True
    text = "\n".join(
        f"{level}: {message}" for level, message in duplicate_findings(mirror)
    )
    assert "warn: Listing stopped at the limit" in text and "Pass limit=None" in text
    assert "warn: 1 redundant copy takes 2.0 GB, costing $0.05/month" in text
    assert (
        "warn: a/ and b/ hold the same 1 file (2.0 GB). Keeping one of the two folders"
        in text
    )
    assert "b/ holds only copies" not in text and "warn: Versioning is on" in text
    assert (
        "info: 2 files (10 B) share their size with a file whose ETag differs" in text
        and "method='hash'" in text
    )
    mirror.method, mirror.read_capped, mirror.max_read = "hash", True, GB
    mirror.unreadable = {"c/1": "GLACIER", "c/2": "AccessDenied"}
    text = "\n".join(
        f"{level}: {message}" for level, message in duplicate_findings(mirror)
    )
    assert (
        "warn: Stopped reading at max_read=1.0 GB: 2 files (10 B)" in text
        and "max_read='1GB'" in text
    )
    assert (
        "2 files could only be compared by ETag, because they couldn't be read: 1 in GLACIER, which needs a "
        "restore first, 1 AccessDenied (needs s3:GetObject)"
    ) in text


def zip_plan(**changes):
    plan = ZipPlan(
        uri="s3://b/data/",
        path="/tmp/out/data.zip",
        max_size=100 * MB,
        max_files=10_000,
        files=[
            (obj("data/a.csv", 10 * MB), "a.csv"),
            (obj("data/b/c.csv", 5 * MB), "b/c.csv"),
        ],
        disk_free=50 * GB,
        memory_free=8 * GB,
        probed="data/a.csv",
    )
    for name, value in changes.items():
        setattr(plan, name, value)
    return plan


def findings_text(plan):
    return "\n".join(f"{level}: {message}" for level, message in zip_findings(plan))


def test_zip_checks_and_findings():
    ok = zip_plan()
    assert (
        ok.can_download and ok.size == 15 * MB and 15 * MB < ok.space_needed < 16 * MB
    )
    assert [(name, passed) for name, passed, _ in zip_checks(ok)] == [
        ("Files", True),
        ("Size", True),
        ("Disk space", True),
        ("Memory", True),
        ("Read access", True),
    ]
    assert zip_findings(ok) == []

    big = zip_plan(max_size=10 * MB)
    assert not big.can_download and ("Size", False) in [
        (n, p) for n, p, _ in zip_checks(big)
    ]
    assert (
        "warn: The files take 15.0 MB, over the 10.0 MB limit. Pass max_size='15MB' to zip them anyway (the "
        "disk has 50.0 GB free)"
    ) in findings_text(big)
    disk = zip_plan(disk_free=MB)
    assert not disk.can_download and "The disk doesn't have room" in findings_text(disk)
    assert "pass path= on a disk with more room" in findings_text(disk)
    denied = zip_plan(read_error="AccessDenied")
    assert not denied.can_download and "AccessDenied on data/a.csv" in findings_text(
        denied
    )
    assert "s3:GetObject" in findings_text(denied) and "kms:Decrypt" in findings_text(
        denied
    )
    more = zip_plan(more=True)
    assert not more.can_download and "more than 10,000 files" in findings_text(more)

    cold = zip_plan(
        files=[],
        archived=Stat(2, 3 * MB),
        left_out={"data/x": "GLACIER", "data/y": "GLACIER"},
    )
    assert zip_checks(cold) == [
        ("Files", False, "all 2 files are in GLACIER / DEEP_ARCHIVE")
    ]
    assert (
        "warn: 2 files (3.0 MB) in GLACIER / DEEP_ARCHIVE can't go in the zip"
        in findings_text(cold)
    )
    some_cold = zip_plan(
        archived=Stat(1, MB), left_out={"data/x": "GLACIER", "data/../y": "outside"}
    )
    assert some_cold.can_download and ("Archived files", None) in [
        (n, p) for n, p, _ in zip_checks(some_cold)
    ]
    assert "info: 1 file (1.0 MB) in GLACIER" in findings_text(some_cold)
    assert (
        "info: 1 file left out because their names would unzip outside the folder"
        in findings_text(some_cold)
    )
    assert "Nothing to zip" in findings_text(zip_plan(files=[]))
    unknown = zip_plan(disk_free=None, memory_free=None, probed=None)
    assert unknown.can_download and [p for _, p, _ in zip_checks(unknown)] == [
        True,
        True,
        None,
        True,
        None,
    ]
    assert [_nice_size(n) for n in (3 * MB + 1, 340 * MB, 3 * GB + 1)] == [
        "4MB",
        "400MB",
        "4GB",
    ]


def download_entry(name, kind="file", size=MB, days_old=1.0):
    return LocalDownload(name, f"/nb/s3-downloads/{name}", kind, size, 1, NOW - timedelta(days=days_old))


def test_downloads_findings():
    tidy = DownloadsFolder("/nb/s3-downloads", exists=True, managed=True, disk_free=50 * GB,
                           entries=[download_entry("a.csv"), download_entry("raw", "folder")])
    assert downloads_findings(tidy, NOW) == [] and (tidy.size, tidy.files) == (2 * MB, 2)

    old = dataclasses.replace(tidy, entries=[download_entry("a.csv", days_old=40), download_entry("b.zip", "zip"),
                                             download_entry("c.zip.part", "unfinished", 2 * MB, days_old=90)])
    found = downloads_findings(old, NOW)
    assert ("info", "1 download (1.0 MB) is over a month old: clean_downloads(older_than='30d') deletes it and "
                    "keeps the newer ones.") in found  # not counting the unfinished zip, which has its own
    assert ("warn", "1 unfinished zip (2.0 MB): a download_zip() that stopped (a restarted kernel) left c.zip.part, "
                    "which won't open. clean_downloads('c.zip.part') deletes it.") in found

    full = dataclasses.replace(tidy, disk_free=500 * MB)
    assert "The disk is running out of room: 500.0 MB free, and downloads take 2.0 MB" in downloads_findings(full)[0][1]
    assert "clean_downloads(older_than='7d')" in downloads_findings(full)[0][1]

    theirs = dataclasses.replace(old, managed=False)  # a folder that held other files first: no clean calls
    said = " ".join(message for _, message in downloads_findings(theirs, NOW))
    assert "wasn't made for downloads" in said and "S3View(downloads='s3-downloads')" in said
    assert "clean_downloads(" not in said.replace("clean_downloads() won't", "")
    here = dataclasses.replace(tidy, path="/nb", protected="the notebook's own folder")
    assert downloads_findings(here)[0] == (
        "warn", "Downloads go into /nb, the notebook's own folder: they mix with your own files and clean_downloads() "
                "can't tidy them up. Give them a folder of their own: S3View(downloads='s3-downloads').")


def test_progress_text():
    assert (
        _progress_text("Listing", "files", 12345, None, 0.4)
        == "Listing... 12,345 files · 0.4s"
    )
    assert (
        _progress_text("Reading", "B", 400 * MB, GB, 4.0)
        == "Reading... 400.0 MB of 1.0 GB (39%) · 4.0s · 100.0 MB/s · about 6.2s left"
    )
    assert _progress_text("Checking", "buckets", 3, 12, 2.0).startswith(
        "Checking... 3 of 12 buckets (25%)"
    )
    assert [_duration(t) for t in (0.42, 42.4, 125, 7500)] == [
        "0.4s",
        "42s",
        "2m 05s",
        "2h 05m",
    ]
    assert _progress_text("Checking", "buckets", 2, None, 4.0).endswith("· 0.5/s")


def test_compare_objects():
    a = [
        obj("src/same.csv", 10, etag="1"),
        obj("src/changed.csv", 10, etag="2"),
        obj("src/resized.csv", 10),
        obj("src/multi.bin", 99, etag="aaa-3"),
        obj("src/only_a.csv", 1),
    ]
    b = [
        obj("dst/same.csv", 10, etag="1"),
        obj("dst/changed.csv", 10, etag="3"),
        obj("dst/resized.csv", 11),
        obj("dst/multi.bin", 99, etag="bbb"),
        obj("dst/only_b.csv", 1),
    ]
    r = compare_objects(a, b, prefix_a="src/", prefix_b="dst/")
    assert r.identical == 1 and r.unverifiable == 1
    assert sorted(x.key for x, _ in r.different) == [
        "src/changed.csv",
        "src/resized.csv",
    ]
    assert [o.key for o in r.only_in_a] == ["src/only_a.csv"]
    assert [o.key for o in r.only_in_b] == ["dst/only_b.csv"]
    assert not r.in_sync


def test_summary_findings():
    many_small = [obj(f"p/{i}.json", 200) for i in range(1200)] + [
        obj("p/cold.bin", 2 * GB, 200)
    ]
    s = summarize_objects(
        many_small + [obj("p/ice.csv", 5, storage_class="DEEP_ARCHIVE")],
        "s3://b/p/",
        now=NOW,
    )
    text = " ".join(m for _, m in summary_findings(s))
    assert "under 1 MB" in text and "DEEP_ARCHIVE" in text and "90+ days" in text
    assert (
        "In STANDARD_IA it would cost about $0.02/month less" in text
    )  # 2 GB x ($0.023 - $0.0125)


def test_bucket_findings():
    cfg = BucketConfig(
        name="b",
        versioning="Enabled",
        encryption="AES256",
        public_access_block={"BlockPublicAcls": True, "IgnorePublicAcls": False},
    )
    text = " ".join(m for _, m in bucket_findings(cfg))
    assert (
        "Block Public Access" in text
        and "noncurrent" in text
        and "incomplete multipart" in text
    )
    safe = BucketConfig(
        name="b",
        versioning="Enabled",
        encryption="AES256",
        public_access_block={"A": True, "B": True},
        lifecycle_rules=[
            {
                "Status": "Enabled",
                "NoncurrentVersionExpiration": {"NoncurrentDays": 30},
                "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": 7},
            }
        ],
    )
    assert bucket_findings(safe) == []


def test_bucket_findings_uses_account_block_public_access():
    cfg = BucketConfig(name="b", encryption="AES256")
    assert any("may still apply" in m for _, m in bucket_findings(cfg))
    assert not any(
        "Block Public Access" in m
        for _, m in bucket_findings(cfg, {"A": True, "B": True})
    )
    assert any("this bucket or the account" in m for _, m in bucket_findings(cfg, {}))


PUBLIC_SAMPLES = {
    "Version": "2012-10-17",
    "Statement": [{
        "Sid": "PublicSamples", "Effect": "Allow", "Principal": "*", "Action": "s3:GetObject",
        "Resource": "arn:aws:s3:::acme-ml-data/public-samples/*",
    }],
}


def acme_buckets():
    """
    The docs' four buckets, as the overview reads them: a public, versioned one; one with everything on; one with
    no encryption; one that's only missing Block Public Access. The account's own setting isn't set.
    """
    return [
        BucketConfig(name="acme-ml-data", region="us-east-1", versioning="Enabled", encryption="aws:kms",
                     policy=PUBLIC_SAMPLES, has_policy=True, policy_is_public=True),
        BucketConfig(name="acme-logs", region="us-east-1", versioning="Disabled", encryption="AES256",
                     public_access_block={"BlockPublicAcls": True, "IgnorePublicAcls": True,
                                          "BlockPublicPolicy": True, "RestrictPublicBuckets": True}),
        BucketConfig(name="sagemaker-us-east-1-123456789012", region="us-east-1", versioning="Disabled"),
        BucketConfig(name="acme-eu-exports", region="eu-west-1", versioning="Disabled", encryption="AES256"),
    ]


def overview_warnings(configs, account_block, account="123456789012"):
    """
    How many warnings the overview has today: what bucket_findings and policy_findings say at 'warn'.
    """
    count = 0
    for cfg in configs:
        found = bucket_findings(cfg, account_block) + policy_findings(explain_policy(cfg.policy, account))
        count += sum(level == "warn" for level, _ in found)
    return count


def test_bucket_checks_give_each_cell_a_state_and_a_fix():
    ml, logs, sagemaker, eu = [bucket_checks(cfg, {}, account="123456789012") for cfg in acme_buckets()]

    assert [check.column for check in ml.checks] == list(CHECK_COLUMNS)
    assert [(check.state, check.word) for check in ml.checks] == [
        ("bad", "Public"), ("warn", "Off"), ("ok", "SSE-KMS"), ("warn", "Kept forever"),
    ]
    assert ml.check("Bucket policy").fix == "policy:acme-ml-data"
    assert ml.check("Bucket policy").warnings == 2
    assert "PublicSamples lets anyone on the internet" in ml.check("Bucket policy").reason
    assert ml.check("Block Public Access").fix == "account-block"
    assert (ml.worst, ml.warnings) == ("bad", 4)

    assert logs.worst == "ok" and not logs.problems
    assert logs.check("Block Public Access").word == "On"
    assert logs.check("Bucket policy").word == "No policy"
    assert [check.word for check in sagemaker.problems] == ["Off", "None"]
    assert eu.worst == "warn" and eu.warnings == 1


def test_overview_fixes_group_warnings_by_what_clears_them():
    configs = acme_buckets()
    rows = [bucket_checks(cfg, {}, account="123456789012") for cfg in configs]

    fixes = overview_fixes(rows, account="123456789012")

    assert [fix.key for fix in fixes] == ["policy:acme-ml-data", "account-block", "versions", "encryption"]
    assert [fix.clears for fix in fixes] == [2, 3, 1, 1]
    assert sum(fix.clears for fix in fixes) == overview_warnings(configs, {}) == 7
    public, account, versions, encryption = fixes
    assert public.severity == "bad" and public.call == "policy('acme-ml-data')"
    assert account.buckets == ["acme-ml-data", "sagemaker-us-east-1-123456789012", "acme-eu-exports"]
    assert "--account-id 123456789012" in account.call and "BlockPublicPolicy=true" in account.call
    assert "check first that nothing relies on that" in account.why
    assert versions.call == "versions('s3://acme-ml-data/')"
    assert encryption.call.startswith("aws s3api put-bucket-encryption --bucket sagemaker-us-east-1-123456789012 ")
    assert '"SSEAlgorithm":"AES256"' in encryption.call
    assert render._CALL_RE.search(encryption.call).group(0) == encryption.call


def test_overview_fixes_block_each_bucket_when_the_account_setting_is_unknown():
    rows = [bucket_checks(cfg, None) for cfg in acme_buckets()]

    fixes = {fix.key: fix for fix in overview_fixes(rows)}

    assert "account-block" not in fixes
    assert fixes["bucket-block"].buckets == ["acme-ml-data", "sagemaker-us-east-1-123456789012", "acme-eu-exports"]
    assert "run it for each" in fixes["bucket-block"].why
    assert "aws s3api put-public-access-block --bucket acme-ml-data " in fixes["bucket-block"].call


def test_overview_fixes_name_a_placeholder_when_the_account_id_is_unknown():
    rows = [bucket_checks(cfg, {}) for cfg in acme_buckets()]

    account = next(fix for fix in overview_fixes(rows) if fix.key == "account-block")

    assert "--account-id <account-id>" in account.call


def test_bucket_checks_with_the_account_blocked_have_no_block_fix():
    on = {"BlockPublicAcls": True, "IgnorePublicAcls": True, "BlockPublicPolicy": True, "RestrictPublicBuckets": True}
    rows = [bucket_checks(cfg, on) for cfg in acme_buckets()]

    assert {row.check("Block Public Access").word for row in rows} == {"On (account)"}
    assert all(not fix.key.endswith("block") for fix in overview_fixes(rows))


def test_bucket_checks_say_what_they_could_not_read():
    cfg = BucketConfig(name="locked", versioning="Disabled", errors={
        "encryption": "AccessDenied", "public_access_block": "AccessDenied",
        "policy": "AccessDenied", "policy_document": "AccessDenied",
    })

    row = bucket_checks(cfg, {})

    assert [(check.state, check.word) for check in row.checks] == [
        ("unknown", "?"), ("unknown", "?"), ("unknown", "?"), ("ok", "Not versioned"),
    ]
    assert row.worst == "unknown" and overview_fixes([row]) == []
    assert row.check("Encryption").reason == "Couldn't read encryption (AccessDenied)."


def test_bucket_checks_call_a_broad_policy_too_broad():
    policy = {"Statement": [{
        "Sid": "AllButAudit", "Effect": "Allow", "NotPrincipal": {"AWS": "arn:aws:iam::123456789012:role/audit"},
        "Action": "s3:GetObject", "Resource": "arn:aws:s3:::b/*",
        "Condition": {"StringEquals": {"aws:PrincipalOrgID": "o-abc"}},
    }]}
    cfg = BucketConfig(name="b", encryption="AES256", policy=policy, has_policy=True, policy_is_public=False)

    check = bucket_checks(cfg, {"A": True}).check("Bucket policy")

    assert (check.state, check.word, check.fix) == ("warn", "Too broad", "policy:b")
    assert "NotPrincipal" in check.reason


@pytest.mark.parametrize("account_block", [None, {}, {"BlockPublicAcls": True}])
def test_overview_fixes_clear_exactly_the_warnings_the_findings_give(account_block):
    toggles = itertools.product(
        (None, "AES256"), ("Enabled", "Suspended", "Disabled"), (False, True), (None, {"A": True, "B": True}),
    )
    configs = [
        BucketConfig(name=f"b{i}", encryption=encryption, versioning=versioning, public_access_block=block,
                     policy=PUBLIC_SAMPLES if public else None, has_policy=public, policy_is_public=public)
        for i, (encryption, versioning, public, block) in enumerate(toggles)
    ]
    rows = [bucket_checks(cfg, account_block) for cfg in configs]

    fixes = overview_fixes(rows)

    assert sum(fix.clears for fix in fixes) == overview_warnings(configs, account_block, account=None)
    assert sum(row.warnings for row in rows) == overview_warnings(configs, account_block, account=None)
    assert [fix.severity for fix in fixes] == sorted((fix.severity for fix in fixes), key=["bad", "warn"].index)


def test_overview_verdict_leads_only_when_a_bucket_is_public():
    rows = [bucket_checks(cfg, {}) for cfg in acme_buckets()]

    verdict = overview_verdict(rows)

    assert verdict.headline == "acme-ml-data is open to anyone on the internet"
    assert "PublicSamples" in verdict.detail and verdict.tone == "bad"
    assert overview_verdict(rows[1:]) is None


def test_overview_verdict_names_a_few_public_buckets():
    configs = [
        BucketConfig(name=f"open-{i}", encryption="AES256", policy=PUBLIC_SAMPLES, policy_is_public=True)
        for i in range(5)
    ]

    verdict = overview_verdict([bucket_checks(cfg, {}) for cfg in configs])

    assert verdict.headline == "5 buckets are open to anyone on the internet"
    assert verdict.detail.startswith("open-0, open-1, open-2 and 2 more: ")


def details(key, fmt, size=1000, **facts):
    return FileDetails(key=key, size=size, bucket=BUCKET, format=fmt, facts=facts)


def test_file_details_findings():
    files = [
        details("docs/a.pdf", "pdf", pages=12, text=True),
        details("docs/scan.pdf", "pdf", pages=3, text=False),
        details("docs/locked.pdf", "pdf", pages=4, encrypted=True, locked=True),
        details("docs/old.doc", "oldoffice"),
        details("sales/p0.parquet", "parquet", rows=10, columns=["id", "amount"]),
        details("sales/p1.parquet", "parquet", rows=10, columns=["id", "amount"]),
        details("sales/p2.parquet", "parquet", rows=10, columns=["id", "amount", "discount"]),
        details("img/a.png", "image", width=640, height=480),
        details("img/b.png", "image", width=640, height=480),
        details("img/c.png", "image", width=1024, height=768),
        FileDetails(key="docs/broken.pdf", size=10, bucket=BUCKET, format="pdf", error="pypdf couldn't read it"),
        FileDetails(key="docs/x.pdf", size=10, bucket=BUCKET, format="pdf",
                    error="Counting PDF pages needs `pypdf` (pip install pypdf)"),
        FileDetails(key="cold/c.csv", size=10, bucket=BUCKET, format="csv", skipped="archived",
                    storage_class="GLACIER"),
        FileDetails(key="late/z.csv", size=10, bucket=BUCKET, format="csv", skipped="max_read"),
        FileDetails(key="e.txt", size=0, bucket=BUCKET, format="text", skipped="empty"),
    ]
    wrong = details("docs/report.pdf", "text", starts_with="<!DOCTYPE html>")
    wrong.named = "pdf"
    report = FileDetailsReport(uri=f"s3://{BUCKET}/", files=[*files, wrong], limit=16, truncated=True,
                               max_read=GB, bytes_read=GB, read_capped=True)
    found = file_details_findings(report)
    text = "\n".join(message for _, message in found)
    assert "Stopped at limit=16: only the first 16 files (in key order)" in text
    assert "Stopped reading at max_read=1.0 GB: 1 file wasn't looked into (late/z.csv). Pass max_read='2GB'" in text
    assert ("1 PDF has no text on the first pages, probably scanned: docs/scan.pdf. Its words can't be searched"
            in text and f"document('s3://{BUCKET}/docs/scan.pdf') shows the pages as pictures" in text)
    assert "needs a password to open: docs/locked.pdf" in text and "password='...'" in text
    assert ("1 file isn't what the name says: docs/report.pdf is text, not a PDF (it starts '<!DOCTYPE html>')"
            in text and f"preview('s3://{BUCKET}/docs/report.pdf')" in text)
    assert "1 file wasn't looked into (docs/x.pdf): Counting PDF pages needs `pypdf` (pip install pypdf)." in text
    assert "1 file couldn't be read, or not to the end: docs/broken.pdf (pypdf couldn't read it)" in text
    assert f"aws s3api restore-object --bucket {BUCKET} --key cold/c.csv --restore-request Days=7" in text
    assert "1 Office 97-2003 file (docs/old.doc): its text can't be read here" in text
    assert ("The parquet files in sales/ don't all have the same columns: 1 of 3 differs from the rest "
            "(sales/p2.parquet adds discount)" in text)
    assert ("The 3 pictures come in 2 sizes, from 640 × 480 to 1,024 × 768; the most common is 640 × 480 (2 of them)"
            in text)
    assert "1 empty file (0 bytes): e.txt." in text
    levels = {message.split(":")[0]: level for level, message in found}
    assert levels["1 PDF has no text on the first pages, probably scanned"] == "warn"
    assert levels["1 empty file (0 bytes)"] == "info"
    assert file_details_findings(FileDetailsReport(uri="", files=[details("a.pdf", "pdf", pages=1, text=True)])) == []


def test_file_details_summaries():
    assert details("a.pdf", "pdf", pages=12, text=False, page_size="A4", title="Q3").summary == (
        '12 pages · no text (scanned?) · A4 · "Q3"')
    assert details("a.pdf", "pdf", pages=1, locked=True).summary == "1 page · needs a password"
    assert details("t.csv", "csv", rows=12345, rows_estimate="estimate", columns=["a", "b"]).summary == (
        "≈ 12,000 rows × 2 columns")
    assert details("t.csv.gz", "csv", rows=900, rows_estimate="at least", columns=["a"]).summary == (
        "900+ rows × 1 column")
    assert details("p.png", "image", kind="PNG", width=1920, height=1080).summary == "PNG 1,920 × 1,080"
    assert details("v.mp4", "video", kind="MP4", duration=3723.4, width=1280, height=720).summary == (
        "MP4 video · 1:02:03 · 1,280 × 720")
    assert details("a.wav", "audio", kind="WAV", duration=2, sample_rate=8000, channels=1).summary == (
        "WAV audio · 0:02 · 8 kHz · mono")
    assert details("m.safetensors", "safetensors", tensors=291, parameters=7_241_732_096,
                   dtypes=["BF16"]).summary == "291 tensors · 7.2B parameters · BF16"
    assert details("b.xlsx", "excel", sheets=[{"sheet": "Sales", "rows": 1200, "columns": 11}]).summary == (
        "1 sheet: Sales 1,200 × 11")
    assert FileDetails(key="c.csv", size=1, skipped="archived", storage_class="GLACIER").summary == (
        "not read: in GLACIER, restore it first")
    wrong = details("r.pdf", "text", lines=3)
    wrong.named = "pdf"
    assert wrong.summary == "text, not a PDF · 3 lines"


# --------------------------------------------------------------------------- cost


def test_object_monthly_cost():
    assert object_monthly_cost(GB, "STANDARD") == pytest.approx(0.023)
    assert object_monthly_cost(GB, "STANDARD_IA") == pytest.approx(0.0125)
    assert object_monthly_cost(KB, "STANDARD_IA") == pytest.approx(
        128 * KB * 0.0125 / GB
    )  # billed as 128 KB
    assert object_monthly_cost(0, "GLACIER") == pytest.approx(
        (32 * KB * 0.0036 + 8 * KB * 0.023) / GB
    )
    assert object_monthly_cost(GB, "OUTPOSTS") is None
    assert object_monthly_cost(GB, "STANDARD", {"STANDARD": 0.03}) == pytest.approx(
        0.03
    )


@pytest.mark.parametrize(
    "storage_type, cls",
    [
        ("StandardStorage", "STANDARD"),
        ("StandardIAStorage", "STANDARD_IA"),
        ("StandardIASizeOverhead", "STANDARD_IA"),
        ("OneZoneIAStorage", "ONEZONE_IA"),
        ("GlacierInstantRetrievalStorage", "GLACIER_IR"),
        ("GlacierStorage", "GLACIER"),
        ("GlacierObjectOverhead", "GLACIER"),
        ("GlacierS3ObjectOverhead", "STANDARD"),
        ("DeepArchiveStorage", "DEEP_ARCHIVE"),
        ("DeepArchiveStagingStorage", "STAGING"),
        ("GlacierStagingStorage", "STAGING"),
        ("IntelligentTieringFAStorage", "INTELLIGENT_TIERING"),
        ("IntelligentTieringIAStorage", "STANDARD_IA"),
        ("IntelligentTieringAIAStorage", "GLACIER_IR"),
        ("IntelligentTieringAAStorage", "GLACIER"),
        ("IntelligentTieringDAAStorage", "DEEP_ARCHIVE"),
        ("SomethingNew", None),
    ],
)
def test_storage_type_class(storage_type, cls):
    assert storage_type_class(storage_type) == cls


def test_cloudwatch_cost():
    costs = cloudwatch_cost(
        {
            "StandardStorage": 10 * GB,
            "GlacierStorage": GB,
            "GlacierStagingStorage": GB,
            "SomethingNew": GB,
        }
    )
    assert costs == {
        "StandardStorage": pytest.approx(0.23),
        "GlacierStorage": pytest.approx(0.0036),
        "GlacierStagingStorage": pytest.approx(0.021),
        "SomethingNew": None,
    }


def test_summary_cost_and_small_files_in_ia():
    tiny = [obj(f"p/tiny{i}", KB, storage_class="STANDARD_IA") for i in range(1000)]
    s = summarize_objects(
        [
            obj("p/big.bin", 10 * GB),
            obj("p/ia.bin", GB, storage_class="STANDARD_IA"),
            obj("p/edge.bin", GB, storage_class="OUTPOSTS"),
        ]
        + tiny,
        "s3://b/p/",
        now=NOW,
    )
    ia_cost = (GB + 1000 * 128 * KB) * 0.0125 / GB
    assert s.cost_by_storage_class == {
        "STANDARD": pytest.approx(0.23),
        "STANDARD_IA": pytest.approx(ia_cost),
        "OUTPOSTS": None,
    }
    assert s.monthly_cost == pytest.approx(0.23 + ia_cost)
    assert (
        s.below_minimum["STANDARD_IA"].count,
        s.below_minimum["STANDARD_IA"].size,
    ) == (1000, 1000 * KB)
    level, message = next(f for f in summary_findings(s) if "128 KB" in f[1])
    assert (
        level == "info" and "In STANDARD they would cost" in message
    )  # a fraction of a cent: just a note
    pricey = {"STANDARD": 0.023, "STANDARD_IA": 50.0}
    assert next(f for f in summary_findings(s, pricey) if "128 KB" in f[1])[0] == "warn"


# --------------------------------------------------------------------------- avro

AVRO_SCHEMA = {
    "type": "record",
    "name": "Event",
    "namespace": "acme",
    "fields": [
        {"name": "id", "type": "long"},
        {"name": "name", "type": "string"},
        {"name": "score", "type": ["null", "double"]},
        {"name": "tags", "type": {"type": "array", "items": "string"}},
        {"name": "counts", "type": {"type": "map", "values": "int"}},
        {
            "name": "kind",
            "type": {"type": "enum", "name": "Kind", "symbols": ["A", "B"]},
        },
        {"name": "at", "type": {"type": "long", "logicalType": "timestamp-millis"}},
        {"name": "day", "type": {"type": "int", "logicalType": "date"}},
        {
            "name": "address",
            "type": [
                "null",
                {
                    "type": "record",
                    "name": "Address",
                    "fields": [{"name": "city", "type": "string"}],
                },
            ],
        },
        {"name": "home", "type": ["null", "acme.Address"]},
    ],
}


def avro_bytes(count=500, codec="deflate"):
    records = [
        {
            "id": i,
            "name": f"n{i}",
            "score": None if i % 2 else i / 2,
            "tags": ["x"] * (i % 3),
            "counts": {"a": i, "b": -i},
            "kind": "AB"[i % 2],
            "at": datetime(2024, 1, 1, tzinfo=timezone.utc),
            "day": date(2024, 1, 2),
            "address": None if i % 2 else {"city": "Pune"},
            "home": {"city": "Delhi"} if i % 3 == 0 else None,
        }
        for i in range(count)
    ]
    buffer = io.BytesIO()
    fastavro.writer(
        buffer,
        fastavro.parse_schema(AVRO_SCHEMA),
        records,
        codec=codec,
        sync_interval=2000,
    )
    return buffer.getvalue(), records


@pytest.mark.parametrize("codec", ["null", "deflate", "bzip2", "xz"])
def test_parse_avro_matches_fastavro(codec):
    data, records = avro_bytes(codec=codec)
    schema, got_codec, got, complete = parse_avro(data)
    assert (
        got == list(fastavro.reader(io.BytesIO(data)))
        and got_codec == codec
        and complete
    )
    assert (
        schema["name"].endswith("Event")
        and got[0]["day"] == date(2024, 1, 2)
        and got[0]["address"] == {"city": "Pune"}
    )
    assert parse_avro(data, n=3)[2] == got[:3]
    _, _, part, complete = parse_avro(
        data[: len(data) // 2]
    )  # a cut-off download: whole blocks only
    assert not complete and 0 < len(part) < len(records) and part == got[: len(part)]


def test_parse_avro_rejects_other_files():
    with pytest.raises(ValueError):
        parse_avro(b"PAR1 not avro")


# ---------------------------------------------------------------------- documents


def test_parse_docx():
    doc = parse_docx(io.BytesIO(docx_bytes()))
    assert doc.parts == [
        "Churn study",
        "Data",
        "Rows: 2,000\tok",
        "- direct bullet",
        "- style bullet",
        "inside a content control",
        "plan | churn\npro | 11%",
        "Outline level 3",
    ]
    assert doc.headings == [(0, "Churn study"), (1, "Data"), (3, "Outline level 3")]
    assert doc.tables == [[["plan", "churn"], ["pro", "11%"]]]
    assert (doc.title, doc.author, doc.page_count, doc.kind) == (
        "Churn study",
        "Kirti",
        3,
        "docx",
    )
    assert (
        "removed" not in doc.text and doc.word_count == 21
    )  # "-" and "|" aren't words


def test_parse_docx_refuses_xml_entities():
    evil = zip_bytes(
        {
            "word/document.xml": '<!DOCTYPE x [<!ENTITY a "aaaa">]><w:document '
            + W_NS
            + ">&a;</w:document>"
        }
    )
    with pytest.raises(ValueError, match="DTD"):
        parse_docx(io.BytesIO(evil))
    with pytest.raises(ValueError, match="missing"):
        parse_docx(io.BytesIO(zip_bytes({"a.txt": "not word"})))
    with pytest.raises(ValueError, match="isn't valid XML"):
        parse_docx(io.BytesIO(docx_bytes(para("<unclosed>"))))


def test_parse_pptx():
    deck = pptx_bytes(DECK, order=[2, 3, 1])  # the deck shows slide files in this order
    doc = parse_pptx(io.BytesIO(deck))
    assert doc.slide_titles == [
        "Q3 review",
        "Highlights",
        "Numbers",
    ] and doc.numbers == [1, 2, 3]
    assert doc.parts == [
        "Q3 review\nML platform team",
        "Highlights\nChurn down 3 points\nStorage cost -40%",
        "Numbers\nmetric | value\nAUC | 0.91",
    ]
    assert doc.notes == [
        "",
        "Mention the lifecycle rule.",
        "",
    ]  # the slide-number placeholder is left out
    assert doc.tables == [[["metric", "value"], ["AUC", "0.91"]]] and (
        doc.title,
        doc.page_count,
    ) == ("Q3 review", 3)
    assert parse_pptx(io.BytesIO(deck), slides=[3]).parts == [
        "Numbers\nmetric | value\nAUC | 0.91"
    ]
    with pytest.raises(ValueError, match="Slide 9"):
        parse_pptx(io.BytesIO(deck), slides=[9])


def test_parse_pdf():
    data = pdf_bytes("First page", "", "Third page", title="Handbook")
    doc = parse_pdf(io.BytesIO(data))
    assert doc.parts == ["First page", "", "Third page"] and doc.numbers == [1, 2, 3]
    assert (doc.page_count, doc.title, doc.author, doc.kind) == (
        3,
        "Handbook",
        "Kirti",
        "pdf",
    )
    assert parse_pdf(io.BytesIO(data), pages=[3]).parts == ["Third page"]
    with pytest.raises(ValueError, match="Page 4"):
        parse_pdf(io.BytesIO(data), pages=[4])
    with pytest.raises(ValueError, match="pypdf couldn't read"):
        parse_pdf(io.BytesIO(b"%PDF-1.4 not really"))


def test_parse_pdf_with_a_password():
    writer = pypdf.PdfWriter(clone_from=io.BytesIO(pdf_bytes("Secret page")))
    writer.encrypt(user_password="letmein", owner_password="owner", algorithm="RC4-128")
    buffer = io.BytesIO()
    writer.write(buffer)
    with pytest.raises(ValueError, match="password"):
        parse_pdf(io.BytesIO(buffer.getvalue()))
    assert parse_pdf(io.BytesIO(buffer.getvalue()), password="letmein").parts == [
        "Secret page"
    ]


def test_parse_pdf_keeps_its_layout():
    data = layout_pdf(*REPORT_PAGES)
    doc = parse_pdf(io.BytesIO(data), layout=True)
    assert doc.parts == parse_pdf(io.BytesIO(data)).parts and parse_pdf(io.BytesIO(data)).layout == []
    assert [(page.number, page.width, page.height) for page in doc.layout] == [(1, 612, 792), (2, 612, 792), (3, 612, 792)]
    assert doc.layout[0].lines[:3] == [
        PdfLine("ACME - internal", 72, 52, 8),
        PdfLine("Quarterly report", 72, 92, 20, bold=True),  # from the top of the page, in points
        PdfLine("Revenue grew in every region this quarter, led by the storage busi-", 72, 132, 11),
    ]
    assert [line.text for line in doc.layout[0].lines[4:]] == [
        "• Storage grew 12%.", "1. Hire forty engineers.", "Region Growth", "1"]  # the number drawn before its item
    assert doc.layout[2].lines == []
    assert pdf_flow(doc) == [
        ("page", 1), ("h1", "Quarterly report"),
        ("p", "Revenue grew in every region this quarter, led by the storage business, where customers signed longer "
              "contracts."),
        ("li", "Storage grew 12%."), ("li", "1. Hire forty engineers."), ("p", "Region Growth"),
        ("page", 2), ("p", "Costs rose more slowly."),
        ("page", 3), ("missing", "No text on this page (probably a scan), so only its picture shows what's on it"),
    ]
    assert pdf_furniture(doc) == ["ACME - internal", "page numbers"]
    pages = [1]
    parse_pdf(io.BytesIO(data), layout=True, progress=lambda done, total: pages.append((done, total)))
    assert pages == [1, (1, 3), (2, 3), (3, 3)]


def test_pdf_flow():
    line = PdfLine
    first = PdfPage(1, 612, 792, [
        line("ACME data platform - internal", 72, 40, 8),  # running header: left out
        line("Data retention policy", 72, 100, 20, bold=True),
        line("Raw events are kept for 13 months, then deleted, so that the platform's infor-", 72, 140, 11),
        line("mation stays small. Curated tables are kept while a model or report uses them.", 72, 154, 11),
        line("Checkpoint ﬁles move to cheaper storage after 30 days.", 72, 168, 11),
        line("Exceptions", 72, 200, 14, bold=True),
        line("• Data under legal hold is kept until the hold is lifted by the legal team, who", 72, 230, 11),
        line("decide case by case.", 84, 244, 11),  # under the bullet's text: the same item
        line("• Ask before deleting anything in archive/.", 72, 258, 11),
        line("1. Write to the data platform team.", 72, 272, 11),
        line("Owner", 72, 300, 11, bold=True),  # a short bold line: a heading, under the sized ones
        line("Team Contact", 72, 320, 11),  # short lines keep their line breaks
        line("Data platform data@acme.example", 72, 334, 11),
        line("1", 300, 760, 9),  # page number: left out
    ])
    second = PdfPage(2, 612, 792, [line("ACME data platform - internal", 72, 40, 8),
                                   line("This policy is reviewed every year.", 72, 100, 11), line("2", 300, 760, 9)])
    assert pdf_flow([first, second, PdfPage(3, 612, 792)]) == [
        ("page", 1),
        ("title", "Data retention policy"),  # the one biggest heading, on page 1
        ("p", "Raw events are kept for 13 months, then deleted, so that the platform's information stays small. "
              "Curated tables are kept while a model or report uses them. Checkpoint files move to cheaper storage "
              "after 30 days."),
        ("h1", "Exceptions"),
        ("li", "Data under legal hold is kept until the hold is lifted by the legal team, who decide case by case."),
        ("li", "Ask before deleting anything in archive/."),
        ("li", "1. Write to the data platform team."),
        ("h2", "Owner"),
        ("p", "Team Contact\nData platform data@acme.example"),
        ("page", 2), ("p", "This policy is reviewed every year."),
        ("page", 3), ("missing", "No text on this page (probably a scan), so only its picture shows what's on it"),
    ]
    assert pdf_furniture([first, second]) == ["ACME data platform - internal", "page numbers"]
    assert pdf_furniture([first]) == ["page numbers"]  # one page: nothing repeats
    columns = PdfPage(1, 612, 792, [
        line("Revenue grew in every region this quarter, led by the storage business, where", 72, 100, 11),
        line("new customers signed longer contracts than last year, so costs grew slower than", 72, 114, 11),
        line("revenue. The board approved a buyback.", 320, 100, 11),  # the next column, back at the top
        line("Hiring stays flat.", 320, 128, 11),  # a blank line's gap: a new paragraph
    ])
    assert pdf_flow([columns]) == [
        ("page", 1),
        ("p", "Revenue grew in every region this quarter, led by the storage business, where new customers signed "
              "longer contracts than last year, so costs grew slower than revenue. The board approved a buyback."),
        ("p", "Hiring stays flat."),
    ]


def test_pdf_flow_from_text_alone():
    doc = Document("s3://b/a.pdf", "pdf", parts=[
        "Revenue grew in every region this quarter, led by the storage business, where new\n"
        "customers signed longer contracts than last year.\nThe board approved a buyback.", ""], numbers=[4, 5])
    assert pdf_flow(doc) == [
        ("page", 4),
        ("p", "Revenue grew in every region this quarter, led by the storage business, where new customers signed "
              "longer contracts than last year."),
        ("p", "The board approved a buyback."),
        ("page", 5), ("missing", "No text on this page (probably a scan), so only its picture shows what's on it"),
    ]
    assert pdf_furniture(doc) == []


def test_parse_docx_roles_and_pictures():
    assert parse_docx(io.BytesIO(docx_bytes())).roles == ["title", "h1", "p", "li", "li", "p", "table", "h3"]
    data = docx_bytes(PICTURE_BODY, media=PICTURE_MEDIA)
    assert parse_docx(io.BytesIO(data)).pictures == []  # only loaded when asked for
    doc = parse_docx(io.BytesIO(data), pictures=True)
    assert doc.parts == ["Report", "After the chart", "a | b"] and doc.roles == ["title", "p", "table"]
    assert [(pic.label, pic.mime, pic.part, pic.alt) for pic in doc.pictures] == [
        ("chart.png", "image/png", 1, "Churn by plan"),  # saved twice (with its old-Word fallback), listed once
        ("diagram.emf", "", 2, ""),  # browsers can't show EMF
        ("logo.png", "image/png", 3, "Old logo"),  # an old VML picture, in a table cell: after the table
    ]
    assert doc.pictures[0].data == PNG


def test_render_pdf_pages():
    data = pdf_bytes("Hello", "", "Third")
    pages = render_pdf_pages(io.BytesIO(data))
    assert [(pic.label, pic.page, pic.mime) for pic in pages] == [
        ("Page 1", 1, "image/png"), ("Page 2", 2, "image/png"), ("Page 3", 3, "image/png")]
    first, blank = (Image.open(io.BytesIO(pic.data)).convert("L") for pic in pages[:2])
    assert first.size == (1000, 1000)  # a 200 pt square page, 1,000 pixels across
    assert first.getextrema()[0] < 100 and blank.getextrema() == (255, 255)  # ink only where the text is
    assert [pic.page for pic in render_pdf_pages(data, [3])] == [3]
    assert len(render_pdf_pages(data, max_pages=2)) == 2
    assert Image.open(io.BytesIO(render_pdf_pages(data, [1], width=300)[0].data)).size == (300, 300)
    with pytest.raises(ValueError, match="Page 4 doesn't exist"):
        render_pdf_pages(data, [4])
    with pytest.raises(ValueError, match="couldn't open"):
        render_pdf_pages(b"%PDF-1.4 not really")
    writer = pypdf.PdfWriter(clone_from=io.BytesIO(data))
    writer.encrypt(user_password="letmein", owner_password="owner", algorithm="RC4-128")
    locked = io.BytesIO()
    writer.write(locked)
    with pytest.raises(ValueError, match="password"):
        render_pdf_pages(locked.getvalue())
    assert len(render_pdf_pages(locked.getvalue(), password="letmein")) == 3


def test_render_pdf_pages_says_what_to_install(monkeypatch):
    monkeypatch.setitem(sys.modules, "pypdfium2", None)
    with pytest.raises(ImportError, match=r"pip install pypdfium2\)"):
        render_pdf_pages(pdf_bytes("Hello"))
    monkeypatch.undo()
    monkeypatch.setitem(sys.modules, "PIL.Image", None)
    with pytest.raises(ImportError, match=r"needs `pillow` \(pip install pillow\)"):
        render_pdf_pages(pdf_bytes("Hello"))


def test_picture_shows_itself_in_a_notebook():
    picture = Picture(PNG, "image/png", "chart.png")
    bundle = picture._repr_mimebundle_()
    assert bundle["image/png"] == base64.b64encode(PNG).decode() and "chart.png" in bundle["text/plain"]
    assert "data=" not in repr(picture)  # the bytes stay out of the repr
    assert list(Picture(EMF, "", "a.emf")._repr_mimebundle_()) == ["text/plain"]


def test_web_picture(monkeypatch):
    small = Picture(PNG, "image/png", "chart.png")
    assert _web_picture(small) == (small, "")
    noise = np.random.default_rng(0).integers(0, 256, (1700, 2000, 3), dtype=np.uint8)
    big = Picture(image_bytes(Image.fromarray(noise), "PNG"), "image/png", "photo.png", part=4, alt="A photo")
    shrunk, why = _web_picture(big)
    assert shrunk is not None and why == "" and len(shrunk.data) < len(big.data)
    assert max(Image.open(io.BytesIO(shrunk.data)).size) == 1600 and (shrunk.part, shrunk.alt) == (4, "A photo")
    tiff = Picture(image_bytes(Image.new("L", (50, 40), 128), "TIFF"), "", "scan.tiff")
    converted, _ = _web_picture(tiff)
    assert converted is not None and converted.mime == "image/png" and converted.data.startswith(b"\x89PNG")
    assert _web_picture(Picture(EMF, "", "diagram.emf")) == (None, "EMF format, which browsers can't show")
    monkeypatch.setitem(sys.modules, "PIL.Image", None)
    assert "pip install pillow" in _web_picture(tiff)[1]
    assert _web_picture(small) == (small, "")  # small pictures a browser can show need nothing


def test_flow_items():
    items, cut, capped = _flow_items(parse_docx(io.BytesIO(docx_bytes())))
    assert items[:4] == [("title", "Churn study"), ("h1", "Data"), ("p", "Rows: 2,000\tok"), ("li", "direct bullet")]
    assert ("table", [["plan", "churn"], ["pro", "11%"]]) in items and not cut and not capped
    doc = parse_docx(io.BytesIO(docx_bytes(PICTURE_BODY, media=PICTURE_MEDIA)), pictures=True)
    items, cut, capped = _flow_items(doc)
    assert [role for role, _ in items] == ["title", "picture", "p", "missing", "table", "picture"]
    assert items[3][1].startswith("Picture diagram.emf, 108 B: ") and items[3][1].endswith("EMF format, which browsers can't show")
    items, cut, capped = _flow_items(doc, max_parts=1, max_pictures=0)
    assert [role for role, _ in items] == ["title", "missing"] and "not shown here" in items[1][1]
    assert cut and capped == 1
    assert _flow_items(doc, max_chars=3)[0][0] == ("title", "Rep")


def test_pages_and_flow_render_as_html():
    page = Picture(PNG, "image/png", "Page 1", page=1)
    flow = [("title", "<script>alert(1)</script>"), ("li", "one"), ("li", "two"), ("p", "text"),
            ("table", [["h1", "h2"], ["a", "b"]]), ("picture", page), ("missing", "Picture a.emf: EMF format")]
    html = _render_html([_Pages([page, page], "Pages 1–2"), _Flow(flow), _Pages([page])], 50)
    assert html.count('src="data:image/png;base64,') == 4 and "<figcaption>Page 1</figcaption>" in html
    # a page fills the screen when clicked (CSS only), keeping its place in the report meanwhile, with ‹ › to the
    # pages before and after it, across the report's _Pages blocks
    group = re.search(r'name="(z[0-9a-f]{10})"', html).group(1)
    assert html.count(f'<input type="radio" class="zr" name="{group}"') == 4  # "none", then one per page
    assert html.count('<div class="zw" style="aspect-ratio:40/30">') == 3 and ".zr:checked+.zp{position:fixed" in html
    assert f'<label class="zo" for="{group}-2" title="Click to see it full size">' in html
    assert f'<label class="zn zprev" for="{group}-1"' in html and f'<label class="zn znext" for="{group}-3"' in html
    assert f'for="{group}-0"' in html and f'for="{group}-4"' not in html  # no › after the last page
    assert '<span class="zh">Page 1 · 3 of 3 · click the page or ✕ to go back</span>' in html
    other = _render_html([_Pages([page])], 50)
    assert group not in other and "zprev" not in other.split("</style>")[1] and " of " not in other.split("</style>")[1]
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html and "<script>" not in html
    assert "<ul><li>one</li><li>two</li></ul>" in html and '<div class="dh d0">' in html
    assert "<h1" not in html and "<th>h1</th>" in html and 'class="pm"' in html
    text = render._render_text([_Pages([page]), _Flow(flow)], 50)
    assert "[Page 1: a picture" in text and "# <script>" in text and "- one\n- two" in text
    assert "h1 | h2\na | b" in text and "[Picture Page 1, " in text and "[Picture a.emf: EMF format]" in text


# ---------------------------------------------------------------------- lifecycle


def lifecycle_objects():
    return [
        obj("logs/new.log", MB, days_old=5),
        obj("logs/month.log", MB, days_old=45),
        obj("logs/old.log", MB, days_old=400),
        obj("logs/tiny.log", KB, days_old=400),
        obj("logs/ia.log", MB, days_old=45, storage_class="STANDARD_IA"),
        obj("logs/deep.log", MB, days_old=400, storage_class="DEEP_ARCHIVE"),
        obj("logs/", 0),  # folder marker
    ]


def test_simulate_lifecycle_moves():
    impact = simulate_lifecycle_objects(
        lifecycle_objects(), "s3://b/logs/", move_after=30, to="standard_ia", now=NOW
    )
    assert impact.scanned.count == 6 and impact.transitions == [(30, "STANDARD_IA")]
    assert (
        impact.moves["STANDARD_IA"].count == 2
    )  # month + old; ia.log is there already, deep.log is colder
    assert (
        impact.too_small.count == 1
    )  # tiny.log: lifecycle doesn't move objects under 128 KB
    assert impact.expired.count == 0 and impact.early_removals.count == 0
    assert impact.monthly_savings == pytest.approx(2 * MB * (0.023 - 0.0125) / GB)
    assert impact.one_time_cost == pytest.approx(
        2 * 0.01 / 1000
    )  # two transition requests
    assert impact.describe() == "move to STANDARD_IA after 30 days"
    assert impact.rule() == {
        "ID": "logs-lifecycle",
        "Status": "Enabled",
        "Filter": {"Prefix": "logs/"},
        "Transitions": [{"Days": 30, "StorageClass": "STANDARD_IA"}],
    }


def test_simulate_lifecycle_steps_and_expiry():
    impact = simulate_lifecycle_objects(
        lifecycle_objects(),
        "s3://b/logs/",
        move_after={30: "STANDARD_IA", 180: "GLACIER"},
        delete_after=365,
        now=NOW,
    )
    assert impact.expired.count == 3  # old, tiny and deep: every size expires
    assert {cls: st.count for cls, st in impact.moves.items()} == {"STANDARD_IA": 1}
    assert impact.early_removals.count == 0  # deep.log is past DEEP_ARCHIVE's 180 days
    assert impact.cost_after < impact.cost_before
    assert (
        impact.rule()["Expiration"] == {"Days": 365}
        and len(impact.rule()["Transitions"]) == 2
    )


def test_simulate_lifecycle_follows_the_s3_waterfall():
    objects = [
        obj("ia.bin", MB, days_old=100, storage_class="STANDARD_IA"),
        obj("it.bin", MB, days_old=100, storage_class="INTELLIGENT_TIERING"),
    ]
    impact = simulate_lifecycle_objects(
        objects, move_after=0, to="INTELLIGENT_TIERING", now=NOW
    )
    assert (
        impact.moves["INTELLIGENT_TIERING"].count == 1
    )  # IA -> Intelligent-Tiering is allowed
    assert (
        simulate_lifecycle_objects(
            objects, move_after=30, to="STANDARD_IA", now=NOW
        ).moves
        == {}
    )


def test_simulate_lifecycle_bills_early_removal():
    impact = simulate_lifecycle_objects(
        [obj("x", GB, days_old=10, storage_class="GLACIER")],
        "s3://b/",
        move_after=0,
        to="DEEP_ARCHIVE",
        now=NOW,
    )
    assert impact.early_removals.count == 1  # GLACIER keeps objects for 90 days
    assert impact.one_time_cost == pytest.approx(
        monthly(GB, "GLACIER") * 80 / 30 + 0.05 / 1000
    )


@pytest.mark.parametrize(
    "kwargs",
    [
        {},
        {"move_after": 30},
        {"to": "GLACIER"},
        {"move_after": 10, "to": "STANDARD_IA"},  # IA needs 30 days
        {"move_after": 30, "to": "STANDARD"},
        {"move_after": {30: "GLACIER", 60: "STANDARD_IA"}},  # has to get colder
        {"move_after": {30: "STANDARD_IA", 40: "GLACIER"}},  # 30 days in IA first
        {
            "move_after": {0: "INTELLIGENT_TIERING", 30: "STANDARD_IA"}
        },  # S3 can't move Intelligent-Tiering to IA
        {"move_after": {30: "GLACIER"}, "to": "GLACIER"},
        {
            "move_after": 30,
            "to": "GLACIER",
            "delete_after": 30,
        },  # delete after the last move
    ],
)
def test_simulate_lifecycle_rejects_rules_s3_would(kwargs):
    with pytest.raises(ValueError):
        simulate_lifecycle_objects([], **kwargs)


# ------------------------------------------------------------------------- policy

POLICY = {
    "Version": "2012-10-17",
    "Statement": [
        {
            "Sid": "PublicRead",
            "Effect": "Allow",
            "Principal": "*",
            "Action": "s3:GetObject",
            "Resource": "arn:aws:s3:::b/public/*",
        },
        {
            "Sid": "Partner",
            "Effect": "Allow",
            "Principal": {
                "AWS": [
                    "arn:aws:iam::999988887777:role/service-role/Loader",
                    "arn:aws:iam::123456789012:root",
                ]
            },
            "Action": ["s3:PutObject", "s3:ListBucket"],
            "Resource": ["arn:aws:s3:::b", "arn:aws:s3:::b/*"],
        },
        {
            "Sid": "VpcOnly",
            "Effect": "Allow",
            "Principal": "*",
            "Action": "s3:*",
            "Resource": "arn:aws:s3:::b/*",
            "Condition": {"StringEquals": {"aws:SourceVpce": "vpce-123"}},
        },
        {
            "Sid": "HttpsOnly",
            "Effect": "Deny",
            "Principal": {"AWS": "*"},
            "Action": "s3:*",
            "Resource": "arn:aws:s3:::b/*",
            "Condition": {"Bool": {"aws:SecureTransport": "false"}},
        },
    ],
}


def policy_for(bucket):
    return json.loads(
        json.dumps(POLICY).replace("arn:aws:s3:::b", f"arn:aws:s3:::{bucket}")
    )


def test_explain_policy():
    public, partner, vpc, https = explain_policy(
        json.dumps(POLICY), own_account="123456789012"
    )
    assert (
        public.public
        and public.who == ["anyone (public)"]
        and public.actions == ["read files"]
    )
    assert public.resources == ["s3://b/public/*"] and not public.writes
    assert partner.who == ["role Loader (account 999988887777)", "account 123456789012"]
    assert (
        partner.other_accounts == ["999988887777"]
        and partner.writes
        and not partner.anyone
    )
    assert partner.actions == ["upload / overwrite files", "list files"]
    assert partner.resources == ["bucket b", "all files in b"]
    assert (
        vpc.anyone
        and vpc.restricted
        and not vpc.public
        and vpc.conditions == ["VPC endpoint = vpce-123"]
    )
    assert https.effect == "Deny" and https.conditions == ["not over HTTPS"]
    assert explain_policy(None) == []


def test_policy_findings():
    text = " ".join(
        m
        for _, m in policy_findings(explain_policy(POLICY, own_account="123456789012"))
    )
    assert "lets anyone on the internet: read files" in text
    assert "999988887777" in text and "only when: VPC endpoint = vpce-123" in text
    assert "plain HTTP" not in text  # the Deny on aws:SecureTransport covers it
    assert any(
        "plain HTTP" in m
        for _, m in policy_findings(
            explain_policy({"Statement": [POLICY["Statement"][1]]})
        )
    )
    [everyone] = explain_policy(
        {
            "Statement": [
                {
                    "Effect": "Allow",
                    "NotPrincipal": {"AWS": "arn:aws:iam::1:user/bob"},
                    "Action": "s3:GetObject",
                    "Resource": "*",
                }
            ]
        }
    )
    assert everyone.who == ["everyone except user bob (account 1)"] and everyone.public
    assert any("NotPrincipal" in m for _, m in policy_findings([everyone]))


SHARED_POLICY = {
    "Statement": [
        {
            "Effect": "Allow",
            "Principal": {"AWS": [
                "arn:aws:iam::123456789012:role/loader",
                "arn:aws:iam::999988887777:role/service-role/partner-etl",
                "arn:aws:iam::123456789012:role/reader",
                "arn:aws:iam::999988887777:root",
            ]},
            "Action": ["s3:GetObject", "s3:Get*", "s3:List*", "s3:PutObject", "s3:PutObjectAcl"],
            "Resource": ["arn:aws:s3:::b", "arn:aws:s3:::b/*", "arn:aws:s3:::b/raw/*", "arn:aws:s3:::b/curated/*"],
        },
        {
            "Sid": "Auditor",
            "Effect": "Allow",
            "Principal": {"AWS": "arn:aws:iam::555566667777:role/auditor"},
            "Action": "s3:GetObject",
            "Resource": "arn:aws:s3:::b/reports/*",
            "Condition": {"StringEquals": {"aws:SourceVpce": "vpce-1"}},
        },
        POLICY["Statement"][3],
    ]
}


def test_action_kinds_sort_wildcards_by_what_they_match():
    assert action_kinds("s3:GetObject") == {"Read"}
    assert action_kinds("s3:Put*") == {"Write", "Permissions", "Tags", "Settings"}
    assert action_kinds("s3:*") == action_kinds("*")
    assert action_kinds("kms:Decrypt") == {"Other"}


def test_summarize_statements_says_each_one_in_a_sentence():
    shared, auditor, https = summarize_statements(
        explain_policy(SHARED_POLICY, "123456789012"), "123456789012"
    )
    assert shared.sentence == (
        "3 roles and 1 whole account in 2 accounts can read, list and write files and change permissions "
        "(ACLs, the policy) in all of b."
    )
    own, other = shared.groups
    assert (own.label, own.names, own.counted) == ("this account", ["loader", "reader"], "2 roles")
    assert (other.label, other.names, other.tone) == ("another account", ["partner-etl", "the whole account"], "warn")
    assert shared.reads == ["all read actions", "all list actions"]
    assert shared.changes == ["upload / overwrite files", "change file ACLs"]
    assert shared.covered_actions == ["read files"]
    assert shared.where == ["bucket b", "all files in b"]
    assert shared.covered_resources == ["s3://b/raw/*", "s3://b/curated/*"]
    assert shared.tone == "warn"
    assert auditor.sentence == (
        "1 role in account 555566667777 can read files in s3://b/reports/*, only when VPC endpoint = vpce-1."
    )
    assert https.sentence == "No one can do anything in all of b when not over HTTPS."
    [public] = summarize_statements(explain_policy({"Statement": [POLICY["Statement"][0]]}))
    assert public.sentence == "Anyone on the internet can read files in s3://b/public/*."
    assert public.tone == "bad" and public.groups[0].tone == "bad"


def test_access_grid_merges_every_statement_by_principal():
    grid = access_grid(explain_policy(SHARED_POLICY, "123456789012"), "123456789012")
    assert grid.columns == ["Read", "List", "Write", "Delete", "Permissions", "Tags", "Settings"]
    rows = {row.name: row for row in grid.rows}
    assert [row.name for row in grid.rows] == ["loader", "reader", "auditor", "the whole account", "partner-etl"]
    assert rows["loader"].cells == ["allow", "allow", "allow", "", "allow", "", ""]
    assert rows["auditor"].cells == ["if", "", "", "", "", "", ""] and rows["auditor"].sids == ["Auditor"]
    assert rows["partner-etl"].tone == "warn" and rows["loader"].tone == ""
    assert rows["loader"].where == ["bucket b", "all files in b"]
    assert grid.notes == ["Statement HttpsOnly: No one can do anything in all of b when not over HTTPS."]
    denied = access_grid(explain_policy({"Statement": [
        SHARED_POLICY["Statement"][1],
        {"Effect": "Deny", "Principal": "*", "Action": "s3:GetObject", "Resource": "arn:aws:s3:::b/*"},
    ]}))
    assert denied.rows[0].cells[0] == "deny"


def test_covered_findings_name_what_changes_nothing():
    summaries = summarize_statements(explain_policy(SHARED_POLICY))
    [(level, message)] = covered_findings(summaries)
    assert level == "info"
    assert message.startswith("Statement #1 lists 3 entries that change nothing: another of its entries")
    assert "s3://b/raw/*" in message


def test_parse_notifications():
    etl, queue, bus = parse_notifications({
        "LambdaFunctionConfigurations": [{
            "Id": "etl", "LambdaFunctionArn": "arn:aws:lambda:us-east-1:123456789012:function:orders-etl:prod",
            "Events": ["s3:ObjectCreated:Put"],
            "Filter": {"Key": {"FilterRules": [{"Name": "Prefix", "Value": "incoming/"},
                                               {"Name": "suffix", "Value": ".csv"}]}}}],
        "QueueConfigurations": [{"QueueArn": "arn:aws:sqs:eu-west-1:123456789012:audit",
                                 "Events": ["s3:ObjectCreated:*", "s3:ObjectRemoved:*"]}],
        "EventBridgeConfiguration": {},
    })
    assert (etl.target, etl.name, etl.region, etl.prefix, etl.suffix) == (
        "Lambda function", "orders-etl", "us-east-1", "incoming/", ".csv")
    assert etl.describe() == "PUT uploads under 'incoming/' ending in '.csv' -> Lambda function orders-etl"
    assert etl.matches("incoming/a.csv") and not etl.matches("incoming/a.CSV") and not etl.matches("in/a.csv")
    assert etl.on_created() and etl.on_created(multipart=False) and not etl.on_created(multipart=True)
    assert (queue.name, queue.region) == ("audit", "eu-west-1") and queue.on_created(multipart=True)
    assert queue.describe() == "new objects and deletions -> SQS queue audit"
    assert bus.target == "EventBridge" and bus.on_created() and bus.arn is None
    assert "every event -> EventBridge" in bus.describe()
    assert parse_notifications(None) == [] and parse_notifications({"ResponseMetadata": {}}) == []


def test_objects_to_df():
    df = objects_to_df(sample_objects()[:2])
    assert list(df["key"]) == ["p/a/1.csv", "p/a/2.csv"] and "extension" in df.columns


# ------------------------------------------------------------------- AWS (moto)


@pytest.fixture
def aws():
    with mock_aws():
        yield boto3.client("s3", region_name="us-east-1")


@pytest.fixture
def bucket(aws):
    aws.create_bucket(Bucket=BUCKET)

    def put(key, body, **kwargs):
        aws.put_object(Bucket=BUCKET, Key=key, Body=body, **kwargs)

    parquet = io.BytesIO()
    pq.write_table(
        pa.table({"id": list(range(100)), "value": [i * 1.5 for i in range(100)]}),
        parquet,
        row_group_size=10,
    )
    put("raw/", b"")  # console-style folder marker
    put(
        "raw/2024/01/events.csv",
        CSV,
        Metadata={"source": "crm"},
        Tagging="team=ml",
        ContentType="text/csv",
    )
    put("raw/2024/01/events-copy.csv", CSV)
    put("raw/2024/02/events.csv.gz", gzip.compress(CSV))
    put("raw/2024/02/empty.txt", b"")
    put("curated/table/part-0.parquet", parquet.getvalue())
    put(
        "curated/records.jsonl", b'{"a": 1, "b": {"c": 2}}\n\n{"a": 2, "b": {"c": 3}}\n'
    )
    put("curated/list.json", json.dumps([{"x": 1}, {"x": 2}]).encode())
    put(
        "curated/config.json",
        json.dumps({"name": "cfg", "nested": {"k": [1, 2]}}).encode(),
    )
    put("curated/lines.json", b'{"a": 1}\n{"a": 2}\n')
    put("docs/readme.md", ("# Title\n" + "line\n" * 50).encode())
    put("docs/blob.bin", bytes(range(256)) * 4)
    put("archive/old.csv", CSV, StorageClass="GLACIER")
    put("big/file.bin", b"x" * (2 * MB))
    return BUCKET


def test_notifications(bucket):
    s3 = S3Analyzer()
    assert s3.notifications(bucket) == []
    arn = "arn:aws:lambda:us-east-1:123456789012:function:loader"
    boto3.client("s3", region_name="us-east-1").put_bucket_notification_configuration(
        Bucket=bucket, NotificationConfiguration={"LambdaFunctionConfigurations": [
            {"LambdaFunctionArn": arn, "Events": ["s3:ObjectCreated:*"],
             "Filter": {"Key": {"FilterRules": [{"Name": "prefix", "Value": "raw/"}]}}}]})
    [loader] = s3.notifications(f"s3://{bucket}/raw/")
    assert loader.arn == arn and loader.prefix == "raw/" and loader.suffix == ""
    assert loader.describe() == "new objects under 'raw/' -> Lambda function loader"


@pytest.fixture
def core(bucket):
    return S3Analyzer(region="us-east-1")


def test_list_buckets_and_region(core, aws):
    aws.create_bucket(
        Bucket="eu-bucket",
        CreateBucketConfiguration={"LocationConstraint": "eu-west-1"},
    )
    regions = {b.name: b.region for b in core.list_buckets()}
    assert regions == {BUCKET: "us-east-1", "eu-bucket": "eu-west-1"}
    assert core.bucket_region("s3://eu-bucket/some/key") == "eu-west-1"


def test_ls(core):
    root = core.ls(f"s3://{BUCKET}/")
    assert (
        root.folders == ["archive/", "big/", "curated/", "docs/", "raw/"]
        and root.objects == []
    )
    raw = core.ls(f"s3://{BUCKET}/raw")  # no trailing slash -> follows into the folder
    assert (
        raw.uri == f"s3://{BUCKET}/raw/"
        and raw.folders == ["raw/2024/"]
        and raw.objects == []
    )
    docs = core.ls(f"{BUCKET}/docs/", limit=1)
    assert len(docs.objects) == 1 and docs.truncated


def test_summarize(core):
    s = core.summarize(f"s3://{BUCKET}/", top_n=3)
    assert s.object_count == 13 and s.folder_markers == 1 and s.empty_count == 1
    assert set(s.by_folder) == {"raw/", "curated/", "docs/", "archive/", "big/"}
    assert list(s.by_folder)[0] == "big/"
    assert s.by_storage_class["GLACIER"].count == 1
    assert s.largest[0].key == "big/file.bin"
    assert not s.truncated
    partial = core.summarize(f"s3://{BUCKET}/", limit=3)
    assert partial.truncated and partial.object_count == 3


def test_folder_tree(core):
    tree = core.folder_tree(f"s3://{BUCKET}/raw/", depth=2)
    assert list(tree.folders) == ["2024/", "2024/01/", "2024/02/"]
    assert tree.folders["2024/"].count == 4


def test_find(core):
    uri = f"s3://{BUCKET}/"
    assert sorted(o.key for o in core.find(uri, pattern="*.csv")) == [
        "archive/old.csv",
        "raw/2024/01/events-copy.csv",
        "raw/2024/01/events.csv",
    ]
    assert len(core.find(uri, extensions="csv")) == 4
    assert [o.key for o in core.find(uri, min_size="1MB")] == ["big/file.bin"]
    assert [o.key for o in core.find(uri, storage_classes="GLACIER")] == [
        "archive/old.csv"
    ]
    assert len(core.find(uri, modified_after="1h")) == 13
    assert core.find(uri, modified_before="1h") == []
    assert len(core.find(uri, regex=r"^raw/2024/0[12]/")) == 4
    assert len(core.find(uri, limit=2)) == 2


def test_largest_newest_oldest(core):
    uri = f"s3://{BUCKET}/"
    assert core.largest(uri, 1)[0].key == "big/file.bin"
    assert len(core.newest(uri, 5)) == 5 and len(core.oldest(uri, 5)) == 5
    assert all(not o.key.endswith("/") for o in core.oldest(uri, 20))


def test_find_duplicates(core):
    report = core.find_duplicates(f"s3://{BUCKET}/")
    [group] = report.groups
    assert sorted(o.key for o in group.objects) == [
        "archive/old.csv",
        "raw/2024/01/events-copy.csv",
        "raw/2024/01/events.csv",
    ]
    assert (
        group.keep.storage_class == "STANDARD"
        and group.matched_by == "ETag"
        and report.copies == 2
    )
    assert report.versioning == "Disabled" and report.scan_seconds > 0
    assert core.find_duplicates(f"s3://{BUCKET}/", limit=3).truncated


def put_multipart(aws, key, body, bucket=BUCKET):
    upload = aws.create_multipart_upload(Bucket=bucket, Key=key)
    part = aws.upload_part(
        Bucket=bucket, Key=key, UploadId=upload["UploadId"], PartNumber=1, Body=body
    )
    aws.complete_multipart_upload(
        Bucket=bucket,
        Key=key,
        UploadId=upload["UploadId"],
        MultipartUpload={"Parts": [{"PartNumber": 1, "ETag": part["ETag"]}]},
    )


BODY = (
    bytes(range(256)) * 400
)  # 100 KB: more than the first 64 KB that find_duplicates compares first


@pytest.fixture
def dupes(aws, bucket):
    aws.put_object(Bucket=BUCKET, Key="dupes/original.bin", Body=BODY)
    put_multipart(aws, "dupes/copy.bin", BODY)  # same content, another ETag
    aws.put_object(
        Bucket=BUCKET, Key="dupes/same-start.bin", Body=BODY[:-1] + b"!"
    )  # only the end differs
    aws.put_object(
        Bucket=BUCKET, Key="dupes/other.bin", Body=b"?" + BODY[1:]
    )  # the start differs
    return f"s3://{BUCKET}/dupes/"


def test_find_duplicates_hashes_what_etags_miss(core, dupes):
    seen = []
    report = core.find_duplicates(
        dupes, read_progress=lambda done, total: seen.append((done, total))
    )
    [group] = report.groups
    assert sorted(o.key for o in group.objects) == [
        "dupes/copy.bin",
        "dupes/original.bin",
    ]
    assert (
        group.matched_by == "SHA-256"
        and group.sha256 == hashlib.sha256(BODY).hexdigest()
    )
    # All four start alike in size; three share their first 64 KB, and only those are read to the end.
    assert (report.files_read, report.requests) == (4, 7)
    assert report.bytes_read == 4 * HEAD + 3 * (len(BODY) - HEAD)
    assert report.not_compared.count == 0 and report.unreadable == {}
    assert (4 * HEAD, 4 * HEAD) in seen and seen[-1] == (
        3 * (len(BODY) - HEAD),
    ) * 2  # two passes, from 0 each

    etag = core.find_duplicates(dupes, method="etag")
    assert etag.groups == [] and etag.not_compared.count == 4 and etag.bytes_read == 0
    capped = core.find_duplicates(
        dupes, max_read="100KB"
    )  # the first pass alone needs 256 KB
    assert (
        capped.groups == []
        and capped.read_capped
        and capped.bytes_read == 0
        and capped.not_compared.count == 4
    )
    assert (
        core.find_duplicates(dupes, method="strict").groups[0].matched_by == "SHA-256"
    )


HEAD = s3mod.HASH_HEAD_BYTES


def test_find_duplicates_notes_what_it_cant_read(core, aws, dupes, monkeypatch):
    aws.put_object(
        Bucket=BUCKET, Key="cold/a.bin", Body=b"a" * 50, StorageClass="GLACIER"
    )
    aws.put_object(
        Bucket=BUCKET, Key="cold/b.bin", Body=b"b" * 50, StorageClass="GLACIER"
    )
    assert core.find_duplicates(f"s3://{BUCKET}/cold/").unreadable == {
        "cold/a.bin": "GLACIER",
        "cold/b.bin": "GLACIER",
    }

    def denied(**kwargs):
        raise ClientError(
            {"Error": {"Code": "AccessDenied", "Message": "denied"}}, "GetObject"
        )

    monkeypatch.setattr(core.client, "get_object", denied)
    report = core.find_duplicates(dupes)
    assert (
        set(report.unreadable.values()) == {"AccessDenied"}
        and len(report.unreadable) == 4
    )
    assert report.groups == [] and report.not_compared.count == 4


def test_find_duplicates_in_a_versioned_bucket(core, aws):
    aws.create_bucket(Bucket="versioned-dupes")
    aws.put_bucket_versioning(
        Bucket="versioned-dupes", VersioningConfiguration={"Status": "Enabled"}
    )
    for key in ("a/x.csv", "b/x.csv"):
        aws.put_object(Bucket="versioned-dupes", Key=key, Body=CSV)
    report = core.find_duplicates("s3://versioned-dupes/")
    assert report.versioning == "Enabled"
    assert any(
        "Versioning is on" in message for _, message in duplicate_findings(report)
    )


def test_download_zip(core, aws, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    seen = []
    z = core.download_zip(
        f"s3://{BUCKET}/raw", progress=lambda *done: seen.append(done)
    )  # the folder raw/
    assert (
        z.written
        and z.plan.uri == f"s3://{BUCKET}/raw/"
        and z.plan.path == str(tmp_path / "s3-downloads" / "raw.zip")  # in the downloads folder
    )
    assert (tmp_path / "s3-downloads" / ".gitignore").read_text().endswith("\n*\n")  # made for downloads
    with zipfile.ZipFile(z.plan.path) as archive:
        assert sorted(archive.namelist()) == [
            "2024/01/events-copy.csv",
            "2024/01/events.csv",
            "2024/02/empty.txt",
            "2024/02/events.csv.gz",
        ]
        assert archive.read("2024/01/events.csv") == CSV and archive.testzip() is None
        assert (
            archive.getinfo("2024/02/events.csv.gz").compress_type == zipfile.ZIP_STORED
        )  # already compressed
        assert (
            archive.getinfo("2024/01/events.csv").compress_type == zipfile.ZIP_DEFLATED
        )
    assert (z.files.count, seen[-1]) == (
        4,
        (z.plan.size, z.plan.size),
    ) and z.zip_size > 0
    assert not (tmp_path / "s3-downloads" / "raw.zip.part").exists()

    one = core.download_zip(
        f"s3://{BUCKET}/docs/readme.md", "readme"
    )  # '.zip' is added; a path is from the notebook's folder
    assert one.plan.path == str(tmp_path / "readme.zip") and zipfile.ZipFile(
        one.plan.path
    ).namelist() == ["readme.md"]
    monkeypatch.setattr(downloads_analysis, "_ZIP_SMALL_FILE", 1024)
    monkeypatch.setattr(
        downloads_reads, "_ZIP_SMALL_FILE", 1024
    )  # big files stream into the zip instead of being read whole
    big = core.download_zip(
        f"s3://{BUCKET}/big/", str(tmp_path)
    )  # a folder: big.zip goes in it
    assert zipfile.ZipFile(big.plan.path).read("file.bin") == b"x" * (2 * MB)

    dry = core.download_zip(f"s3://{BUCKET}/", "dry.zip", dry_run=True)
    assert (
        dry.plan.can_download
        and not dry.written
        and not (tmp_path / "dry.zip").exists()
    )
    assert (
        dry.plan.left_out == {"archive/old.csv": "GLACIER"}
        and dry.plan.probed
        and dry.plan.read_error is None
    )
    over = core.download_zip(f"s3://{BUCKET}/", "over.zip", max_size="1KB")
    assert (
        not over.plan.can_download
        and not over.written
        and not (tmp_path / "over.zip").exists()
    )
    few = core.plan_zip(f"s3://{BUCKET}/", max_files=3)
    assert few.more and len(few.files) + len(few.left_out) == 3 and not few.can_download
    aws.put_object(Bucket=BUCKET, Key="raw//etc/escape.txt", Body=b"x")
    assert "raw//etc/escape.txt" in core.plan_zip(f"s3://{BUCKET}/raw/").left_out
    monkeypatch.setattr(downloads_reads, "_free_space", lambda path: 10)
    assert not core.download_zip(f"s3://{BUCKET}/raw/", "full-disk.zip").written
    with pytest.raises(ValueError, match="max_size"):
        core.plan_zip(f"s3://{BUCKET}/raw/", max_size=None)


def test_download_zip_of_a_list(core, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    picks = [f"s3://{BUCKET}/raw/2024/01/events.csv", f"s3://{BUCKET}/raw/2024/02/events.csv.gz"]
    z = core.download_zip(picks)
    assert z.written and z.plan.uri == f"s3://{BUCKET}/raw/2024/" and z.plan.picked == picks
    assert z.plan.path == str(tmp_path / "s3-downloads" / "2024-2-files.zip")  # named after the folder they share
    with zipfile.ZipFile(z.plan.path) as archive:
        assert sorted(archive.namelist()) == ["01/events.csv", "02/events.csv.gz"]  # laid out as they are
        assert archive.read("01/events.csv") == CSV

    listed = next(o for o in core.iter_objects(f"s3://{BUCKET}/docs/") if o.name == "readme.md")  # from a listing
    mixed = core.plan_zip([f"s3://{BUCKET}/raw/2024/02/", f"s3://{BUCKET}/raw/2024/02/empty.txt",
                           f"s3://{BUCKET}/raw/2024/01", listed, f"s3://{BUCKET}/archive/old.csv"])
    assert mixed.uri == f"s3://{BUCKET}/" and mixed.path == str(tmp_path / "s3-downloads" / "data-lake-5-items.zip")
    assert mixed.picked[2] == f"s3://{BUCKET}/raw/2024/01/"  # given without its slash: it's a folder
    assert sorted(name for _, name in mixed.files) == [  # the folder raw/2024/01 without its slash, empty.txt once
        "docs/readme.md", "raw/2024/01/events-copy.csv", "raw/2024/01/events.csv", "raw/2024/02/empty.txt",
        "raw/2024/02/events.csv.gz"]
    assert mixed.left_out == {"archive/old.csv": "GLACIER"} and mixed.can_download
    one = core.plan_zip([f"s3://{BUCKET}/docs/readme.md"])
    assert one.path == str(tmp_path / "s3-downloads" / "readme.md.zip") and [n for _, n in one.files] == ["readme.md"]
    with pytest.raises(ValueError, match="one bucket"):
        core.plan_zip([f"s3://{BUCKET}/docs/readme.md", "s3://other/x.csv"])
    with pytest.raises(ValueError, match="Nothing to zip"):
        core.plan_zip([])


def test_download_zip_when_reads_fail(core, tmp_path, monkeypatch):
    real = core.client.get_object

    def denied(**kwargs):
        raise ClientError(
            {"Error": {"Code": "AccessDenied", "Message": "denied"}}, "GetObject"
        )

    def one_denied(**kwargs):  # the 1-byte check passes; zipping this file fails
        return (
            denied()
            if kwargs["Key"].endswith("events-copy.csv") and "Range" not in kwargs
            else real(**kwargs)
        )

    monkeypatch.setattr(core.client, "get_object", one_denied)
    z = core.download_zip(f"s3://{BUCKET}/raw/", str(tmp_path / "part.zip"))
    assert (
        z.written
        and z.failed == {"raw/2024/01/events-copy.csv": "AccessDenied"}
        and z.files.count == 3
    )
    assert "2024/01/events-copy.csv" not in zipfile.ZipFile(z.plan.path).namelist()

    def stop(done, total):
        if done:
            raise KeyboardInterrupt  # the notebook's stop button, halfway

    monkeypatch.setattr(core.client, "get_object", real)
    with pytest.raises(KeyboardInterrupt):
        core.download_zip(
            f"s3://{BUCKET}/raw/", str(tmp_path / "stopped.zip"), progress=stop
        )
    assert not any(
        p.name.startswith("stopped") for p in tmp_path.iterdir()
    )  # no half-written zip left behind

    monkeypatch.setattr(core.client, "get_object", denied)
    blocked = core.download_zip(f"s3://{BUCKET}/raw/", str(tmp_path / "denied.zip"))
    assert blocked.plan.read_error == "AccessDenied" and not blocked.written


def test_compare_progress_keeps_counting(core):
    seen = []
    core.compare(f"s3://{BUCKET}/raw/", f"s3://{BUCKET}/curated/", progress=seen.append)
    assert seen == sorted(seen) and seen[-1] == 5 + 5


def test_compare(core, aws):
    for key in ("raw/2024/01/events.csv", "raw/2024/02/events.csv.gz"):
        aws.copy_object(
            Bucket=BUCKET,
            Key="backup/" + key,
            CopySource={"Bucket": BUCKET, "Key": key},
        )
    aws.put_object(
        Bucket=BUCKET, Key="backup/raw/2024/01/events-copy.csv", Body=b"changed"
    )
    aws.put_object(Bucket=BUCKET, Key="backup/raw/extra.csv", Body=b"x")
    r = core.compare(f"s3://{BUCKET}/raw/", f"s3://{BUCKET}/backup/raw/")
    assert r.identical == 2
    assert [a.key for a, _ in r.different] == ["raw/2024/01/events-copy.csv"]
    assert [o.key for o in r.only_in_a] == ["raw/2024/02/empty.txt"]
    assert [o.key for o in r.only_in_b] == ["backup/raw/extra.csv"]


def test_versions_and_history(core, aws):
    aws.create_bucket(Bucket="versioned")
    aws.put_bucket_versioning(
        Bucket="versioned", VersioningConfiguration={"Status": "Enabled"}
    )
    for body in (b"v1", b"v2-longer", b"v3"):
        aws.put_object(Bucket="versioned", Key="doc.txt", Body=body)
    aws.put_object(Bucket="versioned", Key="gone.txt", Body=b"bye")
    aws.delete_object(Bucket="versioned", Key="gone.txt")
    stats = core.version_stats("s3://versioned/")
    assert (stats.current.count, stats.noncurrent.count) == (1, 3)
    assert stats.noncurrent.size == len(b"v1") + len(b"v2-longer") + len(b"bye")
    assert (stats.delete_markers, stats.deleted_keys) == (1, 1)
    assert stats.top_noncurrent[0][0] == "doc.txt"
    assert stats.noncurrent_cost == pytest.approx(stats.noncurrent.size * 0.023 / GB)
    history = core.object_versions("s3://versioned/doc.txt")
    assert [v.size for v in history] == [2, 9, 2] and history[0].is_latest
    assert core.object_versions("s3://versioned/gone.txt")[0].is_delete_marker


def test_incomplete_uploads(core, aws):
    upload = aws.create_multipart_upload(Bucket=BUCKET, Key="uploads/huge.bin")
    aws.upload_part(
        Bucket=BUCKET,
        Key="uploads/huge.bin",
        UploadId=upload["UploadId"],
        PartNumber=1,
        Body=b"x" * (5 * MB),
    )
    [found] = core.incomplete_uploads(f"s3://{BUCKET}/uploads/", with_sizes=True)
    assert found.key == "uploads/huge.bin" and found.parts == 1 and found.size == 5 * MB
    assert core.incomplete_uploads(f"s3://{BUCKET}/raw/") == []


def test_head_exists_and_tags(core):
    info = core.head(f"s3://{BUCKET}/raw/2024/01/events.csv")
    assert info["size"] == len(CSV) and info["content_type"] == "text/csv"
    assert info["metadata"] == {"source": "crm"} and info["tags"] == {"team": "ml"}
    assert core.exists(f"s3://{BUCKET}/raw/2024/01/events.csv")
    assert not core.exists(f"s3://{BUCKET}/nope.csv")


def test_readers(core):
    assert core.read_lines(f"s3://{BUCKET}/raw/2024/02/events.csv.gz", 2) == [
        "id,name,score",
        "1,a,0.5",
    ]
    assert (
        core.read_text(f"s3://{BUCKET}/raw/2024/02/events.csv.gz", max_bytes=2) == "id"
    )
    assert core.read_bytes(f"s3://{BUCKET}/docs/blob.bin", 1, 3) == bytes([1, 2, 3])
    assert core.read_json(f"s3://{BUCKET}/curated/config.json")["name"] == "cfg"
    assert core.read_jsonl(f"s3://{BUCKET}/curated/records.jsonl") == [
        {"a": 1, "b": {"c": 2}},
        {"a": 2, "b": {"c": 3}},
    ]
    assert core.read_jsonl(f"s3://{BUCKET}/curated/records.jsonl", n=1) == [
        {"a": 1, "b": {"c": 2}}
    ]
    with core.open(f"s3://{BUCKET}/raw/2024/02/events.csv.gz") as stream:
        assert stream.read() == CSV


def test_read_df(core):
    assert list(
        core.read_df(f"s3://{BUCKET}/raw/2024/02/events.csv.gz", nrows=2)["name"]
    ) == ["a", "b"]
    assert len(core.read_df(f"s3://{BUCKET}/curated/table/part-0.parquet")) == 100
    head = core.read_df(
        f"s3://{BUCKET}/curated/table/part-0.parquet", nrows=5, columns=["id"]
    )
    assert list(head.columns) == ["id"] and list(head["id"]) == [0, 1, 2, 3, 4]
    assert list(core.read_df(f"s3://{BUCKET}/curated/records.jsonl").columns) == [
        "a",
        "b.c",
    ]
    assert len(core.read_df(f"s3://{BUCKET}/curated/list.json")) == 2
    with pytest.raises(ValueError):
        core.read_df(f"s3://{BUCKET}/docs/blob.bin")


def test_parquet_info(core):
    info = core.parquet_info(f"s3://{BUCKET}/curated/table/part-0.parquet")
    assert info["rows"] == 100 and info["row_groups"] == 10
    assert info["columns"] == [("id", "int64"), ("value", "double")]


@pytest.mark.parametrize(
    "key, kind",
    [
        ("raw/2024/01/events.csv", "table"),
        ("raw/2024/02/events.csv.gz", "table"),
        ("curated/table/part-0.parquet", "table"),
        ("curated/records.jsonl", "table"),
        ("curated/list.json", "table"),
        ("curated/lines.json", "table"),
        ("curated/config.json", "json"),
        ("docs/readme.md", "text"),
        ("docs/blob.bin", "binary"),
        ("raw/2024/02/empty.txt", "text"),
        ("archive/old.csv", "unavailable"),
    ],
)
def test_preview_kinds(core, key, kind):
    assert core.preview(f"s3://{BUCKET}/{key}", n=5).kind == kind


def test_preview_details(core):
    text = core.preview(f"s3://{BUCKET}/docs/readme.md", n=5)
    assert text.data[0] == "# Title" and len(text.data) == 5 and text.truncated
    parquet = core.preview(f"s3://{BUCKET}/curated/table/part-0.parquet", n=5)
    assert len(parquet.data) == 5 and parquet.info["rows"] == 100
    assert core.preview(f"s3://{BUCKET}/curated/list.json").info["records"] == 2
    config = core.preview(f"s3://{BUCKET}/curated/config.json")
    assert config.info == {"keys": 2, "depth": 3}


def test_json_prefix_reads_the_start_of_a_cut_document():
    assert _json_prefix('{"a": 1, "b": [1, 2, {"c": "x') == ({"a": 1, "b": [1, 2, {}]}, 3)
    assert _json_prefix('[{"id": 1}, {"id": 2}, {"id": 3') == ([{"id": 1}, {"id": 2}, {}], 2)  # 3 may be 30
    assert _json_prefix('{"a": tr') == ({}, 1)
    assert _json_prefix('﻿{"k\\n": "v\\u00e9", "n": -1.5e3}') == ({"k\n": "vé", "n": -1500.0}, 0)
    for broken in ("", "{'a': 1, ", '"a lone string', '{"a": [1}', "{1: 2", '{"a": 1} {'):
        assert _json_prefix(broken) in (None, ({"a": 1}, 0)), broken
    assert _json_prefix('{"a": 1} {') == ({"a": 1}, 0)  # a whole document, then something else
    assert _json_lines_start(b'{"a": 1}\n{"a": 2}') and not _json_lines_start(b'{\n  "a": 1')
    assert not _json_lines_start(b'{"a": 1}')
    assert _json_shape({"a": {"b": [1, {"c": {}}]}}) == {"keys": 1, "depth": 4}
    assert _json_shape([1, 2], cut=1) == {"items": "2+"} and _json_shape("x") == {}


def test_json_tree_folds_caps_and_reads_json_in_strings():
    value = {
        "name": "cfg",
        "shape": [3, 224, 224],
        "embedding": [i / 10 for i in range(50)],
        "rows": [{"id": i, "ok": None} for i in range(30)],
        "message": json.dumps({"Records": [{"eventName": "Put"}]}),
        "prompt": "line one\nline two " + "x" * 500,
        "<b>": "<script>alert(1)</script>",
    }
    tree = _JsonTree(value, items=5)
    lines = {child.key: child for child in tree.root.children}
    assert "".join(text for _, text in lines['"shape"'].tokens) == "[3, 224, 224]"  # short: one line
    embedding = lines['"embedding"']
    assert embedding.packed and len(embedding.children) == 5 and embedding.more == 45
    rows = lines['"rows"']  # a long array of records: the first unfolds as a sample, the rest stay folded
    assert rows.open and rows.children[0].open and not rows.children[1].open and rows.more == 25
    message = lines['"message"']
    assert message.parsed and message.path == "json.loads(data['message'])"
    assert message.children[0].path == "json.loads(data['message'])['Records']"
    prompt = lines['"prompt"']
    assert prompt.kind == "string" and prompt.total == 518 and not prompt.open
    assert tree.capped == {"item"} and not tree.full and not tree.cut

    text = jsontree._json_tree_text(tree)
    assert '  "shape": [3, 224, 224],\n' in text and "    0.0, 0.1, 0.2, 0.3, 0.4,\n    … 45 more items\n" in text
    assert '"message": (JSON in a string) {' in text and "(518 characters)" in text
    assert '"rows": [\n    {\n      "id": 0,\n      "ok": null\n    },' in text
    html = _render_html([tree], 50)
    assert "<script>" not in html and "&lt;script&gt;" in html and "&lt;b&gt;" in html
    assert '<details class="jo" open><summary title="data">' in html
    assert '<summary title="data[&#x27;rows&#x27;][1]">' in html  # each line's path in Python, on hover
    assert 'data-n="30 items"' in html and 'data-n="518 characters"' in html and "JSON in a string" in html
    assert '<div class="jv">line one\nline two xxx' in html  # a long string unfolds to its text as it reads

    many = _JsonTree({f"k{i}": i for i in range(150)})
    assert len(many.root.children) == 100 and many.root.more == 50 and many.capped == {"key"}
    huge = _JsonTree([[i] for i in range(3000)], items=3000)
    assert huge.full and huge.root.more == 3000 - 1999
    cut = _JsonTree({"a": [1, 2]}, cut=2)
    assert jsontree._json_tree_text(cut).splitlines() == ["{", '  "a": [', "    1, 2", jsontree._JSON_END]
    assert 'data-n="2+ items"' in jsontree._json_tree_html(cut)


def test_json_tree_unfolds_all_and_back():
    tree = _JsonTree({"rows": [{"id": i, "tags": {"a": i}} for i in range(9)], "prompt": "x" * 500})
    folded = {node.path for node in tree._nodes() if node.kind in ("object", "array") and not node.open}
    assert tree.folded and "data['rows'][1]" in folded and "data['rows'][0]['tags']" not in folded
    tree.unfold()
    assert all(node.open for node in tree._nodes() if node.kind in ("object", "array"))
    assert not tree.root.children[1].open  # a long string stays folded to its start
    tree.unfold("start")
    assert {node.path for node in tree._nodes() if node.kind in ("object", "array") and not node.open} == folded
    assert not _JsonTree({"a": 1, "b": [1, 2]}).folded  # all of it shows: nothing to unfold


def test_preview_shows_the_start_of_a_json_file_too_big_to_read(core, aws, capsys):
    uri = f"s3://{BUCKET}/big/annotations.json"
    doc = {"info": {"version": 1}, "images": [{"id": i, "file": f"img{i:05d}.jpg"} for i in range(30000)]}
    aws.put_object(Bucket=BUCKET, Key="big/annotations.json", Body=json.dumps(doc).encode())
    p = core.preview(uri)
    assert p.kind == "json" and p.truncated and p.info["cut"] >= 2 and p.info["keys"] == "2+"
    assert p.data["info"] == {"version": 1} and 10000 < len(p.data["images"]) < 30000
    assert "bigger than the 512.0 KB preview window" in p.note
    out = run(capsys, S3View(core, mode="text").preview, uri)
    assert "Keys: 2+" in out and "+ more items" in out and jsontree._JSON_END in out
    assert "Long arrays show their first 20 items; pass n= for more." in out
    assert f"data = ui.core.read_json('{uri}')" in out

    records = [{"id": i, "file": f"img{i:05d}.jpg"} for i in range(30000)]
    aws.put_object(Bucket=BUCKET, Key="big/records.json", Body=json.dumps(records).encode())
    table = core.preview(f"s3://{BUCKET}/big/records.json", n=100000)
    assert table.kind == "table" and table.info["records"] == f"{len(table.data):,}+"
    assert table.data["file"].notna().all()  # the record cut in half isn't a row
    lines = "\n".join(json.dumps(r) for r in records).encode()
    aws.put_object(Bucket=BUCKET, Key="big/lines.json", Body=lines)
    assert core.preview(f"s3://{BUCKET}/big/lines.json").format == "jsonl"  # JSON lines stay a table


def test_preview_archived_file_says_how_to_restore_it(core, aws):
    aws.put_object(Bucket=BUCKET, Key="cold/old events.csv", Body=CSV, StorageClass="GLACIER")
    p = core.preview(f"s3://{BUCKET}/cold/old events.csv")
    assert p.kind == "unavailable" and "can't be read until it's restored, which takes 3-5 hours" in p.note
    assert f"aws s3api restore-object --bucket {BUCKET} --key 'cold/old events.csv' --restore-request Days=7" in p.note
    assert "under way" in _restore_note(BUCKET, "k", "DEEP_ARCHIVE", 'ongoing-request="true"')


def test_bucket_config(core, aws):
    aws.put_bucket_versioning(
        Bucket=BUCKET, VersioningConfiguration={"Status": "Enabled"}
    )
    aws.put_bucket_tagging(
        Bucket=BUCKET, Tagging={"TagSet": [{"Key": "owner", "Value": "data"}]}
    )
    aws.put_public_access_block(
        Bucket=BUCKET,
        PublicAccessBlockConfiguration={
            "BlockPublicAcls": True,
            "IgnorePublicAcls": True,
            "BlockPublicPolicy": True,
            "RestrictPublicBuckets": True,
        },
    )
    aws.put_bucket_lifecycle_configuration(
        Bucket=BUCKET,
        LifecycleConfiguration={
            "Rules": [
                {
                    "ID": "tier",
                    "Status": "Enabled",
                    "Filter": {"Prefix": "raw/"},
                    "Transitions": [{"Days": 30, "StorageClass": "STANDARD_IA"}],
                }
            ]
        },
    )
    cfg = core.bucket_config(f"s3://{BUCKET}")
    assert cfg.region == "us-east-1" and cfg.versioning == "Enabled"
    assert (
        cfg.tags == {"owner": "data"}
        and cfg.public_access_block["BlockPublicAcls"] is True
    )
    assert [r["ID"] for r in cfg.lifecycle_rules] == ["tier"]
    assert cfg.object_lock is False
    messages = " ".join(m for _, m in bucket_findings(cfg))
    assert "noncurrent" in messages and "Block Public Access" not in messages


def test_bucket_metrics(core):
    metrics = core.bucket_metrics(BUCKET)  # moto publishes the daily S3 storage metrics
    assert metrics.object_count == 14 and metrics.as_of is not None
    assert "StandardStorage" in metrics.size_by_storage_type and metrics.total_size > 0


def test_bucket_policy(core, aws):
    assert core.bucket_policy(BUCKET) is None
    cfg = core.bucket_config(BUCKET)
    assert cfg.has_policy is False and cfg.policy is None
    aws.put_bucket_policy(Bucket=BUCKET, Policy=json.dumps(policy_for(BUCKET)))
    assert core.bucket_policy(f"s3://{BUCKET}")["Statement"][0]["Sid"] == "PublicRead"
    cfg = core.bucket_config(BUCKET)
    assert cfg.has_policy and cfg.policy["Statement"][1]["Sid"] == "Partner"


def test_account_public_access_block(core):
    assert core.account_id() == "123456789012"
    assert core.account_public_access_block() == {}
    boto3.client("s3control", region_name="us-east-1").put_public_access_block(
        AccountId="123456789012",
        PublicAccessBlockConfiguration={
            "BlockPublicAcls": True,
            "IgnorePublicAcls": True,
            "BlockPublicPolicy": True,
            "RestrictPublicBuckets": True,
        },
    )
    assert all(core.account_public_access_block().values())


def test_bucket_reports(core, aws):
    aws.create_bucket(Bucket="sagemaker-us-east-1-123456789012")
    reports = core.bucket_reports()
    assert sorted(r.bucket.name for r in reports) == [
        BUCKET,
        "sagemaker-us-east-1-123456789012",
    ]
    data_lake = next(r for r in reports if r.bucket.name == BUCKET)
    assert (
        data_lake.config.region == "us-east-1" and data_lake.metrics.object_count == 14
    )
    only = core.bucket_reports(match="sagemaker-*", metrics=False)
    assert [r.bucket.name for r in only] == [
        "sagemaker-us-east-1-123456789012"
    ] and only[0].metrics is None


def test_deleted_files(core, aws):
    aws.create_bucket(Bucket="versioned")
    aws.put_bucket_versioning(
        Bucket="versioned", VersioningConfiguration={"Status": "Enabled"}
    )
    for body in (b"v1", b"v2-longer"):
        aws.put_object(Bucket="versioned", Key="docs/report.txt", Body=body)
    aws.delete_object(Bucket="versioned", Key="docs/report.txt")
    aws.put_object(Bucket="versioned", Key="docs/back.txt", Body=b"x")
    aws.delete_object(Bucket="versioned", Key="docs/back.txt")
    aws.put_object(
        Bucket="versioned", Key="docs/back.txt", Body=b"again"
    )  # re-created, so not deleted
    aws.put_object(Bucket="versioned", Key="docs/purged.txt", Body=b"gone")
    purged = aws.list_object_versions(Bucket="versioned", Prefix="docs/purged.txt")[
        "Versions"
    ][0]["VersionId"]
    aws.delete_object(Bucket="versioned", Key="docs/purged.txt")
    aws.delete_object(
        Bucket="versioned", Key="docs/purged.txt", VersionId=purged
    )  # only the marker is left

    found = {f.key: f for f in core.deleted_files("s3://versioned/docs/").files}
    assert set(found) == {"docs/report.txt", "docs/purged.txt"}
    report = found["docs/report.txt"]
    assert report.restorable and report.last_version.size == len(b"v2-longer")
    assert (report.old_versions.count, report.old_versions.size) == (
        2,
        len(b"v1") + len(b"v2-longer"),
    )
    assert report.monthly_cost > 0 and not found["docs/purged.txt"].restorable
    later = datetime.now(timezone.utc) + timedelta(hours=1)
    assert core.deleted_files("s3://versioned/", deleted_after=later).files == []
    # The restore the UI suggests: delete the delete marker.
    aws.delete_object(
        Bucket="versioned", Key="docs/report.txt", VersionId=report.marker_version_id
    )
    assert (
        aws.get_object(Bucket="versioned", Key="docs/report.txt")["Body"].read()
        == b"v2-longer"
    )


def test_simulate_lifecycle(core):
    impact = core.simulate_lifecycle(f"s3://{BUCKET}/big/", move_after=0, to="GLACIER")
    assert impact.moves["GLACIER"].count == 1 and impact.monthly_savings > 0
    assert (
        core.simulate_lifecycle(
            f"s3://{BUCKET}/", move_after=30, to="STANDARD_IA"
        ).moves
        == {}
    )  # all new


@pytest.mark.parametrize(
    "key, expected",
    [
        ("docs/report.pdf", "application/pdf"),
        ("img/cat.JPG", "image/jpeg"),
        ("talk.mp4", "video/mp4"),
        ("data.json", "application/json"),
        ("site/index.html", "text/html"),
        ("raw/part-0.csv", "text/plain; charset=utf-8"),  # a browser would save text/csv
        ("logs/app.log", "text/plain; charset=utf-8"),
        ("raw/part-0.csv.gz", None),  # compressed: it downloads
        ("t.parquet", None),
        ("README", None),
    ],
)
def test_browser_type(key, expected):
    assert _browser_type(key) == expected


def test_presigned_url_and_download(core, tmp_path):
    url = core.presigned_url(f"s3://{BUCKET}/docs/readme.md", expires=60)
    assert BUCKET in url and "readme.md" in url and "response-content" not in url
    shown = core.presigned_url(f"s3://{BUCKET}/docs/readme.md", inline=True)  # opens in the tab as text
    assert "response-content-disposition=inline" in shown
    assert "response-content-type=text%2Fplain%3B%20charset%3Dutf-8" in shown
    seen = []
    path = core.download(
        f"s3://{BUCKET}/docs/readme.md",
        str(tmp_path),
        progress=lambda *done: seen.append(done),
    )
    assert path.endswith("readme.md") and open(path).read().startswith("# Title")
    assert seen[-1] == (len(("# Title\n" + "line\n" * 50).encode()),) * 2


def test_download_folder(core, aws, tmp_path, monkeypatch):
    target = tmp_path / "raw-copy"
    seen = []
    result = core.download_folder(
        f"s3://{BUCKET}/raw", str(target), progress=lambda *done: seen.append(done)
    )
    files = sorted(
        p.relative_to(target).as_posix() for p in target.rglob("*") if p.is_file()
    )
    assert files == [
        "2024/01/events-copy.csv",
        "2024/01/events.csv",
        "2024/02/empty.txt",
        "2024/02/events.csv.gz",
    ]
    assert (
        result.uri == f"s3://{BUCKET}/raw/"
        and result.downloaded.count == 4
        and result.skipped == {}
    )
    assert (target / "2024/01/events.csv").read_bytes() == CSV and seen[-1] == (
        result.downloaded.size,
    ) * 2
    again = core.download_folder(
        f"s3://{BUCKET}/raw/", str(target)
    )  # same size and time: skipped
    assert (again.downloaded.count, again.already_there.count) == (0, 4)

    aws.put_object(
        Bucket=BUCKET, Key="raw//etc/escape.txt", Body=b"x"
    )  # '/etc/escape.txt' under raw/
    escape = core.download_folder(f"s3://{BUCKET}/raw/", str(target))
    assert escape.skipped == {
        "raw//etc/escape.txt": "its name leads outside the folder"
    }
    monkeypatch.chdir(tmp_path)
    loose = core.download_folder(f"s3://{BUCKET}/", limit=100)
    assert loose.path == str(tmp_path / "s3-downloads" / BUCKET) and loose.skipped == {
        "archive/old.csv": "GLACIER"
    }
    assert core.download_folder(f"s3://{BUCKET}/", "partial", limit=2).truncated

    monkeypatch.setattr(
        shutil, "disk_usage", lambda path: types.SimpleNamespace(free=10)
    )
    with pytest.raises(ValueError, match="Not enough disk space"):
        core.download_folder(f"s3://{BUCKET}/big/", "big")


def test_downloads_folder_and_cleaning(core, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    home = tmp_path / "s3-downloads"
    assert core.downloads_folder() == str(home) and not core.list_downloads().exists
    core.download(f"s3://{BUCKET}/docs/readme.md")
    core.download_folder(f"s3://{BUCKET}/raw/")
    core.download_zip(f"s3://{BUCKET}/raw/")
    time.sleep(0.05)  # file times move one kernel tick at a time (10ms on some, WSL's among them): be a tick later
    (home / "stopped.zip.part").write_bytes(b"x")
    folder = core.list_downloads()
    assert folder.exists and folder.managed and not folder.protected and folder.disk_free
    assert sorted((e.name, e.kind, e.files) for e in folder.entries) == [
        ("raw", "folder", 4), ("raw.zip", "zip", 1), ("readme.md", "file", 1), ("stopped.zip.part", "unfinished", 1)]
    assert folder.entries[0].name == "stopped.zip.part"  # newest first, by when it was downloaded, not S3's time
    assert ".gitignore" not in [e.name for e in folder.entries] and folder.to_df()["kind"].tolist()[0] == "unfinished"

    dry = core.clean_downloads(dry_run=True)
    assert len(dry.removed) == 4 and dry.freed == folder.size and (home / "raw.zip").exists()
    one = core.clean_downloads(["raw.zip", "s3-downloads/readme.md"])  # a name, or a path from the notebook's folder
    assert sorted(e.name for e in one.removed) == ["raw.zip", "readme.md"] and len(one.kept) == 2
    assert not (home / "raw.zip").exists() and (home / "raw").is_dir()
    with pytest.raises(ValueError, match="No download named 'raw/2024'"):  # never part of a download
        core.clean_downloads("raw/2024")
    with pytest.raises(ValueError, match="Did you mean 'raw'"):
        core.clean_downloads("rae")
    assert core.clean_downloads(older_than="7d").removed == []  # all downloaded just now
    assert core.clean_downloads(older_than=timedelta(0)).freed == folder.size - one.freed
    assert sorted(p.name for p in home.iterdir()) == [".gitignore"]  # the folder and its mark stay

    def locked(path):
        raise PermissionError(13, "Permission denied", path)

    core.download(f"s3://{BUCKET}/docs/readme.md")
    monkeypatch.setattr(os, "remove", locked)
    stuck = core.clean_downloads(core.list_downloads().entries)  # LocalDownloads work too
    assert stuck.failed == {"readme.md": "Permission denied"} and stuck.freed == 0 and (home / "readme.md").exists()
    monkeypatch.undo()
    monkeypatch.chdir(tmp_path)

    mine = tmp_path / "mine"  # a folder with the user's own files: downloads may go there, but it's never emptied
    mine.mkdir()
    (mine / "notes.txt").write_text("keep")
    theirs = S3Analyzer(region="us-east-1", downloads=str(mine))
    theirs.download(f"s3://{BUCKET}/docs/readme.md")
    assert not (mine / ".gitignore").exists() and not theirs.list_downloads().managed
    with pytest.raises(ValueError, match="wasn't made for downloads"):
        theirs.clean_downloads()
    assert (mine / "notes.txt").read_text() == "keep"
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    (tmp_path / "home").mkdir()
    for unsafe, why in ((".", "the notebook's own folder"), (str(tmp_path.parent), "holds the notebook's own"),
                        ("~", "your home folder")):
        here = S3Analyzer(region="us-east-1", downloads=unsafe)
        listed = here.list_downloads()
        assert why in listed.protected and listed.entries == []  # what's there isn't downloads
        with pytest.raises(ValueError, match="won't empty it"):
            here.clean_downloads()
    empty = tmp_path / "empty"
    empty.mkdir()
    monkeypatch.chdir(empty)
    S3Analyzer(region="us-east-1", downloads=".").download(f"s3://{BUCKET}/docs/readme.md")
    assert sorted(p.name for p in empty.iterdir()) == ["readme.md"]  # the notebook's folder is never marked

    elsewhere = S3Analyzer(region="us-east-1", downloads="~/dl")  # '~' works; a new folder is made with its mark
    path = elsewhere.download(f"s3://{BUCKET}/docs/readme.md")
    assert path == str(tmp_path / "home" / "dl" / "readme.md") and elsewhere.list_downloads().managed


# ------------------------------------------------------------------------ formats

FORMATS = "formats"
TABLE = pa.table({"id": list(range(50)), "name": [f"n{i}" for i in range(50)]})


def zip_bytes(files):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return buffer.getvalue()


def tar_bytes(files, mode: Literal["w:gz", "w"] = "w:gz"):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode=mode) as archive:
        for name, data in files.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))
    return buffer.getvalue()


def to_bytes(write, *args, **kwargs):
    buffer = io.BytesIO()
    write(*args, buffer, **kwargs)
    return buffer.getvalue()


@pytest.fixture
def formats(aws):
    aws.create_bucket(Bucket=FORMATS)

    def put(key, body, **kwargs):
        aws.put_object(Bucket=FORMATS, Key=key, Body=body, **kwargs)

    parquet = to_bytes(pq.write_table, TABLE)
    put("tables/t.orc", to_bytes(orc.write_table, TABLE, stripe_size=64))
    put("tables/t.feather", to_bytes(feather.write_feather, TABLE, chunksize=10))
    put("tables/t.avro", avro_bytes()[0])
    put("tables/t.psv", b"a|b\n1|x\n2|y\n")
    excel = io.BytesIO()
    with pd.ExcelWriter(excel) as writer:  # pyright: ignore[reportArgumentType]  # pandas' buffer protocol is stricter than BytesIO
        pd.DataFrame({"x": [1, 2, 3]}).to_excel(writer, sheet_name="first", index=False)
        pd.DataFrame({"y": ["a"]}).to_excel(writer, sheet_name="second", index=False)
    put("tables/book.xlsx", excel.getvalue())
    put(
        "tables/matrix.npy",
        to_bytes(
            lambda a, f: np.save(f, a), np.arange(300, dtype="float32").reshape(100, 3)
        ),
    )
    put("tables/cube.npy", to_bytes(lambda a, f: np.save(f, a), np.zeros((2, 3, 4))))
    put(
        "tables/objects.npy",
        to_bytes(
            lambda a, f: np.save(f, a, allow_pickle=True),
            np.array([{"a": 1}], dtype=object),
        ),
    )
    put("spark/part-00000", parquet)  # no extension: recognised from its first bytes
    put("firehose/events", gzip.compress(b'{"a": 1}\n{"a": 2}\n'))
    put("logs/app.log.gz", b"plain text, not gzip\nline 2\n")
    put("logs/bracket-log", b"[2024-01-01 10:00] started\n[2024-01-01 10:01] done\n")
    put(
        "archives/data.zip",
        zip_bytes({"a.csv": b"x\n" * 100, "docs/readme.md": b"# hi", "empty/": b""}),
    )
    put(
        "models/job-1/output/model.tar.gz",
        tar_bytes(
            {
                "model.pth": b"w" * 5000,
                "code/inference.py": b"def model_fn(): pass",
                "config.json": b"{}",
            }
        ),
    )
    put("archives/plain.tar", tar_bytes({"one.txt": b"1", "two.txt": b"22"}, mode="w"))
    put(
        "models/arrays.npz",
        to_bytes(
            lambda f: np.savez_compressed(
                f, weights=np.ones((4, 5)), bias=np.zeros(5, dtype="int8")
            )
        ),
    )
    header = json.dumps(
        {
            "__metadata__": {"format": "pt"},
            "layer.weight": {"dtype": "F32", "shape": [2, 3], "data_offsets": [0, 24]},
            "layer.bias": {"dtype": "F16", "shape": [3], "data_offsets": [24, 30]},
        }
    ).encode()
    put(
        "models/model.safetensors",
        len(header).to_bytes(8, "little") + header + bytes(30),
    )
    put(
        "models/model.pth",
        zip_bytes(
            {"archive/data.pkl": pickle.dumps({"w": 1}), "archive/version": b"3"}
        ),
    )
    put("models/model.pkl", pickle.dumps({"w": 1}))
    notebook = {
        "nbformat": 4,
        "metadata": {
            "kernelspec": {"display_name": "Python 3"},
            "language_info": {"name": "python"},
        },
        "cells": [
            {"cell_type": "markdown", "source": ["# Title\n", "text"]},
            {
                "cell_type": "code",
                "source": "\nimport s3\nui = s3.S3View()",
                "outputs": [{}, {}],
            },
        ],
    }
    put("notebooks/explore.ipynb", json.dumps(notebook).encode())
    put("media/clip.mp3", b"ID3" + bytes(100))
    put("media/movie.mp4", bytes(64))
    put("docs/report.pdf", pdf_bytes("Hello S3", "Second page", title="Handbook"))
    put("docs/scan.pdf", pdf_bytes("", ""))
    put("docs/pictures.docx", docx_bytes(PICTURE_BODY, media=PICTURE_MEDIA))
    put("docs/broken.pdf", b"%PDF-1.4\nnot really a pdf")
    put("docs/study.docx", docx_bytes())
    put("docs/deck.pptx", pptx_bytes(DECK))
    put("docs/old.doc", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + bytes(600))
    put(
        "docs/attachment-7", docx_bytes()
    )  # no extension: recognised as Word from the parts inside
    return FORMATS


def pdf_bytes(*pages, title=None):
    """
    A PDF with one page per text (an empty string = a page with no text layer), xref offsets and all.
    """
    pages = pages or ("",)
    count = len(pages)
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [%s] /Count %d >>"
        % (b" ".join(b"%d 0 R" % (4 + 2 * i) for i in range(count)), count),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for i, text in enumerate(pages):
        stream = f"BT /F1 12 Tf 20 100 Td ({text}) Tj ET".encode() if text else b""
        objects.append(
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents %d 0 R "
            b"/Resources << /Font << /F1 3 0 R >> >> >>" % (5 + 2 * i)
        )
        objects.append(
            b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream)
        )
    if title:
        objects.append(b"<< /Title (%s) /Author (Kirti) >>" % title.encode())
    out, offsets = bytearray(b"%PDF-1.4\n"), []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    info = b" /Info %d 0 R" % len(objects) if title else b""
    out += b"trailer\n<< /Size %d /Root 1 0 R%s >>\nstartxref\n%d\n%%%%EOF\n" % (
        len(objects) + 1,
        info,
        xref,
    )
    return bytes(out)


def layout_pdf(*pages):
    """
    A PDF whose pages (612 x 792 points) are lists of (x, y, size, bold, text) runs, y from the bottom of the
    page, each drawn on its own in Helvetica or Helvetica-Bold.
    """
    count = len(pages)
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [%s] /Count %d >>" % (b" ".join(b"%d 0 R" % (5 + 2 * i) for i in range(count)), count),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    ]
    for i, runs in enumerate(pages):
        stream = " ".join(f"BT /F{2 if bold else 1} {size} Tf {x} {y} Td ({text}) Tj ET"
                          for x, y, size, bold, text in runs).encode("latin-1")
        objects.append(b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents %d 0 R "
                       b"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>" % (6 + 2 * i))
        objects.append(b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream))
    out, offsets = bytearray(b"%PDF-1.4\n"), []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, xref)
    return bytes(out)


REPORT_PAGES = (  # a heading, a paragraph with a word split over two lines, a bullet, a numbered item drawn apart
    [(72, 740, 8, False, "ACME - internal"), (72, 700, 20, True, "Quarterly report"),
     (72, 660, 11, False, "Revenue grew in every region this quarter, led by the storage busi-"),
     (72, 646, 11, False, "ness, where customers signed longer contracts."),
     (72, 618, 11, False, "\x95"), (90, 618, 11, False, "Storage grew 12%."),
     (72, 600, 12, False, "1"), (90, 602, 11, False, "Hire forty engineers."),
     (72, 572, 11, False, "Region"), (160, 572, 11, False, "Growth"), (300, 40, 9, False, "1")],
    [(72, 740, 8, False, "ACME - internal"), (72, 700, 11, False, "Costs rose more slowly."), (300, 40, 9, False, "2")],
    [],
)


W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
P_NS = (
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
)
REL_NS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"'
CORE = (
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
    'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>{title}</dc:title><dc:creator>Kirti</dc:creator>'
    "</cp:coreProperties>"
)
APP = '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Pages>{pages}</Pages></Properties>'


def docx_run(text):
    return f'<w:r><w:t xml:space="preserve">{text}</w:t></w:r>'


def para(text, style=None, numbered=False, outline=None):
    props = (
        (f'<w:pStyle w:val="{style}"/>' if style else "")
        + (
            '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
            if numbered
            else ""
        )
        + (f'<w:outlineLvl w:val="{outline}"/>' if outline is not None else "")
    )
    return f"<w:p>{f'<w:pPr>{props}</w:pPr>' if props else ''}{docx_run(text) if text else ''}</w:p>"


DOCX_BODY = "".join(
    [
        para(
            "Churn study", style="Titre"
        ),  # a localized style id; styles.xml names it "Title"
        para("Data", style="Heading1"),  # not in styles.xml: recognised by its id
        "<w:p>"
        + docx_run("Rows: ")
        + "<w:r><w:t>2,000</w:t><w:tab/><w:t>ok</w:t></w:r>"
        "<w:del><w:r><w:delText>removed</w:delText></w:r></w:del></w:p>",
        para("direct bullet", numbered=True),
        para("style bullet", style="MyList"),  # its style is based on a numbered style
        "<w:sdt><w:sdtContent>"
        + para("inside a content control")
        + "</w:sdtContent></w:sdt>",
        "<w:tbl>"
        + "".join(
            "<w:tr>" + "".join(f"<w:tc>{para(cell)}</w:tc>" for cell in row) + "</w:tr>"
            for row in (["plan", "churn"], ["pro", "11%"])
        )
        + "</w:tbl>",
        para("Outline level 3", outline=2),
        para(""),
    ]
)
DOCX_STYLES = (
    '<w:style w:type="paragraph" w:styleId="Titre"><w:name w:val="Title"/></w:style>'
    '<w:style w:type="paragraph" w:styleId="ListBase"><w:name w:val="List Base"/>'
    '<w:pPr><w:numPr><w:numId w:val="2"/></w:numPr></w:pPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="MyList"><w:name w:val="My List"/><w:basedOn w:val="ListBase"/></w:style>'
)


def docx_bytes(body=DOCX_BODY, styles=DOCX_STYLES, title="Churn study", pages=3, media=None):
    """
    media: {relationship id: (path under word/, bytes)}, the pictures the body refers to.
    """
    files = {
        "[Content_Types].xml": "<Types/>",
        "word/document.xml": f"<w:document {DOCX_NS}><w:body>{body}</w:body></w:document>",
        "word/styles.xml": f"<w:styles {W_NS}>{styles}</w:styles>",
        "docProps/core.xml": CORE.format(title=title),
        "docProps/app.xml": APP.format(pages=pages),
    }
    if media:
        files["word/_rels/document.xml.rels"] = f"<Relationships {REL_NS}>" + "".join(
            f'<Relationship Id="{ref}" Target="{path}" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"/>'
            for ref, (path, _) in media.items()) + "</Relationships>"
        files.update({f"word/{path}": data for path, data in media.values()})
    return zip_bytes(files)


def image_bytes(image, fmt):
    buffer = io.BytesIO()
    image.save(buffer, fmt)
    return buffer.getvalue()


DOCX_NS = (
    W_NS + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'
    ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
    ' xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
    ' xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
    ' xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"'
)
PNG = image_bytes(Image.new("RGB", (40, 30), (200, 30, 30)), "PNG")
EMF = b"\x01\x00\x00\x00" + bytes(36) + b" EMF" + bytes(64)  # Word's format for charts; browsers can't show it


def drawing(ref, alt=""):
    return (
        f'<w:drawing><wp:inline><wp:docPr id="1" name="Picture" descr="{alt}"/><a:graphic><a:graphicData>'
        f'<pic:pic><pic:blipFill><a:blip r:embed="{ref}"/></pic:blipFill></pic:pic>'
        "</a:graphicData></a:graphic></wp:inline></w:drawing>"
    )


PICTURE_BODY = "".join(
    [
        para("Report", style="Titre"),
        # a picture with the copy Word saves for its old versions
        '<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps">' + drawing("rId1", "Churn by plan")
        + '</mc:Choice><mc:Fallback><w:pict><v:shape><v:imagedata r:id="rId1" o:title=""/></v:shape></w:pict>'
        "</mc:Fallback></mc:AlternateContent></w:r></w:p>",
        para("After the chart"),
        "<w:p><w:r>" + drawing("rId2") + "</w:r></w:p>",
        "<w:p><w:r>" + drawing("rId404") + "</w:r></w:p>",  # refers to nothing: skipped
        "<w:tbl><w:tr><w:tc>" + para("a") + "</w:tc><w:tc>" + para("b")
        + '<w:p><w:r><w:pict><v:shape><v:imagedata r:id="rId3" o:title="Old logo"/></v:shape></w:pict></w:r></w:p>'
        "</w:tc></w:tr></w:tbl>",
    ]
)
PICTURE_MEDIA = {"rId1": ("media/chart.png", PNG), "rId2": ("media/diagram.emf", EMF), "rId3": ("media/logo.png", PNG)}


def shape(text, placeholder=None):
    nv = (
        f'<p:nvPr><p:ph type="{placeholder}"/></p:nvPr>' if placeholder else "<p:nvPr/>"
    )
    paragraphs = "".join(
        f"<a:p><a:r><a:t>{line}</a:t></a:r></a:p>" for line in text.split("\n")
    )
    return f'<p:sp><p:nvSpPr><p:cNvPr id="1" name="s"/><p:cNvSpPr/>{nv}</p:nvSpPr><p:txBody>{paragraphs}</p:txBody></p:sp>'


def pptx_bytes(slides, order=None, title="Q3 review"):
    """
    slides: (title, body, notes, table rows) per slide file; order: slide file numbers as the deck shows them.
    """
    files = {
        "[Content_Types].xml": "<Types/>",
        "docProps/core.xml": CORE.format(title=title),
    }
    for i, (slide_title, body, notes, table) in enumerate(slides, 1):
        shapes = (shape(slide_title, "title") if slide_title else "") + (
            shape(body) if body else ""
        )
        if table:
            cells = "".join(
                "<a:tr>"
                + "".join(
                    f"<a:tc><a:txBody><a:p><a:r><a:t>{c}</a:t></a:r></a:p></a:txBody></a:tc>"
                    for c in row
                )
                + "</a:tr>"
                for row in table
            )
            shapes += f"<p:graphicFrame><a:graphic><a:graphicData><a:tbl>{cells}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>"
        files[f"ppt/slides/slide{i}.xml"] = (
            f"<p:sld {P_NS}><p:cSld><p:spTree>{shapes}</p:spTree></p:cSld></p:sld>"
        )
        if notes:
            files[f"ppt/notesSlides/notesSlide{i}.xml"] = (
                f"<p:notes {P_NS}><p:cSld><p:spTree>{shape('7', 'sldNum')}"
                f"{shape(notes, 'body')}</p:spTree></p:cSld></p:notes>"
            )
            files[f"ppt/slides/_rels/slide{i}.xml.rels"] = (
                f'<Relationships {REL_NS}><Relationship Id="rId2" Target="../notesSlides/notesSlide{i}.xml" '
                'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide"/></Relationships>'
            )
    order = order or range(1, len(slides) + 1)
    files["ppt/presentation.xml"] = (
        f"<p:presentation {P_NS}><p:sldIdLst>"
        + "".join(f'<p:sldId id="{255 + i}" r:id="rId{i}"/>' for i in order)
        + "</p:sldIdLst></p:presentation>"
    )
    files["ppt/_rels/presentation.xml.rels"] = (
        f"<Relationships {REL_NS}>"
        + "".join(
            f'<Relationship Id="rId{i}" Target="slides/slide{i}.xml" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide"/>'
            for i in range(1, len(slides) + 1)
        )
        + "</Relationships>"
    )
    return zip_bytes(files)


DECK = [
    ("Numbers", "", "", [["metric", "value"], ["AUC", "0.91"]]),
    ("Q3 review", "ML platform team", "", None),
    (
        "Highlights",
        "Churn down 3 points\nStorage cost -40%",
        "Mention the lifecycle rule.",
        None,
    ),
]


def uri_of(key):
    return f"s3://{FORMATS}/{key}"


@pytest.mark.parametrize(
    "key, kind, fmt",
    [
        ("tables/t.orc", "table", "orc"),
        ("tables/t.feather", "table", "arrow"),
        ("tables/t.avro", "table", "avro"),
        ("tables/t.psv", "table", "psv"),
        ("tables/book.xlsx", "table", "excel"),
        ("tables/matrix.npy", "table", "npy"),
        ("tables/cube.npy", "text", "npy"),
        ("tables/objects.npy", "binary", "npy"),  # holds a pickle: never loaded
        ("spark/part-00000", "table", "parquet"),
        ("firehose/events", "table", "jsonl"),
        ("logs/app.log.gz", "text", "text"),
        ("logs/bracket-log", "text", "json"),
        ("archives/data.zip", "listing", "zip"),
        ("models/job-1/output/model.tar.gz", "listing", "tar"),
        ("archives/plain.tar", "listing", "tar"),
        ("models/arrays.npz", "listing", "npz"),
        ("models/model.safetensors", "listing", "safetensors"),
        ("models/model.pth", "listing", "torch"),
        ("models/model.pkl", "binary", "pickle"),
        ("notebooks/explore.ipynb", "listing", "notebook"),
        ("media/clip.mp3", "media", "audio"),
        ("media/movie.mp4", "media", "video"),
        ("docs/report.pdf", "document", "pdf"),
        ("docs/study.docx", "document", "docx"),
        ("docs/deck.pptx", "listing", "pptx"),
        ("docs/old.doc", "binary", "oldoffice"),
        ("docs/attachment-7", "document", "docx"),
    ],
)
def test_preview_formats(core, formats, key, kind, fmt):
    p = core.preview(uri_of(key), n=5)
    assert (p.kind, p.format) == (kind, fmt), p.note


def test_preview_details_for_new_formats(core, formats):
    orc_preview = core.preview(uri_of("tables/t.orc"), n=5)
    assert (
        len(orc_preview.data) == 5
        and orc_preview.info["rows"] == 50
        and ("id", "int64") in orc_preview.info["columns"]
    )
    assert core.preview(uri_of("tables/t.feather")).info["batches"] == 5
    avro = core.preview(uri_of("tables/t.avro"), n=4)
    assert (
        len(avro.data) == 4
        and avro.info["codec"] == "deflate"
        and ("score", "null | double") in avro.info["columns"]
    )
    excel = core.preview(uri_of("tables/book.xlsx"))
    assert excel.info["sheets"] == ["first", "second"] and list(excel.data["x"]) == [
        1,
        2,
        3,
    ]
    matrix = core.preview(uri_of("tables/matrix.npy"), n=5)
    assert matrix.info == {
        "shape": (100, 3),
        "dtype": "float32",
    } and matrix.data.shape == (5, 3)
    assert "pickle" in core.preview(uri_of("tables/objects.npy")).note
    spark = core.preview(uri_of("spark/part-00000"), n=3)
    assert spark.info["rows"] == 50 and len(spark.data) == 3
    firehose = core.preview(uri_of("firehose/events"))
    assert firehose.compression == "gz" and list(firehose.data["a"]) == [1, 2]
    misnamed = core.preview(uri_of("logs/app.log.gz"))
    assert (
        misnamed.data[0] == "plain text, not gzip"
        and "isn't gz-compressed" in misnamed.note
    )
    assert (
        core.preview(uri_of("logs/bracket-log")).note == ""
    )  # looked like JSON, but it's just a log
    archive = core.preview(uri_of("archives/data.zip"))
    assert [row["name"] for row in archive.data] == [
        "a.csv",
        "docs/readme.md",
    ] and archive.info["files"] == "2"
    model = core.preview(uri_of("models/job-1/output/model.tar.gz"))
    assert [row["name"] for row in model.data] == [
        "model.pth",
        "code/inference.py",
        "config.json",
    ]
    assert model.info["unpacked_size"] == 5000 + len(b"def model_fn(): pass") + 2
    arrays = {
        row["array"]: row for row in core.preview(uri_of("models/arrays.npz")).data
    }
    assert arrays["weights"]["shape"] == (4, 5) and arrays["bias"]["dtype"] == "int8"
    tensors = core.preview(uri_of("models/model.safetensors"))
    assert tensors.info["parameters"] == 9 and tensors.info["dtypes"] == ["F16", "F32"]
    assert tensors.info["metadata"] == {"format": "pt"}
    assert "weights_only" in core.preview(uri_of("models/model.pth")).note
    assert "unpickling" in core.preview(uri_of("models/model.pkl")).note
    notebook = core.preview(uri_of("notebooks/explore.ipynb"))
    assert notebook.info == {"kernel": "Python 3", "language": "python", "cells": 2}
    assert notebook.data[1] == {
        "#": 2,
        "type": "code",
        "starts with": "import s3",
        "lines": 3,
        "outputs": 2,
    }
    clip = core.preview(uri_of("media/clip.mp3"))
    assert clip.data.startswith("https://") and clip.info == {
        "media": "audio",
        "mime": "audio/mpeg",
    }


def test_preview_documents(core, formats):
    pdf = core.preview(uri_of("docs/report.pdf"))
    assert (
        pdf.data == "Hello S3"
        and pdf.info["pages"] == 2
        and pdf.info["title"] == "Handbook"
    )
    assert (
        pdf.info["url"].startswith("https://") and pdf.info["excerpt"] == "Page 1 of 2"
    )
    assert [pic.label for pic in pdf.document.pictures] == ["Page 1", "Page 2"] and pdf.note == ""
    scan = core.preview(uri_of("docs/scan.pdf"))
    assert "no text layer" in scan.note and len(scan.document.pictures) == 2
    broken = core.preview(uri_of("docs/broken.pdf"))
    assert broken.kind == "media" and broken.data.startswith("https://")
    word = core.preview(uri_of("docs/study.docx"), n=3)
    assert word.data == "Churn study\n\nData\n\nRows: 2,000\tok" and word.truncated
    assert (
        word.info["words"] == 21
        and word.info["headings"] == 3
        and word.info["tables"] == 1
    )
    assert word.info["outline"][1] == {"level": 1, "heading": "Data"} and word.info[
        "table"
    ][0] == ["plan", "churn"]
    assert word.document.roles[:2] == ["title", "h1"] and "pictures" not in word.info or not word.info["pictures"]
    pictured = core.preview(uri_of("docs/pictures.docx"))
    assert pictured.info["pictures"] == 3 and pictured.document.pictures[0].alt == "Churn by plan"
    deck = core.preview(uri_of("docs/deck.pptx"))
    assert deck.data[2] == {
        "slide": 3,
        "title": "Highlights",
        "text": "Churn down 3 points · Storage cost -40%",
        "words": 8,
        "notes": "yes",
    }
    assert deck.info["slides"] == 3 and deck.info["tables"] == 1
    assert "convert-to docx" in core.preview(uri_of("docs/old.doc")).note


def test_preview_pdf_without_its_packages(core, formats, monkeypatch):
    monkeypatch.setitem(sys.modules, "pypdfium2", None)
    text_only = core.preview(uri_of("docs/report.pdf"))  # the text, and what to install to see the pages
    assert text_only.kind == "document" and text_only.data == "Hello S3" and not text_only.document.pictures
    assert text_only.note == "Seeing PDF pages as pictures needs `pypdfium2` (pip install pypdfium2)."
    scan = core.preview(uri_of("docs/scan.pdf"))
    assert "no text layer" in scan.note and "pip install pypdfium2" in scan.note
    monkeypatch.setitem(sys.modules, "pypdf", None)
    neither = core.preview(uri_of("docs/report.pdf"))  # only the link is left
    assert neither.kind == "media" and neither.data.startswith("https://")
    assert "(pip install pypdf)" in neither.note and "(pip install pypdfium2)" in neither.note
    monkeypatch.delitem(sys.modules, "pypdfium2")
    pages_only = core.preview(uri_of("docs/report.pdf"))  # pages drawn, but no text or page count
    assert len(pages_only.document.pictures) == 2 and pages_only.data == "" and "(pip install pypdf)" in pages_only.note


def test_preview_table_without_pandas(core, formats, monkeypatch):
    monkeypatch.setitem(sys.modules, "pandas", None)
    psv = core.preview(uri_of("tables/t.psv"))  # the lines as they are, and what to install to see a table
    assert psv.kind == "text" and psv.data == ["a|b", "1|x", "2|y"]
    assert psv.note == "Couldn't read it as psv: Reading a table needs `pandas` (pip install pandas)"


def test_read_document(core, formats):
    pdf = core.read_document(uri_of("docs/report.pdf"))
    assert (
        pdf.parts == ["Hello S3", "Second page"]
        and pdf.text == "Hello S3\n\nSecond page"
    )
    assert core.read_pdf(uri_of("docs/report.pdf"), pages=[2]).parts == ["Second page"]
    assert core.read_pdf(uri_of("docs/report.pdf"), pictures=None).pictures == []  # every page has text
    scan = core.read_pdf(uri_of("docs/scan.pdf"), pictures=None, max_pictures=1)
    assert [pic.page for pic in scan.pictures] == [1] and scan.errors == {}
    drawn = core.read_document(uri_of("docs/report.pdf"), pages=[2], pictures=True)
    assert [pic.label for pic in drawn.pictures] == ["Page 2"]
    assert [pic.page for pic in core.render_pdf(uri_of("docs/report.pdf"), [2])] == [2]
    assert len(core.read_document(uri_of("docs/pictures.docx"), pictures=None).pictures) == 3
    assert core.read_document(uri_of("docs/pictures.docx")).pictures == []  # text only by default
    assert core.read_document(uri_of("docs/deck.pptx"), pages=[1]).slide_titles == [
        "Numbers"
    ]
    assert core.read_docx(uri_of("docs/study.docx")).headings[0] == (0, "Churn study")
    assert core.read_document(uri_of("docs/attachment-7")).kind == "docx"
    assert (
        core.read_pptx(uri_of("docs/deck.pptx")).notes[2]
        == "Mention the lifecycle rule."
    )
    with pytest.raises(ValueError, match="no fixed pages"):
        core.read_document(uri_of("docs/study.docx"), pages=[1])
    with pytest.raises(ValueError, match="old binary format"):
        core.read_document(uri_of("docs/old.doc"))
    with pytest.raises(ValueError, match="isn't a PDF"):
        core.read_document(uri_of("tables/t.psv"))


def test_read_df_new_formats(core, formats):
    assert list(core.read_df(uri_of("tables/t.orc"), nrows=3)["id"]) == [0, 1, 2]
    assert core.read_df(uri_of("tables/t.orc"), columns=["name"]).shape == (50, 1)
    assert list(
        core.read_df(uri_of("tables/t.feather"), nrows=12, columns=["id"]).columns
    ) == ["id"]
    assert len(core.read_df(uri_of("tables/t.feather"))) == 50
    assert (
        core.read_df(uri_of("tables/t.avro"), nrows=2)["address.city"].tolist()[0]
        == "Pune"
    )
    assert list(core.read_df(uri_of("tables/book.xlsx"), sheet_name="second")["y"]) == [
        "a"
    ]
    assert list(core.read_df(uri_of("tables/t.psv"))["b"]) == ["x", "y"]
    assert core.read_df(uri_of("tables/matrix.npy"), nrows=4).shape == (4, 3)
    assert len(core.read_df(uri_of("spark/part-00000"), fmt="parquet")) == 50
    assert list(
        core.read_df(uri_of("firehose/events"), fmt="jsonl", compression="gz")["a"]
    ) == [1, 2]
    with pytest.raises(ValueError):
        core.read_df(uri_of("tables/cube.npy"))
    with pytest.raises(ValueError):
        core.read_df(uri_of("tables/objects.npy"))


def test_read_npy_and_avro(core, formats):
    matrix = core.read_npy(uri_of("tables/matrix.npy"), nrows=2)
    assert matrix.tolist() == [[0, 1, 2], [3, 4, 5]] and core.read_npy(
        uri_of("tables/matrix.npy")
    ).shape == (100, 3)
    assert core.read_npy(uri_of("tables/cube.npy")).shape == (2, 3, 4)
    records = core.read_avro(uri_of("tables/t.avro"))
    assert (
        len(records) == 500
        and core.read_avro(uri_of("tables/t.avro"), n=3) == records[:3]
    )


def test_list_archive(core, formats):
    zipped = core.list_archive(uri_of("archives/data.zip"))
    assert zipped.kind == "zip" and zipped.complete and zipped.total_files == 3
    model = uri_of("models/job-1/output/model.tar.gz")
    full = core.list_archive(model)
    assert (
        full.kind == "tar"
        and full.complete
        and full.total_files == 3
        and full.bytes_read > 0
    )
    first = core.list_archive(model, limit=1)
    assert (
        [e.name for e in first.entries] == ["model.pth"]
        and not first.complete
        and first.total_files is None
    )
    assert not core.list_archive(model, max_bytes=0).complete
    plain = core.list_archive(uri_of("archives/plain.tar"))
    assert [(e.name, e.size) for e in plain.entries] == [
        ("one.txt", 1),
        ("two.txt", 2),
    ] and plain.bytes_read is None


def test_safetensors_info(core, formats):
    info = core.safetensors_info(uri_of("models/model.safetensors"))
    assert info["tensors"][0] == {
        "tensor": "layer.weight",
        "dtype": "F32",
        "shape": (2, 3),
        "parameters": 6,
    }
    with pytest.raises(ValueError):
        core.safetensors_info(uri_of("tables/t.psv"))


def test_zstd(core, aws):
    try:
        from compression import zstd  # pyright: ignore[reportMissingImports]  # Python 3.14+

        compress = zstd.compress
    except ImportError:
        zstandard = pytest.importorskip(
            "zstandard", reason="needs Python 3.14+ or the zstandard package"
        )
        compress = zstandard.ZstdCompressor().compress
    aws.create_bucket(Bucket="zstd")
    aws.put_object(Bucket="zstd", Key="t.csv.zst", Body=compress(CSV))
    aws.put_object(Bucket="zstd", Key="noext", Body=compress(b'{"a": 1}\n'))
    assert list(core.read_df("s3://zstd/t.csv.zst")["name"]) == ["a", "b", "c"]
    assert core.preview("s3://zstd/noext").compression == "zst"


def wav_bytes(seconds=2, rate=8000, channels=1):
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(channels)
        out.setsampwidth(2)
        out.setframerate(rate)
        out.writeframes(bytes(2 * channels * rate * seconds))
    return buffer.getvalue()


def flac_bytes(rate=44100, channels=2, samples=44100 * 3):
    """
    Just the STREAMINFO block a FLAC file starts with.
    """
    bits = (rate << 44) | ((channels - 1) << 41) | (15 << 36) | samples
    return b"fLaC" + bytes([0x80, 0, 0, 34]) + bytes(10) + bits.to_bytes(8, "big") + bytes(16)


def box(kind, body):
    return (8 + len(body)).to_bytes(4, "big") + kind + body


def mp4_bytes(seconds=12.5, width=1280, height=720, media=b"", brand=b"isom"):
    """
    ftyp, then the media data, then moov with the length (mvhd) and one video track's size (tkhd).
    """
    mvhd = box(b"mvhd", bytes(12) + (1000).to_bytes(4, "big") + int(seconds * 1000).to_bytes(4, "big") + bytes(80))
    tkhd = box(b"tkhd", bytes(76) + (width << 16).to_bytes(4, "big") + (height << 16).to_bytes(4, "big"))
    return box(b"ftyp", brand + bytes(4) + b"isom") + box(b"mdat", media) + box(b"moov", mvhd + box(b"trak", tkhd))


@pytest.mark.parametrize(
    "fmt, options, kind",
    [
        ("PNG", {}, "PNG"),
        ("JPEG", {}, "JPEG"),
        ("JPEG", {"exif": b"Exif\x00\x00" + bytes(60_000)}, "JPEG"),  # the size comes after a big EXIF block
        ("GIF", {}, "GIF"),
        ("BMP", {}, "BMP"),
        ("WEBP", {"lossless": True}, "WebP"),
        ("WEBP", {"quality": 80}, "WebP"),
        ("TIFF", {}, "TIFF"),
    ],
)
def test_describe_file_reads_picture_sizes(fmt, options, kind):
    image = Image.new("RGB", (123, 45), (10, 200, 30))
    d = describe_file(io.BytesIO(image_bytes_with(image, fmt, **options)), f"p.{fmt.lower()}")
    assert (d.facts["kind"], d.facts["width"], d.facts["height"]) == (kind, 123, 45)


def image_bytes_with(image, fmt, **options):
    buffer = io.BytesIO()
    image.save(buffer, fmt, **options)
    return buffer.getvalue()


def test_describe_file_reads_webp_with_alpha():
    data = image_bytes_with(Image.new("RGBA", (300, 200), (1, 2, 3, 100)), "WEBP", quality=80)
    assert data[12:16] == b"VP8X"
    assert describe_file(io.BytesIO(data), "a.webp").summary == "WebP 300 × 200"
    tiff = describe_file(io.BytesIO(image_bytes_with(Image.new("L", (7, 9)), "TIFF")), "scan.tif")
    assert tiff.format == "image" and tiff.summary == "TIFF 7 × 9"  # .tif isn't a known extension: its bytes say


def test_describe_file_reads_audio_and_video_lengths():
    wav = describe_file(io.BytesIO(wav_bytes(seconds=2, rate=8000)), "a.wav")
    assert wav.facts == {"kind": "WAV", "channels": 1, "sample_rate": 8000, "duration": 2.0}
    flac = describe_file(io.BytesIO(flac_bytes()), "song.flac")
    assert flac.summary == "FLAC audio · 0:03 · 44.1 kHz · stereo"
    movie = describe_file(io.BytesIO(mp4_bytes(media=bytes(300 * KB))), "clip.mp4")
    assert movie.summary == "MP4 video · 0:12 · 1,280 × 720"
    mov = describe_file(io.BytesIO(mp4_bytes(seconds=3723, brand=b"qt  ")), "clip.mov")
    assert mov.facts["kind"] == "MOV" and mov.facts["duration"] == 3723
    cut = describe_file(io.BytesIO(box(b"ftyp", b"isom" + bytes(8)) + box(b"mdat", bytes(100))), "cut.mp4")
    assert "no 'moov' box" in cut.error and "cut off" in cut.error
    mp3 = describe_file(io.BytesIO(b"ID3" + bytes(100)), "a.mp3")
    assert mp3.summary == "mp3 audio" and "isn't read from .mp3 files" in mp3.notes[0]


def test_describe_file_reads_documents_and_tables(tmp_path):
    pdf = describe_file(io.BytesIO(pdf_bytes("Hello", "", "", "x", title="Handbook")), "h.pdf")
    assert pdf.format == "pdf" and pdf.error == ""
    assert {k: pdf.facts[k] for k in ("pages", "text", "title", "author", "version")} == {
        "pages": 4, "text": True, "title": "Handbook", "author": "Kirti", "version": "1.4"}
    scan = describe_file(io.BytesIO(pdf_bytes("", "", "", "text on page 4 only")), "scan.pdf")
    assert scan.facts["text"] is False  # only the first 3 pages are checked
    word = describe_file(io.BytesIO(docx_bytes(PICTURE_BODY, media=PICTURE_MEDIA)), "w.docx")
    assert {k: word.facts[k] for k in ("pictures", "pages", "title", "author", "tables")} == {
        "pictures": 3, "pages": 3, "title": "Churn study", "author": "Kirti", "tables": 1}
    deck = describe_file(io.BytesIO(pptx_bytes(DECK)), "d.pptx")
    assert (deck.facts["slides"], deck.facts["notes"], deck.facts["title"]) == (3, 1, "Q3 review")
    excel = io.BytesIO()
    with pd.ExcelWriter(excel) as writer:  # pyright: ignore[reportArgumentType]
        pd.DataFrame({"x": range(10), "y": range(10)}).to_excel(writer, sheet_name="Sales", index=False)
        pd.DataFrame().to_excel(writer, sheet_name="Empty", index=False)
    book = describe_file(io.BytesIO(excel.getvalue()), "b.xlsx")
    assert book.facts["sheets"][0] == {"sheet": "Sales", "rows": 11, "columns": 2, "hidden": False}
    path = tmp_path / "t.parquet"
    pq.write_table(TABLE, path, row_group_size=20)
    parquet = describe_file(path)  # a local path works too
    assert parquet.key == str(path) and parquet.facts["rows"] == 50 and parquet.facts["row_groups"] == 3
    assert parquet.facts["columns"] == ["id", "name"] and parquet.summary == "50 rows × 2 columns"
    avro = describe_file(io.BytesIO(avro_bytes(1200)[0]), "t.avro")
    assert avro.facts["rows"] == 1200 and avro.facts["codec"] == "deflate" and "id" in avro.facts["columns"]
    data = json.dumps([{"a": 1, "b": 2}, {"a": 3, "c": 4}]).encode()
    assert describe_file(io.BytesIO(data), "r.json").summary == "2 rows × 3 columns"
    assert describe_file(io.BytesIO(b'{"x": 1, "y": [1]}'), "o.json").summary == "an object with 2 keys"
    lines = describe_file(io.BytesIO(b'{"a": 1}\n{"a": 2}\n{"a": 3}\n'), "firehose.json")
    assert lines.format == "jsonl" and lines.facts["rows"] == 3 and lines.facts["json_lines"] and not lines.notes
    found = file_details_findings(FileDetailsReport(uri="", files=[lines]))
    assert found == [("info", "1 .json file (firehose.json) holds JSON lines, one record per line, not one JSON "
                              "document: pandas reads them with read_json(path, lines=True), and "
                              "ui.core.read_df('firehose.json', fmt='jsonl') here.")]
    notebook = {"cells": [{"cell_type": "code", "outputs": [{}]}, {"cell_type": "markdown"}],
                "metadata": {"kernelspec": {"display_name": "Python 3"}}}
    assert describe_file(io.BytesIO(json.dumps(notebook).encode()), "n.ipynb").summary == "2 cells · Python 3"
    assert describe_file(io.BytesIO(tar_bytes({"a": b"1" * 10, "b": b"2"})), "m.tar.gz").summary == (
        "2 files · 11 B unpacked")


def test_describe_file_counts_or_estimates_rows():
    small = describe_file(io.BytesIO(b'id,note\n1,"two\nlines"\n2,x\n'), "s.csv")
    assert small.facts["rows"] == 2 and small.facts["columns"] == ["id", "note"] and "rows_estimate" not in small.facts
    body = b"id,name,score\n" + b"".join(b"%06d,name-%06d,0.5\n" % (i, i) for i in range(40_000))
    big = describe_file(io.BytesIO(body), "big.csv")
    assert big.facts["rows_estimate"] == "estimate" and abs(big.facts["rows"] - 40_000) < 400
    assert big.summary.startswith("≈ 40,000 rows × 3 columns")
    packed = describe_file(io.BytesIO(gzip.compress(body)), "big.csv.gz")
    assert packed.compression == "gz" and packed.facts["rows_estimate"] == "at least"
    assert 5_000 < packed.facts["rows"] < 40_000 and packed.summary.startswith(f"{packed.facts['rows']:,}+ rows")
    text = describe_file(io.BytesIO(b"a\nb\nc"), "notes.txt")
    assert text.facts == {"lines": 3} and text.summary == "3 lines"
    assert describe_file(io.BytesIO(b""), "e.csv").skipped == "empty"


def test_describe_file_says_when_the_name_is_wrong():
    page = describe_file(io.BytesIO(b"<!DOCTYPE html>\n<html>Access denied</html>"), "report.pdf")
    assert (page.named, page.format, page.facts["starts_with"]) == ("pdf", "text", "<!DOCTYPE html>")
    assert page.summary == "text, not a PDF · 2 lines"
    parquet = describe_file(io.BytesIO(to_bytes(pq.write_table, TABLE)), "export.csv")
    assert (parquet.named, parquet.format, parquet.facts["rows"]) == ("csv", "parquet", 50)
    word = describe_file(io.BytesIO(docx_bytes()), "attachment-7")  # no extension: not a wrong name
    assert word.format == "docx" and word.named is None
    gz = describe_file(io.BytesIO(b"plain\n"), "log.txt.gz")
    assert gz.compression is None and "isn't gz-compressed" in gz.notes[0] and gz.facts["lines"] == 1


def test_describe_file_without_its_packages(monkeypatch):
    monkeypatch.setitem(sys.modules, "pypdf", None)
    monkeypatch.setitem(sys.modules, "pyarrow.parquet", None)
    pdf = describe_file(io.BytesIO(pdf_bytes("Hello")), "a.pdf")
    assert pdf.error == "Counting PDF pages needs `pypdf` (pip install pypdf)"
    parquet = describe_file(io.BytesIO(to_bytes(pq.write_table, TABLE)), "t.parquet")
    assert "pip install pyarrow" in parquet.error
    broken = describe_file(io.BytesIO(b"PK\x03\x04 not really a zip"), "b.docx")
    assert broken.error.startswith("BadZipFile")


def test_describe_file_with_a_password():
    pypdf_writer = pypdf.PdfWriter(clone_from=io.BytesIO(pdf_bytes("Secret", "Two")))
    pypdf_writer.encrypt("pw", algorithm="RC4-128")
    locked = to_bytes(lambda f: pypdf_writer.write(f))
    d = describe_file(io.BytesIO(locked), "l.pdf")
    assert d.facts["locked"] and d.summary == "needs a password"  # pypdf reads nothing more without it
    opened = describe_file(io.BytesIO(locked), "l.pdf", password="pw")
    assert "locked" not in opened.facts and opened.facts["text"] is True


def test_file_details(core, formats):
    report = core.file_details(uri_of(""))
    by_key = {d.key: d for d in report.files}
    assert len(report.files) == 30 and not report.truncated and report.requests == 30  # one 256 KB block each
    assert by_key["docs/report.pdf"].summary == '2 pages · 2.8 × 2.8 in · "Handbook"'
    assert by_key["docs/scan.pdf"].facts["text"] is False
    assert by_key["spark/part-00000"].format == "parquet" and by_key["spark/part-00000"].facts["rows"] == 50
    assert by_key["tables/book.xlsx"].facts["sheets"][1]["sheet"] == "second"
    assert by_key["models/model.safetensors"].facts["parameters"] == 9
    assert "pypdf couldn't read this PDF" in by_key["docs/broken.pdf"].error
    assert report.bytes_read == sum(d.size for d in report.files) and report.bytes_read == sum(
        d.bytes_read for d in report.files)
    df = report.to_df()
    assert list(df.columns[:6]) == ["key", "format", "size", "summary", "status", "problem"]
    assert df.set_index("key").loc["docs/report.pdf", "pages"] == 2
    pdfs = core.file_details(uri_of("docs/"), extensions="pdf", limit=2)
    assert [d.key for d in pdfs.files] == ["docs/broken.pdf", "docs/report.pdf"] and pdfs.truncated
    assert pdfs.uri == uri_of("docs/") and pdfs.filters == {"extensions": "pdf"}
    one = core.file_details(uri_of("docs/study.docx"))
    assert [d.key for d in one.files] == ["docs/study.docx"] and one.files[0].facts["words"] == 21


def test_file_details_reads_only_what_it_needs(core, aws):
    aws.create_bucket(Bucket="big")
    body = b"id,name\n" + b"".join(b"%07d,row\n" % i for i in range(400_000))  # 4.4 MB
    aws.put_object(Bucket="big", Key="t.csv", Body=body)
    aws.put_object(Bucket="big", Key="clip.mp4", Body=mp4_bytes(media=bytes(3 * MB)))
    aws.put_object(Bucket="big", Key="photo.png", Body=image_bytes_with(Image.new("RGB", (900, 600)), "PNG")
                   + bytes(2 * MB))
    report = core.file_details("s3://big/")
    by_key = {d.key: d for d in report.files}
    assert by_key["t.csv"].facts["rows_estimate"] == "estimate" and by_key["t.csv"].bytes_read == 256 * KB
    clip = by_key["clip.mp4"]  # its first block, then the last one, where the moov box is
    assert clip.facts["duration"] == 12.5 and 256 * KB < clip.bytes_read < 257 * KB
    assert by_key["photo.png"].facts["width"] == 900 and by_key["photo.png"].bytes_read == 256 * KB
    assert report.requests == 4 and report.bytes_read < MB


def test_file_details_stops_at_max_read_and_skips_archives(core, aws, monkeypatch):
    aws.create_bucket(Bucket="lots")
    for i in range(6):
        aws.put_object(Bucket="lots", Key=f"f{i}.csv", Body=b"a,b\n" + b"1,2\n" * 100_000)
    aws.put_object(Bucket="lots", Key="z/cold.pdf", Body=pdf_bytes("x"), StorageClass="GLACIER")
    report = core.file_details("s3://lots/", max_read="600KB", max_workers=1)
    skipped = [d.key for d in report.files if d.skipped == "max_read"]
    assert skipped == ["f3.csv", "f4.csv", "f5.csv"] and report.read_capped and report.bytes_read == 768 * KB
    assert [d.skipped for d in report.files if d.key == "z/cold.pdf"] == ["archived"]
    monkeypatch.setattr(streams, "DETAILS_FILE_MAX", 256 * KB)
    aws.put_object(Bucket="lots", Key="big.tar", Body=tar_bytes({f"m{i}": bytes(300 * KB) for i in range(4)}, "w"))
    tar = core.file_details("s3://lots/big.tar").files[0]
    assert tar.facts["files"] == 1 and tar.facts["files_estimate"] == "at least"
    assert tar.error == "stopped after reading 256.0 KB of it, the most read from one file"
    assert tar.summary.startswith("1+ file")


def test_file_details_when_reads_fail(core, formats, monkeypatch):
    real = core.client.get_object

    def get_object(**kwargs):
        if kwargs["Key"].endswith(".pdf"):
            raise ClientError({"Error": {"Code": "AccessDenied", "Message": "denied"}}, "GetObject")
        return real(**kwargs)

    monkeypatch.setattr(core.client, "get_object", get_object)
    report = core.file_details(uri_of("docs/"))
    errors = {d.key: d.error for d in report.files if d.error}
    assert errors == {key: "AccessDenied (needs s3:GetObject)"
                      for key in ("docs/broken.pdf", "docs/report.pdf", "docs/scan.pdf")}
    assert {d.key: d.facts["words"] for d in report.files if d.format == "docx"}["docs/study.docx"] == 21


# ----------------------------------------------------------------------------- UI


@pytest.fixture
def ui(core):
    return S3View(core, mode="text")


def run(capsys, fn, *args, **kwargs):
    fn(*args, **kwargs)
    return capsys.readouterr().out


def overview_reports(configs):
    """
    What core.bucket_reports gives the overview for these configs: each with a size from CloudWatch, the first the
    biggest.
    """
    reports = []
    for i, cfg in enumerate(configs):
        usage = s3mod.BucketMetrics(cfg.name, object_count=10, size_by_storage_type={"StandardStorage": (i + 1) * GB},
                                    as_of=datetime(2026, 11, 23, tzinfo=timezone.utc))
        reports.append(s3mod.BucketReport(s3mod.BucketInfo(cfg.name, region=cfg.region), cfg, usage))
    return reports


def overview_of(monkeypatch, ui, configs, account_block=None):
    monkeypatch.setattr(ui.core, "bucket_reports", lambda **kwargs: overview_reports(configs))
    monkeypatch.setattr(ui, "_account_block", lambda: account_block)
    monkeypatch.setattr(ui.core, "account_id", lambda: "123456789012")


def test_ui_overview_of_the_acme_buckets_leads_with_the_public_one(ui, capsys, monkeypatch):
    overview_of(monkeypatch, ui, acme_buckets(), account_block={})

    out = run(capsys, ui.overview)

    lines = out.splitlines()
    assert lines.index(">> acme-ml-data is open to anyone on the internet (!)") < lines.index(
        "-- 4 fixes clear all 7 warnings --")
    assert "Open to the internet: 1 bucket (!)   Need attention: 3 of 4 (!)" in out
    assert "  1  Stop sharing acme-ml-data with the internet (!)" in out
    assert "  2  Turn on Block Public Access for the account" in out
    assert "clears 3 warnings in 3 buckets: acme-ml-data, acme-eu-exports, sagemaker-us-east-1-123456789012" in out
    assert "✓ 1 bucket passes every check: acme-logs" in out
    grid = out[out.index("-- Buckets, worst first"):out.index("✓ 1 bucket")]
    assert [line.split()[0] for line in grid.splitlines()[3:]] == [
        "acme-ml-data", "acme-eu-exports", "sagemaker-us-east-1-123456789012",
    ]
    assert "policy('acme-ml-data')" in out.split("Next:")[1]


def test_ui_overview_of_healthy_buckets_says_so(ui, capsys, monkeypatch):
    on = {"BlockPublicAcls": True, "IgnorePublicAcls": True, "BlockPublicPolicy": True, "RestrictPublicBuckets": True}
    configs = [BucketConfig(name=name, region="us-east-1", encryption="AES256", versioning="Disabled")
               for name in ("alpha", "beta")]
    overview_of(monkeypatch, ui, configs, account_block=on)

    out = run(capsys, ui.overview)

    assert ">>" not in out and "fixes" not in out
    assert "Open to the internet: none   Need attention: none" in out
    assert "[ok] Every bucket passes these checks (2 buckets)." in out
    assert "-- Buckets, worst first" in out and "✓ 2 buckets pass every check: beta, alpha" in out


def test_ui_overview_says_what_it_could_not_read(ui, capsys, monkeypatch):
    cfg = BucketConfig(name="locked", region="us-east-1", versioning="Disabled",
                       errors={"encryption": "AccessDenied"})
    overview_of(monkeypatch, ui, [cfg], account_block={"A": True, "B": True})

    out = run(capsys, ui.overview)

    assert "Couldn't fully check: 1 bucket" in out
    assert "No problems found, but 1 bucket couldn't be fully read" in out
    grid_row = next(line for line in out.splitlines() if line.startswith("locked "))
    assert grid_row.split()[2:7] == ["No", "policy", "On", "(account)", "?"]


def test_ui_overview_with_no_buckets(ui, capsys, monkeypatch):
    overview_of(monkeypatch, ui, [])

    out = run(capsys, ui.overview)

    assert "All buckets (0)" in out and "Next:" not in out and "worst first" not in out


def test_ui_overview_grid_shows_the_worst_buckets_and_counts_the_rest(ui, capsys, monkeypatch):
    configs = [BucketConfig(name=f"plain-{i:02}", region="us-east-1", versioning="Disabled") for i in range(30)]
    overview_of(monkeypatch, ui, configs, account_block={})

    out = run(capsys, ui.overview)

    assert "and 5 more with problems" in out
    assert "clears 30 warnings in 30 buckets: plain-29, plain-28, plain-27, +27 more" in out


def test_ui_overview_html_draws_the_grid_and_the_fixes(core, monkeypatch):
    shown = []
    view = S3View(core, mode="html")
    overview_of(monkeypatch, view, acme_buckets(), account_block={})
    monkeypatch.setattr(view, "_show", shown.extend)

    view.overview()
    html = _render_html(shown, 50)

    assert '<div class="vd bad"><b>acme-ml-data is open to anyone on the internet</b>' in html
    assert '<div class="cgc bad" title="Statement PublicSamples lets anyone on the internet' in html
    assert '<div class="cgc warn" title="No default encryption.">None</div>' in html
    assert '<li class="bad"><span class="fx-n">1</span>' in html
    assert '<details class="cgp"><summary>1 bucket passes every check: acme-logs</summary>' in html
    assert "<script" not in html


def test_ui_text_reports(ui, capsys, aws):
    root = f"s3://{BUCKET}/"
    assert "S3 buckets (1)" in run(capsys, ui.buckets)
    out = run(capsys, ui.summary, root)
    for expected in (
        "Summary of s3://data-lake/",
        "File types",
        "Storage classes",
        "Largest",
        "GLACIER",
        "big/",
    ):
        assert expected in out
    assert "What takes the space, by folder:" in out and "  of " in out
    assert out.index("What takes the space") < out.index("-- Folders (depth 1) --")
    assert "📁 raw/" in run(capsys, ui.ls, root)
    tree = run(capsys, ui.tree, f"{root}raw/", depth=2)
    assert "2024/" in tree and "    01/" in tree
    assert "        events.csv" in tree and "events.csv.gz" in tree
    tree = run(capsys, ui.tree, f"{root}raw/", depth=2, files=1)
    assert "1 more file" in tree and "files=10)" in tree
    tree = run(capsys, ui.tree, f"{root}raw/", depth=1)
    assert "more in sub-folders" in tree and "events.csv" not in tree
    assert "events.csv" not in run(capsys, ui.tree, f"{root}raw/", depth=2, files=0)
    assert "big/file.bin" in run(capsys, ui.find, root, min_size="1MB")
    assert "big/file.bin" in run(capsys, ui.largest, root, 1)
    assert "Reclaimable" in run(capsys, ui.duplicates, root)
    assert "In sync" in run(capsys, ui.compare, f"{root}raw/", f"{root}raw/")
    assert "Noncurrent versions" in run(capsys, ui.versions, root)
    assert "Uploads" in run(capsys, ui.uploads, root)
    assert "source" in run(capsys, ui.head, f"{root}raw/2024/01/events.csv")
    assert "Schema" in run(capsys, ui.preview, f"{root}curated/table/part-0.parquet")
    assert '"nested"' in run(capsys, ui.preview, f"{root}curated/config.json")
    assert "00000000" in run(capsys, ui.preview, f"{root}docs/blob.bin")
    assert "https://" in run(capsys, ui.link, f"{root}docs/readme.md")
    assert "Block public access" in run(capsys, ui.bucket_info, BUCKET)


def test_ui_shows_times_in_the_zone_picked(ui, core, capsys):
    root = f"s3://{BUCKET}/"
    [big] = core.find(root, min_size="1MB")
    assert "Last modified (UTC)" in run(capsys, ui.find, root, min_size="1MB")
    assert set_timezone("Asia/Kolkata") == "IST"
    shown = big.last_modified.astimezone(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m-%d %H:%M")
    found = run(capsys, ui.find, root, min_size="1MB")
    assert "Last modified (IST)" in found and shown in found and "UTC" not in found
    assert re.search(rf"last_modified +{shown} IST", run(capsys, ui.head, f"{root}big/file.bin"))
    assert "Created (IST)" in run(capsys, ui.buckets)
    assert "summary(" in run(capsys, ui.help)


def test_ui_cost_policy_overview_what_if_deleted(ui, capsys, aws):
    root = f"s3://{BUCKET}/"
    assert "Est. cost / month" in run(capsys, ui.summary, root)
    assert "Est. $/month" in run(capsys, ui.bucket_info, BUCKET)
    assert "no bucket policy" in run(capsys, ui.policy, BUCKET)
    aws.put_bucket_policy(Bucket=BUCKET, Policy=json.dumps(policy_for(BUCKET)))
    out = run(capsys, ui.policy, BUCKET)
    assert (
        "lets anyone on the internet" in out
        and "Policy JSON" in out
        and "999988887777" in out
    )
    assert "Anyone on the internet can read files in s3://" in out
    assert "-- Access by principal (every statement merged) --" in out
    assert "another account 999988887777 · 1 role (!): Loader" in out
    assert "PublicRead" in run(capsys, ui.bucket_info, BUCKET)
    overview = run(capsys, ui.overview)
    assert "All buckets (1)" in overview
    assert f">> {BUCKET} is open to anyone on the internet (!)" in overview
    assert "3 fixes clear all 4 warnings" in overview and f"policy('{BUCKET}')" in overview
    assert "Buckets, worst first" in overview and "Public (!)" in overview
    what_if = run(capsys, ui.what_if, root, move_after=0, to="GLACIER")
    assert (
        "move to GLACIER" in what_if
        and '"StorageClass": "GLACIER"' in what_if
        and "under 128 KB" in what_if
    )
    small = run(
        capsys, ui.what_if, f"{root}raw/", move_after=0, to="GLACIER"
    )  # old enough, but all under 128 KB
    assert "under 128 KB" in small and "Nothing under this prefix" not in small
    assert "move_after= needs to=" in run(capsys, ui.what_if, root, move_after=30)
    assert "Versioning is off" in run(capsys, ui.deleted, root)
    aws.create_bucket(Bucket="versioned")
    aws.put_bucket_versioning(
        Bucket="versioned", VersioningConfiguration={"Status": "Enabled"}
    )
    aws.put_object(Bucket="versioned", Key="a.txt", Body=b"a")
    aws.delete_object(Bucket="versioned", Key="a.txt")
    deleted = run(capsys, ui.deleted, "s3://versioned/")
    assert "How to restore a file" in deleted and "Key='a.txt'" in deleted


def test_ui_previews_new_formats(ui, capsys, formats):
    model = run(capsys, ui.preview, uri_of("models/job-1/output/model.tar.gz"))
    assert "-- Files --" in model and "model.pth" in model and "Unpacked size" in model
    assert "-- Cells --" in run(capsys, ui.preview, uri_of("notebooks/explore.ipynb"))
    tensors = run(capsys, ui.preview, uri_of("models/model.safetensors"))
    assert (
        "Parameters: 9" in tensors
        and "layer.weight" in tensors
        and "-- Metadata --" in tensors
    )
    assert "https://" in run(capsys, ui.preview, uri_of("media/clip.mp3"))
    assert "Sheets: first, second" in run(
        capsys, ui.preview, uri_of("tables/book.xlsx")
    )
    assert "isn't gz-compressed" in run(capsys, ui.preview, uri_of("logs/app.log.gz"))
    assert "Codec: deflate" in run(capsys, ui.preview, uri_of("tables/t.avro"))
    word = run(capsys, ui.preview, uri_of("docs/study.docx"))
    assert "Words: 21" in word and "# Churn study\n\n## Data" in word and "plan | churn\npro | 11%" in word
    assert "-- Outline --" not in word and "-- First table --" not in word  # all of it shows, table in place
    short = run(capsys, ui.preview, uri_of("docs/study.docx"), n=2)
    assert "-- First 2 paragraphs --" in short and "-- Outline --" in short and "-- First table --" in short
    assert "document('s3://formats/docs/study.docx') shows all of it" in short
    assert "-- Slides --" in run(capsys, ui.preview, uri_of("docs/deck.pptx"))
    assert "old binary format" in run(capsys, ui.preview, uri_of("docs/old.doc"))
    pdf = run(capsys, ui.document, uri_of("docs/report.pdf"))
    assert "-- Page 1 --" in pdf and "Second page" in pdf and "Title: Handbook" in pdf
    deck = run(capsys, ui.document, uri_of("docs/deck.pptx"), pages=[3])
    assert "-- Slide 3: Highlights --" in deck and "Speaker notes:" in deck
    assert "- direct bullet\n- style bullet" in run(capsys, ui.document, uri_of("docs/study.docx"))
    assert "Stopped after 5 characters" in run(
        capsys, ui.document, uri_of("docs/report.pdf"), max_chars=5
    )
    assert "old binary format" in run(capsys, ui.document, uri_of("docs/old.doc"))


def test_ui_documents_as_pictures(ui, capsys, formats, monkeypatch):
    pdf = run(capsys, ui.preview, uri_of("docs/report.pdf"))
    assert "-- Pages 1–2 --" in pdf and "[Page 2: a picture (" in pdf and "-- Text of page 1 --\nHello S3" in pdf
    scan = run(capsys, ui.preview, uri_of("docs/scan.pdf"))
    assert "no text layer" in scan and "[Page 1: a picture" in scan and "Text of page 1" not in scan
    assert "document('s3://formats/docs/scan.pdf')   every page, scans drawn" in scan
    word = run(capsys, ui.preview, uri_of("docs/pictures.docx"))
    assert "Pictures: 3" in word and "[Picture chart.png, " in word and ": Churn by plan]" in word
    assert "[Picture diagram.emf, 108 B: EMF format, which browsers can't show]" in word
    scanned = run(capsys, ui.document, uri_of("docs/scan.pdf"))
    assert "No text layer" in scanned and "-- Page 2 --\n[Page 2: a picture" in scanned
    every = run(capsys, ui.document, uri_of("docs/report.pdf"), pictures=True)
    assert "[Page 1: a picture" in every and "-- Text of page 1 --\nHello S3" in every
    assert "a picture" not in run(capsys, ui.document, uri_of("docs/scan.pdf"), pictures=False)
    monkeypatch.setattr(file_commands, "_MAX_PICTURES", 1)
    capped = run(capsys, ui.document, uri_of("docs/scan.pdf"))
    assert "Drew 1 of the 2 pages without text" in capped
    assert "document('s3://formats/docs/scan.pdf', pages=[2], pictures=True) draws the next ones" in capped
    assert "Showed 1 of the 3 pictures" in run(capsys, ui.document, uri_of("docs/pictures.docx"))
    monkeypatch.setitem(sys.modules, "pypdfium2", None)
    missing = run(capsys, ui.document, uri_of("docs/scan.pdf"))
    assert "Seeing PDF pages as pictures needs `pypdfium2` (pip install pypdfium2)." in missing
    assert "-- Page 1 --\n\n[No text on this page (probably a scan)" in missing
    monkeypatch.setitem(sys.modules, "pypdf", None)
    neither = run(capsys, ui.document, uri_of("docs/report.pdf"))
    assert "[!] Reading PDF text needs `pypdf` (pip install pypdf).\n" in neither and "ImportError" not in neither


def test_ui_document_lays_out_a_pdfs_text(ui, capsys, aws, formats):
    aws.put_object(Bucket=FORMATS, Key="docs/quarterly.pdf", Body=layout_pdf(*REPORT_PAGES))
    uri = uri_of("docs/quarterly.pdf")
    out = run(capsys, ui.document, uri, pictures=False)
    assert ("-- Page 1 --\n\n## Quarterly report\n\nRevenue grew in every region this quarter, led by the storage "
            "business, where customers signed longer contracts.\n\n- Storage grew 12%.\n1. Hire forty engineers."
            "\n\nRegion Growth\n\n-- Page 2 --\n\nCosts rose more slowly.\n\n-- Page 3 --\n\n[No text on this page") in out
    assert "ACME - internal" not in out.split("Left out")[0]  # the running header and page numbers aren't in the text
    assert ("Left out what repeats at the top and bottom of the pages (“ACME - internal”, page numbers), so the text "
            "reads on; ui.core.read_document('s3://formats/docs/quarterly.pdf').text has every line.") in out
    assert ("Page 3 has no text (probably a scan): document('s3://formats/docs/quarterly.pdf', pages=[3], "
            "pictures=True) draws it.") in out
    drawn = run(capsys, ui.document, uri)  # the page without text is drawn, between the text of the others
    assert "-- Page 2 --\n\nCosts rose more slowly.\n\n-- Page 3 --\n[Page 3: a picture" in drawn
    every = run(capsys, ui.document, uri, pictures=True)  # every page drawn: no text laid out, nothing left out
    assert "## Quarterly report" not in every and "-- Text of page 1 --\nACME - internal" in every
    assert "Left out" not in every
    html = _render_html([_Flow([("page", 2), ("li", "2. Two"), ("li", "A bullet"), ("p", "a\nb")])], 0)
    assert '<div class="pg">Page 2</div><ul><li class="n">2. Two</li><li>A bullet</li></ul><p>a\nb</p>' in html
    assert ".s3a .flow li.n{list-style:none}" in html


def test_ui_duplicates(ui, capsys, aws, dupes):
    root = f"s3://{BUCKET}/"
    put_multipart(
        aws, "exports/original.bin", BODY
    )  # a copy of dupes/original.bin in a folder of its own
    out = run(capsys, ui.duplicates, root)
    for expected in (
        "Duplicate files in s3://data-lake/",
        "Duplicate groups: 2",
        "Redundant copies: 4",
        "read to compare contents",
        "exports/ holds only copies: its only file (100.0 KB)",
        "-- Folders with duplicated files --",
        "SHA-256",
        "Keep",
        "report.to_df()",
        "ui.core.find_duplicates('s3://data-lake/')",
    ):
        assert expected in out
    etag = run(capsys, ui.duplicates, root, method="etag", min_size="1KB")
    assert "Read to compare: nothing" in etag and "method='hash' reads them" in etag
    assert "find_duplicates('s3://data-lake/', method='etag', min_size='1KB')" in etag
    assert "files of at least 1.0 KB" in etag
    assert "No two files have the same size" in run(
        capsys, ui.duplicates, f"{root}docs/"
    )
    aws.put_object(Bucket=BUCKET, Key="unique/a.txt", Body=b"a" * 10)
    aws.put_object(Bucket=BUCKET, Key="unique/b.txt", Body=b"b" * 10)
    assert "all have different contents" in run(
        capsys, ui.duplicates, f"{root}unique/", max_read=None
    )
    assert "No files under this prefix" in run(
        capsys, ui.duplicates, f"{root}nothing-here/"
    )
    assert "method must be" in run(capsys, ui.duplicates, root, method="md5")


def test_ui_duplicates_without_read_permission(ui, capsys, dupes, monkeypatch):
    def denied(**kwargs):
        raise ClientError(
            {"Error": {"Code": "AccessDenied", "Message": "denied"}}, "GetObject"
        )

    monkeypatch.setattr(ui.core.client, "get_object", denied)
    out = run(capsys, ui.duplicates, dupes)
    assert (
        "Traceback" not in out
        and "AccessDenied (needs s3:GetObject)" in out
        and "Duplicate groups: 0" in out
    )


def test_ui_file_details(ui, capsys, formats):
    out = run(capsys, ui.file_details, uri_of(""))
    assert out.startswith("\nFile details in s3://formats/\n") and "30 files looked into" in out
    assert "PDFs without text: 1 (!)" in out and "Not read: 2 (!)" in out and "Table rows: 654" in out
    assert "[!] 1 PDF has no text on the first pages, probably scanned: docs/scan.pdf" in out
    assert "-- PDFs · 2 --" in out and "none: scanned?" in out and "Handbook" in out
    assert "-- Tables (≈ estimated from the first 256 KB, + at least) · 6 --" in out and "SNAPPY" in out
    assert "-- Not read · 2 --" in out and "-- Other files · 1 --" in out and "Author" in out
    assert "report = ui.core.file_details('s3://formats/')" in out
    assert "document('s3://formats/docs/scan.pdf')" in out and "the scanned pages, as pictures" in out
    one = run(capsys, ui.file_details, uri_of("docs/report.pdf"))
    assert "File details of s3://formats/docs/report.pdf" in one and "\nreport.pdf " in one
    assert "[ok] Nothing stood out" in one and "the PDF, page by page" in one
    few = run(capsys, ui.file_details, uri_of(""), pattern="*.docx", limit=1)
    assert "(the first 1 in key order) · pattern='*.docx'" in few and "Files: 1+" in few
    assert "file_details('s3://formats/', pattern='*.docx', limit=5)" in few
    assert "No files here that match" in run(capsys, ui.file_details, uri_of(""), extensions="xyz")


def test_ui_ls_details(ui, capsys, formats, monkeypatch):
    out = run(capsys, ui.ls, uri_of("docs/"), details=True)
    assert "looked inside 8 files" in out and "What's inside" in out
    assert '2 pages · 2.8 × 2.8 in · "Handbook"' in out and "3 slides · 18 words" in out
    assert "[!] 1 PDF has no text on the first pages" in out
    assert "file_details('s3://formats/docs/')" in out
    assert "What's inside" not in run(capsys, ui.ls, uri_of("docs/"))  # only when asked: it reads the files

    def denied(**kwargs):
        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "denied"}}, "GetObject")

    monkeypatch.setattr(ui.core.client, "get_object", denied)
    out = run(capsys, ui.ls, uri_of("docs/"), details=True)
    assert "Traceback" not in out and "couldn't read: AccessDenied (needs s3:GetObject)" in out
    assert "8 files couldn't be read, or not to the end" in out


def test_ui_download_and_ls_of_a_file(ui, capsys, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    one = run(capsys, ui.download, f"s3://{BUCKET}/raw/2024/01/events.csv")
    assert (
        "Downloaded s3://data-lake/raw/2024/01/events.csv" in one
        and "pd.read_csv('" in one
    )
    assert (tmp_path / "s3-downloads" / "events.csv").read_bytes() == CSV  # in the downloads folder
    assert "clean_downloads('events.csv')" in one and "downloads()" in one
    folder = run(capsys, ui.download, f"s3://{BUCKET}/raw/")
    assert "Files downloaded: 4" in folder and str(tmp_path / "s3-downloads" / "raw") in folder
    assert "clean_downloads('raw')" in folder
    assert "Already there: 4" in run(capsys, ui.download, f"s3://{BUCKET}/raw")
    archived = run(capsys, ui.download, f"s3://{BUCKET}/archive/")
    assert (
        "Download of s3://data-lake/archive/" in archived
        and "need a restore first" in archived
    )
    assert "No files under this folder" in run(
        capsys, ui.download, f"s3://{BUCKET}/nothing-here/"
    )
    monkeypatch.setattr(
        shutil, "disk_usage", lambda path: types.SimpleNamespace(free=10)
    )
    assert "Not enough disk space" in run(
        capsys, ui.download, f"s3://{BUCKET}/big/file.bin", "big.bin"
    )
    assert "That's a file, not a folder" in run(
        capsys, ui.ls, f"s3://{BUCKET}/raw/2024/01/events.csv"
    )


def test_ui_download_zip(ui, capsys, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    out = run(capsys, ui.download_zip, f"s3://{BUCKET}/raw/")
    for expected in (
        "Zip of s3://data-lake/raw/",
        "Can download: yes",
        "Zip size:",
        "right-click it",
        "-- Can this notebook make the zip? --",
        "✓ ok",
        "Read access",
    ):
        assert expected in out
    assert (tmp_path / "s3-downloads" / "raw.zip").exists() and "clean_downloads('raw.zip')" in out
    dry = run(capsys, ui.download_zip, f"s3://{BUCKET}/", max_size="1GB", dry_run=True)
    assert (
        "It can be downloaded" in dry
        and "download_zip('s3://data-lake/', max_size='1GB')" in dry
    )
    assert (
        "-- Left out --" in dry
        and "GLACIER" in dry
        and not (tmp_path / "s3-downloads" / "data-lake.zip").exists()
        and "clean_downloads" not in dry
    )
    over = run(capsys, ui.download_zip, f"s3://{BUCKET}/", max_size="1KB")
    assert (
        "Can download: no" in over
        and "over the size limit" in over
        and "✗ no" in over
        and "max_size='3MB'" in over
    )
    assert "nothing to zip" in run(
        capsys, ui.download_zip, f"s3://{BUCKET}/nothing-here/"
    )
    picks = [f"s3://{BUCKET}/raw/2024/01/events.csv", f"s3://{BUCKET}/raw/2024/02/", f"s3://{BUCKET}/docs/readme.md"]
    listed = run(capsys, ui.download_zip, picks, "picked", dry_run=True)
    assert "Zip of 2 files and 1 folder from s3://data-lake/" in listed
    assert "Run the same download_zip() call without dry_run=True to make the zip." in listed
    assert "Zip of 1 file from s3://data-lake/docs/" in run(capsys, ui.download_zip, picks[2:], dry_run=True)
    assert "ValueError" in run(
        capsys, ui.download_zip, f"s3://{BUCKET}/raw/", max_size="lots"
    )


def test_ui_downloads_and_clean_downloads(ui, capsys, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    home = tmp_path / "s3-downloads"
    empty = run(capsys, ui.downloads)
    assert f"in {home}" in empty and "Nothing downloaded yet" in empty and "made with the first download" in empty
    ui.download(f"s3://{BUCKET}/docs/readme.md")
    ui.download_zip(f"s3://{BUCKET}/raw/")
    capsys.readouterr()
    out = run(capsys, ui.downloads)
    for expected in ("Downloads: 2", "Files: 2", "Free disk:", "Nothing to tidy up", "readme.md", "raw.zip", "zip",
                     "clean_downloads(dry_run=True)", "clean_downloads(older_than='7d')",
                     "clean_downloads('raw.zip')"):
        assert expected in out
    dry = run(capsys, ui.clean_downloads, older_than="0s", dry_run=True)
    assert "Would delete 2 downloads" in dry and "Would free: " in dry
    assert "Nothing was deleted (dry_run=True): clean_downloads(older_than='0s') deletes these downloaded" in dry
    assert (home / "raw.zip").exists()
    one = run(capsys, ui.clean_downloads, "raw.zip")
    assert "Deleted 1 download" in one and "Kept: 1" in one and "the files are still in S3" in one
    assert not (home / "raw.zip").exists() and "downloads()" in one
    assert "No download named 'raw.zp'" in run(capsys, ui.clean_downloads, "raw.zp")
    assert "Nothing in the downloads folder was downloaded before" in run(capsys, ui.clean_downloads, older_than="7d")
    assert "Nothing was named; downloads() lists what's there." in run(capsys, ui.clean_downloads, [])
    every = run(capsys, ui.clean_downloads)
    assert "Deleted 1 download" in every and "readme.md" in every and sorted(p.name for p in home.iterdir()) == [
        ".gitignore"]
    assert "The downloads folder is empty." in run(capsys, ui.clean_downloads)

    here = S3View(ui.core, mode="text", downloads=".")  # sets core.downloads
    assert ui.core.downloads == "."
    out = run(capsys, here.downloads)
    assert "the notebook's own folder: they mix with your own files" in out and "-- In the downloads" not in out
    assert "won't empty it" in run(capsys, here.clean_downloads) and (home / ".gitignore").exists()


class FakeBar:
    """
    Records what _progress does with a tqdm bar.
    """

    made: list = []

    def __init__(self, **options):
        self.options, self.total, self.n, self.closed = (
            options,
            options["total"],
            0,
            False,
        )
        FakeBar.made.append(self)

    def update(self, count):
        self.n += count

    def close(self):
        self.closed = True


def test_progress_shows_one_tqdm_bar_at_a_time(ui, monkeypatch):
    FakeBar.made = []
    monkeypatch.setattr(viewmod, "_progress_bar_class", lambda notebook: FakeBar)
    with (
        ui._progress("Listing", unit="files") as tick,
        ui._progress("Reading", unit="B") as read,
    ):
        tick(1000)
        tick(2500)
        [listing] = FakeBar.made
        assert (
            listing.n == 2500
            and listing.total is None
            and "{n:,} files" in listing.options["bar_format"]
        )
        read(10, 100)
        assert listing.closed  # the reading bar took its place
        read(100, 100)
        read(5, 50)  # a new total starts a new bar
        _, first, second = FakeBar.made
        assert (
            first.closed
            and first.n == 100
            and first.options["unit"] == "B"
            and (second.n, second.total) == (5, 50)
        )
    assert all(bar.closed for bar in FakeBar.made)
    assert (
        second.total == 5
    )  # finished short of its total (files it couldn't read): not shown as a failure
    with pytest.raises(KeyboardInterrupt), ui._progress("Reading", unit="B") as read:
        read(5, 50)
        raise KeyboardInterrupt  # the notebook's stop button
    assert (
        FakeBar.made[-1].closed and FakeBar.made[-1].total == 50
    )  # left where it stopped
    FakeBar.made = FakeBar.made[:3]
    ui.progress = "off"
    with ui._progress() as tick:
        tick(5)
    assert len(FakeBar.made) == 3


def test_progress_without_tqdm(core, capsys, monkeypatch):
    clock = itertools.count(0, 1.0)
    monkeypatch.setattr(time, "monotonic", lambda: next(clock))
    monkeypatch.setattr(viewmod, "_progress_bar_class", lambda notebook: None)  # tqdm not installed
    for progress in ("auto", "plain"):
        ui = S3View(core, mode="text", progress=progress)
        with ui._progress("Reading", unit="B") as tick:
            tick(MB, 4 * MB)
            tick(2 * MB, 4 * MB)
        err = capsys.readouterr().err
        assert (
            "Reading... 2.0 MB of 4.0 MB (50%)" in err
            and "left" in err
            and err.endswith("\r")
        )
    with pytest.raises(ValueError, match="progress must be"):
        S3View(core, progress="fancy")


def test_ui_turns_errors_into_notes(ui, capsys):
    out = run(capsys, ui.head, f"s3://{BUCKET}/missing.csv")
    assert "[!]" in out and "not found" in out
    assert "NoSuchBucket" in run(capsys, ui.ls, "s3://no-such-bucket/")
    assert "ValueError" in run(capsys, ui.find, f"s3://{BUCKET}/", min_size="lots")


def test_ui_html_mode(core, monkeypatch):
    import IPython.display

    shown = []

    class Handle:
        def update(self, obj):
            pass

    def fake_display(obj, display_id=None):
        shown.append(obj.data)
        return Handle() if display_id else None

    monkeypatch.setattr(IPython.display, "display", fake_display)
    ui = S3View(core, mode="html")
    ui.summary(f"s3://{BUCKET}/")
    ui.preview(f"s3://{BUCKET}/raw/2024/01/events.csv")
    ui.overview()
    ui.what_if(f"s3://{BUCKET}/", move_after=0, to="GLACIER")
    aws = boto3.client("s3", region_name="us-east-1")
    aws.put_object(Bucket=BUCKET, Key="media/clip.mp3", Body=b"ID3")
    aws.put_object(
        Bucket=BUCKET, Key="media/model.tar.gz", Body=tar_bytes({"model.pth": b"w"})
    )
    ui.preview(f"s3://{BUCKET}/media/clip.mp3")
    ui.preview(f"s3://{BUCKET}/media/model.tar.gz")
    html_out = "".join(shown)
    assert (
        '<audio controls preload="metadata"><source src="https://' in html_out
        and "model.pth" in html_out
    )
    assert (
        '<div class="s3a theme-console">' in html_out
        and 'class="fill"' in html_out
        and "<table" in html_out
    )


def test_ui_without_ipython_or_an_optional_package(core, capsys, monkeypatch):
    monkeypatch.setitem(sys.modules, "IPython", None)
    monkeypatch.setitem(sys.modules, "IPython.display", None)
    ui = S3View(core, mode="html")
    out = run(capsys, ui.help)
    assert "Start here:" in out and "mode='html' only works in Jupyter" in out  # text, and why
    assert "only works in Jupyter" not in run(capsys, ui.help)  # said once
    clock = itertools.count(0, 1.0)
    monkeypatch.setattr(time, "monotonic", lambda: next(clock))
    monkeypatch.setattr(viewmod, "_progress_bar_class", lambda notebook: None)  # no tqdm either: the plain line
    with ui._progress("Reading", unit="B") as tick:
        tick(MB, 4 * MB)
        tick(2 * MB, 4 * MB)
    assert "Reading... 2.0 MB of 4.0 MB (50%)" in capsys.readouterr().err
    needs = _friendly_errors(lambda self: _require("no_such_pkg", "Drawing this"))
    assert run(capsys, needs, ui).strip() == "[!] Drawing this needs `no_such_pkg` (pip install no_such_pkg)."


def test_html_escapes_untrusted_keys():
    blocks = [
        _Title("<b>x</b>"),
        _Table(["Key"], [["<script>alert(1)</script>"]]),
    ]
    rendered = _render_html(blocks, 50)
    assert "<script>alert" not in rendered and "&lt;script&gt;" in rendered


def test_text_tables_cap_rows():
    table = _Table(["n"], [[str(i)] for i in range(10)])
    out = render._render_text([table], 3)
    assert "7 more rows" in out


def test_findings_panel_puts_warnings_first():
    found = [
        ("info", "a note"),
        ("warn", "call documents(status='FAILED') <b>now</b>"),
        ("info", "another"),
    ]
    text = render._render_text([_Findings(found)], 50)
    assert "-- Findings: 1 warning, 2 notes --" in text
    assert text.index("[!] call") < text.index("[i] a note") < text.index("[i] another")
    rendered = _render_html([_Findings(found)], 50)
    assert (
        '<span class="chip warn">1 warning</span><span class="chip info">2 notes</span>' in rendered
        and "&lt;b&gt;now&lt;/b&gt;" in rendered
    )
    assert rendered.index('class="fi warn"') < rendered.index("a note") < rendered.index("another")
    assert (
        '<code title="Click to select, then copy">documents(status=&#x27;FAILED&#x27;)</code>'
        in rendered
    )
    assert (
        render._render_text([_Findings([], empty="No issues found.")], 50).strip()
        == "[ok] No issues found."
    )
    assert render._render_text([_Findings([])], 50).strip() == ""


def test_prose_marks_commands_and_escapes_them():
    rendered = _prose(
        "run x('<script>alert(1)</script>') (see what_if), then aws s3api get-bucket-policy "
        "--bucket b --output json."
    )
    assert (
        "<script>" not in rendered
        and "x(&#x27;&lt;script&gt;alert(1)&lt;/script&gt;&#x27;)</code>" in rendered
    )
    assert "(see what_if)" in rendered  # a word in brackets isn't a call
    assert ">aws s3api get-bucket-policy --bucket b --output json</code>." in rendered
    assert _prose("plain text") == "plain text"


def test_call_formats_next_steps():
    from decimal import Decimal

    assert _call("tree", "s3://b/", depth=2) == "tree('s3://b/', depth=2)"
    assert _call("more") == "more()"
    assert (
        _call(
            "scan", "t", where={"n": Decimal("42"), "r": ("between", Decimal("1.5"), 2)}
        )
        == "scan('t', where={'n': 42, 'r': ('between', 1.5, 2)})"
    )
    assert _call("x", (1,), [2]) == "x((1,), [2])"


def test_render_tones_pills_scroll_folds_and_next():
    blocks = [
        _Cards([("Encryption", "none", "warn"), ("Objects", "12")]),
        _Table(
            ["Status", "N"],
            [[_Tone("FAILED", "bad"), _Tone("3", "warn")]] * 35,
        ),
        _Table(["Tag", "Value"], [["env", "prod"]], title="Tags", collapsed=True),
        _Table(["Call"], [["query('t', 1)"]], code_cols=(0,)),
        _Text("{}", title="JSON", code=True),
        _Next([("summary('s3://b/')", "what's in it"), ("more()", "")]),
    ]
    rendered = _render_html(blocks, 50)
    assert (
        'class="card warn"' in rendered
        and '<div class="card"><div class="l">Objects' in rendered
    )
    assert (
        '<span class="pill bad">FAILED</span>' in rendered
        and '<td class="n"><span class="pill warn">3</span>' in rendered
    )
    assert 'class="tw scroll"' in rendered  # 35 rows: a scroll box with a sticky header
    assert '<details class="sec"><summary>Tags (1)</summary>' in rendered
    assert (
        '<td class="c"><code' in rendered
        and '<pre class="code"' in rendered
        and 'class="copy"' in rendered
    )
    assert (
        '<span class="nl">Next</span>' in rendered
        and '<span class="badge">🪣 S3</span>' not in rendered
    )
    assert '<span class="badge">🪣 S3</span>' in _render_html(
        [_Title("Summary")], 50
    )
    text = render._render_text(blocks, 50)
    assert (
        "Encryption: none (!)   Objects: 12" in text
        and "FAILED" in text
        and "pill" not in text
    )
    assert "Next:\n  summary('s3://b/')   what's in it\n  more()" in text


def test_text_tables_say_how_to_see_hidden_rows():
    rows = [[str(i)] for i in range(10)]
    assert (
        "7 more rows not shown (the view shows 3; ui.max_rows = 0 shows all)"
        in render._render_text([_Table(["n"], rows)], 3)
    )
    assert render._render_text([_Table(["n"], rows, max_rows=4)], 3).endswith(
        "6 more rows not shown"
    )


def test_sort_keys_read_human_units():
    key = render._sort_key
    assert key("900.0 MB") < key("1.5 GB") < key("2.0 TB")
    assert key("-$3.00") < key("<$0.01") < key("$0.02") < key("$1,234")
    assert key("just now") < key("5m ago") < key("3d ago") < key("2mo ago") < key("1y ago")
    assert key("12.5%") < key("80%") and key("40+") == key("40") and key("1 of 3") == key("1")
    assert key("epoch-2.pt") < key("epoch-10.pt") and key("Alpha") < key("beta")
    assert key("2024-05-01 10:00") < key("2025-01-01 09:00") and key("📁 b/") == key("b/")
    assert key("") is None and key("-") is None
    assert render._ranks([(0, 2), (0, 1), None, (0, 2)]) == ([1, 0, 4, 1], [0, 2, 4, 0])  # ties share; empty last
    assert render._sort_kind(["3d ago", "1y ago"], [(0, 1.0), (0, 2.0)]) == "age"
    assert render._sort_kind(["1 KB", "2 KB"], [(0, 1.0), (0, 2.0)]) == "number"


def test_html_tables_sort_filter_and_pick_columns():
    rows = [[f"logs/app/2026/part-{i}.json", f"{i + 1}.0 MB", "GLACIER" if i % 3 else "STANDARD"] for i in range(8)]
    report = _Report(50, root="s3a")
    rules = report.rules
    html_out = render._table_html(
        _Table(["Key", "Size", "Storage class"], rows, title="Files", path_cols=(0,)), report)
    assert html_out.startswith('<form class="tbl" method="dialog" autocomplete="off">')
    assert '<th class="srt k1 n"><label class="o1" title="Sort: largest first">' in html_out
    assert '<label class="o2" title="Sort: smallest first" hidden="hidden">' in html_out
    assert '<th class="srt k0"><label class="o1" title="Sort: A to Z">' in html_out
    biggest = html_out.index("part-7.json")
    assert html_out.rindex("--d1:0", 0, biggest) > html_out.rindex("<tr", 0, biggest)  # largest first: place 0
    # storage class: a filter, most rows first, with the CSS rule that hides the other rows
    assert '<select class="f2"><option class="all" selected>All</option><option class="v0">GLACIER (5)</option>' in (
        html_out)
    assert ".s3a form.tbl:has(.f2 .v0:checked) tbody tr:not(.f2v0){display:none}" in rules
    assert 'class="f2v1"' in html_out and "rows match" in html_out
    # columns menu, and the controls stay hidden where the stylesheet is stripped
    assert '<input type="checkbox" class="cv2" checked>Storage class</label>' in html_out
    assert ".s3a form.tbl:has(.cv2:not(:checked)) tr>:nth-child(3){display:none}" in rules
    assert '<div class="tb" hidden="hidden">' in html_out and ' hidden>' not in html_out
    # a key: its type's icon, its folder dimmed, the name whole, the full key on hover
    assert ('<td class="p" title="logs/app/2026/part-0.json"><span class="pl"><span class="pi">📋</span>'
            '<span class="pd">logs/app/2026/</span><span class="pn">part-0.json</span></span></td>') in html_out
    icons = {key: render._file_icon(key) for key in (
        "a.csv.gz", "b.snappy.parquet", "model.tar.gz", "r.pdf", "w.docx", "m.safetensors", "p.png", "README", "x.weird",
        "raw/")}
    assert icons == {"a.csv.gz": "📊", "b.snappy.parquet": "📊", "model.tar.gz": "📦", "r.pdf": "📕", "w.docx": "📘",
                     "m.safetensors": "🧠", "p.png": "🖼️", "README": "📄", "x.weird": "📄", "raw/": "📁"}
    assert '<span class="pi">📁</span><span class="pn">raw/</span>' in render._path_html("raw/")
    assert render._path_html("-") == '<span class="pl"><span class="pn">-</span></span>'  # a missing key gets none
    long_name = "x/" + "n" * 70 + ".parquet"
    assert 'class="pd" style="max-width:12ch"' in render._path_html(long_name)  # a long name leaves the folder less room
    assert render._path_html("📁 raw/") == '<span class="pl"><span class="pi">📁</span><span class="pn">raw/</span></span>'
    assert '<span class="pd">Reports 2024/</span><span class="pn">q1 summary.pdf</span>' in render._path_html(
        "Reports 2024/q1 summary.pdf\n… and 3 more")
    assert render._path_html("… and 3 more") == '<span class="pl"><span class="pn">… and 3 more</span></span>'
    # small tables, tree tables and lists of commands stay plain
    assert "<form" not in render._table_html(_Table(["Tag", "Value"], [["a", "1"], ["b", "2"]]), _Report(50))
    tree = render._table_html(_Table(["Folder", "Objects"], [["a/", "1"], ["  b/", "2"], ["c/", "3"]], tree=True),
                              _Report(50))
    assert "srt" not in tree
    rendered = _render_html([_Table(["Key", "Size", "Storage class"], rows)], 50)
    assert rendered.index("<style>.s3a form.tbl:has(") < rendered.index("<form")  # its rules ship with it


def test_text_tables_keep_file_names():
    key = "raw/events/year=2026/month=09/day=01/hour=05/source=mobile-app/region=us-east-1/part-00001-c000.parquet"
    out = render._render_text([_Table(["Key", "Note"], [[key, "x" * 120]], path_cols=(0,))], 50)
    assert "…/" in out and "part-00001-c000.parquet" in out and "raw/events" not in out
    assert "x" * 89 + "…" in out  # other columns are still cut at the end
    assert render._clip_path("a/b.csv") == "a/b.csv"


def test_findings_read_as_headline_and_points():
    html_out = render._finding_html(
        "info", "586.2 GB hasn't changed in 90+ days. If it's rarely read, tiering could cut cost. "
                "In STANDARD_IA it would cost about $6.15/month less (see what_if).")
    assert html_out.startswith('<div class="fi info"><div class="hd">586.2 GB hasn&#x27;t changed in 90+ days</div>')
    assert '<ul class="dt"><li>If it&#x27;s rarely read' in html_out and '<span class="m">$6.15/month</span>' in html_out
    colon = render._finding_html("warn", "The disk doesn't have room: the zip needs 2 GB and 1 GB is free.")
    assert '<div class="hd">The disk doesn&#x27;t have room</div><div class="dt">The zip needs 2 GB' in colon
    assert render._split_lead("Check it: find('s3://b/a: b. C') lists them.") == (
        "Check it", ":", "find('s3://b/a: b. C') lists them.")  # never inside a command
    assert render._split_lead("Something went wrong (RuntimeError: boom). Click it again.") == (
        "Something went wrong (RuntimeError: boom)", ".", "Click it again.")  # nor inside brackets
    assert render._prose_sentences("A (e.g. Foo. Bar) b. C d.") == ["A (e.g. Foo. Bar) b.", "C d."]
    assert render._capitalized("invoices/a.pdf is scanned") == "invoices/a.pdf is scanned"
    assert '<div class="hd">&lt;b&gt;x&lt;/b&gt; is bad</div>' in render._finding_html("warn", "<b>x</b> is bad: really")
    assert render._lead("Showing the first 500 entries; pass limit= for more.") == (
        '<span class="ld">Showing the first 500 entries;</span> pass limit= for more.')
    assert render._lead("No objects under this prefix.") == "No objects under this prefix."


def test_ui_help_groups_every_command(ui, capsys):
    out = run(capsys, ui.help)
    assert set(_commands(S3View)) == {
        name for names in S3View._GROUPS.values() for name in names
    }  # a new command needs a group
    assert (
        "Start here:" in out
        and "-- 📂 Explore a folder --" in out
        and "-- Other --" not in out
    )
    assert (
        "summary(uri, *, top_n=10, folder_depth=1, limit=None)" in out
        and "'str'" not in out
        and "->" not in out
    )
    out = run(capsys, ui.help, "what_if")
    assert (
        "what_if(uri, *, move_after=None" in out
        and "what_if(uri, delete_after=365)" in out
    )
    assert run(capsys, ui.help, ui.ls).startswith("\nls(uri, *, limit=500, details=False)")
    assert "Did you mean 'summary'?" in run(capsys, ui.help, "sumary")


def test_ui_next_steps_are_filled_in(ui, capsys, aws):
    root = f"s3://{BUCKET}/"
    out = run(capsys, ui.summary, root)
    assert f"tree('{root}')" in out and f"duplicates('{root}')" in out
    assert f"summary('{root}')" in run(capsys, ui.bucket_info, BUCKET)
    assert f"preview('{root}big/file.bin')" in run(capsys, ui.largest, root, 1)
    out = run(capsys, ui.ls, root)
    assert f"summary('{root}')" in out and f"ls('{root}archive/')" in out


def test_reports_give_their_tables_for_pandas(ui, capsys, dupes):
    uri = f"s3://{BUCKET}/"
    run(capsys, ui.summary, uri)
    data = ui.data()
    assert data.names == ["folders", "file_types", "storage_classes", "size_bands", "ages", "largest"]
    assert data.again == f"data('summary', '{uri}')"
    folders = data["folders"]
    assert folders.size_bytes.is_monotonic_decreasing and folders.share_of_size.sum() == pytest.approx(1.0)
    largest = data["largest"]
    assert largest.loc[0, "key"] == "big/file.bin" and largest.loc[0, "uri"] == f"s3://{BUCKET}/big/file.bin"
    assert largest.loc[0, "size_mb"] == pytest.approx(2.0) and largest.loc[0, "est_monthly_usd"] > 0

    ls_out = run(capsys, ui.ls, f"{uri}raw/2024/01/")
    assert "-- This report as data (pandas, Excel) --" in ls_out
    assert list(ui.data()["entries"].file_name) == ["events-copy.csv", "events.csv"]

    run(capsys, ui.find, uri, pattern="*.csv")
    assert set(ui.data()["files"].key) == {"archive/old.csv", "raw/2024/01/events-copy.csv", "raw/2024/01/events.csv"}
    assert ui.data().source == f"find('{uri}', pattern='*.csv')"
    run(capsys, ui.largest, uri, 2)
    assert ui.data().again == f"data('largest', '{uri}', 2)" and len(ui.data()["files"]) == 2
    run(capsys, ui.duplicates, f"{uri}dupes/")
    duplicates = ui.data()
    assert duplicates.names == ["groups", "copies"]
    assert set(duplicates["copies"].role) == {"keep", "copy"}


def test_a_preview_gives_the_file_rows_and_other_reports_their_own(ui, capsys, tmp_path, monkeypatch):
    uri = f"s3://{BUCKET}/curated/table/part-0.parquet"
    data = ui.data("preview", uri, 5)
    assert capsys.readouterr().out == "" and data.again == f"data('preview', '{uri}', 5)"
    rows = data["rows"]
    assert list(rows.columns) == ["id", "value"] and len(rows) == 5 and rows.value.iloc[-1] == 6.0
    assert f"ui.core.read_df('{uri}')" in str(data.guide("rows"))
    assert "This report as data" not in run(capsys, ui.preview, f"s3://{BUCKET}/docs/readme.md")
    monkeypatch.chdir(tmp_path)
    ui.data("compare", f"s3://{BUCKET}/raw/2024/01/", f"s3://{BUCKET}/raw/2024/02/")
    ui.to_excel()
    assert "Saved Compare prefixes as a workbook" in capsys.readouterr().out
    book = openpyxl.load_workbook(next((tmp_path / "aws-analyzer-exports").glob("s3-compare-*.xlsx")))
    assert book.sheetnames == ["Summary", "differences", "How to read"]


def test_the_explorer_pane_leaves_out_the_data_fold(ui):
    from aws_analyzer._kit.dataview import _DataGuide
    from aws_analyzer.s3.explorer.window import S3Explorer

    guide = _DataGuide(None, "ui.data()", "ui.to_excel()")
    kept = S3Explorer._trim(None, [_Title("Preview"), guide], "")
    assert kept == [_Title("Preview")]
