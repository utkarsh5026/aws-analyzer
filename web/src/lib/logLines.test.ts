import { describe, expect, it } from "vitest";
import type { RunLine } from "../api/types";
import { bodyRows, keepsLine, levelBadge, linesText, problemWindow, reportChips, sinceStart } from "./logLines";

function line(level: string, body: string, overrides: Partial<RunLine> = {}): RunLine {
  return {
    time: "2026-11-28T10:00:00.812Z",
    text: body,
    matched: false,
    error: level === "error",
    report: level === "report",
    level,
    body,
    headline: body,
    shape: body,
    fields: [],
    numbers: null,
    failing: null,
    ...overrides,
  };
}

const RUN = [
  line("platform", "START RequestId: x Version: $LATEST"),
  line("info", "reading s3://acme-raw/incoming/orders-0412.csv"),
  line("info", "parsed rows"),
  line("info", "enriching"),
  line("error", "KeyError: 'customer_id'"),
  line("platform", "END RequestId: x"),
  line("report", "REPORT RequestId: x"),
];

describe("keepsLine", () => {
  it("keeps every line, the function's own, or only problems", () => {
    expect(RUN.filter((each) => keepsLine("all", each))).toHaveLength(7);
    expect(RUN.filter((each) => keepsLine("own", each)).map((each) => each.level)).toEqual([
      "info",
      "info",
      "info",
      "error",
    ]);
    expect(RUN.filter((each) => keepsLine("problems", each))).toHaveLength(1);
  });

  it("counts a warning as a problem", () => {
    expect(keepsLine("problems", line("warn", "s3 read slow"))).toBe(true);
  });
});

describe("sinceStart", () => {
  it("says how long after the run's start a line came", () => {
    expect(sinceStart("2026-11-28T10:00:00.812Z", "2026-11-28T10:00:00.000Z")).toBe("+812 ms");
    expect(sinceStart("2026-11-28T10:00:05.700Z", "2026-11-28T10:00:00.000Z")).toBe("+5.70 s");
  });

  it("marks start-up lines logged before the run began", () => {
    expect(sinceStart("2026-11-28T09:59:59.600Z", "2026-11-28T10:00:00.000Z")).toBe("before");
  });
});

describe("levelBadge", () => {
  it("names a line by its level, Lambda's lines by their own word", () => {
    expect(levelBadge(line("error", "x"))).toBe("ERROR");
    expect(levelBadge(line("platform", "START RequestId: x"))).toBe("START");
    expect(levelBadge(line("platform", "INIT_START Runtime Version: python:3.12"))).toBe("INIT_START");
    expect(levelBadge(line("report", "REPORT"))).toBe("REPORT");
    expect(levelBadge(line("platform", 'platform.start {"requestId": "x"}'))).toBe("START");
    expect(levelBadge(line("", "just text"))).toBe("");
  });
});

describe("problemWindow", () => {
  it("is the problem with two lines either side", () => {
    expect(problemWindow(RUN)).toEqual({ from: 2, to: 7 });
  });

  it("spans from the first problem to the last", () => {
    const lines = [
      line("warn", "slow"),
      line("info", "a"),
      line("info", "b"),
      line("error", "boom"),
      line("info", "c"),
    ];
    expect(problemWindow(lines, 1)).toEqual({ from: 0, to: 5 });
  });

  it("is null for a run without a problem", () => {
    expect(problemWindow([line("info", "fine")])).toBeNull();
  });
});

describe("bodyRows", () => {
  const traceback = [
    "KeyError: 'customer_id'",
    "Traceback (most recent call last):",
    '  File "/var/task/etl.py", line 42, in handler',
    "    record = enrich(row)",
    '  File "/var/task/etl.py", line 88, in enrich',
    '    cid = row["customer_id"]',
  ].join("\n");

  it("marks a traceback's frames and the failing one with its code", () => {
    const rows = bodyRows(traceback, { path: "etl.py", line: 88 });
    expect(rows.map((row) => row.kind)).toEqual(["text", "text", "frame", "code", "frame", "code"]);
    expect(rows.filter((row) => row.hot).map((row) => row.text.trim())).toEqual([
      'File "/var/task/etl.py", line 88, in enrich',
      'cid = row["customer_id"]',
    ]);
  });

  it("reads a Node.js stack too", () => {
    const rows = bodyRows("TypeError: x\n    at handler (/var/task/index.js:12:5)", { path: "index.js", line: 12 });
    expect(rows[1]).toEqual({ text: "    at handler (/var/task/index.js:12:5)", kind: "frame", hot: true });
  });

  it("reads a Node.js ES module's file:// frames", () => {
    const rows = bodyRows("TypeError: x\n    at buildReport (file:///var/task/index.mjs:42:31)", {
      path: "index.mjs",
      line: 42,
    });
    expect(rows[1]?.hot).toBe(true);
  });

  it("leaves plain text as one row a line", () => {
    expect(bodyRows("one\ntwo", null)).toEqual([
      { text: "one", kind: "text", hot: false },
      { text: "two", kind: "text", hot: false },
    ]);
  });
});

describe("reportChips", () => {
  it("says a REPORT line's numbers in words", () => {
    const numbers = { duration_ms: 812.4, billed_ms: 813, memory_mb: 1024, max_memory_mb: 301, init_ms: 412 };
    expect(reportChips(numbers)).toEqual([
      { label: "ran", value: "812 ms" },
      { label: "billed", value: "813 ms" },
      { label: "memory", value: "301 of 1,024 MB" },
      { label: "cold start", value: "412 ms" },
    ]);
  });

  it("leaves out what the line doesn't have", () => {
    const numbers = { duration_ms: 5700, billed_ms: null, memory_mb: null, max_memory_mb: null, init_ms: null };
    expect(reportChips(numbers)).toEqual([{ label: "ran", value: "5.70 s" }]);
  });
});

describe("linesText", () => {
  it("is each line's time and text, a line each", () => {
    expect(linesText([line("info", "a"), line("info", "b")])).toBe(
      "2026-11-28T10:00:00.812Z  a\n2026-11-28T10:00:00.812Z  b",
    );
  });
});
