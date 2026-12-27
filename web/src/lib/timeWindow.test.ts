import { describe, expect, it } from "vitest";
import {
  clickRange,
  describeWindow,
  MOST_DAYS,
  monthCells,
  monthOfWindow,
  presetOf,
  readArgs,
  readDay,
  readingSentence,
  stepMonth,
  type TimeWindow,
  toggleDay,
  understand,
  windowArgs,
  windowFromArgs,
} from "./timeWindow";

const now = new Date("2026-12-01T15:20:00Z");

describe("a window from the address", () => {
  it("reads a stretch back from now, and falls back for none or one it can't read", () => {
    expect(windowFromArgs({ since: "7d" }, now, "24h")).toEqual({ kind: "recent", since: "7d" });
    expect(windowFromArgs({}, now, "24h")).toEqual({ kind: "recent", since: "24h" });
    expect(windowFromArgs({ since: "last tuesday" }, now, "1h")).toEqual({ kind: "recent", since: "1h" });
  });

  it("reads whole days, to today when there's no end, in order either way", () => {
    expect(windowFromArgs({ since: "2026-11-03", until: "2026-11-09" }, now, "24h")).toEqual({
      kind: "span",
      from: "2026-11-03",
      to: "2026-11-09",
    });
    expect(windowFromArgs({ since: "2026-11-09", until: "2026-11-03" }, now, "24h")).toMatchObject({
      from: "2026-11-03",
    });
    expect(windowFromArgs({ since: "2026-11-28" }, now, "24h")).toEqual({
      kind: "span",
      from: "2026-11-28",
      to: "2026-12-01",
    });
    expect(windowFromArgs({ since: "yesterday" }, now, "24h")).toEqual({
      kind: "span",
      from: "2026-11-30",
      to: "2026-11-30",
    });
  });

  it("reads separate days, sorted, once each, leaving out what isn't a day", () => {
    expect(windowFromArgs({ days: "2026-11-27,2026-11-09,2026-11-27,2026-02-30" }, now, "24h")).toEqual({
      kind: "days",
      days: ["2026-11-09", "2026-11-27"],
    });
  });

  it("writes each window back, every option set so the others are dropped", () => {
    const windows: TimeWindow[] = [
      { kind: "recent", since: "7d" },
      { kind: "span", from: "2026-11-03", to: "2026-11-09" },
      { kind: "days", days: ["2026-11-09", "2026-12-01"] },
    ];
    for (const window of windows) {
      const args = Object.fromEntries(Object.entries(windowArgs(window)).filter(([, value]) => value));
      expect(windowFromArgs(args, now, "24h")).toEqual(window);
    }
  });
});

describe("what the server is asked", () => {
  it("sends whole days as UTC moments, and no end when they reach today", () => {
    expect(readArgs({ kind: "span", from: "2026-11-03", to: "2026-11-09" }, now)).toEqual({
      since: "2026-11-03T00:00:00Z",
      until: "2026-11-10T00:00:00Z",
    });
    expect(readArgs({ kind: "span", from: "2026-11-28", to: "2026-12-01" }, now)).toEqual({
      since: "2026-11-28T00:00:00Z",
    });
    expect(readArgs({ kind: "days", days: ["2026-11-09", "2026-11-27"] }, now)).toEqual({
      days: "2026-11-09,2026-11-27",
    });
  });
});

describe("a window in words", () => {
  it("names quick picks and gives their exact times", () => {
    expect(describeWindow({ kind: "recent", since: "24h" }, now)).toEqual({
      label: "Last 24 hours",
      detail: "Nov 30 15:20 → now · UTC",
    });
    expect(describeWindow({ kind: "recent", since: "90m" }, now).label).toBe("Last 90 minutes");
    expect(describeWindow({ kind: "span", from: "2026-11-01", to: "2026-11-30" }, now).label).toBe("Last month");
  });

  it("names a range and separate days, with the year when it isn't this one", () => {
    expect(describeWindow({ kind: "span", from: "2026-11-03", to: "2026-11-09" }, now)).toEqual({
      label: "Nov 3 – Nov 9",
      detail: "Nov 3 00:00 → Nov 9 23:59 · UTC",
    });
    expect(describeWindow({ kind: "span", from: "2025-12-30", to: "2025-12-30" }, now).label).toBe("Dec 30, 2025");
    expect(describeWindow({ kind: "days", days: ["2026-11-09", "2026-11-27"] }, now).label).toBe("2 separate days");
  });

  it("says what will be read", () => {
    expect(readingSentence({ kind: "span", from: "2026-11-25", to: "2026-12-01" }, now)).toBe(
      "Reads 7 days, Nov 25 00:00 → now (UTC).",
    );
    expect(readingSentence({ kind: "days", days: ["2026-11-09"] }, now)).toMatch(/^Reads 1 whole day,/);
  });

  it("knows a quick pick when it sees one", () => {
    expect(presetOf({ kind: "recent", since: "7d" }, now)?.id).toBe("7d");
    expect(presetOf({ kind: "span", from: "2026-12-01", to: "2026-12-01" }, now)?.id).toBe("today");
    expect(presetOf({ kind: "recent", since: "5d" }, now)).toBeNull();
  });
});

describe("what someone types", () => {
  it("reads days in the forms people write them, the latest one not after today", () => {
    expect(readDay("2026-11-28", now)).toBe("2026-11-28");
    expect(readDay("nov 3", now)).toBe("2026-11-03");
    expect(readDay("3 November", now)).toBe("2026-11-03");
    expect(readDay("dec 25", now)).toBe("2025-12-25");
    expect(readDay("feb 30", now)).toBeNull();
    expect(readDay("soon", now)).toBeNull();
  });

  it("understands stretches, quick picks, ranges and lists of days", () => {
    expect(understand("7 days", now).window).toEqual({ kind: "recent", since: "7d" });
    expect(understand("90 min", now).window).toEqual({ kind: "recent", since: "90m" });
    expect(understand("Yesterday", now).window).toEqual({ kind: "span", from: "2026-11-30", to: "2026-11-30" });
    expect(understand("nov 9 to nov 3", now).window).toEqual({ kind: "span", from: "2026-11-03", to: "2026-11-09" });
    expect(understand("nov 9, nov 27, today", now).window).toEqual({
      kind: "days",
      days: ["2026-11-09", "2026-11-27", "2026-12-01"],
    });
  });

  it("says what went wrong, and refuses separate days where a tab reads one stretch", () => {
    expect(understand("last tuesday", now)).toMatchObject({
      window: null,
      says: expect.stringMatching(/^Didn’t catch/),
    });
    expect(understand("nov 9, nov 27", now, { allowDays: false })).toMatchObject({
      window: null,
      says: expect.stringMatching(/one stretch/),
    });
    expect(understand("", now)).toEqual({ window: null, says: "" });
  });
});

describe("the calendar", () => {
  it("lays a month out in weeks from Monday, marking a range's ends and the days between", () => {
    const cells = monthCells(
      { year: 2026, month: 10 },
      { window: { kind: "span", from: "2026-11-25", to: "2026-12-01" }, pending: null, now },
    );
    expect(cells.length % 7).toBe(0);
    expect(cells[0]?.day).toBe("2026-10-26");
    expect(cells.find((cell) => cell.day === "2026-11-01")?.inMonth).toBe(true);
    expect(cells.find((cell) => cell.day === "2026-11-25")?.mark).toBe("start");
    expect(cells.find((cell) => cell.day === "2026-11-27")?.mark).toBe("inside");
    expect(cells.find((cell) => cell.day === "2026-12-01")).toMatchObject({ mark: "end", isToday: true });
    expect(cells.find((cell) => cell.day === "2026-12-02")?.isFuture).toBe(true);
  });

  it("marks a stretch from the day it starts, and separate days one by one", () => {
    const stretch = monthCells(
      { year: 2026, month: 10 },
      { window: { kind: "recent", since: "3d" }, pending: null, now },
    );
    expect(stretch.find((cell) => cell.day === "2026-11-28")?.mark).toBe("start");
    const days = monthCells(
      { year: 2026, month: 10 },
      { window: { kind: "days", days: ["2026-11-09"] }, pending: null, now },
    );
    expect(days.filter((cell) => cell.mark).map((cell) => cell.day)).toEqual(["2026-11-09"]);
  });

  it("pages through months and opens on the one a range starts in, or the last day picked is in", () => {
    expect(monthOfWindow({ kind: "recent", since: "24h" }, now)).toEqual({ year: 2026, month: 10 });
    expect(stepMonth({ year: 2026, month: 0 }, -1)).toEqual({ year: 2025, month: 11 });
    expect(stepMonth({ year: 2026, month: 11 }, 1)).toEqual({ year: 2027, month: 0 });
    expect(monthOfWindow({ kind: "days", days: ["2026-10-02", "2026-11-09"] }, now)).toEqual({ year: 2026, month: 10 });
  });

  it("starts a range on the first click and ends it on the second, either way round", () => {
    const first = clickRange(null, "2026-11-09");
    expect(first).toEqual({ window: null, pending: "2026-11-09" });
    expect(clickRange(first.pending, "2026-11-03").window).toEqual({
      kind: "span",
      from: "2026-11-03",
      to: "2026-11-09",
    });
  });

  it("adds and takes out separate days, up to the most one read takes", () => {
    expect(toggleDay(["2026-11-09"], "2026-11-03")).toEqual(["2026-11-03", "2026-11-09"]);
    expect(toggleDay(["2026-11-09"], "2026-11-09")).toEqual([]);
    const full = Array.from({ length: MOST_DAYS }, (_, index) => `2026-11-${String(index + 1).padStart(2, "0")}`);
    expect(toggleDay(full, "2026-11-20")).toBeNull();
  });
});
