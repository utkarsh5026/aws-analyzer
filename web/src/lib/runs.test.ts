import { describe, expect, it } from "vitest";
import type { RunInfo, RunLine } from "../api/types";
import {
  chipCounts,
  chipOf,
  liveAddress,
  memoryUsed,
  mergeRuns,
  runSummary,
  runsAddress,
  runTime,
  stepRun,
} from "./runs";

const LINE: RunLine = {
  time: "",
  text: "",
  matched: false,
  error: false,
  report: false,
  level: "",
  body: "",
  fields: [],
  numbers: null,
  failing: null,
};

function run(key: string, overrides: Partial<RunInfo> = {}): RunInfo {
  return {
    key,
    request_id: key,
    stream: "",
    version: null,
    status: "ok",
    start: "2026-11-28T10:00:00Z",
    end: "2026-11-28T10:00:01Z",
    cold: false,
    duration_ms: 850,
    billed_ms: 851,
    memory_mb: 1024,
    max_memory_mb: 312,
    init_ms: null,
    error: null,
    lines: [
      { ...LINE, text: "START RequestId: x", level: "platform", body: "START RequestId: x" },
      { ...LINE, text: "reading orders", level: "info", body: "reading orders" },
    ],
    ...overrides,
  };
}

const runs = [
  run("a"),
  run("b", { status: "failed", error: { kind: "KeyError", summary: "KeyError: 'customer_id'" } }),
  run("c", { status: "timeout", cold: true }),
];

describe("the chips over the runs", () => {
  it("count the runs each keeps", () => {
    expect(chipCounts(runs)).toEqual({ all: 3, failed: 2, timeout: 1, logged: 0, cold: 1 });
  });

  it("keep All for a key there isn't", () => {
    expect(chipOf("nope").key).toBe("all");
    expect(runs.filter(chipOf("failed").keeps).map((each) => each.key)).toEqual(["b", "c"]);
  });
});

describe("a run in words", () => {
  it("says its run time and memory", () => {
    expect(runTime(850.4)).toBe("850 ms");
    expect(runTime(5702.61)).toBe("5.70 s");
    expect(runTime(null)).toBe("—");
    expect(memoryUsed(runs[0] as RunInfo)).toBe("312 of 1,024 MB");
    expect(memoryUsed(run("d", { memory_mb: null }))).toBe("");
  });

  it("says what made it fail, else its first line of its own", () => {
    expect(runSummary(runs[1] as RunInfo)).toBe("KeyError: 'customer_id'");
    expect(runSummary(runs[0] as RunInfo)).toBe("reading orders");
  });
});

describe("stepping through the runs", () => {
  it("finds the run before and after, none past either end", () => {
    expect(stepRun(runs, "b", 1)?.key).toBe("c");
    expect(stepRun(runs, "b", -1)?.key).toBe("a");
    expect(stepRun(runs, "c", 1)).toBeNull();
    expect(stepRun(runs, "zz", 1)).toBeNull();
  });
});

describe("the read", () => {
  it("names the function, the window and the search, or the request ID", () => {
    expect(runsAddress("etl", { time: {}, search: "", request: "" })).toBe("api/lambda_functions/runs?name=etl");
    expect(runsAddress("etl", { time: { since: "24h" }, search: "KeyError", request: "" })).toBe(
      "api/lambda_functions/runs?name=etl&since=24h&search=KeyError",
    );
    expect(runsAddress("etl", { time: {}, search: "x", request: "r1" })).toBe(
      "api/lambda_functions/runs?name=etl&request_id=r1",
    );
    expect(runsAddress("etl", { time: { days: "2026-11-09,2026-11-27" }, search: "", request: "" })).toBe(
      "api/lambda_functions/runs?name=etl&days=2026-11-09%2C2026-11-27",
    );
  });
});

describe("mergeRuns", () => {
  const older = run("a", { start: "2026-11-28T10:00:00Z" });
  const going = run("b", { start: "2026-11-28T10:05:00Z", status: "running", duration_ms: null });

  it("adds a new run and keeps the newest first", () => {
    const newest = run("c", { start: "2026-11-28T10:09:00Z" });
    expect(mergeRuns([going, older], [newest]).map((each) => each.key)).toEqual(["c", "b", "a"]);
  });

  it("replaces a run that came again with its new lines", () => {
    const ended = run("b", { start: "2026-11-28T10:05:00Z", status: "ok", duration_ms: 1200 });
    const merged = mergeRuns([going, older], [ended]);
    expect(merged).toHaveLength(2);
    expect(merged[0]?.status).toBe("ok");
  });

  it("leaves the runs as they were when nothing came", () => {
    const shown = [going, older];
    expect(mergeRuns(shown, [])).toBe(shown);
  });
});

describe("liveAddress", () => {
  it("names the function in the live stream's address", () => {
    expect(liveAddress("orders etl")).toBe("api/live/lambda_functions/lines?name=orders+etl");
  });
});
