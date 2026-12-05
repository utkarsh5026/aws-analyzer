"""
The Agent page's model picker: which Bedrock models can call tools, the three offered first (agent/model_picks.py),
the names suggested for the other providers, and GET /api/agent/models (server/agent_models.py) on a stubbed Bedrock
in Mumbai: every way to call each model, your application profile under the model it points to, the model in use,
what's kept between reads and the words a refusal gets.
"""

from __future__ import annotations

import boto3
import pytest
from botocore.stub import Stubber
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer._bedrock import parse_models
from aws_analyzer.agent import AgentView
from aws_analyzer.agent.model_picks import calls_tools, quick_picks, suggested_models
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}
REGION = "ap-south-1"
ACCOUNT = "123456789012"
HAIKU = "anthropic.claude-haiku-4-5-20251001-v1:0"
SONNET = "anthropic.claude-sonnet-4-5-20250929-v1:0"
OLD_SONNET = "anthropic.claude-3-7-sonnet-20250219-v1:0"
LLAMA = "meta.llama3-70b-instruct-v1:0"
NOVA = "amazon.nova-pro-v1:0"
TEAM_PROFILE = f"arn:aws:bedrock:{REGION}:{ACCOUNT}:application-inference-profile/k3x9agent"


def _model(model_id: str, name: str, provider: str, *, on_demand: bool = False) -> dict:
    return {"modelArn": f"arn:aws:bedrock:{REGION}::foundation-model/{model_id}", "modelId": model_id,
            "modelName": name, "providerName": provider, "outputModalities": ["TEXT"],
            "inferenceTypesSupported": ["ON_DEMAND" if on_demand else "INFERENCE_PROFILE"],
            "modelLifecycle": {"status": "ACTIVE"}}


def _profile(prefix: str, model_id: str, name: str) -> dict:
    return {"inferenceProfileName": name, "inferenceProfileId": f"{prefix}.{model_id}",
            "inferenceProfileArn": f"arn:aws:bedrock:{REGION}:{ACCOUNT}:inference-profile/{prefix}.{model_id}",
            "models": [{"modelArn": f"arn:aws:bedrock:{REGION}::foundation-model/{model_id}"}],
            "status": "ACTIVE", "type": "SYSTEM_DEFINED"}


MODELS = [
    _model(HAIKU, "Claude Haiku 4.5", "Anthropic"),
    _model(SONNET, "Claude Sonnet 4.5", "Anthropic"),
    _model(OLD_SONNET, "Claude 3.7 Sonnet", "Anthropic"),
    _model(LLAMA, "Llama 3 70B Instruct", "Meta", on_demand=True),
    _model("meta.llama3-2-90b-instruct-v1:0", "Llama 3.2 90B Instruct", "Meta", on_demand=True),
    _model(NOVA, "Nova Pro", "Amazon", on_demand=True),
]
SYSTEM_PROFILES = [
    _profile("apac", HAIKU, "APAC Claude Haiku 4.5"),
    _profile("global", HAIKU, "Global Claude Haiku 4.5"),
    _profile("apac", SONNET, "APAC Claude Sonnet 4.5"),
    _profile("global", SONNET, "Global Claude Sonnet 4.5"),
    _profile("apac", OLD_SONNET, "APAC Claude 3.7 Sonnet"),
]
YOUR_PROFILES = [
    {"inferenceProfileName": "agent-sonnet-team", "inferenceProfileId": "k3x9agent", "inferenceProfileArn": TEAM_PROFILE,
     "models": [{"modelArn": f"arn:aws:bedrock:{REGION}::foundation-model/{SONNET}"}], "status": "ACTIVE",
     "type": "APPLICATION"},
]


def _listed(stubber: Stubber, *, profiles: bool = True) -> None:
    stubber.add_response("list_foundation_models", {"modelSummaries": MODELS}, {"byOutputModality": "TEXT"})
    if not profiles:
        stubber.add_client_error("list_inference_profiles", "AccessDeniedException")
        return
    stubber.add_response("list_inference_profiles", {"inferenceProfileSummaries": SYSTEM_PROFILES},
                         {"typeEquals": "SYSTEM_DEFINED"})
    stubber.add_response("list_inference_profiles", {"inferenceProfileSummaries": YOUR_PROFILES},
                         {"typeEquals": "APPLICATION"})


def test_a_model_calls_tools_unless_bedrock_says_it_cant():
    assert calls_tools(f"apac.{HAIKU}") and calls_tools(NOVA) and calls_tools(TEAM_PROFILE)
    assert not calls_tools(LLAMA) and not calls_tools("mistral.mixtral-8x7b-instruct-v0:1")
    assert calls_tools("meta.llama3-2-90b-instruct-v1:0") and not calls_tools("us.meta.llama3-2-1b-instruct-v1:0")
    assert calls_tools("anthropic.claude-fable-9-v1:0")


def test_the_quick_picks_are_the_newest_haiku_sonnet_and_opus_the_region_serves():
    models = parse_models(MODELS, SYSTEM_PROFILES, REGION)
    picks = quick_picks(models)
    assert [(pick.kind, pick.model_id) for pick in picks] == [("fast", HAIKU), ("balanced", SONNET)]
    assert picks[0].title == "Fast and cheap" and "lowest price" in picks[0].why


def test_without_claude_the_quick_picks_are_amazon_novas():
    nova = [_model(f"amazon.nova-{size}-v1:0", f"Nova {size.title()}", "Amazon", on_demand=True)
            for size in ("micro", "lite", "pro", "premier")]
    picks = quick_picks(parse_models(nova, [], REGION))
    assert [pick.model_id for pick in picks] == ["amazon.nova-lite-v1:0", "amazon.nova-pro-v1:0",
                                                 "amazon.nova-premier-v1:0"]


def test_a_model_only_provisioned_throughput_serves_is_never_a_quick_pick():
    picks = quick_picks(parse_models(MODELS, [], REGION))
    assert [(pick.kind, pick.model_id) for pick in picks] == [("balanced", NOVA)]


def test_other_providers_get_their_default_then_well_known_names():
    assert suggested_models("openai", "gpt-4.1", "gpt-4.1")[:2] == ["gpt-4.1", "gpt-4.1-mini"]
    assert suggested_models("azure", "", "prod-gpt-4o") == ["prod-gpt-4o"]


@pytest.fixture
def bedrock(monkeypatch):
    for name in ("AWS_ANALYZER_HISTORY", "AWS_ANALYZER_MCP", "AWS_ANALYZER_MODEL_FILE"):
        monkeypatch.setenv(name, "off")
    with mock_aws():
        view = AgentView(mode="text", progress="off", toolkits=["lambda"], region=REGION, provider="bedrock",
                         model=TEAM_PROFILE)
        control = boto3.client("bedrock", region_name=REGION)
        view.core._clients["bedrock"] = control
        stubber = Stubber(control)
        with stubber, TestClient(create_app(ReportRunner(Settings(region=REGION)), TOKEN, agent=view)) as client:
            yield client, stubber, view


def _company(page: dict, name: str) -> dict:
    return next(company for company in page["providers"] if company["provider"] == name)


def _named(company: dict, name: str) -> dict:
    return next(model for model in company["models"] if model["name"] == name)


def test_every_way_to_call_each_model_with_your_profile_under_its_model(bedrock):
    client, stubber, _ = bedrock
    _listed(stubber)

    page = client.get("/api/agent/models", headers=HEADERS).json()

    assert page["region"] == REGION and page["problems"] == []
    sonnet = _named(_company(page, "Anthropic"), "Claude Sonnet 4.5")
    assert [(route["kind"], route["label"]) for route in sonnet["routes"]] == [
        ("cross-region", "Asia Pacific"), ("cross-region", "Global"), ("yours", "agent-sonnet-team")]
    assert sonnet["routes"][0]["is_default"] and sonnet["routes"][0]["invoke_id"] == f"apac.{SONNET}"
    assert sonnet["in_use"] and page["in_use"] == TEAM_PROFILE
    assert [pick["model_id"] for pick in page["picks"]] == [HAIKU, SONNET]
    names = [model["name"] for model in _company(page, "Anthropic")["models"]]
    assert names == ["Claude Haiku 4.5", "Claude Sonnet 4.5", "Claude 3.7 Sonnet"]


def test_models_that_cant_call_tools_are_listed_last(bedrock):
    client, stubber, _ = bedrock
    _listed(stubber)

    meta = _company(client.get("/api/agent/models", headers=HEADERS).json(), "Meta")

    assert [(model["name"], model["calls_tools"]) for model in meta["models"]] == [
        ("Llama 3.2 90B Instruct", True), ("Llama 3 70B Instruct", False)]


def test_the_listing_is_kept_until_asked_again(bedrock):
    client, stubber, view = bedrock
    _listed(stubber)
    _listed(stubber)

    client.get("/api/agent/models", headers=HEADERS)
    view.core.model_id = "haiku"
    again = client.get("/api/agent/models", headers=HEADERS).json()
    assert again["in_use"] == f"apac.{HAIKU}"
    with pytest.raises(AssertionError):
        stubber.assert_no_pending_responses()

    client.get("/api/agent/models?refresh=true", headers=HEADERS)
    stubber.assert_no_pending_responses()


def test_without_the_profiles_it_says_what_isnt_listed(bedrock):
    client, stubber, _ = bedrock
    _listed(stubber, profiles=False)

    page = client.get("/api/agent/models", headers=HEADERS).json()

    assert "bedrock:ListInferenceProfiles" in page["problems"][0]
    assert {company["provider"] for company in page["providers"]} == {"Amazon", "Meta"}


def test_a_refused_model_list_says_which_permission(bedrock):
    client, stubber, _ = bedrock
    stubber.add_client_error("list_foundation_models", "AccessDeniedException")

    answer = client.get("/api/agent/models", headers=HEADERS)

    assert answer.status_code == 403 and "bedrock:ListFoundationModels" in answer.json()["message"]


def test_the_setup_suggests_model_names_for_each_provider(bedrock):
    client, _, _ = bedrock
    providers = client.get("/api/agent/setup", headers=HEADERS).json()["model"]["providers"]
    openai = next(each for each in providers if each["name"] == "openai")
    assert "gpt-4.1-mini" in openai["suggestions"]
