/**
 * What the page shows, for the agent to be asked about: the bar's Ask button opens the drawer beside a page that has
 * one, and the Agent page from any other.
 */

import { type PageFocus, pageFocus } from "../../lib/askFocus";
import { catalog, currentRoute } from "../../state";

/** Whether the address names a service the catalog has, once the server knows which region to read. */
export function isServicePage(): boolean {
  if (!catalog.value?.region) return false;
  const key = currentRoute().service;
  return Boolean(key) && catalog.value.services.some((service) => service.key === key);
}

/** The thing the Ask drawer is offered beside (a function, a bucket, a folder, ...); null on any other page. */
export function shownFocus(): PageFocus | null {
  return isServicePage() ? pageFocus(currentRoute()) : null;
}
