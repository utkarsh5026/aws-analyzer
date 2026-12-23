/** The lines written while Live runs: followed from the server (GET /api/live/cloudwatch_logs/lines) and merged. */

import { useEffect, useState } from "preact/hooks";
import { followLive } from "../../api/events";
import type { LogsSample, PageLine } from "../../api/logs";
import type { LiveStart, NoteEvent } from "../../api/types";
import { withNewLines } from "../../lib/logsPage";

export interface LiveLines {
  start: LiveStart | null;
  lines: PageLine[];
  /** The labels of the log groups followed. */
  groups: string[];
  /** Lines written that weren't sent, because there were too many at once. */
  cut: number;
  failed: string[];
  note: string;
  ended: string;
  /** When it last read, 0 before the first. */
  readAt: number;
}

const NOT_FOLLOWING: LiveLines = {
  start: null,
  lines: [],
  groups: [],
  cut: 0,
  failed: [],
  note: "",
  ended: "",
  readAt: 0,
};

/** The address's new lines while `round` isn't 0: a new round follows afresh. */
export function useLiveLines(address: string, round: number): LiveLines {
  const [live, setLive] = useState<LiveLines>(NOT_FOLLOWING);
  useEffect(() => {
    setLive(NOT_FOLLOWING);
    if (!round) return;
    const stream = followLive(
      address,
      {
        start: (data) => setLive((now) => ({ ...now, start: data as LiveStart })),
        sample: (data) => {
          const sample = data as LogsSample;
          setLive((now) => ({
            ...now,
            lines: withNewLines(now.lines, sample.lines),
            groups: sample.groups,
            cut: now.cut + sample.cut,
            failed: sample.failed,
            note: "",
            readAt: Date.now(),
          }));
        },
        note: (data) => setLive((now) => ({ ...now, note: (data as NoteEvent).text })),
        done: (data) => setLive((now) => ({ ...now, ended: (data as { reason: string }).reason })),
      },
      () => setLive((now) => ({ ...now, ended: "Lost the connection to the server." })),
    );
    return () => stream.close();
  }, [address, round]);
  return live;
}
