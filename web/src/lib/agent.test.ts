import { describe, expect, it } from "vitest";
import type { AgentCall, AgentNumbers, AgentTurn } from "../api/agent";
import {
  applyStep,
  callsByRef,
  distinctServices,
  greeting,
  markRefs,
  money,
  numberCards,
  planProgress,
  seconds,
  serviceLook,
  startWork,
  stepsLine,
  troubleOf,
  workCalls,
} from "./agent";

function call(key: string, state: AgentCall["state"] = "run", ref = 0): AgentCall {
  return {
    key,
    ref,
    within: 0,
    name: "function_errors",
    call: "function_errors('etl')",
    code: "",
    words: "reading etl's errors",
    services: ["lambda", "logs"],
    reads: [],
    state,
    seconds: 1.2,
    summary: "",
    error: null,
    refused: null,
    covered: "",
    next: [],
    result: null,
    result_cut: false,
    waiting: null,
  };
}

const NUMBERS: AgentNumbers = {
  calls: 3,
  failed: 1,
  aws_reads: 1240,
  blocked: 0,
  tokens: 12000,
  model_calls: 4,
  cost: 0.0042,
  aws_cost: 0,
  seconds: 74,
  operations: {},
};

describe("applyStep", () => {
  it("adds the model's words and each call, and replaces a call's line as it goes on", () => {
    let work = startWork("Which Lambda failed?");
    work = applyStep(work, { kind: "thinking", text: "Checking health first." });
    work = applyStep(work, { kind: "tool", call: call("a") });
    work = applyStep(work, { kind: "tool", call: call("b") });
    work = applyStep(work, { kind: "tool_done", call: call("a", "ok", 2) });
    expect(work.items.map((item) => item.kind)).toEqual(["thinking", "call", "call"]);
    expect(workCalls(work).map((each) => [each.key, each.state])).toEqual([
      ["a", "ok"],
      ["b", "run"],
    ]);
  });

  it("keeps the plan as it stands now, and ignores empty words", () => {
    let work = applyStep(startWork("q"), { kind: "plan", plan: [{ text: "check", status: "in_progress" }] });
    work = applyStep(work, { kind: "thinking", text: "" });
    expect(work.plan).toHaveLength(1);
    expect(work.items).toHaveLength(0);
  });
});

describe("services", () => {
  it("shows a known service by its icon and any other by its letters", () => {
    expect(serviceLook("lambda").icon).toBe("lambda");
    expect(serviceLook("elasticloadbalancing")).toEqual({ title: "elasticloadbalancing", icon: "", letters: "EL" });
  });

  it("counts Bedrock's clients as one Bedrock", () => {
    expect(distinctServices(["bedrock", "bedrock-agent-runtime", "s3", "s3"])).toEqual(["bedrock", "s3"]);
  });
});

describe("citations", () => {
  it("reads the refs a marker names", () => {
    expect(markRefs("[2]")).toEqual([2]);
    expect(markRefs("[2, 5]")).toEqual([2, 5]);
    expect(markRefs("[3][4]")).toEqual([3, 4]);
  });

  it("finds a call by its ref across the conversation", () => {
    const turn = { calls: [call("a", "ok", 1)] } as AgentTurn;
    const found = callsByRef([turn], [call("b", "ok", 2)]);
    expect(found.get(1)?.key).toBe("a");
    expect(found.get(2)?.key).toBe("b");
  });
});

describe("words", () => {
  it("says the plan's progress", () => {
    const plan = [
      { text: "a", status: "completed" as const },
      { text: "b", status: "in_progress" as const },
      { text: "c", status: "pending" as const },
    ];
    expect(planProgress(plan)).toEqual({ done: 1, total: 3, now: "b" });
  });

  it("writes amounts and times", () => {
    expect(money(0.0042)).toBe("$0.0042");
    expect(money(0.0001)).toBe("<$0.001");
    expect(money(1.2)).toBe("$1.20");
    expect(seconds(4.24)).toBe("4.2s");
    expect(seconds(65)).toBe("1m 05s");
  });

  it("tones the cards a warning or a refusal is about", () => {
    const cards = numberCards(NUMBERS);
    expect(cards[0]).toEqual({ label: "Tool calls", value: "3 (1 failed)", tone: "warn" });
    expect(cards[3]?.value).toBe("≈ $0.0042");
    expect(numberCards({ ...NUMBERS, cost: null })[3]?.value).toBe("unknown");
  });

  it("names the steps, their services and the time", () => {
    expect(stepsLine([call("a"), call("b")], 4.2)).toBe("2 steps across AWS Lambda, CloudWatch Logs · 4.2s");
  });

  it("says what went wrong first", () => {
    expect(troubleOf({ error: "boom", stopped: "error" } as AgentTurn)).toBe("boom");
    expect(troubleOf({ error: null, stopped: "tool_calls" } as AgentTurn)).toContain("tool calls");
    expect(troubleOf({ error: null, stopped: null } as AgentTurn)).toBe("");
  });

  it("greets by the hour", () => {
    expect(greeting(8)).toBe("Good morning");
    expect(greeting(14)).toBe("Good afternoon");
    expect(greeting(21)).toBe("Good evening");
  });
});
