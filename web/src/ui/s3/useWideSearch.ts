/**
 * A search past the folder on screen: every key below a folder (or in the whole bucket) read by the server on many
 * threads (POST /api/s3/search), only the names that match sent back, as they're found. It starts SEARCH_PAUSE_MS
 * after the typing stops, and a new text, scope or folder stops the one before. A search for folders by what they hold
 * runs here too, for the folder on screen as well: its folders come together at the end, once every file is counted.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import type { BrowsedEntry, EntriesEvent, SearchedEvent } from "../../api/types";
import { isFolderSearch, isSearching, mergeEntries } from "../../lib/folder";
import { type Running, runFanOut } from "./fanOut";

export const SEARCH_PAUSE_MS = 350;

export interface WideSearch {
  /** The folder searched below: 's3://bucket/' for the whole bucket. */
  root: string;
  text: string;
  /** It looks for folders by what they hold, so nothing is found until it's all read. */
  isAboutFolders: boolean;
  entries: BrowsedEntry[];
  /** Still reading. */
  searching: boolean;
  /** Keys read so far. */
  scanned: number;
  /** How it ended, once it has. */
  searched: SearchedEvent | null;
  /** Why it stopped short or couldn't run, in words. */
  problem: string;
}

interface ScanningEvent {
  scanned: number;
  found: number;
}

function started(root: string, text: string): WideSearch {
  return {
    ...{ root, text, entries: [], searching: true, scanned: 0, searched: null, problem: "" },
    isAboutFolders: isFolderSearch(text),
  };
}

/**
 * The search below `root` for `text`, while `root` is set (empty: no search); `stop` ends it where it is, keeping
 * what it found. With `oneLevel`, a search for folders looks only at the ones right in `root`, each counted whole.
 */
export function useWideSearch(
  root: string,
  text: string,
  oneLevel: boolean,
): { search: WideSearch | null; stop: () => void } {
  const [search, setSearch] = useState<WideSearch | null>(null);
  const running = useRef<Running | null>(null);
  const run = useRef(0);

  const stop = () => {
    running.current?.stop();
    running.current = null;
    setSearch((now) => now && { ...now, searching: false });
  };

  useEffect(() => {
    const mine = run.current + 1;
    run.current = mine;
    running.current?.stop();
    running.current = null;
    const wanted = text.trim();
    if (!root || !isSearching(wanted)) {
      setSearch(null);
      return;
    }
    setSearch(started(root, wanted));
    const isMine = () => run.current === mine;
    const timer = setTimeout(() => {
      running.current = runFanOut(
        "api/s3/search",
        { uri: root, text: wanted, one_level: oneLevel },
        {
          found: (data) => {
            if (!isMine()) return;
            const more = (data as EntriesEvent).entries;
            setSearch((now) => now && { ...now, entries: mergeEntries(now.entries, more) });
          },
          scanning: (data) => {
            if (isMine()) setSearch((now) => now && { ...now, scanned: (data as ScanningEvent).scanned });
          },
          searched: (data) => {
            if (!isMine()) return;
            const searched = data as SearchedEvent;
            setSearch((now) => now && { ...now, scanned: searched.scanned, searched });
          },
        },
        (problem) => {
          if (isMine()) setSearch((now) => now && { ...now, problem });
        },
        () => {
          if (isMine()) setSearch((now) => now && { ...now, searching: false });
        },
      );
    }, SEARCH_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      running.current?.stop();
      running.current = null;
    };
  }, [root, text, oneLevel]);

  return { search, stop };
}
