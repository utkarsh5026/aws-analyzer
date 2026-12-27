"""
A knowledge base's settings in plain English (bedrock_kb/analysis/settings.py), and what Bedrock returns read into
passages (_bedrock/parsing.py), pure: every kind of chunking, parsing, vector store and passage Bedrock has.
"""

from __future__ import annotations

import pytest

from aws_analyzer._bedrock.models import Passage
from aws_analyzer._bedrock.parsing import _span, match_expected, parse_passage
from aws_analyzer.bedrock_kb.analysis.settings import describe_chunking, describe_parsing, describe_vector_store

MODEL = "arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-3-haiku-20240307-v1:0"


@pytest.mark.parametrize(("settings", "words"), [
    (None, "Default: up to about 300 tokens per chunk, split at sentence ends"),
    ({"chunkingStrategy": "FIXED_SIZE", "fixedSizeChunkingConfiguration": {"maxTokens": 1500, "overlapPercentage": 20}},
     "Fixed size: 1,500 tokens per chunk, 20% overlap"),
    ({"chunkingStrategy": "HIERARCHICAL", "hierarchicalChunkingConfiguration": {
        "levelConfigurations": [{"maxTokens": 1500}, {"maxTokens": 300}], "overlapTokens": 60}},
     "Hierarchical: 1,500-token parents, 300-token children, 60-token overlap "
     "(search matches children, answers get the parent)"),
    ({"chunkingStrategy": "SEMANTIC", "semanticChunkingConfiguration": {"maxTokens": 300}},
     "Semantic: up to 300 tokens, split where the topic changes"),
    ({"chunkingStrategy": "NONE"}, "None: each file is one chunk"),
    ({"chunkingStrategy": "SOMETHING_NEW"}, "SOMETHING_NEW"),
])
def test_chunking_in_words(settings, words):
    assert describe_chunking(settings) == words


def test_parsing_names_the_model_that_reads_and_a_prompt_of_your_own():
    assert describe_parsing(None).startswith("Default: the text only")
    read = describe_parsing({"parsingStrategy": "BEDROCK_FOUNDATION_MODEL", "bedrockFoundationModelConfiguration": {
        "modelArn": MODEL, "parsingPrompt": {"parsingPromptText": "Read it"}}})
    assert read == ("anthropic.claude-3-haiku-20240307-v1:0 reads text, tables, charts and images, "
                    "with a custom parsing prompt")
    assert "billed per page" in describe_parsing({"parsingStrategy": "BEDROCK_DATA_AUTOMATION"})


@pytest.mark.parametrize(("settings", "words"), [
    ({"type": "OPENSEARCH_SERVERLESS", "opensearchServerlessConfiguration": {
        "collectionArn": "arn:aws:aoss:us-east-1:1:collection/abc123", "vectorIndexName": "kb"}},
     "OpenSearch Serverless collection abc123, index kb"),
    ({"type": "OPENSEARCH_MANAGED_CLUSTER", "opensearchManagedClusterConfiguration": {
        "domainArn": "arn:aws:es:us-east-1:1:domain/docs", "vectorIndexName": "kb"}},
     "OpenSearch Service domain docs, index kb"),
    ({"type": "PINECONE", "pineconeConfiguration": {
        "connectionString": "https://docs-a1.svc.pinecone.io", "namespace": "eu"}},
     "Pinecone index docs-a1, namespace eu"),
    ({"type": "PINECONE", "pineconeConfiguration": {"connectionString": "https://docs-a1.svc.pinecone.io"}},
     "Pinecone index docs-a1"),
    ({"type": "REDIS_ENTERPRISE_CLOUD", "redisEnterpriseCloudConfiguration": {
        "endpoint": "redis.acme.io:12000", "vectorIndexName": "kb"}},
     "Redis Enterprise Cloud at redis.acme.io:12000, index kb"),
    ({"type": "RDS", "rdsConfiguration": {
        "resourceArn": "arn:aws:rds:us-east-1:1:cluster:vectors", "databaseName": "kb", "tableName": "chunks"}},
     "Aurora PostgreSQL cluster vectors, table kb.chunks (pgvector)"),
    ({"type": "MONGO_DB_ATLAS", "mongoDbAtlasConfiguration": {
        "databaseName": "kb", "collectionName": "chunks", "vectorIndexName": "v"}},
     "MongoDB Atlas collection kb.chunks, index v"),
    ({"type": "NEPTUNE_ANALYTICS", "neptuneAnalyticsConfiguration": {
        "graphArn": "arn:aws:neptune-graph:us-east-1:1:graph/g-1"}}, "Neptune Analytics graph g-1 (GraphRAG)"),
    ({"type": "S3_VECTORS", "s3VectorsConfiguration": {
        "indexArn": "arn:aws:s3vectors:us-east-1:1:bucket/vec/index/kb",
        "vectorBucketArn": "arn:aws:s3vectors:us-east-1:1:bucket/vec"}}, "S3 Vectors index kb in bucket vec"),
    ({"type": "KENDRA", "kendraIndexArn": "arn:aws:kendra:us-east-1:1:index/k-1"}, "Kendra index k-1"),
    ({"type": "REDSHIFT", "redshiftConfiguration": {"queryEngineConfiguration": {"type": "SERVERLESS"}}},
     "Redshift (SQL): questions become SQL queries on serverless Redshift"),
    ({"type": "SOME_NEW_STORE"}, "Some New Store"),
    (None, "-"),
])
def test_where_the_vectors_are_in_words(settings, words):
    assert describe_vector_store(settings) == words


@pytest.mark.parametrize(("content", "text"), [
    ({"type": "ROW", "row": [{"columnName": "city", "columnValue": "Pune"},
                             {"columnName": "orders", "columnValue": "4"}]},
     "city: Pune, orders: 4"),
    ({"type": "AUDIO", "audio": {"transcription": "Hello there"}}, "Hello there"),
    ({"type": "AUDIO", "audio": {"s3Uri": "s3://b/a.mp3"}}, "(audio)"),
    ({"type": "VIDEO", "video": {"summary": "A tour"}}, "A tour"),
    ({"type": "IMAGE"}, "(an image)"),
])
def test_a_passage_that_isnt_text_still_reads(content, text):
    assert parse_passage({"content": content}, 1).text == text


def test_a_passage_keeps_where_it_came_from():
    found = parse_passage({
        "content": {"text": "Refunds take 5 days"}, "score": 0.71,
        "location": {"type": "WEB", "webLocation": {"url": "https://acme.io/refunds"}},
        "metadata": {"x-amz-bedrock-kb-document-page-number": 3.0, "team": "support"}}, 2)
    assert (found.rank, found.uri, found.page, found.metadata) == (2, "https://acme.io/refunds", 3, {"team": "support"})


ANSWER = "Refunds take 5 days. Returns are free."


@pytest.mark.parametrize(("part", "cited"), [
    ({"text": "Refunds take 5 days.", "span": {"start": 0, "end": 20}}, "Refunds take 5 days."),
    ({"text": "Refunds take 5 days.", "span": {"start": 0, "end": 19}}, "Refunds take 5 days."),
    ({"text": "Returns are free.", "span": {"start": 3, "end": 9}}, "Returns are free."),
    ({"text": "Returns are free."}, "Returns are free."),
    ({"text": "not in the answer"}, ""),
    ({"span": {"start": 21, "end": 500}}, "Returns are free."),
], ids=["end after", "end on", "wrong offsets", "no span", "nowhere", "span alone"])
def test_a_citation_lands_on_its_own_words(part, cited):
    start, end = _span(ANSWER, part)
    assert ANSWER[start:end] == cited


@pytest.mark.parametrize(("expected", "is_match"), [
    ("Refunds.PDF", True), ("5 DAYS", True), (["nope", "refunds"], True), ("shipping", False), ("", False),
    (None, False),
])
def test_the_file_or_words_a_question_expects(expected, is_match):
    passage = Passage(rank=1, text="Refunds take 5 days", uri="s3://docs/policies/refunds.pdf")
    assert match_expected(passage, expected) is is_match
