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
tells the app how tall the page is, so the frame fits it.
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
_HAS_HTML_TAG = re.compile(r"<\s*(!doctype|html|head|body|div|section|main|svg|style|h1|h2|p|table|canvas)\b",
                           re.IGNORECASE)
_BODY_END = re.compile(r"</body\s*>", re.IGNORECASE)
_DOCUMENT_START = re.compile(r"^\s*(<!doctype|<html)", re.IGNORECASE)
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


def framed_html(page: AgentPage) -> str:
    """
    The page as the server sends it: a whole document (a fragment wrapped in one), with PAGE_SIZER before its end.
    """
    html = page.html
    if not _DOCUMENT_START.match(html):
        html = (f'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" '
                f'content="width=device-width, initial-scale=1"></head><body>{html}</body></html>')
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
