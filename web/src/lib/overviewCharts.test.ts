import { describe, expect, it } from "vitest";
import type { Finding } from "../blocks/types";
import {
  axisTicks,
  changeIndex,
  costLead,
  fixGroups,
  hasFailures,
  niceTop,
  percentLabel,
  rateDays,
  runsOfDays,
  shortDate,
  smoothPath,
  spreadFlags,
} from "./overviewCharts";

const DAYS = [
  { day: "2026-11-30", calls: 1000, failed: 4, deploys: [] },
  { day: "2026-12-01", calls: 0, failed: 0, deploys: ["changed"] },
  { day: "2026-12-02", calls: 1000, failed: 30, deploys: [] },
];

function finding(level: string, message: string): Finding {
  return { level, message, headline: [{ text: message }], points: [] };
}

describe("the Overview's charts", () => {
  it("works out each day's share that failed, none for a day without calls", () => {
    expect(rateDays(DAYS).map((day) => day.rate)).toEqual([0.4, null, 3]);
    expect(hasFailures(DAYS)).toBe(true);
    expect(hasFailures([{ day: "2026-12-01", calls: 9, failed: 0, deploys: [] }])).toBe(false);
  });

  it("finds the day of the last change among the days shown", () => {
    expect(changeIndex(DAYS, "2026-12-01T14:02:00Z")).toBe(1);
    expect(changeIndex(DAYS, "2026-10-01T00:00:00Z")).toBe(-1);
    expect(changeIndex(DAYS, null)).toBe(-1);
  });

  it("ends an axis on a round number a little above the largest value", () => {
    expect(niceTop(3.2)).toBe(4);
    expect(niceTop(0.3)).toBe(1);
    expect(niceTop(1180)).toBe(2000);
    expect(niceTop(9)).toBe(20);
    expect(axisTicks(4)).toEqual([0, 1, 2, 3, 4]);
    expect(percentLabel(2.5)).toBe("2.5%");
  });

  it("breaks a line over days without a value", () => {
    expect(runsOfDays([1, 2, null, 4])).toEqual([
      { start: 0, values: [1, 2] },
      { start: 3, values: [4] },
    ]);
  });

  it("joins points with curves that start where the line is", () => {
    expect(smoothPath([[0, 10]])).toBe("M0,10");
    expect(
      smoothPath([
        [0, 10],
        [10, 20],
      ]),
    ).toBe("M0,10 C5,10 5,20 10,20");
  });

  it("writes a day short", () => {
    expect(shortDate("2026-12-01")).toBe("1 Dec");
  });

  it("puts warnings first to fix and notes for later", () => {
    const groups = fixGroups([finding("info", "a"), finding("warn", "b"), finding("warn", "c")]);
    expect(groups.first.map((each) => each.message)).toEqual(["b", "c"]);
    expect(groups.later.map((each) => each.message)).toEqual(["a"]);
  });

  it("says which part of the cost is most of it, only when one is", () => {
    expect(costLead([{ label: "Log ingestion", share: 0.83 }])).toBe("Log ingestion is 83% of it.");
    expect(costLead([{ label: "Run time", share: 0.4 }])).toBe("");
    expect(costLead([])).toBe("");
  });
});

describe("spreadFlags", () => {
  it("keeps flags apart and inside the chart", () => {
    const starts = spreadFlags(
      [
        { centre: 900, width: 100 },
        { centre: 940, width: 80 },
      ],
      0,
      1000,
    );
    expect(starts[1]).toBe(920);
    expect((starts[0] ?? 0) + 100 + 4).toBeLessThanOrEqual(starts[1] ?? 0);
    expect(spreadFlags([{ centre: 10, width: 60 }], 0, 1000)).toEqual([0]);
  });
});
