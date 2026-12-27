/**
 * How the agent's pages look, the pure side: the styles the Design menu offers (agent/page_styles.py holds the same
 * keys, titles and accents), and which one a page is drawn in. What someone picks for a page wins, then the style the
 * agent chose for it, then the last one picked for any page, which new pages start with.
 */

import type { AgentPageInfo } from "../api/agent";

export interface PageDesign {
  style: string;
  /** '#0a7480', or '' for the style's own colour. */
  accent: string;
}

export interface PageStyle {
  key: string;
  title: string;
  about: string;
  accent: string;
}

/** What was picked: the last design, and each page's own with the version it was picked at. */
export interface PickedDesigns {
  last: PageDesign;
  pages: Record<string, PageDesign & { version: number }>;
}

export const PAGE_STYLES: PageStyle[] = [
  { key: "ember", title: "Ember", about: "A dark header over warm paper, for most pages.", accent: "#a85a26" },
  {
    key: "newspaper",
    title: "Newspaper",
    about: "A big headline and a narrow column, for reading through.",
    accent: "#c01f2e",
  },
  {
    key: "compact",
    title: "Compact",
    about: "Small type, close together, for a team that knows the subject.",
    accent: "#0a7480",
  },
  {
    key: "big-screen",
    title: "Big screen",
    about: "Huge type on full colour, for showing in a meeting.",
    accent: "#2346e0",
  },
  {
    key: "print",
    title: "Print",
    about: "Black on white with everything written out, for paper or PDF.",
    accent: "#000000",
  },
];
export const ACCENTS = [
  { colour: "#a85a26", title: "Terracotta" },
  { colour: "#c01f2e", title: "Red" },
  { colour: "#8a2f7b", title: "Plum" },
  { colour: "#2346e0", title: "Blue" },
  { colour: "#0a7480", title: "Teal" },
  { colour: "#2f7d3b", title: "Green" },
];
export const FIRST_DESIGN: PageDesign = { style: "ember", accent: "" };
const BLACK_ONLY = "print";
const KEPT_PAGES = 60;
const COLOUR = /^#[0-9a-f]{6}$/;

/** Print is black ink, whatever colour was picked. */
export function takesAccent(design: PageDesign): boolean {
  return design.style !== BLACK_ONLY;
}

/** A page the agent wrote as HTML of its own has only the look it was given. */
export function canRestyle(page: AgentPageInfo): boolean {
  return page.parts.length > 0;
}

export function styleOf(design: PageDesign): PageStyle {
  return PAGE_STYLES.find((style) => style.key === design.style) ?? (PAGE_STYLES[0] as PageStyle);
}

/** The design a page is drawn in; a style the agent chose for a later version than the one picked at wins again. */
export function designFor(page: AgentPageInfo, picked: PickedDesigns): PageDesign {
  const own = picked.pages[page.series];
  if (own && own.version >= page.styled) return { style: own.style, accent: own.accent };
  if (page.style) return { style: page.style, accent: "" };
  return picked.last;
}

export function withDesign(picked: PickedDesigns, page: AgentPageInfo, design: PageDesign): PickedDesigns {
  const others = Object.entries(picked.pages).filter(([series]) => series !== page.series);
  const kept = others.slice(-(KEPT_PAGES - 1));
  return { last: design, pages: Object.fromEntries([...kept, [page.series, { ...design, version: page.version }]]) };
}

function designFrom(value: unknown): PageDesign | null {
  const { style, accent } = (value ?? {}) as Partial<PageDesign>;
  if (!PAGE_STYLES.some((each) => each.key === style)) return null;
  return { style: style as string, accent: typeof accent === "string" && COLOUR.test(accent) ? accent : "" };
}

/** What the browser kept, whatever it holds by now. */
export function designsFrom(text: string | null): PickedDesigns {
  let read: { last?: unknown; pages?: Record<string, { version?: unknown }> } | null = null;
  try {
    read = JSON.parse(text ?? "null");
  } catch {
    read = null;
  }
  const pages: PickedDesigns["pages"] = {};
  for (const [series, value] of Object.entries(read?.pages ?? {})) {
    const design = designFrom(value);
    if (design && typeof value?.version === "number") pages[series] = { ...design, version: value.version };
  }
  return { last: designFrom(read?.last) ?? FIRST_DESIGN, pages };
}
