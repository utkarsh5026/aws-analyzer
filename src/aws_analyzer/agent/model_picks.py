"""
Which models the agent can answer with, picked rather than typed: whether an Amazon Bedrock model can call tools
(the agent only works through them, so one that can't is listed but can't be picked), the three Bedrock models worth
offering first (fast and cheap, balanced, most capable: the newest of each kind the region serves), and the model
names worth suggesting for the other providers. Everything here is pure, so the web page's model picker and its tests
need no AWS.

NO_TOOL_USE holds the Bedrock model IDs, by prefix, that Converse can't give tools to, from AWS's "Supported models
and model features" page for the Converse API (read December 2026). A model it doesn't name is taken to call tools,
so a model newer than the table is never wrongly kept from being picked. BedrockListing is what
AgentAnalyzer._bedrock_listing() reads: the region's models and its inference profiles as Bedrock returned them.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .._bedrock.models import ModelInfo
from .._bedrock.prices import short_model

NO_TOOL_USE = (
    "ai21.j2",
    "ai21.jamba-instruct",
    "amazon.titan-text",
    "anthropic.claude-instant",
    "anthropic.claude-v2",
    "cohere.command-light-text",
    "cohere.command-text",
    "deepseek.r1",
    "meta.llama2",
    "meta.llama3-2-1b",
    "meta.llama3-2-3b",
    "meta.llama3-70b",
    "meta.llama3-8b",
    "mistral.mistral-7b",
    "mistral.mixtral-8x7b",
)
SUGGESTED_MODELS: dict[str, tuple[str, ...]] = {
    "openai": ("gpt-4.1", "gpt-4.1-mini", "gpt-5", "gpt-5-mini", "o4-mini"),
    "anthropic": ("claude-sonnet-4-5", "claude-haiku-4-5", "claude-opus-4-5"),
    "google_genai": ("gemini-2.5-pro", "gemini-2.5-flash"),
    "ollama": ("llama3.1", "qwen2.5", "mistral-nemo"),
}
_PROFILE_PREFIX = re.compile(r"^(?:us|eu|apac|ap|ca|jp|au|sa|global|us-gov)\.")
_VERSION_NUMBER = re.compile(r"\d+")
_DATE = re.compile(r"-(\d{8})")
_PROVISIONED_ONLY = "provisioned only"
_ACTIVE = "ACTIVE"
_ARN = "arn:"


@dataclass(frozen=True)
class PickKind:
    """
    A kind of model offered first: its key, its title on the card, why you'd pick it, and the model families that
    are that kind, in the order they're looked for (Claude's 'claude-haiku' before Amazon's 'nova-lite').
    """

    key: str
    title: str
    why: str
    families: tuple[str, ...]


PICK_KINDS = (
    PickKind("fast", "Fast and cheap", "Quick answers, at the lowest price of the three.",
             ("claude-haiku", "nova-lite", "nova-micro")),
    PickKind("balanced", "Balanced", "Good for most questions about your account.",
             ("claude-sonnet", "nova-pro")),
    PickKind("capable", "Most capable", "Long investigations across many services.",
             ("claude-opus", "nova-premier")),
)


@dataclass(frozen=True)
class QuickPick:
    """
    A model offered first: its kind's key, title and why, and the foundation model ID it is.
    """

    kind: str
    title: str
    why: str
    model_id: str


@dataclass(frozen=True)
class BedrockListing:
    """
    What Bedrock lists in a region: its text models and how to call each (_bedrock's parse_models), and its
    inference profiles as ListInferenceProfiles returned them (None when they couldn't be listed).
    """

    region: str
    models: list[ModelInfo]
    profiles: list[dict[str, Any]] | None


def calls_tools(model_id: str) -> bool:
    """
    Whether Bedrock's Converse can give the model tools, which the agent needs: 'meta.llama3-70b-instruct-v1:0' ->
    False, 'apac.anthropic.claude-haiku-4-5-20251001-v1:0' -> True. A model NO_TOOL_USE doesn't name is taken to.
    """
    bare = _PROFILE_PREFIX.sub("", model_id.strip().lower())
    return not bare.startswith(NO_TOOL_USE)


def _is_pickable(model: ModelInfo) -> bool:
    """
    Whether a model can be offered first: a foundation model (not one of your profiles) that's active, callable
    without provisioned throughput, and can call tools.
    """
    is_callable = model.via != _PROVISIONED_ONLY and model.status == _ACTIVE
    return is_callable and not model.id.startswith(_ARN) and calls_tools(model.id)


def newness(model_id: str) -> tuple[tuple[int, ...], str]:
    """
    How new a model is, from its ID, to sort by: its version numbers ('claude-haiku-4-5' -> (4, 5)), then its date.
    """
    numbers = tuple(int(number) for number in _VERSION_NUMBER.findall(short_model(model_id)))
    dated = _DATE.search(model_id)
    return numbers, dated.group(1) if dated else ""


def _newest_of(kind: PickKind, models: list[ModelInfo]) -> ModelInfo | None:
    """
    The newest model of the first of the kind's families the region serves; None when it serves none of them.
    """
    for family in kind.families:
        found = [model for model in models if family in short_model(model.id)]
        if found:
            return max(found, key=lambda model: newness(model.id))
    return None


def quick_picks(models: list[ModelInfo]) -> list[QuickPick]:
    """
    The models worth offering first, from a region's model list: the newest fast and cheap one, the newest balanced
    one and the newest most capable one (Claude Haiku, Sonnet and Opus, else Amazon Nova's), each only when the region
    serves one that can call tools. Two kinds never offer the same model.
    """
    usable = [model for model in models if _is_pickable(model)]
    picks: list[QuickPick] = []
    for kind in PICK_KINDS:
        model = _newest_of(kind, usable)
        if model is None or any(pick.model_id == model.id for pick in picks):
            continue
        picks.append(QuickPick(kind.key, kind.title, kind.why, model.id))
    return picks


def suggested_models(provider: str, default: str = "", example: str = "") -> list[str]:
    """
    The model names worth suggesting for a provider other than Bedrock (whose models are listed from the region): its
    default and example first, then SUGGESTED_MODELS', each once.
    """
    names = (default, example, *SUGGESTED_MODELS.get(provider, ()))
    return list(dict.fromkeys(name for name in names if name))
