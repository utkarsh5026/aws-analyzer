/**
 * A GET of the server's API, kept for the session by its address: the second look at the same thing reads nothing,
 * and `readAgain` asks afresh. A null address reads nothing (a part of the page with nothing to show yet).
 */

import { useEffect, useState } from "preact/hooks";
import { api } from "../api/client";

const kept = new Map<string, unknown>();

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

/** What the address answers, the error in words if it fails, and whether it's being read. */
export function useRead<T>(address: string | null): Read<T> {
  const [data, setData] = useState<T | null>(address ? ((kept.get(address) as T | undefined) ?? null) : null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

  const read = async (again: boolean) => {
    if (!address) return;
    if (!again && kept.has(address)) {
      setData(kept.get(address) as T);
      setError("");
      return;
    }
    setReading(true);
    setError("");
    try {
      const answer = await api<T>(address);
      kept.set(address, answer);
      setData(answer);
    } catch (problem) {
      setData(null);
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setReading(false);
    }
  };

  useEffect(() => {
    setData(address ? ((kept.get(address) as T | undefined) ?? null) : null);
    read(false);
  }, [address]);

  return { data, error, reading, readAgain: () => read(true) };
}
