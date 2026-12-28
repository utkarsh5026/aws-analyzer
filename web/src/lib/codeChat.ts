/**
 * Where the code editor's chat is and how it looks, the pure side: beside the code, as a tab of the editor or written
 * into the code, how wide the side panel is and how big its text is. Kept in the browser as one piece of JSON.
 */

export type ChatPlace = "side" | "tab" | "code";
export type TextSize = "small" | "medium" | "large";

export interface ChatLook {
  place: ChatPlace;
  size: TextSize;
  /** How wide the side panel was dragged, null for its default. */
  width: number | null;
  /** Whether the tab has the whole editor, not half of it beside the code. */
  isWhole: boolean;
}

export const CHAT_PLACES: { place: ChatPlace; label: string }[] = [
  { place: "side", label: "Side panel" },
  { place: "tab", label: "Editor tab" },
  { place: "code", label: "In the code" },
];
export const FIRST_LOOK: ChatLook = { place: "side", size: "small", width: null, isWhole: false };
export const DEFAULT_WIDTH = 372;
const NARROWEST = 300;
const WIDEST_SHARE = 0.6;
const SIZES: TextSize[] = ["small", "medium", "large"];
/** The text's size in pixels, beside or in the code and as a tab, where there's room to read. */
const SIZE_PX: Record<TextSize, { near: number; tab: number }> = {
  small: { near: 13.5, tab: 14.5 },
  medium: { near: 14.5, tab: 15.5 },
  large: { near: 16, tab: 17 },
};

export function textPx({ place, size }: Pick<ChatLook, "place" | "size">): number {
  return SIZE_PX[size][place === "tab" ? "tab" : "near"];
}

/** The next size round: small, medium, large, small. */
export function nextSize(size: TextSize): TextSize {
  return SIZES[(SIZES.indexOf(size) + 1) % SIZES.length] ?? "small";
}

/** A width the panel can have: never too narrow to read, never most of the window. */
export function clampChatWidth(width: number, windowWidth: number): number {
  const widest = Math.max(NARROWEST, windowWidth * WIDEST_SHARE);
  return Math.round(Math.min(widest, Math.max(NARROWEST, width)));
}

/** The look read back from the browser's storage, each part its first value when it isn't one. */
export function chatLookFrom(text: string | null): ChatLook {
  let kept: Partial<Record<keyof ChatLook, unknown>> = {};
  try {
    kept = JSON.parse(text ?? "{}") ?? {};
  } catch {
    return FIRST_LOOK;
  }
  const width = typeof kept.width === "number" && kept.width > 0 ? Math.round(kept.width) : null;
  return {
    place: CHAT_PLACES.find(({ place }) => place === kept.place)?.place ?? FIRST_LOOK.place,
    size: SIZES.find((size) => size === kept.size) ?? FIRST_LOOK.size,
    width,
    isWhole: kept.isWhole === true,
  };
}
