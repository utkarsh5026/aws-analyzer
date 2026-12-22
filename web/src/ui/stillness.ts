/** Whether the reader's system asks for less motion: every animation started from script asks this first. */
export function prefersStillness(): boolean {
  return typeof matchMedia !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches;
}
