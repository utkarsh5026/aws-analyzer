/**
 * A folder as the browser lists it: its first page at once, then the rest in the background, listed by the server on
 * many threads at once (POST /api/s3/listing) and sent as it comes, up to LIST_LIMIT entries so the search, the
 * counts and the sort cover the whole folder. Moving to another folder stops the listing; "List more" carries on past
 * the limit from the ranges the listing left, and a name looked up in S3 is added to what's listed.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { BrowsedEntry, Crumb, EntriesEvent, FolderPage, KeyRange, ListedEvent, LookedUp } from "../../api/types";
import { mergeEntries } from "../../lib/folder";
import { type Running, runFanOut } from "./fanOut";
import { rememberFiles } from "./seenFiles";

export const LIST_LIMIT = 50_000;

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

function folderAddress(uri: string, deep: boolean): string {
  const query = new URLSearchParams({ uri });
  if (deep) query.set("deep", "true");
  return `api/s3/folder?${query}`;
}

/**
 * Where the rest of a folder is listed from: after its first page, or the ranges an earlier listing left; neither
 * lists it all again (after a listing that failed part way, since its ranges end in no order), each key kept once.
 */
interface Rest {
  after?: string;
  ranges?: KeyRange[];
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
    after: "",
  };
}

export function useFolder(uri: string, deep: boolean, refreshed: number): Folder {
  const [listing, setListing] = useState<Listing | null>(null);
  const run = useRef(0);
  const left = useRef<KeyRange[]>([]);
  const lister = useRef<Running | null>(null);

  const stopListing = () => {
    lister.current?.stop();
    lister.current = null;
  };

  const listRest = (mine: number, rest: Rest, most: number) => {
    stopListing();
    left.current = [];
    lister.current = runFanOut(
      "api/s3/listing",
      { uri, deep, most, ...rest },
      {
        entries: (data) => {
          if (run.current !== mine) return;
          const more = (data as EntriesEvent).entries;
          setListing((now) => now && { ...now, entries: mergeEntries(now.entries, more) });
        },
        listed: (data) => {
          if (run.current !== mine) return;
          const listed = data as ListedEvent;
          left.current = listed.remaining;
          setListing((now) => now && { ...now, more: !listed.complete, stopped: !listed.complete });
        },
      },
      (text) => {
        if (run.current !== mine) return;
        setListing((now) => now && { ...now, stopped: true, failure: text });
      },
      () => {
        if (run.current !== mine) return;
        setListing((now) => now && { ...now, listing: false });
      },
    );
  };

  useEffect(() => {
    const mine = run.current + 1;
    run.current = mine;
    left.current = [];
    setListing(null);
    api<FolderPage>(folderAddress(uri, deep))
      .then((page) => {
        if (run.current !== mine) return;
        setListing(listingOf(page));
        if (page.more) listRest(mine, { after: page.after }, LIST_LIMIT - page.entries.length);
      })
      .catch((error) => {
        if (run.current !== mine) return;
        setListing({ ...listingOf(emptyPage(uri, deep)), failure: messageOf(error) });
      });
    return () => {
      run.current += 1;
      stopListing();
    };
  }, [uri, deep, refreshed]);

  useEffect(() => {
    if (listing && !listing.listing) rememberFiles(listing.entries);
  }, [listing]);

  const listMore = () => {
    if (!listing) return;
    const rest = left.current.length ? { ranges: left.current } : {};
    setListing((now) => now && { ...now, listing: true, stopped: false, failure: "" });
    listRest(run.current, rest, LIST_LIMIT);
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
