import { describe, expect, it } from "vitest";
import type { ComparedStep, ExecutionComparison, PageExecution, StateRuns } from "../api/stepfunctions";
import {
  barWidth,
  besideMenu,
  compareAddress,
  differenceTone,
  drawnMenu,
  longestOf,
  opensOnDifferences,
  pickable,
  referenceOf,
  runsWords,
} from "./compareExecutions";

const EXPRESS = "arn:aws:states:us-east-1:123456789012:express:thumbs:rsz-1:0a1b";

function runs(overrides: Partial<StateRuns> = {}): StateRuns {
  return { count: 1, seconds: 4, retries: 0, error: "", unfinished: false, ...overrides };
}

function step(kind: string, seconds = 1): ComparedStep {
  return { state: `S${seconds}`, depth: 0, this: runs({ seconds }), other: null, kind, words: "" };
}

function execution(name: string, arn = `arn:aws:states:us-east-1:1:execution:m:${name}`): PageExecution {
  const ended = { start: null, stop: null, seconds: 1, error: "", cause: "", redrives: 0 };
  return { name, arn, status: "SUCCEEDED", ...ended };
}

describe("compareAddress", () => {
  it("names what's beside it only when one is picked", () => {
    const ask = { machine: "orders", execution: { name: "ord-1", arn: "" }, other: "" };
    expect(compareAddress(ask)).toBe("api/stepfunctions/compare?machine=orders&ref=ord-1&days=7");
    expect(compareAddress({ ...ask, other: "ord-2", days: { days: 30 } })).toBe(
      "api/stepfunctions/compare?machine=orders&ref=ord-1&days=30&other=ord-2",
    );
  });

  it("says when an Express execution started, where its lines are", () => {
    const asked = { name: "rsz-1", arn: EXPRESS, start: "2026-12-18T10:00:00Z" };
    expect(compareAddress({ machine: "thumbs", execution: asked, other: "" })).toContain("&started=2026-12-18T10");
    expect(referenceOf(execution("rsz-1", EXPRESS))).toBe(EXPRESS);
    expect(referenceOf(execution("ord-1"))).toBe("ord-1");
  });
});

describe("pickable", () => {
  it("keeps the one beside it when it's older than the list goes", () => {
    const [one, old] = [execution("one"), execution("old")];
    expect(pickable([one], old)).toEqual([one, old]);
    expect(pickable([one], one)).toEqual([one]);
    expect(pickable([one], null)).toEqual([one]);
  });
});

describe("the menus of executions", () => {
  const failed = { ...execution("bad"), status: "FAILED" };

  it("offer the last that succeeded by itself, then the others with how each ended", () => {
    const found = { other: execution("good"), others: [execution("good"), failed] } as ExecutionComparison;
    const [usual, others] = besideMenu(found, "");
    expect(usual?.options[0]).toMatchObject({ value: "", note: "good", short: "The last that succeeded: good" });
    expect(others?.options.map((each) => each.note)).toEqual(["succeeded · 1.0 s", "failed · 1.0 s"]);
    expect(besideMenu(found, "good")[0]?.options[0]?.note).toBe("Before this one");
  });

  it("put the ones that failed first when the flow is drawn for one", () => {
    const titles = drawnMenu([execution("good"), failed]).map((group) => [group.title, group.options[0]?.value]);
    expect(titles).toEqual([
      ["Didn't succeed", "bad"],
      ["Succeeded or running", "good"],
    ]);
  });
});

describe("a state's words and tone", () => {
  it("says how it ran", () => {
    expect(runsWords(null)).toBe("—");
    expect(runsWords(runs())).toBe("4.0 s");
    expect(runsWords(runs({ retries: 2 }))).toBe("4.0 s, 3 tries");
    expect(runsWords(runs({ count: 3 }))).toBe("4.0 s over 3 runs");
    expect(runsWords(runs({ error: "KeyError" }))).toBe("failed after 4.0 s");
    expect(runsWords(runs({ unfinished: true, seconds: 0 }))).toBe("never finished");
  });

  it("marks what stopped it, then what slowed it", () => {
    expect(
      ["failed", "unfinished", "retried", "slower", "same", "not_reached"].map((kind) => differenceTone(step(kind))),
    ).toEqual(["bad", "bad", "warn", "warn", "idle", ""]);
  });
});

describe("the table", () => {
  it("draws bars against the longest state", () => {
    const steps = [step("same", 2), step("same", 8)];
    expect(longestOf(steps)).toBe(8);
    expect(barWidth(runs({ seconds: 2 }), 8)).toBe(25);
    expect(barWidth(null, 8)).toBe(0);
    expect(barWidth(runs({ unfinished: true }), 8)).toBe(0);
    expect(barWidth(runs({ seconds: 0 }), 0)).toBe(0);
  });

  it("opens on what differs only when there are many states", () => {
    const many = Array.from({ length: 20 }, (_, index) => step("same", index));
    expect(opensOnDifferences(many)).toBe(false);
    expect(opensOnDifferences([...many, step("slower")])).toBe(true);
    expect(opensOnDifferences([step("slower")])).toBe(false);
  });
});
