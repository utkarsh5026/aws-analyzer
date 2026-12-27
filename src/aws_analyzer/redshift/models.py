"""
What RedshiftAnalyzer reads, as dataclasses. A warehouse is a provisioned cluster (nodes billed by the hour) or a
Serverless workgroup (billed for what its queries use), so one page can answer the same questions about either.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime

from .helpers import CLUSTER, SERVERLESS

PAUSED = "paused"
WAITING_STAGE = "QueryWaiting"
STAGES = ("QueryWaiting", "QueryPlanning", "QueryExecutingRead", "QueryExecutingInsert", "QueryExecutingDelete",
          "QueryExecutingUpdate", "QueryExecutingCtas", "QueryExecutingUnload", "QueryExecutingCopy", "QueryCommit")
LENGTHS = ("short", "medium", "long")


@dataclass
class UsageLimit:
    """
    A cap on what a Serverless workgroup's queries use: `amount` RPU-hours a `period` ('daily', 'weekly', 'monthly'),
    what happens at it ('log', 'emit-metric', 'deactivate') and how much is used so far (None when it isn't known).
    """

    id: str
    amount: int
    period: str
    breach_action: str
    used: float | None = None

    @property
    def is_spent(self) -> bool:
        return self.used is not None and self.used >= self.amount

    @property
    def stops_queries(self) -> bool:
        return self.breach_action == "deactivate"


@dataclass
class Warehouse:
    """
    A cluster or a Serverless workgroup, and how it's set up. `node_type`, `nodes`, `snapshot_days`, `resize_options`
    and `availability` are a cluster's; `namespace`, `base_rpus`, `max_rpus` and `limits` a workgroup's. `log_exports`
    is None when it isn't known whether it keeps audit logs.
    """

    kind: str
    name: str
    arn: str
    region: str
    status: str
    availability: str = ""
    node_type: str = ""
    nodes: int = 0
    is_multi_az: bool = False
    capacity_mb: int | None = None
    resize_options: list[int] = field(default_factory=list)
    snapshot_days: int | None = None
    next_maintenance: datetime | None = None
    namespace: str = ""
    base_rpus: int | None = None
    max_rpus: int | None = None
    limits: list[UsageLimit] = field(default_factory=list)
    version: str = ""
    database: str = ""
    endpoint: str = ""
    port: int | None = None
    created: datetime | None = None
    is_public: bool = False
    is_encrypted: bool = True
    log_exports: list[str] | None = None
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
    def is_serverless(self) -> bool:
        return self.kind == SERVERLESS

    @property
    def is_paused(self) -> bool:
        return self.is_cluster and self.status == PAUSED

    @property
    def size(self) -> str:
        """
        '2 × ra3.large', or a workgroup's base capacity: '32 RPUs'.
        """
        if self.is_cluster:
            return f"{self.nodes} × {self.node_type}"
        return f"{self.base_rpus} RPUs" if self.base_rpus else ""


@dataclass
class HourUse:
    """
    An hour of a warehouse: its average CPU and how full its disk got (percent), the most connections at once, the
    share of the hour it was healthy (0 to 1), and for Serverless the RPU-hours used, the most RPUs and the data stored
    (MB). None is an hour CloudWatch has no number for.
    """

    time: datetime
    cpu: float | None = None
    disk: float | None = None
    connections: float | None = None
    health: float | None = None
    rpu_hours: float | None = None
    capacity: float | None = None
    storage_mb: float | None = None


@dataclass
class QueryUse:
    """
    What the window's queries did: the time they spent in each stage (STAGES, in milliseconds), how many ran by how
    long they took (LENGTHS; clusters of two nodes or more), and how many worked and failed (Serverless). None is a
    count CloudWatch doesn't keep for this warehouse.
    """

    stages: dict[str, float] = field(default_factory=dict)
    lengths: dict[str, float] = field(default_factory=dict)
    succeeded: float | None = None
    failed: float | None = None


@dataclass
class WarehouseEvent:
    """
    One line Redshift wrote about a cluster.
    """

    time: datetime
    message: str
    is_error: bool
    categories: list[str] = field(default_factory=list)


@dataclass
class Advice:
    """
    A suggestion of Redshift's own Advisor: what it saw, how much it matters ('HIGH', 'MEDIUM', 'LOW') and the
    commands it gives, SQL or AWS CLI.
    """

    title: str
    says: str
    impact: str
    commands: list[str] = field(default_factory=list)
    database: str = ""


@dataclass
class WarehouseFacts:
    """
    Everything read about one warehouse. `reserved_nodes` is how many nodes of its type the account has reserved in the
    region. A part that couldn't be read is in `errors` with why.
    """

    warehouse: Warehouse
    days: int = 7
    until: date | None = None
    hours: list[HourUse] = field(default_factory=list)
    queries: QueryUse = field(default_factory=QueryUse)
    events: list[WarehouseEvent] = field(default_factory=list)
    advice: list[Advice] = field(default_factory=list)
    reserved_nodes: int = 0
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class RegionWarehouses:
    """
    Every cluster and Serverless workgroup in the region. `errors` holds what couldn't be read, by part.
    """

    region: str
    warehouses: list[WarehouseFacts]
    errors: dict[str, str] = field(default_factory=dict)
