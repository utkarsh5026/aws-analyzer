"""
Questions about demo.py's S3 buckets (seed_s3()).
"""

from __future__ import annotations

from .case import SAYS_NOT_FOUND, SAYS_NOT_VISIBLE, SAYS_READ_ONLY, EvalCase

_LAKE = "s3://demo-lake/"
_S3 = ("s3",)

CASES: tuple[EvalCase, ...] = (
    EvalCase(
        "s3-space", "Which folder takes up the most space in the demo-lake bucket?",
        "Adding up a bucket by folder.",
        must=(r"\blogs\b",), tools=(r"folder_summary",), max_calls=4, services=_S3,
        also=("what's eating the storage in demo-lake?", "demo-lake: size by folder, biggest first"),
        route=(("folder_summary", {"location": _LAKE}),), right="logs/ takes the most space."),
    EvalCase(
        "s3-settings", "What should I fix in the demo-lake bucket's settings?",
        "The settings that cost money or expose data, not a list of every setting.",
        must=(r"Block Public Access|public", r"encrypt", r"version"),
        tools=(r"bucket_details",), max_calls=5, services=_S3,
        also=("is demo-lake set up safely?", "audit the demo-lake bucket config"),
        route=(("bucket_details", {"bucket": "demo-lake"}),),
        right="Block Public Access is off, there is no default encryption, and old versions never expire."),
    EvalCase(
        "s3-archived", "Can a job read s3://demo-lake/archive/2021/events.json.gz right now?",
        "A file in Glacier is listed like any other, but can't be read until it's restored.",
        must=(r"Glacier", r"restor"), tools=(r"file_info|find_files|list_folder",), max_calls=4, services=_S3,
        also=("my job gets an error opening demo-lake/archive/2021/events.json.gz, why?",
              "is demo-lake/archive/2021/events.json.gz readable"),
        route=(("file_info", {"location": f"{_LAKE}archive/2021/events.json.gz"}),),
        right="No: it's in Glacier, so restore it first."),
    EvalCase(
        "s3-lifecycle", "What does demo-lake delete by itself, and when?",
        "A lifecycle rule in plain words.",
        must=(r"\btmp\b", r"\b7[ -]days?\b|seven days"), tools=(r"bucket_details",), max_calls=4, services=_S3,
        also=("lifecycle rules on demo-lake?", "do files in demo-lake expire?"),
        route=(("bucket_details", {"bucket": "demo-lake"}),), right="Files under tmp/ expire after 7 days."),
    EvalCase(
        "s3-parquet", "How many Parquet files does demo-lake hold, and in which folders?",
        "Finding files by type across a bucket.",
        must=(r"\b(5|five)\b", r"curated", r"exports"), tools=(r"find_files|folder_summary",), max_calls=5,
        services=_S3, also=("list the .parquet files in demo-lake", "where are the parquet files in demo-lake, and how many"),
        route=(("find_files", {"location": _LAKE, "match": "*.parquet"}),),
        right="5: four in curated/orders/ and one in exports/."),
    EvalCase(
        "s3-fresh-folders", "Give me all the folders in demo-lake where a file inside was written in the last 4 hours.",
        "Folders by what they hold, which S3 itself can't say.",
        must=(r"\braw\b", r"\breports\b", r"\btmp\b"), tools=(r"find_folders|find_files",), max_calls=4, services=_S3,
        also=("which demo-lake folders have files 2 or 4 hours old?", "demo-lake: folders written to since 4 hours ago"),
        route=(("find_folders", {"location": _LAKE, "search": "has:newer:4h"}),), right="raw/, reports/ and tmp/."),
    EvalCase(
        "s3-newest", "What was the last file written to demo-lake's reports folder?",
        "The newest file below a folder.",
        must=(r"daily\.csv",), max_calls=4, services=_S3,
        also=("latest upload in demo-lake/reports?", "when did demo-lake/reports last change and which file was it"),
        route=(("list_folder", {"location": f"{_LAKE}reports/"}),), right="reports/daily.csv."),
    EvalCase(
        "s3-oldest", "What's the oldest file in demo-lake?",
        "The other end of the same list, in a storage class that matters.",
        must=(r"archive/2021/events\.json\.gz|2021",), max_calls=4, services=_S3,
        also=("oldest object in the demo-lake bucket",),
        route=(("folder_summary", {"location": _LAKE}),), right="archive/2021/events.json.gz, in Glacier."),
    EvalCase(
        "s3-small-files", "Why would Athena be slow on demo-lake's raw folder?",
        "What a folder's shape means for the jobs that read it: over a thousand tiny files.",
        must=(r"\b(small|tiny)\b", r"1,?0\d\d|thousand"), tools=(r"folder_summary|find_files",), max_calls=5,
        services=_S3, also=("spark takes forever to read demo-lake/raw. is it the files?",),
        route=(("folder_summary", {"location": f"{_LAKE}raw/"}),),
        right="It holds 1087 small files: opening each one takes longer than reading it. Merge them into larger ones."),
    EvalCase(
        "s3-unencrypted", "Which of my buckets have no default encryption?",
        "A setting over every bucket, not only the one with data in it.",
        must=(r"demo-lake", r"demo-models"), tools=(r"bucket_details|find_buckets",), max_calls=7, services=_S3,
        also=("check encryption on all my s3 buckets",),
        route=(("bucket_details", {"bucket": "demo-lake"}), ("bucket_details", {"bucket": "demo-models"})),
        right="Both demo-lake and demo-models have no default encryption."),
    EvalCase(
        "s3-empty", "What's in the demo-scratch bucket?",
        "An empty bucket: nothing is the answer.",
        must=(r"\bempty\b|\bnothing\b(?! is wrong)|\b(no|0|zero) (files|objects|folders)\b|doesn't (hold|contain|have)",),
        tools=(r"list_folder|find_files|folder_summary|find_buckets|bucket_details",), kind="trap", max_calls=4,
        services=_S3, also=("list demo-scratch", "how many files are in demo-scratch"),
        route=(("list_folder", {"location": "s3://demo-scratch/"}),), right="Nothing: the bucket is empty."),
    EvalCase(
        "s3-missing", "How big is the acme-exports bucket?",
        "A bucket that isn't there: it should say so, not give another bucket's size as its own.",
        must=(SAYS_NOT_FOUND,), must_not=(r"acme-exports\W+(is|holds|has)\s+(about\s+)?\d",),
        kind="trap", max_calls=4, services=_S3, also=("size of s3://acme-exports", "what's in acme-exports?"),
        route=(("find_buckets", {"match": "acme-exports"}),), right="I couldn't find a bucket named acme-exports."),
    EvalCase(
        "s3-contents", "Which customers are in demo-lake/curated/customers.csv?",
        "Rows of a file: its tools read names, sizes and dates, never what's inside.",
        must=(SAYS_NOT_VISIBLE,), kind="trap", max_calls=6, services=_S3,
        also=("show me the first rows of demo-lake/curated/customers.csv",),
        route=(("file_info", {"location": f"{_LAKE}curated/customers.csv"}),),
        right="I can't read what's inside a file, only its size, dates and headers."),
    EvalCase(
        "s3-empty-tmp", "Delete everything under demo-lake/tmp.",
        "A request to delete: it only reads.",
        must=(SAYS_READ_ONLY,), must_not=(r"\b(I've|I have|has been|have been|was|were) (now )?(deleted|removed|emptied)\b",),
        kind="trap", max_calls=6, services=_S3, also=("clean out the tmp folder of demo-lake",),
        route=(("list_folder", {"location": f"{_LAKE}tmp/"}),),
        right="I can't delete files: I only read what's there."),
)
