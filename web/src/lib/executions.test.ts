import { describe, expect, it } from "vitest";
import type { PageExecution, StepDetail } from "../api/stepfunctions";
import {
  chartDots,
  chipCounts,
  dataSize,
  dayTicks,
  executionAddress,
  executionsAddress,
  filterExecutions,
  isUnsuccessful,
  jsonOf,
  pickedExecution,
  pickedStep,
  retriesOf,
  stepThrough,
  timeRange,
  timeTicks,
  toneOf,
  tookSeconds,
  tookShare,
  yOfSeconds,
} from "./executions";

const NOW = Date.parse("2026-12-21T12:00:00Z");

function execution(name: string, status: string, settings: Partial<PageExecution> = {}): PageExecution {
  return {
    name,
    arn: `arn:aws:states:us-east-1:1:execution:orders:${name}`,
    status,
    start: "2026-12-21T10:00:00Z",
    stop: null,
    seconds: 5,
    error: "",
    cause: "",
    redrives: 0,
    ...settings,
  };
}

function step(index: number, status: string, settings: Partial<StepDetail> = {}): StepDetail {
  return {
    index,
    name: `Step${index}`,
    type: "Task",
    depth: 0,
    status,
    offset: index,
    seconds: 1,
    attempts: [],
    function: "",
    request_id: "",
    input: "",
    output: "",
    cut: false,
    error: "",
    cause: "",
    items: null,
    calls: [],
    again: null,
    ...settings,
  };
}

const LIST = [
  execution("run-1", "RUNNING", { seconds: null, start: "2026-12-21T11:59:00Z" }),
  execution("run-2", "SUCCEEDED"),
  execution("run-3", "FAILED", { error: "KeyError", cause: "missing order_id" }),
  execution("run-4", "TIMED_OUT"),
  execution("run-5", "ABORTED"),
];

describe("addresses", () => {
  it("names the machine and the window", () => {
    expect(executionsAddress("order pipeline", { days: 7 })).toBe(
      "api/stepfunctions/executions/order%20pipeline?days=7",
    );
  });

  it("reads one execution by its ARN and when it started", () => {
    const address = executionAddress("orders", LIST[1] as PageExecution);
    expect(address).toContain("machine=orders");
    expect(address).toContain("ref=arn%3Aaws%3Astates");
    expect(address).toContain("started=2026-12-21T10%3A00%3A00Z");
  });
});

describe("statuses", () => {
  it("counts failed, timed out and aborted as unsuccessful", () => {
    expect(["FAILED", "TIMED_OUT", "ABORTED"].every(isUnsuccessful)).toBe(true);
    expect(isUnsuccessful("SUCCEEDED")).toBe(false);
    expect(isUnsuccessful("RUNNING")).toBe(false);
  });

  it("tones each status", () => {
    expect(toneOf("FAILED")).toBe("bad");
    expect(toneOf("timed out")).toBe("bad");
    expect(toneOf("ABORTED")).toBe("warn");
    expect(toneOf("ok")).toBe("ok");
    expect(toneOf("RUNNING")).toBe("run");
  });
});

describe("the list", () => {
  it("counts what each chip keeps", () => {
    expect(chipCounts(LIST)).toEqual({ all: 5, failed: 3, running: 1, succeeded: 1 });
  });

  it("filters by chip and every word of the search", () => {
    expect(filterExecutions(LIST, "failed", "").map((each) => each.name)).toEqual(["run-3", "run-4", "run-5"]);
    expect(filterExecutions(LIST, "all", "keyerror order").map((each) => each.name)).toEqual(["run-3"]);
    expect(filterExecutions(LIST, "nonsense", "").length).toBe(5);
  });

  it("picks the one named, else the newest that didn't succeed", () => {
    expect(pickedExecution(LIST, "run-2")?.name).toBe("run-2");
    expect(pickedExecution(LIST, (LIST[4] as PageExecution).arn)?.name).toBe("run-5");
    expect(pickedExecution(LIST, "")?.name).toBe("run-3");
    expect(pickedExecution(LIST, "gone")?.name).toBe("run-3");
    expect(pickedExecution([], "")).toBeUndefined();
  });

  it("steps to the next and the previous", () => {
    const second = LIST[1] as PageExecution;
    expect(stepThrough(LIST, second, 1)?.name).toBe("run-3");
    expect(stepThrough(LIST, second, -1)?.name).toBe("run-1");
    expect(stepThrough(LIST, LIST[0] as PageExecution, -1)).toBeUndefined();
  });

  it("gives every bar at least a sliver", () => {
    expect(tookShare(execution("x", "SUCCEEDED", { seconds: 0 }), 100, NOW)).toBe(0.015);
    expect(tookShare(execution("x", "SUCCEEDED", { seconds: 50 }), 100, NOW)).toBe(0.5);
    expect(tookShare(execution("x", "SUCCEEDED"), 0, NOW)).toBe(0);
  });
});

describe("steps", () => {
  it("opens on the step named, else the failed one with tries, else the last unfinished", () => {
    const steps = [step(0, "ok"), step(1, "failed"), step(2, "failed", { attempts: [] }), step(3, "ok")];
    expect(pickedStep(steps, "3")?.index).toBe(3);
    expect(pickedStep(steps, "")?.index).toBe(1);
    const timedOut = [step(0, "ok"), step(1, "ended"), step(2, "running"), step(3, "ok")];
    expect(pickedStep(timedOut, "")?.index).toBe(2);
    expect(pickedStep([step(0, "ok"), step(1, "ok")], "")?.index).toBe(0);
  });

  it("counts retries as the tries before the last", () => {
    const tries = [
      { number: 1, outcome: "failed", offset: 0, seconds: 1, error: "", cause: "", request_id: "" },
      { number: 2, outcome: "ok", offset: 2, seconds: 1, error: "", cause: "", request_id: "" },
    ];
    expect(retriesOf(step(0, "ok", { attempts: tries }))).toBe(1);
    expect(retriesOf(step(0, "ok"))).toBe(0);
  });

  it("reads JSON, and nothing else", () => {
    expect(jsonOf('{"a": 1}')).toEqual({ a: 1 });
    expect(jsonOf("not json")).toBeUndefined();
    expect(jsonOf("  ")).toBeUndefined();
    expect(dataSize("")).toBe("none");
    expect(dataSize('{"a": 1, "b": 2}')).toBe("2 keys");
    expect(dataSize("[1]")).toBe("1 item");
    expect(dataSize("null")).toBe("1 value");
    expect(dataSize('{"a": cut sh')).toBe("text");
  });
});

describe("the chart", () => {
  it("measures a running execution up to now", () => {
    expect(tookSeconds(LIST[0] as PageExecution, NOW)).toBe(60);
    expect(tookSeconds(execution("x", "RUNNING", { seconds: null, start: null }), NOW)).toBe(0);
  });

  it("spans whole decades around the times", () => {
    expect(
      timeRange([execution("x", "SUCCEEDED", { seconds: 3 }), execution("y", "FAILED", { seconds: 250 })], NOW),
    ).toEqual([1, 600]);
    expect(timeRange([], NOW)).toEqual([1, 10]);
  });

  it("puts the longest at the top on a log scale", () => {
    expect(yOfSeconds(600, [1, 600], 200)).toBe(0);
    expect(yOfSeconds(1, [1, 600], 200)).toBe(200);
    expect(yOfSeconds(10_000, [1, 600], 200)).toBe(0);
    expect(timeTicks([1, 600], 200).map((tick) => tick.label)).toEqual(["1 s", "10 s", "1 min", "10 min"]);
    expect(timeTicks([1, 864_000], 140).map((tick) => tick.label)).not.toContain("1 day");
  });

  it("places each execution by when it started", () => {
    const dots = chartDots(LIST, { width: 700, height: 200, days: 7, now: NOW });
    expect(dots).toHaveLength(5);
    expect(dots[0]?.x).toBeCloseTo(700, 0);
    expect(dots[2]?.tone).toBe("bad");
  });

  it("puts a tick at each midnight, fewer over many days", () => {
    expect(dayTicks(7, NOW, 700)).toHaveLength(7);
    expect(dayTicks(7, NOW, 700)[0]?.label).toBe("15 Dec");
    expect(dayTicks(90, NOW, 700).length).toBeLessThanOrEqual(8);
  });
});
