/**
 * Following a stream this server pushes (a job's events, a live stream). Each goes over a WebSocket first, which a
 * SageMaker notebook instance's proxy passes as it comes, and falls back where a socket can't open: a job's events to
 * Server-Sent Events (an EventSource reconnects by itself, asking for what it missed with Last-Event-ID), a live
 * stream to asking for its messages as JSON. A stream ends with a 'done' message, which closes it here, since a closed
 * connection alone would only make the browser open it again.
 */

import { pollAddress } from "../lib/poll";
import { jobEventsPath, jobSocketPath, liveParams, liveSocketPath, socketUrl } from "../lib/socket";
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
 * After a request that failed it asks for the address again and starts over there.
 */
function poll(pathOf: () => string, handlers: Handlers, onLost: (() => void) | undefined, signal: AbortSignal): void {
  const go = async () => {
    let path = pathOf();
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
        path = pathOf();
        after = 0;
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

const SOCKET_RETRIES = 3;
const SOCKET_RETRY_MS = 1000;
const HEARTBEAT = "heartbeat";
/**
 * How long an open socket may say nothing before the page takes it as dead and opens another: the server sends a
 * heartbeat every 15 seconds, so this is three missed. A connection can die without closing (the laptop slept, a
 * proxy dropped it), and the browser may not say so for minutes.
 */
export const SILENT_MS = 45_000;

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

interface SocketPlan {
  /** The socket's path, asked again at each reconnect with the number of the last message heard. */
  path: (after: number) => string;
  /** What follows instead when a socket can't open, or drops too often, given the last message's number. */
  fallBack: (after: number) => Following;
  /** How long the first message may take before the socket counts as held back; none to wait for ever. */
  firstMessageMs?: number;
  /** What the socket's first message carries besides the token (a live stream's parameters). */
  hello?: () => Record<string, unknown>;
}

/**
 * Follows a stream over a WebSocket, which a SageMaker notebook instance's proxy passes as it comes while it holds
 * Server-Sent Events back until they end. The token goes as the socket's first message; a socket that drops, or says
 * nothing (not even a heartbeat) for SILENT_MS, is opened again from the last message it got, a few times; and a
 * socket that never opens (a server without a WebSocket library, a proxy that refuses them) or says nothing in
 * `firstMessageMs` gives way to the plan's fallback. The handlers hear the same either way, 'done' last.
 */
function followSocket(plan: SocketPlan, handlers: Handlers): Following {
  let after = 0;
  let retries = 0;
  let heard = false;
  let isOver = false;
  let socket: WebSocket | null = null;
  let instead: Following | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const fallBack = () => {
    clearTimeout(timer);
    if (isOver || instead) return;
    isOver = true;
    socket?.close();
    instead = plan.fallBack(after);
  };
  const open = () => {
    let hasOpened = false;
    let silence: ReturnType<typeof setTimeout> | undefined;
    const current = new WebSocket(socketUrl(plan.path(after), window.location.href));
    socket = current;
    const dropped = () => {
      clearTimeout(silence);
      if (isOver || socket !== current) return;
      if (!hasOpened || !heard) return fallBack();
      retries += 1;
      if (retries > SOCKET_RETRIES) return fallBack();
      setTimeout(() => {
        if (!isOver) open();
      }, SOCKET_RETRY_MS);
    };
    const listen = () => {
      clearTimeout(silence);
      silence = setTimeout(() => {
        dropped();
        socket = null;
        current.close();
      }, SILENT_MS);
    };
    current.onopen = () => {
      hasOpened = true;
      listen();
      current.send(JSON.stringify({ ...plan.hello?.(), token: pageToken() }));
    };
    current.onmessage = (event) => {
      const message = messageOf(event);
      if (!message || isOver) return;
      heard = true;
      clearTimeout(timer);
      listen();
      if (message.kind === HEARTBEAT) return;
      if (typeof message.number === "number") after = Math.max(after, message.number);
      retries = 0;
      handlers[message.kind]?.(message.data ?? null);
      if (message.kind === END) {
        isOver = true;
        clearTimeout(silence);
        current.close();
      }
    };
    current.onclose = dropped;
  };

  if (plan.firstMessageMs) timer = setTimeout(fallBack, plan.firstMessageMs);
  open();
  return {
    close: () => {
      clearTimeout(timer);
      isOver = true;
      socket?.close();
      instead?.close();
    },
  };
}

/** Follows a job's events (api/jobs/<id>) over its WebSocket, else as Server-Sent Events from where it got to. */
export function followJobEvents(job: string, handlers: Handlers, onLost?: () => void): Following {
  return followSocket(
    {
      path: (after) => jobSocketPath(job, after),
      fallBack: (after) => follow(jobEventsPath(job, after), handlers, onLost),
    },
    handlers,
  );
}

/**
 * Follows a live stream (api/live/...) over its WebSocket, its parameters in the address and the first message both
 * (a proxy may drop the address's query), else, when one can't open or says nothing in FIRST_MESSAGE_MS, by asking
 * the server for its messages as JSON, which no proxy holds back. `address` may be a function, asked at each
 * connection, so a stream of new lines can go on from the last ones it got.
 */
export function followLive(address: string | (() => string), handlers: Handlers, onLost?: () => void): Following {
  const pathOf = typeof address === "function" ? address : () => address;
  return followSocket(
    {
      path: () => liveSocketPath(pathOf()),
      fallBack: () => {
        const stop = new AbortController();
        poll(pathOf, handlers, onLost, stop.signal);
        return { close: () => stop.abort() };
      },
      firstMessageMs: FIRST_MESSAGE_MS,
      hello: () => ({ params: liveParams(pathOf()) }),
    },
    handlers,
  );
}
