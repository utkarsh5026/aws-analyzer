import { describe, expect, it } from "vitest";
import type { RunField, RunInfo, RunLine, RunsPage } from "../api/types";
import {
  chipCounts,
  chipOf,
  groupRuns,
  liveAddress,
  memoryUsed,
  mergeRuns,
  queryNote,
  runGroupings,
  runOrders,
  runSummary,
  runsAddress,
  runTime,
  withField,
} from "./runs";

const LINE: RunLine = {
  time: "",
  text: "",
  matched: false,
  error: false,
  report: false,
  level: "",
  body: "",
  headline: "",
  shape: "",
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
  run("b", {
    status: "failed",
    error: { kind: "KeyError", summary: "KeyError: 'customer_id'", shape: "KeyError: 'customer_id'" },
  }),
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

  it("keeps the run held when only a part of it came again", () => {
    const whole = run("b", { status: "failed", lines: [LINE, LINE] });
    expect(mergeRuns([whole], [run("b", { status: "running", lines: [LINE] })])[0]?.status).toBe("failed");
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

describe("asking the runs' fields", () => {
  const field = (name: string, logged: boolean, runs = 5): RunField => ({ name, runs, about: "", kind: "", logged });
  const fields = [field("duration", false), field("rows", true), field("cacheKey", true, 0)];

  it("puts sort and grouping in the read's address", () => {
    const address = runsAddress("etl", { time: {}, search: "cold", request: "", sort: "-duration", group: "hour" });
    expect(address).toBe("api/lambda_functions/runs?name=etl&search=cold&sort=-duration&group_by=hour");
  });

  it("offers Lambda's orders and groupings, then the function's own fields that some run has", () => {
    const orders = runOrders(fields, "");
    expect(orders.map((order) => order.sort)).toContain("-rows");
    expect(orders.map((order) => order.sort)).not.toContain("-cacheKey");
    expect(runGroupings(fields, "").map((grouping) => grouping.field)).toEqual([
      "",
      "error_type",
      "status",
      "version",
      "hour",
      "day",
      "cold",
      "rows",
    ]);
    expect(runOrders(fields, "-gone").at(-1)).toEqual({ label: "-gone", sort: "-gone" });
  });

  it("says what a query did, why it wasn't read, or the field meant", () => {
    const page = (query: RunsPage["query"]) => ({ query }) as RunsPage;
    const base = { text: "duration > 5s", kept: 3, read: 70, problem: "", unknown: [] };
    expect(queryNote(page(null))).toBe("");
    expect(queryNote(page(base))).toBe("Query: 3 of 70 runs match duration > 5s.");
    expect(queryNote(page({ ...base, problem: "duration can't be '5x'" }))).toBe(
      "Not read as a query: duration can't be '5x'",
    );
    expect(queryNote(page({ ...base, unknown: [{ field: "duraton", meant: "duration" }] }))).toBe(
      "No run has a field duraton: did you mean duration?",
    );
  });

  it("keeps a picked group's runs, and adds a field to the box", () => {
    const runs = [run("a"), run("b"), run("c")];
    const groups = [{ value: "KeyError", runs: 2, failed: 2, cold: 0, median_ms: 1, slowest_ms: 2, keys: ["a", "c"] }];
    expect(groupRuns(runs, groups, "KeyError").map((each) => each.key)).toEqual(["a", "c"]);
    expect(groupRuns(runs, groups, "")).toHaveLength(3);
    expect(withField("", "rows")).toBe("rows ");
    expect(withField("cold ", "rows")).toBe("cold and rows ");
  });
});
