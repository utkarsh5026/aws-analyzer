/** A function's runs while Live follows its new lines (GET /api/live/lambda_functions/lines), merged as they come. */

import { useEffect, useRef, useState } from "preact/hooks";
import { followLive } from "../../api/events";
import type { LinesSample, LiveStart, NoteEvent, RunInfo, RunningNow, RunsPage } from "../../api/types";
import { resumeAddress } from "../../lib/following";
import { liveAddress, mergeRuns } from "../../lib/runs";

export interface LiveRuns {
  start: LiveStart | null;
  runs: RunInfo[];
  running: RunningNow[];
  note: string;
  ended: string;
  readAt: number;
  /** When it last read by the server's clock, in ms. */
  serverTime: number;
  /** Runs with new lines that weren't sent, because there were too many at once. */
  cut: number;
  /** Whether lines came faster than they could be read. */
  skipped: boolean;
}

const NOT_FOLLOWING: LiveRuns = {
  start: null,
  runs: [],
  running: [],
  note: "",
  ended: "",
  readAt: 0,
  serverTime: 0,
  cut: 0,
  skipped: false,
};

/**
 * The function's live lines while `round` isn't 0, as runs merged as they come. They stay when it stops; a new round,
 * or a connection that dropped, goes on from the last read (the first one from when `page` was read), as far back as
 * a run going then may have started.
 */
export function useLiveRuns(name: string, round: number, page: RunsPage | null): LiveRuns {
  const [live, setLive] = useState<LiveRuns>(NOT_FOLLOWING);
  const lastRead = useRef({ at: "", timeout: 0 });
  const listed = useRef(page);
  listed.current = page;
  useEffect(() => {
    lastRead.current = { at: "", timeout: 0 };
    setLive(NOT_FOLLOWING);
  }, [name]);
  useEffect(() => {
    if (!round) return;
    setLive((now) => ({ ...now, note: "", ended: "" }));
    const stream = followLive(
      () => {
        const { at, timeout } = lastRead.current;
        return resumeAddress(
          liveAddress(name),
          at || (listed.current?.until ?? ""),
          at ? timeout : listed.current?.timeout_s,
        );
      },
      {
        start: (data) => setLive((now) => ({ ...now, start: data as LiveStart })),
        sample: (data) => {
          const sample = data as LinesSample;
          lastRead.current = { at: sample.read_at, timeout: sample.timeout };
          setLive((now) => ({
            ...now,
            runs: mergeRuns(now.runs, sample.runs),
            running: sample.running,
            note: "",
            readAt: Date.now(),
            serverTime: Date.parse(sample.read_at),
            cut: now.cut + sample.runs_cut,
            skipped: now.skipped || sample.skipped,
          }));
        },
        note: (data) => setLive((now) => ({ ...now, note: (data as NoteEvent).text })),
        done: (data) => setLive((now) => ({ ...now, ended: (data as { reason: string }).reason })),
      },
      () => setLive((now) => ({ ...now, ended: "Lost the connection to the server." })),
    );
    return () => stream.close();
  }, [name, round]);
  return live;
}
