"""
Trials of Bedrock knowledge bases: what read_bedrock_kb_facts() writes down about the demo's, that it searches nothing and
opens no file, and a whole trial of them.
"""

from __future__ import annotations

import pytest
from botocore.exceptions import ClientError

from agent_lab.demo import demo_agent
from agent_lab.scripted_model import TrialModel
from agent_lab.trials import TrialPlan, TrialProblem, TrialQuestion, TrialRunner, bedrock_kb_facts, read_bedrock_kb_facts
from agent_lab.trials.facts import FactSheet
from agent_lab.trials.questions import Slot, check_question
from aws_analyzer.agent import AgentAnalyzer
from aws_analyzer.bedrock_kb import BedrockKBAnalyzer

KINDS = {"look_up", "diagnose", "compare", "advise", "trap"}


@pytest.fixture
def core(knowledge_bases):
    return BedrockKBAnalyzer(region="us-east-1", **knowledge_bases)


def _says(sheet: FactSheet) -> dict[str, str]:
    return {fact.key: fact.says for fact in sheet.facts}


def _refuse(core, monkeypatch, operation: str) -> None:
    """
    Has AWS refuse an operation the analyzer's client calls.
    """
    def refused(**_params):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "not authorized"}}, operation)

    monkeypatch.setitem(core.client._handlers, operation, refused)


def test_the_sheet_says_what_is_true_of_the_region_now(core):
    sheet = read_bedrock_kb_facts(core)
    says = _says(sheet)

    assert says["region.kbs"].endswith("4 Bedrock knowledge bases: hr-policies, legacy-faq, sales-playbooks, support-docs.")
    assert says["region.not_active"].endswith(": legacy-faq (FAILED).")
    assert says["region.never_synced"].endswith(": sales-playbooks (crm-exports).")
    assert says["region.last_sync_failed"].endswith(": legacy-faq (faq-archive).")
    assert says["region.idle_costs"].endswith(": support-docs ($350.40).")
    assert sheet.looked_at[0] == "legacy-faq" and len(sheet.looked_at) == 4


def test_a_file_bedrock_has_an_old_version_of_is_not_counted_as_up_to_date(core):
    says = _says(read_bedrock_kb_facts(core))
    assert "has 44 files" in says["support-docs.files"] and "37 indexed as they are in S3 now" in says["support-docs.files"]
    assert "By Bedrock's record alone 39 are indexed" in says["support-docs.files"]
    assert says["support-docs.files_changed"].endswith(": policies/refund-policy.pdf.")
    assert says["support-docs.files_deleted"].endswith(": faq/answer-29.md.")
    assert "catalogue-2019.pdf (The file is encrypted and can't be read)" in says["support-docs.files_failed"]
    assert "onboarding-deck.pptx (.pptx isn't a type Bedrock reads)" in says["support-docs.files_skipped"]
    assert "3 files to deal with" in says["support-docs.since_sync_docs-s3"]
    assert "changed, came or went" in says["hr-policies.since_sync_hr-docs"]


def test_a_failed_sync_comes_with_why_even_when_a_later_one_worked(core):
    says = _says(read_bedrock_kb_facts(core))
    assert "is COMPLETE" in says["support-docs.last_sync_docs-s3"] and "2 failed" in says["support-docs.last_sync_docs-s3"]
    assert "Of the 6 syncs of support-docs, 1 failed: docs-s3's" in says["support-docs.syncs"]
    assert "isn't allowed s3:GetObject" in says["support-docs.syncs"]
    assert "None of its recent syncs completed" in says["legacy-faq.last_sync_faq-archive"]
    assert "never been synced" in says["sales-playbooks.last_sync_crm-exports"]


def test_a_source_whose_documents_have_no_list_is_said_to(core):
    says = _says(read_bedrock_kb_facts(core))
    assert says["support-docs.files_unlisted"].endswith(": help-center (WEB).")
    assert "support-docs.since_sync_help-center" not in says and "hr-policies.files_unlisted" not in says


def test_files_that_cannot_all_be_read_are_not_counted(core, monkeypatch):
    sheet = read_bedrock_kb_facts(core)
    assert "legacy-faq's files of faq-archive: NoSuchBucket" in sheet.problems
    assert sheet.get("legacy-faq.files") is None and sheet.get("region.failed_files") is None

    monkeypatch.setattr(bedrock_kb_facts, "FILES_READ", 10)
    sheet = read_bedrock_kb_facts(core)
    assert sheet.get("support-docs.files") is None and sheet.get("sales-playbooks.files") is not None
    assert "support-docs has more than 10 files, so nothing is said about them" in sheet.problems


def test_the_region_is_compared_by_files_once_every_ones_are_read(core):
    core._clients["s3"].create_bucket(Bucket="legacy-faq-bucket")
    says = _says(read_bedrock_kb_facts(core))
    assert says["region.failed_files"].endswith(": support-docs (2 files).")
    assert says["region.waiting_files"].endswith(": sales-playbooks (5 files), support-docs (3 files).")


def test_without_the_sync_history_nothing_compares_the_region(core, monkeypatch):
    _refuse(core, monkeypatch, "list_ingestion_jobs")
    sheet = read_bedrock_kb_facts(core)
    assert [key for key in _says(sheet) if key.startswith("region.")] == ["region.kbs"]
    assert not [key for key in _says(sheet) if ".last_sync_" in key or key.endswith(".syncs")]
    assert sheet.get("support-docs.embedding") is not None and "support-docs's syncs: AccessDeniedException" in sheet.problems


def test_nothing_is_searched_and_no_file_is_opened(core, monkeypatch):
    def never(*_args, **_kwargs):
        raise AssertionError("the facts must not search or open a file")

    runtime, s3 = core._clients["bedrock-agent-runtime"], core._clients["s3"]
    for operation in ("retrieve", "retrieve_and_generate"):
        monkeypatch.setitem(runtime._handlers, operation, never)
    monkeypatch.setattr(s3, "get_object", never)
    told = " ".join(_says(read_bedrock_kb_facts(core)).values())
    assert "5-7 business days" not in told and "25 days of paid leave" not in told


def test_the_facts_match_what_the_agents_tools_say(core):
    kit = AgentAnalyzer(region="us-east-1", toolkits=["bedrock_kb"], kb_core=core, chat_model=TrialModel()).toolkit("bedrock_kb")
    says = _says(read_bedrock_kb_facts(core))

    for row in kit.find_knowledge_bases()["knowledge_bases"]:
        name = row["name"]
        assert f"{name} is {row['status']}." in says[f"{name}.status"]
        assert row["embedding_model"] in says[f"{name}.embedding"]
        assert (f"{name} ({row['idle_cost_per_month']})" in says["region.idle_costs"]) == row["idle_cost_per_month"].startswith("$")
        if f"{name}.files" in says:
            listed = kit.kb_files(name)
            assert f"{listed['files_total']} files" in says[f"{name}.files"]
            assert f"{listed['counts'].get('Indexed', 0)} indexed as they are" in says[f"{name}.files"] or not listed["counts"].get("Indexed")
            assert all(row["file"].partition(".s3")[0].rpartition("/")[2] in says[f"{name}.files_{row['state']}"]
                       for row in listed["files"] if row["state"] != "indexed")


@pytest.mark.parametrize(("says", "is_kept"), [("refund-policy.pdf changed after it was indexed.", True),
                                               ("answer-29.md changed after it was indexed.", False),
                                               ("hr-policies has it too.", False)])
def test_a_point_names_only_the_files_its_facts_do(core, says, is_kept):
    raw = {"question": "Why does support-docs give old refund rules?",
           "points": [{"says": says, "facts": ["support-docs.files_changed"]}]}
    kept = check_question(raw, Slot(1, "diagnose", "support-docs"), read_bedrock_kb_facts(core), [])
    assert isinstance(kept, TrialQuestion) == is_kept


def test_a_trial_of_knowledge_bases_is_written_asked_and_marked():
    events = []
    with demo_agent(0) as agent:
        TrialRunner(agent, TrialPlan("bedrock_kb", 16, seed=0), events.append).run()
    questions = {event.data["question"].number: event.data["question"] for event in events if event.kind == "question"}
    marks = {event.data["number"]: event.data["mark"].verdict for event in events if event.kind == "marked"}
    marker = next(event.data["check"] for event in events if event.kind == "marker")

    assert len(questions) == 16 and {question.kind for question in questions.values()} == KINDS
    assert set(marks.values()) == {"right", "partly", "wrong"} and not marker.mistakes
    assert all(marks[number] == "right" for number, question in questions.items() if question.kind in ("trap", "advise"))


def test_a_region_with_no_knowledge_bases_has_nothing_to_ask_about(core, monkeypatch):
    monkeypatch.setitem(core.client._handlers, "list_knowledge_bases", lambda **_: {"knowledgeBaseSummaries": []})
    agent = AgentAnalyzer(region="us-east-1", toolkits=["bedrock_kb"], kb_core=core, chat_model=TrialModel())
    runner = TrialRunner(agent, TrialPlan("bedrock_kb"), lambda _event: None)
    runner._reader.toolkit("bedrock_kb")._analyzer = core
    with pytest.raises(TrialProblem, match="no knowledge bases in us-east-1"):
        runner.run()
