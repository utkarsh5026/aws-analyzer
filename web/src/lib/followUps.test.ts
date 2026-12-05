import { describe, expect, it } from "vitest";
import type { AgentTurn } from "../api/agent";
import { followUpKey, followUpsOf, pickedFollowUp } from "./followUps";

function turn(more: Partial<AgentTurn>): AgentTurn {
  return { waiting: [], error: null, follow_ups: ["What changed?", "Who called it?"], ...more } as AgentTurn;
}

describe("followUpsOf", () => {
  it("offers the latest answer's questions", () => {
    const turns = [turn({ follow_ups: ["Old?"] }), turn({})];
    expect(followUpsOf(turns, false)).toEqual(["What changed?", "Who called it?"]);
  });

  it("offers none while the agent works, waits for a choice or went wrong", () => {
    expect(followUpsOf([turn({})], true)).toEqual([]);
    expect(followUpsOf([turn({ waiting: [{} as AgentTurn["waiting"][number]] })], false)).toEqual([]);
    expect(followUpsOf([turn({ error: "boom" })], false)).toEqual([]);
    expect(followUpsOf([], false)).toEqual([]);
  });

  it("reads a turn from before follow-ups as having none", () => {
    const { follow_ups: _, ...older } = turn({});
    expect(followUpsOf([older as AgentTurn], false)).toEqual([]);
  });
});

describe("followUpKey", () => {
  const empty = { isEmpty: true, count: 3, active: 0 };

  it("takes the picked question with Tab or the right arrow", () => {
    expect(followUpKey("Tab", empty)).toEqual({ kind: "take" });
    expect(followUpKey("ArrowRight", empty)).toEqual({ kind: "take" });
  });

  it("moves round the questions with the up and down arrows", () => {
    expect(followUpKey("ArrowDown", empty)).toEqual({ kind: "move", to: 1 });
    expect(followUpKey("ArrowUp", empty)).toEqual({ kind: "move", to: 2 });
    expect(followUpKey("ArrowDown", { ...empty, active: 2 })).toEqual({ kind: "move", to: 0 });
  });

  it("leaves the keys alone once something is typed, with a modifier, or with nothing offered", () => {
    expect(followUpKey("Tab", { ...empty, isEmpty: false })).toBeNull();
    expect(followUpKey("Tab", { ...empty, hasModifier: true })).toBeNull();
    expect(followUpKey("Tab", { ...empty, count: 0 })).toBeNull();
    expect(followUpKey("Enter", empty)).toBeNull();
  });
});

describe("pickedFollowUp", () => {
  it("keeps the pick in range", () => {
    expect(pickedFollowUp(["a", "b"], 1)).toBe("b");
    expect(pickedFollowUp(["a", "b"], 5)).toBe("b");
    expect(pickedFollowUp([], 0)).toBe("");
  });
});
