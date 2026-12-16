/**
 * A listing or search the server runs on many threads (POST /api/s3/listing, /api/s3/search) as a job of its own:
 * started, followed as its events come, and stopped (the job too) when the page moves on.
 */

import { api, apiDelete } from "../../api/client";
import { type Following, followJobEvents, type Handlers } from "../../api/events";
import type { JobSummary, NoteEvent } from "../../api/types";

export interface Running {
  /** Stops following it and asks the server to stop it. */
  stop: () => void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Starts the job at `path` with `body` and hands its events to `handlers`; `onProblem` hears, in words, a job that
 * couldn't start, a note it said, or a connection lost before it ended; `onDone` when it ended, however it ended.
 */
export function runFanOut(
  path: string,
  body: object,
  handlers: Handlers,
  onProblem: (text: string) => void,
  onDone: () => void,
): Running {
  let following: Following | null = null;
  let job = "";
  let isOver = false;
  const end = () => {
    if (isOver) return;
    isOver = true;
    onDone();
  };
  api<JobSummary>(path, body)
    .then((summary) => {
      if (isOver) {
        apiDelete(`api/jobs/${encodeURIComponent(summary.id)}`).catch(() => undefined);
        return;
      }
      job = summary.id;
      following = followJobEvents(
        job,
        {
          ...handlers,
          note: (data) => onProblem((data as NoteEvent).text),
          done: end,
        },
        () => {
          if (isOver) return;
          onProblem("Lost the connection to the server while it listed.");
          end();
        },
      );
    })
    .catch((error) => {
      if (isOver) return;
      onProblem(messageOf(error));
      end();
    });
  return {
    stop: () => {
      if (isOver) return;
      isOver = true;
      following?.close();
      if (job) apiDelete(`api/jobs/${encodeURIComponent(job)}`).catch(() => undefined);
    },
  };
}
