"""
What a case is asked in: demo.py's data for the services it names, seeded in moto, the model that answers, and the run
itself (run_case). Each run starts from freshly seeded data, so cases can't leak into each other.
"""

from __future__ import annotations

import contextlib
import importlib.util
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Iterator

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
for folder in (str(ROOT / "src"), str(HERE)):
    if folder not in sys.path:
        sys.path.insert(0, folder)

from bank.case import EvalCase  # noqa: E402
from grading import CaseResult, score  # noqa: E402

REGION = "us-east-1"
FAKE_AWS = {"AWS_ACCESS_KEY_ID": "testing", "AWS_SECRET_ACCESS_KEY": "testing", "AWS_SESSION_TOKEN": "testing",
            "AWS_DEFAULT_REGION": REGION}
SERVICES = ("s3", "dynamodb", "lambda", "bedrock_kb", "apigateway", "sagemaker", "stepfunctions", "opensearch",
            "messaging", "vpc", "cloudwatch")
_BEDROCK_SERVICES = ("bedrock-runtime", "bedrock")
_SUMMARY_STATE = "_summarization_event"
_PERCENTILE = re.compile(r"p\d")


def load_demo() -> Any:
    """
    demo.py, which seeds the data and holds the scripted model. Loaded anew for each run: its data is timed from the
    moment it's loaded, so a run an hour into a long evaluation still has failures "in the last 24 hours".
    """
    spec = importlib.util.spec_from_file_location("aws_analyzer_demo", ROOT / ".claude/skills/demo/demo.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@dataclass
class ModelChoice:
    """
    The model the cases are asked with: its name in the report, the AgentAnalyzer settings that pick it, and the AWS
    services moto lets through to the real AWS (Bedrock's, for a Bedrock model).
    """

    label: str
    settings: dict[str, Any] = field(default_factory=dict)
    passthrough: tuple[str, ...] = ()


def _bedrock_choice(name: str, *, profile: str | None, region: str | None) -> ModelChoice:
    """
    A Bedrock model, made with your real AWS credentials before moto starts, so only its calls leave moto.
    """
    import boto3

    from aws_analyzer.agent import AgentAnalyzer

    session = boto3.Session(profile_name=profile, region_name=region or REGION)
    chat_model = AgentAnalyzer(session, provider="bedrock", model=name)._new_chat_model()
    return ModelChoice(f"bedrock:{name}", {"chat_model": chat_model}, passthrough=_BEDROCK_SERVICES)


def pick_model(spec: str, *, profile: str | None = None, region: str | None = None) -> ModelChoice:
    """
    The model --model names: 'demo', 'bedrock:<name>', a provider-prefixed model, or '' for the environment's.
    """
    from aws_analyzer.agent import AgentAnalyzer

    if spec == "demo":
        return ModelChoice("demo (scripted)", {"chat_model": load_demo()._demo_model()})
    if spec.startswith("bedrock:"):
        return _bedrock_choice(spec.split(":", 1)[1], profile=profile, region=region)
    probe = AgentAnalyzer(region=REGION, model=spec or None)
    if not probe.provider:
        raise SystemExit("No model to ask: pass --model ('openai:gpt-4.1', 'bedrock:sonnet', 'demo', ...) or set "
                         "OPENAI_API_KEY / AZURE_OPENAI_* / AWS_ANALYZER_AGENT_MODEL")
    return ModelChoice(f"{probe.provider}:{probe.model_id}", {"model": spec} if spec else {})


class _WithoutPercentiles:
    """
    moto's CloudWatch client, answering a percentile (p95) with no points: moto can't work one out, and fails the
    whole request instead.
    """

    def __init__(self, client: Any):
        self._client = client

    def __getattr__(self, name: str) -> Any:
        return getattr(self._client, name)

    def get_metric_data(self, **params: Any) -> dict[str, Any]:
        """
        GetMetricData for the statistics moto knows, and an empty result for each of the others.
        """
        queries = params.pop("MetricDataQueries")
        unknown = [q for q in queries if _PERCENTILE.match(q.get("MetricStat", {}).get("Stat", ""))]
        known = [q for q in queries if q not in unknown]
        page = self._client.get_metric_data(MetricDataQueries=known, **params) if known else {"MetricDataResults": []}
        page["MetricDataResults"] += [{"Id": q["Id"], "Timestamps": [], "Values": []} for q in unknown]
        return page


def _metric_reader() -> Any:
    import boto3

    from aws_analyzer.agent.toolkits.cloudwatch_reads import MetricReader

    return MetricReader(region=REGION, client=_WithoutPercentiles(boto3.client("cloudwatch", region_name=REGION)))


def _messaging_core() -> Any:
    """
    acme's queues, topics and rules beside whatever Lambda scene is already there. moto answers for all of it, so the
    analyzer needs no fake client.
    """
    from fake_messaging import seed_beside

    from aws_analyzer.messaging import MessagingAnalyzer

    seed_beside()
    return MessagingAnalyzer(region=REGION)


def _core_makers(demo: Any) -> dict[str, Callable[[], Any]]:
    """
    How each service moto alone can't answer for gets its analyzer: its seeder's fake clients, given to it.
    """
    from aws_analyzer.apigateway import APIGatewayAnalyzer
    from aws_analyzer.bedrock_kb import BedrockKBAnalyzer
    from aws_analyzer.opensearch import OpenSearchAnalyzer
    from aws_analyzer.sagemaker_env import SageMakerAnalyzer
    from aws_analyzer.stepfunctions import StepFunctionsAnalyzer
    from aws_analyzer.vpc import VPCAnalyzer

    return {
        "bedrock_kb": lambda: BedrockKBAnalyzer(region=REGION, **demo.seed_bedrock_kb()),
        "apigateway": lambda: APIGatewayAnalyzer(region=REGION, **demo.seed_apigateway()),
        "sagemaker": lambda: SageMakerAnalyzer(region=REGION, **demo.seed_sagemaker_env()),
        "stepfunctions": lambda: StepFunctionsAnalyzer(region=REGION, **demo.seed_stepfunctions()),
        "opensearch": lambda: OpenSearchAnalyzer(region=REGION, **demo.seed_opensearch()),
        "messaging": _messaging_core,
        "vpc": lambda: VPCAnalyzer(region=REGION, **demo.seed_vpc()),
        "cloudwatch": _metric_reader,
    }


def _seed_services(demo: Any, services: tuple[str, ...]) -> dict[str, Any]:
    """
    Seeds each service's demo data and returns what the agent reads it through: `clients` (Lambda's, for a case's
    setup to wrap) and `cores`, the analyzers made on fake clients. In SERVICES' order, since some build on others.
    """
    world: dict[str, Any] = {"clients": {}, "cores": {}}
    makers = _core_makers(demo)
    for service in SERVICES:
        if service not in services:
            continue
        if service == "s3":
            demo.seed_s3()
        elif service == "dynamodb":
            demo.seed_dynamodb()
        elif service == "lambda":
            world["clients"] = demo.seed_lambda_functions()["clients"]
        else:
            world["cores"][service] = makers[service]()
    return world


@contextlib.contextmanager
def _class_put_back(cls: type) -> Iterator[None]:
    """
    Puts a class's own attributes back afterwards: demo.py's SageMaker machine replaces some of its analyzer's reads.
    """
    before = dict(vars(cls))
    try:
        yield
    finally:
        for name in set(vars(cls)) - set(before):
            delattr(cls, name)
        for name, value in before.items():
            if vars(cls)[name] is not value:
                setattr(cls, name, value)


@contextlib.contextmanager
def seeded_world(demo: Any, model: ModelChoice, services: tuple[str, ...] = ("lambda",)) -> Iterator[dict[str, Any]]:
    """
    moto with these services' demo data, for one run; the model's own AWS services pass through to AWS.
    """
    from moto import mock_aws

    from aws_analyzer.sagemaker_env import SageMakerAnalyzer

    config = {"core": {"passthrough": {"services": list(model.passthrough), "urls": []}}}
    mock = mock_aws(config=config) if model.passthrough else mock_aws()
    mock.start()
    try:
        with _class_put_back(SageMakerAnalyzer):
            yield _seed_services(demo, services)
    finally:
        mock.stop()


def _shrink_window(core: Any, tokens: int) -> None:
    """
    Has the agent take its model to hold only this many input tokens, so it summarizes sooner. The model is copied: a
    chat model passed in is shared by every case.
    """
    chat_model = core._chat()
    profile = {**(chat_model.profile or {}), "max_input_tokens": tokens}
    core.chat_model = chat_model.model_copy(update={"profile": profile})


def _was_summarized(core: Any) -> bool:
    """
    Whether the agent's conversation has been summarized: deepagents keeps the newest summary beside its messages.
    """
    state = core._harness().get_state({"configurable": {"thread_id": core.thread}})
    return state.values.get(_SUMMARY_STATE) is not None


def ask_case(case: EvalCase, model: ModelChoice, world: dict[str, Any], *, services: tuple[str, ...],
             question: str) -> CaseResult:
    """
    Asks the question in this seeded world, the case's earlier questions first, and grades the last answer.
    """
    from aws_analyzer.agent import AgentAnalyzer

    settings = {"lambda_clients": world["clients"], "cores": world["cores"],
                **(case.setup(world) if case.setup else {})}
    core = AgentAnalyzer(region=REGION, toolkits=list(services), interrupt_on=False, ask_more=False,
                         **model.settings, **settings)
    if case.window is not None:
        _shrink_window(core, case.window)
    earlier = [core.ask(earlier_question) for earlier_question in case.before]
    answer = core.ask(question)

    result = score(case, answer, earlier=earlier, summarized=_was_summarized(core))
    result.model, result.question = model.label, question
    return result


def run_case(case: EvalCase, model: ModelChoice, demo: Any, *, wording: int = 0,
             all_tools: bool = False) -> CaseResult:
    """
    Asks one case once, on freshly seeded data. `wording` is which of the case's wordings to ask (0: its own). With
    `all_tools` the agent has every service's tools and data, as AgentView() does, not only the case's.
    """
    services = SERVICES if all_tools else case.services
    with seeded_world(demo, model, services) as world:
        result = ask_case(case, model, world, services=services, question=case.wordings()[wording])
    result.wording = wording
    return result
