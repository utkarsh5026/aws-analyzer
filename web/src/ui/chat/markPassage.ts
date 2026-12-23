/**
 * Marks a passage in a file drawn on the page (text, a table, a Word file's pages) and scrolls to it, without touching
 * what's drawn: the browser's own highlights (CSS.highlights) colour ranges of it, styled by ::highlight(aa-passage).
 * A browser without them still scrolls to the passage.
 */

import { type Located, locatePassage, type Span } from "../../lib/locate";

const HIGHLIGHT = "aa-passage";
/** Drawn in the box but not the file's words: a table's row numbers, and a Word file's stylesheets. */
const NOT_ITS_WORDS = "style, .aa-pv-index";
/** How far down its box the passage lands: a quarter, so what comes before it shows too. */
const LANDS_AT = 0.25;

interface Piece {
  node: Text;
  start: number;
}

function piecesOf(box: HTMLElement): { text: string; pieces: Piece[] } {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const pieces: Piece[] = [];
  const texts: string[] = [];
  let start = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.parentElement?.closest(NOT_ITS_WORDS)) continue;
    pieces.push({ node, start });
    texts.push(node.data);
    start += node.data.length;
  }
  return { text: texts.join(""), pieces };
}

function pieceAt(pieces: Piece[], place: number): Piece | undefined {
  return pieces.findLast((piece) => piece.start <= place);
}

function rangeOf(pieces: Piece[], [start, end]: Span): Range | null {
  const first = pieceAt(pieces, start);
  const last = pieceAt(pieces, end - 1);
  if (!first || !last) return null;
  const range = document.createRange();
  range.setStart(first.node, start - first.start);
  range.setEnd(last.node, end - last.start);
  return range;
}

function scrollerOf(range: Range): HTMLElement | null {
  let box = range.startContainer.parentElement;
  while (box) {
    const canScroll = box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY);
    if (canScroll) return box;
    box = box.parentElement;
  }
  return null;
}

function scrollTo(range: Range) {
  const scroller = scrollerOf(range);
  if (!scroller) return;
  const above = range.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  scroller.scrollTop += above - scroller.clientHeight * LANDS_AT;
}

export function clearPassage() {
  if ("highlights" in CSS) CSS.highlights.delete(HIGHLIGHT);
}

/** Marks the passage where the box holds it and scrolls to its start; says how much of it was found. */
export function markPassage(box: HTMLElement, passage: string): Located["found"] {
  clearPassage();
  const { text, pieces } = piecesOf(box);
  const { found, spans } = locatePassage(text, passage);
  const ranges = spans.map((span) => rangeOf(pieces, span)).filter((range) => range !== null);
  if (!ranges[0]) return "none";
  if ("highlights" in CSS) CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges));
  scrollTo(ranges[0]);
  return found;
}
