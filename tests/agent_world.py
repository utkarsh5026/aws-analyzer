"""
The agent's tools over acme's demo account, the one its evals ask about, for the tests of what they answer.
"""

from __future__ import annotations

import importlib
import sys
import urllib.request
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest

from aws_analyzer.agent import AgentAnalyzer

EVALS = Path(__file__).resolve().parents[1] / ".claude/skills/agent-eval"
if str(EVALS) not in sys.path:
    sys.path.insert(0, str(EVALS))
world = importlib.import_module("world")


@contextmanager
def demo_agent_tools(*services: str) -> Iterator[dict[str, Callable[..., dict[str, Any]]]]:
    """
    Each tool of an agent that reads `services` of the demo account, by name. Only one can be open at a time: the
    account is one for the whole process.
    """
    with pytest.MonkeyPatch.context() as patch:
        for name, value in world.FAKE_AWS.items():
            patch.setenv(name, value)
        patch.setattr(urllib.request, "urlopen", urllib.request.urlopen)
        with world.seeded_world(world.load_demo(), world.ModelChoice("none"), services) as seeded:
            core = AgentAnalyzer(region=world.REGION, toolkits=list(services), interrupt_on=False,
                                 lambda_clients=seeded["clients"], cores=seeded["cores"])
            yield {tool.__name__: tool for tool in core.tools()}
