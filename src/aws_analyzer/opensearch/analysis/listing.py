"""
What a list of OpenSearch domains and Serverless collections says about each one, from its settings alone (no index
read): its status in a word or two with why, what it runs on, who can reach it, the warning it leads with, and where it
goes in a "problems first" order. Pure: the web page's list and each one's own page draw from it.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..models import Collection, Domain
from .findings import _open_to_anyone, collection_findings, domain_findings
from .parsing import _DOMAIN_STATES
from .words import _COLLECTION_KINDS

Store = Domain | Collection
_TONE_RANKS = {"bad": 3, "warn": 2, "ok": 1}
_REACH = {"public": "public", "vpc": "VPC only", "aws services": "AWS only"}


@dataclass
class StoreStatus:
    """
    A domain's or collection's status as its line says it: a word or two, the tone of its pill ('bad', 'warn', 'ok',
    'idle', or '' before it's described) and why, in a few words.
    """

    label: str
    tone: str
    why: str = ""


def settings_findings(store: Store, prices: dict[str, float]) -> list[tuple[str, str]]:
    """
    The findings its settings alone give, a domain's or a collection's.
    """
    return domain_findings(store, prices) if isinstance(store, Domain) else collection_findings(store)


def _collection_state(collection: Collection) -> StoreStatus | None:
    if collection.status == "FAILED":
        return StoreStatus("Failed", "bad", "it was never created")
    if collection.status and collection.status != "ACTIVE":
        return StoreStatus(collection.status.replace("_", " ").capitalize(), "idle", "not ready to search")
    return None


def _domain_state(domain: Domain) -> StoreStatus | None:
    if _open_to_anyone(domain) and not domain.fine_grained:
        return StoreStatus("Open to anyone", "bad", "no sign-in, from anywhere on the internet")
    if domain.status == "Isolated":
        return StoreStatus("Isolated", "bad", "AWS suspended it")
    if domain.status and domain.status != "Active":
        words = _DOMAIN_STATES.get(domain.status, domain.status)
        return StoreStatus("Changing", "warn", words)
    return None


def store_status(store: Store, warnings: int, *, is_described: bool = True) -> StoreStatus:
    """
    How a domain or collection stands, the worst first: its settings can't be read, it isn't running or anyone can
    reach it, `warnings` about its settings, else active. is_described=False is for one only listed so far.
    """
    if "describe" in store.errors:
        return StoreStatus("Can't read", "bad", "its settings couldn't be read")
    state = _domain_state(store) if isinstance(store, Domain) else _collection_state(store)
    if state is not None:
        return state
    if not is_described:
        return StoreStatus("", "")
    if warnings:
        return StoreStatus("Worth a look", "warn", "its settings have a warning")
    return StoreStatus("Active", "ok", "nothing wrong in its settings; its page looks inside its indexes")


def reach_words(store: Store) -> str:
    """
    Who can reach its endpoint, in a word or two: 'public', 'VPC only', 'AWS only'; '' when that isn't known.
    """
    if isinstance(store, Domain):
        return "VPC only" if store.vpc else "public"
    return _REACH.get(store.network or "", "")


def kind_words(store: Store) -> str:
    """
    'Serverless · vector search', 'Domain · OpenSearch 2.17'.
    """
    if isinstance(store, Domain):
        engine = f"{store.engine} {store.version}".strip()
        return f"Domain · {engine}" if engine else "Domain"
    kind = _COLLECTION_KINDS.get(store.kind, store.kind.lower())
    return f"Serverless · {kind}" if kind else "Serverless"


def problem_rank(status: StoreStatus, warnings: int, monthly: float | None) -> tuple[float, ...]:
    """
    How far up a "problems first" order puts it: by its status's tone, then the most warnings, then what costs most.
    """
    return (_TONE_RANKS.get(status.tone, 0), warnings, monthly or 0.0)
