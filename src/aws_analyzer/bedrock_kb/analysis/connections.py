"""
Everything one knowledge base is connected to, as a map: where its files come from, how they're cut, the model that
makes their vectors, the database, index and fields they end up in, and the agents (with their Lambda functions) that
search it. Each thing is a ConnectionNode saying what it is, what would stop if it went away and what opens it; each
ConnectionWire is what one gives another. Pure: it's worked out from describe(), file_inventory() and agents().
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from typing import Mapping

from ..._bedrock.helpers import _model_id
from ..._bedrock.prices import short_model
from ..._kit.fmt import _fmt_dt, _plural, human_money

from ..models import AgentLink, AgentLinks, DataSourceInfo, FileInventory, KnowledgeBaseInfo
from .cost import idle_cost_label, vector_store_monthly_cost
from .role import secret_arn
from .settings import describe_chunking, describe_parsing
from .store_place import METADATA_ROLE, TEXT_ROLE, VECTOR_ROLE, StoreField, StorePlace, store_place

FILES, CUT, MODEL, STORE, INDEX, FIELD, BESIDE, AGENT, FUNCTION, HERE = (
    "files", "cut", "model", "store", "index", "field", "beside", "agent", "function", "here")
CUTS_KEY, STORE_KEY, INDEX_KEY, MODEL_KEY, HERE_KEY, SECRET_KEY = (
    "cuts", "store", "index", "model", "here", "secret")
_WAITING = ("changed", "new", "deleted")
_SOURCE_WORDS = {"S3": "S3 bucket", "WEB": "Web site", "CONFLUENCE": "Confluence", "SHAREPOINT": "SharePoint",
                 "SALESFORCE": "Salesforce", "CUSTOM": "Sent through the API",
                 "REDSHIFT_METADATA": "Redshift descriptions"}
_CONSOLE_PAGE = "https://{region}.console.aws.amazon.com/{page}"
_ARN_REGION = 3
_SECRET_SUFFIX = re.compile(r"-(?=[a-z]*[A-Z0-9])[A-Za-z0-9]{6}$")


@dataclass
class Fact:
    """
    One line about a thing on the map: 'Files' '44'. `code` for a value to read letter by letter (an ID, a field).
    """

    label: str
    value: str
    tone: str = ""
    code: bool = False


@dataclass
class Opening:
    """
    What a thing on the map opens: `kind` says which page ('bucket', 'store', 'function', 'kb', a tab of this
    knowledge base's page as 'tab', the AWS console as 'console'), `target` which one, `options` where on it.
    """

    label: str
    kind: str
    target: str = ""
    options: dict[str, str] = field(default_factory=dict)


@dataclass
class ConnectionNode:
    """
    One thing on the map. `lane` is where it's drawn, `icon` its picture, `kind` what it is in words, `note` with its
    `tone` ('bad', 'warn', 'ok' or '') the few words under its name, `says` a sentence or two, `gone` what stops if
    it goes away ('' when that says nothing), and `users` the knowledge bases that rely on it, on the region's map.
    """

    key: str
    lane: str
    icon: str
    name: str
    kind: str
    says: str
    note: str = ""
    tone: str = ""
    facts: list[Fact] = field(default_factory=list)
    opens: list[Opening] = field(default_factory=list)
    gone: str = ""
    users: list[str] = field(default_factory=list)


@dataclass
class ConnectionWire:
    """
    What one thing gives another. `is_inside` for a thing that is part of the other (a field of the index): it's
    followed when a path lights up, but there's no wire to draw.
    """

    start: str
    end: str
    tone: str = ""
    is_inside: bool = False


@dataclass
class ConnectionMap:
    """
    The map: its nodes in the order they're drawn, its wires, and notes on what couldn't be read or isn't shown.
    """

    nodes: list[ConnectionNode]
    wires: list[ConnectionWire]
    notes: list[str] = field(default_factory=list)


def arn_region(arn: str) -> str:
    """
    'arn:aws:lambda:us-east-1:123:function:x' -> 'us-east-1' ('' when there's none).
    """
    parts = arn.split(":")
    return parts[_ARN_REGION] if len(parts) > _ARN_REGION else ""


def console_page(arn: str, region: str, page: str) -> str:
    """
    A page of the AWS console, '' outside the standard partition, whose console is at another address.
    """
    return _CONSOLE_PAGE.format(region=region, page=page) if arn.startswith("arn:aws:") and region else ""


def _console_opening(label: str, address: str) -> list[Opening]:
    return [Opening(label, "console", address)] if address else []


def _source_name(ds: DataSourceInfo) -> str:
    return ds.bucket or ds.location.split("://", 1)[-1].split(",")[0].rstrip("/") or ds.name or ds.id


def _source_note(ds: DataSourceInfo, states: Mapping[str, int]) -> tuple[str, str]:
    """
    What matters most about a data source, in a few words, with its tone: from its files by state, or, when none
    were listed, from its last sync.
    """
    if "ingestion" in ds.errors:
        return "Syncs couldn't be read", ""
    if ds.last_sync is None:
        return "Never synced", "bad"
    if ds.last_sync.status == "FAILED":
        return "Last sync failed", "bad"
    failed = states.get("failed") or (0 if states else ds.last_sync.failed)
    if failed:
        return f"{_plural(failed, 'file')} failed", "bad"
    waiting = sum(states.get(state, 0) for state in _WAITING)
    if waiting:
        return f"{_plural(waiting, 'file')} waiting for a sync", "warn"
    return "", ""


def _source_facts(ds: DataSourceInfo, states: Counter[str]) -> list[Fact]:
    facts = [Fact("Data source", ds.name or ds.id)]
    if ds.bucket:
        facts.append(Fact("Folders", ", ".join(ds.prefixes) or "the whole bucket"))
    if states:
        facts.append(Fact("Files", f"{sum(states.values()) - states['deleted']:,}"))
        facts += [Fact(label, f"{count:,}", tone) for label, count, tone in (
            ("Failed", states["failed"], "bad"),
            ("Waiting for a sync", sum(states[state] for state in _WAITING), "warn")) if count]
    elif ds.last_success:
        facts.append(Fact("Documents in its last sync", f"{ds.last_success.scanned:,}"))
    facts.append(Fact("Last synced", _fmt_dt(ds.last_success.started) if ds.last_success else "never"))
    facts.append(Fact("If deleted", "its chunks stay" if ds.deletion_policy == "RETAIN" else "its chunks go too"))
    return facts


def _source_opens(ds: DataSourceInfo) -> list[Opening]:
    opens = [Opening("Open the bucket", "bucket", f"s3://{ds.bucket}/{ds.prefixes[0] if ds.prefixes else ''}")] \
        if ds.bucket else []
    if ds.bucket:
        opens.append(Opening("See its files", "tab", "files"))
    return [*opens, Opening("See its syncs", "tab", "syncs")]


def _source_node(ds: DataSourceInfo, states: Counter[str]) -> ConnectionNode:
    note, tone = _source_note(ds, states)
    where = "these folders" if ds.prefixes else "every file here"
    says = f"Bedrock reads {where if ds.bucket else 'it'} at each sync. Between syncs nothing changes in the index."
    if ds.deletion_policy == "RETAIN":
        says += " Its deletion policy is RETAIN: delete the data source and its chunks keep turning up in answers."
    return ConnectionNode(
        f"source:{ds.id}", FILES, "s3" if ds.bucket else "globe", _source_name(ds),
        _SOURCE_WORDS.get(ds.source_type, ds.source_type.replace("_", " ").capitalize()), says, note, tone,
        _source_facts(ds, states), _source_opens(ds),
        "nothing new can be indexed from it. What's already in the index keeps answering until a sync.")


def cut_title(ds: DataSourceInfo) -> str:
    """
    How a data source's files are cut, short enough for a card: '300 tokens, 20% overlap'.
    """
    cfg = ds.chunking or {}
    strategy = cfg.get("chunkingStrategy")
    if strategy == "FIXED_SIZE":
        fixed = cfg.get("fixedSizeChunkingConfiguration") or {}
        return f"{fixed.get('maxTokens', 0):,} tokens, {fixed.get('overlapPercentage', 0)}% overlap"
    return {"HIERARCHICAL": "Small chunks inside larger ones", "SEMANTIC": "Cut where the topic changes",
            "NONE": "Not cut: a file is one chunk"}.get(strategy or "", "About 300 tokens a chunk")


def _parser_model(ds: DataSourceInfo) -> str:
    return _model_id((ds.parsing.get("bedrockFoundationModelConfiguration") or {}).get("modelArn"))


def _cut_node(ds: DataSourceInfo) -> ConnectionNode:
    parser = _parser_model(ds)
    facts = [Fact("Reading", describe_parsing(ds.parsing)), Fact("Cutting", describe_chunking(ds.chunking))]
    if ds.transformation:
        facts.append(Fact("Also", ds.transformation))
    steps = ((ds.raw.get("vectorIngestionConfiguration") or {}).get("customTransformationConfiguration") or {}).get(
        "transformations", [])
    arns = [step["transformationFunction"]["transformationLambdaConfiguration"]["lambdaArn"] for step in steps]
    return ConnectionNode(
        f"cut:{ds.id}", CUT, "scissors", cut_title(ds), f"How {ds.name or ds.id} is read and cut",
        "Each file is read, then cut into chunks. A chunk is what a search finds and what an answer quotes, so this "
        "decides how much an answer sees at once.",
        f"{short_model(parser)} reads pictures too" if parser else "", "", facts,
        [_function_opening(arn) for arn in arns])


def _model_node(info: KnowledgeBaseInfo) -> ConnectionNode | None:
    if not info.embedding_model:
        return None
    dims = f"{info.embedding_dims:,}" if info.embedding_dims else ""
    numbers = f"{dims} numbers" if dims else "a list of numbers"
    facts = [Fact("Model", info.embedding_model, code=True), Fact("Paid", "per file at each sync, and per question")]
    if dims:
        facts.insert(1, Fact("Dimensions", dims))
    return ConnectionNode(
        MODEL_KEY, MODEL, "cpu", embedding_name(info), "Embedding model on Bedrock",
        f"Turns every chunk, and every question, into {numbers}. Chunks whose numbers are close to the question's are "
        "what a search finds. The index is built for this model: changing it means a new knowledge base.",
        f"{dims} numbers a chunk" if dims else "", "", facts, [Opening("See the model", "models", info.embedding_model)],
        "no search works, because a question can't be turned into numbers.")


def store_opening(place: StorePlace, region: str) -> list[Opening]:
    """
    What opens a vector database: its page here when it's OpenSearch, else the AWS console, else nothing.
    """
    if place.kind in ("OPENSEARCH_SERVERLESS", "OPENSEARCH_MANAGED_CLUSTER"):
        words = "Open the collection" if place.kind == "OPENSEARCH_SERVERLESS" else "Open the domain"
        return [Opening(words, "store", place.name)] if arn_region(place.address) in ("", region) else []
    if place.kind == "RDS":
        where = arn_region(place.address) or region
        page = f"rds/home?region={where}#database:id={place.name};is-cluster=true"
        return _console_opening("Open it in the RDS console", console_page(place.address, where, page))
    return []


def embedding_name(info: KnowledgeBaseInfo) -> str:
    """
    'titan-embed-text': its embedding model as people call it.
    """
    return short_model(info.embedding_model)


def _store_icon(kind: str) -> str:
    if kind.startswith("OPENSEARCH"):
        return "opensearch"
    return "s3" if kind == "S3_VECTORS" else "database"


def _store_node(info: KnowledgeBaseInfo, place: StorePlace, prices: dict[str, float] | None,
                region: str) -> ConnectionNode:
    monthly = vector_store_monthly_cost(info, prices)
    facts = [Fact(place.container_words.capitalize() or "Name", place.name, code=True)]
    if monthly is not None:
        facts.append(Fact("At least", f"{human_money(monthly)} a month"))
        note = f"At least {human_money(monthly)} a month"
    else:
        label = idle_cost_label(info, prices)
        note = "" if label == "-" else label.split(",")[0].replace("billed", "Billed", 1)
    says = "The vector database: everything the knowledge base can find is here, not in your files."
    if monthly is not None:
        says += " It's paid for around the clock, asked or not, and deleting the knowledge base doesn't delete it."
    failed = info.status == "FAILED"
    if failed and info.failure_reasons:
        says += f" Bedrock says the knowledge base failed: {info.failure_reasons[0]}"
    return ConnectionNode(
        STORE_KEY, STORE, _store_icon(place.kind), place.name, f"{place.title} {place.container_words}".strip(), says,
        "The knowledge base failed" if failed else note, "bad" if failed else "", facts, store_opening(place, region),
        "every answer stops. A new one means a new knowledge base and a full sync.")


def _index_node(place: StorePlace, region: str) -> ConnectionNode:
    opens = []
    if place.kind.startswith("OPENSEARCH") and arn_region(place.address) in ("", region):
        opens = [Opening("Open the index", "index", place.name, {"index": place.index}),
                 Opening("Look at its documents", "documents", place.name, {"index": place.index})]
    one = "row" if place.kind == "RDS" else "entry"
    return ConnectionNode(
        INDEX_KEY, INDEX, "table", place.index or place.name, place.index_words or place.container_words.capitalize(),
        f"One {one} per chunk. Each sync fills its fields; the wires show which step fills which.",
        facts=[Fact(place.index_words or "Name", place.index, code=True)] if place.index else [], opens=opens,
        gone="every answer stops until a full sync fills a new one.")


_FIELD_WORDS = {
    TEXT_ROLE: ("the chunk's words",
                "The chunk's own words: what a model is given to write an answer from, and what a hybrid search "
                "matches words in."),
    METADATA_ROLE: ("which file, which page",
                    "Where the chunk came from, kept by Bedrock so an answer can cite it. What you write in a file's "
                    ".metadata.json is stored with the chunk too, and a filter can use it."),
    VECTOR_ROLE: ("what a search compares",
                  "The chunk as numbers. A question becomes numbers the same way, and the closest chunks win."),
    "attributes": ("what you can filter on",
                   "What you wrote in each file's .metadata.json, in one column, so a filter doesn't need a column "
                   "for each."),
    "key": ("the row's ID", "What tells one row from another. Bedrock writes it, and nothing searches it."),
}


def field_key(role: str) -> str:
    """
    The key of a field's node: 'field:vector'.
    """
    return f"field:{role}"


def _field_node(each: StoreField, info: KnowledgeBaseInfo) -> ConnectionNode:
    note, says = _FIELD_WORDS[each.role]
    facts = [Fact("Setting", each.setting, code=True)] if each.setting else []
    filled = embedding_name(info) if each.role == VECTOR_ROLE and info.embedding_model else \
        "Bedrock, at each sync"
    facts.append(Fact("Filled by", filled))
    if each.role == VECTOR_ROLE and info.embedding_dims:
        facts.append(Fact("Dimensions made", f"{info.embedding_dims:,}"))
    if not each.name:
        says += " This kind of database keeps it as the record itself, so there's no field to name."
    opens = [Opening("Try a question", "tab", "search")] if each.role in (VECTOR_ROLE, TEXT_ROLE) else []
    return ConnectionNode(field_key(each.role), FIELD, "table", each.name or "the vector itself", "Field", says, note,
                          facts=facts, opens=opens)


def _secret_node(arn: str, region: str) -> ConnectionNode:
    name = _SECRET_SUFFIX.sub("", arn.rsplit(":", 1)[-1])
    where = arn_region(arn) or region
    page = f"secretsmanager/secret?name={name}&region={where}"
    return ConnectionNode(
        SECRET_KEY, BESIDE, "key", name, "Secrets Manager secret",
        "The user name and password (or API key) Bedrock signs in to the database with. Its value is never read here.",
        facts=[Fact("Secret", name, code=True)],
        opens=_console_opening("Open Secrets Manager", console_page(arn, where, page)),
        gone="Bedrock can't sign in, so syncs and answers fail.")


def _media_nodes(info: KnowledgeBaseInfo) -> list[ConnectionNode]:
    """
    The S3 folders Bedrock keeps pictures cut from files in, for a parser that reads them.
    """
    config = (info.raw.get("knowledgeBaseConfiguration") or {}).get("vectorKnowledgeBaseConfiguration") or {}
    places = (config.get("supplementalDataStorageConfiguration") or {}).get("storageLocations") or []
    uris = [(place.get("s3Location") or {}).get("uri", "") for place in places]
    return [ConnectionNode(
        f"media:{uri}", BESIDE, "s3", uri.removeprefix("s3://").split("/")[0], "S3 bucket for pictures",
        "Pictures Bedrock cut out of your files, kept so an answer can show them.",
        facts=[Fact("Folder", uri, code=True)], opens=[Opening("Open the bucket", "bucket", uri)],
        gone="answers can't show the pictures they quote.") for uri in uris if uri]


def _function_opening(arn: str) -> Opening:
    name = arn.split(":function:")[-1].split(":")[0]
    return Opening(f"Open {name}", "function", name, {"region": arn_region(arn)})


def _agent_node(agent: AgentLink, kb_id: str, region: str) -> ConnectionNode:
    is_on = agent.knowledge_bases.get(kb_id, True)
    version = "its working draft" if agent.version == "DRAFT" else f"version {agent.version}"
    facts = [Fact("Read from", version), Fact("Status", agent.status.replace("_", " ").lower())]
    if agent.model:
        facts.append(Fact("Answers with", short_model(agent.model)))
    page = f"bedrock/home?region={region}#/agents/{agent.id}"
    says = "This agent has the knowledge base attached, and searches it by itself when a question needs it."
    if not is_on:
        says = "The knowledge base is attached to this agent but switched off, so the agent doesn't search it."
    if agent.errors.get("functions"):
        says += f" Its Lambda functions couldn't be read ({agent.errors['functions']})."
    return ConnectionNode(
        f"agent:{agent.id}", AGENT, "bot", agent.name or agent.id, "Bedrock agent", says,
        "" if is_on else "Switched off for this one", "" if is_on else "warn", facts,
        _console_opening("Open it in the Bedrock console", console_page("arn:aws:", region, page)),
        "the knowledge base isn't affected.")


def _function_node(arn: str, users: list[tuple[str, str]]) -> ConnectionNode:
    name = arn.split(":function:")[-1].split(":")[0]
    names = ", ".join(dict.fromkeys(agent for agent, _ in users))
    groups = ", ".join(dict.fromkeys(group for _, group in users if group))
    return ConnectionNode(
        f"function:{arn}", FUNCTION, "lambda", name, "Lambda function",
        "An agent runs it for what documents can't answer, like looking something up or making a change. It doesn't "
        "touch the knowledge base.",
        facts=[Fact("Run by", names), Fact("Action group", groups or "-")],
        opens=[Opening("Open the function", "function", name, {"region": arn_region(arn)}),
               Opening("See its errors", "function", name, {"region": arn_region(arn), "tab": "errors"})],
        gone="the agent can still answer from documents.")


def _askers(agents: list[AgentLink], kb_id: str, region: str) -> tuple[list[ConnectionNode], list[ConnectionWire]]:
    nodes = [_agent_node(agent, kb_id, region) for agent in agents]
    wires = [ConnectionWire(STORE_KEY, f"agent:{agent.id}", "" if agent.knowledge_bases.get(kb_id, True) else "warn")
             for agent in agents]
    users: dict[str, list[tuple[str, str]]] = {}
    for agent in agents:
        for each in agent.functions:
            users.setdefault(each.arn, []).append((agent.name or agent.id, each.action_group))
        wires += [ConnectionWire(f"agent:{agent.id}", f"function:{arn}")
                  for arn in dict.fromkeys(each.arn for each in agent.functions)]
    return nodes + [_function_node(arn, by) for arn, by in users.items()], wires


def _here_node() -> ConnectionNode:
    return ConnectionNode(
        HERE_KEY, HERE, "chat", "Chat and Search", "On this page",
        "Ask it something and see which chunks came back, and from which file.", "Try it with your own question",
        opens=[Opening("Ask a question", "tab", "chat"), Opening("Search without an answer", "tab", "search")])


def agent_notes(links: AgentLinks) -> list[str]:
    """
    What the map can't say about who asks: agents that couldn't be read, and callers Bedrock keeps no list of.
    """
    notes = []
    if links.error:
        notes.append(f"The region's agents couldn't be read ({links.error}; needs bedrock:ListAgents), so any that use "
                     "it aren't shown.")
    if links.not_known:
        notes.append(f"What {_plural(len(links.not_known), 'agent')} uses couldn't be read "
                     f"({links.not_known[0].errors['knowledge_bases']}; needs bedrock:ListAgentKnowledgeBases).")
    if links.unread:
        notes.append(f"{_plural(links.unread, 'more agent')} in the region weren't looked at.")
    notes.append("Code that calls Bedrock itself isn't shown: Bedrock keeps no list of who does.")
    return notes


def _indexing_wires(info: KnowledgeBaseInfo, sources: list[ConnectionNode], place: StorePlace | None,
                    has_model: bool) -> list[ConnectionWire]:
    """
    From each data source, through how it's cut and the model, to the fields of the index.
    """
    wires = []
    for ds, node in zip(info.data_sources, sources):
        wires += [ConnectionWire(node.key, f"cut:{ds.id}", node.tone),
                  ConnectionWire(f"cut:{ds.id}", CUTS_KEY, is_inside=True)]
    if has_model and sources:
        wires.append(ConnectionWire(CUTS_KEY, MODEL_KEY))
    fields = place.fields if place else []
    for each in fields:
        start = MODEL_KEY if each.role == VECTOR_ROLE and has_model else CUTS_KEY
        if start == MODEL_KEY or sources:
            wires.append(ConnectionWire(start, field_key(each.role)))
        wires.append(ConnectionWire(field_key(each.role), STORE_KEY, is_inside=True))
    if place and not fields and (has_model or sources):
        wires.append(ConnectionWire(MODEL_KEY if has_model else CUTS_KEY, STORE_KEY))
    return wires


def connection_map(info: KnowledgeBaseInfo, inventory: FileInventory, links: AgentLinks, *, region: str,
                   prices: dict[str, float] | None = None) -> ConnectionMap:
    """
    Everything a knowledge base is connected to, from its settings, its files and the region's agents.
    """
    states: dict[str, Counter[str]] = {ds.id: Counter() for ds in info.data_sources}
    for each in inventory.files:
        states.setdefault(each.data_source_id, Counter())[each.state] += 1
    sources = [_source_node(ds, states[ds.id]) for ds in info.data_sources]
    model = _model_node(info)
    place = store_place(info.vector_store, info.vector_store_detail)
    nodes = [*sources, *(_cut_node(ds) for ds in info.data_sources), *([model] if model else [])]
    if place:
        nodes.append(_store_node(info, place, prices, region))
        if place.index or place.fields:
            nodes.append(_index_node(place, region))
        nodes += [_field_node(each, info) for each in place.fields]
    secret = secret_arn(info)
    beside = ([_secret_node(secret, region)] if secret else []) + _media_nodes(info)
    askers, asker_wires = _askers(links.using(info.id), info.id, region)
    wires = _indexing_wires(info, sources, place, model is not None)
    wires += [ConnectionWire(node.key, STORE_KEY, is_inside=True) for node in beside]
    return ConnectionMap([*nodes, *beside, *askers, _here_node()],
                         [*wires, *asker_wires, ConnectionWire(STORE_KEY, HERE_KEY)], agent_notes(links))


def connections_headline(info: KnowledgeBaseInfo, links: AgentLinks) -> str:
    """
    The map in one sentence: '2 data sources feed OpenSearch Serverless, and 1 agent asks it'.
    """
    place = store_place(info.vector_store, info.vector_store_detail)
    where = place.title if place else "its database"
    count = len(info.data_sources)
    fed = f"{_plural(count, 'data source')} {'feeds' if count == 1 else 'feed'} {where}" if count \
        else f"Nothing feeds {where} yet"
    if links.error:
        return f"{fed}. Which agents ask it couldn't be read."
    agents = len(links.asking(info.id))
    if not agents:
        return f"{fed}, and no agent asks it."
    return f"{fed}, and {_plural(agents, 'agent')} {'asks' if agents == 1 else 'ask'} it."
