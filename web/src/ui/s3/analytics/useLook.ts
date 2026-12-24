/**
 * A look's read as a job on the server (POST api/s3/space or api/s3/looks/<look>), followed as it goes and stopped by the
 * reader. Reads belong to the page, not to the tab that asked: the looks that draw the same listing share it, one that's
 * left goes on for a moment in case another picks it up, and what was read is kept for the page's life, so coming back
 * reads nothing until it's asked to.
 */

import { useEffect, useState } from "preact/hooks";
import { api, apiDelete } from "../../../api/client";
import { type Following, followJobEvents } from "../../../api/events";
import type { LookPage, LookProgress } from "../../../api/s3looks";
import type { SpacePage } from "../../../api/s3space";
import type { JobSummary, NoteEvent } from "../../../api/types";

const LOST = "Lost the connection to the server while it read.";
const LEFT_FOR_MS = 600;
const NOTHING_YET: LookProgress = { files: 0, size: 0 };

interface Asked {
  address: string;
  /** The kind of event that carries the page. */
  event: string;
  body: Record<string, unknown>;
}

interface ReadState<Page> {
  page: Page | null;
  error: string;
  isReading: boolean;
  isStopping: boolean;
  progress: LookProgress;
}

export interface LookRead<Page> extends ReadState<Page> {
  /** Reads it afresh, with anything given added to what's asked. */
  start: (more?: Record<string, unknown>) => void;
  stop: () => void;
}

function stopOnServer(job: string): void {
  apiDelete(`api/jobs/${encodeURIComponent(job)}`).catch(() => undefined);
}

class Reader<Page> {
  state: ReadState<Page> = { page: null, error: "", isReading: false, isStopping: false, progress: NOTHING_YET };
  readonly watchers = new Set<() => void>();
  private job = "";
  private following: Following | null = null;
  private turn = 0;

  constructor(private readonly asked: Asked) {}

  private set(change: Partial<ReadState<Page>>): void {
    this.state = { ...this.state, ...change };
    for (const tell of this.watchers) tell();
  }

  async start(more: Record<string, unknown> = {}): Promise<void> {
    if (this.state.isReading) return;
    this.turn += 1;
    const turn = this.turn;
    this.set({ error: "", isReading: true, isStopping: false, progress: NOTHING_YET });
    try {
      const { id } = await api<JobSummary>(this.asked.address, { ...this.asked.body, ...more });
      if (turn === this.turn) this.follow(id);
      else stopOnServer(id);
    } catch (problem) {
      if (turn === this.turn) this.fail(problem instanceof Error ? problem.message : String(problem));
    }
  }

  private follow(id: string): void {
    this.job = id;
    this.following = followJobEvents(
      id,
      {
        progress: (data) => this.set({ progress: data as LookProgress }),
        [this.asked.event]: (data) => this.set({ page: data as Page }),
        note: (data) => {
          const note = data as NoteEvent;
          if (note.level === "warn") this.set({ error: note.text });
        },
        done: () => this.end(),
      },
      () => this.fail(LOST),
    );
  }

  private fail(error: string): void {
    this.set({ error });
    this.end();
  }

  private end(): void {
    this.job = "";
    this.set({ isReading: false, isStopping: false });
  }

  stop(): void {
    if (!this.job) return;
    this.set({ isStopping: true });
    stopOnServer(this.job);
  }

  watch(tell: () => void): () => void {
    this.watchers.add(tell);
    return () => {
      this.watchers.delete(tell);
      setTimeout(() => this.dropIfLeft(), LEFT_FOR_MS);
    };
  }

  private dropIfLeft(): void {
    if (this.watchers.size || !this.state.isReading) return;
    this.turn += 1;
    this.following?.close();
    if (this.job) stopOnServer(this.job);
    this.end();
  }
}

const readers = new Map<string, Reader<unknown>>();

function readerOf<Page>(asked: Asked): Reader<Page> {
  const key = JSON.stringify(asked);
  const found = readers.get(key) ?? new Reader<unknown>(asked);
  readers.set(key, found);
  return found as Reader<Page>;
}

function useReader<Page>(asked: Asked, startsItself: boolean): LookRead<Page> {
  const reader = readerOf<Page>(asked);
  const [, redraw] = useState(0);
  useEffect(() => {
    const leave = reader.watch(() => redraw((count) => count + 1));
    if (startsItself && !reader.state.page && !reader.state.error) reader.start();
    return leave;
  }, [reader, startsItself]);
  return { ...reader.state, start: (more) => void reader.start(more), stop: () => reader.stop() };
}

/** The listing of everything below `uri`, which the space, the field of files and the lifecycle rule are drawn from. */
export function useSpace(uri: string): LookRead<SpacePage> {
  return useReader<SpacePage>({ address: "api/s3/space", event: "space", body: { uri } }, true);
}

/** One look at `uri` with its options; `startsItself` false waits for start(), for a look that reads files' contents. */
export function useLook<Body>(
  look: string,
  uri: string,
  options: Record<string, string> = {},
  startsItself = true,
): LookRead<LookPage<Body>> {
  return useReader<LookPage<Body>>(
    { address: `api/s3/looks/${look}`, event: look, body: { uri, options } },
    startsItself,
  );
}
