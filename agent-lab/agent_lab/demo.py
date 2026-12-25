"""
`agent-lab --demo`: a test on a made-up account in this process (the Lambda functions of aws-analyzer's own demo), where a scripted
model writes the questions, answers them and marks them. Nothing reaches AWS or a model, and it needs no key.
"""

from __future__ import annotations

import contextlib
import warnings
from collections.abc import Iterator

from aws_analyzer.agent import AgentAnalyzer

from .scripted_model import TrialModel

PACE_SECONDS = 1.2


@contextlib.contextmanager
def demo_agent(pace: float = PACE_SECONDS) -> Iterator[AgentAnalyzer]:
    """
    An agent on the made-up account's Lambda functions, for as long as it's open. ImportError says what to install when
    moto isn't there.
    """
    try:
        from moto import mock_aws
    except ImportError as exc:
        raise ImportError('The demo\'s made-up account needs moto, a fake AWS: pip install "aws-analyzer[demo]"') from exc
    from aws_analyzer.server import demo

    demo.leave_aws_behind()
    demo.refuse_aws()
    with warnings.catch_warnings(), mock_aws():
        warnings.simplefilter("ignore")
        clients = demo._data("demo").seed_lambda_functions()["clients"]
        yield AgentAnalyzer(region="us-east-1", toolkits=["lambda"], chat_model=TrialModel(pace=pace),
                            lambda_clients=clients, remember_model=False, mcp=False)
