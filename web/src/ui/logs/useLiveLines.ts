/** The lines written while Live runs: followed from the server (GET /api/live/cloudwatch_logs/lines) and merged. */

import { useEffect, useRef, useState } from "preact/hooks";
import { followLive } from "../../api/events";
import type { LogsSample, PageLine } from "../../api/logs";
import type { LiveStart, NoteEvent } from "../../api/types";
import { resumeAddress } from "../../lib/following";
import { withNewLines } from "../../lib/logsPage";

export interface LiveLines {
  start: LiveStart | null;
  lines: PageLine[];
  /** The labels of the log groups followed. */
  groups: string[];
  /** Lines written that weren't sent, because there were too many at once. */
  cut: number;
  /** Whether lines came faster than they could be read. */
  skipped: boolean;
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
  skipped: false,
  failed: [],
  note: "",
  ended: "",
  readAt: 0,
};

/**
 * The address's new lines while `round` isn't 0. They stay when it stops, and a new round, or a connection that
 * dropped, goes on from the last read (the first one from `listedAt`, when the lines already listed were read);
 * another address starts empty.
 */
export function useLiveLines(address: string, round: number, listedAt = ""): LiveLines {
  const [live, setLive] = useState<LiveLines>(NOT_FOLLOWING);
  const lastRead = useRef("");
  const listed = useRef(listedAt);
  listed.current = listedAt;
  useEffect(() => {
    lastRead.current = "";
    setLive(NOT_FOLLOWING);
  }, [address]);
  useEffect(() => {
    if (!round) return;
    setLive((now) => ({ ...now, note: "", ended: "" }));
    const stream = followLive(
      () => resumeAddress(address, lastRead.current || listed.current),
      {
        start: (data) => setLive((now) => ({ ...now, start: data as LiveStart })),
        sample: (data) => {
          const sample = data as LogsSample;
          lastRead.current = sample.read_at;
          setLive((now) => ({
            ...now,
            lines: withNewLines(now.lines, sample.lines),
            groups: sample.groups,
            cut: now.cut + sample.cut,
            skipped: now.skipped || sample.skipped,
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
