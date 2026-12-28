"""
Make the guide site's pictures of the web page (its home page's, and README's), light and dark, as
docs/images/site-<name>-{light,dark}.webp.

    .venv/bin/python .claude/skills/demo/site_shots.py                  # every picture, into docs/images/
    .venv/bin/python .claude/skills/demo/site_shots.py function errors  # only these
    .venv/bin/python .claude/skills/demo/site_shots.py --out /tmp       # there instead, docs left alone

It serves `aws-analyzer demo`'s made-up account and opens it in Chromium, so each picture is the page as it is now.
Remake them when a page they show changes its look, and check their alt text still says what's there. The account's
clock is the real one, so the times and a few numbers differ from one run to the next.

Needs playwright, moto (requirements-dev.txt) and Pillow; $CHROME names another Chromium.
"""

from __future__ import annotations

import argparse
import os
import sys
import tempfile
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "tests"), str(Path(__file__).resolve().parent)]

TOKEN = "site-shots"
SIZE = {"width": 1280, "height": 800}
SCALE = 1.5
SETTLE_MS = 2_500
READ_WITHIN_MS = 40_000
QUALITY = 84
WATCHED = (("function", "orders-etl"), ("state machine", "order-pipeline"), ("function", "report-api"),
           ("queue", "email-jobs"), ("table", "sessions"))
QUESTION = "Which Lambda failed last night?"


def _as_opened(_: Any) -> None:
    """
    Nothing to click: the picture is the page as it opens.
    """


def _show_causes(page: Any) -> None:
    """
    Scrolls the Errors tab to its causes, with the picked one's failing line beside them.
    """
    heading = page.get_by_text("KeyError: 'customer_id'").first
    heading.wait_for(timeout=READ_WITHIN_MS)
    page.wait_for_timeout(SETTLE_MS)
    page.evaluate("top => window.scrollTo(0, top)", heading.bounding_box()["y"] - 190)


def _ask(page: Any) -> None:
    """
    Asks the agent the question it knows on the demo account, and waits for its answer.
    """
    box = page.locator("textarea").first
    box.fill(QUESTION)
    box.press("Enter")
    page.get_by_text("What to do", exact=True).first.wait_for(timeout=READ_WITHIN_MS)
    page.get_by_text("Putting the answer together").first.wait_for(state="hidden", timeout=READ_WITHIN_MS)


@dataclass(frozen=True)
class Shot:
    """
    One picture: the page's address, what shows that it has been read, and what to do before it's taken.
    """

    name: str
    route: str
    ready: str
    prepare: Callable[[Any], None] = _as_opened


SHOTS = (
    Shot("function", "#/lambda_functions/@function/orders-etl", "text=Share of calls that failed"),
    Shot("errors", "#/lambda_functions/@function/orders-etl?tab=errors", "text=Failed calls, and which cause",
         _show_causes),
    Shot("watch", "#/watch", ".aa-watch-tile.aa-is-bad"),
    Shot("rds", "#/rds/databases", "text=Runs out next"),
    Shot("iam", "#/iam/roles", "text=Who can get in"),
    Shot("agent", "#/agent", "textarea", _ask),
)


def take(browser: Any, shot: Shot, theme: str, *, port: int, out: Path) -> None:
    """
    One picture in one theme, in a browser of its own, so no tab is left over from the one before.
    """
    from PIL import Image

    context = browser.new_context(viewport=SIZE, device_scale_factor=SCALE, color_scheme=theme,
                                  reduced_motion="reduce")
    context.add_init_script(f"localStorage.setItem('aa-theme', '{theme}');"
                            "localStorage.setItem('aa-version-seen', '999.0.0')")
    page = context.new_page()
    page.goto(f"http://127.0.0.1:{port}/?token={TOKEN}{shot.route}")
    page.locator(shot.ready).first.wait_for(timeout=READ_WITHIN_MS)
    shot.prepare(page)
    page.wait_for_timeout(SETTLE_MS)
    with tempfile.TemporaryDirectory() as made:
        png = Path(made) / "shot.png"
        page.screenshot(path=str(png))
        Image.open(png).convert("RGB").save(out / f"site-{shot.name}-{theme}.webp", quality=QUALITY, method=6)
    context.close()


def watch_things(browser: Any, port: int) -> None:
    """
    Puts five things on the wall, and waits until each has been read.
    """
    page = browser.new_page()
    page.goto(f"http://127.0.0.1:{port}/?token={TOKEN}#/watch")
    for kind, name in WATCHED:
        page.request.post(f"http://127.0.0.1:{port}/api/watch", data={"kind": kind, "name": name},
                          headers={"X-AWS-Analyzer-Token": TOKEN})
    page.reload()
    page.wait_for_function(
        f"() => document.querySelectorAll('.aa-watch-tile').length === {len(WATCHED)}"
        " && !document.querySelector('.aa-watch-tile.aa-is-reading, .aa-watch-tile.aa-is-unread')",
        timeout=READ_WITHIN_MS)
    page.close()


def photograph(shots: list[Shot], port: int, out: Path) -> None:
    from playwright.sync_api import sync_playwright

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        if any(shot.name == "watch" for shot in shots):
            watch_things(browser, port)
        for shot in shots:
            for theme in ("light", "dark"):
                take(browser, shot, theme, port=port, out=out)
                print(f"site-{shot.name}-{theme}.webp")
        browser.close()


@contextmanager
def serving(*, allow_uploads: bool = False) -> Iterator[tuple[int, Any]]:
    """
    The made-up account's page, served for as long as the pictures take: its port, and the scene behind it.
    """
    import uvicorn
    from chat_shots import free_port

    from aws_analyzer.server.app import create_app
    from aws_analyzer.server.catalog import load_services
    from aws_analyzer.server.demo import REGION, demo_account
    from aws_analyzer.server.runner import ReportRunner, Settings

    load_services()
    with demo_account() as scene:
        port = free_port()
        runner = ReportRunner(Settings(region=REGION, allow_uploads=allow_uploads), views=scene.views)
        server = uvicorn.Server(uvicorn.Config(create_app(runner, TOKEN, agent=scene.agent), port=port,
                                               log_level="warning"))
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        while not server.started:
            time.sleep(0.1)
        yield port, scene
        server.should_exit = True
        thread.join(timeout=10)


def main() -> None:
    parser = argparse.ArgumentParser(description="Make the guide site's pictures of the web page.")
    parser.add_argument("names", nargs="*", choices=[[], *(shot.name for shot in SHOTS)], metavar="name",
                        help=f"only these: {', '.join(shot.name for shot in SHOTS)}")
    parser.add_argument("--out", type=Path, default=ROOT / "docs" / "images")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    shots = [shot for shot in SHOTS if not args.names or shot.name in args.names]

    with tempfile.TemporaryDirectory() as kept:
        os.environ["AWS_ANALYZER_WATCHES"] = str(Path(kept) / "watches.json")
        with serving() as (port, _):
            photograph(shots, port, args.out)


if __name__ == "__main__":
    main()
