/**
 * A GET of the server's API, kept for the session by its address: the second look at the same thing reads nothing,
 * and `readAgain` asks afresh. A null address reads nothing (a part of the page with nothing to show yet).
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../api/client";

const kept = new Map<string, unknown>();
const underway = new Map<string, Promise<unknown>>();

/** Reads an address and keeps the answer; a second reader of one still being read shares its request. */
function readOnce<T>(address: string): Promise<T> {
  const asked = underway.get(address);
  if (asked) return asked as Promise<T>;
  const reading = api<T>(address)
    .then((data) => {
      kept.set(address, data);
      return data;
    })
    .finally(() => underway.delete(address));
  underway.set(address, reading);
  return reading;
}

/** Drops what was kept of every address that starts with `prefix`, once something there has changed. */
export function forgetReads(prefix: string): void {
  for (const address of [...kept.keys()]) {
    if (address.startsWith(prefix)) kept.delete(address);
  }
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
  const data = address ? ((kept.get(address) as T | undefined) ?? null) : null;
  return { address, data, error: "" };
}

/**
 * What the address answers, the error in words if it fails, and whether it's being read. An answer that comes back
 * after the address changed is kept for later and not shown: it's another thing's. An address with nothing read yet
 * counts as being read from its first render, before the request is sent, so a page that reads in steps never looks
 * done between two of them and what it disables meanwhile stays disabled.
 */
export function useRead<T>(address: string | null): Read<T> {
  const [found, setFound] = useState<Found<T>>(() => keptAt(address));
  const [reading, setReading] = useState(false);
  const latest = useRef(address);
  latest.current = address;

  const show = (answer: Found<T>) => {
    if (latest.current !== answer.address) return;
    setFound(answer);
    setReading(false);
  };

  const read = async (ask: (address: string) => Promise<T>) => {
    if (!address) return;
    setReading(true);
    setFound((before) => ({ ...before, error: "" }));
    try {
      const data = await ask(address);
      kept.set(address, data);
      show({ address, data, error: "" });
    } catch (problem) {
      show({ address, data: null, error: problem instanceof Error ? problem.message : String(problem) });
    }
  };

  useEffect(() => {
    setFound(keptAt(address));
    setReading(false);
    if (address && !kept.has(address)) read(readOnce<T>);
  }, [address]);

  const { data, error } = found.address === address ? found : keptAt<T>(address);
  const isDue = Boolean(address) && data === null && !error && !kept.has(address ?? "");
  return { data, error, reading: reading || isDue, readAgain: () => read(api<T>) };
}

/** What several addresses answer, by address: each read once, side by side, and there once it's in or has failed. */
export function useReads<T>(addresses: string[]): Map<string, { data: T | null; error: string }> {
  const [failed, setFailed] = useState<Map<string, string>>(new Map());
  const [, countAnswer] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    for (const address of addresses) {
      if (kept.has(address)) continue;
      readOnce<T>(address).then(
        () => isCurrent && countAnswer((answers) => answers + 1),
        (problem) => {
          const words = problem instanceof Error ? problem.message : String(problem);
          if (isCurrent) setFailed((before) => new Map(before).set(address, words));
        },
      );
    }
    return () => {
      isCurrent = false;
    };
  }, [addresses.join("\n")]);
  const answers = new Map<string, { data: T | null; error: string }>();
  for (const address of addresses) {
    const error = failed.get(address) ?? "";
    if (kept.has(address)) answers.set(address, { data: kept.get(address) as T, error: "" });
    else if (error) answers.set(address, { data: null, error });
  }
  return answers;
}
