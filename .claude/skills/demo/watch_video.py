"""
Make the launch video: Watch catching a failure, as docs/videos/watch-catches-a-failure.mp4 and its poster, a WebP.

    .venv/bin/python .claude/skills/demo/watch_video.py              # into docs/videos/
    .venv/bin/python .claude/skills/demo/watch_video.py --out /tmp   # there instead, docs left alone

It serves `aws-analyzer demo`'s made-up account, opens the page in Chromium and plays one visit: five things on the
wall, all fine; on to another page; then one more order-pipeline execution fails for real (fake_watch's
fail_order_pipeline), and what follows, the notice, the wall and the cause, is the page's own doing. Only the pointer
and the captions are drawn over it, and the wall looks every LOOK_SECONDS instead of every 20, and the wait for
the page to hear of it is cut out, so nobody waits.

Chromium's own screencast gives the frames with their times, which ffmpeg makes into an H.264 every browser plays.
Needs playwright, moto (requirements-dev.txt), Pillow and ffmpeg; $CHROME names another Chromium.
"""

from __future__ import annotations

import argparse
import base64
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "tests"), str(Path(__file__).resolve().parent)]

import uvicorn  # noqa: E402
from chat_shots import free_port  # noqa: E402

from aws_analyzer.server.app import create_app  # noqa: E402
from aws_analyzer.server.catalog import load_services  # noqa: E402
from aws_analyzer.server.demo import REGION, demo_account  # noqa: E402
from aws_analyzer.server.runner import ReportRunner, Settings  # noqa: E402
from aws_analyzer.server.watch import watcher  # noqa: E402

NAME = "watch-catches-a-failure"
TOKEN = "watch-video"
SIZE = {"width": 1280, "height": 800}
SCALE = 1.5
LOOK_SECONDS = 2.0
FRAMES_A_SECOND = 30
CAUGHT_WITHIN_MS = 40_000
WATCHED = (("function", "report-api"), ("queue", "email-jobs"), ("state machine", "order-pipeline"),
           ("state machine", "image-resize-express"), ("table", "sessions"))
OVERLAY = """() => {
  const add = (id, css) => {
    const made = document.createElement('div');
    made.id = id;
    made.style.cssText = 'position:fixed;pointer-events:none;' + css;
    document.body.append(made);
    return made;
  };
  add('v-caption', 'left:92px;bottom:34px;z-index:100000;padding:13px 24px;border-radius:14px;'
    + 'background:#14201c;color:#ffffff;font:600 21px/1.35 "Geist Variable",sans-serif;white-space:nowrap;opacity:0;'
    + 'box-shadow:0 10px 34px rgba(0,0,0,.28);transition:opacity .3s');
  add('v-ring', 'left:-20px;top:-20px;width:40px;height:40px;border-radius:50%;z-index:100001;opacity:0;'
    + 'background:rgba(168,90,38,.28);box-shadow:0 0 0 2px rgba(168,90,38,.7)');
  add('v-pointer', 'left:-2px;top:-2px;z-index:100002;transform:translate(760px,470px);'
    + 'transition:transform .75s cubic-bezier(.3,.05,.2,1);filter:drop-shadow(0 1px 2px rgba(0,0,0,.4))').innerHTML =
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="31" viewBox="0 0 20 26"><path d="M2 2v18.6l4.7-4.3 '
    + '3.3 7.4 3.3-1.5-3.2-7.2h6.6z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
}"""
SAY = """words => {
  const caption = document.getElementById('v-caption');
  caption.style.opacity = words ? '1' : '0';
  if (words) caption.textContent = words;
}"""
POINT = "([x, y]) => { document.getElementById('v-pointer').style.transform = `translate(${x}px, ${y}px)`; }"
RING = """([x, y]) => document.getElementById('v-ring').animate(
  [{transform: `translate(${x}px,${y}px) scale(.4)`, opacity: 1},
   {transform: `translate(${x}px,${y}px) scale(1.5)`, opacity: 0}], {duration: 450})"""


class Film:
    """
    The page being filmed: what's said over it, where the pointer goes, and the frames so far with their times.
    """

    def __init__(self, page: Any, folder: Path) -> None:
        self.page = page
        self.folder = folder
        self.frames: list[tuple[Path, float]] = []
        self.ended = 0.0
        self._cut = 0.0
        self._is_cutting = False
        self._session = page.context.new_cdp_session(page)
        self._session.on("Page.screencastFrame", self._keep)

    def _keep(self, frame: dict[str, Any]) -> None:
        if not self._is_cutting:
            path = self.folder / f"{len(self.frames):05d}.jpg"
            path.write_bytes(base64.b64decode(frame["data"]))
            self.frames.append((path, frame["metadata"]["timestamp"] - self._cut))
        self._session.send("Page.screencastFrameAck", {"sessionId": frame["sessionId"]})

    def start(self) -> None:
        self._session.send("Page.startScreencast", {
            "format": "jpeg", "quality": 95, "maxWidth": round(SIZE["width"] * SCALE),
            "maxHeight": round(SIZE["height"] * SCALE)})

    def stop(self) -> None:
        self._session.send("Page.stopScreencast")
        self.ended = time.time() - self._cut

    def cut_while(self, wait: Callable[[], None]) -> None:
        """
        Leaves a wait out of the film: a page elsewhere asks about the wall every 15 seconds, and nothing moves on it
        until then.
        """
        began = time.time()
        self._is_cutting = True
        wait()
        self._is_cutting = False
        self._cut += time.time() - began

    def say(self, words: str, seconds: float) -> None:
        """
        Writes a caption over the page and stays on it.
        """
        self.page.evaluate(SAY, words)
        self.stay(seconds)

    def stay(self, seconds: float) -> None:
        self.page.wait_for_timeout(seconds * 1000)

    def click(self, target: Any) -> None:
        """
        Moves the pointer onto something and clicks it.
        """
        box = target.bounding_box()
        spot = [box["x"] + min(box["width"] / 2, 120), box["y"] + box["height"] / 2]
        self.page.evaluate(POINT, spot)
        self.stay(0.9)
        self.page.evaluate(RING, spot)
        target.click()


def fail_one(states: Any) -> None:
    """
    Ends one more execution of order-pipeline with an error, as a nightly run does.
    """
    from fake_watch import fail_order_pipeline

    fail_order_pipeline(states._clients["stepfunctions"], datetime.now(timezone.utc))


def play(film: Film, states: Any) -> None:
    """
    The visit, about half a minute.
    """
    page = film.page
    film.say("Everything you care about, on one wall", 3.6)
    film.say("All five are fine, so go and do something else", 1.6)
    film.click(page.locator(".aa-watch-tile", has_text="report-api").locator("a").first)
    page.locator("h1", has_text="report-api").first.wait_for(timeout=CAUGHT_WITHIN_MS)
    film.stay(1.8)
    film.say("", 0.4)
    fail_one(states)
    notice = page.locator(".aa-watch-notice").first
    film.cut_while(lambda: notice.wait_for(timeout=CAUGHT_WITHIN_MS))
    film.say("Something just failed, and it tells you wherever you are", 4.2)
    film.click(notice.locator("a").first)
    film.say("What failed, since when, and what still works", 4.4)
    film.click(page.locator(".aa-watch-tile", has_text="order-pipeline").locator("a", has_text="See the cause"))
    film.say("One click to the cause", 6.0)
    film.say("uvx aws-analyzer serve", 4.0)


def make_video(frames: list[tuple[Path, float]], ended: float, out: Path, scratch: Path) -> None:
    """
    The frames, each shown until the next came, as an MP4.
    """
    ends = [at for _, at in frames[1:]] + [ended]
    lines = [f"file '{path}'\nduration {max(end - at, 0.001):.4f}\n"
             for (path, at), end in zip(frames, ends, strict=True)]
    listing = scratch / "frames.txt"
    listing.write_text("".join(lines) + f"file '{frames[-1][0]}'\n")
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(listing),
         "-vf", f"fps={FRAMES_A_SECOND},scale=1600:-2:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "slow",
         "-crf", "23", "-profile:v", "high", "-level:v", "4.0", "-x264-params", "ref=4", "-movflags", "+faststart",
         str(out)], check=True)


def record(states: Any, port: int, out: Path) -> None:
    """
    Plays the visit in Chromium and writes the video and its poster.
    """
    from PIL import Image
    from playwright.sync_api import sync_playwright

    with sync_playwright() as playwright, tempfile.TemporaryDirectory() as made:
        scratch = Path(made)
        browser = playwright.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        page = browser.new_page(viewport=SIZE, device_scale_factor=SCALE, color_scheme="light")
        page.goto(f"http://127.0.0.1:{port}/?token={TOKEN}#/watch")
        for kind, name in WATCHED:
            page.request.post(f"http://127.0.0.1:{port}/api/watch", data={"kind": kind, "name": name},
                              headers={"X-AWS-Analyzer-Token": TOKEN})
        page.reload()
        page.wait_for_function(
            f"() => document.querySelectorAll('.aa-watch-tile').length === {len(WATCHED)}"
            " && !document.querySelector('.aa-watch-tile.aa-is-reading, .aa-watch-tile.aa-is-unread')",
            timeout=CAUGHT_WITHIN_MS)
        page.wait_for_timeout(1500)
        page.evaluate(OVERLAY)
        film = Film(page, scratch)
        film.start()
        poster = scratch / "poster.png"
        play(film, states)
        film.stop()
        page.evaluate(SAY, "")
        page.goto(f"http://127.0.0.1:{port}/?token={TOKEN}#/watch")
        page.wait_for_selector(".aa-watch-tile.aa-is-bad")
        page.wait_for_timeout(1500)
        page.screenshot(path=str(poster))
        browser.close()
        make_video(film.frames, film.ended, out / f"{NAME}.mp4", scratch)
        Image.open(poster).convert("RGB").save(out / f"{NAME}.webp", quality=88, method=6)


def main() -> None:
    parser = argparse.ArgumentParser(description="Make the launch video: Watch catching a failure.")
    parser.add_argument("--out", type=Path, default=ROOT / "docs" / "videos")
    out = parser.parse_args().out
    if not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg isn't here: install it first (apt-get install ffmpeg).")
    out.mkdir(parents=True, exist_ok=True)
    watcher.LOOK_SECONDS = LOOK_SECONDS
    load_services()
    with demo_account() as scene:
        runner = ReportRunner(Settings(region=REGION, is_demo=True), views=scene.views)
        port = free_port()
        server = uvicorn.Server(uvicorn.Config(create_app(runner, TOKEN, agent=scene.agent), port=port,
                                               log_level="warning"))
        serving = threading.Thread(target=server.run, daemon=True)
        serving.start()
        while not server.started:
            time.sleep(0.05)
        try:
            record(scene.views["stepfunctions"].core, port, out)
        finally:
            server.should_exit = True
            serving.join(timeout=10)
    print(f"{out / NAME}.mp4: {(out / f'{NAME}.mp4').stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
