"""
Make the app guide's pictures (docs/app/*.md), light and dark, as docs/images/browser-<name>-{light,dark}.webp, and
set their width and height in the pages that show them.

    .venv/bin/python .claude/skills/demo/browser_shots.py               # every picture
    .venv/bin/python .claude/skills/demo/browser_shots.py iam iam-role  # only these
    .venv/bin/python .claude/skills/demo/browser_shots.py --out /tmp    # there instead, docs left alone

It serves `aws-analyzer demo`'s made-up account, as site_shots.py does, and opens each page in Chromium, clicking and
typing what its figure shows. Remake them when a page changes its look, and check their alt text still says what's
there: the account's clock is the real one, so the times and a few numbers differ from one run to the next.

Needs playwright, moto (requirements-dev.txt) and Pillow; $CHROME names another Chromium.
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import os
import re
import sys
import tempfile
import time
import zipfile
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import quote

import boto3

sys.path.insert(0, str(Path(__file__).resolve().parent))

from site_shots import READ_WITHIN_MS, ROOT, TOKEN, serving, watch_things  # noqa: E402

WIDTH = 1280
WIDE = 800
TALL = 1000
SCALE = 2
QUALITY = 84
SETTLE_MS = 1_800
SWITCH_MS = 500
BROWSERS = 3
THEMES = ("light", "dark")
STILL_READING = ".aa-waiting-scene, [aria-busy=true], .aa-skeleton, .aa-fl-skeleton"
RUNNING_FOR = 6
HEARS_NOTHING = """
const ask = window.fetch;
window.fetch = (address, options) => String(address.url ?? address).includes("api/notifications")
    ? Promise.resolve(Response.json({ notifications: [], revision: "none", under_way: [] }))
    : ask(address, options);
"""

POLICY_PAGES = (
    "Refund policy\n\nThis policy covers everything sold in the Acme store.\nIt was last reviewed in June 2026.",
    "Asking for a refund\n\nWrite to support with the order's number within 30 days.\nWe send a label to return the item with.",
    "When the money comes back\n\nRefunds are issued within 5-7 business days of receiving the\nreturned item. "
    "The refund goes back to the original payment method;\nstore credit is issued instantly.\n\n"
    "A bank can take a few more days to show it.\nGift cards are refunded to a new gift card.",
)

Step = Callable[[Any], None]


def click(selector: str, *, text: str | None = None, nth: int = 0) -> Step:
    """
    A click on what the selector finds, the one holding `text` when it's given.
    """
    return lambda page: page.locator(selector, has_text=text).nth(nth).click(timeout=READ_WITHIN_MS)


def button(name: str, *, within: str = "body") -> Step:
    return lambda page: page.locator(within).get_by_role("button", name=name).first.click(timeout=READ_WITHIN_MS)


def choose(label: str, option: str) -> Step:
    return lambda page: page.get_by_label(label).first.select_option(option, timeout=READ_WITHIN_MS)


def pick(label: str, option: str) -> Step:
    """
    Picks an option of one of the page's own menus (OptionMenu) by its words.
    """
    def step(page: Any) -> None:
        page.get_by_role("button", name=label).click(timeout=READ_WITHIN_MS)
        page.get_by_role("menuitemradio", name=option, exact=True).click(timeout=READ_WITHIN_MS)

    return step


def pause(ms: int) -> Step:
    return lambda page: page.wait_for_timeout(ms)


def fill(label: str, text: str) -> Step:
    return lambda page: page.get_by_label(label).first.fill(text, timeout=READ_WITHIN_MS)


def press(key: str) -> Step:
    return lambda page: page.keyboard.press(key)


def wait_for(selector: str) -> Step:
    return lambda page: page.locator(selector).first.wait_for(timeout=READ_WITHIN_MS)


def scroll_to(selector: str, above: int = 110) -> Step:
    """
    Scrolls until what the selector finds is `above` pixels from the window's top.
    """
    def scroll(page: Any) -> None:
        found = page.locator(selector).first
        found.wait_for(timeout=READ_WITHIN_MS)
        found.evaluate("(node, above) => window.scrollBy(0, node.getBoundingClientRect().top - above)", above)

    return scroll


def _sign_in_asked(page: Any) -> None:
    """
    The page of a server that can't tell which of three profiles to read with.
    """
    profiles = [{"name": "acme-dev", "kind": "sso", "signs_in_with": "IAM Identity Center", "needs_code": False, "region": "eu-west-1"},
                {"name": "acme-prod", "kind": "sso", "signs_in_with": "IAM Identity Center", "needs_code": False, "region": "eu-west-1"},
                {"name": "personal", "kind": "keys", "signs_in_with": "access keys", "needs_code": False, "region": ""}]
    asked = {"state": "missing", "headline": "Which AWS profile should it read with?",
             "words": "Nothing says which of the profiles on this machine to use.", "steps": [], "profile": "",
             "region": "", "who": "", "error": "", "profiles": profiles}
    page.route("**/api/sign-in", lambda route: route.fulfill(json=asked))
    page.reload()
    page.locator(".aa-sign-in").wait_for(timeout=READ_WITHIN_MS)


def _tick(page: Any, name: str) -> None:
    line = page.locator(".aa-s3-row", has_text=name).first
    line.locator("input[type=checkbox]").check(force=True, timeout=READ_WITHIN_MS)


def _drop_a_zip(page: Any) -> None:
    """
    export.zip chosen for the folder on screen, one of its names already taken there.
    """
    rows = "".join(f"{number},{number * 7 % 90}.50,shipped\n" for number in range(5_000))
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("notes.md", "# What's in this export\n" * 17)
        archive.writestr("orders/2026-10.csv", "id,total,status\n" + rows)
        archive.writestr("orders/2026-11.csv", "id,total,status\n" + rows[:60_000])
    page.locator(".aa-s3-upload").click(timeout=READ_WITHIN_MS)
    page.locator(".aa-ar input[aria-label=Files]").set_input_files(
        {"name": "export.zip", "mimeType": "application/zip", "buffer": packed.getvalue()})
    page.locator(".aa-ar-tree").wait_for(timeout=READ_WITHIN_MS)


def _new_writer(page: Any) -> None:
    """
    Forgets what the table's query writer was asked before.
    """
    base = page.url.split("/?")[0]
    page.request.post(f"{base}/api/dynamodb/writer/orders/new", headers={"X-AWS-Analyzer-Token": TOKEN})
    page.reload()


def _ask_about_the_loop(page: Any, question: str, headline: str) -> Any:
    """
    Selects etl.py's lines 20 to 22 in the full-window editor and asks one of the toolbar's questions about them; the
    editor, once the answer that says `headline` is there.
    """
    editor = page.locator(".aa-code-editor")
    lines = editor.locator(".view-lines .view-line")
    first = lines.filter(has_text="for row in rows").first
    editor.locator(".view-line .mtkb").first.wait_for()
    start = first.bounding_box()
    end = lines.filter(has_text="table.put_item").first.bounding_box()
    page.mouse.move(start["x"] + 8, start["y"] + 6)
    page.mouse.down()
    page.mouse.move(end["x"] + 200, end["y"] + 8, steps=4)
    page.mouse.up()
    page.locator(".aa-ask-bar").get_by_role("button", name=question).click()
    editor.locator(".aa-ask-headline", has_text=headline).wait_for(timeout=READ_WITHIN_MS)
    return editor


def _show_the_faster_loop(page: Any) -> None:
    """
    The faster code the agent suggests for the loop, drawn in the file.
    """
    editor = _ask_about_the_loop(page, "Make faster", "in batches")
    editor.get_by_role("button", name="Show the change").click()
    editor.locator(".aa-cm-added").wait_for()


def _with_an_s3_file(page: Any) -> None:
    """
    An S3 file added to what the code editor has open, by its path.
    """
    page.locator(".aa-ce-beside .view-line").first.wait_for(timeout=READ_WITHIN_MS)
    page.keyboard.press("Control+o")
    page.keyboard.type("s3://demo-lake/reports/daily.csv")
    page.locator(".aa-goto-list li", has_text="Add").first.wait_for(timeout=READ_WITHIN_MS)
    page.keyboard.press("Shift+Enter")
    page.keyboard.press("Escape")


def _dark_modern(page: Any) -> None:
    """
    The editor in one of its own themes, picked from its menu.
    """
    editor = page.locator(".aa-code-editor")
    editor.locator(".aa-ce-beside .view-line").first.wait_for(timeout=READ_WITHIN_MS)
    editor.get_by_role("button", name="Theme", exact=True).click()
    page.get_by_role("button", name="Dark Modern").click()
    page.keyboard.press("Escape")


def _show_the_notes(page: Any) -> None:
    """
    The loop explained in the code itself, the chat's first card at the top.
    """
    editor = _ask_about_the_loop(page, "Explain", "twice")
    editor.get_by_role("button", name="In the code").click()
    editor.locator(".aa-ask-note").first.wait_for()


def _policy_pdf() -> bytes:
    """
    The refund policy as a PDF of three pages, the passage the chat cites on the last.
    """
    pages = [page.split("\n") for page in POLICY_PAGES]
    drawn = ["BT /F1 13 Tf 64 720 Td 20 TL " + " ".join(f"({line}) Tj T*" for line in lines) + " ET" for lines in pages]
    kids = " ".join(f"{4 + 2 * place} 0 R" for place in range(len(pages)))
    parts = ["<< /Type /Catalog /Pages 2 0 R >>", f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>",
             "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    for place, stream in enumerate(drawn):
        parts += [f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {5 + 2 * place} 0 R "
                  "/Resources << /Font << /F1 3 0 R >> >> >>",
                  f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream"]
    body, starts = "%PDF-1.4\n", []
    for number, part in enumerate(parts, 1):
        starts.append(len(body))
        body += f"{number} 0 obj\n{part}\nendobj\n"
    table = "".join(f"{start:010d} 00000 n \n" for start in starts)
    return (f"{body}xref\n0 {len(parts) + 1}\n0000000000 65535 f \n{table}trailer\n"
            f"<< /Size {len(parts) + 1} /Root 1 0 R >>\nstartxref\n{len(body)}\n%%EOF\n").encode("latin-1")


def _write_the_policy(_: Any) -> None:
    """
    Puts a refund policy a browser can open where the demo account has a stand-in for one.
    """
    boto3.client("s3").put_object(Bucket="support-docs-bucket", Key="policies/refund-policy.pdf", Body=_policy_pdf(),
                                  ContentType="application/pdf")


def _token_for(minutes: int) -> str:
    """
    A made-up sign-in token that runs out in `minutes`, which the Test tab reads the time from.
    """
    parts = ({"alg": "none"}, {"sub": "acme-tester", "exp": int(time.time()) + minutes * 60})
    head, claims = (base64.urlsafe_b64encode(json.dumps(part).encode()).decode().rstrip("=") for part in parts)
    return f"{head}.{claims}.not-a-signature"


def _type_a_token(page: Any) -> None:
    page.locator(".aa-test-form input[type=password]").fill(_token_for(24), timeout=READ_WITHIN_MS)


def _invoke_three(page: Any) -> None:
    """
    Three named events on the Invoke tab: the one without a customer sent first, then all three beside it.
    """
    editor = page.locator(".aa-iv-editor .cm-content")
    orders = {"Order 42": '{\n  "order_id": 42,\n  "customer_id": "c-1007"\n}',
              "Order 43": '{\n  "order_id": 43,\n  "customer_id": "c-2210"\n}', "No customer": '{\n  "order_id": 44\n}'}
    for number, (name, event) in enumerate(orders.items()):
        if number:
            page.locator(".aa-iv-new").click()
        editor.fill(event, timeout=READ_WITHIN_MS)
        page.locator(".aa-iv-rename").click()
        page.locator(".aa-iv-name").fill(name)
        page.locator(".aa-iv-name").press("Enter")
    page.locator(".aa-iv-go:enabled").click(timeout=READ_WITHIN_MS)
    page.wait_for_timeout(RUNNING_FOR * 1000 - 2_500)
    page.locator(".aa-iv-all").click()
    page.wait_for_timeout(5_000)


def _make_news(page: Any) -> None:
    """
    Three things that end while the home page is open: a failed call, an execution and an agent's answer.
    """
    headers = {"X-AWS-Analyzer-Token": TOKEN}
    base = page.url.split("/?")[0]
    page.request.post(f"{base}/api/agent/sessions", headers=headers,
                      data={"question": "Which Lambda failed last night?"})
    page.request.post(f"{base}/api/lambda_functions/functions/orders-etl/invoke", headers=headers,
                      data={"event": '{"key": "incoming/orders-2026-05-15.csv"}', "qualifier": ""})
    page.request.post(f"{base}/api/stepfunctions/start/order-pipeline", headers=headers,
                      data={"input": '{"date": "2026-12-26"}', "name": f"nightly-{int(time.time()) % 1000}"})
    page.wait_for_timeout(RUNNING_FOR * 5_000)
    page.reload()
    page.locator(".aa-bell summary").click(timeout=READ_WITHIN_MS)


@dataclass(frozen=True)
class Figure:
    """
    One picture: the page's address, what to do there before it's taken, the window's size, and the one part of the page to
    take when it isn't the whole window. Only a figure that `hears_news` shows what the others started, in the bell and the
    corner.
    """

    name: str
    route: str
    steps: tuple[Step, ...] = ()
    height: int = WIDE
    width: int = WIDTH
    part: str = ""
    waits: bool = True
    hears_news: bool = False


FN = "#/lambda_functions/@function/orders-etl"
KB = "#/bedrock_kb/@kb/support-docs"
ORDERS = "#/dynamodb/@table/orders"
LAKE = "#/s3/browse?uri=s3://acme-warehouse/&view=analytics"
API = "#/apigateway/@api/orders-api"
REFUNDS = "How do refunds work?"
ASK_REFUNDS = (fill("Your question", REFUNDS), press("Enter"), wait_for(".aa-chat-facts"))
GDPR = "#/lambda_functions/function_info?name=gdpr-export&region=eu-west-1&run=1"

FIGURES = (
    Figure("apis", "#/apigateway/apis", height=890),
    Figure("api-why", f"{API}?tab=why&stage=prod", (
        click(".aa-chip", text="403 Missing Authentication Token"), wait_for(".aa-why-reason"),
        choose("On which route?", "GET /orders/{id}/items"), pause(1_000)), 1690, part="main"),
    Figure("api-test", f"{API}?tab=test&stage=prod&route=GET+%2Forders", (
        _type_a_token, click(".aa-test-send"), wait_for(".aa-test-answer")), 1600, part="main"),
    Figure("attention", "#/s3/browse?view=analytics", height=TALL),
    Figure("find", "", (
        wait_for(".aa-results-head"), lambda page: page.evaluate("at => { location.hash = at }", FN),
        wait_for(".aa-ov-verdict"), press("Control+k"), lambda page: page.keyboard.type("orders"))),
    Figure("parts", GDPR, (click("[role=tab]", text="What triggers it"),)),
    Figure("next", GDPR, (click("[role=tab]", text="What triggers it"), scroll_to("text=What triggers it (", 150))),
    Figure("athena", "#/athena/overview", height=900),
    Figure("athena-costs", "#/athena/costs", height=900),
    Figure("athena-table", "#/athena/@glue_table/sales.clicks"),
    Figure("kbs", "#/bedrock_kb/kbs", (click(".aa-fl-row", text="support-docs"), button("Analyze"), pause(1_500)), 900),
    Figure("kb-region", "#/bedrock_kb/connections", (click(".aa-cx-card", text="titan-embed-text"),)),
    Figure("kb", f"{KB}?tab=files&file=policies/warranty.pdf", (scroll_to(".aa-kb-panel", 150),)),
    Figure("kb-connections", f"{KB}?tab=connections&pick=index", (wait_for(".aa-cx-store"),)),
    Figure("kb-follow", f"{KB}?tab=files&search=warranty.pdf", (
        click(".aa-kb-file"), click(".aa-kb-panel a", text="Follow it into the index"), click(".aa-tr-chunk", nth=1))),
    Figure("kb-syncs", f"{KB}?tab=syncs"),
    Figure("kb-search", f"{KB}?tab=search&question=How+long+do+refunds+take?"),
    Figure("kb-chat", f"{KB}?tab=chat", (*ASK_REFUNDS, click(".aa-chat-answer .aa-md-mark"))),
    Figure("chat", "#/bedrock_kb/chat", (*ASK_REFUNDS, click(".aa-chat-answer .aa-md-mark", nth=1))),
    Figure("tables", "#/dynamodb/tables", height=720),
    Figure("table", "#/dynamodb/@table/sessions", height=960),
    Figure("items", f"{ORDERS}?tab=items&pk=USER%237", (wait_for(".aa-ddb-holds"),), 720),
    Figure("item", f"{ORDERS}?tab=items&pk=USER%237", (click(".aa-ddb-row"), wait_for(".aa-pl-table"))),
    Figure("query-fields", f"{ORDERS}?tab=query&mode=fields", (
        lambda page: page.get_by_role("button", name="Add status", exact=True).click(timeout=READ_WITHIN_MS),
        fill("Value to ask by", "failed"),
        fill("Attribute to order by", "created"),
        pick("Which end comes first", "highest or newest first"),
        fill("How many items", "5"), press("Enter"), wait_for(".aa-qw-card")), 1120),
    Figure("schema", f"{ORDERS}?tab=schema&attr=status", height=960),
    Figure("partiql", f"{ORDERS}?tab=partiql", (
        lambda page: page.get_by_role("button", name="By pk", exact=True).click(timeout=READ_WITHIN_MS),
        fill("Value 1", "USER#1"), 
        lambda page: page.get_by_role("button", name="Run", exact=True).click(), wait_for(".aa-ddb-found"))),
    Figure("ecs", "#/ecs/services", height=TALL),
    Figure("ecs-service", "#/ecs/@service/prod%2Fcheckout-api", height=TALL),
    Figure("ecs-tasks", "#/ecs/@service/prod%2Fcheckout-api?tab=tasks", (click("main button[aria-expanded]"),), TALL),
    Figure("glue", "#/glue/jobs", height=TALL),
    Figure("glue-job", "#/glue/@job/orders-daily-etl", height=TALL),
    Figure("glue-run", "#/glue/@job/orders-daily-etl", (click("a[href*='@job_run']"),), TALL),
    Figure("iam", "#/iam/roles", height=TALL),
    Figure("iam-role", "#/iam/@role/acme-lambda-role", height=TALL),
    Figure("iam-check", "#/iam/@role/acme-lambda-role?tab=check&actions=s3:PutObject"
                        "&resource=arn:aws:s3:::acme-raw/incoming/orders.csv", height=TALL),
    Figure("functions", "#/lambda_functions", (click(".aa-fl-row", text="orders-etl"), button("Analyze"), pause(1_500)), 900),
    Figure("live", "#/lambda_functions", (button("Running now"), pause(4_000))),
    Figure("function", f"{FN}?tab=logs&since=24h", (click(".aa-run-row", text="KeyError"),)),
    Figure("overview", FN, height=940),
    Figure("performance", f"{FN}?tab=performance", height=TALL),
    Figure("cost", f"{FN}?tab=cost&memory=256", (scroll_to("text=With more or less memory", 420),)),
    Figure("code", f"{FN}?tab=code&q=environ&file=etl.py&line=19", (scroll_to(".cm-editor", 230),)),
    Figure("code-editor", f"{FN}?tab=code&file=etl.py&line=22&editor=1&beside=db.py"),
    Figure("code-together", "#/editor?with=@machine:order-fulfilment,validate-order,@s3:demo-lake"
           "&fn=@machine:order-fulfilment&besidefn=validate-order", (_with_an_s3_file, _dark_modern)),
    Figure("changes", f"{FN}?tab=changes"),
    Figure("changes-code", f"{FN}?tab=changes&file=etl.py", (scroll_to("text=Open in Code", 130),)),
    Figure("invoke", f"{FN}?tab=invoke", (_invoke_three,), height=1160),
    Figure("errors", f"{FN}?tab=errors&since=24h", height=1300),
    Figure("logs", "#/cloudwatch_logs/lines", height=1400),
    Figure("logs-request", "#/cloudwatch_logs/lines?since=24h&q=5b0c9d1e-7a34-4f0e-9c55-0a1b2c3d4e5f",
           (click(".aa-lg-follow"),), TALL),
    Figure("log-groups", "#/cloudwatch_logs/groups", (
        click("[aria-label='What to do about /ecs/checkout-api']"),)),
    Figure("messaging", "#/messaging/queues"),
    Figure("messaging-queue", "#/messaging/@queue/orders", height=1240),
    Figure("stores", "#/opensearch/stores", (click(".aa-fl-row", text="vectors-prod"), button("Analyze"), pause(1_500)), 900),
    Figure("store", "#/opensearch/@store/vectors-prod"),
    Figure("store-documents", "#/opensearch/@store/vectors-prod?tab=documents&index=support-docs&where="
                              + quote("lang = de"), (click(".aa-os-doc"),)),
    Figure("rds", "#/rds/databases", height=TALL),
    Figure("rds-database", "#/rds/@database/instance%2Forders-db", height=TALL),
    Figure("rds-queries", "#/rds/@database/instance%2Forders-db?tab=queries", height=TALL),
    Figure("redshift", "#/redshift/warehouses", height=TALL),
    Figure("redshift-warehouse", "#/redshift/@warehouse/cluster%2Forders-dw", height=TALL),
    Figure("redshift-queries", "#/redshift/@warehouse/cluster%2Forders-dw?tab=queries", height=TALL),
    Figure("s3", "#/s3/browse?uri=s3://demo-lake/curated/orders/"
                 "&file=s3://demo-lake/curated/orders/part-00000.parquet"),
    Figure("s3-search", "#/s3/browse?uri=s3://demo-lake/&deep=1", (
        lambda page: page.locator("main input[type=search], main input[type=text]").first.fill(".csv newer:1y"),
        pause(1_500), click("main button", text="Changed"), pause(500))),
    Figure("s3-folder", "#/s3/browse?uri=s3://demo-lake/&deep=1", (
        lambda page: _tick(page, "archive/"),
        lambda page: _tick(page, "curated/"),
        click(".aa-s3-info"), pause(1_500))),
    Figure("s3-upload", "#/s3/browse?uri=s3://demo-scratch/", (_drop_a_zip,)),
    Figure("s3-analytics", LAKE, height=TALL),
    Figure("s3-analytics-files", f"{LAKE}&look=files", height=TALL),
    Figure("s3-analytics-duplicates", f"{LAKE}&look=duplicates", (button("All of scratch/ana"),), TALL),
    Figure("s3-analytics-versions", f"{LAKE}&look=versions", height=TALL),
    Figure("s3-analytics-rule", f"{LAKE}&look=rule", height=TALL),
    Figure("s3-analytics-compare", "#/s3/browse?uri=s3://acme-warehouse/orders/&view=analytics&look=compare"
                                   "&other=s3://acme-warehouse/backup/orders/", height=TALL),
    Figure("s3-analytics-inside", "#/s3/browse?uri=s3://acme-warehouse/samples/&view=analytics&look=inside&run=1",
           height=1080),
    Figure("sagemaker-running", "#/sagemaker_env/running?pick=old-experiment"),
    Figure("sagemaker-job", "#/sagemaker_env/@training_job/bert-finetune-0516"),
    Figure("sagemaker-pipelines", "#/sagemaker_env/pipelines", height=TALL),
    Figure("machine", "#/sagemaker_env/machine", (pause(5_000),), TALL),
    Figure("sign-in", "#/lambda_functions", (_sign_in_asked,), 720),
    Figure("vpcs", "#/vpc/vpcs"),
)
ONE_BY_ONE = (
    Figure("code-ask", f"{FN}?tab=code&file=etl.py&editor=1", (_show_the_faster_loop,)),
    Figure("code-notes", f"{FN}?tab=code&file=etl.py&editor=1", (_show_the_notes,)),
    Figure("chat-document", "#/bedrock_kb/chat", (
        _write_the_policy, *ASK_REFUNDS, click(".aa-chat-source"), button("See it in the document"),
        pause(3_000))),
    Figure("query-writer", ORDERS, (
        _new_writer, fill("What you want from the table", "The latest failed orders, newest first"), press("Enter"),
        wait_for(".aa-qw-card"), button("See what it finds"), scroll_to(".aa-qw-card", 130)), 960),
    Figure("query-check", ORDERS, (
        _new_writer, click("a", text="Check a query of mine"),
        fill("Your query", 'table.query(KeyConditionExpression=Key("status").eq("failed"))'),
        fill("The error it gave", "ValidationException: Query condition missed key schema element: pk"),
        lambda page: page.get_by_role("button", name="Ask", exact=True).click(),
        wait_for("[aria-label='What was wrong']"), scroll_to("[aria-label='What was wrong']", 170)), 960),
    Figure("investigate", FN, (
        lambda page: page.locator(".aa-ov-verdict").get_by_role("button", name="Investigate").click(),
        wait_for(".aa-iv-ask")), 1400, part=".aa-iv"),
    Figure("investigate-vpc", "#/vpc/@vpc/acme-prod", (
        lambda page: page.locator(".aa-ov-verdict").get_by_role("button", name="Investigate").click(),
        wait_for(".aa-iv-ask")), 1400, part=".aa-iv"),
)
WATCHING = (
    Figure("watch", "#/watch", (wait_for(".aa-watch-tile.aa-is-bad"),), 1060),
    Figure("bell", "", (_make_news,), 860, hears_news=True),
    Figure("jobs", "#/s3/summary?uri=s3://demo-lake/&run=1", (
        pause(RUNNING_FOR * 1000), click(".aa-jobs summary")), waits=False),
)


def launch(playwright: Any) -> Any:
    """
    Chromium itself, not the smaller one Playwright runs unseen, which can't draw a PDF.
    """
    chrome = os.environ.get("CHROME")
    return playwright.chromium.launch(executable_path=chrome) if chrome else playwright.chromium.launch(channel="chromium")


def open_page(browser: Any, figure: Figure, port: int) -> Any:
    """
    The figure's page in a browser of its own, following the system's theme, read and with its steps done.
    """
    context = browser.new_context(viewport={"width": figure.width, "height": figure.height},
                                  device_scale_factor=SCALE, color_scheme=THEMES[0], reduced_motion="reduce")
    context.add_init_script("localStorage.setItem('aa-theme', 'auto');"
                            "localStorage.setItem('aa-version-seen', '999.0.0')")
    if not figure.hears_news:
        context.add_init_script(HEARS_NOTHING)
    page = context.new_page()
    page.goto(f"http://127.0.0.1:{port}/?token={TOKEN}{figure.route}")
    page.locator("#app > *").first.wait_for(timeout=READ_WITHIN_MS)
    for step in figure.steps:
        settle(page, reads=figure.waits)
        step(page)
    settle(page, reads=figure.waits)
    page.wait_for_timeout(SETTLE_MS)
    return page


def settle(page: Any, *, reads: bool) -> None:
    """
    Waits until nothing on the page says it's still reading, unless the figure is about something running.
    """
    page.wait_for_timeout(400)
    if reads:
        page.wait_for_function("still => !document.querySelector(still)", arg=STILL_READING, timeout=READ_WITHIN_MS)


def take(browser: Any, figure: Figure, *, port: int, out: Path) -> str:
    """
    One figure in both themes, from one visit, so the two show the same; what went wrong, else ''.
    """
    from PIL import Image
    from playwright.sync_api import Error

    try:
        page = open_page(browser, figure, port)
        for theme in THEMES:
            page.emulate_media(color_scheme=theme)
            page.wait_for_timeout(SWITCH_MS)
            taken = page.locator(figure.part).first.screenshot() if figure.part else page.screenshot()
            picture = Image.open(io.BytesIO(taken)).convert("RGB")
            picture.save(out / f"browser-{figure.name}-{theme}.webp", quality=QUALITY, method=6)
    except Error as exc:
        return f"{figure.name}: {str(exc).splitlines()[0]}"
    finally:
        for context in browser.contexts:
            context.close()
    return ""


def photograph(figures: list[Figure], port: int, out: Path) -> list[str]:
    """
    The figures one after another in one Chromium: what couldn't be taken.
    """
    from playwright.sync_api import sync_playwright

    with sync_playwright() as playwright:
        browser = launch(playwright)
        problems = [take(browser, figure, port=port, out=out) for figure in figures]
        browser.close()
    return [problem for problem in problems if problem]


def photograph_watch(figures: list[Figure], port: int, out: Path) -> list[str]:
    """
    The figures about watched things, once the wall has some.
    """
    from playwright.sync_api import sync_playwright

    if not figures:
        return []
    with sync_playwright() as playwright:
        browser = launch(playwright)
        watch_things(browser, port)
        browser.close()
    return photograph(figures, port, out)


def set_sizes(names: list[str], docs: Path, images: Path) -> None:
    """
    Writes each picture's size in the pages that show it, half its pixels, so nothing moves while it loads.
    """
    from PIL import Image

    for page in docs.glob("*.md"):
        text = page.read_text(encoding="utf-8")
        for name in names:
            with Image.open(images / f"browser-{name}-light.webp") as picture:
                width, height = picture.width // SCALE, picture.height // SCALE
            text = re.sub(rf'(browser-{name}-(?:light|dark)\.webp#only-\w+\){{ )width="\d+" height="\d+"',
                          rf'\g<1>width="{width}" height="{height}"', text)
        page.write_text(text, encoding="utf-8")


def leave_notes(scene: Any) -> None:
    """
    Puts a notes.md in demo-scratch, whose name the upload's figure then finds taken.
    """
    scene.views["s3"].core.client.put_object(Bucket="demo-scratch", Key="notes.md", Body=b"# What we tried\n" * 19)


def slow_summaries(scene: Any) -> None:
    """
    Makes an S3 summary take as long as one of a big folder does, so it can be pictured running.
    """
    core = scene.views["s3"].core
    listed = core.iter_objects

    def slowly(uri: str, **settings: Any) -> Iterator[Any]:
        for number, found in enumerate(listed(uri, **settings)):
            time.sleep(0.008 if number < 1_000 else 0.05)
            yield found

    core.iter_objects = slowly


def main() -> None:
    every = [*FIGURES, *ONE_BY_ONE, *WATCHING]
    parser = argparse.ArgumentParser(description="Make the app guide's pictures.")
    parser.add_argument("names", nargs="*", metavar="name", help="only these, as in browser-<name>-light.webp")
    parser.add_argument("--out", type=Path, help="write the pictures there, and leave docs alone")
    args = parser.parse_args()
    unknown = set(args.names) - {figure.name for figure in every}
    if unknown:
        parser.error(f"no figure called {', '.join(sorted(unknown))}")

    out = args.out or ROOT / "docs" / "images"
    out.mkdir(parents=True, exist_ok=True)
    wanted = [figure for figure in every if not args.names or figure.name in args.names]
    first = [figure for figure in wanted if figure in FIGURES]
    then = [figure for figure in wanted if figure in ONE_BY_ONE]
    last = [figure for figure in wanted if figure in WATCHING]
    with tempfile.TemporaryDirectory() as kept:
        os.environ["AWS_ANALYZER_WATCHES"] = str(Path(kept) / "watches.json")
        with serving(allow_uploads=True) as (port, scene), ThreadPoolExecutor(BROWSERS) as pool:
            slow_summaries(scene)
            leave_notes(scene)
            shares = [first[place::BROWSERS] for place in range(BROWSERS)]
            problems = [problem for share in pool.map(lambda share: photograph(share, port, out), shares)
                        for problem in share]
            problems += photograph(then, port, out)
            problems += photograph_watch(last, port, out)
    failed = {problem.split(":")[0] for problem in problems}
    if not args.out:
        set_sizes([figure.name for figure in wanted if figure.name not in failed], ROOT / "docs" / "app", out)
    print("\n".join(problems) or f"{len(wanted)} figures, light and dark")


if __name__ == "__main__":
    main()
