/**
 * What the find box (Ctrl F) says beside the words typed: which match is shown and of how many, that there are none,
 * or that a pattern can't be read.
 */

/** Matches counted before the box says "2000+": enough for any file, and quick on each letter typed. */
export const MOST_MATCHES = 2000;

export interface Match {
  from: number;
  to: number;
}

/** What's searched for, as the box holds it. */
export interface Finding {
  words: string;
  isPattern: boolean;
  /** Whether the words can be searched for: a pattern that's still being typed may not be. */
  isReadable: boolean;
}

/** The place in `matches` (from 1) of the one selected; 0 when what's selected is none of them. */
export function matchAt(matches: Match[], selected: Match): number {
  return matches.findIndex((match) => match.from === selected.from && match.to === selected.to) + 1;
}

/** The match to show while the words are typed: the first from where the reader was, else the file's first. */
export function firstFrom(matches: Match[], position: number): Match | null {
  return matches.find((match) => match.from >= position) ?? matches[0] ?? null;
}

/** "3 of 12", "12 matches", "No matches", "Not a valid pattern", or '' before anything's typed. */
export function countWords(finding: Finding, matches: Match[], at: number): string {
  if (!finding.words) return "";
  if (!finding.isReadable) return finding.isPattern ? "Not a valid pattern" : "";
  if (!matches.length) return "No matches";
  const total = matches.length < MOST_MATCHES ? `${matches.length}` : `${MOST_MATCHES}+`;
  if (at) return `${at} of ${total}`;
  return matches.length === 1 ? "1 match" : `${total} matches`;
}
