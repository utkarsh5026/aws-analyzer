/** The last places files were sent to, kept in this browser. */

import { withRecent } from "../../../lib/arrivals";

const RECENT_KEY = "aa-s3-recent";

export function recentPlaces(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((each): each is string => typeof each === "string") : [];
  } catch {
    return [];
  }
}

export function rememberPlace(uri: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(withRecent(recentPlaces(), uri)));
  } catch {
    return;
  }
}
