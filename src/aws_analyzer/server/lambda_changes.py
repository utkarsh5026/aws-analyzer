"""
A Lambda function's Changes tab as data (GET /api/lambda_functions/functions/<name>/changes?old=&new=): what differs
between two of its versions, from diff(), whose packages are downloaded and compared and never run. By default $LATEST
against the newest published version whose code is different. Each changed file comes with its unified diff, which the
page draws line by line; a secrets file's text is never read, and environment variables come by name only.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from botocore.exceptions import ClientError

from .._kit.errors import _error_code
from ..lambda_functions.analysis.causes import Verdict
from ..lambda_functions.analysis.version_changes import (
    VersionStop,
    changes_passing,
    changes_verdict,
    telling_file,
    version_stops,
)
from ..lambda_functions.analysis.versions import _LATEST, diff_findings, version_label
from ..lambda_functions.analyzer import LambdaAnalyzer
from ..lambda_functions.models import FileChange, Function, LibraryChange, VersionDiff
from .lambda_pages import FunctionRef
from .page_parts import PageFinding, page_findings

_NOT_FOUND = "ResourceNotFoundException"


@dataclass(frozen=True)
class Compared:
    """
    The two versions asked for, each a number, an alias or '$LATEST'; None for the one diff() picks.
    """

    old: str | None = None
    new: str | None = None


@dataclass
class ComparedVersion:
    """
    One side of the comparison: its ref ('3', '$LATEST'), how a sentence names it and when it was last changed.
    """

    ref: str
    label: str
    changed: datetime | None


@dataclass
class SettingRow:
    """
    A setting that differs, as people write it; an environment variable by name, its values never shown. `tone` is
    'bad' for a variable taken out that the code still reads.
    """

    setting: str
    old: str
    new: str
    is_env: bool = False
    tone: str = ""


@dataclass
class NewCall:
    """
    An AWS call the new code makes that the old didn't: what it calls, the permission its role needs, and where.
    """

    label: str
    permission: str
    file: str
    line: int


@dataclass
class ChangesPage:
    """
    What the tab shows: the verdict, the two versions (`old` None when there's nothing before `new`), its own files
    that differ, the handler's first, with their diffs, the one worth reading first (`first_file`) and how many are the
    same, the libraries, settings and AWS calls that changed, what it means (`findings`), the checks passed and every
    version there is to compare, newest first.
    """

    function: str
    old: ComparedVersion | None
    new: ComparedVersion
    verdict: Verdict
    files: list[FileChange]
    first_file: str
    unchanged_files: int
    is_code_compared: bool
    added: int
    removed: int
    libraries: list[LibraryChange]
    settings: list[SettingRow]
    calls: list[NewCall]
    findings: list[PageFinding]
    passing: list[str]
    versions: list[VersionStop]


def _compared_version(fn: Function) -> ComparedVersion:
    return ComparedVersion(fn.version, version_label(fn), fn.last_modified)


def _setting_rows(diff: VersionDiff) -> list[SettingRow]:
    rows = [SettingRow(change.setting, change.old, change.new) for change in diff.settings]
    rows += [SettingRow(name, "not set", "set", is_env=True) for name in diff.env_added]
    rows += [SettingRow(name, "set", "taken out", is_env=True, tone="bad" if name in diff.still_read else "")
             for name in diff.env_removed]
    return rows


def _diff(core: LambdaAnalyzer, ref: FunctionRef, asked: Compared) -> VersionDiff:
    """
    diff() of the versions asked for; a ValueError naming them when Lambda has no such version or alias.
    """
    try:
        return core.diff(ref.name, asked.old, asked.new, region=ref.region)
    except ClientError as exc:
        named = [version for version in (asked.old, asked.new) if version and version != _LATEST]
        if _error_code(exc) != _NOT_FOUND or not named:
            raise
        raise ValueError(f"{ref.name} has no version or alias named {' or '.join(named)}.") from exc


def changes_page(core: LambdaAnalyzer, ref: FunctionRef, asked: Compared) -> ChangesPage:
    """
    What changed between two versions of a function, as the page draws it.
    """
    diff = _diff(core, ref, asked)
    fn = diff.function
    findings = [("info", diff.note)] if diff.note else diff_findings(diff)
    return ChangesPage(
        function=fn.name, old=_compared_version(diff.old) if diff.old else None, new=_compared_version(fn),
        verdict=changes_verdict(diff), files=diff.files, first_file=telling_file(diff),
        unchanged_files=diff.unchanged_files,
        is_code_compared=diff.old is not None and not diff.note, added=diff.added, removed=diff.removed,
        libraries=diff.libraries, settings=_setting_rows(diff),
        calls=[NewCall(call.label, call.permission or "", call.file, call.line) for call in diff.new_calls],
        findings=page_findings(findings), passing=changes_passing(diff),
        versions=version_stops(diff.versions, fn if fn.version == _LATEST else None),
    )
