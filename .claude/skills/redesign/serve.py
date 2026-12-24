"""
The web page on demo data for /redesign: the same moto scene tests/test_web_page.py serves (demo.py's S3, Lambda, VPC, API Gateway, SageMaker, Step Functions,
SQS, SNS and EventBridge, and CloudWatch Logs, whose groups get new lines every second for Live, the last hour's minutes for Watch, and the agent on its scripted model),
on http://127.0.0.1:8765/?token=page-test-token. Run it from the repo root and leave it running in the background.
Restart it only after a Python change; a `make web` is picked up on reload.
"""

from __future__ import annotations

import os
import sys
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PORT = 8765
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "tests")]
os.environ.setdefault("AWS_ACCESS_KEY_ID", "testing")
os.environ.setdefault("AWS_SECRET_ACCESS_KEY", "testing")
os.environ["AWS_DEFAULT_REGION"] = "us-east-1"
os.environ["AWS_ANALYZER_HISTORY"] = "off"
os.environ["AWS_ANALYZER_WATCHES"] = "off"
os.environ.setdefault("AWS_ANALYZER_DEMO_INVOKE_SECONDS", "6")

import boto3  # noqa: E402
import uvicorn  # noqa: E402
from moto import mock_aws  # noqa: E402

import fake_live_execution  # noqa: E402
import fake_logs  # noqa: E402
import fake_messaging  # noqa: E402
import test_web_page as page_tests  # noqa: E402
from aws_analyzer.apigateway import APIGatewayAnalyzer, APIGatewayView  # noqa: E402
from aws_analyzer.sagemaker_env import SageMakerAnalyzer, SageMakerView  # noqa: E402
from aws_analyzer.server.app import create_app  # noqa: E402
from aws_analyzer.server.runner import ReportRunner, Settings  # noqa: E402
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer, StepFunctionsView  # noqa: E402
from fake_watch import seed_minutes  # noqa: E402


LIVE_EVERY = timedelta(seconds=40)
LIVE_EXECUTIONS = 45
LIVE_ENDED = 3


def _live_executions() -> dict[str, tuple[str, datetime]]:
    """
    Executions of order-fulfilment to watch as they run: ord-live-0, ord-live-1, ... one every LIVE_EVERY, of each kind
    in turn (one that retries, one that fails, one with 200 items); LIVE_ENDED begin before now.
    """
    begins = datetime.now(timezone.utc).replace(microsecond=0) - LIVE_ENDED * LIVE_EVERY
    kinds = fake_live_execution.KINDS[1:]
    return {f"ord-live-{number}": (kinds[number % len(kinds)], begins + number * LIVE_EVERY)
            for number in range(LIVE_EXECUTIONS)}


def main() -> None:
    """
    Seeds the demo data in moto and serves the page until stopped.
    """
    with mock_aws():
        page_tests.SERVED_VIEWS.update(page_tests._demo_views())
        demo = page_tests._demo_module()
        demo.seed_vpc()
        fake_messaging.seed_beside()
        seed_minutes(datetime.now(timezone.utc))
        page_tests.SERVED_VIEWS["apigateway"] = APIGatewayView(
            APIGatewayAnalyzer(region="us-east-1", **demo.seed_apigateway()), mode="html", progress="off")
        sagemaker = SageMakerAnalyzer(region="us-east-1", **demo.seed_sagemaker_env())
        page_tests.SERVED_VIEWS["sagemaker_env"] = SageMakerView(sagemaker, mode="html", progress="off")
        demo.fill_machine_history(sagemaker).ask()
        stepfunctions = demo.seed_stepfunctions()
        fake_live_execution.seed_live(stepfunctions["clients"], boto3.client("logs"), _live_executions())
        page_tests.SERVED_VIEWS["stepfunctions"] = StepFunctionsView(
            StepFunctionsAnalyzer(region="us-east-1", **stepfunctions), mode="html", progress="off")
        page_tests.SERVED_VIEWS["opensearch"] = page_tests._opensearch_view()
        page_tests.SERVED_VIEWS["athena"] = page_tests._athena_view()
        page_tests.SERVED_VIEWS["ecs"] = page_tests._ecs_view()
        demo.seed_cloudwatch_logs()
        threading.Thread(target=fake_logs.keep_writing, args=(threading.Event(),), daemon=True).start()
        runner = ReportRunner(Settings(region="us-east-1", allow_uploads=True), views=page_tests.SERVED_VIEWS)
        app = create_app(runner, page_tests.TOKEN, cookie=f"aws_analyzer_{PORT}",
                         agent=page_tests.SERVED_AGENT["view"])
        uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
