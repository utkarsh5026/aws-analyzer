import { describe, expect, it } from "vitest";
import {
  askedDays,
  dayArgs,
  dayLimits,
  dayQuery,
  daysWords,
  dayWindowOf,
  inWindow,
  isUsual,
  lastDays,
  pickedWindow,
  shortDays,
  windowEnd,
  windowKey,
} from "./dayWindow";
import { describeWindow, monthCells, presetsFor, understand, windowProblem } from "./timeWindow";

const now = new Date("2026-12-01T15:20:00Z");
const limits = dayLimits("calendar", 7, 30);

describe("a page's days from the address", () => {
  it("reads a stretch, a range and an older address's days=", () => {
    expect(askedDays({}, limits, now)).toEqual({ days: 7 });
    expect(askedDays({ since: "3d" }, limits, now)).toEqual({ days: 3 });
    expect(askedDays({ days: "14" }, limits, now)).toEqual({ days: 14 });
    expect(askedDays({ since: "2026-11-03", until: "2026-11-09" }, limits, now)).toEqual({
      days: 7,
      until: "2026-11-09",
    });
  });

  it("falls back or keeps to what the page can read", () => {
    expect(askedDays({ days: "400" }, limits, now)).toEqual({ days: 7 });
    expect(askedDays({ days: "lots" }, limits, now)).toEqual({ days: 7 });
    expect(askedDays({ since: "6h" }, limits, now)).toEqual({ days: 1 });
    expect(askedDays({ since: "2026-01-01", until: "2026-11-09" }, limits, now)).toEqual({
      days: 30,
      until: "2026-11-09",
    });
  });

  it("writes back what was read, and nothing for the usual days", () => {
    expect(dayArgs({ days: 7 }, 7)).toEqual({});
    for (const window of [{ days: 3 }, { days: 7, until: "2026-11-09" }, { days: 1, until: "2026-12-01" }]) {
      expect(askedDays(dayArgs(window, 7), limits, now)).toEqual(window);
      expect(dayWindowOf(pickedWindow(window), limits)).toEqual(window);
    }
  });

  it("asks the server for days and the last one", () => {
    expect(dayQuery({ days: 7, until: null })).toEqual({ days: "7" });
    expect(dayQuery({ days: 7, until: "2026-11-09" })).toEqual({ days: "7", until: "2026-11-09" });
  });
});

describe("a page's days in words", () => {
  it("says how long, and to which day once it's over", () => {
    expect(lastDays({ days: 7 }, now)).toBe("the last 7 days");
    expect(lastDays({ days: 7, until: "2026-12-01" }, now)).toBe("the last 7 days");
    expect(lastDays({ days: 7, until: "2026-11-09" }, now)).toBe("the 7 days to Nov 9");
    expect(lastDays({ days: 1, until: "2026-11-09" }, now)).toBe("Nov 9");
    expect(daysWords({ days: 1 }, now)).toBe("1 day");
    expect(daysWords({ days: 7, until: "2026-11-09" }, now)).toBe("7 days to Nov 9");
  });
});

describe("where a chart of the days ends", () => {
  it("is now, or the end of the last day once it's over", () => {
    expect(windowEnd(null, now.getTime())).toBe(now.getTime());
    expect(windowEnd("2026-12-01", now.getTime())).toBe(now.getTime());
    expect(windowEnd("2026-11-09", now.getTime())).toBe(Date.parse("2026-11-10T00:00:00Z"));
  });
});

describe("what the picker offers a page that reads days", () => {
  it("leaves out what the page can't read", () => {
    const ids = presetsFor(now, limits).map((preset) => preset.id);
    expect(ids).toEqual(["today", "yesterday", "3d", "7d", "14d", "30d", "lastmonth"]);
    expect(presetsFor(now, dayLimits("rolling", 7, 14)).map((preset) => preset.id)).toContain("24h");
    expect(presetsFor(now, dayLimits("calendar", 30, 90)).map((preset) => preset.id)).toContain("90d");
    expect(presetsFor(now).map((preset) => preset.id)).not.toContain("90d");
  });

  it("says why a typed time can't be read", () => {
    expect(understand("90m", now, { limits })).toMatchObject({ window: null });
    expect(understand("60d", now, { limits }).says).toContain("at most 30 days");
    expect(understand("nov 3 to nov 9", now, { limits }).window).toMatchObject({ from: "2026-11-03" });
    const old = { kind: "span", from: "2024-01-01", to: "2024-01-02" } as const;
    expect(windowProblem(old, now, limits)).toContain("too far back");
  });

  it("counts whole days from midnight, on the button and the calendar", () => {
    const week = pickedWindow({ days: 7 });
    expect(describeWindow(week, now, limits).detail).toBe("Nov 25 00:00 → now · UTC");
    const cells = monthCells({ year: 2026, month: 10 }, { window: week, pending: null, now, limits });
    expect(cells.find((cell) => cell.mark === "start")?.day).toBe("2026-11-25");
  });

  it("dims the days AWS no longer keeps", () => {
    const short = dayLimits("rolling", 7, 14, 20);
    const cells = monthCells(
      { year: 2026, month: 10 },
      { window: pickedWindow({ days: 7 }), pending: null, now, limits: short },
    );
    expect(cells.find((cell) => cell.day === "2026-11-10")?.isTooOld).toBe(true);
    expect(cells.find((cell) => cell.day === "2026-11-11")?.isTooOld).toBe(false);
  });
});

describe("a list's days", () => {
  it("names them where there's room for two words", () => {
    expect(shortDays({ days: 7 }, now)).toBe("7 days");
    expect(shortDays({ days: 7, until: "2026-11-09" }, now)).toBe("to Nov 9");
    expect(shortDays({ days: 1, until: "2026-11-09" }, now)).toBe("Nov 9");
  });

  it("keeps each window's list apart", () => {
    expect(windowKey({ days: 7 })).not.toBe(windowKey({ days: 7, until: "2026-11-09" }));
    expect(isUsual({ days: 7 }, limits)).toBe(true);
    expect(isUsual({ days: 7, until: "2026-11-09" }, limits)).toBe(false);
  });

  it("opens a thing's page on the days of the list, keeping what the link asks for", () => {
    const window = { since: "2026-11-03", until: "2026-11-09" };
    expect(inWindow("#/vpc/@vpc/acme", {})).toBe("#/vpc/@vpc/acme");
    expect(inWindow("#/vpc/@vpc/acme?tab=routes", window)).toBe(
      "#/vpc/@vpc/acme?tab=routes&since=2026-11-03&until=2026-11-09",
    );
    expect(inWindow("#/x?since=1d", { since: "7d" })).toBe("#/x?since=1d");
  });
});
