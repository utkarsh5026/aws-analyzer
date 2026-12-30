import { describe, expect, it } from "vitest";
import type { InvokePage } from "../api/invoke";
import {
  byteWords,
  checkEvent,
  eventFileProblem,
  eventFileText,
  formatEvent,
  qualifierMenu,
  shareOf,
  shortRequest,
  timeSplit,
} from "./invoke";

function page(overrides: Partial<InvokePage> = {}): InvokePage {
  return {
    function: "orders-etl",
    region: "us-east-1",
    qualifier: "$LATEST",
    version: "$LATEST",
    request_id: "5c2bd1c6-0000-4000-8000-000000000000",
    dry_run: false,
    ok: true,
    function_error: "",
    status_code: 200,
    verdict: { headline: "Worked: returned 200 in 418 ms", detail: "", tone: "ok" },
    started: "2026-12-05T14:02:11Z",
    round_trip_s: 1.2,
    duration_ms: 418,
    billed_ms: 419,
    init_ms: 312,
    memory_mb: 128,
    max_memory_mb: 70,
    timeout_s: 60,
    cost: 0.0000012,
    answer: { statusCode: 200 },
    answer_bytes: 17,
    answer_is_json: true,
    event_bytes: 2,
    run: null,
    logs_from: "tail",
    whole_log: true,
    findings: [],
    passing: [],
    trace: null,
    command: "aws lambda invoke ...",
    errors: {},
    ...overrides,
  };
}

describe("the event typed", () => {
  it("sends {} when it's empty, and JSON as it is", () => {
    expect(checkEvent("", 100)).toEqual({ ok: true, bytes: 2, problem: "" });
    expect(checkEvent('{"order_id": 42}', 100).ok).toBe(true);
  });

  it("says why it can't be sent", () => {
    expect(checkEvent("{order_id: }", 100).problem).toMatch(/^Not JSON yet: /);
    expect(checkEvent(`"${"x".repeat(2000)}"`, 1024).problem).toBe("2.0 KB: Lambda takes at most 1.0 KB");
  });

  it("takes a file Lambda can take, as written without its byte order mark", () => {
    expect(eventFileProblem("order.json", 512, 1024)).toBe("");
    expect(eventFileProblem("big.json", 2048, 1024)).toBe("big.json is 2.0 KB: Lambda takes at most 1.0 KB");
    expect(eventFileText('\uFEFF{"a": 1}')).toBe('{"a": 1}');
    expect(eventFileText('{"a": 1}\n')).toBe('{"a": 1}\n');
  });

  it("is pretty-printed only when it's JSON", () => {
    expect(formatEvent('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(formatEvent('{"id":12345678901234567890}')).toBe('{\n  "id": 12345678901234567890\n}');
    expect(formatEvent("{a")).toBe("{a");
  });
});

describe("a call", () => {
  it("splits its round trip into the way there, the start-up and the handler", () => {
    expect(timeSplit(page()).map((part) => [part.key, Math.round(part.ms)])).toEqual([
      ["trip", 470],
      ["start", 312],
      ["handler", 418],
    ]);
    expect(timeSplit(page({ init_ms: null })).map((part) => part.key)).toEqual(["trip", "handler"]);
    expect(timeSplit(page({ duration_ms: null }))).toEqual([]);
    expect(timeSplit(page({ round_trip_s: 0.5 })).map((part) => part.key)).toEqual(["start", "handler"]);
  });

  it("has words for its numbers", () => {
    expect(byteWords(900)).toBe("900 B");
    expect(byteWords(2048)).toBe("2.0 KB");
    expect(shortRequest("5c2bd1c6-0000")).toBe("5c2bd1c6");
    expect(shareOf(70, 128)).toBeCloseTo(0.547, 2);
    expect(shareOf(null, 128)).toBeNull();
    expect(shareOf(200, 128)).toBe(1);
  });
});

describe("what a call can run", () => {
  it("is the code now, then the aliases with where each points, then the versions", () => {
    const menu = qualifierMenu([
      { name: "$LATEST", kind: "latest", version: "$LATEST" },
      { name: "live", kind: "alias", version: "2" },
      { name: "2", kind: "version", version: "2" },
    ]);
    expect(menu.map((group) => group.title)).toEqual(["", "Aliases", "Versions"]);
    expect(menu[1]?.options[0]).toMatchObject({ value: "live", sign: "version 2", short: "live → version 2" });
    expect(qualifierMenu([{ name: "$LATEST", kind: "latest", version: "$LATEST" }])).toHaveLength(1);
  });
});
