import { describe, expect, it } from "vitest";
import type { ExecutionView, FlowEdge, FlowLayout, FlowNode, StepDetail } from "../api/stepfunctions";
import { beatAt, captionAt, marksAt, type Replay, replayedSeconds, replayOf, tokensAt } from "./replay";

function node(name: string, y: number, more: Partial<FlowNode> = {}): FlowNode {
  return { name, type: "Task", x: 0, y, width: 200, height: 60, inner: [], parent: "", depth: 0, ...more } as FlowNode;
}

function edge(source: string, target: string, from: number, to: number): FlowEdge {
  const points: [number, number][] = [
    [100, from],
    [100, to],
  ];
  return { source, target, kind: "next", label: "", points, label_at: null };
}

const LAYOUT: FlowLayout = {
  nodes: [
    node("Load", 100),
    node("Each", 220, { inner: ["Resize"] }),
    node("Resize", 260, { parent: "Each", depth: 1 }),
  ],
  edges: [edge("(start)", "Load", 40, 100), edge("Load", "Each", 160, 220), edge("Each", "(end)", 340, 400)],
  pills: [node("(start)", 0), node("(end)", 400)],
  start: "Load",
  width: 200,
  height: 460,
};

function step(index: number, name: string, offset: number, seconds: number | null, more: Partial<StepDetail> = {}) {
  return { index, name, type: "Task", depth: 0, status: "ok", offset, seconds, attempts: [], error: "", ...more };
}

function attempt(number: number, outcome: string, offset: number, seconds: number, error = "") {
  return { number, outcome, offset, seconds, error, cause: "", request_id: "" };
}

function view(status: string, seconds: number, steps: object[]): ExecutionView {
  const marks = { states: { Load: "ok", Each: "ok", Resize: "ok" }, notes: { Load: "2 tries" }, taken: [], seconds };
  return { execution: { status }, marks, steps, steps_left_out: 0 } as unknown as ExecutionView;
}

const RAN = view("SUCCEEDED", 40, [
  step(0, "Load", 0.01, 4, {
    attempts: [attempt(1, "failed", 0.01, 1, "Throttled"), attempt(2, "ok", 3, 1.01)],
  }),
  step(1, "Each", 4.02, 35.9, { type: "Map" }),
  step(2, "Resize", 4.03, 30, { depth: 1 }),
  step(3, "Resize", 4.03, 35, { depth: 1 }),
]);

function played(from: ExecutionView): Replay {
  const replay = replayOf(from, LAYOUT);
  if (!replay) throw new Error("nothing to replay");
  return replay;
}

function visit(replay: Replay, name: string) {
  const found = replay.visits.find((each) => each.name === name);
  if (!found) throw new Error(`no visit to ${name}`);
  return found;
}

describe("replayOf", () => {
  it("is nothing for an execution with no step read", () => {
    expect(replayOf(view("RUNNING", 0, []), LAYOUT)).toBeNull();
  });

  it("goes along the arrow from the state before, one token carrying on", () => {
    const replay = played(RAN);
    expect(visit(replay, "Load").source).toBe("(start)");
    expect(visit(replay, "Each").source).toBe("Load");
    expect(visit(replay, "Load").gone).toBe(visit(replay, "Each").from);
  });

  it("ends at End when it succeeded, and where it stopped when it didn't", () => {
    expect(played(RAN).visits.at(-1)?.name).toBe("(end)");
    const failed = played(view("FAILED", 2, [step(0, "Load", 0, 2, { status: "failed", error: "KeyError" })]));
    expect(tokensAt(failed, failed.length).map((token) => token.mood)).toEqual(["fallen"]);
    expect(captionAt(failed, failed.length)).toBe("Load failed: KeyError");
  });

  it("plays hours in seconds and keeps the real time on its clock", () => {
    const long = played(view("SUCCEEDED", 7200, [step(0, "Load", 0, 7200)]));
    expect(long.length).toBeLessThan(6000);
    expect(replayedSeconds(long, long.length)).toBe(7200);
  });

  it("stays short for an execution of a hundred steps", () => {
    const steps = Array.from({ length: 150 }, (_, index) => step(index, "Load", index, 1));
    const replay = played(view("SUCCEEDED", 150, steps));
    expect(replay.length).toBeLessThan(26_000);
    expect(replay.leftOut).toBe(30);
  });

  it("leaves a step that's still running at work, and falls over in one that timed out", () => {
    const steps = [step(0, "Load", 0, null, { status: "running" })];
    const running = played(view("RUNNING", 5, steps));
    expect(tokensAt(running, running.length)[0]?.mood).toBe("work");
    const stopped = played(view("TIMED_OUT", 5, steps));
    expect(tokensAt(stopped, stopped.length)[0]?.mood).toBe("fallen");
    expect(captionAt(stopped, stopped.length)).toBe("Load was still running when the execution was stopped");
  });
});

describe("a moment of a replay", () => {
  const replay = played(RAN);
  const load = visit(replay, "Load");

  it("has the token on its way, then on the state", () => {
    const [setsOff] = tokensAt(replay, load.from);
    expect([setsOff?.y, setsOff?.mood]).toEqual([40, "go"]);
    expect(tokensAt(replay, load.enter)[0]?.y).toBe(100);
  });

  it("jumps from state to state when nothing may glide", () => {
    const halfway = (load.from + load.enter) / 2;
    expect(tokensAt(replay, halfway, false)[0]?.y).toBe(40);
    expect(tokensAt(replay, halfway)[0]?.y).toBeGreaterThan(40);
  });

  it("stumbles on a failed try, waits, and says which try runs", () => {
    const [first, second] = load.tries;
    expect(tokensAt(replay, (first?.end ?? 0) + 1)[0]?.mood).toBe("stumble");
    const beforeAgain = (second?.start ?? 0) - 1;
    expect(tokensAt(replay, beforeAgain)[0]?.mood).toBe("wait");
    expect(captionAt(replay, beforeAgain)).toBe("Load: try 1 failed (Throttled), waiting to try again");
    expect(captionAt(replay, (second?.start ?? 0) + 1)).toBe("Load is running, try 2");
  });

  it("puts a Map's iterations side by side, beside the Map's own token", () => {
    const inside = visit(replay, "Resize").enter + 1;
    const tokens = tokensAt(replay, inside);
    expect(tokens).toHaveLength(3);
    expect(new Set(tokens.map((token) => `${token.x}.${token.y}`)).size).toBe(3);
    expect(captionAt(replay, inside)).toBe("Resize is running, 2 of them at once");
  });

  it("colours only what's been reached, and everything once it's over", () => {
    const early = marksAt(replay, RAN.marks, load.enter);
    expect(early.states).toMatchObject({ Load: "running", Each: "skip", Resize: "skip" });
    expect(early.taken).toEqual([["(start)", "Load"]]);
    const late = marksAt(replay, RAN.marks, replay.length);
    expect(late.states).toMatchObject(RAN.marks.states);
    expect(late.notes).toEqual(RAN.marks.notes);
  });

  it("counts its beats so the graph is drawn again only when something changes", () => {
    expect(beatAt(replay, -1)).toBe(0);
    expect(beatAt(replay, replay.length)).toBe(replay.beats.length);
  });
});
