import { describe, expect, it } from "vitest";
import type { TimeSplitBlock } from "./apiGatewayTypes";
import { timeSplitRows } from "./timeSplit";

const BLOCK: TimeSplitBlock = {
  kind: "time_split",
  title: "Where the slowest call's 1.0s went",
  total_ms: 1000,
  total_text: "1.0s",
  parts: [
    { part: "authorizer", ms: 100, text: "100 ms", start_ms: 0, tone: "" },
    { part: "integration", ms: 850, text: "850 ms", start_ms: 100, tone: "bad" },
    { part: "API Gateway", ms: 50, text: "50 ms", start_ms: 950, tone: "" },
  ],
  notes: [],
};

describe("timeSplitRows", () => {
  it("puts each part where it happened, named in plain words", () => {
    const rows = timeSplitRows(BLOCK);
    expect(rows.map((row) => row.name)).toEqual(["The authorizer", "The backend", "API Gateway itself"]);
    expect(rows.map((row) => [row.left, row.width])).toEqual([
      [0, 10],
      [10, 85],
      [95, 5],
    ]);
    expect(rows[1]).toMatchObject({ text: "850 ms", share: "85%", tone: "bad" });
  });

  it("never draws past the end of the call", () => {
    const parts = [{ part: "integration", ms: 1200, text: "1.2s", start_ms: 100, tone: "" }];
    expect(timeSplitRows({ ...BLOCK, parts })[0]?.width).toBe(90);
  });

  it("has no rows when the call's time isn't known", () => {
    expect(timeSplitRows({ ...BLOCK, total_ms: 0 })).toEqual([]);
  });
});
