/** A knowledge base's files, kept for the session by the page: the Files tab's read. */

import { useEffect, useState } from "preact/hooks";
import { api } from "../../api/client";
import { type FilesPage, filesAddress } from "../../api/kb";

const kept = new Map<string, FilesPage>();
const REFRESH = "?refresh=true";

/** Drops the files kept of knowledge base `name`, once a sync has changed them. */
export function forgetFiles(name: string): void {
  kept.delete(filesAddress(name));
}

/** A knowledge base's files, kept for the session; `readAgain` asks the server to read them afresh. */
export function useFiles(name: string) {
  const address = filesAddress(name);
  const [page, setPage] = useState<FilesPage | null>(kept.get(address) ?? null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

  const read = async (again: boolean) => {
    if (!again && kept.has(address)) return;
    setReading(true);
    setError("");
    try {
      const answer = await api<FilesPage>(again ? `${address}${REFRESH}` : address);
      kept.set(address, answer);
      setPage(answer);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setReading(false);
    }
  };

  useEffect(() => {
    read(false);
  }, [address]);

  return { page, error, reading, readAgain: () => read(true) };
}
