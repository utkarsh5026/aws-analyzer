/**
 * Uploading files to S3 and copying them inside it (server/s3_uploads.py, s3_copies.py), which the server only does
 * when it was started with --allow-uploads: the path check, the plans, and a file's bytes on their way, whole or in
 * pieces. A piece that fails for a passing reason (the connection, a busy proxy) is sent again, a little later each
 * time.
 */

import { api, apiDelete, tokenHeaders } from "./client";
import type { Preflight } from "./preflight";

export interface PathStep {
  name: string;
  uri: string;
  exists: boolean | null;
}

/** What's at a typed path. */
export interface Destination {
  uri: string;
  bucket: string;
  prefix: string;
  state: "exists" | "new" | "no_bucket" | "unreadable" | "nowhere";
  steps: PathStep[];
  folders: number;
  files: number;
  more: boolean;
  is_file: boolean;
  meant: string;
  suggestions: string[];
  why: string;
}

export interface PlannedFile {
  path: string;
  key: string;
  size: number;
  state: "new" | "taken" | "same" | "bad";
  free_key: string;
  there_size: number | null;
  there_modified: string | null;
  there_etag: string;
  why: string;
  source: string;
  storage_class: string;
}

export interface Trigger {
  target: string;
  name: string;
  prefix: string;
  suffix: string;
  on_whole: boolean;
  on_parts: boolean;
}

/** What sending some files somewhere would do. */
export interface ArrivalPlan {
  bucket: string;
  prefix: string;
  files: PlannedFile[];
  folders_there: string[];
  versioning: string;
  triggers: Trigger[];
  errors: Record<string, string>;
  storage_price: number;
  put_price: number;
  parts_over: number;
  /** Whether the role may do all of it. */
  access: Preflight | null;
}

/** One file of a copy, exactly as the page showed it. */
export interface CopyFile {
  source: string;
  key: string;
  size: number;
  storage_class: string;
  replace: boolean;
}

export interface OpenedUpload {
  id: string;
  piece_bytes: number;
  pieces: number;
}

/** The server's refusal, with its HTTP status (0: it couldn't be reached). */
export class Refused extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function checkDestination(path: string): Promise<Destination> {
  return api<Destination>(`api/s3/destination?${new URLSearchParams({ path })}`);
}

export function planUpload(destination: string, files: { path: string; size: number }[]): Promise<ArrivalPlan> {
  return api<ArrivalPlan>("api/s3/upload-plan", { destination, files });
}

export function planCopy(destination: string, uris: string[]): Promise<ArrivalPlan> {
  return api<ArrivalPlan>("api/s3/copy-plan", { destination, uris });
}

const TRIES = 5;
const FIRST_WAIT_MS = 1000;
const PASSING = new Set([0, 408, 429, 500, 502, 503, 504]);
const TOO_BIG = 413;

async function refusalOf(response: Response): Promise<Refused> {
  const words = await response
    .json()
    .then((answer: { message?: string }) => answer.message ?? "")
    .catch(() => "");
  if (response.status === TOO_BIG && !words) {
    return new Refused(
      "Something between this page and the server (the notebook's proxy) refused a piece this big.",
      413,
    );
  }
  return new Refused(words || `The server answered ${response.status}.`, response.status);
}

async function postOnce<T>(path: string, body: Blob | null, signal: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { method: "POST", headers: tokenHeaders(), body, signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Refused("Lost the connection to the server.", 0);
  }
  if (!response.ok) throw await refusalOf(response);
  return (await response.json()) as T;
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    const wake = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", wake, { once: true });
  });
}

async function post<T>(path: string, body: Blob | null, signal: AbortSignal): Promise<T> {
  for (let tried = 1; ; tried += 1) {
    try {
      return await postOnce<T>(path, body, signal);
    } catch (error) {
      const isPassing = error instanceof Refused && PASSING.has(error.status);
      if (!isPassing || tried >= TRIES || signal.aborted) throw error;
      await wait(FIRST_WAIT_MS * 2 ** (tried - 1), signal);
      signal.throwIfAborted();
    }
  }
}

export interface Target {
  bucket: string;
  key: string;
  replace: boolean;
}

/** Sends a small file in one request. */
export function sendWhole(target: Target, body: Blob, signal: AbortSignal): Promise<unknown> {
  const query = new URLSearchParams({ bucket: target.bucket, key: target.key });
  if (target.replace) query.set("replace", "true");
  return post(`api/s3/upload?${query}`, body, signal);
}

/** Opens a big file's upload, to be sent in pieces. */
export function openUpload(target: Target, size: number): Promise<OpenedUpload> {
  return api<OpenedUpload>("api/s3/uploads", { ...target, size });
}

export function sendPiece(upload: string, number: number, body: Blob, signal: AbortSignal): Promise<unknown> {
  return post(`api/s3/uploads/${encodeURIComponent(upload)}/${number}`, body, signal);
}

export function finishUpload(upload: string, signal: AbortSignal): Promise<unknown> {
  return postOnce(`api/s3/uploads/${encodeURIComponent(upload)}/finish`, null, signal);
}

/** Gives an upload up: S3 throws its pieces away. */
export function dropUpload(upload: string): Promise<unknown> {
  return apiDelete(`api/s3/uploads/${encodeURIComponent(upload)}`).catch(() => undefined);
}
