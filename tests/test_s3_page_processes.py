"""
Listing pages read in worker processes (s3/analyzer/page_processes.py): how many processes, a page read the way
botocore reads it with its keys decoded, and a listing through a real pool on moto giving what a plain client gives,
falling back to reading in place when the pool can't help.
"""

from __future__ import annotations

import boto3
import pytest
from moto import mock_aws

from aws_analyzer.s3.analyzer import page_processes
from aws_analyzer.s3.analyzer.fan_out import FanOutLister, ListingPlan
from aws_analyzer.s3.analyzer.page_processes import (
    MOST_PROCESSES,
    SMALL_PAGE_BYTES,
    PagePool,
    listing_processes,
    read_listing_page,
    with_page_processes,
)

BUCKET = "acme-lake"
ODD_KEYS = ["raw/a file.csv", "raw/100%.csv", "raw/é/b.json", "raw/a+b.txt"]
PAGE_XML = b"""<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
<Name>acme-lake</Name><Prefix>raw%2F</Prefix><KeyCount>2</KeyCount><MaxKeys>1000</MaxKeys>
<EncodingType>url</EncodingType><IsTruncated>false</IsTruncated>
<Contents><Key>raw/a%20file.csv</Key><LastModified>2026-03-01T10:20:30.000Z</LastModified>
<ETag>"abc"</ETag><Size>12</Size><StorageClass>STANDARD</StorageClass></Contents>
<Contents><Key>raw/100%25.csv</Key><LastModified>2026-03-02T00:00:00.000Z</LastModified>
<ETag>"def"</ETag><Size>7</Size><StorageClass>GLACIER</StorageClass></Contents>
<CommonPrefixes><Prefix>raw/sub%20dir/</Prefix></CommonPrefixes>
</ListBucketResult>"""


@pytest.mark.parametrize("setting, cpus, expected", [
    ("off", 8, 0),
    ("0", 8, 0),
    ("3", 8, 3),
    (" 12 ", 2, 12),
    ("lots", 4, 3),
    (None, 1, 0),
    (None, 4, 3),
    (None, 64, MOST_PROCESSES),
])
def test_how_many_processes_read_pages(monkeypatch, setting, cpus, expected):
    monkeypatch.delenv(page_processes.PROCESSES_ENV, raising=False)
    assert listing_processes(setting, cpus=cpus) == expected


def test_the_setting_comes_from_the_environment(monkeypatch):
    monkeypatch.setenv(page_processes.PROCESSES_ENV, "2")
    assert listing_processes(cpus=16) == 2


def test_a_page_is_read_as_botocore_reads_it_with_its_keys_decoded():
    page = read_listing_page(PAGE_XML, {})
    keys = [item["Key"] for item in page["Contents"]]
    assert keys == ["raw/a file.csv", "raw/100%.csv"]
    assert page["CommonPrefixes"] == [{"Prefix": "raw/sub dir/"}]
    assert page["Prefix"] == "raw/"
    assert "EncodingType" not in page
    assert page["Contents"][0]["LastModified"].isoformat() == "2026-03-01T10:20:30+00:00"
    assert page["Contents"][1]["StorageClass"] == "GLACIER" and page["Contents"][1]["Size"] == 7


class _Refusing(PagePool):
    """
    A pool whose processes never start, as on a machine that can't make them.
    """

    def _started(self):
        raise OSError("no processes here")


def test_a_pool_that_cant_start_reads_in_place_and_gives_up():
    pool = _Refusing(2)
    body = PAGE_XML + b" " * SMALL_PAGE_BYTES
    assert [item["Key"] for item in pool.read(body, {})["Contents"]] == ["raw/a file.csv", "raw/100%.csv"]
    assert not pool.is_working


def test_a_small_page_is_read_in_place():
    pool = _Refusing(2)
    assert pool.read(PAGE_XML, {})["KeyCount"] == 2
    assert pool.is_working


def test_a_client_is_left_alone_without_processes():
    client = boto3.client("s3", region_name="us-east-1")
    factory = client._endpoint._response_parser_factory
    assert with_page_processes(client, PagePool(0)) is client
    assert client._endpoint._response_parser_factory is factory


@pytest.fixture
def lake():
    with mock_aws():
        s3 = boto3.client("s3", region_name="us-east-1")
        s3.create_bucket(Bucket=BUCKET)
        keys = [f"raw/part-{i:05d}.parquet" for i in range(2_500)] + ODD_KEYS
        for key in keys:
            s3.put_object(Bucket=BUCKET, Key=key, Body=b"x")
        yield s3, keys


def test_a_listing_through_worker_processes_gives_what_a_plain_client_does(lake):
    s3, keys = lake
    pool = PagePool(2)
    pooled = with_page_processes(boto3.client("s3", region_name="us-east-1"), pool)
    try:
        page = pooled.list_objects_v2(Bucket=BUCKET, Prefix="raw/")
        plain = s3.list_objects_v2(Bucket=BUCKET, Prefix="raw/")
        assert page["Contents"] == plain["Contents"]
        assert page["NextContinuationToken"] == plain["NextContinuationToken"]
        assert pool.is_working and pool._pool is not None

        listed: list[str] = []
        listing = FanOutLister(pooled, workers=4).run(
            ListingPlan(BUCKET, "raw/"), on_page=lambda page: listed.extend(item["Key"] for item in page.contents)
        )
        assert listing.complete
        assert sorted(listed) == sorted(keys)
        assert pool.is_working
    finally:
        pool.close()


def test_errors_are_still_read_by_botocore(lake):
    pool = PagePool(2)
    pooled = with_page_processes(boto3.client("s3", region_name="us-east-1"), pool)
    try:
        with pytest.raises(pooled.exceptions.NoSuchBucket):
            pooled.list_objects_v2(Bucket="not-there")
    finally:
        pool.close()
