"""
Whether `uvx aws-analyzer serve` and `uvx "aws-analyzer[demo]" demo` work for someone who has never used it: runs a
built wheel through uvx with an empty home folder and no AWS credentials, opens the link each prints and asks the page
whether it's signed in (no for serve, yes for the demo). CI's Package job runs it on dist/'s wheel; to do the same here:

    uv build --wheel && python .github/scripts/check_uvx.py dist/*.whl
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

LINK = re.compile(r"Open: (http://\S+?/)\?token=(\S+)")
START_SECONDS = 150
LISTENING_SECONDS = 5
STOP_SECONDS = 10
RUNS = (("serve", "", 8931, "missing"), ("demo", "[demo]", 8932, "ok"))


def fresh_environment(home: str) -> dict[str, str]:
    """
    This environment without anything of AWS, and with a home folder that has no ~/.aws.
    """
    kept = {name: value for name, value in os.environ.items()
            if not name.startswith("AWS_") and name != "VIRTUAL_ENV"}
    cache = os.environ.get("UV_CACHE_DIR") or str(Path.home() / ".cache" / "uv")
    return {**kept, "HOME": home, "UV_CACHE_DIR": cache, "AWS_EC2_METADATA_DISABLED": "true",
            "PYTHONUNBUFFERED": "1"}


def link_of(server: subprocess.Popen[str]) -> tuple[str, str]:
    """
    The address and the token in the link the server prints; exits with what it said when it stops without one.
    """
    said: list[str] = []
    assert server.stdout is not None
    for line in server.stdout:
        said.append(line)
        found = LINK.search(line)
        if found:
            return found.group(1), found.group(2)
    raise SystemExit("It stopped without printing a link:\n" + "".join(said))


def answer_of(address: str, token: str = "") -> str:
    request = urllib.request.Request(address, headers={"X-AWS-Analyzer-Token": token})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=60) as answer:
        return answer.read().decode()


def page_of(address: str, token: str) -> str:
    """
    The page, given a moment to start listening after its link was printed.
    """
    latest = time.monotonic() + LISTENING_SECONDS
    while True:
        try:
            return answer_of(f"{address}?token={token}")
        except urllib.error.URLError:
            if time.monotonic() > latest:
                raise
            time.sleep(0.1)


def check(wheel: Path, command: str, extra: str, port: int, expected: str) -> None:
    """
    Runs one command and opens its page.
    """
    with tempfile.TemporaryDirectory() as home:
        server = subprocess.Popen(
            ["uvx", "--from", f"{wheel}{extra}", "aws-analyzer", command, "--port", str(port), "--quiet"],
            env=fresh_environment(home), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        too_long = threading.Timer(START_SECONDS, server.kill)
        too_long.start()
        try:
            address, token = link_of(server)
            assert 'id="app"' in page_of(address, token), "the page has no app in it"
            state = json.loads(answer_of(f"{address}api/sign-in", token))["state"]
            assert state == expected, f"{command}: the sign-in is {state!r}, not {expected!r}"
        finally:
            too_long.cancel()
            server.terminate()
            server.wait(timeout=STOP_SECONDS)
    print(f"ok: uvx aws-analyzer{extra} {command}")


def main() -> None:
    wheel = Path(sys.argv[1]).resolve()
    for command, extra, port, expected in RUNS:
        check(wheel, command, extra, port, expected)


if __name__ == "__main__":
    main()
