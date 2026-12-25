import { describe, expect, it } from "vitest";
import type { ErrorsPage, PageCause } from "../api/errors";
import {
  causeRows,
  chartColumns,
  columnOf,
  deployMarks,
  errorsAddress,
  errorsTally,
  failedIn,
  laneDots,
  linesIn,
  orderedRange,
  pickedCause,
  rangeLabel,
  runAddress,
  sourceAddress,
  stateTone,
  windowOf,
} from "./errors";

function cause(kind: string, state: string): PageCause {
  return {
    kind,
    message: `${kind}: blanked`,
    example: kind,
    count: 1,
    first: "2026-11-28T00:00:00Z",
    last: "2026-11-28T03:00:00Z",
    times: [],
    versions: ["7"],
    request_ids: [],
    state,
    state_says: "",
    means: [],
    steps: [],
    frame: null,
    search: kind,
  };
}

function page(overrides: Partial<ErrorsPage> = {}): ErrorsPage {
  return {
    function: { name: "orders-etl", region: "us-east-1", timeout: 30, last_modified: null, package_type: "Zip" },
    since: "2026-11-28T00:00:00Z",
    until: "2026-11-28T04:00:00Z",
    verdict: { headline: "", detail: "", tone: "bad" },
    causes: [cause("KeyError", "new"), cause("Timeout", "stopped")],
    chart: {
      starts: ["2026-11-28T00:00:00Z", "2026-11-28T01:00:00Z", "2026-11-28T02:00:00Z", "2026-11-28T03:00:00Z"],
      period: 3600,
      calls: [100, 120, 90, 110],
      failed: [0, 2, 5, 9],
      lanes: [
        [0, 1, 3, 6],
        [2, 0, 0, 0],
      ],
    },
    pattern: "",
    newest: [],
    fates: [],
    findings: [],
    metrics: null,
    versions: [],
    errors_found: 12,
    truncated: false,
    covered_from: null,
    answers: [],
    errors: {},
    fate_errors: {},
    ...overrides,
  };
}

describe("the chart", () => {
  it("has a column per period, no counts read as zero", () => {
    expect(chartColumns(page())[2]).toEqual({ index: 2, start: "2026-11-28T02:00:00Z", calls: 90, failed: 5 });
    const blind = page({ chart: { ...page().chart, calls: null, failed: null } });
    expect(chartColumns(blind)[0]).toMatchObject({ calls: 0, failed: 0 });
  });

  it("puts a dot where a cause logged a line, in the cause's lane", () => {
    expect(laneDots(page())).toEqual([
      { index: 1, lane: 0, lines: 1 },
      { index: 2, lane: 0, lines: 3 },
      { index: 3, lane: 0, lines: 6 },
      { index: 0, lane: 1, lines: 2 },
    ]);
  });

  it("finds the column a moment falls in, none outside it", () => {
    expect(columnOf(page(), "2026-11-28T02:30:00Z")).toBe(2);
    expect(columnOf(page(), "2026-11-27T23:59:00Z")).toBeNull();
    expect(columnOf(page(), "2026-11-28T04:00:00Z")).toBeNull();
  });

  it("marks published versions inside the window, and a change that wasn't one", () => {
    const versions = [
      { version: "6", last_modified: "2026-11-20T00:00:00Z", description: "" },
      { version: "7", last_modified: "2026-11-28T01:10:00Z", description: "" },
    ];
    expect(deployMarks(page({ versions }))).toEqual([{ index: 1, label: "v7", at: "2026-11-28T01:10:00Z" }]);
    const changed = page({ versions, function: { ...page().function, last_modified: "2026-11-28T03:05:00Z" } });
    expect(deployMarks(changed).map((mark) => mark.label)).toEqual(["v7", "changed"]);
    const sameColumn = page({ versions, function: { ...page().function, last_modified: "2026-11-28T01:20:00Z" } });
    expect(deployMarks(sameColumn).map((mark) => mark.label)).toEqual(["v7"]);
  });
});

describe("a range dragged across the chart", () => {
  it("is in order whichever way the drag went", () => {
    expect(orderedRange(3, 1)).toEqual({ from: 1, to: 3 });
    expect(orderedRange(1, 3)).toEqual({ from: 1, to: 3 });
  });

  it("counts each cause's lines and the failed calls inside it", () => {
    expect(linesIn([1, 2, 3, 4], null)).toBe(10);
    expect(linesIn([1, 2, 3, 4], { from: 1, to: 2 })).toBe(5);
    const rows = causeRows(page(), { from: 2, to: 3 });
    expect(rows.map((row) => [row.cause.kind, row.lines])).toEqual([
      ["KeyError", 9],
      ["Timeout", 0],
    ]);
    expect(failedIn(page(), { from: 2, to: 3 })).toBe(14);
    expect(failedIn(page(), null)).toBe(16);
  });

  it("says what it covers, to the end of its last column", () => {
    const label = rangeLabel(chartColumns(page()), { from: 1, to: 2 }, 3600);
    expect(label).toMatch(/^\d\d:\d\d to \d\d:\d\d$/);
    expect(rangeLabel(chartColumns(page()), { from: 7, to: 9 }, 3600)).toBe("");
  });
});

describe("the address and what it reads", () => {
  it("takes any window it can read, one stretch only, else the default", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(windowOf({ since: "90d" }, now)).toEqual({ kind: "recent", since: "90d" });
    expect(windowOf({ since: "2026-11-03", until: "2026-11-09" }, now)).toEqual({
      kind: "span",
      from: "2026-11-03",
      to: "2026-11-09",
    });
    expect(windowOf({ days: "2026-11-09" }, now)).toEqual({ kind: "recent", since: "24h" });
    expect(windowOf({}, now)).toEqual({ kind: "recent", since: "24h" });
  });

  it("keeps the picked cause inside the list", () => {
    expect(pickedCause("1", 2)).toBe(1);
    expect(pickedCause("5", 2)).toBe(0);
    expect(pickedCause("x", 2)).toBe(0);
  });

  it("gives each state its tone", () => {
    expect([stateTone("new"), stateTone("still failing"), stateTone("stopped")]).toEqual(["bad", "warn", ""]);
  });

  it("names the reads with the function and its options escaped", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(errorsAddress("orders etl", { kind: "recent", since: "7d" }, now)).toBe(
      "api/lambda_functions/functions/orders%20etl/errors?since=7d",
    );
    expect(errorsAddress("etl", { kind: "span", from: "2026-11-03", to: "2026-11-09" }, now)).toBe(
      "api/lambda_functions/functions/etl/errors?since=2026-11-03T00%3A00%3A00Z&until=2026-11-10T00%3A00%3A00Z",
    );
    expect(sourceAddress("etl", "lib/app.py", 88)).toBe(
      "api/lambda_functions/functions/etl/source?file=lib%2Fapp.py&line=88",
    );
    expect(runAddress("etl", "8f5c")).toBe("api/lambda_functions/runs?name=etl&request_id=8f5c");
  });
});

describe("the strip", () => {
  it("counts the events lost, the causes still failing and the newest error", () => {
    const fate = { outcome: "lost", source: "S3 bucket acme-uploads", headline: "", says: "", basis: "", place: "" };
    const tally = errorsTally(
      page({
        fates: [
          { ...fate, count: 8 },
          { ...fate, outcome: "kept", count: 2 },
        ],
      }),
    );
    expect(tally).toEqual({ lost: 8, stillFailing: 1, lastError: "2026-11-28T03:00:00Z" });
  });
});
