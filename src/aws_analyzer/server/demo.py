"""
`aws-analyzer demo`: the whole page on a made-up account, acme's, with no AWS account, credentials or cost. moto (a fake
AWS in this process's memory, the `demo` extra) and the fakes our own tests run on answer every call, so what the page
does is what it does on a real one; stopping the server throws the account away.

The made-up data is written once: the wheel ships the seeds beside this file (pyproject.toml's force-include, in
demo_data/), and a checkout reads them where they live, .claude/skills/demo/demo.py and tests/fake_*.py.

Nothing here can reach AWS, in two ways that don't lean on each other: leave_aws_behind() takes this process's
credentials, profile and config away before anything else, and refuse_aws() makes botocore refuse to send any request
the fakes didn't answer. Nor does it start a container, which is how moto runs a function
that an upload or a message sets off (start_no_containers()). Both last as long as the process, so a thread still reading while the server stops is refused
too.
"""

from __future__ import annotations

import gc
import importlib
import logging
import os
import sys
import threading
import warnings
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from .._kit.preflight import ALLOWED, MISSING, NOTHING_ALLOWS, PolicyAnswer
from .catalog import BY_KEY

REGION = "us-east-1"
LOCKED_BUCKET = "demo-models"
HALF_ROLE = "/sfn-refund-approvals"
INSTALLED_DATA = Path(__file__).with_name("demo_data")
CHECKOUT = Path(__file__).resolve().parents[3]
CHECKOUT_DATA = (CHECKOUT / ".claude" / "skills" / "demo", CHECKOUT / "tests")

FAKE_AWS = {"AWS_ACCESS_KEY_ID": "testing", "AWS_SECRET_ACCESS_KEY": "testing", "AWS_SESSION_TOKEN": "testing",
            "AWS_DEFAULT_REGION": REGION, "AWS_REGION": REGION, "AWS_EC2_METADATA_DISABLED": "true",
            "AWS_CONFIG_FILE": os.devnull, "AWS_SHARED_CREDENTIALS_FILE": os.devnull}
REAL_AWS = ("AWS_PROFILE", "AWS_DEFAULT_PROFILE", "AWS_ROLE_ARN", "AWS_WEB_IDENTITY_TOKEN_FILE",
            "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI", "AWS_CONTAINER_CREDENTIALS_FULL_URI", "AWS_BEARER_TOKEN_BEDROCK")
KEPT_FILES = ("AWS_ANALYZER_HISTORY", "AWS_ANALYZER_WATCHES", "AWS_ANALYZER_MCP", "AWS_ANALYZER_MODEL_FILE",
              "AWS_ANALYZER_COMMANDS")

LIVE_EVERY = timedelta(seconds=40)
LIVE_EXECUTIONS = 90
LIVE_ENDED = 3
INVOKE_SECONDS = "6"
THINKS_FOR = 1.2
REPORT_API_AGE = timedelta(days=20)

ONLY_ANSWERS = (
    "This demo's agent is a script, not a model, and it knows three questions:\n\n"
    "- **Which Lambda functions failed last night?** shows how it works: what it reads, what it cites and what it says "
    "to do.\n"
    "- **Look into each Lambda that failed, side by side** shows it handing each one to a helper agent.\n"
    "- **Give me a CSV of the Lambdas that failed** shows it making a file, every value checked against what it read.\n\n"
    "On your own account (`aws-analyzer serve`) it's a real model that you pick, and it answers questions about every "
    "service here.")


@dataclass
class DemoScene:
    """
    The made-up account, ready to serve: a View per service that needs its fakes, and the scripted agent's.
    """

    views: dict[str, Any]
    agent: Any


def leave_aws_behind() -> None:
    """
    Takes everything that could reach a real account out of this process: its credentials, profile, role and config
    files, any endpoint of its own, and the files the page keeps about real accounts (what's watched, the agent's
    model and servers).
    """
    for name in [*REAL_AWS, *(name for name in os.environ if name.startswith("AWS_ENDPOINT_URL"))]:
        os.environ.pop(name, None)
    os.environ.update(FAKE_AWS)
    os.environ.update(dict.fromkeys(KEPT_FILES, "off"))
    os.environ.setdefault("AWS_ANALYZER_DEMO_INVOKE_SECONDS", INVOKE_SECONDS)
    logging.getLogger("botocore.credentials").setLevel(logging.WARNING)


def refuse_aws() -> None:
    """
    Makes botocore refuse every request that would leave this process: moto answers before one is sent, so only what
    it has no answer for gets here.
    """
    from botocore.exceptions import EndpointConnectionError
    from botocore.httpsession import URLLib3Session

    def refuse(_session: Any, request: Any) -> None:
        raise EndpointConnectionError(endpoint_url=request.url, error="the demo's account is made up")

    URLLib3Session.send = refuse


def start_no_containers() -> None:
    """
    Keeps moto from running a function in a Docker container, pulling its image first, when a file or a message it
    was sent sets the function off. Invoke, on a function's page, is answered by the seeds.
    """
    from moto.awslambda.models import LambdaFunction

    def run_nothing(_function: Any, _event: Any = None) -> tuple[str, bool, str]:
        return "null", False, ""

    LambdaFunction._invoke_lambda = run_nothing


def _data(name: str) -> Any:
    """
    One of the seeds' modules (demo, fake_watch), from the wheel's copy or the checkout's own.
    """
    for folder in (INSTALLED_DATA,) if INSTALLED_DATA.is_dir() else CHECKOUT_DATA:
        if str(folder) not in sys.path:
            sys.path.insert(0, str(folder))
    return importlib.import_module(name)


def simulated(principal: str, actions: list[str], resource: str) -> dict[str, PolicyAnswer]:
    """
    IAM's policy simulator, which moto hasn't got: a role named etl is allowed nothing, the role of the state machine
    refund-approvals can't call its last function, and anyone else may do everything but write to LOCKED_BUCKET, so the
    check before a job has something to stop.
    """
    nothing = PolicyAnswer(MISSING, NOTHING_ALLOWS)
    is_locked = resource.startswith(f"arn:aws:s3:::{LOCKED_BUCKET}/")

    def is_missing(action: str) -> bool:
        return (principal.endswith("/etl") or (is_locked and action.startswith("s3:Put"))
                or (principal.endswith(HALF_ROLE) and action == "lambda:InvokeFunction"))

    return {action: nothing if is_missing(action) else PolicyAnswer(ALLOWED) for action in actions}


def _live_executions(now: datetime) -> dict[str, tuple[str, datetime]]:
    """
    Executions of order-fulfilment to watch as they run: ord-live-0, ord-live-1, ... one every LIVE_EVERY, of each
    kind in turn (one that retries, one that fails, one with 200 items); LIVE_ENDED begin before now.
    """
    kinds = _data("fake_live_execution").KINDS[1:]
    begins = now - LIVE_ENDED * LIVE_EVERY
    return {f"ord-live-{number}": (kinds[number % len(kinds)], begins + number * LIVE_EVERY)
            for number in range(LIVE_EXECUTIONS)}


def _analyzers(demo: Any, now: datetime) -> dict[str, Any]:
    """
    Every service's analyzer on its made-up data. The order matters: S3, DynamoDB and Lambda first, which the others
    build on, and the log groups last, which count the lines the others wrote.
    """
    import boto3

    from ..apigateway import APIGatewayAnalyzer
    from ..athena import AthenaAnalyzer
    from ..bedrock_chat import BedrockChatAnalyzer
    from ..bedrock_kb import BedrockKBAnalyzer
    from ..ecs import ECSAnalyzer
    from ..glue import GlueAnalyzer
    from ..iam import IAMAnalyzer
    from ..lambda_functions import LambdaAnalyzer
    from ..opensearch import OpenSearchAnalyzer
    from ..rds import RDSAnalyzer
    from ..redshift import RedshiftAnalyzer
    from ..s3 import S3Analyzer
    from ..sagemaker_env import SageMakerAnalyzer
    from ..stepfunctions import StepFunctionsAnalyzer

    demo.seed_s3()
    _data("fake_s3_lake").seed(now)
    demo.seed_dynamodb()
    s3 = S3Analyzer(region=REGION)
    s3._simulate = simulated
    lambdas = LambdaAnalyzer(region=REGION, **demo.seed_lambda_functions())
    demo._backdate_function("report-api", now - REPORT_API_AGE)
    bedrock = demo.seed_bedrock_kb()
    demo.seed_vpc()
    _data("fake_messaging").seed_beside()
    _data("fake_watch").make_inventory()
    _data("fake_watch").seed_minutes(now)
    _data("fake_watch").seed_ahead(now)
    apis = APIGatewayAnalyzer(region=REGION, **demo.seed_apigateway())
    _data("fake_apigateway_setup").tell_story(apis, now)
    sagemaker = SageMakerAnalyzer(region=REGION, **demo.seed_sagemaker_env())
    demo.fill_machine_history(sagemaker).ask()
    states = demo.seed_stepfunctions()
    _data("fake_live_execution").seed_live(states["clients"], boto3.client("logs"), _live_executions(now))
    analyzers = {"s3": s3, "lambda_functions": lambdas,
                 "bedrock_kb": BedrockKBAnalyzer(region=REGION, **bedrock),
                 "bedrock_chat": BedrockChatAnalyzer(region=REGION, **bedrock),
                 "apigateway": apis, "sagemaker_env": sagemaker,
                 "stepfunctions": StepFunctionsAnalyzer(region=REGION, **states),
                 "opensearch": OpenSearchAnalyzer(region=REGION, **demo.seed_opensearch()),
                 "athena": AthenaAnalyzer(region=REGION, **demo.seed_athena()),
                 "ecs": ECSAnalyzer(region=REGION, **demo.seed_ecs()),
                 "glue": GlueAnalyzer(region=REGION, **demo.seed_glue()),
                 "rds": RDSAnalyzer(region=REGION, **demo.seed_rds()),
                 "redshift": RedshiftAnalyzer(region=REGION, **demo.seed_redshift()),
                 "iam": IAMAnalyzer(region=REGION, **demo.seed_iam())}
    for service in ("bedrock_kb", "stepfunctions", "apigateway"):
        analyzers[service]._simulate = simulated
    demo.seed_cloudwatch_logs()
    return analyzers


def _view(service: str, core: Any) -> Any:
    """
    A service's View on its analyzer, as the runner makes one on a real account.
    """
    return BY_KEY[service].view_class()(core, mode="html", progress="off")


def seed_scene() -> DemoScene:
    """
    Makes acme's account in the moto mock that's running. The agent lists acme's Bedrock models, and whichever is
    picked is the scripted model too, since no real one can be reached.
    """
    from ..agent import AgentView

    now = datetime.now(timezone.utc)
    demo = _data("demo")
    analyzers = _analyzers(demo, now)
    agent = AgentView(mode="html", progress="off", toolkits=["lambda", "s3", "vpc"], subagents=True,
                      lambda_clients=analyzers["lambda_functions"]._given, chat_model=demo._demo_model(ONLY_ANSWERS, thinks_for=THINKS_FOR))
    agent.core._clients["bedrock"] = analyzers["bedrock_chat"]._clients["bedrock"]
    agent.core._new_chat_model = lambda: demo._demo_model(ONLY_ANSWERS, thinks_for=THINKS_FOR).model_copy(
        update={"model_name": f"{agent.core.model_id} (scripted)"})
    return DemoScene({service: _view(service, core) for service, core in analyzers.items()}, agent)


@contextmanager
def _without_collecting() -> Iterator[None]:
    """
    Holds the garbage collector back while the account is made: it's all kept, so looking through it again and again
    for what to throw away only takes time.
    """
    gc.disable()
    try:
        yield
    finally:
        gc.freeze()
        gc.enable()


@contextmanager
def demo_account() -> Iterator[DemoScene]:
    """
    acme's account, for as long as it's open. An ImportError that says what to install when moto isn't there.
    """
    try:
        moto = importlib.import_module("moto")
    except ImportError as exc:
        raise ImportError("The demo's made-up AWS account needs moto, a fake AWS: "
                          'pip install "aws-analyzer[demo]"') from exc
    leave_aws_behind()
    refuse_aws()
    start_no_containers()
    stopping = threading.Event()
    worker = threading.Thread(target=_data("fake_messaging").work_orders, args=(stopping,), name="demo-queue", daemon=True)
    with warnings.catch_warnings(), moto.mock_aws():
        warnings.simplefilter("ignore")
        with _without_collecting():
            scene = seed_scene()
        worker.start()
        try:
            yield scene
        finally:
            stopping.set()
            worker.join()
