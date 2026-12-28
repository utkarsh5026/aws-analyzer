/**
 * Notices from the browser itself, for when the page isn't on screen: asked for the first time someone wants to be
 * told something, shown only while the page is hidden. A browser without them, or one that was told no, has the
 * page's own notices.
 */

function canNotify(): boolean {
  return "Notification" in window && window.isSecureContext;
}

/** Whether the browser would ask about notices: it has them, and wasn't answered yet. */
export function canAskToNotify(): boolean {
  return canNotify() && Notification.permission === "default";
}

/** Asks whether the browser may show notices, once: a browser that was answered isn't asked again. */
export function askToNotify() {
  if (canAskToNotify()) void Notification.requestPermission();
}

/**
 * Shows a notice on the desktop while the page is hidden; a click comes back to the page at `address`. Pages of the same
 * server share `tag`, so several tabs show it once.
 */
export function notifyDesktop(tag: string, title: string, body: string, address: string) {
  if (!canNotify() || Notification.permission !== "granted" || document.visibilityState === "visible") return;
  const icon = document.querySelector<HTMLLinkElement>("link[rel~='icon']")?.href;
  const notice = new Notification(title, { body, tag, ...(icon ? { icon } : {}) });
  notice.onclick = () => {
    window.focus();
    location.hash = address;
    notice.close();
  };
}
