/**
 * One API call as a trip (ui/apigateway/CallTrip.tsx): out from the caller, through API Gateway and its authorizer to
 * the backend and back, stopping at each for as long as it took there. A call that ran into API Gateway's time limit
 * gets its answer from API Gateway while the backend is still at work, which is what a 504 is.
 */

import type { ListedCall } from "../api/apiTabs";
import { msWords } from "./apiPage";
import { eased, momentAt, realAt, type Timeline, timelineOf } from "./playback";

const MS = 1000;
/** A stop that took no time still comes after the one before it. */
const LEAST_SECONDS = 1e-6;
const FINISH_MS = 900;
const FIRST_REFUSED = 400;
const FIRST_FAILED = 500;

export interface Station {
  key: "caller" | "gateway" | "authorizer" | "backend";
  label: string;
}

/** A part of the trip: on the way from one station to the next, then what it does there until `leave`. */
interface Leg {
  from: number;
  enter: number;
  leave: number;
  start: number;
  stop: number;
  says: string;
}

export interface CallTrip {
  stations: Station[];
  legs: Leg[];
  timeline: Timeline;
  length: number;
  /** 'ok', 'warn' (refused) or 'bad'. */
  tone: string;
  /** Whether the backend was still working when the caller got its answer. */
  leavesBackend: boolean;
}

export interface TripDot {
  key: string;
  /** Its place in stations, from 0. */
  place: number;
  tone: string;
  isWorking: boolean;
}

function toneOf(status: number | null): string {
  if (status === null || status >= FIRST_FAILED) return "bad";
  return status >= FIRST_REFUSED ? "warn" : "ok";
}

interface Stop {
  station: number;
  ms: number;
  says: string;
}

function stationsOf(call: ListedCall): Station[] {
  const stations: Station[] = [
    { key: "caller", label: "The caller" },
    { key: "gateway", label: "API Gateway" },
  ];
  if (call.authorizer_ms) stations.push({ key: "authorizer", label: "Authorizer" });
  if (call.integration_ms) stations.push({ key: "backend", label: call.function || "The backend" });
  return stations;
}

function stopsOf(call: ListedCall, stations: Station[]): Stop[] {
  const authorizer = call.authorizer_ms ?? 0;
  const integration = call.integration_ms ?? 0;
  const gateway = Math.max(0, (call.latency_ms ?? 0) - authorizer - integration);
  const place = (key: Station["key"]) => stations.findIndex((station) => station.key === key);
  const backend = call.function || "The backend";
  const stops: Stop[] = [{ station: place("gateway"), ms: gateway / 2, says: "API Gateway takes the call" }];
  if (authorizer) {
    stops.push({ station: place("authorizer"), ms: authorizer, says: "The authorizer checks who's calling" });
  }
  if (integration) stops.push({ station: place("backend"), ms: integration, says: `${backend} works on it` });
  const answer = call.at_limit
    ? `API Gateway waits no longer than ${msWords(call.waits_ms)} and answers ${call.status}; ${backend} works on`
    : `API Gateway answers ${call.status ?? ""}`;
  stops.push({ station: place("gateway"), ms: gateway / 2, says: answer });
  return stops;
}

/** The trip a call made, or null when its log line doesn't say how long it took. */
export function callTrip(call: ListedCall): CallTrip | null {
  if (!call.latency_ms) return null;
  const stations = stationsOf(call);
  const stops = stopsOf(call, stations);
  const total = call.latency_ms / MS;
  const starts: number[] = [];
  let real = 0;
  for (const stop of stops) {
    starts.push(real);
    real += Math.max(stop.ms / MS, LEAST_SECONDS);
  }
  const timeline = timelineOf([...starts, real], new Set([...starts, real]), total);
  const legs = stops.map((stop, index): Leg => {
    const start = momentAt(timeline, starts[index] ?? 0);
    return {
      from: start.arrives,
      enter: start.leaves,
      leave: momentAt(timeline, starts[index + 1] ?? real).arrives,
      start: stops[index - 1]?.station ?? 0,
      stop: stop.station,
      says: stop.says,
    };
  });
  const home = momentAt(timeline, real);
  const said = call.status === null ? "The caller hears nothing back" : `The caller gets ${call.status}`;
  const after = `${said} after ${msWords(call.latency_ms)}`;
  legs.push({ from: home.arrives, enter: home.leaves, leave: home.leaves, start: 1, stop: 0, says: after });
  return {
    stations,
    legs,
    timeline,
    length: home.leaves + FINISH_MS,
    tone: toneOf(call.status),
    leavesBackend: call.at_limit && stations.at(-1)?.key === "backend",
  };
}

function legAt(trip: CallTrip, at: number): Leg | undefined {
  return trip.legs.findLast((leg) => leg.from <= at) ?? trip.legs[0];
}

/** Every dot at a moment: the call, its answer in the colour of its status, and a backend left working. */
export function dotsAt(trip: CallTrip, at: number, glides = true): TripDot[] {
  const leg = legAt(trip, at);
  if (!leg) return [];
  const answers = trip.legs.slice(-2);
  const isAnswer = answers.includes(leg);
  const share = glides ? eased((at - leg.from) / (leg.enter - leg.from || 1)) : Number(at >= leg.enter);
  const isAtLimit = trip.leavesBackend && leg === answers[0];
  const place = isAtLimit ? leg.stop : leg.start + (leg.stop - leg.start) * share;
  const dots: TripDot[] = [
    {
      key: isAnswer ? "answer" : "call",
      place,
      tone: isAnswer ? trip.tone : "",
      isWorking: at >= leg.enter && at < leg.leave,
    },
  ];
  if (trip.leavesBackend && isAnswer) {
    dots.push({ key: "call", place: trip.stations.length - 1, tone: "", isWorking: true });
  }
  return dots;
}

/** What's happening at a moment of the trip, in one line. */
export function tripCaption(trip: CallTrip, at: number): string {
  return legAt(trip, at)?.says ?? "";
}

/** The real milliseconds since the call came in, at a moment of its trip. */
export function tripMs(trip: CallTrip, at: number): number {
  return realAt(trip.timeline, at) * MS;
}
