/**
 * How text types itself out: the running call above a report and the search boxes' placeholders. Pure: how long each
 * character waits, and the frames of a placeholder that types a phrase, holds it, then takes it back.
 */

/** However long the call, typing it takes about this long. */
export const TYPING_MS = 600;
const SLOWEST_CHARACTER_MS = 32;
const FASTEST_CHARACTER_MS = 8;

/** The wait before each character of a text this long, so the whole text types in about TYPING_MS. */
export function characterDelay(length: number): number {
  if (length <= 0) return SLOWEST_CHARACTER_MS;
  return Math.min(SLOWEST_CHARACTER_MS, Math.max(FASTEST_CHARACTER_MS, Math.round(TYPING_MS / length)));
}

/** How many characters to add each step, so a text longer than TYPING_MS / FASTEST_CHARACTER_MS still keeps time. */
export function charactersPerStep(length: number): number {
  return Math.max(1, Math.ceil((length * FASTEST_CHARACTER_MS) / TYPING_MS));
}

/** A placeholder's step: the text it shows and how long until the next one. */
export interface PlaceholderFrame {
  text: string;
  waitMs: number;
}

export const PLACEHOLDER_TYPE_MS = 45;
export const PLACEHOLDER_ERASE_MS = 18;
export const PLACEHOLDER_HOLD_MS = 2200;

/** The frames of one phrase: typed a character at a time from where the one before left off, held, then taken back
 * to where the next one differs. */
export function placeholderFrames(previous: string, phrase: string, next: string): PlaceholderFrame[] {
  const frames: PlaceholderFrame[] = [];
  for (let count = sharedStart(previous, phrase); count <= phrase.length; count += 1) {
    frames.push({ text: phrase.slice(0, count), waitMs: PLACEHOLDER_TYPE_MS });
  }
  frames[frames.length - 1] = { text: phrase, waitMs: PLACEHOLDER_HOLD_MS };
  for (let count = phrase.length - 1; count > sharedStart(phrase, next); count -= 1) {
    frames.push({ text: phrase.slice(0, count), waitMs: PLACEHOLDER_ERASE_MS });
  }
  return frames;
}

/** How many characters two phrases start with alike: the part a placeholder keeps between them. */
export function sharedStart(first: string, second: string): number {
  let count = 0;
  while (count < first.length && count < second.length && first[count] === second[count]) count += 1;
  return count;
}
