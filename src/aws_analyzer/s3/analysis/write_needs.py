"""
The permissions an upload or a copy needs, worked out from its plan before anything is sent. Pure:
S3Analyzer.arrival_access asks IAM about them, and S3Writer makes the requests.

WRITE_PERMISSIONS says what each of S3Writer's requests needs: one it makes without a line here fails
tests/test_preflight.py.
"""

from __future__ import annotations

import posixpath
from collections.abc import Iterable
from dataclasses import dataclass

from ..._kit.preflight import ALLOWED, DENIED, MISSING, REFUSED, UNKNOWN, PermissionCheck, PermissionNeed, PolicyAnswer
from .arrivals import BAD, SAME, ArrivalPlan, PlannedFile

GET, GET_TAGS = "s3:GetObject", "s3:GetObjectTagging"
PUT, PUT_TAGS, ABORT = "s3:PutObject", "s3:PutObjectTagging", "s3:AbortMultipartUpload"
DECRYPT, DATA_KEY = "kms:Decrypt", "kms:GenerateDataKey"
TAG_ACTIONS = (GET_TAGS, PUT_TAGS)
WRITE_PERMISSIONS: dict[str, tuple[str, ...]] = {
    "put_object": (PUT, DATA_KEY),
    "copy_object": (GET, GET_TAGS, PUT, PUT_TAGS, DECRYPT, DATA_KEY),
    "create_multipart_upload": (PUT, DATA_KEY),
    "upload_part": (PUT, DATA_KEY, DECRYPT),
    "upload_part_copy": (GET, PUT, DATA_KEY, DECRYPT),
    "complete_multipart_upload": (PUT, DECRYPT),
    "abort_multipart_upload": (ABORT,),
}
SAMPLED_MOST = 8
_S3_ARN = "arn:aws:s3:::"


@dataclass(frozen=True)
class WriteKeys:
    """
    The KMS keys (their ARNs) a job uses besides S3's own: those its source files are encrypted with, and the one the
    destination encrypts new files with ('' for none).
    """

    sources: tuple[str, ...] = ()
    destination: str = ""


def going_files(plan: ArrivalPlan) -> list[PlannedFile]:
    """
    The files of a plan that could be sent.
    """
    return [file for file in plan.files if file.state not in (BAD, SAME)]


def sampled(paths: Iterable[str]) -> list[str]:
    """
    A path for each folder and file ending among them, up to SAMPLED_MOST: what a policy tells apart is where a file is
    and how it ends, so one stands for the rest.
    """
    found: dict[tuple[str, str], str] = {}
    for path in paths:
        folder, name = posixpath.split(path)
        found.setdefault((folder, posixpath.splitext(name)[1]), path)
        if len(found) == SAMPLED_MOST:
            break
    return list(found.values())


def object_arn(uri: str) -> str:
    """
    's3://lake/raw/a.csv' -> 'arn:aws:s3:::lake/raw/a.csv'.
    """
    return _S3_ARN + uri.removeprefix("s3://")


def _shared_folder(arns: Iterable[str]) -> str:
    """
    The ARN pattern of the folder all these files of one bucket are below: '.../raw/a.csv', '.../raw/x/b.csv' -> '.../raw/*'.
    """
    folders = [arn.split("/")[:-1] for arn in arns]
    shared = []
    for parts in zip(*folders, strict=False):
        if len(set(parts)) > 1:
            break
        shared.append(parts[0])
    return "/".join([*shared, "*"])


def _source_needs(files: list[PlannedFile]) -> list[PermissionNeed]:
    """
    What reading the files to copy needs, bucket by bucket, so the policy to add names no bucket they aren't in.
    """
    by_bucket: dict[str, list[str]] = {}
    for file in files:
        arn = object_arn(file.source)
        by_bucket.setdefault(arn.split("/", 1)[0], []).append(arn)

    needs = []
    for arns in by_bucket.values():
        asked, grant = tuple(sampled(arns)), _shared_folder(arns)
        needs += [PermissionNeed(GET, "read the files to copy", asked, grant),
                  PermissionNeed(GET_TAGS, "read the tags of files that have them", asked, grant)]
    return needs


def _key_needs(keys: WriteKeys, *, is_parts: bool) -> list[PermissionNeed]:
    needs = [PermissionNeed(DECRYPT, "read files encrypted with this key", (key,), key) for key in keys.sources]
    if not keys.destination:
        return needs
    place = (keys.destination,)
    needs.append(PermissionNeed(DATA_KEY, "encrypt the new files with the bucket's key", place, keys.destination))
    if is_parts and keys.destination not in keys.sources:
        needs.append(PermissionNeed(DECRYPT, "put big files together with the bucket's key", place, keys.destination))
    return needs


def arrival_needs(plan: ArrivalPlan, kind: str, keys: WriteKeys) -> list[PermissionNeed]:
    """
    Every permission sending a plan's files needs, for an 'upload' or a 'copy'.
    """
    files = going_files(plan)
    if not files:
        return []
    is_copy = kind == "copy"
    is_parts = any(file.size > plan.parts_over for file in files)
    asked = tuple(sampled(f"{_S3_ARN}{plan.bucket}/{file.key}" for file in files))
    grant = f"{_S3_ARN}{plan.bucket}/{plan.prefix}*"

    needs = _source_needs(files) if is_copy else []
    needs.append(PermissionNeed(PUT, "put the files there", asked, grant))
    if is_copy:
        needs.append(PermissionNeed(PUT_TAGS, "keep the tags of files that have them", asked, grant))
    if is_parts:
        needs.append(PermissionNeed(ABORT, "clean up after a big file that fails", asked, grant,
                                    if_missing="Without it, a big file that fails may leave pieces behind that S3 "
                                               "bills for."))
    return needs + _key_needs(keys, is_parts=is_parts)


@dataclass(frozen=True)
class TagLook:
    """
    How many of the files looked at have tags, out of how many there are; can_read is False when S3 wouldn't say.
    """

    tagged: int
    looked: int
    files: int
    can_read: bool = True


def with_tags(checks: list[PermissionCheck], look: TagLook) -> list[PermissionCheck]:
    """
    The checks once it's known whether any file has tags: S3 asks for the tag permissions only for those that do.
    """
    others = [check for check in checks if check.action not in TAG_ACTIONS]
    about_tags = [check for check in checks if check.action in TAG_ACTIONS]
    if look.can_read and not look.tagged and look.looked == look.files:
        return others
    for check in about_tags:
        if check.decision == ALLOWED:
            continue
        if look.tagged:
            some = "of the files" if look.looked == look.files else f"of the first {look.looked:,} files"
            check.why = f"{look.tagged:,} {some} {'has' if look.tagged == 1 else 'have'} tags. {check.why}"
        elif not look.can_read:
            check.decision = UNKNOWN
            check.why = f"Only files with tags need it, and your role can't see whether these have any. {check.why}"
        else:
            check.decision = UNKNOWN
            check.why = f"None of the first {look.looked:,} files has tags; one that does would be refused. {check.why}"
    return others + about_tags


def needs_tag_look(checks: list[PermissionCheck]) -> bool:
    return any(check.action in TAG_ACTIONS and check.decision == DENIED for check in checks)


def with_key_policy(own: PolicyAnswer, trust: str | None) -> PolicyAnswer:
    """
    The caller's own answer about a KMS key put together with how the key's policy treats them (key_policy_trust).
    """
    if own.decision not in (ALLOWED, MISSING):
        return own
    if trust == "direct":
        return PolicyAnswer(ALLOWED)
    if trust == "none":
        return PolicyAnswer(REFUSED, "The KMS key's own policy doesn't trust you, so whoever manages the key has to "
                                     "add you to it.")
    if trust is None and own.decision == MISSING:
        return PolicyAnswer(UNKNOWN, f"{own.why} The KMS key's own policy could, and your role can't read it.")
    return own
