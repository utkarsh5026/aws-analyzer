"""
The agent's toolkits: one module per AWS service (lambda_tools.py, s3_tools.py, bedrock_kb_tools.py,
stepfunctions_tools.py, apigateway_tools.py, sagemaker_tools.py, dynamodb_tools.py, opensearch_tools.py,
messaging_tools.py, vpc_tools.py, cloudwatch_tools.py), each a Toolkit subclass (base.py) with the tools the agent can call about that
service. TOOLKITS names the built-in ones;
AgentAnalyzer(toolkits=[...]) picks which the agent gets, by name or as Toolkit objects (yours too), and
DEFAULT_TOOLKITS is what it gets without that.

Adding a service: a module here (`<service>_tools.py`) with a Toolkit subclass that reads through the service's
analyzer, its name in TOOLKITS (and in DEFAULT_TOOLKITS when every agent should have it), the analyzer in
COMPANIONS["agent"] in .claude/skills/check/rules.py, and its tools' reads in README's IAM permissions. A tool that
joins two services (S3's s3_triggers, which reads Lambda too) goes in one of their toolkits, which offers it when the
agent has the other (Toolkit.peer()); Step Functions and API Gateway read the Lambda run behind a failed step or
call through the agent's Lambda toolkit's analyzer, when it has one, so the Lambda tools can go on from there. The Python toolkit (python_tools.py) isn't about a service: it runs the model's
code in the agent's workspace (AgentAnalyzer(python=...)), and each service's toolkit offers a save_* tool that puts
its data there when the agent has it (peer('python')). Nor is the Runbooks toolkit (runbook_tools.py): it reads the
agent's step-by-step guides (AgentAnalyzer(runbooks=...)), which the analyzer adds last, not by name; nor the
Investigators toolkit (investigator_tools.py, AgentAnalyzer(subagents=True)): its one tool hands a task to a second
loop of the model that has only one service toolkit's tools, and returns its conclusion; nor the Shell toolkit
(shell_tools.py), whose command lines read the Lambda toolkit's code and logs and earlier results; nor the Case toolkit
(case_tools.py), which only an agent that investigates a page's problem has; nor the Code toolkit (code_tools.py), which
an agent asked about lines in the page's code editor has, to suggest a change to them. The CloudWatch
toolkit (cloudwatch_tools.py) is about every service's numbers rather than one service, so it reads through its own
MetricReader (cloudwatch_reads.py), not an analyzer of the package, with the maths in baselines.py.
"""

from __future__ import annotations

import difflib
from typing import Any, Iterable

from .base import Toolkit
from .apigateway_tools import APIGatewayToolkit
from .bedrock_kb_tools import BedrockKBToolkit
from .case_tools import CaseToolkit
from .code_tools import CodeToolkit
from .cloudwatch_tools import CloudWatchToolkit
from .dynamodb_tools import DynamoDBToolkit
from .investigator_tools import InvestigatorToolkit
from .lambda_tools import LambdaToolkit
from .messaging_tools import MessagingToolkit
from .opensearch_tools import OpenSearchToolkit
from .python_tools import PythonToolkit
from .file_tools import FileToolkit
from .page_tools import PageToolkit
from .runbook_tools import RunbookToolkit
from .s3_tools import S3Toolkit
from .shell_tools import ShellToolkit
from .sagemaker_tools import SageMakerToolkit
from .stepfunctions_tools import StepFunctionsToolkit
from .vpc_tools import VPCToolkit

TOOLKITS: dict[str, type[Toolkit]] = {"lambda": LambdaToolkit, "s3": S3Toolkit, "bedrock_kb": BedrockKBToolkit,
                                      "stepfunctions": StepFunctionsToolkit, "apigateway": APIGatewayToolkit,
                                      "sagemaker": SageMakerToolkit, "dynamodb": DynamoDBToolkit,
                                      "opensearch": OpenSearchToolkit, "messaging": MessagingToolkit, "vpc": VPCToolkit,
                                      "cloudwatch": CloudWatchToolkit, "python": PythonToolkit}
DEFAULT_TOOLKITS = ("lambda", "s3", "bedrock_kb", "stepfunctions", "apigateway", "sagemaker", "dynamodb",
                    "opensearch", "messaging", "vpc", "cloudwatch")


def make_toolkit(spec: str | Toolkit | type[Toolkit], **settings: Any) -> Toolkit:
    """
    A Toolkit from its name in TOOLKITS ('lambda', 's3'), a Toolkit subclass, or a Toolkit (returned as it is).
    settings are the new toolkit's own (LambdaToolkit's analyzer=, clients=, prices=; every other service
    toolkit's analyzer=; S3Toolkit's read_files=; PythonToolkit's workspace=).
    """
    if isinstance(spec, Toolkit):
        return spec
    if isinstance(spec, type) and issubclass(spec, Toolkit):
        return spec(**settings)
    if isinstance(spec, str):
        name = spec.strip().lower()
        if name not in TOOLKITS:
            close = difflib.get_close_matches(name, TOOLKITS, n=1)
            hint = f" Did you mean {close[0]!r}?" if close else ""
            raise ValueError(f"There's no {spec!r} toolkit.{hint} The agent has: {', '.join(sorted(TOOLKITS))}")
        return TOOLKITS[name](**settings)
    raise TypeError(f"toolkits= takes names like 'lambda' or 's3', Toolkit subclasses or Toolkit objects, not {spec!r}")


def default_toolkits() -> list[Toolkit]:
    """
    A new, unbound Toolkit for each of DEFAULT_TOOLKITS.
    """
    return [make_toolkit(name) for name in DEFAULT_TOOLKITS]


def make_toolkits(specs: Iterable[str | Toolkit | type[Toolkit]] | None,
                  settings: dict[str, dict[str, Any]] | None = None) -> list[Toolkit]:
    """
    The toolkits toolkits= names (DEFAULT_TOOLKITS for None), each once. settings: a built-in toolkit's own
    settings by its name ({'lambda': {'clients': ...}}), for the ones made from a name.
    """
    settings = settings or {}
    made: list[Toolkit] = []
    for spec in DEFAULT_TOOLKITS if specs is None else ([specs] if isinstance(specs, (str, Toolkit, type))
                                                          else list(specs)):
        name = spec.strip().lower() if isinstance(spec, str) else None
        toolkit = make_toolkit(spec, **settings.get(name or "", {}))
        if any(t.name == toolkit.name for t in made):
            raise ValueError(f"toolkits= has {toolkit.name!r} twice")
        made.append(toolkit)
    if not made:
        raise ValueError(f"toolkits= is empty: the agent needs at least one, like {list(DEFAULT_TOOLKITS)}")
    return made


__all__ = ["DEFAULT_TOOLKITS", "TOOLKITS", "APIGatewayToolkit", "BedrockKBToolkit", "CaseToolkit",
           "CloudWatchToolkit", "CodeToolkit", "DynamoDBToolkit", "FileToolkit", "InvestigatorToolkit", "LambdaToolkit", "MessagingToolkit",
           "OpenSearchToolkit", "PageToolkit", "PythonToolkit", "RunbookToolkit", "S3Toolkit", "SageMakerToolkit",
           "ShellToolkit", "StepFunctionsToolkit", "Toolkit", "VPCToolkit", "default_toolkits", "make_toolkit", "make_toolkits"]
