/**
 * Where a knowledge base's passage is in the file it was cut from. The parser that cut it may have changed its spaces,
 * line breaks, bullets and markup, so only letters and digits are compared, whatever their case. When the passage
 * isn't there whole, each sentence of it that is counts. Pure, so Vitest checks it.
 */

/** A stretch of a text: where it starts, and where it ends (not included). */
export type Span = [start: number, end: number];

export interface Located {
  /** 'whole' for the passage as one stretch, 'parts' for some of its sentences, 'none' when nothing of it is there. */
  found: "whole" | "parts" | "none";
  spans: Span[];
}

interface Letters {
  text: string;
  /** Where each letter of `text` is in the text it was taken from. */
  places: number[];
}

const WORD = /[\p{L}\p{N}]+/gu;
const SENTENCE_END = /\n+|(?<=[.!?])\s+/;
/** A shorter sentence could be anywhere in a file ("See below."), so finding it says nothing. */
const FEWEST_LETTERS = 24;
const NOWHERE: Located = { found: "none", spans: [] };

function lettersOf(text: string): Letters {
  const words: string[] = [];
  const places: number[] = [];
  for (const match of text.matchAll(WORD)) {
    let at = match.index;
    for (const char of match[0]) {
      const lower = char.toLowerCase();
      words.push(lower);
      for (let unit = 0; unit < lower.length; unit += 1) places.push(at);
      at += char.length;
    }
  }
  return { text: words.join(""), places };
}

function spanOf(file: Letters, at: number, length: number): Span {
  return [file.places[at] ?? 0, (file.places[at + length - 1] ?? 0) + 1];
}

/** Each sentence of the passage the file holds, looked for after the one before it first. */
function sentencesIn(file: Letters, passage: string): Span[] {
  const spans: Span[] = [];
  let after = 0;
  for (const sentence of passage.split(SENTENCE_END)) {
    const wanted = lettersOf(sentence).text;
    if (wanted.length < FEWEST_LETTERS) continue;
    const next = file.text.indexOf(wanted, after);
    const at = next >= 0 ? next : file.text.indexOf(wanted);
    if (at < 0) continue;
    spans.push(spanOf(file, at, wanted.length));
    after = at + wanted.length;
  }
  return spans.sort((one, other) => one[0] - other[0]);
}

/** Where `passage` is in `text`. */
export function locatePassage(text: string, passage: string): Located {
  const wanted = lettersOf(passage).text;
  if (!wanted) return NOWHERE;
  const file = lettersOf(text);
  const at = file.text.indexOf(wanted);
  if (at >= 0) return { found: "whole", spans: [spanOf(file, at, wanted.length)] };
  const spans = sentencesIn(file, passage);
  return spans.length ? { found: "parts", spans } : NOWHERE;
}
