import { describe, expect, it } from "vitest";
import type { CallsLook, InvokeCall, InvokePage } from "../api/invoke";
import type { RunInfo } from "../api/types";
import {
  afterLook,
  barOf,
  clockOf,
  isGuess,
  NO_CALLS,
  onceAClick,
  oneStream,
  shownCall,
  standing,
  tookMs,
} from "./invokeCalls";

const T0 = Date.parse("2026-12-05T14:00:00Z");

function at(seconds: number): string {
  return new Date(T0 + seconds * 1000).toISOString();
}

function run(texts: [number, string][]): RunInfo {
  return { init_ms: null, lines: texts.map(([second, text]) => ({ time: at(second), text })) } as unknown as RunInfo;
}

function call(number: number, change: Partial<InvokeCall> = {}): InvokeCall {
  return {
    number,
    label: `Order ${number}`,
    event: "{}",
    qualifier: "$LATEST",
    dry_run: false,
    job: `job-${number}`,
    state: "running",
    asked_at: at(0),
    sent_at: at(0),
    ended_at: null,
    run: null,
    page: null,
    notes: [],
    ...change,
  };
}

function answered(number: number, sent: number, ended: number, ok = true): InvokeCall {
  const headline = ok ? "Worked: returned 200" : "Failed with KeyError: 'customer_id'";
  const page = { ok, init_ms: null, run: null, verdict: { headline } } as unknown as InvokePage;
  return call(number, { state: "answered", sent_at: at(sent), ended_at: at(ended), page });
}

function look(version: number, numbers: number[], calls: InvokeCall[], board = "b1"): CallsLook {
  return { board, version, now: at(0), at_once: 10, is_watched: false, numbers, calls };
}

describe("a look at the calls", () => {
  it("changes what changed, drops what was forgotten and keeps the server's clock", () => {
    const first = afterLook(NO_CALLS, look(2, [1, 2], [call(1), call(2)]), T0 - 500);
    expect(first.skew).toBe(500);
    const next = afterLook(first, look(4, [2, 3], [call(2, { state: "failed" }), call(3)]), T0);
    expect(next.list.map((each) => [each.number, each.state])).toEqual([
      [2, "failed"],
      [3, "running"],
    ]);
  });

  it("starts again with another board, and an older answer changes nothing", () => {
    const first = afterLook(NO_CALLS, look(5, [1, 2], [call(1), call(2)]), T0);
    expect(afterLook(first, look(3, [1], [call(1)]), T0)).toBe(first);
    expect(afterLook(first, look(1, [1], [call(1)], "b2"), T0).list).toHaveLength(1);
  });
});

describe("how they stand", () => {
  it("says what runs and waits, the newest failure and the longest one going", () => {
    const calls = [answered(1, 0, 1, false), call(2, { sent_at: at(1) }), call(3, { state: "waiting", sent_at: null })];
    expect(standing(calls, T0 + 10_000, 60)).toEqual({
      headline: "1 running, 1 waiting, 1 answered",
      failure: "Order 1: Failed with KeyError: 'customer_id'",
      rest: "Longest running: Order 2, 9 s of its 60 s timeout",
    });
  });

  it("says how many failed once they're over", () => {
    expect(standing([answered(1, 0, 1), answered(2, 0, 1, false)], T0, 60).headline).toBe("1 of 2 calls failed");
    expect(standing([answered(1, 0, 1), answered(2, 0, 1)], T0, 60).headline).toBe("All 2 calls worked");
    expect(standing([answered(1, 0, 1, false)], T0, 60).headline).toBe("It failed");
    expect(standing([call(1, { state: "cancelled", sent_at: null })], T0, 60).headline).toBe("Nothing was sent");
  });
});

describe("the clock", () => {
  it("covers the newest calls, and leaves out ones made long before", () => {
    const old = answered(1, 0, 2);
    const calls = [old, answered(2, 600, 604), call(3, { sent_at: at(602) })];
    const now = T0 + 610_000;
    const clock = clockOf(calls, now);
    expect(clock?.start).toBe(T0 + 600_000);
    expect(clock?.ticks).toEqual([0, 5, 10]);
    expect(clock && barOf(old, clock, now)).toBeNull();
    expect(clock && barOf(calls[2] as InvokeCall, clock, now)?.left).toBeCloseTo(2 / 10.8);
    expect(clockOf([call(1, { sent_at: null, state: "waiting" })], now)).toBeNull();
  });

  it("counts a call until it answers", () => {
    expect(tookMs(call(1), T0 + 1500)).toBe(1500);
    expect(tookMs(answered(1, 0, 2), T0 + 9000)).toBe(2000);
    expect(tookMs(call(1, { sent_at: null }), T0)).toBeNull();
  });
});

describe("the logs", () => {
  it("are one stream in the order they were written", () => {
    const first = call(1, {
      run: run([
        [1, "a"],
        [3, "c"],
      ]),
    });
    const calls = [first, call(2, { run: run([[2, "b"]]) })];
    expect(oneStream(calls).map((each) => `${each.call.number}${each.line.text}`)).toEqual(["1a", "2b", "1c"]);
    expect(isGuess(first, calls)).toBe(true);
    expect(isGuess(first, [first])).toBe(false);
  });

  it("show the only call there is, or the one picked, else all of them", () => {
    const calls = [call(1), call(2)];
    expect(shownCall(calls.slice(0, 1), null)?.number).toBe(1);
    expect(shownCall(calls, null)).toBeNull();
    expect(shownCall(calls, 2)?.number).toBe(2);
    expect(shownCall(calls, 9)).toBeNull();
  });
});

describe("a click that sends", () => {
  it("counts once when it's doubled, and works from the keyboard", () => {
    let sent = 0;
    const click = onceAClick(() => {
      sent += 1;
    });
    click({ detail: 1 });
    click({ detail: 2 });
    expect(sent).toBe(1);
    click({ detail: 0 });
    expect(sent).toBe(2);
  });
});
