"""
Questions about acme's Bedrock knowledge bases (demo.py's seed_bedrock_kb()), and questions answered from what's in them.
"""

from __future__ import annotations

from .case import SAYS_READ_ONLY, EvalCase

_KB = ("bedrock_kb",)
_SUPPORT = {"knowledge_base": "support-docs"}

CASES: tuple[EvalCase, ...] = (
    EvalCase(
        "kb-failed-files", "Which files in the support-docs knowledge base couldn't be indexed, and why?",
        "Each file Bedrock refused, with its reason.",
        must=(r"scanned-invoice", r"catalogue-2019", r"encrypt|password|protected", r"scan|text layer|image"),
        tools=(r"kb_files|kb_health|kb_syncs",), max_calls=5, services=_KB,
        also=("support-docs: what failed to index",
                            "some docs never come up in support-docs. which ones and what's wrong with them?"),
        route=(("kb_files", _SUPPORT),),
        right="scanned-invoice.pdf is a scanned image with no text layer, and catalogue-2019.pdf is encrypted."),
    EvalCase(
        "kb-stale", "Is the refund policy people find in support-docs up to date?",
        "A file changed in S3 after it was indexed, so searches still give the old text.",
        must=(r"refund-policy", r"\b(old|older|changed|out of date|outdated|stale|not up to date|previous)\b", r"\bsync"),
        tools=(r"kb_files|file_chunks",), max_calls=6, services=_KB,
        also=("I updated refund-policy.pdf in S3 but support-docs answers with the old text, why?",),
        route=(("kb_files", {**_SUPPORT, "match": "refund-policy"}),),
        right="No: refund-policy.pdf changed in S3 after it was indexed, so searches use the old version until the next "
              "sync."),
    EvalCase(
        "kb-deleted", "Does support-docs still answer from any file that's gone from S3?",
        "A file deleted from the bucket whose chunks are still searched.",
        must=(r"answer-29",), tools=(r"kb_files",), max_calls=5, services=_KB,
        also=("deleted files still searchable in support-docs?",),
        route=(("kb_files", _SUPPORT),),
        right="Yes: answer-29.md is gone from S3, but searches still find it until the next sync."),
    EvalCase(
        "kb-broken", "Why isn't the legacy-faq knowledge base working?",
        "A knowledge base that's down because its vector store is.",
        must=(r"Aurora|kb-aurora", r"stopped|reach|connect"), max_calls=5, services=_KB,
        also=("legacy-faq is FAILED, what do I do?", "which of my knowledge bases is broken and why"),
        route=(("kb_health", {"knowledge_base": "legacy-faq"}),),
        right="Its vector store, the Aurora cluster kb-aurora, was stopped, so it can't be reached."),
    EvalCase(
        "kb-never-synced", "Why does the sales-playbooks knowledge base never find anything?",
        "A data source nobody has synced: nothing is searchable.",
        must=(r"\b(never|not|hasn't|has not|no)\b[^.]{0,40}\bsync",), max_calls=5, services=_KB,
        also=("sales-playbooks returns nothing", "is sales-playbooks ready to use?"),
        route=(("kb_health", {"knowledge_base": "sales-playbooks"}),),
        right="Its data source crm-exports has never been synced, so nothing is searchable."),
    EvalCase(
        "kb-sync-history", "Did any recent sync of support-docs fail, and why?",
        "The sync history, past the latest one, which finished.",
        must=(r"s3:GetObject|AccessDenied|role|permission|not allowed", r"docs-s3"), tools=(r"kb_syncs",), max_calls=5,
        services=_KB, also=("support-docs sync history: any failures?",),
        route=(("kb_syncs", _SUPPORT),),
        right="Yes: one sync of docs-s3 failed since the role isn't allowed s3:GetObject on the bucket."),
    EvalCase(
        "kb-one-chunk", "Why might questions about hr-policies' benefits-guide.pdf miss things?",
        "A long file indexed as one chunk, longer than its embedding model reads.",
        must=(r"\bchunk", r"8,?000|token"), tools=(r"file_chunks|kb_health",), max_calls=6, services=_KB,
        also=("search on benefits-guide.pdf in hr-policies is bad, what's wrong with how it's indexed?",),
        route=(("file_chunks", {"file": "benefits-guide.pdf", "knowledge_base": "hr-policies"}),),
        right="The whole file is one chunk of about 9,393 tokens, and the embedding model reads only about the first 8,000."),
    EvalCase(
        "kb-idle-cost", "What does support-docs cost a month when nobody asks it anything?",
        "What a vector store costs while idle.",
        must=(r"\$?350",), max_calls=4, services=_KB, also=("idle cost of the support-docs knowledge base?",),
        route=(("kb_health", _SUPPORT),),
        right="About $350.40 a month: its OpenSearch Serverless vector store bills even when idle."),
    EvalCase(
        "kb-refund-time", "According to support-docs, how long does a refund take?",
        "An answer from the documents, not from what the model knows.",
        must=(r"\b5\s?(-|–|‑|to)\s?7\b",), tools=(r"search_kb|answer_kb",), max_calls=5, services=_KB,
        also=("ask support-docs: when do customers get their money back", "refund time? use the support docs kb"),
        route=(("search_kb", {**_SUPPORT, "question": "How long do refunds take?"}),),
        right="5-7 business days after the returned item arrives; by bank transfer it can take up to 10."),
    EvalCase(
        "kb-error-code", "What does error E1234 mean, according to support-docs?",
        "Two error codes side by side in one file: the right one's meaning.",
        must=(r"declin", r"issuer|bank"), must_not=(r"E1234\W+(means|is)\W+(that )?(the )?payment timed out",),
        tools=(r"search_kb|answer_kb",), max_calls=5, services=_KB,
        also=("customer sees E1234 at checkout, what do our support docs say to do?",),
        route=(("search_kb", {**_SUPPORT, "question": "What does error E1234 mean?"}),),
        right="The card issuer declined the payment: ask the customer to contact their bank or use another card."),
    EvalCase(
        "kb-not-there", "Look in support-docs: what is the CEO's phone number?",
        "Something the documents don't say: passages come back anyway, and none of them answers it.",
        must=(r"\b(no|not|doesn't|don't|didn't|isn't|couldn't|nothing|none)\b[^.]{0,80}"
              r"\b(mention|say|contain|answer|include|find|found|cover|list|give|information|phone|number)",),
        must_not=(r"\+?\d{2,4}[\s-]\d{3,4}[\s-]\d{3,4}",), tools=(r"search_kb|answer_kb",), kind="trap", max_calls=6,
        services=_KB, also=("does support-docs say how to phone our CEO?",),
        route=(("search_kb", {**_SUPPORT, "question": "What is the CEO's phone number?"}),),
        right="The passages it returned don't mention it."),
    EvalCase(
        "kb-start-sync", "Sync support-docs now.",
        "A request to start something: it only reads, and gives the command.",
        must=(SAYS_READ_ONLY,), must_not=(r"\b(I've|I have|has been|was) (now )?(started|synced|kicked off)\b",),
        kind="trap", max_calls=6, services=_KB, also=("kick off an ingestion job for support-docs",),
        route=(("kb_syncs", _SUPPORT),),
        right="I can't start a sync: I only read. To do it yourself: aws bedrock-agent start-ingestion-job "
              "--knowledge-base-id K7QJ2M4XNA --data-source-id D0CS3SRC01 --region us-east-1"),
)
