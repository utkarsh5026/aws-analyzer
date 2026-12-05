"""
The Bedrock blocks as JSON for the web page (no HTML): every report the page can run for bedrock_kb and bedrock_chat
comes as blocks its components draw (a link in a table as a link, not HTML), on demo.py's fake Bedrock; the answer's markdown as a tree that marks the same
spans and puts the same [n] markers as the notebook's HTML; the question's words, a chunk's repeated text and code as
parts.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest
from moto import mock_aws

from aws_analyzer._bedrock.markdown import _markdown_html, _markdown_tree
from aws_analyzer._bedrock.models import Citation, Passage
from aws_analyzer._bedrock.words import _highlight_parts
from aws_analyzer._kit.highlight import _json_tokens, _python_tokens, _shell_tokens
from aws_analyzer.bedrock_chat import BedrockChatAnalyzer, BedrockChatView
from aws_analyzer.bedrock_kb import BedrockKBAnalyzer, BedrockKBView
from aws_analyzer.bedrock_kb.blocks import _chunk_json
from aws_analyzer.server.runner import ReportRunner, Settings

DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"
QUESTION = "How long do refunds take?"
NOTEBOOK_ONLY = {"Options", "DataGuide"}
KB_CALLS = [
    "kbs()", "kb_info('support-docs')", "syncs('support-docs')", "documents('support-docs')",
    "unsynced('support-docs')", "files('support-docs')", "file('policies/warranty.pdf', kb='support-docs')",
    f"search_file('policies/warranty.pdf', '{QUESTION}', kb='support-docs')", f"search('{QUESTION}', kb='support-docs')",
    "chunk(1)", "link(1)", f"ask('{QUESTION}', kb='support-docs')", "follow_up('And for digital goods?')", "models()",
    f"compare('{QUESTION}', kb='support-docs')",
]
CHAT_CALLS = [
    "use('support-docs')", f"ask('{QUESTION}')", f"retrieve('{QUESTION}')", "transcript()", "code()", "settings()",
    "request()", "inference_profiles()", "kbs()", "models()",
    f"ask_all(['{QUESTION}', 'What does the warranty cover?'])", "results()", "runs()",
]


def _demo_module():
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    module = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def runner():
    with mock_aws():
        clients = _demo_module().seed_bedrock_kb()
        views = {"bedrock_kb": BedrockKBView(BedrockKBAnalyzer(region="us-east-1", **clients), mode="html",
                                             progress="off"),
                 "bedrock_chat": BedrockChatView(BedrockChatAnalyzer(region="us-east-1", **clients), mode="html",
                                                 progress="off")}
        yield ReportRunner(Settings(region="us-east-1"), views=views)


def _html_blocks(runner: ReportRunner, service: str, call: str) -> list[str]:
    report = runner.run_call(service, call)
    blocks = [block for drawn in report.reports for block in drawn["blocks"]]
    assert blocks, f"{call} drew nothing"
    drawn_as_html = [str(block.get("block")) for block in blocks
                     if block["kind"] == "html" and block.get("block") not in NOTEBOOK_ONLY]
    return drawn_as_html + [f"a cell of {block['title'] or 'a table'}" for block in blocks
                            if block["kind"] == "table" and _has_html_cell(block)]


def _has_html_cell(table: dict) -> bool:
    return any(isinstance(cell, dict) and "html" in cell for row in table["rows"] for cell in row)


def test_no_knowledge_base_report_sends_html(runner):
    sent_as_html = {call: _html_blocks(runner, "bedrock_kb", call) for call in KB_CALLS}
    assert {call: blocks for call, blocks in sent_as_html.items() if blocks} == {}


def test_no_chat_report_sends_html(runner):
    sent_as_html = {call: _html_blocks(runner, "bedrock_chat", call) for call in CHAT_CALLS}
    assert {call: blocks for call, blocks in sent_as_html.items() if blocks} == {}


def _inline(nodes: list[dict]) -> list[dict]:
    flat = []
    for node in nodes:
        flat.append(node)
        flat += _inline(node.get("children", []))
        for item in node.get("items", []):
            flat += _inline(item)
    return flat


def test_the_answer_tree_marks_the_spans_and_markers_the_html_does():
    text = "Refunds take **5-7 days**. Then:\n\n- by card\n- by `bank`\n\nAsk [support](https://acme.example)."
    citations = [Citation(0, 26, "", [1]), Citation(36, 54, "", [2])]
    nodes = _inline(_markdown_tree(text, citations))
    html = _markdown_html(text, citations)

    marks = [node["text"] for node in nodes if node["t"] == "mark"]
    assert marks == ["[1]", "[2]"] and html.count("<sup>") == 2
    cited = "".join(node["text"] for node in nodes if node["t"] == "text" and node["cited"])
    assert cited.startswith("Refunds take 5-7 days.")
    assert {node["t"] for node in nodes} >= {"strong", "code", "a", "text", "mark"}
    link = next(node for node in nodes if node["t"] == "a")
    assert link["href"] == "https://acme.example"


def test_a_link_that_may_not_open_has_no_address():
    nodes = _inline(_markdown_tree("[click](javascript:alert(1)) and <b>bold</b>"))
    assert next(node for node in nodes if node["t"] == "a")["href"] == ""
    assert any("<b>" in node.get("text", "") for node in nodes)


def test_inline_markers_become_marker_nodes():
    nodes = _inline(_markdown_tree("Five days [1] or ten [2-3].", inline=True))
    assert [node["text"] for node in nodes if node["t"] == "mark"] == ["[1]", "[2-3]"]


def test_the_questions_words_are_marked_as_parts():
    parts = _highlight_parts("Refunds are refunded <fast>", ["refunds"])
    assert parts == [{"text": "Refunds", "hit": True}, {"text": " are ", "hit": False},
                     {"text": "refunded", "hit": True}, {"text": " <fast>", "hit": False}]
    assert _highlight_parts("no words", []) == [{"text": "no words", "hit": False}]


def test_a_chunk_splits_what_it_repeats_where_the_text_as_written_does():
    passage = Passage(rank=1, text="one  two\nthree four", page=2)
    chunk = _chunk_json(2, passage, len("one two"), [])
    repeated = "".join(part["text"] for part in chunk["repeated"])
    rest = "".join(part["text"] for part in chunk["rest"])
    assert repeated + rest == passage.text and repeated.split() == ["one", "two"]
    assert chunk["page"] == 2 and chunk["number"] == 2


def test_code_tokens_cover_the_code_and_colour_it():
    code = "client.retrieve(knowledgeBaseId='K1', n=5)  # search\n"
    tokens = _python_tokens(code)
    assert "".join(text for text, _ in tokens) == code
    assert ("retrieve", "pf") in tokens and ("n", "pa") in tokens and ("# search", "pc") in tokens
    assert "".join(text for text, _ in _json_tokens('{"a": 1, "b": true}')) == '{"a": 1, "b": true}'


def test_a_command_is_coloured_by_its_program_options_text_and_comments():
    command = 'aws logs tail /aws/lambda/etl --since 1h \\\n  --filter-pattern "ERROR"  # the last hour\nls -la'
    tokens = _shell_tokens(command)

    assert "".join(text for text, _ in tokens) == command
    assert [text for text, colour in tokens if colour == "pf"] == ["aws", "ls"]
    assert [text for text, colour in tokens if colour == "pa"] == ["--since", "--filter-pattern", "-la"]
    assert ('"ERROR"', "js") in tokens and ("# the last hour", "pc") in tokens


def test_a_code_block_in_an_answer_comes_with_its_tokens_unless_it_cites_something():
    text = "```python\nx = f(a=1)\n```\n\n```bash\naws s3 ls\n```\n\n```text\nplain\n```\n\n```python\nx = 1\n```"
    python, bash, plain, cited = _markdown_tree(text, [Citation(len(text) - 9, len(text) - 4, "", [1])])

    assert ("f", "pf") in [tuple(token) for token in python["tokens"]]
    assert [tuple(token) for token in bash["tokens"]][0] == ("aws", "pf")
    assert "tokens" not in plain
    assert "tokens" not in cited
    assert any(child.get("cited") for child in cited["children"])
    shell = "aws bedrock-agent-runtime retrieve --knowledge-base-id K1 --retrieval-query '{\"text\": \"x\"}'"
    shell_tokens = _shell_tokens(shell)
    assert "".join(text for text, _ in shell_tokens) == shell and ("--knowledge-base-id", "pa") in shell_tokens
