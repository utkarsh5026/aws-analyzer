"""
Where a knowledge base keeps its vectors, taken apart from its storageConfiguration: the database, the index or table
inside it, and which field or column Bedrock puts each part of a chunk in. Pure.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .settings import store_name

VECTOR_ROLE, TEXT_ROLE, METADATA_ROLE = "vector", "text", "metadata"
_ROLE_OF_SETTING = {
    "textField": TEXT_ROLE, "metadataField": METADATA_ROLE, "vectorField": VECTOR_ROLE,
    "customMetadataField": "attributes", "primaryKeyField": "key",
}


@dataclass
class StoreField:
    """
    One field of the index (a column of an Aurora table): what goes in it ('text', 'metadata', 'vector', 'attributes',
    'key'), its name ('' for a store that keeps the vector itself, not in a field), and the setting that names it.
    """

    role: str
    name: str
    setting: str = ""


@dataclass
class StorePlace:
    """
    A vector database as one knowledge base uses it: its kind ('OPENSEARCH_SERVERLESS') and the kind in words, its
    name and ARN or address, the index inside it with what an index is called there, and the fields.
    """

    kind: str
    title: str
    name: str = ""
    address: str = ""
    container_words: str = ""
    index: str = ""
    index_words: str = ""
    fields: list[StoreField] = field(default_factory=list)

    @property
    def key(self) -> str:
        """
        What tells one database from another, whichever knowledge base names it.
        """
        return f"{self.kind}|{self.address or self.name}"


def _last(arn: str | None, mark: str = "/") -> str:
    return (arn or "").rsplit(mark, 1)[-1]


def _opensearch_serverless(cfg: dict[str, Any]) -> StorePlace:
    arn = cfg.get("collectionArn", "")
    return StorePlace("", "", _last(arn), arn, "collection", cfg.get("vectorIndexName", ""), "Vector index")


def _opensearch_domain(cfg: dict[str, Any]) -> StorePlace:
    arn = cfg.get("domainArn", "")
    return StorePlace("", "", _last(arn), arn, "domain", cfg.get("vectorIndexName", ""), "Vector index")


def _pinecone(cfg: dict[str, Any]) -> StorePlace:
    address = cfg.get("connectionString", "")
    return StorePlace("", "", address.split("//")[-1].split(".")[0], address, "index", cfg.get("namespace", ""),
                      "Namespace")


def _redis(cfg: dict[str, Any]) -> StorePlace:
    address = cfg.get("endpoint", "")
    return StorePlace("", "", address.split(":")[0], address, "database", cfg.get("vectorIndexName", ""),
                      "Vector index")


def _aurora(cfg: dict[str, Any]) -> StorePlace:
    arn = cfg.get("resourceArn", "")
    table = ".".join(part for part in (cfg.get("databaseName"), cfg.get("tableName")) if part)
    return StorePlace("", "", _last(arn, ":"), arn, "cluster", table, "Table")


def _mongodb(cfg: dict[str, Any]) -> StorePlace:
    address = cfg.get("endpoint", "")
    collection = ".".join(part for part in (cfg.get("databaseName"), cfg.get("collectionName")) if part)
    return StorePlace("", "", address.split(".")[0], address, "cluster", collection, "Collection")


def _neptune(cfg: dict[str, Any]) -> StorePlace:
    arn = cfg.get("graphArn", "")
    return StorePlace("", "", _last(arn), arn, "graph")


def _s3_vectors(cfg: dict[str, Any]) -> StorePlace:
    index_arn = cfg.get("indexArn") or ""
    bucket_arn = cfg.get("vectorBucketArn") or index_arn.split("/index/", 1)[0]
    return StorePlace("", "", _last(bucket_arn), bucket_arn, "bucket", cfg.get("indexName") or _last(index_arn),
                      "Vector index")


_READERS = {
    "OPENSEARCH_SERVERLESS": ("opensearchServerlessConfiguration", _opensearch_serverless),
    "OPENSEARCH_MANAGED_CLUSTER": ("opensearchManagedClusterConfiguration", _opensearch_domain),
    "PINECONE": ("pineconeConfiguration", _pinecone),
    "REDIS_ENTERPRISE_CLOUD": ("redisEnterpriseCloudConfiguration", _redis),
    "RDS": ("rdsConfiguration", _aurora),
    "MONGO_DB_ATLAS": ("mongoDbAtlasConfiguration", _mongodb),
    "NEPTUNE_ANALYTICS": ("neptuneAnalyticsConfiguration", _neptune),
    "S3_VECTORS": ("s3VectorsConfiguration", _s3_vectors),
}


def _fields(mapping: dict[str, str]) -> list[StoreField]:
    """
    The fields in the order a chunk fills them, the vector last. A store that names no vector field keeps the vector
    as the record itself.
    """
    named = [StoreField(role, mapping[setting], setting) for setting, role in _ROLE_OF_SETTING.items()
             if mapping.get(setting)]
    others = [each for each in named if each.role != VECTOR_ROLE]
    vector = next((each for each in named if each.role == VECTOR_ROLE), StoreField(VECTOR_ROLE, ""))
    return [*others, vector]


def store_place(kind: str, detail: dict[str, Any] | None) -> StorePlace | None:
    """
    Where a knowledge base keeps its vectors, from its vector_store and vector_store_detail; None when it has no
    vector store to name (one managed by Bedrock with nothing said about it, or whose settings couldn't be read).
    """
    if not kind:
        return None
    detail = detail or {}
    if kind not in _READERS:
        address = detail.get("kendraIndexArn", "")
        return StorePlace(kind, store_name(kind), _last(address) or store_name(kind), address)
    setting, reader = _READERS[kind]
    cfg = detail.get(setting) or {}
    place = reader(cfg)
    place.kind, place.title = kind, store_name(kind)
    place.name = place.name or place.title
    place.fields = _fields(cfg.get("fieldMapping") or {})
    return place
