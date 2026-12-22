"""
S3Analyzer's reads for files on their way in: whether a typed path is there (destination), and what sending a set of
files to one would do (plan_arrivals). They only list and read settings; S3Writer is what sends.
"""

from __future__ import annotations

import posixpath
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from functools import partial
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from ..._kit.errors import _error_code, _error_name

from ..analysis.arrivals import (
    FIRST_NUMBER, ONE_COPY_BYTES, PIECE_BYTES, TAKEN, ArrivalPlan, Incoming, PlannedFile, folders_of, numbered_key,
    path_problem, planned_file, triggers_of,
)
from ..analysis.destination import (
    EXISTS, FRESH, MOST_SUGGESTIONS, NO_BUCKET, NOWHERE, UNREADABLE, Destination, PathStep, matching_names, near_name,
)
from ..helpers import parse_s3_uri, s3_uri
from ..models import ObjectInfo

FOLDER_PAGES = 3
MOST_NUMBER = 60
NOT_ALLOWED = {"AccessDenied", "AllAccessDisabled", "403"}
NO_SUCH_BUCKET = {"NoSuchBucket", "InvalidBucketName", "404"}


@dataclass
class _FolderLook:
    """
    The first page of a folder: the names of its subfolders, how many files it has and whether there's more.
    """

    folders: list[str] = field(default_factory=list)
    files: int = 0
    more: bool = False
    is_there: bool = False


def _typed_parts(text: str) -> tuple[list[str], bool]:
    """
    's3://lake/raw/ord' -> (['lake', 'raw', 'ord'], False); the flag says the last part is finished with a '/'.
    """
    bare = text.strip()
    if not bare or bare.lower() in ("s3:", "s3:/", "s3://"):
        return [], False
    bucket, key = parse_s3_uri(bare)
    is_finished = bare.endswith("/")
    return [bucket, *(key.removesuffix("/").split("/") if key else [])], is_finished


class _ArrivalReads:
    """
    S3Analyzer's destination() and plan_arrivals().
    """

    def _folder_look(self, bucket: str, prefix: str) -> _FolderLook:
        page = self._client_for(bucket).list_objects_v2(Bucket=bucket, Prefix=prefix, Delimiter="/")
        folders = [each["Prefix"][len(prefix):-1] for each in page.get("CommonPrefixes", [])]
        files = [item for item in page.get("Contents", []) if item["Key"] != prefix]
        is_there = bool(folders or page.get("Contents")) or not prefix
        return _FolderLook(folders, len(files), page.get("IsTruncated", False), is_there)

    def _bucket_names(self) -> list[str]:
        try:
            return [bucket.name for bucket in self.list_buckets(with_region=False)]
        except (ClientError, BotoCoreError):
            return []

    def _unknown_bucket(self, typed: str) -> Destination:
        names = self._bucket_names()
        near = near_name(typed, names)
        suggestions = [s3_uri(name) for name in matching_names(typed, names)]
        return Destination(s3_uri(typed), typed, "", NO_BUCKET, [PathStep(typed, s3_uri(typed), False)],
                           meant=s3_uri(near) if near else "", suggestions=suggestions)

    def destination(self, text: str) -> Destination:
        """
        What's at a path someone is typing ('s3://lake/raw/ord'): whether that folder exists and what's in it, which
        parts of the path do, the name it was probably meant to be when it's a letter or two off, and the names that
        could finish it. One to a few ListObjectsV2 requests; nothing is made.
        """
        parts, is_finished = _typed_parts(text)
        if not parts:
            names = self._bucket_names()
            return Destination("", "", "", NOWHERE, suggestions=[s3_uri(name) for name in names[:MOST_SUGGESTIONS]])

        bucket, folders = parts[0], parts[1:]
        prefix = "".join(f"{name}/" for name in folders)
        problem = path_problem("/".join([*folders, "file"]))
        if problem:
            return Destination(s3_uri(bucket, prefix), bucket, prefix, UNREADABLE, why=problem)
        try:
            return self._look_at(bucket, folders, is_finished=is_finished)
        except ClientError as exc:
            code = _error_code(exc)
            if code in NO_SUCH_BUCKET:
                return self._unknown_bucket(bucket)
            why = (f"Your AWS role can't look in here: it needs s3:ListBucket on {bucket}." if code in NOT_ALLOWED
                   else f"S3 couldn't look in here ({code}).")
        except BotoCoreError as exc:
            why = f"S3 couldn't be reached ({_error_name(exc)})."
        return Destination(s3_uri(bucket, prefix), bucket, prefix, UNREADABLE, why=why)

    def _look_at(self, bucket: str, folders: list[str], *, is_finished: bool) -> Destination:
        """
        destination() for a path in a bucket: the folder itself, then up from it until something is there.
        """
        prefixes = ["".join(f"{name}/" for name in folders[:depth]) for depth in range(len(folders) + 1)]
        here = self._folder_look(bucket, prefixes[-1])
        looks = {prefixes[-1]: here}
        deepest = len(folders)
        while deepest and not looks[prefixes[deepest]].is_there:
            deepest -= 1
            looks[prefixes[deepest]] = self._folder_look(bucket, prefixes[deepest])

        steps = [PathStep(bucket, s3_uri(bucket), True)]
        steps += [PathStep(name, s3_uri(bucket, prefixes[depth]), depth <= deepest)
                  for depth, name in enumerate(folders, 1)]
        found = Destination(s3_uri(bucket, prefixes[-1]), bucket, prefixes[-1], EXISTS if here.is_there else FRESH,
                            steps, len(here.folders), here.files, here.more)
        if not here.is_there:
            found.is_file = self._is_file(bucket, prefixes[-1].removesuffix("/"))
            near = near_name(folders[deepest], looks[prefixes[deepest]].folders)
            rest = "".join(f"{name}/" for name in folders[deepest + 1:])
            found.meant = s3_uri(bucket, f"{prefixes[deepest]}{near}/{rest}") if near else ""
        found.suggestions = self._finishes(bucket, folders, looks, is_finished=is_finished)
        return found

    def _is_file(self, bucket: str, key: str) -> bool:
        page = self._client_for(bucket).list_objects_v2(Bucket=bucket, Prefix=key, MaxKeys=1)
        return any(item["Key"] == key for item in page.get("Contents", []))

    def _finishes(self, bucket: str, folders: list[str], looks: dict[str, _FolderLook],
                  *, is_finished: bool) -> list[str]:
        """
        The folders that could come next: those inside a finished path, or those its last part could be the start of.
        """
        is_open = bool(folders) and not is_finished
        base = "".join(f"{name}/" for name in (folders[:-1] if is_open else folders))
        look = looks.get(base) or self._folder_look(bucket, base)
        names = matching_names(folders[-1], look.folders) if is_open else look.folders[:MOST_SUGGESTIONS]
        return [s3_uri(bucket, f"{base}{name}/") for name in names]

    def _files_there(self, bucket: str, asked: tuple[str, list[str]]) -> dict[str, ObjectInfo]:
        """
        Which of a folder's wanted keys are there: a few pages of its listing from the first wanted key to the last,
        then, in a folder too big for that, one request for each key left.
        """
        folder, keys = asked
        client, wanted = self._client_for(bucket), set(keys)
        first, last = min(keys), max(keys)
        params: dict[str, Any] = {"Bucket": bucket, "Prefix": folder, "Delimiter": "/", "StartAfter": first[:-1]}
        found: dict[str, ObjectInfo] = {}
        for _ in range(FOLDER_PAGES):
            page = client.list_objects_v2(**params)
            contents = page.get("Contents", [])
            found.update({item["Key"]: _object_info(bucket, item) for item in contents if item["Key"] in wanted})
            read_to = max((item["Key"] for item in contents), default="")
            if not page.get("IsTruncated") or read_to >= last:
                return found
            params["ContinuationToken"] = page["NextContinuationToken"]
        for key in sorted(wanted - set(found)):
            page = client.list_objects_v2(Bucket=bucket, Prefix=key, MaxKeys=1)
            found.update({key: _object_info(bucket, item) for item in page.get("Contents", []) if item["Key"] == key})
        return found

    def files_there(self, bucket: str, keys: Iterable[str]) -> dict[str, ObjectInfo]:
        """
        The files a bucket already has under these exact keys, by key, looking folder by folder.
        """
        by_folder: dict[str, list[str]] = defaultdict(list)
        for key in keys:
            by_folder[key[: key.rfind("/") + 1]].append(key)
        found: dict[str, ObjectInfo] = {}
        for each in self._map(partial(self._files_there, bucket), list(by_folder.items())):
            found.update(each)
        return found

    def folders_there(self, bucket: str, prefix: str, folders: list[str]) -> list[str]:
        """
        Which of these folders below a prefix are there, looking inside a folder only when it is.
        """
        client = self._client_for(bucket)

        def is_there(folder: str) -> bool:
            page = client.list_objects_v2(Bucket=bucket, Prefix=prefix + folder, MaxKeys=1)
            return bool(page.get("Contents"))

        there: set[str] = {""}
        by_depth: dict[int, list[str]] = defaultdict(list)
        for folder in folders:
            by_depth[folder.count("/")].append(folder)
        for depth in sorted(by_depth):
            asked = [folder for folder in by_depth[depth] if _parent(folder) in there]
            there.update(folder for folder, is_here in zip(asked, self._map(is_there, asked)) if is_here)
        return sorted(there - {""})

    def _free_keys(self, bucket: str, files: list[PlannedFile], claimed: set[str]) -> None:
        """
        Gives each file whose name is taken a numbered name nobody has, looking them all up one number at a time.
        """
        waiting = [file for file in files if file.state == TAKEN]
        for number in range(FIRST_NUMBER, MOST_NUMBER):
            if not waiting:
                return
            there = self.files_there(bucket, {numbered_key(file.key, number) for file in waiting})
            still = []
            for file in waiting:
                name = numbered_key(file.key, number)
                if name in there or name in claimed:
                    still.append(file)
                    continue
                file.free_key = name
                claimed.add(name)
            waiting = still

    def plan_arrivals(self, uri: str, incoming: list[Incoming], *, kind: str = "upload") -> ArrivalPlan:
        """
        What sending these files to the folder `uri` would do: which are new, which names are taken (with a free name
        beside each) and which are there already, the folders that exist, whether replaced files can be brought back
        and what new files set off. `kind` is 'upload' or 'copy'. Nothing is sent.
        """
        bucket, typed = parse_s3_uri(uri)
        prefix = f"{typed.rstrip('/')}/" if typed.strip("/") else ""
        sendable = [each for each in incoming if not path_problem(each.path)]
        there = self.files_there(bucket, {prefix + each.path for each in sendable})
        claimed: set[str] = set()
        files = [planned_file(each, prefix, there, claimed) for each in incoming]
        self._free_keys(bucket, files, claimed)

        folders = self.folders_there(bucket, prefix, folders_of(each.path for each in sendable))
        parts_over = ONE_COPY_BYTES if kind == "copy" else PIECE_BYTES
        plan = ArrivalPlan(bucket, prefix, files, folders, storage_price=self.prices["STANDARD"],
                           parts_over=parts_over)
        try:
            plan.versioning = self.versioning_status(bucket)
        except (ClientError, BotoCoreError) as exc:
            plan.errors["versioning"] = _error_name(exc)
        try:
            plan.triggers = triggers_of(self.notifications(bucket), kind)
        except (ClientError, BotoCoreError) as exc:
            plan.errors["notifications"] = _error_name(exc)
        return plan

    def copy_sources(self, uris: Iterable[str], most: int) -> list[Incoming]:
        """
        The files a set of picked files and folders stands for, each with its path from the folder it was picked in
        (a folder keeps its own name), at most `most` + 1 of them so a caller can tell there are more.
        """
        found: dict[str, Incoming] = {}
        for uri in uris:
            bucket, key = parse_s3_uri(uri)
            is_folder = not key or key.endswith("/")
            base = f"{posixpath.dirname(key.rstrip('/'))}/".lstrip("/")
            for item in self.iter_objects(uri, limit=most + 1 - len(found) if is_folder else 1):
                if not is_folder and item.key != key:
                    break
                if not item.key.endswith("/"):
                    found.setdefault(item.uri, Incoming(item.key[len(base):], item.size, item.uri, item.etag,
                                                        item.storage_class))
            if len(found) > most:
                break
        return list(found.values())


def _parent(folder: str) -> str:
    """
    'a/b/' -> 'a/', 'a/' -> ''.
    """
    return folder[: folder.rstrip("/").rfind("/") + 1]


def _object_info(bucket: str, item: dict[str, Any]) -> ObjectInfo:
    return ObjectInfo(bucket, item["Key"], item["Size"], item["LastModified"], item.get("StorageClass", "STANDARD"),
                      item.get("ETag", "").strip('"'))
