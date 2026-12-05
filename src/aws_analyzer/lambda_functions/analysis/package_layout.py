"""
What a function's deployment package is made of, for the head of the web page's Code tab: its own code, the
libraries packed with it (boto3 and botocore apart, since the Python runtime has them already), other files and any
secrets files, each with its bytes unzipped; and a sentence that says what it all comes to. Pure: it reads the
package's list of files and never a file's text.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

from ..._kit.fmt import human_size

from ..helpers import runtime_family
from ..models import CodePackage
from .causes import Verdict
from .package import package_marks
from .source import LIBRARY, OTHER, OWN, SECRET, file_kinds

RUNTIME_LIBRARIES = ("boto3", "botocore", "s3transfer")
NAMED_LIBRARIES = 3
WORTH_SAYING_SHARE = 0.3


@dataclass
class PackagePart:
    """
    One part of a package: what it is ('Its own code', 'psycopg2', 'boto3 and botocore'), its bytes unzipped, its
    kind ('own', 'runtime' for libraries the runtime already has, 'library', 'other' or 'secret'), and a few words
    on it ('the runtime has them', 'never shown').
    """

    label: str
    size: int
    kind: str
    note: str = ""


@dataclass
class PackageLayout:
    """
    The Code tab's head: what the package comes to in one sentence, and its parts, largest library first.
    """

    verdict: Verdict
    parts: list[PackagePart]


def _library_of(path: str) -> str:
    return path.split("/")[0].removesuffix(".py")


def _sizes_by_kind(pkg: CodePackage) -> tuple[Counter[str], Counter[str], list[str]]:
    """
    Bytes by kind ('own', 'runtime', 'other', 'secret'), bytes by library (a folder of files that aren't source, a
    compiled library's, counted as one), and the secrets files' paths.
    """
    kinds = file_kinds(pkg)
    by_kind: Counter[str] = Counter()
    libraries: Counter[str] = Counter()
    secrets = []
    is_python = runtime_family(pkg.function.runtime) == "python"
    for packed in pkg.files:
        kind = kinds.get(packed.path, OTHER)
        library = _library_of(packed.path)
        if is_python and library in RUNTIME_LIBRARIES:
            by_kind["runtime"] += packed.size
        elif kind == LIBRARY or (kind == OTHER and "/" in packed.path):
            libraries[library] += packed.size
        else:
            by_kind[kind] += packed.size
        if kind == SECRET:
            secrets.append(packed.path)
    return by_kind, libraries, secrets


def package_parts(pkg: CodePackage) -> list[PackagePart]:
    """
    A package's parts: its own code, boto3 and botocore when packed with a Python function (which the runtime has),
    its largest libraries by name and the rest as one, other files, and secrets files; parts with no bytes left out.
    """
    by_kind, libraries, secrets = _sizes_by_kind(pkg)
    parts = [PackagePart("Its own code", by_kind[OWN], OWN)]
    parts.append(PackagePart("boto3 and botocore", by_kind["runtime"], "runtime", "the runtime has them"))
    named = libraries.most_common(NAMED_LIBRARIES)
    parts += [PackagePart(name, size, LIBRARY) for name, size in named]
    rest = sum(libraries.values()) - sum(size for _, size in named)
    parts.append(PackagePart("Other libraries", rest, LIBRARY))
    parts.append(PackagePart("Other files", by_kind[OTHER], OTHER))
    noun = secrets[0] if len(secrets) == 1 else f"{len(secrets)} secrets files"
    parts.append(PackagePart(noun, by_kind[SECRET], SECRET, "never shown"))
    return [part for part in parts if part.size]


def _detail(pkg: CodePackage, by_kind: Counter[str], secrets: list[str]) -> str:
    sentences = []
    runtime_share = by_kind["runtime"] / pkg.unzipped if pkg.unzipped else 0
    if runtime_share >= WORTH_SAYING_SHARE:
        sentences.append(f"{runtime_share:.0%} of the package is boto3 and botocore, which {pkg.function.runtime} "
                         "already has.")
    if secrets:
        sentences.append(f"Anyone allowed lambda:GetFunction can download it and read {secrets[0]}.")
    if package_marks(pkg).handler_missing:
        sentences.append(f"No file matches its handler {pkg.function.handler}, so every call fails.")
    files = "1 file" if len(pkg.files) == 1 else f"{len(pkg.files):,} files"
    return " ".join(sentences) or f"{files}; nothing in it to change."


def package_layout(pkg: CodePackage) -> PackageLayout | None:
    """
    The Code tab's head: what the package comes to ('858 B of its own code in a 16.0 MB package, and it ships a .env
    file'), toned 'warn' when a warning about the package is (a secret packed in it, no file for the handler, near
    Lambda's size limit), and its parts. None for a package with no files (a container image).
    """
    if not pkg.files:
        return None
    by_kind, _libraries, secrets = _sizes_by_kind(pkg)
    marks = package_marks(pkg)
    headline = f"{human_size(by_kind[OWN])} of its own code in a {human_size(pkg.unzipped)} package"
    if secrets:
        headline += f", and it ships {secrets[0] if len(secrets) == 1 else f'{len(secrets)} secrets files'}"
    tone = "warn" if secrets or marks.handler_missing or marks.too_big else ""
    return PackageLayout(Verdict(headline, _detail(pkg, by_kind, secrets), tone), package_parts(pkg))
