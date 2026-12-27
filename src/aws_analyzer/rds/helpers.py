"""
Small helpers for RDS, pure: a database named by 'instance/<name>', 'cluster/<name>', its ARN, its endpoint or its name
alone; what an engine is called; and what an instance class ('db.r7g.xlarge') holds.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from .prices import FAMILIES, SIZES_IN_LARGES, Family

INSTANCE = "instance"
CLUSTER = "cluster"
DATABASE_KINDS = (INSTANCE, CLUSTER)

_INSTANCE_ARN = re.compile(r"arn:aws[\w-]*:rds:[\w-]*:\d*:db:(?P<name>[\w-]+)")
_CLUSTER_ARN = re.compile(r"arn:aws[\w-]*:rds:[\w-]*:\d*:cluster:(?P<name>[\w-]+)")
_CLUSTER_HOST = re.compile(r"(?P<name>[\w-]+)\.cluster-[\w-]+\.[\w-]+\.rds\.amazonaws\.com")
_INSTANCE_HOST = re.compile(r"(?P<name>[\w-]+)\.\w+\.[\w-]+\.rds\.amazonaws\.com")
_SHAPES = ((_INSTANCE_ARN, INSTANCE), (_CLUSTER_ARN, CLUSTER), (_CLUSTER_HOST, CLUSTER), (_INSTANCE_HOST, INSTANCE))

_ENGINES = {
    "aurora-mysql": "Aurora MySQL", "aurora-postgresql": "Aurora PostgreSQL", "mysql": "MySQL", "mariadb": "MariaDB",
    "postgres": "PostgreSQL",
}
_LICENSED = {"oracle": "Oracle", "sqlserver": "SQL Server", "db2": "Db2", "custom": "RDS Custom"}
OTHER_SERVICES = ("docdb", "neptune")
"""
Engines of DocumentDB and Neptune, whose databases RDS's own API lists too.
"""

SERVERLESS_CLASS = "db.serverless"
_XLARGES = re.compile(r"(?P<count>\d+)xlarge")
_LARGES_PER_XLARGE = 2
_VCPUS_PER_LARGE = 2
_ONE_VCPU = ("db.t2.micro", "db.t2.small", "db.m3.medium")


@dataclass(frozen=True)
class DatabaseRef:
    """
    A database by name; `kind` is '' when the text doesn't say whether it's an instance or a cluster.
    """

    kind: str
    name: str


def parse_database_ref(text: str) -> DatabaseRef:
    """
    'instance/orders-db', 'cluster/checkout', either one's ARN or endpoint, or its name alone.
    """
    text = (text or "").strip().strip("/")
    for pattern, kind in _SHAPES:
        found = pattern.search(text)
        if found:
            return DatabaseRef(kind, found["name"])
    kind, _, name = text.rpartition("/")
    kind = kind.lower()
    if not name or (kind and kind not in DATABASE_KINDS):
        raise ValueError("Name a database as 'instance/<name>' or 'cluster/<name>', like 'instance/orders-db'.")
    return DatabaseRef(kind, name)


def engine_title(engine: str) -> str:
    """
    'aurora-postgresql' -> 'Aurora PostgreSQL'.
    """
    licensed = next((title for start, title in _LICENSED.items() if engine.startswith(start)), engine)
    return _ENGINES.get(engine, licensed)


def is_postgres(engine: str) -> bool:
    return "postgres" in engine


def is_mysql(engine: str) -> bool:
    """
    Whether the engine is MySQL or speaks its language: MariaDB and Aurora MySQL do.
    """
    return "mysql" in engine or engine == "mariadb"


def _split_class(instance_class: str) -> tuple[Family | None, float]:
    """
    An instance class's family and its size in .larges; (None, 0) for one it doesn't know.
    """
    _, family, size = [*instance_class.split("."), "", ""][:3]
    bigger = _XLARGES.fullmatch(size)
    larges = int(bigger["count"]) * _LARGES_PER_XLARGE if bigger else SIZES_IN_LARGES.get(size, 0.0)
    return (FAMILIES.get(family), larges) if larges else (None, 0.0)


def class_memory_gb(instance_class: str) -> float | None:
    """
    'db.r7g.xlarge' -> 32.0; None for a class it doesn't know, or Serverless, whose memory changes.
    """
    family, larges = _split_class(instance_class)
    return family.memory_gb * larges if family else None


def class_vcpus(instance_class: str) -> int | None:
    """
    'db.r7g.xlarge' -> 4; None for a class it doesn't know.
    """
    family, larges = _split_class(instance_class)
    if family is None:
        return None
    if instance_class in _ONE_VCPU:
        return 1
    is_burstable = instance_class.startswith("db.t")
    return max(int(larges * _VCPUS_PER_LARGE), _VCPUS_PER_LARGE if is_burstable else 1)


def class_hourly(instance_class: str, engine: str, prices: dict[str, float]) -> float | None:
    """
    An instance's list price an hour in one zone, `prices`' own for the class when it has one; None for an engine whose
    price depends on its licence, or a class it doesn't know.
    """
    if instance_class in prices:
        return prices[instance_class]
    family, larges = _split_class(instance_class)
    if family is None or engine not in _ENGINES:
        return None
    each = family.aurora if engine.startswith("aurora") else family.postgres if is_postgres(engine) else family.mysql
    return None if each is None else each * larges


def trio_hourly(instance_class: str, prices: dict[str, float]) -> float | None:
    """
    The list price an hour of a Multi-AZ cluster's three instances together.
    """
    if instance_class in prices:
        return prices[instance_class]
    family, larges = _split_class(instance_class)
    return family.trio * larges if family and family.trio else None


def smaller_class(instance_class: str) -> str:
    """
    The class half the size in the same family: 'db.r7g.xlarge' -> 'db.r7g.large'; '' when .large is as small as it goes.
    """
    prefix, _, size = instance_class.rpartition(".")
    bigger = _XLARGES.fullmatch(size)
    if size == "xlarge":
        return f"{prefix}.large"
    if not bigger or int(bigger["count"]) % 2:
        return ""
    half = int(bigger["count"]) // 2
    return f"{prefix}.{'' if half == 1 else half}xlarge"


def bigger_class(instance_class: str) -> str:
    """
    The class twice the size in the same family; '' for one it can't tell.
    """
    prefix, _, size = instance_class.rpartition(".")
    bigger = _XLARGES.fullmatch(size)
    if bigger:
        return f"{prefix}.{int(bigger['count']) * 2}xlarge"
    order = [*SIZES_IN_LARGES, "2xlarge"]
    return f"{prefix}.{order[order.index(size) + 1]}" if size in SIZES_IN_LARGES else ""
