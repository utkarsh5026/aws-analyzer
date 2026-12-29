/**
 * What of a long text to show in a table's cell: its start, or the part round what's searched for when that's further in.
 */

const BEFORE_MATCH = 24;

/** Whitespace, line breaks included, as single spaces, so a text of many lines reads on one. */
function onOneLine(text: string): string {
  return text.replace(/\s+/g, " ");
}

/** At most `most` characters of a text, on one line; `words` is in lowercase, '' for none. */
export function excerptOf(text: string, most: number, words: string): string {
  const found = words ? text.toLowerCase().indexOf(words) : -1;
  const isFurtherIn = found + words.length > most;
  const start = isFurtherIn ? Math.max(0, found - BEFORE_MATCH) : 0;
  const shown = onOneLine(text.slice(start, start + most));
  return `${start ? "…" : ""}${shown}${start + most < text.length ? "…" : ""}`;
}
