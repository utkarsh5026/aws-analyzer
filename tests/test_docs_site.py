"""
The guide site's old links: browser.html was one long page until docs/app/ took its sections, and links to them are
in the app's releases, issues and bookmarks, so each still has to land on the page that has the section now.
"""

from __future__ import annotations

import re
from pathlib import Path

DOCS = Path(__file__).resolve().parents[1] / "docs"
FORWARD = re.compile(r'^ +"([a-z0-9_]+)": "([^"]+)",$', re.MULTILINE)


def forwards() -> dict[str, list[str]]:
    """
    What browser.md's script sends on: {page in docs/app: the old section ids it has now}.
    """
    return {page: ids.split() for page, ids in FORWARD.findall((DOCS / "browser.md").read_text(encoding="utf-8"))}


def test_an_old_browser_link_lands_on_its_section():
    sent_on = forwards()
    assert {"lambda", "s3", "watch"} <= set(sent_on)

    missing = [f"app/{page}.md#{anchor}" for page, anchors in sent_on.items() for anchor in anchors
               if anchor != "tour" and not re.search(rf'(\{{ #{anchor} \}}|id="{anchor}")',
                                                     (DOCS / "app" / f"{page}.md").read_text(encoding="utf-8"))]
    assert not missing


def test_every_app_page_is_in_the_navigation():
    navigation = (DOCS.parent / "mkdocs.yml").read_text(encoding="utf-8")
    assert [page.name for page in (DOCS / "app").glob("*.md") if f"app/{page.name}\n" not in navigation] == []
