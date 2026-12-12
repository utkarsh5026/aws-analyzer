/**
 * The machine as the page shows it: what GET /api/sagemaker_env/machine read once (the verdict, the disk, the cost,
 * the last ten minutes), then the live stream's samples on top while it isn't paused, each new point added to the
 * chart's history. Reading again asks the server afresh (its disk and AWS reads too).
 */

import { useEffect, useState } from "preact/hooks";
import { followLive } from "../../api/events";
import type { MachineNow, MachinePage, MachinePoint, MachineSample } from "../../api/sagemaker";
import { MACHINE_STREAM, SAGEMAKER, withPoint } from "../../lib/thisMachine";
import { useRead } from "../useRead";

export interface LiveMachine {
  page: MachinePage | null;
  now: MachineNow | null;
  history: MachinePoint[];
  readAt: string;
  error: string;
  reading: boolean;
  isPaused: boolean;
  ended: string;
  setPaused: (isPaused: boolean) => void;
  readAgain: () => void;
}

interface Watched {
  now: MachineNow | null;
  history: MachinePoint[];
  readAt: string;
}

const NOTHING_YET: Watched = { now: null, history: [], readAt: "" };

function useStream(page: MachinePage | null, isFollowing: boolean, onEnded: (reason: string) => void): Watched {
  const [watched, setWatched] = useState<Watched>(NOTHING_YET);
  useEffect(() => {
    if (!page) return;
    setWatched({ now: page.now, history: page.history, readAt: page.now.read_at });
  }, [page]);
  useEffect(() => {
    if (!page || !isFollowing) return;
    const keep = page.history_seconds;
    const stream = followLive(
      MACHINE_STREAM,
      {
        sample: (data) => {
          const sample = data as MachineSample;
          setWatched((before) => ({
            now: sample.now,
            history: withPoint(before.history, sample.point, keep),
            readAt: sample.read_at,
          }));
        },
        done: (data) => onEnded((data as { reason?: string }).reason ?? "The live stream ended."),
      },
      () => onEnded("Lost the connection to the server."),
    );
    return () => stream.close();
  }, [page, isFollowing]);
  return watched;
}

/** The page read once and followed live; `setPaused` stops and starts following. */
export function useMachine(): LiveMachine {
  const [readings, setReadings] = useState(0);
  const [isPaused, setPaused] = useState(false);
  const [ended, setEnded] = useState("");
  const base = `api/${SAGEMAKER}/machine`;
  const read = useRead<MachinePage>(readings ? `${base}?refresh=true&n=${readings}` : base);
  const watched = useStream(read.data, !isPaused && !ended, setEnded);
  return {
    page: read.data,
    now: watched.now ?? read.data?.now ?? null,
    history: watched.history.length ? watched.history : (read.data?.history ?? []),
    readAt: watched.readAt || read.data?.read_at || "",
    error: read.error,
    reading: read.reading,
    isPaused,
    ended,
    setPaused: (paused) => {
      setEnded("");
      setPaused(paused);
    },
    readAgain: () => {
      setEnded("");
      setReadings(readings + 1);
    },
  };
}
