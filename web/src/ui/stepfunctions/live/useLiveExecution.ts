/** One execution followed from the server (GET /api/live/stepfunctions/execution) until nothing more is coming. */

import { useEffect, useState } from "preact/hooks";
import { type Following, followLive } from "../../../api/events";
import type { LiveExecution } from "../../../api/stepfunctions";
import type { NoteEvent } from "../../../api/types";

export interface LiveRead {
  sample: LiveExecution | null;
  /** When the sample came, by performance.now(). */
  cameAt: number;
  /** Why the last read failed, '' when it didn't. */
  note: string;
  /** Why the stream ended before the execution did, '' while it goes on. */
  ended: string;
}

const NOTHING: LiveRead = { sample: null, cameAt: 0, note: "", ended: "" };

/** The execution at `address` as it stands; a new `round` follows it afresh. */
export function useLiveExecution(address: string | null, round: number): LiveRead {
  const [read, setRead] = useState<LiveRead>(NOTHING);
  useEffect(() => {
    setRead((now) => (round ? { ...now, note: "", ended: "" } : NOTHING));
    if (!address) return;
    let stream: Following | null = null;
    stream = followLive(
      address,
      {
        sample: (data) => {
          const sample = data as LiveExecution;
          setRead({ sample, cameAt: performance.now(), note: "", ended: "" });
          if (sample.settled) stream?.close();
        },
        note: (data) => setRead((now) => ({ ...now, note: (data as NoteEvent).text })),
        done: (data) => setRead((now) => ({ ...now, ended: (data as { reason: string }).reason })),
      },
      () => setRead((now) => ({ ...now, ended: "Lost the connection to the server." })),
    );
    return () => stream?.close();
  }, [address, round]);
  return read;
}
