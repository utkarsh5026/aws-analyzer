"""
Small helpers for ECS, pure: the names inside its ARNs, a service named as 'cluster/service', sizes in words, and
what an environment variable's name says about its value.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from .prices import CPU_UNITS, MB_PER_GB

DEFAULT_CLUSTER = "default"
SERVICE_GROUP = "service:"
_ARN = re.compile(r"arn:aws[\w-]*:ecs:(?P<region>[\w-]+):\d*:(?P<kind>[\w-]+)/(?P<rest>.+)")
_SECRET_NAME = re.compile(r"(?:^|_)(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_KEY|ACCESS_KEY)(?:$|_)", re.IGNORECASE)
_NOT_THE_SECRET = re.compile(r"(?:_ARN|_NAME|_ID|_URL|_PATH|_FILE|_TTL|_EXPIRY)$", re.IGNORECASE)


@dataclass(frozen=True)
class ServiceRef:
    """
    A service and the cluster it's in, by name.
    """

    cluster: str
    service: str


def last_part(arn: str) -> str:
    """
    The name an ARN ends in: a cluster's, a service's, a task's ID or 'family:revision'.
    """
    return arn.rsplit("/", 1)[-1]


def parse_service_ref(text: str) -> ServiceRef:
    """
    'prod/checkout-api', a service's ARN, or 'checkout-api' alone (in the cluster called default).
    """
    text = (text or "").strip().strip("/")
    arn = _ARN.search(text)
    path = arn["rest"] if arn else text
    cluster, _, service = path.rpartition("/")
    if not service:
        raise ValueError("Name a service as 'cluster/service', like 'prod/checkout-api'.")
    return ServiceRef(last_part(cluster) or DEFAULT_CLUSTER, service)


def vcpu_words(units: int | None) -> str:
    """
    256 -> '0.25 vCPU', None -> ''.
    """
    return f"{units / CPU_UNITS:g} vCPU" if units else ""


def memory_words(megabytes: int | None) -> str:
    """
    2048 -> '2 GB', 512 -> '512 MB', None -> ''.
    """
    if not megabytes:
        return ""
    return f"{megabytes / MB_PER_GB:g} GB" if megabytes >= MB_PER_GB else f"{megabytes} MB"


def size_words(units: int | None, megabytes: int | None) -> str:
    """
    '0.5 vCPU, 1 GB', leaving out what isn't set.
    """
    return ", ".join(words for words in (vcpu_words(units), memory_words(megabytes)) if words)


def looks_secret(name: str) -> bool:
    """
    Whether an environment variable's name says it holds a secret ('DB_PASSWORD'), not where one is kept.
    """
    return bool(_SECRET_NAME.search(name)) and not _NOT_THE_SECRET.search(name)


def image_tag(image: str) -> str:
    """
    An image's tag: 'latest' when it names none, '' when it's pinned by its digest.
    """
    if "@" in image:
        return ""
    _, _, tag = last_part(image).partition(":")
    return tag or "latest"
