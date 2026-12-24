/**
 * A folder's space read as a job (POST /api/s3/space): started when it's first asked for, followed as its files are
 * counted, and stopped by the reader, which still gives what it had counted, or by leaving the folder. What was read is
 * kept for the page's life, so coming back to a folder, or to this look, reads nothing again until it's asked to.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { api, apiDelete } from "../../../api/client";
import { type Following, followJobEvents } from "../../../api/events";
import type { SpaceAsked, SpacePage, SpaceProgress } from "../../../api/s3space";
import type { JobSummary, NoteEvent } from "../../../api/types";

const LOST = "Lost the connection to the server while it read.";
const NOTHING_YET: SpaceProgress = { files: 0, size: 0 };
const kept = new Map<string, SpacePage>();

export interface SpaceRead {
  space: SpacePage | null;
  error: string;
  isReading: boolean;
  isStopping: boolean;
  progress: SpaceProgress;
  /** Reads it afresh: up to the server's own limit, or every file with `isWhole`. */
  start: (isWhole: boolean) => void;
  stop: () => void;
}

function stopOnServer(job: string): void {
  apiDelete(`api/jobs/${encodeURIComponent(job)}`).catch(() => undefined);
}

/** The space of `uri`; a component that shows another folder is given another key, so each has a read of its own. */
export function useSpace(uri: string): SpaceRead {
  const [space, setSpace] = useState<SpacePage | null>(kept.get(uri) ?? null);
  const [error, setError] = useState("");
  const [isReading, setReading] = useState(!kept.has(uri));
  const [isStopping, setStopping] = useState(false);
  const [progress, setProgress] = useState(NOTHING_YET);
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
    following.current = followJobEvents(
      id,
      {
        progress: (data) => setProgress(data as SpaceProgress),
        space: (data) => {
          kept.set(uri, data as SpacePage);
          setSpace(data as SpacePage);
        },
        note: (data) => {
          const note = data as NoteEvent;
          if (note.level === "warn") setError(note.text);
        },
        done: end,
      },
      () => {
        setError(LOST);
        end();
      },
    );
  };
  const start = async (isWhole: boolean) => {
    if (job.current) return;
    setError("");
    setProgress(NOTHING_YET);
    setReading(true);
    const asked: SpaceAsked = isWhole ? { uri, limit: null } : { uri };
    try {
      const { id } = await api<JobSummary>("api/s3/space", asked);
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
    if (!kept.has(uri)) start(false);
    return () => {
      isGone.current = true;
      following.current?.close();
      if (job.current) stopOnServer(job.current);
    };
  }, []);

  return { space, error, isReading, isStopping, progress, start, stop };
}
