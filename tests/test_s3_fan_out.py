"""
The S3 browser's listings on many threads: where a range of keys is cut (key_ranges, pure), the FanOutLister on moto
(every key once, whatever the layout, carrying on from what a limited run left), and the server's listing and search
jobs (POST /api/s3/listing, /api/s3/search).
"""

from __future__ import annotations

import json
import threading

import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from botocore.utils import parse_timestamp

from aws_analyzer.s3 import S3Analyzer
from aws_analyzer.s3.analysis.key_ranges import KeyAlphabet, KeyRange, key_after, split_key, varies_at
from aws_analyzer.s3.analyzer.fan_out import FanOutLister, ListingPlan
from aws_analyzer.s3.analyzer.fast_listing import fast_timestamp
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

BUCKET = "acme-lake"
TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}


@pytest.mark.parametrize("low, high, floor", [
    ("", None, 0),
    ("raw/", None, 4),
    ("part-00999", None, 0),
    ("part-00999", "part-05", 0),
    ("a", "c", 0),
    ("a", "b", 0),
    ("abc", "abd", 0),
    ("x/é", None, 2),
    ("raw/~~", None, 4),
])
def test_a_cut_falls_after_the_low_key_and_before_the_high_one(low, high, floor):
    cut = split_key(low, high, floor=floor)
    assert cut is not None and cut > low and cut.startswith(low[:floor])
    assert high is None or cut < high


def test_no_cut_when_there_is_no_room():
    assert split_key("a", "a ") is None
    assert split_key("b", "a") is None


def test_an_open_range_is_cut_where_its_keys_count_up():
    first, last = "part-00000", "part-00999"
    assert varies_at(first, last) == 7
    assert split_key(last, None, varies=varies_at(first, last)) == "part-5"
    assert split_key(last, "part-5", varies=7) == "part-2"
    assert split_key("d/2026/01/12/06/f8.json", "d/7", floor=2, varies=11) == "d/2026/01/5"
    assert split_key("part-00999", "part-01", varies=7) is None
    assert varies_at("a", "a") is None and varies_at("ab", "abc") == 2


def test_after_a_folder_a_listing_skips_everything_in_it():
    assert key_after("raw/b/", delimited=True) == "raw/b0"
    assert "raw/b/zzz" < key_after("raw/b/", delimited=True)
    assert key_after("raw/b/", delimited=False) == "raw/b/"
    assert KeyRange("a", "m").holds("m") and not KeyRange("a", "m").holds("n") and KeyRange("a").holds("zz")


def test_the_alphabet_holds_the_characters_of_names_without_their_extension():
    alphabet = KeyAlphabet(floor=5)
    alphabet.add("data/0d3a.parquet")
    alphabet.add("data/sub.dir/7f")
    assert alphabet.between(ord("0"), ord("z")) == ["3", "7", "a", "b", "d", "f", "i", "r", "s", "u"]
    assert "q" not in alphabet.seen and "p" not in alphabet.seen


def test_with_an_alphabet_a_cut_lands_on_a_character_the_keys_use():
    alphabet = KeyAlphabet(floor=5)
    for key in ("data/0d3a158e", "data/4c9f02aa", "data/7b11e0d3", "data/9eaf4c21"):
        alphabet.add(key)
    cut = split_key("data/0d3a158e", "data/f", floor=5, varies=5, alphabet=alphabet)
    assert cut is not None and "data/0d3a158e" < cut < "data/f"
    assert all(character in alphabet.seen for character in cut[5:])
    assert split_key("data/0d3a158e", "data/f", floor=5, varies=5) != cut


def test_the_threads_never_outnumber_the_clients_connections(s3):
    assert FanOutLister(s3).workers == 10
    assert FanOutLister(s3, workers=4).workers == 4


def test_fast_dates_are_the_moments_botocore_reads():
    for text in ("2026-01-01T09:30:00.000Z", "2026-03-04T05:06:07Z", "Wed, 21 Oct 2015 07:28:00 GMT", "1700000000"):
        assert fast_timestamp(text) == parse_timestamp(text)


def test_the_listing_client_reads_the_same_listing_with_quick_dates(s3):
    core = S3Analyzer()
    listing = core.listing_client()
    assert listing is core.listing_client() and listing is not core.client
    assert listing.meta.region_name == core.client.meta.region_name
    page = listing.list_objects_v2(Bucket=BUCKET)
    assert page["KeyCount"] == 0
    _put(s3, ["a.txt"])
    item = listing.list_objects_v2(Bucket=BUCKET)["Contents"][0]
    assert item["LastModified"] == s3.list_objects_v2(Bucket=BUCKET)["Contents"][0]["LastModified"]
    assert S3Analyzer(client=s3).listing_client() is s3


@pytest.fixture
def s3():
    with mock_aws():
        client = boto3.client("s3", region_name="us-east-1")
        client.create_bucket(Bucket=BUCKET)
        yield client


def _put(client, keys):
    for key in keys:
        client.put_object(Bucket=BUCKET, Key=key, Body=b"x")


def _listed(client, prefix, *, delimited, stop=None, **more):
    keys, prefixes = [], []

    def take(page):
        keys.extend(item["Key"] for item in page.contents)
        prefixes.extend(page.prefixes)

    plan = ListingPlan(BUCKET, prefix, delimited=delimited, **more)
    result = FanOutLister(client, workers=8).run(plan, stop=stop, on_page=take)
    return keys, prefixes, result


def test_every_key_is_listed_once_by_many_threads(s3, monkeypatch):
    monkeypatch.setattr("aws_analyzer.s3.analyzer.fan_out.PAGE_KEYS", 7)
    expected = [f"logs/part-{i:05d}.json" for i in range(230)] + [f"logs/Z{i}" for i in range(5)] + ["logs/é.txt"]
    _put(s3, expected + ["other/x.txt", "logs0"])
    keys, prefixes, result = _listed(s3, "logs/", delimited=False)
    assert sorted(keys) == sorted(expected) and len(keys) == len(set(keys)) and not prefixes
    assert result.complete and result.remaining == [] and result.listed == len(expected)
    assert result.requests > len(expected) // 7


def test_a_folder_level_listing_gives_each_subfolder_once(s3, monkeypatch):
    monkeypatch.setattr("aws_analyzer.s3.analyzer.fan_out.PAGE_KEYS", 3)
    files = [f"lake/f{i:03d}.csv" for i in range(40)]
    _put(s3, files + [f"lake/{name}/x{i}" for name in ("a", "b", "q", "z9") for i in range(6)])
    keys, prefixes, result = _listed(s3, "lake/", delimited=True)
    assert sorted(keys) == files and sorted(set(prefixes)) == ["lake/a/", "lake/b/", "lake/q/", "lake/z9/"]
    assert result.complete


def test_a_limited_listing_carries_on_from_what_it_left(s3, monkeypatch):
    monkeypatch.setattr("aws_analyzer.s3.analyzer.fan_out.PAGE_KEYS", 5)
    expected = [f"big/{i:04d}" for i in range(120)]
    _put(s3, expected)
    keys, _, first = _listed(s3, "big/", delimited=False, most=30)
    assert not first.complete and first.remaining and 30 <= len(keys) < 120
    more, _, second = _listed(s3, "big/", delimited=False, ranges=first.remaining)
    assert second.complete and sorted(set(keys + more)) == expected


def test_a_stopped_listing_ends_and_says_what_it_left(s3):
    _put(s3, [f"s/{i}" for i in range(20)])
    stop = threading.Event()
    stop.set()
    keys, _, result = _listed(s3, "s/", delimited=False, stop=stop)
    assert keys == [] and not result.complete and result.remaining[0].start_after == "s/"


def test_an_empty_folder_lists_nothing(s3):
    keys, prefixes, result = _listed(s3, "nothing/", delimited=False)
    assert keys == prefixes == [] and result.complete


@pytest.fixture
def client(s3):
    _put(s3, [f"raw/events/part-{i:04d}.csv" for i in range(30)] + ["raw/top.json", "raw/notes/readme.md",
                                                                    "other/part-0007.csv"])
    return TestClient(create_app(ReportRunner(Settings(region="us-east-1")), TOKEN))


def _events(client, job_id):
    with client.stream("GET", f"/api/jobs/{job_id}/events?token={TOKEN}") as stream:
        body = "".join(stream.iter_text())
    events, kind = [], ""
    for line in body.splitlines():
        if line.startswith("event: "):
            kind = line[len("event: "):]
        elif line.startswith("data: "):
            events.append((kind, json.loads(line[len("data: "):])))
    return events


def _entries(events, kind):
    return [entry for each, data in events if each == kind for entry in data["entries"]]


def test_the_rest_of_a_folder_comes_as_a_job_kept_out_of_the_jobs_list(client):
    first = client.get("/api/s3/folder", params={"uri": f"s3://{BUCKET}/raw/events/"}, headers=HEADERS).json()
    assert first["after"] == "raw/events/part-0029.csv"
    job = client.post("/api/s3/listing", json={"uri": f"s3://{BUCKET}/raw/events/"}, headers=HEADERS).json()
    events = _events(client, job["id"])
    names = [entry["name"] for entry in _entries(events, "entries")]
    assert sorted(names) == [f"part-{i:04d}.csv" for i in range(30)]
    listed = next(data for kind, data in events if kind == "listed")
    assert listed["complete"] and listed["remaining"] == [] and events[-1] == ("done", events[-1][1])
    assert client.get("/api/jobs", headers=HEADERS).json()["jobs"] == []

    after = client.post("/api/s3/listing", json={"uri": f"s3://{BUCKET}/raw/events/", "after": "raw/events/part-0019.csv"},
                        headers=HEADERS).json()
    assert len(_entries(_events(client, after["id"]), "entries")) == 10


def test_a_limited_listing_says_where_to_carry_on(client, monkeypatch):
    """
    With a key a page, the first page of every thread together can't hold the whole folder, so some is always left.
    """
    monkeypatch.setattr("aws_analyzer.s3.analyzer.fan_out.PAGE_KEYS", 1)
    job = client.post("/api/s3/listing", json={"uri": f"s3://{BUCKET}/raw/", "deep": True, "most": 1},
                      headers=HEADERS).json()
    listed = next(data for kind, data in _events(client, job["id"]) if kind == "listed")
    assert not listed["complete"] and listed["remaining"]
    rest = client.post("/api/s3/listing", json={"uri": f"s3://{BUCKET}/raw/", "deep": True,
                                                "ranges": listed["remaining"]}, headers=HEADERS).json()
    assert next(data for kind, data in _events(client, rest["id"]) if kind == "listed")["complete"]


def test_a_search_below_a_folder_sends_only_the_names_that_match(client):
    job = client.post("/api/s3/search", json={"uri": f"s3://{BUCKET}/raw/", "text": "part-000 .csv"},
                      headers=HEADERS).json()
    events = _events(client, job["id"])
    found = _entries(events, "found")
    assert sorted(entry["key"] for entry in found) == [f"raw/events/part-{i:04d}.csv" for i in range(10)]
    searched = next(data for kind, data in events if kind == "searched")
    assert searched["complete"] and searched["found"] == 10 and searched["scanned"] == 32 and not searched["capped"]

    folders = _events(client, client.post("/api/s3/search", json={"uri": f"s3://{BUCKET}/", "text": "notes"},
                                          headers=HEADERS).json()["id"])
    assert [(entry["kind"], entry["key"]) for entry in _entries(folders, "found")] == [("folder", "raw/notes/")]


def test_a_search_reads_regexes_and_kinds(client):
    regex = _events(client, client.post("/api/s3/search", json={"uri": f"s3://{BUCKET}/raw/", "text": r"/part-000[12]\./"},
                                        headers=HEADERS).json()["id"])
    assert sorted(entry["name"] for entry in _entries(regex, "found")) == ["part-0001.csv", "part-0002.csv"]

    folders = _events(client, client.post("/api/s3/search", json={"uri": f"s3://{BUCKET}/", "text": "is:folder"},
                                          headers=HEADERS).json()["id"])
    assert {entry["kind"] for entry in _entries(folders, "found")} == {"folder"}
    assert client.post("/api/s3/search", json={"uri": f"s3://{BUCKET}/", "text": "/[/"},
                       headers=HEADERS).status_code == 400


def _folder_search(client, uri, text, **more):
    asked = {"uri": uri, "text": text, **more}
    events = _events(client, client.post("/api/s3/search", json=asked, headers=HEADERS).json()["id"])
    return _entries(events, "found"), next(data for kind, data in events if kind == "searched")


def test_folders_are_searched_by_what_they_hold(client, monkeypatch):
    root = f"s3://{BUCKET}/"
    found, searched = _folder_search(client, root, "has:newer:4h", one_level=True)
    assert [(entry["key"], entry["files"]) for entry in found] == [("other/", 1), ("raw/", 32)]
    assert all(entry["kind"] == "folder" and entry["modified"] and entry["size"] for entry in found)
    assert searched["complete"] and searched["found"] == 2 and searched["scanned"] == 33

    deep, _ = _folder_search(client, root, "has:.csv files:>1")
    assert [entry["key"] for entry in deep] == ["raw/events/"]
    assert _folder_search(client, root, "is:folder older:4h")[0] == []

    monkeypatch.setattr("aws_analyzer.server.s3_listing.SEARCH_FOUND_MOST", 1)
    capped, said = _folder_search(client, root, "has:newer:4h")
    assert len(capped) == 1 and said["capped"] == "found"


def test_a_folder_search_cut_short_says_so(client, monkeypatch):
    monkeypatch.setattr("aws_analyzer.server.s3_listing.SEARCH_SCAN_MOST", 4)
    monkeypatch.setattr("aws_analyzer.s3.analyzer.fan_out.PAGE_KEYS", 2)
    _, searched = _folder_search(client, f"s3://{BUCKET}/", "files:>0")
    assert searched["capped"] == "scanned" and not searched["complete"]


def test_a_search_stops_at_the_most_matches_and_says_so(client, monkeypatch):
    monkeypatch.setattr("aws_analyzer.server.s3_listing.SEARCH_FOUND_MOST", 3)
    monkeypatch.setattr("aws_analyzer.s3.analyzer.fan_out.PAGE_KEYS", 2)
    events = _events(client, client.post("/api/s3/search", json={"uri": f"s3://{BUCKET}/", "text": ".csv"},
                                         headers=HEADERS).json()["id"])
    searched = next(data for kind, data in events if kind == "searched")
    assert len(_entries(events, "found")) == 3 and searched["capped"] == "found" and not searched["complete"]
    assert events[-1][1]["state"] == "done"


def test_listings_and_searches_that_cant_start_say_why(client):
    assert client.post("/api/s3/listing", json={"uri": ""}, headers=HEADERS).status_code == 400
    assert client.post("/api/s3/search", json={"uri": f"s3://{BUCKET}/", "text": "  "}, headers=HEADERS).status_code == 400
    assert client.post("/api/s3/search", json={"uri": "", "text": "x"}, headers=HEADERS).status_code == 400
    assert client.post("/api/s3/listing", json={"uri": f"s3://{BUCKET}/"}).status_code == 403
    ghost = _events(client, client.post("/api/s3/listing", json={"uri": "s3://ghost-bucket/"},
                                        headers=HEADERS).json()["id"])
    note = next(data for kind, data in ghost if kind == "note")
    assert note["code"] == "NoSuchBucket" and ghost[-1][1]["state"] == "failed"
