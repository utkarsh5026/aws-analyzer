/**
 * The uploads and copies under way, kept apart from the page that started them so they carry on while you look
 * elsewhere in the app. An upload sends a few files at a time, a big one in pieces: Pause holds the next pieces, Stop
 * ends it and has S3 throw away the pieces of files that weren't whole; files already up stay. A copy is a job on the
 * server, whose events say how far it is.
 */

import { signal } from "@preact/signals";
import {
  type CopyFile,
  dropUpload,
  finishUpload,
  openUpload,
  Refused,
  sendPiece,
  sendWhole,
  type Target,
} from "../../../api/s3arrivals";
import type { Kind } from "../../../lib/arrivals";
import { expectNews, keepUpload } from "../../../notifications";
import { type Running, runFanOut } from "../fanOut";

const FILES_AT_ONCE = 4;
const PIECES_AT_ONCE = 3;
const DRAW_EVERY_MS = 150;
const DENIED = 403;
const TAKEN = 409;

/** Where a file's bytes come from: one on this computer, or one inside an archive, unpacked as it's sent. */
export type Source = Blob | (() => AsyncGenerator<Uint8Array<ArrayBuffer>>);

export interface UploadItem extends Target {
  size: number;
  source: Source;
}

export type ItemState = "waiting" | "sending" | "done" | "failed" | "left";

export interface TransferItem {
  key: string;
  size: number;
  sent: number;
  state: ItemState;
  why: string;
}

export type TransferState = "running" | "paused" | "done" | "stopped";

export interface Transfer {
  id: number;
  kind: Kind;
  bucket: string;
  /** The folder they go to, as an s3:// address. */
  destination: string;
  items: TransferItem[];
  bytes: number;
  sent: number;
  /** How many files are in S3. */
  landed: number;
  state: TransferState;
  /** Why it stopped on its own, when it did. */
  problem: string;
  /** Seconds it has been sending, pauses left out. */
  seconds: number;
  pause: () => void;
  resume: () => void;
  stop: () => void;
}

export const transfers = signal<readonly Transfer[]>([]);
/** The last folder files landed in, and a number that grows each time, so the list of that folder is read again. */
export const landedIn = signal({ uri: "", at: 0 });

let nextId = 1;

/** The transfer's counts as they change, drawn at most every DRAW_EVERY_MS. */
class Drawn {
  transfer: Transfer;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private since = performance.now();

  constructor(transfer: Transfer) {
    this.transfer = transfer;
    transfers.value = [...transfers.value, transfer];
  }

  change(change: Partial<Transfer>) {
    this.count();
    this.transfer = { ...this.transfer, ...change };
    this.draw();
  }

  item(index: number, change: Partial<TransferItem>) {
    const item = this.transfer.items[index];
    if (!item) return;
    const sent = (change.sent ?? item.sent) - item.sent;
    Object.assign(item, change);
    this.transfer.sent += sent;
    if (change.state === "done") this.transfer.landed += 1;
    this.timer ??= setTimeout(() => {
      this.count();
      this.draw();
    }, DRAW_EVERY_MS);
  }

  private count() {
    const now = performance.now();
    if (this.transfer.state === "running") this.transfer.seconds += (now - this.since) / 1000;
    this.since = now;
  }

  private draw() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.transfer = { ...this.transfer };
    transfers.value = transfers.value.map((each) => (each.id === this.transfer.id ? this.transfer : each));
  }
}

function warnBeforeLeaving(event: BeforeUnloadEvent) {
  event.preventDefault();
}

function isUnderWay(transfer: Transfer): boolean {
  return transfer.state === "running" || transfer.state === "paused";
}

function guardLeaving() {
  const isBusy = transfers.value.some(isUnderWay);
  if (isBusy) window.addEventListener("beforeunload", warnBeforeLeaving);
  else window.removeEventListener("beforeunload", warnBeforeLeaving);
}

/** Tells the notification centre an upload is over, unless it was stopped here; a copy's job tells it itself. */
function tellCenter({ kind, state, problem, items, destination, landed }: Transfer) {
  if (kind === "copy") return expectNews();
  if (state === "stopped" && !problem) return;
  const why = problem || (items.find((item) => item.why)?.why ?? "");
  const missing = items.length - landed;
  keepUpload({ upload: crypto.randomUUID(), folder: destination, landed, missing, why });
}

function end(drawn: Drawn, state: TransferState, problem = "") {
  for (const item of drawn.transfer.items)
    if (item.state === "waiting" || item.state === "sending") item.state = "left";
  drawn.change({ state, problem });
  guardLeaving();
  tellCenter(drawn.transfer);
  if (drawn.transfer.landed) landedIn.value = { uri: drawn.transfer.destination, at: landedIn.value.at + 1 };
}

/** Lets work through while it isn't paused. */
class Gate {
  private opened: Promise<void> = Promise.resolve();
  private open: () => void = () => undefined;

  shut() {
    this.opened = new Promise((resolve) => {
      this.open = resolve;
    });
  }

  release() {
    this.open();
  }

  pass(): Promise<void> {
    return this.opened;
  }
}

function joined(parts: Uint8Array<ArrayBuffer>[], size: number): Blob {
  const blob = new Blob(parts);
  if (blob.size !== size) throw new Error("It unpacked to another size than the archive said.");
  return blob;
}

/** A file in pieces of `most` bytes, each made when it's asked for. */
async function* piecesOf(item: UploadItem, most: number): AsyncGenerator<Blob> {
  if (item.source instanceof Blob) {
    for (let at = 0; at < item.size; at += most) yield item.source.slice(at, Math.min(at + most, item.size));
    if (!item.size) yield new Blob([]);
    return;
  }
  let held: Uint8Array<ArrayBuffer>[] = [];
  let room = most;
  let left = item.size;
  for await (const chunk of item.source()) {
    let rest = chunk;
    while (rest.length >= room) {
      held.push(rest.slice(0, room));
      rest = rest.slice(room);
      yield joined(held, most);
      left -= most;
      held = [];
      room = most;
    }
    if (rest.length) held.push(rest);
    room -= rest.length;
  }
  if (left || !item.size) yield joined(held, left);
}

/** A piece's bytes, read now so a file changed since it was picked says so instead of failing as a lost connection. */
async function readNow(piece: Blob): Promise<Blob> {
  try {
    return new Blob([await piece.arrayBuffer()]);
  } catch {
    throw new Error("It changed or moved on this computer since you picked it. Pick it again.");
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface Sending {
  item: UploadItem;
  signal: AbortSignal;
  gate: Gate;
  onSent: (bytes: number) => void;
}

async function sendSmall({ item, signal: aborted, gate, onSent }: Sending, most: number) {
  for await (const piece of piecesOf(item, most)) {
    await gate.pass();
    aborted.throwIfAborted();
    await sendWhole(item, await readNow(piece), aborted);
    onSent(piece.size);
  }
}

async function sendBig({ item, signal: aborted, gate, onSent }: Sending) {
  const upload = await openUpload(item, item.size);
  const onItsWay = new Set<Promise<void>>();
  let failure: unknown = null;
  let number = 0;
  try {
    for await (const piece of piecesOf(item, upload.piece_bytes)) {
      await gate.pass();
      if (failure) throw failure;
      aborted.throwIfAborted();
      number += 1;
      const sent = sendPiece(upload.id, number, await readNow(piece), aborted).then(
        () => onSent(piece.size),
        (error) => {
          failure ??= error;
        },
      );
      const tracked = sent.finally(() => onItsWay.delete(tracked));
      onItsWay.add(tracked);
      if (onItsWay.size >= PIECES_AT_ONCE) await Promise.race(onItsWay);
    }
    await Promise.all(onItsWay);
    if (failure) throw failure;
    await finishUpload(upload.id, aborted);
  } catch (error) {
    await Promise.allSettled(onItsWay);
    void dropUpload(upload.id);
    throw error;
  }
}

function newTransfer(kind: Kind, bucket: string, destination: string, items: TransferItem[]): Transfer {
  const nothing = () => undefined;
  return {
    id: nextId++,
    kind,
    bucket,
    destination,
    items,
    bytes: items.reduce((total, item) => total + item.size, 0),
    sent: 0,
    landed: 0,
    state: "running",
    problem: "",
    seconds: 0,
    pause: nothing,
    resume: nothing,
    stop: nothing,
  };
}

function waiting(key: string, size: number): TransferItem {
  return { key, size, sent: 0, state: "waiting", why: "" };
}

/** Starts uploading: small files first, so most are there early. `partsOver` is the size past which one goes in pieces. */
export function startUpload(bucket: string, destination: string, uploads: UploadItem[], partsOver: number) {
  const queue = [...uploads].sort((a, b) => a.size - b.size);
  const drawn = new Drawn(
    newTransfer(
      "upload",
      bucket,
      destination,
      queue.map((item) => waiting(item.key, item.size)),
    ),
  );
  const abort = new AbortController();
  const gate = new Gate();
  let next = 0;
  let problem = "";

  const sendOne = async (index: number, item: UploadItem) => {
    let sent = 0;
    const onSent = (bytes: number) => {
      sent += bytes;
      drawn.item(index, { sent });
    };
    drawn.item(index, { state: "sending" });
    try {
      const sending = { item, signal: abort.signal, gate, onSent };
      await (item.size > partsOver ? sendBig(sending) : sendSmall(sending, partsOver));
      drawn.item(index, { state: "done", sent: item.size });
    } catch (error) {
      if (abort.signal.aborted) return;
      const status = error instanceof Refused ? error.status : 0;
      const why =
        status === TAKEN ? "Someone added a file with this name meanwhile: it was left alone." : messageOf(error);
      drawn.item(index, { state: "failed", why });
      if (status !== DENIED) return;
      problem = why;
      abort.abort();
    }
  };
  const work = async () => {
    while (next < queue.length && !abort.signal.aborted) {
      const index = next++;
      const item = queue[index];
      await gate.pass();
      if (item && !abort.signal.aborted) await sendOne(index, item);
    }
  };

  drawn.change({
    pause: () => {
      gate.shut();
      drawn.change({ state: "paused" });
    },
    resume: () => {
      drawn.change({ state: "running" });
      gate.release();
    },
    stop: () => {
      abort.abort();
      gate.release();
    },
  });
  guardLeaving();
  void Promise.all(Array.from({ length: FILES_AT_ONCE }, work)).then(() =>
    end(drawn, abort.signal.aborted ? "stopped" : "done", problem),
  );
}

interface CopiedEvent {
  files: number;
  bytes: number;
}

/** Starts copying inside S3: the server does it, and says how far it is. */
export function startCopy(bucket: string, destination: string, files: CopyFile[]) {
  const drawn = new Drawn(
    newTransfer(
      "copy",
      bucket,
      destination,
      files.map((file) => waiting(file.key, file.size)),
    ),
  );
  const places = new Map(files.map((file, index) => [file.key, index]));
  let problem = "";
  let isStopped = false;
  let isWhole = false;
  let running: Running | null = null;

  const finish = () => {
    if (isWhole) for (const item of drawn.transfer.items) if (item.state === "waiting") item.state = "done";
    end(drawn, isStopped || !isWhole ? "stopped" : "done", problem);
  };
  const handlers = {
    copied: (data: unknown) => {
      const said = data as CopiedEvent;
      drawn.change({ sent: said.bytes, landed: said.files });
    },
    failed: (data: unknown) => {
      const said = data as { key: string; why: string };
      drawn.item(places.get(said.key) ?? -1, { state: "failed", why: said.why });
      problem ||= drawn.transfer.items.length === 1 ? "" : said.why;
    },
    finished: (data: unknown) => {
      const said = data as CopiedEvent & { left: number };
      isWhole = said.left === 0;
      drawn.change({ sent: said.bytes, landed: said.files });
    },
  };
  const onProblem = (text: string) => {
    if (!isStopped) problem = text;
  };
  setTimeout(expectNews, DRAW_EVERY_MS);
  running = runFanOut("api/s3/copy", { bucket, files }, handlers, onProblem, finish);
  drawn.change({
    stop: () => {
      isStopped = true;
      running?.stop();
      finish();
    },
  });
  guardLeaving();
}

/** Takes a finished transfer off the tray. */
export function forget(id: number) {
  transfers.value = transfers.value.filter((transfer) => transfer.id !== id || isUnderWay(transfer));
}
