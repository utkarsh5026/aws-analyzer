/**
 * A GET of the server's API, kept for the session by its address (lib/readStore.ts): the second look at the same thing
 * reads nothing, and `readAgain` asks afresh. A null address reads nothing (a part of the page with nothing to show
 * yet).
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../api/client";
import { plainAddress, ReadStore } from "../lib/readStore";

const store = new ReadStore();
const shownReads = new Set<(prefix: string) => void>();

/** Drops what was kept of every address that starts with `prefix`, once something there has changed. */
export function forgetReads(prefix: string): void {
  store.forget(prefix);
}

/**
 * Has everything under `prefix` read again from AWS: at once for what's on the page, which stays shown meanwhile, and
 * the next time it's shown for the rest. So the parts of a page never tell of different moments.
 */
export function readAfresh(prefix: string): void {
  store.outdate(prefix);
  for (const tell of [...shownReads]) tell(prefix);
}

export interface Read<T> {
  data: T | null;
  error: string;
  reading: boolean;
  readAgain: () => void;
}

/** What was found at one address, so it's never taken for another's. */
interface Found<T> {
  address: string | null;
  data: T | null;
  error: string;
}

function keptAt<T>(address: string | null): Found<T> {
  return { address, data: address ? store.dataAt<T>(address) : null, error: "" };
}

/**
 * What the address answers, the error in words if it fails, and whether it's being read. An answer that comes back
 * after the address changed is kept for later and not shown: it's another thing's. An address with nothing read yet
 * counts as being read from its first render, before the request is sent, so a page that reads in steps never looks
 * done between two of them and what it disables meanwhile stays disabled. While a thing is read again, and when that
 * fails, what was read before stays.
 */
export function useRead<T>(address: string | null): Read<T> {
  const [found, setFound] = useState<Found<T>>(() => keptAt(address));
  const [reading, setReading] = useState(false);
  const latest = useRef(address);
  latest.current = address;
  const newest = useRef(0);
  const shown = useRef<string | null>(null);

  const read = async () => {
    if (!address) return;
    const sent = store.send(address);
    newest.current = sent.sentAt;
    const show = (error: string) => {
      if (latest.current !== address || newest.current !== sent.sentAt) return;
      setFound({ ...keptAt<T>(address), error });
      setReading(false);
    };
    setReading(true);
    setFound((before) => ({ ...before, error: "" }));
    try {
      store.keep(sent, await api<T>(sent.address));
      show("");
    } catch (problem) {
      show(problem instanceof Error ? problem.message : String(problem));
    }
  };

  useEffect(() => {
    const isDue = address !== null && store.isDue(address, shown.current);
    shown.current = address;
    setFound(keptAt(address));
    setReading(false);
    if (isDue) read();
  }, [address]);

  useEffect(() => {
    if (!address) return;
    const plain = plainAddress(address);
    const tell = (prefix: string) => {
      if (latest.current === address && plain.startsWith(prefix)) read();
    };
    shownReads.add(tell);
    return () => {
      shownReads.delete(tell);
    };
  }, [address]);

  const { data, error } = found.address === address ? found : keptAt<T>(address);
  const isFirstDue = address !== null && data === null && !error && store.dataAt(address) === null;
  const isDueAfresh = address !== null && found.address !== address && store.isDue(address, found.address);
  return { data, error, reading: reading || isFirstDue || isDueAfresh, readAgain: read };
}
