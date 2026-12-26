"""
SyncStarter: the one place in aws-analyzer that starts a knowledge base's sync (a Bedrock ingestion job), for the Sync
now button of a knowledge base's page in the browser (server/kb_sync_start.py). It starts one sync of one data source
per call and does nothing else: it never stops a sync, or changes a knowledge base, a data source or a file.

It's a class of its own, beside BedrockKBAnalyzer rather than part of it, so the notebook's BedrockKBView and the agent,
which only have a BedrockKBAnalyzer, have no way to start anything.
"""

from __future__ import annotations

from botocore.exceptions import ClientError

from .._kit.errors import _error_code

from .analysis.parsing import parse_ingestion_job
from .analyzer.kb_analyzer import BedrockKBAnalyzer
from .models import IngestionJob

_REFUSED = {
    "ServiceQuotaExceededException": "Too many syncs are running already: wait for one to finish, then start it again.",
    "ThrottlingException": "Bedrock takes only a few new syncs a minute: wait a little, then start it again.",
}


class CantSync(ValueError):
    """
    A sync that can't be started; the message says why, in words for the page.
    """


class AlreadySyncing(CantSync):
    """
    A sync that Bedrock refused because one it conflicts with is running.
    """


def _refusal(exc: ClientError) -> CantSync | None:
    """
    A refusal that says what to wait for, or None for one the page explains like any other (a missing permission).
    """
    code = _error_code(exc)
    said = str(exc.response.get("Error", {}).get("Message", "")).strip()
    if code == "ConflictException":
        return AlreadySyncing(f"{said} Wait for the sync that's running to finish.".strip())
    if code in _REFUSED:
        return CantSync(f"{_REFUSED[code]} AWS said: {said or code}")
    return None


class SyncStarter:
    """
    Starts syncs on a BedrockKBAnalyzer's client.
    """

    def __init__(self, core: BedrockKBAnalyzer) -> None:
        self.core = core

    def start(self, kb_id: str, data_source_id: str) -> IngestionJob:
        """
        Starts one sync of a data source and returns at once, without waiting for it to end. It's for real: files are
        indexed, and the ones gone from the source leave the index. botocore sends a client token with the request, so
        one it retries starts a single sync.
        """
        client = self.core.client
        asked = {"knowledgeBaseId": kb_id, "dataSourceId": data_source_id}
        try:
            answer = client.start_ingestion_job(**asked)  # runs-on-request: the page's Sync now button, once per click
        except ClientError as exc:
            refused = _refusal(exc)
            if refused is None:
                raise
            raise refused from exc
        return parse_ingestion_job(answer["ingestionJob"])
