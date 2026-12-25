"""
The web page on demo data for /redesign: `aws-analyzer demo`'s made-up account (src/aws_analyzer/server/demo.py) at an
address that doesn't change, http://127.0.0.1:8765/?token=page-test-token. Run it from the repo root and leave it running
in the background. Restart it only after a Python change; a `make web` is picked up on reload.
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PORT = 8765
TOKEN = "page-test-token"
sys.path.insert(0, str(ROOT / "src"))

import uvicorn  # noqa: E402

from aws_analyzer.server.app import create_app  # noqa: E402
from aws_analyzer.server.demo import REGION, demo_account  # noqa: E402
from aws_analyzer.server.runner import ReportRunner, Settings  # noqa: E402


def main() -> None:
    """
    Serves the demo account until stopped, without the page's word that it's a demo, so a picture shows the page as it
    is on an account.
    """
    with demo_account() as scene:
        runner = ReportRunner(Settings(region=REGION, allow_uploads=True), views=scene.views)
        app = create_app(runner, TOKEN, cookie=f"aws_analyzer_{PORT}", agent=scene.agent)
        uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
