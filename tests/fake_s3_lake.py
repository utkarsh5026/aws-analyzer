"""
acme-warehouse, a bucket the size a team's really is, in moto: `seed(now)` makes it. Its files hold a few bytes each,
but list as the megabytes and gigabytes they stand for. Eighteen months of events nobody has touched since, model
checkpoints, orders with a backup that's behind and an export that repeats them, a report replaced every day with its
old versions kept, files deleted but still billed, and samples/, small real files whose insides are worth a look:
CSVs that don't all have the same columns, a scanned PDF, a locked name, pictures of two sizes.
"""

from __future__ import annotations

import io
import json
from datetime import datetime, timedelta

import boto3
from moto.core.models import DEFAULT_ACCOUNT_ID
from moto.s3.models import FakeKey, s3_backends

BUCKET = "acme-warehouse"
ROOT = f"s3://{BUCKET}/"
MB = 1024 * 1024
GB = 1024 * MB
MONTHS = 18
SCALE = 20
REPORT_VERSIONS = 45
ORDER_DAYS = 24


class _SizedKey(FakeKey):
    """
    A moto file that lists as bigger than its bytes, also in the copies moto makes to list versions.
    """

    __module__ = FakeKey.__module__
    listed_size: int

    def __setstate__(self, state: dict) -> None:
        super().__setstate__(state)
        self.contentsize = self.listed_size


class _Lake:
    """
    Puts files into the bucket and makes each list with the size and time it's given.
    """

    def __init__(self, now: datetime) -> None:
        self.now = now.replace(tzinfo=None)
        self.client = boto3.client("s3", region_name="us-east-1")
        self.client.create_bucket(Bucket=BUCKET)
        self.client.put_bucket_versioning(Bucket=BUCKET, VersioningConfiguration={"Status": "Enabled"})

    def put(self, key: str, *, days: float, size: int | None = None, body: bytes | None = None, **kwargs) -> None:
        """
        One file, changed `days` ago, SCALE times `size` when that's a MB or more; the same body in two places is the same file twice.
        """
        self.client.put_object(Bucket=BUCKET, Key=key, Body=key.encode() if body is None else body, **kwargs)
        self._newest(key).last_modified = self.now - timedelta(days=days)
        if size is not None:
            stored = self._newest(key)
            stored.__class__ = _SizedKey
            stored.listed_size = stored.contentsize = size * SCALE if size >= MB else size

    def delete(self, key: str, *, days: float) -> None:
        self.client.delete_object(Bucket=BUCKET, Key=key)
        self._newest(key).last_modified = self.now - timedelta(days=days)

    def _newest(self, key: str):
        return s3_backends[DEFAULT_ACCOUNT_ID]["aws"].buckets[BUCKET].keys.getlist(key)[-1]


def month_folder(now: datetime, months_ago: int) -> str:
    """
    The folder of the month that many calendar months before now's: '2026/11'. Going back 30 days at a time instead
    names a month with 31 days twice on some dates, and its files would be written over.
    """
    year, month = divmod(now.year * 12 + now.month - 1 - months_ago, 12)
    return f"{year}/{month + 1:02d}"


def _seed_events(lake: _Lake) -> None:
    newest = lake.now - timedelta(days=2)
    for month in range(MONTHS):
        folder = month_folder(newest, month)
        for part in range(8):
            size = (240 + 37 * ((month * 5 + part * 3) % 11)) * MB
            lake.put(f"events/{folder}/part-{part:03d}.parquet", days=30 * month + 2 + part / 8, size=size)
    for day in range(30):
        lake.put(f"events/live/{day:02d}.json.gz", days=day + 0.2, size=(8 + day % 5) * MB)


def _seed_models(lake: _Lake) -> None:
    for run, days in (("churn-2025", 420), ("churn-2026", 130), ("ranker-v3", 22)):
        for step in range(1, 9):
            lake.put(f"models/{run}/checkpoints/step-{step * 500:05d}.pt", days=days - step, size=int(1.7 * GB))
        lake.put(f"models/{run}/model.safetensors", days=days - 9, size=int(1.7 * GB))


def _seed_orders(lake: _Lake) -> None:
    """
    orders/, a backup that stopped five days ago and has one file from before a fix, and an export repeating a week.
    """
    for day in range(ORDER_DAYS):
        body, size = f"orders of day {day}".encode(), (310 + day * 7) * MB
        name = f"dt={lake.now - timedelta(days=day):%Y-%m-%d}/part-0.parquet"
        lake.put(f"orders/{name}", days=day + 0.5, size=size, body=body)
        is_stale = day == 9
        if day >= 5:
            old = b"orders before the fix" if is_stale else body
            lake.put(f"backup/orders/{name}", days=day + (3 if is_stale else 0.1), size=size - (is_stale * MB), body=old)
        if day < 7:
            lake.put(f"exports/finance/orders-{day}.parquet", days=day + 0.2, size=size, body=body)
    lake.put("backup/orders/README.md", days=60, size=2_100)
    customers = b"customers, all of them"
    lake.put("orders/customers.csv", days=40, size=820 * MB, body=customers)
    lake.put("backup/orders/customers.csv", days=39, size=820 * MB, body=customers)
    lake.put("scratch/ana/customers (copy).csv", days=12, size=820 * MB, body=customers)
    lake.put("scratch/ana/customers-final.csv", days=11, size=820 * MB, body=customers)


def _seed_versions(lake: _Lake) -> None:
    for days in range(REPORT_VERSIONS, 0, -1):
        lake.put("reports/dashboard.parquet", days=days, size=(180 + (days * 13) % 60) * MB, body=f"v{days}".encode())
    for week in range(12, 0, -1):
        lake.put("reports/forecast.xlsx", days=week * 7, size=(40 + week) * MB, body=f"week {week}".encode())
    for days in (200, 120, 64, 20):
        lake.put("config/features.json", days=days, size=6_000 + days, body=f"config {days}".encode())
    for number, days in enumerate((150, 95, 47, 9)):
        key = f"scratch/joined-{number}.parquet"
        lake.put(key, days=days + 6, size=(3 + number) * GB)
        lake.delete(key, days=days)


def _seed_cold(lake: _Lake) -> None:
    for year in range(2021, 2025):
        lake.put(f"archive/events-{year}.tar", days=(lake.now.year - year) * 365, size=30 * GB,
                 StorageClass="DEEP_ARCHIVE")
    for month in range(6, 18):
        lake.put(f"logs/app/{month:02d}.log.gz", days=30 * month, size=(700 + month * 11) * MB, StorageClass="GLACIER_IR")
    for number in range(140):
        lake.put(f"thumbnails/{number:04d}.jpg", days=200 + number / 3, size=18_000 + number * 40,
                 StorageClass="STANDARD_IA")


def _pdf(text: str) -> bytes:
    """
    A one-page PDF with a line of text in it.
    """
    stream = f"BT /F1 18 Tf 72 700 Td ({text}) Tj ET".encode()
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
               b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R "
               b"/Resources << /Font << /F1 5 0 R >> >> >>",
               b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream),
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    data, places = b"%PDF-1.4\n", []
    for number, body in enumerate(objects, 1):
        places.append(len(data))
        data += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    table = b"".join(b"%010d 00000 n \n" % place for place in places)
    return data + b"xref\n0 6\n0000000000 65535 f \n%strailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF" % (
        table, len(data))


def _pictures(lake: _Lake) -> None:
    from PIL import Image

    for number in range(12):
        side = (640, 480) if number % 4 else (1920, 1080)
        saved = io.BytesIO()
        Image.new("RGB", side, (30 * number % 255, 120, 90)).save(saved, "PNG")
        lake.put(f"samples/photos/shot-{number:02d}.png", days=14, body=saved.getvalue())
    scan = io.BytesIO()
    Image.new("RGB", (600, 850), "white").save(scan, "PDF")
    lake.put("samples/contracts/signed-scan.pdf", days=31, body=scan.getvalue())


def _seed_samples(lake: _Lake) -> None:
    usual = ["order_id", "customer", "amount", "currency", "region"]
    for month in range(1, 13):
        columns = usual if month < 9 else [*usual, "channel"] if month < 12 else ["order_id", "customer", "total", "region"]
        rows = [",".join(f"{name}-{row}" for name in columns) for row in range(200 + month * 15)]
        lake.put(f"samples/sales/2026-{month:02d}.csv", days=400 - month * 30, body="\n".join([",".join(columns), *rows]).encode())
    for name in ("acme-msa", "globex-nda", "initech-sow"):
        lake.put(f"samples/contracts/{name}.pdf", days=30, body=_pdf(f"Agreement with {name}"))
    lake.put("samples/contracts/renewal.pdf", days=3, body=b"<html>Session expired, sign in again</html>")
    records = "\n".join(json.dumps({"id": number, "event": "click"}) for number in range(900))
    lake.put("samples/clicks.jsonl", days=2, body=records.encode())
    lake.put("samples/_SUCCESS", days=2, body=b"")
    _pictures(lake)


def seed(now: datetime) -> None:
    """
    The bucket, in the moto mock that's running.
    """
    lake = _Lake(now)
    for part in (_seed_events, _seed_models, _seed_orders, _seed_versions, _seed_cold, _seed_samples):
        part(lake)
    lake.client.put_bucket_lifecycle_configuration(Bucket=BUCKET, LifecycleConfiguration={"Rules": [
        {"ID": "scratch-uploads", "Status": "Enabled", "Filter": {"Prefix": "scratch/"},
         "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": 7}}]})
