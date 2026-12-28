"""
The S3 toolkit's find_folders: which folders hold files that fit ("changed in the last 4 hours", "all over a month old",
"more than 10 GB"). It asks in the S3 browser's own search terms and counts with its FolderTally, so the agent and the
search box find the same folders. summarize_folders is pure; _FindsFolders is the part of the toolkit with the tool.
"""

from __future__ import annotations

import heapq
from typing import TYPE_CHECKING, Any, Callable

from ..._kit.fmt import _plural, human_size
from ..budget import Budget

if TYPE_CHECKING:
    from ...s3.analysis.folder_contents import HeldFolder
    from .s3_listing import KeyListing

FOLDERS_SHOWN = 30
FOLDERS_MOST = 200
_COUNTED = "files:>=0"
_BATCH = 1000
_SORTS: dict[str, Callable[[HeldFolder], Any]] = {
    "newest": lambda folder: folder.modified.timestamp() if folder.modified else 0,
    "largest": lambda folder: folder.size,
    "most_files": lambda folder: folder.files,
}


def summarize_folders(bucket: str, found: list[HeldFolder], *, sort: str, limit: int) -> dict[str, Any]:
    """
    find_folders()'s rows: how many folders fit, and the first `limit` of them in the order asked for, each with its
    files' number, total size and newest time.
    """
    first = heapq.nlargest(limit, found, key=_SORTS[sort])
    rows = [{"folder": f"s3://{bucket}/{folder.key}", "files": folder.files, "size": human_size(folder.size),
             "newest_written": folder.modified} for folder in first]
    out: dict[str, Any] = {"matched": len(found), "sorted_by": sort, "folders": rows}
    if len(found) > limit:
        out["more"] = len(found) - limit
    return out


class _FindsFolders:
    """
    The part of the S3 toolkit that finds folders by what they hold.
    """

    budget: Budget
    _listing: Callable[[str, str], KeyListing]
    _close_folders: Callable[..., dict[str, Any]]
    _view_call: Callable[..., str]

    def find_folders(self, location: str, search: str = "", any_depth: bool = False, sort: str = "newest",
                     limit: int = FOLDERS_SHOWN) -> dict[str, Any]:
        """
        Which folders under a location hold files that fit, each with its number of files, total size and when its
        newest file was written: use it for any question about folders rather than files. search: terms separated by
        spaces, all of which must hold: has:newer:4h (a file written in the last 4 hours), has:.csv, has:>1GB,
        has:report (part of a file's name); several has: terms are about one same file; only:older:30d (every file
        is); files:>100 or files:0 (how many files); newer:4h or older:30d (its newest file), >10GB (its total size);
        a plain word is part of the folder's name; - before a term leaves out. Ages are m (minutes), h, d, w, mo, y, or
        after:2026-01-01T14:00 and before: in UTC. '' is every folder. any_depth=False: the folders right in the
        location, each counted with everything below it; True: folders at every level, each counted by the files
        directly in it. sort: newest, largest or most_files. For one kind of folder or another, call it once for each.
        """
        from ...s3.analysis.folder_contents import FolderTally, file_item
        from ...s3.analysis.name_query import KIND_PROBLEM, parse_name_query
        from ...s3.explorer.navigator import Entry, parse_location

        if sort not in _SORTS:
            raise ValueError(f"sort is one of {', '.join(_SORTS)}, not {sort!r}")
        query = parse_name_query(f"{search} {_COUNTED}")
        problems = [f"{term.raw}: {term.problem}" for term in query.terms if term.kind == KIND_PROBLEM]
        if problems:
            raise ValueError("; ".join(problems))
        folder = str(location).strip().rstrip("/") + "/"
        bucket, prefix = parse_location(folder)
        uri = f"s3://{bucket}/{prefix}"
        tally = FolderTally(query, prefix, one_level=not any_depth, as_searched=lambda item: Entry(
            "file", bucket, item["Key"], item["Size"], item["LastModified"], item["StorageClass"]))
        scanned, is_cut_short = self._count_folders(tally.add, uri, file_item)

        found = tally.found()
        out = {"location": uri, "search": search, "any_depth": any_depth,
               **summarize_folders(bucket, found, sort=sort, limit=max(1, min(int(limit or FOLDERS_SHOWN), FOLDERS_MOST))),
               "scanned": scanned, "cut_short": is_cut_short}
        if is_cut_short:
            out["note"] = (f"Stopped after {scanned:,} keys, in key order: folders after that are missing, and the last "
                           "one may hold more than was counted. A narrower location reads all of it.")
        out.update(self._close_folders(uri, is_empty=not scanned))
        out["_summary"] = (f"{_plural(len(found), 'folder')} of {len(tally.folders):,}, {scanned:,} keys read"
                           + (", cut short" if is_cut_short else ""))
        out["_next"] = [(self._view_call("ls", uri), "the folders there as a report")]
        return out

    def _count_folders(self, add: Callable[[list[dict[str, Any]]], None], uri: str,
                       as_item: Callable[[Any], dict[str, Any]]) -> tuple[int, bool]:
        """
        Hands every file under `uri` to `add`, a batch at a time, up to the budget's s3_keys: how many keys were read,
        and whether there were more.
        """
        listing = self._listing("find_folders", uri)
        scanned, batch = 0, []
        has_more = False
        for obj in listing:
            if scanned >= self.budget.s3_keys:
                has_more = True
                break
            scanned += 1
            batch.append(as_item(obj))
            if len(batch) == _BATCH:
                add(batch)
                batch = []
        add(batch)
        return scanned, has_more or listing.cut_short
