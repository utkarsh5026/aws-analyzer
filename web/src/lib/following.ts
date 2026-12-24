/**
 * Following a log without losing lines, none of it asking AWS: where a stream that stopped (the connection dropped,
 * Live was stopped, its minutes ran out) goes on from, and what came while the list was paused.
 */

/** How far before the last read a stream goes on, for lines CloudWatch made readable late. */
export const RESUME_OVERLAP_MS = 120_000;
const MS_PER_SECOND = 1000;

/**
 * The stream's address, from just before its last read (`readAt`, '' when it hasn't read yet): `reachBackSeconds`
 * earlier still, for a run that was going then to come whole.
 */
export function resumeAddress(address: string, readAt: string, reachBackSeconds = 0): string {
  const at = Date.parse(readAt);
  if (Number.isNaN(at)) return address;
  const since = new Date(at - RESUME_OVERLAP_MS - reachBackSeconds * MS_PER_SECOND).toISOString();
  return `${address}${address.includes("?") ? "&" : "?"}${new URLSearchParams({ since }).toString()}`;
}

/** The items that came since the list was paused: those whose key isn't among the held ones. */
export function cameSince<T>(held: T[], items: T[], keyOf: (item: T) => string): T[] {
  const keys = new Set(held.map(keyOf));
  return items.filter((item) => !keys.has(keyOf(item)));
}

function counted(count: number, noun: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? noun : `${noun}s`}`;
}

/** What the button that ends a pause says: 'Show 37 new lines, 2 with errors', or 'Go on' when nothing came. */
export function waitingWords(count: number, errors: number, noun: string): string {
  if (!count) return "Go on";
  const failing = errors ? `, ${errors.toLocaleString("en-US")} with errors` : "";
  return `Show ${counted(count, `new ${noun}`)}${failing}`;
}

/** What a stream couldn't send, in a sentence: '' when it sent everything. */
export function leftOutWords(cut: number, skipped: boolean, noun: string): string {
  const parts = [
    cut ? `${counted(cut, `more ${noun}`)} came than fit here.` : "",
    skipped ? "Lines came faster than they could be read, so some are missing: Read again has the newest." : "",
  ];
  return parts.filter(Boolean).join(" ");
}
