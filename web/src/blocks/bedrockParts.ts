/** The pure side of the Bedrock blocks' components: paths in a JSON tree, links that may open, and bar widths. */

import type { TreeMarks } from "./JsonTree";

const PATH_JOIN = "\u0000";
const SAFE_LINK = /^(https?:|mailto:)/i;
const PERCENT = 100;

/** A path in a JSON value as one key: ['retrievalConfiguration', 'n'] -> its own string. */
export function pathKey(path: (string | number)[]): string {
  return path.map(String).join(PATH_JOIN);
}

/** The address when a link may open it (http, https, mailto), else '' and the link stays text. */
export function safeHref(href: string): string {
  return SAFE_LINK.test(href.trim()) ? href.trim() : "";
}

/** A JSON block's marks and notes, by path, for its tree. */
export function treeMarks(
  marks: { path: (string | number)[]; why: string }[],
  notes: { path: (string | number)[]; note: string }[],
): TreeMarks {
  return {
    marks: new Map(marks.map((mark) => [pathKey(mark.path), mark.why])),
    notes: new Map(notes.map((note) => [pathKey(note.path), note.note])),
  };
}

/** A share (0 to 1, or null) as a CSS width, kept inside 0% to 100%. */
export function shareWidth(share: number | null): string {
  const kept = Math.max(0, Math.min(1, share ?? 0));
  return `${(kept * PERCENT).toFixed(1)}%`;
}

/** A score as the reports show it: 0.8213 -> '0.82', null -> ''. */
export function scoreText(score: number | null, digits = 2): string {
  return score === null ? "" : score.toFixed(digits);
}
