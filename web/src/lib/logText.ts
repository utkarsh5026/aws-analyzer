/**
 * A log line's text cut into parts to draw: the words searched for, marked, and the IDs worth following (a request's
 * UUID, an X-Ray trace, a long hex ID), so they can be told apart from what's said around them.
 */

export interface TextPart {
  text: string;
  isMarked: boolean;
  isId: boolean;
}

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const XRAY_TRACE = "1-[0-9a-f]{8}-[0-9a-f]{24}";
/** Long, and with a letter and a digit, so a date, a size or a plain word isn't taken for one. */
const LONG_HEX = "(?=[a-f]*[0-9])(?=[0-9]*[a-f])[0-9a-f]{12,64}";
const ID = new RegExp(`(?<![\\w-])(${UUID}|${XRAY_TRACE}|${LONG_HEX})(?![\\w-])`, "gi");

interface Piece {
  text: string;
  isFound: boolean;
}

/** Text cut at each match of a pattern whose one group is the whole match. */
function piecesOf(text: string, pattern: RegExp): Piece[] {
  return text.split(pattern).map((piece, index) => ({ text: piece, isFound: index % 2 === 1 }));
}

function wordsPattern(words: string[]): RegExp | null {
  const wanted = words.filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return wanted.length ? new RegExp(`(${wanted.join("|")})`, "gi") : null;
}

/** A line's text cut where the words searched for (in any case) and its IDs begin and end; an ID can be part marked. */
export function lineParts(text: string, words: string[] = []): TextPart[] {
  const pattern = wordsPattern(words);
  const marked = pattern ? piecesOf(text, pattern) : [{ text, isFound: false }];
  const byId = piecesOf(text, ID);
  const parts: TextPart[] = [];
  let left = byId.shift();
  for (const piece of marked) {
    let rest = piece.text;
    while (rest && left) {
      const cut = rest.slice(0, left.text.length);
      if (cut) parts.push({ text: cut, isMarked: piece.isFound, isId: left.isFound });
      rest = rest.slice(cut.length);
      left = cut.length < left.text.length ? { ...left, text: left.text.slice(cut.length) } : byId.shift();
    }
  }
  return parts;
}
