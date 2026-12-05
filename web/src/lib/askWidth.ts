/**
 * How wide the Ask drawer is: the default (CSS's clamp on the window's width) until someone drags its edge, then the
 * width they dragged it to, kept between the narrowest that still reads and a width that leaves the page beside it
 * room to show.
 */

/** The narrowest the drawer goes: its questions and answers still read in a column this wide. */
export const NARROWEST = 320;
/** What the services' side and the page beside the drawer keep at least, however wide the drawer is dragged. */
export const PAGE_KEPT = 760;
/** How far one press of an arrow key on the edge moves it. */
export const KEY_STEP = 24;

/** A width kept within what the window allows: never under NARROWEST, never leaving the page under PAGE_KEPT. */
export function clampAskWidth(width: number, windowWidth: number): number {
  const widest = Math.max(NARROWEST, windowWidth - PAGE_KEPT);
  return Math.round(Math.min(widest, Math.max(NARROWEST, width)));
}

/** The width when the drawer's left edge is at `pointerX` and its right edge at `rightEdge`. */
export function widthAt(pointerX: number, rightEdge: number, windowWidth: number): number {
  return clampAskWidth(rightEdge - pointerX, windowWidth);
}

/** A width read back from the browser's storage: null when none was kept, or it isn't a width. */
export function askWidthFrom(text: string | null): number | null {
  const width = Number(text);
  if (!text || !Number.isFinite(width) || width <= 0) return null;
  return Math.round(width);
}
