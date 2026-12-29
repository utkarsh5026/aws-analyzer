/**
 * How the code editor looks, the pure side: its colour theme (lib/editorTheme.ts), how big its code is, whether
 * its side is open and how wide, whether the map of the file shows and whether JSON is laid out. Kept in the browser as one piece of JSON.
 */

import { editorTheme, PAGE_THEME_KEY } from "./editorTheme";

export interface CodeLook {
  theme: string;
  /** The code's size in pixels. */
  size: number;
  isSideOpen: boolean;
  /** How wide the side was dragged, null for its default. */
  sideWidth: number | null;
  /** Whether the whole file is drawn in small beside the code, which is slow for a long one. */
  hasMap: boolean;
  /** Whether JSON files are laid out to be read. */
  isFormatted: boolean;
}

export const SMALLEST_CODE = 10;
export const BIGGEST_CODE = 24;
export const DEFAULT_SIDE_WIDTH = 280;
const NARROWEST_SIDE = 180;
const WIDEST_SHARE = 0.5;

export const FIRST_CODE_LOOK: CodeLook = {
  theme: PAGE_THEME_KEY,
  size: 13,
  isSideOpen: true,
  sideWidth: null,
  hasMap: false,
  isFormatted: false,
};

/** A size the code can have. */
export function clampCodeSize(size: number): number {
  return Math.min(BIGGEST_CODE, Math.max(SMALLEST_CODE, Math.round(size)));
}

/** A width the side can have: room for a file's name, never most of the window. */
export function clampSideWidth(width: number, windowWidth: number): number {
  const widest = Math.max(NARROWEST_SIDE, windowWidth * WIDEST_SHARE);
  return Math.round(Math.min(widest, Math.max(NARROWEST_SIDE, width)));
}

/** The look read back from the browser's storage, each part its first value when it isn't one. */
export function codeLookFrom(text: string | null): CodeLook {
  let kept: Partial<Record<keyof CodeLook, unknown>> = {};
  try {
    kept = JSON.parse(text ?? "{}") ?? {};
  } catch {
    return FIRST_CODE_LOOK;
  }
  return {
    theme: typeof kept.theme === "string" ? editorTheme(kept.theme).key : FIRST_CODE_LOOK.theme,
    size: typeof kept.size === "number" ? clampCodeSize(kept.size) : FIRST_CODE_LOOK.size,
    isSideOpen: kept.isSideOpen !== false,
    sideWidth: typeof kept.sideWidth === "number" && kept.sideWidth > 0 ? Math.round(kept.sideWidth) : null,
    hasMap: kept.hasMap === true,
    isFormatted: kept.isFormatted === true,
  };
}
