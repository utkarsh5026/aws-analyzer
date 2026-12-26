"""
What the page's Changes tab says about a diff(), pure: the verdict (its one sentence, what was compared and its tone),
the checks the new version passed, and the versions there are to compare, newest first, each marked when its code is
the same as the one before it. Everything comes from the VersionDiff; nothing here reads AWS.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from ..._kit.fmt import _plural
from ..helpers import runtime_family
from ..models import Function, Version, VersionDiff
from .causes import Verdict
from .versions import _LATEST, version_label

_NAMED_MOST = 3


@dataclass
class VersionStop:
    """
    One version there is to compare: `ref` ('$LATEST' or '3'), its description, when it was published ($LATEST: last
    changed), and whether its code is the same as the version before it (None when that isn't known).
    """

    ref: str
    description: str
    changed: datetime | None
    same_code: bool | None


def _named(names: list[str]) -> str:
    """
    A few names as a sentence lists them: 'Memory, Timeout and 2 more'.
    """
    shown, more = names[:_NAMED_MOST], len(names) - _NAMED_MOST
    if more > 0:
        return f"{', '.join(shown)} and {more:,} more"
    return " and ".join([", ".join(shown[:-1]), shown[-1]] if len(shown) > 1 else shown)


def changed_settings(diff: VersionDiff) -> list[str]:
    """
    Every setting that differs, by name, environment variables included.
    """
    return [change.setting for change in diff.settings] + diff.env_added + diff.env_removed


def _is_rebuilt(diff: VersionDiff) -> bool:
    """
    Whether the package was built again with the same files in it: another SHA-256, nothing different inside.
    """
    return not (diff.same_code or diff.note or diff.files or diff.library_files)


def _breaking_headline(diff: VersionDiff) -> str:
    """
    The change that fails runs by itself, when there is one: a Python file that no longer reads, or an environment
    variable taken out that the code still reads.
    """
    if diff.broken:
        path, why = next(iter(diff.broken.items()))
        return f"{path} no longer runs: it has a {why}"
    if diff.still_read:
        name, where = next(iter(diff.still_read.items()))
        return f"{name} was taken out of its environment variables, but {where} still reads it"
    return ""


def _settings_headline(diff: VersionDiff) -> str:
    settings = changed_settings(diff)
    if diff.note:
        return f"{_named(settings)} changed" if settings else "Its settings are the same; its code wasn't compared"
    if settings:
        return f"Only its settings changed: {_named(settings)}"
    return "Built again, with the same files inside" if _is_rebuilt(diff) else "Nothing changed"


def _code_headline(diff: VersionDiff) -> str:
    """
    What changed in the code, the part most likely to matter first: AWS calls it didn't make, its own files, then the
    libraries packed with it.
    """
    if diff.new_calls:
        labels = list(dict.fromkeys(call.label for call in diff.new_calls))
        return f"It now calls {_named(labels)}, which it didn't before"
    if diff.files:
        return f"{_plural(len(diff.files), 'file')} changed: {_named([change.path for change in diff.files])}"
    if diff.libraries:
        return f"Only its libraries changed: {_named([change.name for change in diff.libraries])}"
    return "Only its libraries' own files changed, on the same versions"


def _differences(diff: VersionDiff) -> list[str]:
    """
    What differs, counted, for the line under the headline.
    """
    counts = []
    if diff.files:
        whole = len(diff.files) + diff.unchanged_files
        files = f"{len(diff.files):,} of its {whole:,} files" if diff.unchanged_files else _plural(whole, "file")
        counts.append(f"{files} (+{diff.added:,} −{diff.removed:,} lines)")
    if diff.libraries:
        counts.append("1 library" if len(diff.libraries) == 1 else f"{len(diff.libraries):,} libraries")
    settings = len(changed_settings(diff))
    if settings:
        counts.append(_plural(settings, "setting"))
    return counts


def _compared(diff: VersionDiff, old: Function) -> str:
    after, before = version_label(diff.function), version_label(old)
    compared = f"{after[0].upper()}{after[1:]} compared with {before}"
    counts = _differences(diff)
    changed = f": {', '.join(counts)} changed." if counts else "."
    if not diff.skipped:
        return compared + changed
    passed = f"version {diff.skipped[0]}" if len(diff.skipped) == 1 else f"versions {_named(diff.skipped)}"
    holds = "has" if len(diff.skipped) == 1 else "have"
    return f"{compared}{changed} Passed over {passed}, which {holds} the same code."


def changes_verdict(diff: VersionDiff) -> Verdict:
    """
    What changed between the two versions, in one sentence: a change that fails runs by itself first, then an AWS call
    the code didn't make, its files, its libraries, only its settings, or nothing at all.
    """
    if diff.old is None:
        return Verdict(f"Nothing to compare {version_label(diff.function)} with",
                       "There's no published version before it, and Lambda keeps only the code of published ones.", "")
    detail = _compared(diff, diff.old)
    breaking = _breaking_headline(diff)
    if breaking:
        return Verdict(breaking, detail, "bad")
    is_code_same = diff.same_code or bool(diff.note) or _is_rebuilt(diff)
    if is_code_same:
        headline = _settings_headline(diff)
        return Verdict(headline, detail, "" if diff.note or changed_settings(diff) else "ok")
    return Verdict(_code_headline(diff), detail, "")


def _code_checks(diff: VersionDiff) -> list[str]:
    checks = []
    is_python = runtime_family(diff.function.runtime) == "python"
    if diff.same_code:
        return ["Same code"]
    if is_python and not diff.broken:
        checks.append("No new syntax errors")
    if is_python and not diff.new_calls:
        checks.append("No new AWS calls")
    if not diff.libraries and not diff.library_files:
        checks.append("Same libraries")
    return checks


def changes_passing(diff: VersionDiff) -> list[str]:
    """
    What was compared and found the same or fine, a few words each; nothing for code that wasn't compared.
    """
    if diff.old is None:
        return []
    checks = [] if diff.note else _code_checks(diff)
    if not changed_settings(diff):
        checks.append("Same settings")
    is_code_searched = not diff.note and not diff.same_code
    if is_code_searched and diff.env_removed and not diff.still_read:
        checks.append("Nothing reads the variables taken out")
    return checks


def telling_file(diff: VersionDiff) -> str:
    """
    The changed file worth reading first: one that no longer runs, else one that makes a new AWS call; '' when none
    stands out.
    """
    suspects = [*diff.broken, *(call.file for call in diff.new_calls)]
    changed = {change.path for change in diff.files}
    return next((path for path in suspects if path in changed), "")


def _same_code(sha: str, before: Version | None) -> bool | None:
    return before.code_sha == sha if sha and before and before.code_sha else None


def version_stops(versions: list[Version], latest: Function | None) -> list[VersionStop]:
    """
    Every version there is to compare, newest first: $LATEST (`latest`, its configuration when it was read), then the
    published ones.
    """
    published = sorted((v for v in versions if v.version.isdigit()), key=lambda v: int(v.version))
    sha = (latest.raw.get("CodeSha256") or "") if latest else ""
    newest = published[-1] if published else None
    stops = [VersionStop(_LATEST, "", latest.last_modified if latest else None, _same_code(sha, newest))]
    for index in range(len(published) - 1, -1, -1):
        version = published[index]
        before = published[index - 1] if index else None
        stops.append(VersionStop(version.version, version.description, version.last_modified,
                                 _same_code(version.code_sha, before)))
    return stops
