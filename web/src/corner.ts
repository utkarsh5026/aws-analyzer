/**
 * How long good news stays in the corner (ui/Notices.tsx): its time, and then for as long as the reader is on the
 * notices, so that one never goes from under their hand.
 */

const ASK_AGAIN_MS = 1500;

/** Whether the pointer or the keyboard is on the notices. */
function isReaderThere(): boolean {
  return document.querySelector(".aa-notices")?.matches(":hover, :focus-within") ?? false;
}

/** Runs `dismiss` in a while, or once the reader is off the notices. */
export function dismissLater(dismiss: () => void, ms: number) {
  setTimeout(() => (isReaderThere() ? dismissLater(dismiss, ASK_AGAIN_MS) : dismiss()), ms);
}
