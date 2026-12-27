"""
How a page the agent makes can look. Every style draws the same pieces (page_kit), so switching is only another set of
rules (page_kit/styles.css): nothing is asked of the model, and any page made of pieces can be switched, old ones too.
Pure:

- PAGE_STYLES: each style's key, name, what it's for (also what the model is told), and its own accent colour.
- PageDesign: a style and an accent picked over it, read forgivingly from an address (design_of); its marks() go on the
  page's <html>, where the stylesheet reads them.
"""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class PageStyle:
    """
    A way a page can look: `key` in addresses and tool calls, `title` in the app, `about` what it's for, `accent` the
    colour it has when none is picked.
    """

    key: str
    title: str
    about: str
    accent: str


PAGE_STYLES = (
    PageStyle("ember", "Ember", "A dark header over warm paper, for most pages", "#a85a26"),
    PageStyle("newspaper", "Newspaper", "A big serif headline and a narrow column, to be read from top to bottom", "#c01f2e"),
    PageStyle("compact", "Compact", "Small type with everything close together, for a team that knows the subject", "#0a7480"),
    PageStyle("big-screen", "Big screen", "Huge type on full colour, for showing in a meeting", "#2346e0"),
    PageStyle("print", "Print", "Black on white with everything a click would show written out, for paper or PDF", "#000000"),
)
DEFAULT_STYLE = PAGE_STYLES[0].key
STYLE_KEYS = tuple(style.key for style in PAGE_STYLES)
STYLES_GUIDE = "; ".join(f"{style.key} ({style.about[0].lower()}{style.about[1:]})" for style in PAGE_STYLES)
_COLOUR = re.compile(r"^#?([0-9a-fA-F]{6})$")
_NOT_LETTERS = re.compile(r"[^a-z]+")


@dataclass(frozen=True)
class PageDesign:
    """
    What a page is drawn in: a style's key and the accent picked over it ('#0a7480'; '' for the style's own).
    """

    style: str = DEFAULT_STYLE
    accent: str = ""

    def marks(self) -> str:
        """
        The attributes for the page's <html>, '' for the look every page starts with.
        """
        style = f' data-aa-style="{self.style}"' if self.style != DEFAULT_STYLE else ""
        accent = f' data-aa-accent style="--aa-accent-picked:{self.accent}"' if self.accent else ""
        return style + accent


def style_named(name: str) -> str:
    """
    A style's key from how someone wrote it ('Big screen', 'BIG_SCREEN'), '' when there's none like that.
    """
    wanted = _NOT_LETTERS.sub("-", name.strip().lower()).strip("-")
    return wanted if wanted in STYLE_KEYS else ""


def design_of(style: str, accent: str = "") -> PageDesign:
    """
    A PageDesign from an address's text; what it doesn't know is left out, so only a style's key and six hex digits
    ever reach the page's markup.
    """
    colour = _COLOUR.match(accent.strip())
    return PageDesign(style_named(style) or DEFAULT_STYLE, f"#{colour[1].lower()}" if colour else "")
