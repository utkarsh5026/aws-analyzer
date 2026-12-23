"""
A request an OpenSearch endpoint refused or never answered, in words, with what to change: a VPC or network policy that
keeps the caller out, a role without the right policies, an index that isn't there. Pure, so the notebook, the explorer
window and the web page all say it the same way.
"""

from __future__ import annotations

import difflib
import re
from typing import Any, Callable

from ..http import OpenSearchError
from ..models import Collection, Domain
from .findings import _is_serverless
from .words import _NETWORK, _target_arg


def _unreached(exc: OpenSearchError) -> str:
    store, where = exc.store, exc.store.label
    if isinstance(store, Domain) and store.vpc:
        return (f"Couldn't reach {where} ({exc.kind}). It only answers inside VPC {store.vpc}: run this "
                "notebook in that VPC, and allow HTTPS (port 443) from it in the domain's security group.")
    if isinstance(store, Collection) and store.network in ("vpc", "aws services"):
        return (f"Couldn't reach {where} ({exc.kind}): its network policy {store.network_policy} only lets "
                f"{_NETWORK[store.network]} in. Run the notebook where the policy allows, or allow it there.")
    return (f"Couldn't reach {store.url} ({exc.kind}: {exc.reason.rstrip('.')}). Check the address, and that this "
            "notebook can reach it (VPC, security groups, proxy).")


def _forbidden(store: Any, reason: str) -> str:
    where = store.label
    if _is_serverless(store):
        index = f"index/{store.name}/*" if isinstance(store, Collection) else "index/<collection>/*"
        return (f"{where} refused the request ({reason}). Two policies must allow it: an IAM policy with "
                f"aoss:APIAccessAll, and a data access policy that gives your role aoss:DescribeIndex and "
                f"aoss:ReadDocument on {index} (Serverless console, Data access policies).")
    if isinstance(store, Domain) or getattr(store, "service", None) == "es":
        arn = f"{store.arn}/*" if isinstance(store, Domain) and store.arn else "the domain's ARN/*"
        fine_grained = (" Fine-grained access control is on, so also map your role to an OpenSearch role that can "
                        "read, such as the built-in readall_and_monitor (OpenSearch Dashboards: Security, Roles)."
                        if isinstance(store, Domain) and store.fine_grained else "")
        return (f"{where} refused the request ({reason}). Your role needs es:ESHttpGet and es:ESHttpPost on "
                f"{arn}, allowed by the domain's access policy too.{fine_grained}")
    return f"{where} refused the request ({reason}). If it uses basic authentication, pass auth=('user', 'password')."


def _no_index(exc: OpenSearchError, reason: str, index_names: Callable[[Any], list[str]]) -> str:
    missing = re.search(r"\[([^\]]+)\]", reason)
    name = missing.group(1) if missing else exc.path.strip("/").split("/")[0]
    close = difflib.get_close_matches(name, index_names(exc.store), n=3)
    hint = f" Did you mean {' or '.join(map(repr, close))}?" if close else ""
    return f"No index {name!r} in {exc.store.label}.{hint} indexes({_target_arg(exc.store)!r}) lists them."


def explain_request(exc: OpenSearchError, index_names: Callable[[Any], list[str]]) -> str:
    """
    A failed REST request in words, with what to change. `index_names` lists a store's indexes, asked only when the
    index wasn't there, for the closest names.
    """
    store, status = exc.store, exc.status
    where = store.label
    reason = exc.reason.rstrip(".")
    if status is None:
        return _unreached(exc)
    if status == 401:
        return (f"{where} asked for a user name and password ({reason}): with fine-grained access control's "
                "internal users, pass OpenSearchView(OpenSearchAnalyzer(auth=('user', 'password'))).")
    if status == 403:
        return _forbidden(store, reason)
    if status == 404 and exc.kind == "index_not_found_exception":
        return _no_index(exc, reason, index_names)
    if status == 429:
        return f"{where} is busy ({reason}): wait a few seconds and retry."
    kind = "" if exc.kind.startswith("HTTP ") else f" {exc.kind}"
    return f"{where} answered {status}{kind}: {reason} ({exc.path})."
