"""
What a list of the largest, newest or oldest files under a folder says: the folder most of them are in, the files
that haven't changed in a year and still pay Standard's price, files that look like a job that didn't finish, and the
sentence the page leads with. Pure: it works on any list of ObjectInfo.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timedelta
from os.path import commonprefix

from ..._kit.fmt import _plural, human_age, human_money, human_size
from ..._kit.render import _call
from ..helpers import parse_s3_uri, s3_uri
from ..models import ObjectInfo
from .cost import object_monthly_cost

LARGEST = "largest"
NEWEST = "newest"
OLDEST = "oldest"
RANKINGS = (LARGEST, NEWEST, OLDEST)

STALE_DAYS = 365
ARCHIVE_CLASS = "GLACIER_IR"
STANDARD = "STANDARD"
MOSTLY = 0.5
FEWEST_FOR_A_GROUP = 2
RECENT = timedelta(hours=1)
WORTH_WARNING_USD = 1.0
MOST_NAMES_LISTED = 3
JOB_MARKERS = ("_SUCCESS", "_SUCCEEDED", "_COMMITTED")
TEMPORARY_MARKS = ("_temporary/", ".tmp", ".part", ".inprogress", "_$folder$")


@dataclass
class Ranking:
    """
    One ranking of the files under a folder: the top files in order, and how many files and bytes the scan read.
    """

    uri: str
    ranking: str
    files: list[ObjectInfo]
    scanned_files: int
    scanned_bytes: int

    @property
    def top_bytes(self) -> int:
        return sum(file.size for file in self.files)


@dataclass
class FolderShare:
    """
    The folder most of the ranked files are in: how many of them and their size.
    """

    folder: str
    files: int
    size: int


@dataclass
class StaleFiles:
    """
    Files that haven't changed in STALE_DAYS and are still in Standard: their size, what they cost a month now and in
    Glacier Instant Retrieval, and the folder a lifecycle rule for them would cover.
    """

    files: list[ObjectInfo]
    size: int
    cost_now: float
    cost_archived: float
    folder: str

    @property
    def saving(self) -> float:
        return self.cost_now - self.cost_archived


@dataclass
class RankingVerdict:
    """
    A ranking's answer in one sentence, with the numbers behind it, and its tone ('warn' or '').
    """

    tone: str
    headline: str
    detail: str


def parent_folder(key: str) -> str:
    """
    'raw/events/a.json' -> 'raw/events/'; '' for a file at the top of the bucket.
    """
    folder, slash, _ = key.rpartition("/")
    return f"{folder}{slash}"


def common_folder(keys: list[str]) -> str:
    """
    The deepest folder every key is in: ['raw/a/x', 'raw/b/y'] -> 'raw/'.
    """
    return parent_folder(commonprefix(keys)) if keys else ""


def leading_folder(files: list[ObjectInfo]) -> FolderShare | None:
    """
    The folder holding the most of these files, when at least half of them (and two) are there.
    """
    if not files:
        return None
    folder, count = Counter(parent_folder(file.key) for file in files).most_common(1)[0]
    is_a_group = count >= FEWEST_FOR_A_GROUP and count >= len(files) * MOSTLY
    if not is_a_group:
        return None
    size = sum(file.size for file in files if parent_folder(file.key) == folder)
    return FolderShare(folder, count, size)


def monthly_cost(files: list[ObjectInfo], storage_class: str | None = None, prices: dict[str, float] | None = None
                 ) -> float:
    """
    What these files cost a month to store, each in its own class (or all in `storage_class` when given).
    """
    total = 0.0
    for file in files:
        cost = object_monthly_cost(file.size, storage_class or file.storage_class, prices)
        total += cost or 0.0
    return total


def is_stale(file: ObjectInfo, now: datetime) -> bool:
    """
    Whether a file hasn't changed in STALE_DAYS.
    """
    return now - file.last_modified >= timedelta(days=STALE_DAYS)


def stale_in_standard(files: list[ObjectInfo], now: datetime, prices: dict[str, float] | None = None
                      ) -> StaleFiles | None:
    """
    The files among these that haven't changed in a year and are still in Standard, priced now and in Glacier Instant
    Retrieval; None when there are none.
    """
    stale = [file for file in files if file.storage_class == STANDARD and is_stale(file, now)]
    if not stale:
        return None
    return StaleFiles(
        files=stale,
        size=sum(file.size for file in stale),
        cost_now=monthly_cost(stale, prices=prices),
        cost_archived=monthly_cost(stale, ARCHIVE_CLASS, prices),
        folder=common_folder([file.key for file in stale]),
    )


def looks_unfinished(file: ObjectInfo) -> bool:
    """
    Whether a file looks like a job that didn't finish: an empty file that isn't a job's done marker (_SUCCESS), or
    a temporary name (_temporary/, .tmp, .part).
    """
    is_empty_data = file.size == 0 and file.name not in JOB_MARKERS
    has_temporary_name = any(mark in file.key for mark in TEMPORARY_MARKS)
    return is_empty_data or has_temporary_name


def _names(files: list[ObjectInfo]) -> str:
    shown = ", ".join(file.key for file in files[:MOST_NAMES_LISTED])
    more = len(files) - MOST_NAMES_LISTED
    return f"{shown} and {more:,} more" if more > 0 else shown


def _verb(count: int, singular: str, plural: str) -> str:
    return singular if count == 1 else plural


def _share_text(part: int, whole: int) -> str:
    if not whole:
        return "0%"
    share = 100 * part / whole
    return f"{share:.0f}%" if share >= 1 else "under 1%"


def _scope(ranking: Ranking) -> str:
    return f"the {human_size(ranking.scanned_bytes)} in {_plural(ranking.scanned_files, 'file')} under {ranking.uri}"


def _what_if_call(ranking: Ranking, folder: str) -> str:
    bucket, _ = parse_s3_uri(ranking.uri)
    return _call("what_if", s3_uri(bucket, folder), move_after=STALE_DAYS, to=ARCHIVE_CLASS)


def _stale_tone(stale: StaleFiles | None) -> str:
    return "warn" if stale and stale.saving >= WORTH_WARNING_USD else ""


def _largest_verdict(ranking: Ranking, stale: StaleFiles | None) -> RankingVerdict:
    count = len(ranking.files)
    share = _share_text(ranking.top_bytes, ranking.scanned_bytes)
    lead = leading_folder(ranking.files)
    if lead:
        headline = f"{lead.files} of the {count} largest files are in {lead.folder or 'the top of the bucket'}"
        detail = (f"They take {human_size(lead.size)}; the {count} together are {human_size(ranking.top_bytes)}, "
                  f"{share} of {_scope(ranking)}.")
    else:
        headline = f"The {count} largest files take {human_size(ranking.top_bytes)}"
        detail = f"That's {share} of {_scope(ranking)}."
    return RankingVerdict(_stale_tone(stale), headline, detail)


def _newest_verdict(ranking: Ranking, now: datetime, unfinished: list[ObjectInfo]) -> RankingVerdict:
    newest = ranking.files[0]
    recent = [file for file in ranking.files if now - file.last_modified <= RECENT]
    if len(recent) >= FEWEST_FOR_A_GROUP:
        headline = f"{len(recent)} files changed in the last hour, the newest {human_age(newest.last_modified, now)}"
    else:
        headline = f"The newest change was {human_age(newest.last_modified, now)}"
    oldest_shown = ranking.files[-1]
    detail = (f"The {len(ranking.files)} newest go back to {human_age(oldest_shown.last_modified, now)}, "
              f"out of {_plural(ranking.scanned_files, 'file')} under {ranking.uri}.")
    if unfinished:
        detail += f" {_plural(len(unfinished), 'file')} among them {_verb(len(unfinished), 'looks', 'look')} unfinished."
    return RankingVerdict("warn" if unfinished else "", headline, detail)


def _oldest_verdict(ranking: Ranking, now: datetime, stale: StaleFiles | None) -> RankingVerdict:
    oldest = ranking.files[0]
    stale_count = sum(1 for file in ranking.files if is_stale(file, now))
    if stale_count:
        headline = (f"{stale_count} of the {len(ranking.files)} oldest haven't changed in over a year, "
                    f"the oldest {human_age(oldest.last_modified, now)}")
    else:
        headline = f"The oldest file changed {human_age(oldest.last_modified, now)}"
    detail = f"Out of {_plural(ranking.scanned_files, 'file')} under {ranking.uri}."
    if stale:
        detail += (f" {human_size(stale.size)} of them is still in Standard, "
                   f"costing {human_money(stale.cost_now)}/month.")
    return RankingVerdict(_stale_tone(stale), headline, detail)


def ranking_verdict(ranking: Ranking, now: datetime, prices: dict[str, float] | None = None) -> RankingVerdict:
    """
    The sentence a ranking's page leads with: the folder most of the largest files are in, how recent the newest
    changes are, or how many of the oldest haven't changed in a year. Its tone is 'warn' when there's money to save
    or files that look unfinished.
    """
    if not ranking.files:
        return RankingVerdict("", f"No files under {ranking.uri}", "The folder is empty, or holds only folders.")
    stale = stale_in_standard(ranking.files, now, prices)
    if ranking.ranking == NEWEST:
        return _newest_verdict(ranking, now, [file for file in ranking.files if looks_unfinished(file)])
    if ranking.ranking == OLDEST:
        return _oldest_verdict(ranking, now, stale)
    return _largest_verdict(ranking, stale)


def _stale_finding(ranking: Ranking, stale: StaleFiles) -> tuple[str, str]:
    level = "warn" if stale.saving >= WORTH_WARNING_USD else "info"
    return (level,
            f"{_plural(len(stale.files), 'file')} over a year old {_verb(len(stale.files), 'is', 'are')} still in "
            f"Standard: {human_size(stale.size)} "
            f"costing {human_money(stale.cost_now)}/month. In Glacier Instant Retrieval they'd cost "
            f"{human_money(stale.cost_archived)}/month, still read in milliseconds but with a fee per GB read. "
            f"See what a rule would do with {_what_if_call(ranking, stale.folder)}.")


def _unfinished_finding(ranking: Ranking, unfinished: list[ObjectInfo]) -> tuple[str, str]:
    folder = common_folder([file.key for file in unfinished]) or ranking.uri
    return ("warn",
            f"{_plural(len(unfinished), 'file')} {_verb(len(unfinished), 'looks', 'look')} like a job that didn't "
            f"finish: empty files or temporary names "
            f"({_names(unfinished)}). Check the job that writes {folder} before anything reads it.")


def ranking_findings(ranking: Ranking, now: datetime, prices: dict[str, float] | None = None
                     ) -> list[tuple[str, str]]:
    """
    What's worth doing about the ranked files: old files still paying Standard's price (with the what_if call that
    prices a rule), and files that look like a job that didn't finish.
    """
    findings: list[tuple[str, str]] = []
    stale = stale_in_standard(ranking.files, now, prices)
    if stale and ranking.ranking != NEWEST:
        findings.append(_stale_finding(ranking, stale))
    unfinished = [file for file in ranking.files if looks_unfinished(file)]
    if unfinished:
        findings.append(_unfinished_finding(ranking, unfinished))
    return findings
