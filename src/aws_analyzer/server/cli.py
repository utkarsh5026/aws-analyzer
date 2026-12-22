"""
The terminal command: `aws-analyzer serve` (or `python -m aws_analyzer serve`) starts the web page's server and prints
the address to open it at. It runs until Ctrl+C, and it's a process of its own, so a kernel that restarts or a
notebook that's closed doesn't stop it. `aws-analyzer url`, from any terminal on the same machine, prints that address
again once the request log has scrolled it away (running.py keeps it).
"""

from __future__ import annotations

import argparse
import errno
import logging
import os
import secrets
import socket
import sys
from functools import partial
from typing import Any

import boto3
import uvicorn
from botocore.exceptions import BotoCoreError

from .. import __version__
from .._kit.fmt import human_age
from .app import create_app
from .machine_routes import watch_on_sagemaker
from .console_log import LevelColours, RequestLog, console_log, install_aws_log
from .links import PageLink, notebook_instance_address, page_link
from .runner import ReportRunner, Settings
from .running import RunningServer, forget_server, now_iso, record_server, running_servers, servers_folder

DEFAULT_PORT = 8765
PORTS_TRIED = 20
LOOPBACK = ("127.0.0.1", "localhost", "::1")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="aws-analyzer", description="aws-analyzer's reports, in a browser tab.")
    commands = parser.add_subparsers(dest="command", metavar="{serve,url}")
    serve = commands.add_parser("serve", help="start the web page's server and print its address",
                                description="Start the web page's server and print the address to open it at. "
                                            "Ctrl+C stops it.")
    serve.add_argument("--port", type=int, default=DEFAULT_PORT,
                       help=f"the port to listen on (default {DEFAULT_PORT}; the next free one if it's taken)")
    serve.add_argument("--host", default="127.0.0.1",
                       help="the address to listen on (default 127.0.0.1: only this machine, which SageMaker's "
                            "proxy forwards to)")
    serve.add_argument("--region", help="the AWS region to read (default: boto3's, the notebook's own on SageMaker)")
    serve.add_argument("--profile", help="the AWS profile to read with (default: boto3's)")
    serve.add_argument("--max-rows", type=int, default=100, help="the most rows a table shows (default 100)")
    serve.add_argument("--allow-uploads", action="store_true",
                       help="let the page upload files to S3 and copy files inside it (off by default: the page only "
                            "reads). It never deletes or moves one, and asks before replacing one")
    serve.add_argument("--quiet", action="store_true",
                       help="don't write a line for each request the browser sends and each AWS call it makes")
    url = commands.add_parser("url", help="print the address of the server already running here",
                              description="Print the address to open the page at, for a server `aws-analyzer serve` "
                                          "started on this machine: handy once its request log has scrolled the "
                                          "link away.")
    url.add_argument("--port", type=int, help="only the server on this port (default: every one running)")
    url.add_argument("--plain", action="store_true",
                     help="print only the link, a line per server, for a script: open \"$(aws-analyzer url --plain)\"")
    return parser


def _is_free(host: str, port: int) -> bool:
    family = socket.AF_INET6 if ":" in host else socket.AF_INET
    with socket.socket(family, socket.SOCK_STREAM) as probe:
        try:
            probe.bind((host, port))
        except OSError as exc:
            if exc.errno in (errno.EADDRINUSE, errno.EACCES):
                return False
            raise
    return True


def free_port(host: str, wanted: int) -> int:
    """
    The port asked for, or the next free one after it (another server, a TensorBoard, may have it).
    """
    for port in range(wanted, wanted + PORTS_TRIED):
        if _is_free(host, port):
            return port
    raise SystemExit(f"Ports {wanted} to {wanted + PORTS_TRIED - 1} are all taken: pick another with --port.")


def _region_in_use(settings: Settings) -> str:
    """
    The region the Views will read: --region, else the one boto3 finds (AWS_DEFAULT_REGION, the profile's, the
    notebook's own on SageMaker). Nothing is asked of AWS.
    """
    if settings.region:
        return settings.region
    try:
        found = boto3.Session(profile_name=settings.profile).region_name
    except BotoCoreError as exc:
        raise SystemExit(f"Can't read AWS with these settings: {exc}") from exc
    return found or "no region (boto3 found none: pass --region us-east-1, or set AWS_DEFAULT_REGION)"


def ping_link(url: str) -> str:
    """
    The proxy check's address (server/ping.py): the page's own, with ping before its ?token=.
    """
    base, _, query = url.partition("?")
    return f"{base}ping?{query}" if query else f"{base}ping"


def _what_it_may_do(settings: Settings) -> str:
    if settings.allow_uploads:
        return "and may upload and copy S3 files (--allow-uploads): never delete or move one."
    return "read-only, as the notebook does."


def welcome(link: PageLink, settings: Settings, host: str, *, moved_from: int | None = None,
            logs_requests: bool = False) -> str:
    """
    What the terminal shows once the server is up: where to open the page, and what it reads.
    """
    lines = [f"aws-analyzer {__version__} is serving its reports for your browser.", "", f"  Open: {link.url}"]
    if moved_from:
        lines += [f"        (port {moved_from} was taken, so it's on the next free one)"]
    if link.is_proxied:
        lines += [f"        (through Jupyter's proxy on {link.where}: the same sign-in as your notebook)"]
        if link.is_guess:
            lines += ["        SageMaker didn't say this notebook's address (it needs sagemaker:DescribeNotebookInstance),",
                      "        so this one is guessed from its name. If it doesn't open, take the address your notebook",
                      f"        is open at, up to .sagemaker.aws, and add /proxy/{link.port}/?token={link.token}"]
        lines += [f"  On this machine: {link.local}"]
        lines += ["", f"  Checking the proxy for live updates: {ping_link(link.url)}"]
    profile = f" with the profile {settings.profile}" if settings.profile else ""
    lines += ["", f"  Reads AWS in {_region_in_use(settings)}{profile}, {_what_it_may_do(settings)}"]
    if host not in LOOPBACK:
        writes = ", and add files to S3" if settings.allow_uploads else ""
        lines += [f"  Listening on {host}: anyone who can reach it and has the link can read what it reads{writes}."]
    lines += ["  Keep the link to yourself: its token is what lets a browser in.",
              "  Lost it under the log? `aws-analyzer url` in another terminal prints it again.", "", "Ctrl+C stops it."]
    if logs_requests:
        lines += ["Each request the browser sends and each AWS call it makes is written below (--quiet: none).", ""]
    return "\n".join(lines)


def _logged(app: Any) -> RequestLog:
    """
    The app with a line in the terminal for each request it answers and each AWS call it makes.
    """
    log = console_log()
    install_aws_log(log)
    return RequestLog(app, log)


def serve(args: argparse.Namespace) -> int:
    settings = Settings(region=args.region, profile=args.profile, max_rows=args.max_rows,
                        allow_uploads=args.allow_uploads)
    port = free_port(args.host, args.port)
    token = secrets.token_urlsafe(24)
    runner = ReportRunner(settings)
    app = create_app(runner, token, cookie=f"aws_analyzer_{port}")
    watch_on_sagemaker(runner)
    moved_from = args.port if port != args.port else None
    find_address = partial(notebook_instance_address, profile=settings.profile)
    link = page_link(port, token, host=args.host, find_address=find_address)
    logs_requests = not args.quiet
    print(welcome(link, settings, args.host, moved_from=moved_from, logs_requests=logs_requests), flush=True)
    served = _logged(app) if logs_requests else app
    running = RunningServer(url=link.url, local=link.local, host=args.host, port=port, pid=os.getpid(),
                            region=settings.region or "", started=now_iso())
    record = record_server(running, servers_folder())
    try:
        uvicorn.run(served, host=args.host, port=port, log_level="warning")
    finally:
        forget_server(record, running.pid)
    print("Stopped.")
    return 0


def _server_lines(server: RunningServer) -> list[str]:
    """
    One running server as `url` shows it: the link, the same on this machine when they differ, and its port, age and
    process.
    """
    lines = [f"  Open: {server.url}"]
    if server.local != server.url:
        lines += [f"  On this machine: {server.local}"]
    region = f", reading {server.region}" if server.region else ""
    lines += [f"  (port {server.port}, started {human_age(server.started_at)}, process {server.pid}{region})"]
    return lines


def show_url(servers: list[RunningServer], *, port: int | None = None, plain: bool = False) -> tuple[str, int]:
    """
    What `aws-analyzer url` prints, and its exit code: the link of each server running here (or the one on `port`),
    else how to start one (exit 1).
    """
    shown = [server for server in servers if port is None or server.port == port]
    if plain:
        return "\n".join(server.url for server in shown), 0 if shown else 1
    if not shown:
        where = f" on port {port}" if port is not None else ""
        others = ", ".join(str(server.port) for server in servers)
        lines = [f"No aws-analyzer server is running here{where}."]
        if others:
            lines += [f"Running on another port: {others} (aws-analyzer url shows every one)."]
        lines += ["Start one with: aws-analyzer serve"]
        return "\n".join(lines), 1
    heading = "aws-analyzer is serving its reports here:" if len(shown) == 1 else \
        f"{len(shown)} aws-analyzer servers are running here, newest first:"
    lines = [heading]
    for server in shown:
        lines += [""] + _server_lines(server)
    lines += ["", "Keep the link to yourself: its token is what lets a browser in."]
    return "\n".join(lines), 0


def url(args: argparse.Namespace) -> int:
    text, code = show_url(running_servers(servers_folder()), port=args.port, plain=args.plain)
    if text:
        print(text)
    return code


def main(argv: list[str] | None = None) -> int:
    """
    `aws-analyzer serve [--port 8765] [--region ...] [--profile ...]`, or `aws-analyzer url [--port 8765] [--plain]`.
    """
    parser = _parser()
    args = parser.parse_args(argv)
    if args.command == "url":
        return url(args)
    if args.command != "serve":
        parser.print_help()
        return 2
    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(LevelColours(console_log(sys.stderr)))
    logging.basicConfig(level=logging.INFO, handlers=[handler])
    return serve(args)
