"""
What RDSAnalyzer returns. A Database is what people call "the database": an RDS instance on its own, or a cluster (Aurora,
or RDS's Multi-AZ cluster) with the instances in it. Its Members are the machines, which have the CPU, the memory and
the connections.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime

from .helpers import CLUSTER, SERVERLESS_CLASS, class_memory_gb, engine_title

STOPPED = "stopped"
_IO_OPTIMIZED = "aurora-iopt1"
_GB_PER_ACU = 2


@dataclass
class Storage:
    """
    An instance's own disk: its size and the size it may grow to by itself (GB, 0 when it may not), its type ('gp3') and
    the IOPS and MB/s it was given. Aurora has none: its volume grows by itself.
    """

    kind: str
    size_gb: int = 0
    grows_to_gb: int = 0
    iops: int = 0
    throughput: int = 0


@dataclass
class Member:
    """
    One machine: a standalone database's only one, or one of a cluster's. `load_days` is how long its load by query is
    kept, 0 when that's off; `pending` the settings waiting for the next maintenance window or restart.
    """

    name: str
    arn: str
    resource_id: str
    instance_class: str
    status: str
    zone: str = ""
    is_writer: bool = True
    is_public: bool = False
    load_days: int = 0
    parameter_group: str = ""
    certificate_ends: datetime | None = None
    pending: list[str] = field(default_factory=list)

    @property
    def is_serverless(self) -> bool:
        return self.instance_class == SERVERLESS_CLASS

    @property
    def is_burstable(self) -> bool:
        return self.instance_class.startswith("db.t")


@dataclass
class Database:
    """
    A database as AWS describes it: what it is, its Members (a cluster's writer first), its disk, who can reach it, how
    it's kept safe, and how it's backed up.
    """

    kind: str
    name: str
    arn: str
    region: str
    engine: str
    version: str
    status: str
    members: list[Member]
    storage: Storage
    is_multi_az: bool = False
    copy_of: str = ""
    copies: list[str] = field(default_factory=list)
    parameter_group: str = ""
    least_acus: float | None = None
    most_acus: float | None = None
    is_encrypted: bool = False
    is_protected: bool = False
    backup_days: int = 0
    has_extended_support: bool = True
    restarts_at: datetime | None = None
    created: datetime | None = None
    endpoint: str = ""
    reader_endpoint: str = ""
    port: int | None = None
    first_database: str = ""
    maintenance_window: str = ""
    log_exports: list[str] = field(default_factory=list)
    vpc: str = ""
    subnets: list[str] = field(default_factory=list)
    security_groups: list[str] = field(default_factory=list)
    roles: list[str] = field(default_factory=list)

    @property
    def ref(self) -> str:
        return f"{self.kind}/{self.name}"

    @property
    def is_cluster(self) -> bool:
        return self.kind == CLUSTER

    @property
    def is_aurora(self) -> bool:
        return self.engine.startswith("aurora")

    @property
    def is_io_optimized(self) -> bool:
        return self.storage.kind == _IO_OPTIMIZED

    @property
    def is_stopped(self) -> bool:
        return self.status == STOPPED

    @property
    def is_public(self) -> bool:
        return any(member.is_public for member in self.members)

    @property
    def engine_title(self) -> str:
        return engine_title(self.engine)

    @property
    def size(self) -> str:
        """
        'db.m7g.large', '3 × db.r7g.xlarge', 'Serverless, 0.5 to 16 ACUs'.
        """
        classes = [member.instance_class for member in self.members]
        if not classes:
            return "no instances"
        if all(member.is_serverless for member in self.members):
            return f"Serverless, {self.least_acus or 0:g} to {self.most_acus or 0:g} ACUs"
        biggest = max(classes, key=lambda each: class_memory_gb(each) or 0)
        return biggest if len(classes) == 1 else f"{len(classes)} × {biggest}"

    def memory_gb(self, member: Member) -> float | None:
        """
        A member's memory; a Serverless one's at its most capacity, 2 GB for each ACU.
        """
        if member.is_serverless:
            return self.most_acus * _GB_PER_ACU if self.most_acus else None
        return class_memory_gb(member.instance_class)


@dataclass
class HourUse:
    """
    One hour of a member's numbers, None where CloudWatch had none: CPU (percent), the most connections, the least free
    memory and free disk (bytes), reads and writes a second and how long each takes (ms), how many sessions were working
    or waiting at once (`load`), CPU credits left, how far a replica fell behind (seconds), and Serverless's ACUs.
    """

    time: datetime
    cpu: float | None = None
    connections: float | None = None
    memory_free: float | None = None
    disk_free: float | None = None
    reads: float | None = None
    writes: float | None = None
    read_ms: float | None = None
    write_ms: float | None = None
    load: float | None = None
    credits: float | None = None
    burst: float | None = None
    lag: float | None = None
    acus: float | None = None


@dataclass
class Support:
    """
    When a major version's standard support ends, after which AWS bills for Extended Support, and when that ends too.
    """

    major: str
    standard_ends: datetime | None
    extended_starts: datetime | None
    extended_ends: datetime | None


@dataclass
class Maintenance:
    """
    An update AWS has waiting: what it is, in AWS's words, and when it's applied whatever the settings say.
    """

    action: str
    about: str
    applied_at: datetime | None
    is_forced: bool


@dataclass
class DatabaseEvent:
    """
    Something RDS wrote about a database or one of its members.
    """

    time: datetime
    source: str
    message: str
    categories: list[str]


@dataclass
class DatabaseFacts:
    """
    A database and what was read about it, at `read_at` and over `days`: each member's hours by its name, how many connections each allows,
    Aurora's stored bytes and requests, its version's support, waiting maintenance and events. `errors` has each part
    that couldn't be read.
    """

    database: Database
    read_at: datetime
    days: int = 0
    until: date | None = None
    hours: dict[str, list[HourUse]] = field(default_factory=dict)
    most_connections: dict[str, int] = field(default_factory=dict)
    stored_bytes: float | None = None
    requests: float | None = None
    support: Support | None = None
    maintenance: list[Maintenance] = field(default_factory=list)
    events: list[DatabaseEvent] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)

    @property
    def writer(self) -> Member | None:
        return next(iter(self.database.members), None)


@dataclass
class RegionDatabases:
    """
    The region's databases, and the parts that couldn't be read.
    """

    region: str
    databases: list[DatabaseFacts]
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class QueryLoad:
    """
    A statement with its values taken out, by how many sessions were running it on average (`load`), what they waited for
    (load by wait, the largest first), and how often it ran and how long each took, when the engine says.
    """

    id: str
    text: str
    load: float
    waits: dict[str, float]
    calls_per_second: float | None = None
    ms_per_call: float | None = None


@dataclass
class LoadHistory:
    """
    A load over time: `times`, `minutes` apart, and the sessions at work at each by the wait's name (`waits`) and by the
    statement's id (`statements`).
    """

    minutes: int
    times: list[datetime]
    waits: dict[str, list[float]]
    statements: dict[str, list[float]]

    @property
    def totals(self) -> list[float]:
        """
        The sessions at work at each time, whatever they waited for.
        """
        return [sum(values) for values in zip(*self.waits.values())]


@dataclass
class DatabaseLoad:
    """
    What kept a member busy over the last `hours`, or those up to `end` (a midnight): the average sessions at work,
    its vCPUs, and the statements behind them. `history` is None, with why in `errors`, when the load over time
    couldn't be read.
    """

    member: str
    hours: int
    total: float
    vcpus: int | None
    queries: list[QueryLoad]
    engine: str = ""
    history: LoadHistory | None = None
    end: datetime | None = None
    errors: dict[str, str] = field(default_factory=dict)
