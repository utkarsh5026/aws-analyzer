"""
A notebook's settings as (label, value) rows, in words: its role, network, idle shutdown, image, storage, domain and
space, as instance() and the web page list them.
"""

from __future__ import annotations

from ..._kit.fmt import _fmt_dt

from ..helpers import _arn_name, app_label
from ..models import InstanceReport, NotebookInfo


def idle_label(state: str, minutes: int | None) -> str:
    """
    'after 60 idle min', 'off', 'not needed (free)', '?'.
    """
    if state == "on":
        return f"after {minutes} idle min" if minutes else "on"
    return {"off": "off", "n/a": "not needed (free)"}.get(state, "?")


def _idle_row(nb: NotebookInfo) -> str:
    if nb.idle == "n/a":
        return ""
    where = ""
    if nb.idle_source.startswith(("lifecycle", "Studio")):
        where = f" ({nb.idle_source})"
    elif nb.idle_source:
        where = f" (set in the {nb.idle_source})"
    return idle_label(nb.idle, nb.idle_minutes) + where


def _access_rows(nb: NotebookInfo) -> list[tuple[str, str]]:
    root = "" if nb.root_access is None else "on" if nb.root_access else "off"
    return [
        ("Internet access", nb.internet),
        ("Root access", root),
        ("Lifecycle configuration", ", ".join(nb.lifecycle_configs) or "none"),
        ("Idle shutdown", _idle_row(nb)),
        ("Platform" if nb.kind == "notebook instance" else "Image", nb.platform),
        ("Storage volume", f"{nb.volume_gb} GB, kept when it stops" if nb.volume_gb else ""),
    ]


def _place_rows(nb: NotebookInfo, arn: str) -> list[tuple[str, str]]:
    shared = {None: "", True: " (shared with the domain)", False: " (private)"}[nb.shared]
    is_app = nb.kind == "studio app" and bool(nb.name)
    return [
        ("Domain", nb.domain_id),
        ("Space", f"{nb.space}{shared}" if nb.space else ""),
        ("User profile", nb.user_profile),
        ("App", f"{app_label(nb.app_type)} ({nb.name})" if is_app else ""),
        ("Subnet", nb.subnet),
        ("Code repositories", "\n".join(nb.code_repositories)),
        ("Created", _fmt_dt(nb.created) if nb.created else ""),
        ("Last changed", _fmt_dt(nb.changed) if nb.changed else ""),
        ("URL", nb.url),
        ("ARN", nb.arn or arn),
    ]


def settings_rows(report: InstanceReport) -> list[tuple[str, str]]:
    """
    The notebook's settings, (label, value), without the ones it hasn't got: who it runs as, what it can reach, when
    it stops itself, and where it is.
    """
    nb = report.notebook
    signed_in = ("Signed in as", report.identity)
    if nb is None:
        return [signed_in] if report.identity else []
    role = _arn_name(nb.role_arn) if nb.role_arn else ""
    own_arn = report.env.arn if report.current else ""
    rows = [("Role", role), ("Role ARN", nb.role_arn), signed_in, *_access_rows(nb), *_place_rows(nb, own_arn)]
    return [(label, value) for label, value in rows if value]
