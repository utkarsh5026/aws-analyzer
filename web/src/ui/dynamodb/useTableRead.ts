/**
 * One read of many items of a table (POST /api/dynamodb/reads): started, followed as its items are read, and stopped by
 * the reader, which still gives what it found so far, or by leaving the part of the page that asked for it.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { api, apiDelete } from "../../api/client";
import type { ReadAsked, ReadFound } from "../../api/dynamodb";
import { type Following, followJobEvents } from "../../api/events";
import type { JobSummary, NoteEvent } from "../../api/types";

const LOST = "Lost the connection to the server while it read.";

export interface TableRead {
  found: ReadFound | null;
  error: string;
  isReading: boolean;
  isStopping: boolean;
  /** How many items were read so far. */
  read: number;
  start: (asked: ReadAsked) => void;
  stop: () => void;
}

function stopOnServer(job: string): void {
  apiDelete(`api/jobs/${encodeURIComponent(job)}`).catch(() => undefined);
}

export function useTableRead(): TableRead {
  const [found, setFound] = useState<ReadFound | null>(null);
  const [error, setError] = useState("");
  const [isReading, setReading] = useState(false);
  const [isStopping, setStopping] = useState(false);
  const [read, setRead] = useState(0);
  const job = useRef("");
  const following = useRef<Following | null>(null);
  const isGone = useRef(false);

  const end = () => {
    job.current = "";
    setReading(false);
    setStopping(false);
  };
  const follow = (id: string) => {
    job.current = id;
    let isStopped = false;
    following.current = followJobEvents(
      id,
      {
        progress: (data) => setRead((data as { count: number }).count),
        found: (data) => {
          setFound(data as ReadFound);
          isStopped = (data as ReadFound).is_stopped;
        },
        note: (data) => {
          const note = data as NoteEvent;
          if (note.level === "warn" && !isStopped) setError(note.text);
        },
        done: end,
      },
      () => {
        setError(LOST);
        end();
      },
    );
  };
  const start = async (asked: ReadAsked) => {
    if (isReading) return;
    setFound(null);
    setError("");
    setRead(0);
    setReading(true);
    try {
      const { id } = await api<JobSummary>("api/dynamodb/reads", asked);
      if (isGone.current) stopOnServer(id);
      else follow(id);
    } catch (problem) {
      if (isGone.current) return;
      setError(problem instanceof Error ? problem.message : String(problem));
      end();
    }
  };
  const stop = () => {
    if (!job.current) return;
    setStopping(true);
    stopOnServer(job.current);
  };

  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
      following.current?.close();
      if (job.current) stopOnServer(job.current);
    };
  }, []);

  return { found, error, isReading, isStopping, read, start, stop };
}
