import { describe, expect, it } from "vitest";
import type { FailedExecution, FailureCase } from "../api/stepfunctions";
import { chartWindow, daySpan, failureRoute, failuresAddress, pickedCase, placeIn, redriveCommands } from "./failures";

function execution(name: string, redrive = ""): FailedExecution {
  return { name, arn: `arn:${name}`, status: "FAILED", start: "2026-12-20T10:00:00Z", seconds: 2, redrive };
}

function failure(key: string, executions: FailedExecution[] = []): FailureCase {
  const [state = "", error = ""] = key.split("|");
  return {
    key,
    state,
    error,
    title: `${state} fails with ${error}`,
    cause: "",
    count: executions.length,
    share: 1,
    times: [],
    is_recent: true,
    steps: [],
    retry_rule: "",
    function: "",
    request_id: "",
    executions,
  };
}

describe("the Failures tab's addresses", () => {
  it("reads a state machine's failures over the page's days", () => {
    expect(failuresAddress("orders", { days: 7 })).toBe("api/stepfunctions/failures/orders?days=7");
  });

  it("keeps the cause picked and the days", () => {
    expect(failureRoute("orders", "Load|KeyError", { days: 30 })).toBe(
      "#/stepfunctions/@machine/orders?tab=failures&since=30d&cause=Load%7CKeyError",
    );
  });
});

describe("pickedCase", () => {
  const cases = [failure("Load|KeyError"), failure("Charge|Timeout")];

  it("opens the one named, else the first", () => {
    expect(pickedCase(cases, "Charge|Timeout")?.key).toBe("Charge|Timeout");
    expect(pickedCase(cases, "Gone|Error")?.key).toBe("Load|KeyError");
    expect(pickedCase([], "")).toBeUndefined();
  });
});

describe("the chart's window", () => {
  const today = { day: "2026-12-22", started: 5, unsuccessful: 1 };
  const tab = { since: "2026-12-21T12:00:00Z", read_at: "2026-12-22T12:00:00Z", daily: [today] };

  it("starts at the earlier of the window and CloudWatch's first day", () => {
    expect(chartWindow(tab)[0]).toBe(Date.parse("2026-12-21T12:00:00Z"));
    const earlier = { ...tab, daily: [{ ...today, day: "2026-12-21" }] };
    expect(chartWindow(earlier)[0]).toBe(Date.parse("2026-12-21T00:00:00Z"));
    expect(chartWindow({ ...tab, daily: [] })[0]).toBe(Date.parse(tab.since));
  });

  it("ends today's bar at the present", () => {
    expect(daySpan(chartWindow(tab), today)).toEqual([0.5, 1]);
  });

  it("keeps a moment outside the window on its edge", () => {
    expect(placeIn([0, 10], 5)).toBe(0.5);
    expect(placeIn([0, 10], 50)).toBe(1);
  });
});

describe("redriveCommands", () => {
  it("has a line per execution that can be redriven", () => {
    const both = failure("Load|KeyError", [execution("a", "redrive a"), execution("b"), execution("c", "redrive c")]);
    expect(redriveCommands(both)).toBe("redrive a\nredrive c");
  });
});
