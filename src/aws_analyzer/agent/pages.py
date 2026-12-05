"""
The agent's HTML pages: a designed page it writes when a picture of the answer helps more than markdown (how a
request flows through the account, a timeline of an incident, a comparison), shown under the answer by the web page.
Pure: nothing here reads AWS or writes a file.

The model writes the page freely (any HTML, CSS and JavaScript), so what it holds can't be trusted: the agent read
the account's logs, keys and documents, and anyone can write text there. The page is never put into the app's own
page. The server sends it on its own address with PAGE_POLICY, a Content-Security-Policy whose `sandbox` gives it an
opaque origin (no cookie, no token, no reach into the app) and lets it load scripts, styles and fonts only from the
public CDNs in PAGE_CDNS, connect nowhere and open no window, so nothing it shows can be sent out; the app's own
policy (frame-src) keeps the frame from being sent elsewhere. The app shows a page only in its frame, full window or
not, never in a tab of its own, where it could go to another address. framed_html() adds PAGE_SIZER, a script that
tells the app how tall the page is, so the frame fits it, and PAGE_STYLE, the app's colours, fonts and a few pieces
(verdict, numbers, next steps) that PAGE_DESIGN tells the model to build with, so every page looks like the app.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field

MAX_PAGE_BYTES = 1024 * 1024
MAX_TITLE_CHARACTERS = 120
PAGE_CDNS = ("https://cdn.jsdelivr.net", "https://unpkg.com", "https://cdnjs.cloudflare.com", "https://esm.sh")
FONT_HOSTS = ("https://fonts.googleapis.com", "https://fonts.gstatic.com")
PAGE_POLICY = ("sandbox allow-scripts allow-modals allow-downloads; default-src 'none'; "
               f"script-src 'unsafe-inline' 'unsafe-eval' blob: {' '.join(PAGE_CDNS)}; "
               f"style-src 'unsafe-inline' {' '.join(PAGE_CDNS)} {FONT_HOSTS[0]}; "
               f"font-src data: {' '.join(PAGE_CDNS)} {FONT_HOSTS[1]}; "
               "img-src data: blob:; media-src data: blob:; worker-src blob:; connect-src 'none'; "
               "form-action 'none'; base-uri 'none'; frame-src 'none'; frame-ancestors 'self'")
PAGE_MESSAGE = "aws-analyzer-page-height"
PAGE_SIZER = f"""<script>(() => {{
  const contentHeight = () => {{
    const body = document.body;
    const margin = body ? parseFloat(getComputedStyle(body).marginBottom) || 0 : 0;
    const bottom = body ? body.getBoundingClientRect().bottom + scrollY + margin : 0;
    return Math.max(bottom, body ? body.scrollHeight : 0, document.documentElement.getBoundingClientRect().height);
  }};
  const tell = () => parent.postMessage({{kind: "{PAGE_MESSAGE}", height: Math.ceil(contentHeight())}}, "*");
  addEventListener("load", tell);
  const watch = new ResizeObserver(tell);
  watch.observe(document.documentElement);
  if (document.body) watch.observe(document.body);
  tell();
}})();</script>"""
PAGE_FONTS = ('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500'
              '&family=IBM+Plex+Sans:wght@400;500;600&display=swap">')
PAGE_STYLE = """<style id="aa-page-base">
:root{color-scheme:light dark;--aa-ink:#2b2622;--aa-muted:#6e655c;--aa-accent:#a85a26;--aa-accent-soft:#f6ece0;
--aa-page:#fbf7f0;--aa-surface:#fffdf9;--aa-line:#e8dfd2;--aa-bad:#a3241a;--aa-bad-soft:#fcefed;--aa-warn:#94620f;
--aa-warn-soft:#fbf3e3;--aa-ok:#2f8f7f;--aa-ok-soft:#e8f4f1;--aa-chart-1:#a85a26;--aa-chart-2:#2f8f7f;
--aa-chart-3:#6b7f9e;--aa-chart-4:#b08a3e;--aa-chart-5:#8c6a8f;--aa-radius:10px;
--aa-sans:"IBM Plex Sans",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;
--aa-mono:"IBM Plex Mono",ui-monospace,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{--aa-ink:#ece4d9;--aa-muted:#b3a89b;--aa-accent:#e3a56c;
--aa-accent-soft:#3a2e23;--aa-page:#2a2520;--aa-surface:#2d2823;--aa-line:#433b33;--aa-bad:#f4b0a6;
--aa-bad-soft:#3d2724;--aa-warn:#e6bf72;--aa-warn-soft:#3a3122;--aa-ok:#6cc0ad;--aa-ok-soft:#21332f;
--aa-chart-1:#e3a56c;--aa-chart-2:#6cc0ad;--aa-chart-3:#9fb3d1;--aa-chart-4:#d9b56a;--aa-chart-5:#c49fc7}}
body{margin:0;padding:24px 28px 32px;background:var(--aa-page);color:var(--aa-ink);font:15px/1.6 var(--aa-sans)}
h1,h2,h3{font-weight:600;line-height:1.25;margin:1.4em 0 .5em}h1{font-size:1.45rem;margin-top:0}h2{font-size:1.1rem}
code,pre{font-family:var(--aa-mono);font-size:.88em}
.aa-verdict{font-size:1.15rem;font-weight:500;padding:14px 18px;border-radius:var(--aa-radius);
background:var(--aa-accent-soft);border-left:4px solid var(--aa-accent);margin:0 0 20px}
.aa-verdict.bad{background:var(--aa-bad-soft);border-color:var(--aa-bad)}
.aa-verdict.ok{background:var(--aa-ok-soft);border-color:var(--aa-ok)}
.aa-numbers{display:flex;flex-wrap:wrap;gap:12px;margin:0 0 22px}
.aa-number{flex:1 1 140px;padding:12px 14px;border:1px solid var(--aa-line);border-radius:var(--aa-radius);
background:var(--aa-surface)}
.aa-number b{display:block;font-size:1.5rem;font-weight:600;font-variant-numeric:tabular-nums}
.aa-number span{color:var(--aa-muted);font-size:.82rem}
.aa-number.bad b{color:var(--aa-bad)}.aa-number.warn b{color:var(--aa-warn)}.aa-number.ok b{color:var(--aa-ok)}
.aa-card{padding:16px 18px;border:1px solid var(--aa-line);border-radius:var(--aa-radius);background:var(--aa-surface);
margin:0 0 16px}
.aa-next{counter-reset:aa-step;list-style:none;padding:0;margin:0}
.aa-next li{counter-increment:aa-step;position:relative;padding:10px 14px 10px 46px;margin:0 0 8px;
border:1px solid var(--aa-line);border-radius:var(--aa-radius);background:var(--aa-surface)}
.aa-next li::before{content:counter(aa-step);position:absolute;left:12px;top:10px;width:24px;height:24px;
border-radius:50%;background:var(--aa-accent);color:var(--aa-surface);font-weight:600;font-size:.8rem;
display:grid;place-items:center}
.aa-tag{display:inline-block;padding:1px 8px;border-radius:999px;font-size:.78rem;font-weight:500;
background:var(--aa-accent-soft);color:var(--aa-accent)}
.aa-tag.bad{background:var(--aa-bad-soft);color:var(--aa-bad)}.aa-tag.warn{background:var(--aa-warn-soft);
color:var(--aa-warn)}.aa-tag.ok{background:var(--aa-ok-soft);color:var(--aa-ok)}
.aa-muted{color:var(--aa-muted)}
.aa-command{display:block;font-family:var(--aa-mono);font-size:.85rem;padding:10px 12px;border-radius:8px;
background:var(--aa-accent-soft);white-space:pre-wrap;user-select:all}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:7px 10px;border-bottom:1px solid var(--aa-line)}
th{color:var(--aa-muted);font-weight:500;font-size:.82rem}
</style>"""
PAGE_DESIGN = """\
- Every page shares one look, the app's: the page already has its fonts, colours and pieces (below), in light and
  dark. Build with them rather than your own palette or fonts, so every page looks like part of the app; add your own
  CSS only for what they don't cover (a diagram, a timeline), using the same variables.
- Colours are CSS variables: --aa-ink, --aa-muted, --aa-accent (the app's terracotta: emphasis, links), --aa-bad,
  --aa-warn, --aa-ok (each with a -soft background), --aa-surface, --aa-page, --aa-line, and --aa-chart-1 to -5 for
  series in charts and diagrams, in that order. Red only for what's wrong, never for decoration. Fonts: var(--aa-sans)
  and var(--aa-mono). Corners: var(--aa-radius).
- The pieces: <p class="aa-verdict"> the answer in a sentence (add "bad" or "ok" to tone it);
  <div class="aa-numbers"> of <div class="aa-number"><b>35</b><span>failed calls</span></div> (tone with
  "bad", "warn", "ok"); <div class="aa-card"> for a block; <ol class="aa-next"> numbered things to do;
  <span class="aa-tag bad|warn|ok">; <code class="aa-command"> a command to copy; .aa-muted; plain <table>.
- Lay every page out the same way, top to bottom: the title (<h1>), the verdict, a strip of 2 to 4 numbers, the
  picture that explains it (diagram, timeline, chart, annotated flow), the detail, and last <h2>What to do next</h2>
  with an aa-next list: each step a concrete action (a setting, a command in aa-command), most useful first."""
_HAS_HTML_TAG = re.compile(r"<\s*(!doctype|html|head|body|div|section|main|svg|style|h1|h2|p|table|canvas)\b",
                           re.IGNORECASE)
_BODY_END = re.compile(r"</body\s*>", re.IGNORECASE)
_DOCUMENT_START = re.compile(r"^\s*(<!doctype|<html)", re.IGNORECASE)
_HEAD_START = re.compile(r"<head(\s[^>]*)?>", re.IGNORECASE)
_HTML_START = re.compile(r"<html(\s[^>]*)?>", re.IGNORECASE)
_NOT_IN_FILE_NAME = re.compile(r"[^A-Za-z0-9]+")
_FILE_NAME_CHARACTERS = 60


@dataclass
class AgentPage:
    """
    A page the agent wrote for an answer (show_page): its title, the HTML as it wrote it, and the id the server
    serves it by (/api/agent/pages/<id>).
    """

    title: str
    html: str
    id: str = field(default_factory=lambda: uuid.uuid4().hex)

    @property
    def size(self) -> int:
        return len(self.html.encode("utf-8"))


def page_title(title: str) -> str:
    """
    The title shown above a page: the model's, on one line and clipped, else 'Page'.
    """
    words = " ".join(title.split())
    return words[:MAX_TITLE_CHARACTERS] or "Page"


def page_of(title: str, html: str) -> AgentPage:
    """
    An AgentPage from what the model sent. ValueError, saying what to change, when it's empty, too big or not HTML.
    """
    text = html.strip()
    if not text:
        raise ValueError("The page is empty: send the whole HTML document in html=")
    if len(text.encode("utf-8")) > MAX_PAGE_BYTES:
        raise ValueError(f"The page is over {MAX_PAGE_BYTES // 1024} KB: show less data in it, or load a library "
                         "from a CDN instead of pasting it in")
    if not _HAS_HTML_TAG.search(text):
        raise ValueError("That isn't HTML: send a document like <!doctype html><html>...</html>, not markdown")
    return AgentPage(page_title(title), text)


def _with_base_style(html: str) -> str:
    """
    The document with PAGE_FONTS and PAGE_STYLE first in its head (or at its start), so the page's own CSS, which
    comes after them, wins wherever it says something else.
    """
    base = PAGE_FONTS + PAGE_STYLE
    opening = _HEAD_START.search(html) or _HTML_START.search(html)
    if opening is None:
        return base + html
    cut = opening.end()
    return html[:cut] + base + html[cut:]


def framed_html(page: AgentPage) -> str:
    """
    The page as the server sends it: a whole document (a fragment wrapped in one), with the shared look (PAGE_FONTS,
    PAGE_STYLE) first in its head and PAGE_SIZER before its end.
    """
    html = page.html
    if not _DOCUMENT_START.match(html):
        html = (f'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" '
                f'content="width=device-width, initial-scale=1"></head><body>{html}</body></html>')
    html = _with_base_style(html)
    ends = list(_BODY_END.finditer(html))
    if not ends:
        return html + PAGE_SIZER
    cut = ends[-1].start()
    return html[:cut] + PAGE_SIZER + html[cut:]


def page_file_name(page: AgentPage) -> str:
    """
    The name a page is downloaded as: its title in lower case, words joined by '-', then '.html'.
    """
    words = _NOT_IN_FILE_NAME.sub("-", page.title.lower()).strip("-")
    return f"{words[:_FILE_NAME_CHARACTERS].rstrip('-') or 'page'}.html"
