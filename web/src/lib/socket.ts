/**
 * The address of a WebSocket on this server, from a path the page uses ('api/jobs/x/socket?after=3') and the page's
 * own address: the same place, wss: for an https: page and ws: for an http: one.
 */
export function socketUrl(path: string, pageHref: string): string {
  const url = new URL(path, pageHref);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

/** A job's events over its WebSocket, from the one after the `after`th. */
export function jobSocketPath(job: string, after: number): string {
  return `api/jobs/${encodeURIComponent(job)}/socket?after=${after}`;
}

/** A job's events as Server-Sent Events, from the one after the `after`th. */
export function jobEventsPath(job: string, after: number): string {
  const base = `api/jobs/${encodeURIComponent(job)}/events`;
  return after ? `${base}?after=${after}` : base;
}

/** A live stream's WebSocket: api/live/<service>/<feed>?name=x becomes api/live/<service>/<feed>/socket?name=x. */
export function liveSocketPath(path: string): string {
  const [where, query] = path.split("?");
  return query ? `${where}/socket?${query}` : `${where}/socket`;
}

/**
 * A live stream's parameters, as its socket's first message carries them too ({ name: "x" } from
 * api/live/<service>/<feed>?name=x): a proxy may drop a WebSocket's query string, and the stream would then say it
 * needs a parameter the page gave it.
 */
export function liveParams(path: string): Record<string, string> {
  const query = path.split("?")[1] ?? "";
  return Object.fromEntries(new URLSearchParams(query));
}
