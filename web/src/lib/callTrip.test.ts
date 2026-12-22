import { describe, expect, it } from "vitest";
import type { ListedCall } from "../api/apiTabs";
import { callTrip, dotsAt, tripCaption, tripMs } from "./callTrip";

function call(more: Partial<ListedCall>): ListedCall {
  const listed = { status: 200, latency_ms: 240, integration_ms: 200, authorizer_ms: null, function: "orders-api" };
  return { ...listed, waits_ms: 29_000, at_limit: false, ...more } as ListedCall;
}

function trip(more: Partial<ListedCall> = {}) {
  const made = callTrip(call(more));
  if (!made) throw new Error("no trip");
  return made;
}

describe("callTrip", () => {
  it("is nothing without a time", () => {
    expect(callTrip(call({ latency_ms: null }))).toBeNull();
  });

  it("stops only where the call did", () => {
    expect(trip().stations.map((station) => station.label)).toEqual(["The caller", "API Gateway", "orders-api"]);
    expect(trip({ authorizer_ms: 20 }).stations).toHaveLength(4);
    expect(trip({ status: 403, integration_ms: null }).stations).toHaveLength(2);
  });

  it("goes out and comes home with its status and its real time", () => {
    const made = trip();
    expect(dotsAt(made, 0)).toEqual([{ key: "call", place: 0, tone: "", isWorking: false }]);
    expect(dotsAt(made, made.length)[0]).toMatchObject({ key: "answer", place: 0, tone: "ok" });
    expect(tripCaption(made, made.length)).toBe("The caller gets 200 after 240 ms");
    expect(Math.round(tripMs(made, made.length))).toBe(240);
  });

  it("leaves the backend working when API Gateway stopped waiting", () => {
    const made = trip({ status: 504, latency_ms: 29_000, integration_ms: 29_000, at_limit: true });
    const dots = dotsAt(made, made.length);
    expect(dots.map((dot) => [dot.key, dot.place, dot.tone])).toEqual([
      ["answer", 0, "bad"],
      ["call", 2, ""],
    ]);
    expect(made.length).toBeLessThan(8000);
  });
});
