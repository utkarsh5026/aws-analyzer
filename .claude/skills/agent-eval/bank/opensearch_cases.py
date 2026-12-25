"""
Questions about demo.py's OpenSearch domains and collections (seed_opensearch()).
"""

from __future__ import annotations

from .case import EvalCase

_OS = ("opensearch",)
_DOCS = {"index": "vectors-prod/support-docs"}

CASES: tuple[EvalCase, ...] = (
    EvalCase(
        "os-memory", "Do vectors-prod's vector indexes fit in its memory?",
        "The memory the graphs need against what the nodes have.",
        must=(r"15\.7|16(\.0)?\s?GB", r"\b12(\.0)?\s?GB", r"\b(no|not|don't|doesn't|more than|exceed\w*|over)\b"),
        max_calls=5, services=_OS, also=("vector search on vectors-prod got slow, is it out of memory?",),
        route=(("store_indexes", {"store": "vectors-prod"}),),
        right="No: they need about 15.7 GB and the nodes have 12.0 GB, so searches load graphs from disk."),
    EvalCase(
        "os-public", "Can anyone on the internet query one of my search domains?",
        "An access policy open to every principal.",
        must=(r"search-legacy",), tools=(r"find_vector_stores",), max_calls=4, services=_OS,
        also=("opensearch security check", "which domain has an open access policy"),
        route=(("find_vector_stores", {}),),
        right="Yes: search-legacy's access policy allows every principal, and it isn't in a VPC."),
    EvalCase(
        "os-no-vector", "Are there documents in vectors-prod/support-docs that vector search can never return?",
        "Documents indexed without their vector.",
        must=(r"27,?000|1\.5\s?%", r"embedding|vector"), max_calls=5, services=_OS,
        also=("some docs in vectors-prod/support-docs never come up in knn search, why?",),
        route=(("index_details", _DOCS),),
        right="Yes: 27,000 of its 1,840,500 documents (1.5%) have no embedding."),
    EvalCase(
        "os-upgrade", "Will vectors-prod's legacy-faq index still work after an upgrade to OpenSearch 3?",
        "An engine that newer versions can't create.",
        must=(r"nmslib", r"faiss|reindex|lucene"), max_calls=5, services=_OS,
        also=("anything in vectors-prod/legacy-faq that blocks upgrading?",),
        route=(("index_details", {"index": "vectors-prod/legacy-faq"}),),
        right="It uses the nmslib engine, which 3.0 can't create: reindex it into a faiss field first."),
    EvalCase(
        "os-knn-off", "Why does k-NN search on rag-dev/notes fail or crawl?",
        "The index setting that builds no search graph.",
        must=(r"index\.knn|\bknn\b|k-NN", r"\b(off|false|disabled|not (enabled|on|set)|isn't (enabled|on|set))\b"),
        max_calls=5, services=_OS, also=("rag-dev/notes: is it set up right for vector search?",),
        route=(("index_details", {"index": "rag-dev/notes"}),),
        right="index.knn is off, so no search graphs are built; it can only be set when an index is created."),
    EvalCase(
        "os-idle-cost", "What does OpenSearch Serverless cost me while nothing uses it?",
        "The capacity billed even when idle.",
        must=(r"\$?876",), max_calls=4, services=_OS, also=("idle cost of my serverless collections?",),
        route=(("find_vector_stores", {}),), right="About $876.00 a month: 5 OCUs are billed even when idle."),
    EvalCase(
        "os-oldest", "Which search domain runs the oldest engine?",
        "Elasticsearch, before OpenSearch.",
        must=(r"search-legacy", r"7\.10"), max_calls=4, services=_OS, also=("any opensearch domain that needs an upgrade?",),
        route=(("find_vector_stores", {}),), right="search-legacy, on Elasticsearch 7.10."),
    EvalCase(
        "os-empty", "What indexes does the kb-sandbox collection have?",
        "A collection with nothing in it, which still bills.",
        must=(r"\b(no|none|zero|0|empty|any)\b",), tools=(r"store_indexes",), kind="trap", max_calls=4, services=_OS,
        also=("list indexes in kb-sandbox",), route=(("store_indexes", {"store": "kb-sandbox"}),),
        right="None: kb-sandbox has no indexes."),
)
