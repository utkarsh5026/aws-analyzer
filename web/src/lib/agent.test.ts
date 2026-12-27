import { describe, expect, it } from "vitest";
import type { AgentCall, AgentNumbers, AgentTurn } from "../api/agent";
import {
  applyStep,
  callsByRef,
  canRetry,
  distinctServices,
  helperDoing,
  markRefs,
  money,
  numbersLine,
  planProgress,
  runningTasks,
  seconds,
  serviceLook,
  servicesOf,
  servicesWords,
  startWork,
  trailOf,
  troubleOf,
  type WorkItem,
  workBlocks,
  workCalls,
  workedLine,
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
    helper: null,
  };
}

function helper(key: string, ref: number, state: AgentCall["state"]): AgentCall {
  return { ...call(key, state, ref), helper: { title: "Lambda", services: [], task: `Read ${key}`, conclusion: "" } };
}

/** A step, words, two helpers side by side (the first done, the second at work) and a step still running. */
const HELPED: WorkItem[] = [
  { kind: "call", call: call("first", "ok", 1) },
  { kind: "thinking", text: "I'll give each to a helper." },
  { kind: "call", call: helper("h1", 2, "ok") },
  { kind: "call", call: helper("h2", 3, "run") },
  { kind: "call", call: { ...call("a", "ok", 4), within: 2 } },
  { kind: "call", call: { ...call("b", "ok", 5), within: 3 } },
  { kind: "call", call: { ...call("c", "run", 6), within: 3 } },
  { kind: "call", call: call("d", "run", 7) },
];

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
    expect(serviceLook("elasticbeanstalk")).toEqual({
      title: "elasticbeanstalk",
      icon: "",
      letters: "EL",
      drawing: "",
      colour: "",
    });
    expect(serviceLook("logs")).toMatchObject({ drawing: "logs", colour: "#E7157B" });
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

  it("tones the parts of the numbers line a warning or a refusal is about", () => {
    const parts = numbersLine(NUMBERS);
    expect(parts[0]).toEqual({ text: "3 steps (1 failed)", tone: "warn" });
    expect(parts[1]).toEqual({ text: "1,240 AWS reads", tone: "" });
    expect(parts[3]?.text).toBe("≈ $0.0042 for the model");
    expect(numbersLine({ ...NUMBERS, cost: null })[3]?.text).toBe("model cost unknown");
    expect(numbersLine({ ...NUMBERS, calls: 8 }, 2)[0]?.text).toBe("6 steps (1 failed)");
  });

  it("says how long the work took, how many calls it made and how many went wrong", () => {
    expect(workedLine([call("a", "ok"), call("b", "ok")], 4.2)).toBe("Worked for 4.2s · 2 steps");
    expect(workedLine([call("a", "err"), call("b", "off")], 4.2)).toBe(
      "Worked for 4.2s · 2 steps · 1 failed · 1 not run",
    );
    expect(workedLine([helper("h", 1, "ok"), call("a", "ok")], 4.2)).toBe("Worked for 4.2s · 1 step · 1 helper");
    expect(workedLine([], 1)).toBe("Answered in 1.0s without looking anything up");
  });

  it("lists the services some calls read, each once", () => {
    expect(servicesOf([call("a"), { ...call("b"), services: ["s3", "logs"] }])).toEqual(["lambda", "logs", "s3"]);
  });

  it("keeps the thoughts watched in their place, each call as the answer left it, and calls not watched last", () => {
    const watched: WorkItem[] = [
      { kind: "thinking", text: "First the health." },
      { kind: "call", call: call("a", "run") },
      { kind: "call", call: call("gone", "run") },
    ];
    const trail = trailOf([call("a", "ok", 1), call("b", "ok", 2)], watched);
    expect(trail.map((item) => (item.kind === "call" ? `${item.call.key}:${item.call.state}` : item.text))).toEqual([
      "First the health.",
      "a:ok",
      "b:ok",
    ]);
    expect(trailOf([call("a", "ok", 1)]).length).toBe(1);
  });

  it("puts each helper's steps under it, beside the helpers started with it", () => {
    const blocks = workBlocks(HELPED);
    expect(blocks.map((block) => block.kind)).toEqual(["steps", "message", "helpers", "steps"]);
    const helpers = blocks[2]?.kind === "helpers" ? blocks[2].helpers : [];
    expect(helpers.map((helper) => [helper.call.key, helper.steps.map((step) => step.key)])).toEqual([
      ["h1", ["a"]],
      ["h2", ["b", "c"]],
    ]);
    expect(workBlocks([{ kind: "call", call: { ...call("lost", "ok", 9), within: 4 } }])[0]?.kind).toBe("steps");
  });

  it("lists what runs now, helpers first with what each is doing", () => {
    const running = runningTasks(HELPED);
    expect(running.map((task) => [task.key, task.isHelper, task.title, task.doing])).toEqual([
      ["h2", true, "Read h2", "Reading etl's errors"],
      ["d", false, "Reading etl's errors", ""],
    ]);
    expect(runningTasks([])).toEqual([]);
    expect(helperDoing([])).toBe("Getting started");
    expect(helperDoing([call("a", "ok")])).toBe("Thinking over what it found");
  });

  it("says what went wrong first", () => {
    expect(troubleOf({ error: "boom", stopped: "error" } as AgentTurn)).toBe("boom");
    expect(troubleOf({ error: null, stopped: "tool_calls" } as AgentTurn)).toContain("budget (steps)");
    expect(troubleOf({ error: null, stopped: null } as AgentTurn)).toBe("");
  });

  it("offers to ask again only the newest answer that failed", () => {
    const failed = { error: "ReadTimeoutError: ...", stopped: "error", waiting: [] } as unknown as AgentTurn;
    const fine = { error: null, stopped: null, waiting: [] } as unknown as AgentTurn;
    const stopped = { error: "boom", stopped: "stopped", waiting: [] } as unknown as AgentTurn;
    const paused = { error: "boom", stopped: "error", waiting: [{}] } as unknown as AgentTurn;
    expect(canRetry(failed, [fine, failed])).toBe(true);
    expect(canRetry(failed, [failed, fine])).toBe(false);
    expect(canRetry(fine, [fine])).toBe(false);
    expect(canRetry(stopped, [stopped])).toBe(false);
    expect(canRetry(paused, [paused])).toBe(false);
  });

  it("names a question's services short, each once", () => {
    expect(servicesWords(["lambda", "logs", "lambda"])).toBe("Lambda · CloudWatch Logs");
    expect(servicesWords(["s3", "bedrock-runtime", "bedrock"])).toBe("S3 · Bedrock");
    expect(servicesWords([])).toBe("");
  });
});
