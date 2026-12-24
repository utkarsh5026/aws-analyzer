/**
 * The Invoke tab's pure side: whether the event typed can be sent, an event file picked or dropped, where a call's
 * time went, the events kept per function between visits, and the calls made this session.
 */

import type { InvokePage, StartingEvent } from "../api/invoke";

const KB = 1024;
const MS_PER_SECOND = 1000;
const SHORT_ID = 8;
const KEPT_PREFIX = "aa-iv:";
const CALLS_KEPT = 8;

/** Whether the event can be sent: '' sends {}; else JSON, at most `most` bytes (what `taker` takes). */
export interface EventCheck {
  ok: boolean;
  bytes: number;
  problem: string;
}

export function byteWords(bytes: number): string {
  if (bytes < KB) return `${bytes} B`;
  if (bytes < KB * KB) return `${(bytes / KB).toFixed(1)} KB`;
  return `${(bytes / KB / KB).toFixed(1)} MB`;
}

export function checkEvent(text: string, most: number, taker = "Lambda"): EventCheck {
  const bytes = new TextEncoder().encode(text.trim() || "{}").length;
  if (bytes > most)
    return { ok: false, bytes, problem: `${byteWords(bytes)}: ${taker} takes at most ${byteWords(most)}` };
  if (!text.trim()) return { ok: true, bytes, problem: "" };
  try {
    JSON.parse(text);
    return { ok: true, bytes, problem: "" };
  } catch (problem) {
    const said = problem instanceof Error ? problem.message : String(problem);
    return { ok: false, bytes, problem: `Not JSON yet: ${said}` };
  }
}

/** The event pretty-printed, or as typed when it isn't JSON. */
export function formatEvent(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

const BYTE_ORDER_MARK = "\uFEFF";

/**
 * Why a file can't be the event, before it's read: '' when it can. A file over what Lambda takes is refused unread, so
 * a big one never fills the editor.
 */
export function eventFileProblem(fileName: string, size: number, most: number): string {
  if (size > most) return `${fileName} is ${byteWords(size)}: Lambda takes at most ${byteWords(most)}`;
  return "";
}

/** A file's text as the event: as written, without the byte order mark some editors put first. */
export function eventFileText(text: string): string {
  return text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text;
}

/** One part of where a call's time went. */
export interface TimePart {
  key: "trip" | "start" | "handler";
  label: string;
  ms: number;
}

/**
 * Where the round trip from here went: the start-up (a cold start's init), the handler's run, and the rest, which is
 * the way to Lambda and back (left out when the clocks leave none). Empty without a round trip or a run time.
 */
export function timeSplit(page: InvokePage): TimePart[] {
  if (page.round_trip_s === null || page.duration_ms === null) return [];
  const start = page.init_ms ?? 0;
  const trip = Math.max(0, page.round_trip_s * MS_PER_SECOND - page.duration_ms - start);
  const parts: TimePart[] = trip ? [{ key: "trip", label: "To Lambda and back", ms: trip }] : [];
  if (start) parts.push({ key: "start", label: "Start-up", ms: start });
  parts.push({ key: "handler", label: "Its handler", ms: page.duration_ms });
  return parts;
}

export function shortRequest(id: string): string {
  return id.split("-")[0]?.slice(0, SHORT_ID) ?? "";
}

/** The event typed last for this function, kept in localStorage; '' for none. */
export function keptEvent(name: string, storage: Pick<Storage, "getItem"> | null): string {
  try {
    return storage?.getItem(`${KEPT_PREFIX}${name}`) ?? "";
  } catch {
    return "";
  }
}

export function keepEvent(name: string, text: string, storage: Pick<Storage, "setItem"> | null): void {
  try {
    storage?.setItem(`${KEPT_PREFIX}${name}`, text);
  } catch {
    return;
  }
}

/** What the editor opens on: the event kept for it, else the first event offered, else {}. */
export function firstEvent(kept: string, events: StartingEvent[]): string {
  return kept || events[0]?.event || "{}";
}

/** A call made this session, for "Your calls". */
export interface MadeCall {
  at: string;
  qualifier: string;
  event: string;
  tone: string;
  headline: string;
  request_id: string;
}

/** The calls made this session, newest first, at most CALLS_KEPT per function. */
export function withCall(calls: MadeCall[], call: MadeCall): MadeCall[] {
  return [call, ...calls].slice(0, CALLS_KEPT);
}

export function madeCall(page: InvokePage, event: string): MadeCall {
  return {
    at: page.started ?? new Date().toISOString(),
    qualifier: page.qualifier,
    event,
    tone: page.verdict.tone,
    headline: page.verdict.headline,
    request_id: page.request_id,
  };
}

/** The share of a limit used, 0 to 1, or null when either isn't known. */
export function shareOf(used: number | null, limit: number | null): number | null {
  if (used === null || !limit) return null;
  return Math.min(1, used / limit);
}
