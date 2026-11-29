/**
 * A folder as the browser lists it: its first page at once, then the rest in the background, a page per request,
 * up to LIST_LIMIT entries so the search, the counts and the sort cover the whole folder. Moving to another folder
 * stops the listing; "List more" carries on past the limit, and a name looked up in S3 is added to what's listed.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { BrowsedEntry, Crumb, FolderPage, LookedUp } from "../../api/types";
import { mergeEntries } from "../../lib/folder";

export const LIST_LIMIT = 10_000;

export interface Listing {
  uri: string;
  deep: boolean;
  crumbs: Crumb[];
  entries: BrowsedEntry[];
  console: string;
  /** S3 has more than what's listed. */
  more: boolean;
  /** Still listing the next page. */
  listing: boolean;
  /** Stopped at the limit: "List more" goes on. */
  stopped: boolean;
  error: string;
  explanation: string;
  /** Why the page couldn't reach the server, when it couldn't. */
  failure: string;
  /** Names looked up in S3, in the order asked. */
  lookedUp: string[];
}

export interface Folder {
  listing: Listing | null;
  /** Lists past the limit, another LIST_LIMIT entries. */
  listMore: () => void;
  /** Asks S3 for the names starting with `text`, adding them to what's listed; how many it found. */
  lookUp: (text: string) => Promise<number>;
}

function folderAddress(uri: string, token: string | null, deep: boolean): string {
  const query = new URLSearchParams({ uri });
  if (token) query.set("token", token);
  if (deep) query.set("deep", "true");
  return `api/s3/folder?${query}`;
}

function listingOf(page: FolderPage): Listing {
  return {
    uri: page.uri,
    deep: page.deep,
    crumbs: page.crumbs,
    entries: page.entries,
    console: page.console,
    more: page.more,
    listing: page.more,
    stopped: false,
    error: page.error,
    explanation: page.explanation,
    failure: "",
    lookedUp: [],
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function emptyPage(uri: string, deep: boolean): FolderPage {
  return {
    uri,
    bucket: "",
    prefix: "",
    deep,
    crumbs: [{ label: "All buckets", uri: "" }],
    entries: [],
    more: false,
    token: null,
    console: "",
    error: "",
    error_code: "",
    explanation: "",
  };
}

export function useFolder(uri: string, deep: boolean, refreshed: number): Folder {
  const [listing, setListing] = useState<Listing | null>(null);
  const run = useRef(0);
  const token = useRef<string | null>(null);

  const listFrom = async (mine: number, limit: number) => {
    let listed = 0;
    while (token.current && listed < limit) {
      const page = await api<FolderPage>(folderAddress(uri, token.current, deep));
      if (run.current !== mine) return;
      token.current = page.more ? page.token : null;
      listed += page.entries.length;
      setListing((now) => now && { ...now, entries: mergeEntries(now.entries, page.entries), more: page.more });
    }
    setListing((now) => now && { ...now, listing: false, stopped: Boolean(token.current) });
  };

  const keepListing = (mine: number, limit: number) => {
    listFrom(mine, limit).catch((error) => {
      if (run.current !== mine) return;
      setListing((now) => now && { ...now, listing: false, stopped: true, failure: messageOf(error) });
    });
  };

  useEffect(() => {
    const mine = run.current + 1;
    run.current = mine;
    token.current = null;
    setListing(null);
    api<FolderPage>(folderAddress(uri, null, deep))
      .then((page) => {
        if (run.current !== mine) return;
        token.current = page.more ? page.token : null;
        setListing(listingOf(page));
        keepListing(mine, LIST_LIMIT - page.entries.length);
      })
      .catch((error) => {
        if (run.current !== mine) return;
        setListing({ ...listingOf(emptyPage(uri, deep)), failure: messageOf(error) });
      });
    return () => {
      run.current += 1;
    };
  }, [uri, deep, refreshed]);

  const listMore = () => {
    if (!token.current) return;
    setListing((now) => now && { ...now, listing: true, stopped: false });
    keepListing(run.current, LIST_LIMIT);
  };

  const lookUp = async (text: string): Promise<number> => {
    const mine = run.current;
    const query = new URLSearchParams({ uri, text });
    const found = await api<LookedUp>(`api/s3/lookup?${query}`);
    if (run.current !== mine) return 0;
    setListing(
      (now) => now && { ...now, entries: mergeEntries(now.entries, found.entries), lookedUp: [...now.lookedUp, text] },
    );
    return found.entries.length;
  };

  return { listing, listMore, lookUp };
}
