import { describe, expect, it } from "vitest";
import type { QueueLook, QueueSample, StripNumber } from "../api/messaging";
import { failedMarks, liveLinks, liveQueueAddress, liveStrip, lookSpan, lookTicks, nearestLook } from "./liveQueue";

const START = Date.parse("2026-12-25T10:00:00Z");

function look(seconds: number, visible: number, dead: number | null = null): QueueLook {
  return { at: new Date(START + seconds * 1000).toISOString(), visible, in_flight: 0, delayed: 0, dead };
}

function sample(changes: Partial<QueueSample> = {}): QueueSample {
  return {
    read_at: "",
    queue: "orders",
    visible: 12,
    in_flight: 3,
    delayed: 1,
    dead: 0,
    dead_letter_queue: "orders-dlq",
    oldest_s: null,
    is_catcher: false,
    readers: ["orders-etl"],
    story: { headline: "", detail: "", tone: "", failed: 0 },
    history: [],
    ...changes,
  };
}

describe("the live chart", () => {
  it("covers two minutes from the first look on, then every look", () => {
    const early = lookSpan([look(0, 3), look(5, 9)]);
    expect(early.last - early.first).toBe(120_000);
    const later = lookSpan([look(0, 3), look(600, 9)]);
    expect(later.last - later.first).toBe(600_000);
    expect(later.top).toBeGreaterThanOrEqual(9);
  });

  it("keeps a scale for an empty queue", () => {
    expect(lookSpan([look(0, 0)]).top).toBe(4);
  });

  it("names whole messages only on its axis", () => {
    expect(lookTicks(250)).toEqual([0, 125, 250]);
    expect(lookTicks(25)).toEqual([0, 25]);
  });

  it("marks each look with more failed messages, past a look that couldn't be read or a queue emptied", () => {
    const looks = [look(0, 1, 5), look(5, 1, 7), look(10, 1, null), look(15, 1, 7), look(20, 1, 0), look(25, 1, 1)];
    expect(failedMarks(looks).map((mark) => mark.count)).toEqual([2, 1]);
  });

  it("finds the look nearest the pointer", () => {
    expect(nearestLook([look(0, 1), look(10, 2)], START + 7000)?.visible).toBe(2);
    expect(nearestLook([], START)).toBeNull();
  });
});

describe("where the live panel sends you", () => {
  it("opens the reader's log, or its errors and the failed messages once some fail", () => {
    expect(liveLinks(sample(), { days: 7 }).map((link) => link.href)).toEqual([
      "#/lambda_functions/@function/orders-etl?tab=logs",
    ]);
    const failed = sample({ story: { headline: "", detail: "", tone: "bad", failed: 2 } });
    const links = liveLinks(failed, { days: 7 });
    expect(links.map((link) => link.label)).toEqual(["Why orders-etl failed", "Open orders-dlq"]);
    expect(links[0]?.href).toContain("tab=errors");
  });

  it("names a queue safely in its stream's address", () => {
    expect(liveQueueAddress("a b&c")).toBe("api/live/messaging/queue?name=a+b%26c");
  });
});

describe("the page's strip", () => {
  const strip: StripNumber[] = [
    { label: "Waiting now", value: 99, unit: "count", note: "messages", tone: "", daily: [] },
    { label: "Came in", value: 5, unit: "count", note: "", tone: "", daily: [] },
    { label: "Failed for good", value: 42, unit: "count", note: "", tone: "bad", daily: [] },
  ];

  it("says what the live stream last counted", () => {
    expect(liveStrip(strip, null)).toBe(strip);
    const [waiting, came] = liveStrip(strip, sample());
    expect([waiting?.value, waiting?.note, came?.value]).toEqual([12, "3 being worked on", 5]);
    expect(liveStrip(strip, sample({ dead: 43 }))[2]?.value).toBe(43);
    expect(liveStrip(strip, sample({ dead: null }))[2]?.value).toBe(42);
    expect(liveStrip(strip, sample({ is_catcher: true }))[0]?.value).toBe(16);
  });
});
