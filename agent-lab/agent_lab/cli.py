"""
`agent-lab`: starts the site and prints the link to open.
"""

from __future__ import annotations

import argparse
import contextlib
import secrets
from collections.abc import Iterator, Sequence
from functools import partial

import uvicorn

from aws_analyzer.agent import AgentAnalyzer
from aws_analyzer.server.cli import free_port
from aws_analyzer.server.links import notebook_instance_address, page_link

from .app import create_app
from .demo import demo_agent
from .lab import Lab
from .trials import FACT_READERS

PORT = 8790


def _arguments(argv: Sequence[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser("agent-lab", description="Tests aws-analyzer's agent on your AWS account, live.")
    parser.add_argument("--demo", action="store_true", help="a made-up account and a scripted model: no AWS, no key")
    parser.add_argument("--region", help="the AWS region to test in (default: your AWS settings')")
    parser.add_argument("--profile", help="the AWS profile to read with")
    parser.add_argument("--port", type=int, default=PORT, help=f"default {PORT}, or the next free one")
    return parser.parse_args(argv)


@contextlib.contextmanager
def _agent(args: argparse.Namespace) -> Iterator[AgentAnalyzer]:
    """
    The agent to test: aws-analyzer's, on your account or the demo's.
    """
    if args.demo:
        with demo_agent() as agent:
            yield agent
        return
    yield AgentAnalyzer(region=args.region, profile=args.profile, toolkits=list(FACT_READERS), mcp=False)


def main(argv: Sequence[str] | None = None) -> None:
    """
    Serves the lab until Ctrl+C.
    """
    args = _arguments(argv)
    token, port = secrets.token_urlsafe(24), free_port("127.0.0.1", args.port)
    find_address = None if args.demo else partial(notebook_instance_address, profile=args.profile)
    link = page_link(port, token, find_address=find_address)
    with _agent(args) as agent:
        app = create_app(Lab(agent, is_demo=args.demo), token, cookie=f"agent-lab-{port}")
        about = "a made-up account, with a scripted model" if args.demo else f"your account in {agent.region}, read-only"
        print(f"Agent Lab is testing aws-analyzer's agent on {about}.\n\n  Open: {link.url}\n\nCtrl+C stops it.")
        uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
