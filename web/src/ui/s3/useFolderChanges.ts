/**
 * What changed in a folder since the last visit to it in this browser: once the folder is listed whole, a look at it
 * (each file's size and when it changed) is kept in localStorage and compared with the visit before's
 * (lib/folderLook.ts). A folder listed only in part is never compared, so a cut listing can't look like files gone.
 */

import { useEffect, useState } from "preact/hooks";
import { type Changes, type KeptLooks, lookOf, recordLook } from "../../lib/folderLook";
import type { Listing } from "./useFolder";

const browserStore: KeptLooks = {
  read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write(key, text) {
    try {
      localStorage.setItem(key, text);
    } catch {
      return;
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      return;
    }
  },
};

function isListedWhole(listing: Listing | null): listing is Listing {
  return Boolean(listing?.uri) && !listing?.listing && !listing?.stopped && !listing?.error && !listing?.failure;
}

/** The changes since the last visit: undefined until the folder is listed whole, null on a first visit. */
export function useFolderChanges(listing: Listing | null): Changes | null | undefined {
  const [changes, setChanges] = useState<Changes | null | undefined>(undefined);
  const isWhole = isListedWhole(listing);
  const place = listing ? `${listing.uri}${listing.deep ? "#below" : ""}` : "";

  useEffect(() => {
    setChanges(undefined);
    if (!isWhole || !listing) return;
    setChanges(recordLook(browserStore, place, lookOf(listing.entries, Date.now())));
  }, [place, isWhole]);

  return changes;
}
