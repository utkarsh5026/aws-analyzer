"""
Bedrock Knowledge Bases' facts for a trial: every knowledge base in the region with its vector store, its data sources
and their last syncs, then a closer look at the few that make the best questions (failed, never synced, the most
warnings, the dearest): how each is set up, how its syncs went and which of its files searches find, find an old version
of, or miss. Read straight from BedrockKBAnalyzer, not through the agent's tools, so a tool that summarizes something
wrongly shows up as a wrong answer.

Only settings, syncs and lists of files are read. Nothing is searched and no file is opened: whether a search result is a
good one is a matter of opinion, which can't be marked against a fact, and what the documents say stays out of the sheet.
"""

from __future__ import annotations

from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import TYPE_CHECKING

from aws_analyzer._kit.fmt import _plural, human_money
from aws_analyzer._kit.text import _clip
from aws_analyzer.agent.results import hide_secrets
from aws_analyzer.agent.toolkits.bedrock_kb_tools import _kb_module

from .facts import ABOUT_ALL, NAMES_LISTED, Fact, FactSheet, Subject, Tell, listed, minute, say_nothing
from .reading import Found, is_told_apart, region_fact, took

if TYPE_CHECKING:
    from aws_analyzer.bedrock_kb import (BedrockKBAnalyzer, DataSourceInfo, FileInventory, IngestionJob, KBFile,
                                         KnowledgeBaseInfo)

KNOWLEDGE_BASES = Subject("knowledge base", "knowledge bases", "the whole region", "region.kbs",
                          "Asks why a file doesn't come up in it, why its answers are out of date, or why it finds nothing, "
                          "the way someone who has just run into it would.")
LOOKED_AT = 8
FILES_READ = 5_000
SYNCS_READ = 10
_REASON_CHARS = 300
_WARNINGS = 4
_LISTED = "Of the files Bedrock keeps a list of (in S3 and custom data sources)"
_FAILED, _COMPLETE = "FAILED", "COMPLETE"
_BY_BOTH = "by the bucket's files next to Bedrock's record of each"
_STATES = {
    "failed": ("failed to index, so searches don't find them", "failed to index"),
    "changed": ("changed in S3 after they were indexed (the file, or the metadata file beside it), so searches use what was "
                "there before until the next sync", "changed since they were indexed"),
    "new": ("are in S3 but not indexed yet, so searches don't find them", "not indexed yet"),
    "skipped": ("were passed over by the last sync, so searches don't find them", "passed over by the sync"),
    "deleted": ("are gone from S3 but still indexed, so searches find them until the next sync", "gone from S3 but still indexed"),
    "partial": ("are indexed only in part", "indexed only in part"),
    "ignored": ("were ignored by Bedrock, so searches don't find them", "ignored by Bedrock"),
    "indexing": ("are being indexed now", "being indexed now"),
    "unchecked": ("were not checked", "not checked"),
    "indexed": ("are indexed as they are in S3 now", "indexed as they are in S3 now"),
}
_CAME_OR_WENT = ("changed", "new", "deleted")


def _fact(info: KnowledgeBaseInfo, key: str, says: str, *, moves: bool = False) -> Fact:
    return Fact(f"{info.name}.{key}", info.name, says, moves)


def _reasons(reasons: Iterable[str]) -> str:
    """
    Why Bedrock says something failed, cut short and with secrets hidden.
    """
    told = " ".join(hide_secrets(_clip(reason, _REASON_CHARS)).rstrip(".") + "." for reason in list(reasons)[:2])
    return told or "Bedrock gives no reason."


# ================================================================ the region


def _is_unread(info: KnowledgeBaseInfo) -> bool:
    """
    Whether a part of it that's compared across the region couldn't be read.
    """
    return bool(set(info.errors) - {"tags"})


def _sources_where(infos: list[KnowledgeBaseInfo], is_so: str) -> list[str]:
    """
    The data sources with no sync at all ('never') or whose last one failed ('failed'): 'sales (crm-exports)'.
    """
    def fits(source: DataSourceInfo) -> bool:
        last = source.last_sync
        return last is None if is_so == "never" else last is not None and last.status == _FAILED

    return [f"{info.name} ({source.name})" for info in infos for source in info.data_sources if fits(source)]


def _region_facts(region: str, infos: list[KnowledgeBaseInfo], prices: dict[str, float]) -> list[Fact]:
    """
    What the region's knowledge bases have in common. Only the list itself when one of them couldn't be read: a
    comparison with one missing would mark a right answer wrong.
    """
    module = _kb_module()
    names = sorted(info.name for info in infos)
    facts = [Fact("region.kbs", ABOUT_ALL, f"{region} has {_plural(len(names), 'Bedrock knowledge base')}: "
                                           f"{', '.join(names[:NAMES_LISTED])}.")]
    if any(_is_unread(info) for info in infos):
        return facts
    costs = {info.name: module.vector_store_monthly_cost(info, prices) for info in infos}
    return [*facts,
            region_fact("not_active", [f"{info.name} ({info.status})" for info in infos if info.status != "ACTIVE"],
                        "Knowledge bases that aren't ACTIVE, so searches of them can fail", "Every knowledge base is ACTIVE.",
                        moves=True),
            region_fact("never_synced", _sources_where(infos, "never"),
                        "Knowledge bases with a data source that has never been synced, so nothing of it can be found",
                        "Every data source has been synced at least once.", moves=True),
            region_fact("last_sync_failed", _sources_where(infos, "failed"),
                        "Knowledge bases with a data source whose last sync failed", "No data source's last sync failed.",
                        moves=True),
            region_fact("stores", [f"{info.name} ({module.store_name(info.vector_store)})" for info in infos],
                        "Where each knowledge base keeps its vectors", "No knowledge base has a vector store."),
            region_fact("embedding", [f"{info.name} ({info.embedding_model})" for info in infos if info.embedding_model],
                        "The embedding model of each knowledge base", "No knowledge base names an embedding model."),
            region_fact("idle_costs", [f"{name} ({human_money(usd)})" for name, usd in costs.items() if usd],
                        "Knowledge bases whose vector store bills by the hour even when nobody asks anything (OpenSearch "
                        "Serverless), with an estimate per month",
                        "No knowledge base is on OpenSearch Serverless, whose vector store bills by the hour even when idle.")]


def _file_comparisons(looks: list[FileInventory], infos: list[KnowledgeBaseInfo]) -> list[Fact]:
    """
    The knowledge bases compared by their files, only when every one's were all read.
    """
    if len(looks) < len(infos):
        return []

    def rows(states: Iterable[str]) -> list[str]:
        counts = {inventory.kb_name: sum(inventory.counts().get(state, 0) for state in states) for inventory in looks}
        return [f"{name} ({_plural(count, 'file')})" for name, count in sorted(counts.items(), key=lambda row: -row[1]) if count]

    return [region_fact("failed_files", rows(["failed"]), f"{_LISTED}, knowledge bases with some that failed to index, most first",
                        f"{_LISTED}, none failed to index.", moves=True),
            region_fact("waiting_files", rows(_CAME_OR_WENT), (
                f"{_LISTED}, knowledge bases with some that changed, came or went since they were indexed, most first"),
                f"{_LISTED}, none changed, came or went since they were indexed.", moves=True)]


def _worth_a_look(infos: list[KnowledgeBaseInfo], prices: dict[str, float], most: int) -> list[KnowledgeBaseInfo]:
    """
    The knowledge bases that make the best questions: the ones that aren't ACTIVE, then by how many warnings each has and
    what each costs.
    """
    module = _kb_module()

    def place(info: KnowledgeBaseInfo) -> tuple[bool, int, float, str]:
        warnings = sum(level == "warn" for level, _ in module.kb_findings(info, prices=prices))
        return info.status == "ACTIVE", -warnings, -(module.vector_store_monthly_cost(info, prices) or 0), info.name

    return sorted((info for info in infos if "describe" not in info.errors), key=place)[:most]


# ================================================================ how one is set up


def _status_fact(info: KnowledgeBaseInfo) -> Fact:
    why = f" {_reasons(info.failure_reasons)}" if info.failure_reasons else ""
    return _fact(info, "status", f"{info.name} is {info.status}.{why}", moves=True)


def _store_facts(info: KnowledgeBaseInfo, prices: dict[str, float]) -> list[Fact]:
    """
    Where its vectors are, what made them, and what that costs while nobody asks anything.
    """
    module = _kb_module()
    facts = []
    if info.vector_store_detail:
        facts.append(_fact(info, "store", f"{info.name} keeps its vectors in {module.describe_vector_store(info.vector_store_detail)}."))
    if info.embedding_model:
        size = f", which makes vectors of {info.embedding_dims:,} numbers" if info.embedding_dims else ""
        facts.append(_fact(info, "embedding", f"The embedding model of {info.name} is {info.embedding_model}{size}."))
    usd = module.vector_store_monthly_cost(info, prices)
    if usd is not None:
        facts.append(_fact(info, "idle_cost", f"The vector store of {info.name} costs an estimated {human_money(usd)} a month even "
                                              "when nobody asks anything."))
    return facts


def _source_facts(info: KnowledgeBaseInfo, source: DataSourceInfo) -> list[Fact]:
    """
    Where a data source reads from, how it cuts its files, and what happens to its chunks when it's deleted.
    """
    module = _kb_module()
    if "data_source" in source.errors:
        return []
    keeps = ("deleted with it" if source.deletion_policy == "DELETE"
             else "left in the vector store, where searches still find them")
    facts = [_fact(info, f"source_{source.name}", f"The data source {source.name} of {info.name} is of type {source.source_type} "
                                                  f"and reads {source.location or 'documents sent to it'}."),
             _fact(info, f"chunking_{source.name}", f"How {source.name} of {info.name} cuts its files into chunks: "
                                                    f"{module.describe_chunking(source.chunking)}."),
             _fact(info, f"parsing_{source.name}", f"How {source.name} of {info.name} reads its files: "
                                                   f"{module.describe_parsing(source.parsing)}.")]
    if source.deletion_policy:
        facts.append(_fact(info, f"deletion_{source.name}", f"If the data source {source.name} of {info.name} is deleted, its chunks "
                                                            f"are {keeps} (deletion policy {source.deletion_policy})."))
    return facts


# ================================================================ its syncs


def _started(job: IngestionJob) -> str:
    return minute(job.started) if job.started else "a time Bedrock doesn't say"


def _last_sync_fact(info: KnowledgeBaseInfo, source: DataSourceInfo) -> Fact:
    """
    How a data source's last sync went, and since when searches have been without a newer one.
    """
    key, job = f"last_sync_{source.name}", source.last_sync
    if job is None:
        return _fact(info, key, f"The data source {source.name} of {info.name} has never been synced, so nothing in it can be "
                                "found until it is.", moves=True)
    said = f"The last sync of {source.name} in {info.name} started {_started(job)} and is {job.status}"
    if job.status == _FAILED:
        good = source.last_success
        before = f"The last one that completed started {_started(good)}." if good else "None of its recent syncs completed."
        return _fact(info, key, f"{said}: {_reasons(job.failure_reasons)} {before}", moves=True)
    if job.status != _COMPLETE:
        return _fact(info, key, f"{said}.", moves=True)
    lasted = f" It took {took(job.duration.total_seconds())}." if job.duration else ""
    return _fact(info, key, f"{said}: it looked at {_plural(job.scanned, 'document')}, indexed {job.new:,} new and {job.modified:,} "
                            f"changed ones, removed {job.deleted:,}, and {job.failed:,} failed.{lasted}", moves=True)


def _syncs_facts(core: BedrockKBAnalyzer, info: KnowledgeBaseInfo) -> Found:
    """
    Its newest syncs, whatever the data source, and why any of them failed.
    """
    jobs = core.ingestion_jobs(info.id, n=SYNCS_READ)
    names = {source.id: source.name for source in info.data_sources}
    if not jobs:
        return Found([_fact(info, "syncs", f"{info.name} has never been synced.", moves=True)])
    failed = [f"{names.get(job.data_source_id, job.data_source_id)}'s on {_started(job)}, because: {_reasons(job.failure_reasons)}"
              for job in jobs if job.status == _FAILED]
    newest = "newest " if len(jobs) == SYNCS_READ else ""
    ended = f"{len(failed)} failed: {' '.join(failed)}" if failed else "none failed."
    return Found([_fact(info, "syncs", f"Of the {newest}{_plural(len(jobs), 'sync')} of {info.name}, {ended}", moves=True)])


# ================================================================ its files


def _file_words(file: KBFile) -> str:
    """
    A file, and why it isn't indexed when that's known: 'policies/catalogue.pdf (The file is encrypted)'.
    """
    why = file.reason or (_kb_module().skip_reason(file) if file.state == "skipped" else "")
    return f"{file.key} ({hide_secrets(_clip(why, _REASON_CHARS)).rstrip('.')})" if why else file.key


def _state_facts(info: KnowledgeBaseInfo, inventory: FileInventory) -> list[Fact]:
    """
    The files in each state but the good one, by name.
    """
    facts = []
    for state in inventory.counts():
        if state == "indexed":
            continue
        rows = [_file_words(file) for file in inventory.files if file.state == state]
        facts.append(_fact(info, f"files_{state}", f"These files of {info.name} {_STATES[state][0]}: {listed(rows)}.", moves=True))
    return facts


def _counts_fact(info: KnowledgeBaseInfo, inventory: FileInventory) -> Fact:
    """
    Its files counted, the ones Bedrock has indexed told from the ones that are up to date: a file it has an old version of
    is one and not the other.
    """
    counts = [f"{count:,} {_STATES[state][1]}" for state, count in inventory.counts().items()]
    held = sum(file.searchable for file in inventory.files)
    return _fact(info, "files", f"{info.name} has {_plural(len(inventory.files), 'file')}, {_BY_BOTH}: {', '.join(counts)}. By "
                                f"Bedrock's record alone {held:,} are indexed, out of date or not.", moves=True)


def _since_sync_facts(info: KnowledgeBaseInfo, inventory: FileInventory) -> list[Fact]:
    """
    What changed in each data source since its files were indexed, which its next sync looks at.
    """
    facts = []
    for source_id, name in inventory.sources.items():
        if source_id not in inventory.last_sync:
            continue
        waiting = {state: sum(file.state == state and file.data_source_id == source_id for file in inventory.files)
                   for state in _CAME_OR_WENT}
        rows = [f"{count:,} {_STATES[state][1]}" for state, count in waiting.items() if count]
        says = (f"The next sync of {name} in {info.name} has {_plural(sum(waiting.values()), 'file')} to deal with: {', '.join(rows)}."
                if rows else f"No file of {name} in {info.name} changed, came or went since it was indexed.")
        facts.append(_fact(info, f"since_sync_{name}", says, moves=True))
    return facts


def _files_facts(info: KnowledgeBaseInfo, inventory: FileInventory) -> Found:
    """
    Which files searches find. Nothing when a list of them stopped early or couldn't be read, for a count would be wrong.
    """
    unlisted = [f"{inventory.sources[source_id]} ({kind})" for source_id, kind in inventory.kinds.items()
                if source_id not in inventory.last_sync]
    facts = [_fact(info, "files_unlisted", f"Bedrock keeps no list of the documents of these data sources of {info.name}, so none of "
                                           f"them can be named: {', '.join(unlisted)}.")] if unlisted else []
    problems = [f"{info.name}'s {part} of {inventory.sources.get(source_id, source_id)}: {code}"
                for source_id, unread in inventory.errors.items() for part, code in unread.items()]
    if inventory.truncated:
        problems.append(f"{info.name} has more than {FILES_READ:,} files, so nothing is said about them")
    if problems or not inventory.last_sync:
        return Found(facts, problems=problems)
    named = {file.name for file in inventory.files if file.state != "indexed" and is_told_apart(file.name)}
    return Found([*facts, _counts_fact(info, inventory), *_since_sync_facts(info, inventory), *_state_facts(info, inventory)], named)


# ================================================================ the sheet


def _warning_facts(info: KnowledgeBaseInfo, inventory: FileInventory | None, prices: dict[str, float]) -> list[Fact]:
    warnings = [text for level, text in _kb_module().kb_findings(info, prices=prices, files=inventory) if level == "warn"]
    return [_fact(info, f"warning_{number}", f"A warning about {info.name}: {hide_secrets(text)}", moves=True)
            for number, text in enumerate(warnings[:_WARNINGS], 1)]


def _kb_facts(core: BedrockKBAnalyzer, info: KnowledgeBaseInfo) -> tuple[Found, FileInventory | None]:
    """
    Everything looked up about one knowledge base, and its files when they were all read.
    """
    found = Found([_status_fact(info), *_store_facts(info, core.prices)],
                  {source.name for source in info.data_sources if is_told_apart(source.name)})
    for source in info.data_sources:
        found.facts += _source_facts(info, source)
        if "ingestion" not in source.errors:
            found.facts.append(_last_sync_fact(info, source))
    whole: list[FileInventory] = []

    def files() -> Found:
        inventory = core.file_inventory(info.id, limit=FILES_READ, info=info)
        if not inventory.errors and not inventory.truncated:
            whole.append(inventory)
        return _files_facts(info, inventory)

    found.add(info.name, [("syncs", lambda: _syncs_facts(core, info)), ("files", files)])
    inventory = whole[0] if whole else None
    found.facts += _warning_facts(info, inventory, core.prices)
    return found, inventory


def read_bedrock_kb_facts(core: BedrockKBAnalyzer, *, looked_at: int = LOOKED_AT, tell: Tell = say_nothing) -> FactSheet:
    """
    The facts of the Bedrock knowledge bases in the analyzer's region now. `looked_at` is how many to look at closely, and
    `tell` hears what's being read. A part that can't be read is named in the sheet's problems; the list of knowledge
    bases itself failing raises.
    """
    tell(f"Reading the Bedrock knowledge bases in {core.region}")
    infos = sorted(core.list_knowledge_bases(), key=lambda info: info.name)
    sheet = FactSheet(KNOWLEDGE_BASES, core.region, datetime.now(timezone.utc).isoformat(timespec="seconds"),
                      names=[info.name for info in infos])
    if not infos:
        return sheet
    sheet.problems = [f"{info.name}'s {part}: {code}" for info in infos for part, code in info.errors.items() if part != "tags"]
    closer = _worth_a_look(infos, core.prices, looked_at)
    sheet.looked_at = [info.name for info in closer]

    def look(info: KnowledgeBaseInfo) -> tuple[Found, FileInventory | None]:
        tell(f"Reading how {info.name} is set up, its syncs and its files")
        return _kb_facts(core, info)

    with ThreadPoolExecutor(max_workers=max(len(closer), 1)) as pool:
        looks = list(pool.map(look, closer))
    sheet.facts = [*_region_facts(core.region, infos, core.prices),
                   *_file_comparisons([inventory for _, inventory in looks if inventory is not None], infos)]
    for found, _ in looks:
        sheet.facts += found.facts
        sheet.parts = sorted({*sheet.parts, *found.parts})
        sheet.problems += found.problems
    return sheet
