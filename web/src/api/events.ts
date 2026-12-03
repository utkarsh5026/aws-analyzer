/**
 * Following a stream this server pushes (a job's events, a live stream) as Server-Sent Events. An EventSource sends
 * `Accept: text/event-stream` by itself, which is what the notebook's proxy streams, and reconnects by itself after a
 * dropped connection, asking for what it missed (Last-Event-ID). A stream ends with a 'done' message, which closes it
 * here, since a closed connection alone would only make the browser open it again.
 */

import { pollAddress } from "../lib/poll";
import { jobEventsPath, jobSocketPath, socketUrl } from "../lib/socket";
import { pageToken, streamAddress, tokenHeaders } from "./client";

/** What to do with each kind of message, given its data. */
export type Handlers = Record<string, (data: unknown) => void>;

/** A stream being followed, which the page closes when it's done with it. */
export interface Following {
  close: () => void;
}

const END = "done";

function dataOf(event: Event): unknown {
  try {
    return JSON.parse((event as MessageEvent<string>).data);
  } catch {
    return null;
  }
}

/**
 * Follows a stream from this server: each message goes to its kind's handler, 'done' closes it after its handler,
 * and `onLost` hears when the browser gives up on the connection (the server stopped, or the stream was refused).
 */
export function follow(path: string, handlers: Handlers, onLost?: () => void): Following {
  const source = new EventSource(streamAddress(path));
  const kinds = new Set([...Object.keys(handlers), END]);
  for (const kind of kinds) {
    source.addEventListener(kind, (event) => {
      handlers[kind]?.(dataOf(event));
      if (kind === END) source.close();
    });
  }
  source.onerror = () => {
    if (source.readyState === EventSource.CLOSED) onLost?.();
  };
  return { close: () => source.close() };
}

/** How long a live stream's first message may take before the page decides the proxy holds it back and polls. */
export const FIRST_MESSAGE_MS = 6000;
const POLL_RETRIES = 3;
const POLL_RETRY_MS = 3000;
const START = "start";

interface PollMessage {
  number: number;
  kind: string;
  data: unknown;
}

interface PollAnswer {
  start: { minutes: number };
  messages: PollMessage[];
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * Asks for a live stream's messages as JSON, again as soon as each answer comes (the server waits for one), passing
 * each to its kind's handler, the start once, and 'done' itself once the stream's minutes are up, as the stream would.
 */
function poll(path: string, handlers: Handlers, onLost: (() => void) | undefined, signal: AbortSignal): void {
  const go = async () => {
    let after = 0;
    let ends = 0;
    let failures = 0;
    while (!signal.aborted) {
      let answer: PollAnswer;
      try {
        const response = await fetch(pollAddress(path, after), { headers: tokenHeaders(), signal });
        if (!response.ok) throw new Error(`The server answered ${response.status}.`);
        answer = (await response.json()) as PollAnswer;
        failures = 0;
      } catch {
        if (signal.aborted) return;
        failures += 1;
        if (failures > POLL_RETRIES) {
          onLost?.();
          return;
        }
        await pause(POLL_RETRY_MS, signal);
        continue;
      }
      if (signal.aborted) return;
      if (!ends) {
        ends = Date.now() + answer.start.minutes * 60_000;
        handlers[START]?.(answer.start);
      }
      for (const message of answer.messages) {
        after = Math.max(after, message.number);
        if (message.kind !== START) handlers[message.kind]?.(message.data);
      }
      if (Date.now() >= ends) {
        const minutes = answer.start.minutes;
        handlers[END]?.({ reason: `Stopped after ${minutes} minutes, so it doesn't read AWS all day.`, minutes });
        return;
      }
    }
  };
  void go();
}

/**
 * Follows a live stream (api/live/...): as Server-Sent Events while they come through, else, when the first message
 * hasn't arrived in FIRST_MESSAGE_MS (a proxy holding the stream back until it ends, as SageMaker's can), by asking
 * the server for its messages as JSON, which no proxy holds back. The handlers hear the same either way.
 */
export function followLive(path: string, handlers: Handlers, onLost?: () => void): Following {
  const stop = new AbortController();
  let heard = false;
  let stream: Following | null = null;
  const pollInstead = () => {
    clearTimeout(timer);
    if (heard || stop.signal.aborted || !stream) return;
    stream.close();
    stream = null;
    poll(path, handlers, onLost, stop.signal);
  };
  const streamed: Handlers = {};
  for (const kind of new Set([...Object.keys(handlers), START, END])) {
    streamed[kind] = (data) => {
      heard = true;
      handlers[kind]?.(data);
    };
  }
  const lost = () => (heard ? onLost?.() : pollInstead());
  const timer = setTimeout(pollInstead, FIRST_MESSAGE_MS);
  stream = follow(path, streamed, lost);
  return {
    close: () => {
      clearTimeout(timer);
      stop.abort();
      stream?.close();
    },
  };
}

const SOCKET_RETRIES = 3;
const SOCKET_RETRY_MS = 1000;
const HEARTBEAT = "heartbeat";

interface SocketMessage {
  number?: number | null;
  kind: string;
  data?: unknown;
}

function messageOf(event: MessageEvent): SocketMessage | null {
  try {
    return JSON.parse(String(event.data)) as SocketMessage;
  } catch {
    return null;
  }
}

/**
 * Follows a job's events (api/jobs/<id>): over a WebSocket, which a SageMaker notebook instance's proxy passes as
 * they come, while it holds Server-Sent Events back until they end. The token goes as the socket's first message; a
 * socket that drops is opened again from the last event it got, a few times; and a socket that never opens (a
 * server without a WebSocket library, a proxy that refuses them) falls back to the Server-Sent Events. The handlers
 * hear the same either way, 'done' last.
 */
export function followJobEvents(job: string, handlers: Handlers, onLost?: () => void): Following {
  let after = 0;
  let retries = 0;
  let isOver = false;
  let socket: WebSocket | null = null;
  let stream: Following | null = null;

  const fallBack = () => {
    stream = follow(jobEventsPath(job, after), handlers, onLost);
  };
  const open = () => {
    let hasOpened = false;
    socket = new WebSocket(socketUrl(jobSocketPath(job, after), window.location.href));
    socket.onopen = () => {
      hasOpened = true;
      socket?.send(JSON.stringify({ token: pageToken() }));
    };
    socket.onmessage = (event) => {
      const message = messageOf(event);
      if (!message || message.kind === HEARTBEAT) return;
      if (typeof message.number === "number") after = Math.max(after, message.number);
      retries = 0;
      handlers[message.kind]?.(message.data ?? null);
      if (message.kind === END) {
        isOver = true;
        socket?.close();
      }
    };
    socket.onclose = () => {
      if (isOver) return;
      if (!hasOpened) return fallBack();
      retries += 1;
      if (retries > SOCKET_RETRIES) return fallBack();
      setTimeout(() => {
        if (!isOver) open();
      }, SOCKET_RETRY_MS);
    };
  };

  open();
  return {
    close: () => {
      isOver = true;
      socket?.close();
      stream?.close();
    },
  };
}
