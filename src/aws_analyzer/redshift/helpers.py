"""
Small helpers for Redshift, pure: a warehouse named by 'cluster/<name>', 'serverless/<name>', its ARN, its endpoint or
its name alone, and sizes in words.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

CLUSTER = "cluster"
SERVERLESS = "serverless"
WAREHOUSE_KINDS = (CLUSTER, SERVERLESS)

_CLUSTER_ARN = re.compile(r"arn:aws[\w-]*:redshift:[\w-]*:\d*:cluster:(?P<name>[^/\s]+)")
_WORKGROUP_ARN = re.compile(r"arn:aws[\w-]*:redshift-serverless:[\w-]*:\d*:workgroup/(?P<name>[\w-]+)")
_CLUSTER_HOST = re.compile(r"(?P<name>[\w-]+)\.[\w-]+\.[\w-]+\.redshift\.amazonaws\.com")
_WORKGROUP_HOST = re.compile(r"(?P<name>[\w-]+)\.\d+\.[\w-]+\.redshift-serverless\.amazonaws\.com")
_SHAPES = ((_CLUSTER_ARN, CLUSTER), (_WORKGROUP_ARN, SERVERLESS), (_CLUSTER_HOST, CLUSTER), (_WORKGROUP_HOST, SERVERLESS))


@dataclass(frozen=True)
class WarehouseRef:
    """
    A warehouse by name (a Serverless workgroup's ARN gives its ID instead); `kind` is '' when the text doesn't say
    whether it's a cluster or a Serverless workgroup.
    """

    kind: str
    name: str


def parse_warehouse_ref(text: str) -> WarehouseRef:
    """
    'cluster/orders-dw', 'serverless/analytics', either one's ARN or endpoint (a JDBC URL too), or its name alone.
    """
    text = (text or "").strip().strip("/")
    for pattern, kind in _SHAPES:
        found = pattern.search(text)
        if found:
            return WarehouseRef(kind, found["name"])
    kind, _, name = text.rpartition("/")
    kind = kind.lower()
    if not name or (kind and kind not in WAREHOUSE_KINDS):
        raise ValueError("Name a warehouse as 'cluster/<name>' or 'serverless/<name>', like 'cluster/orders-dw'.")
    return WarehouseRef(kind, name)
