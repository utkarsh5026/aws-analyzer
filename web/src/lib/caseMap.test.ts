import { describe, expect, it } from "vitest";
import type { AgentCase, CaseStep } from "../api/agent";
import { caseColumns, caseWires, changedLines } from "./caseMap";

function step(id: string, role: CaseStep["role"] = "step", is_guess = false): CaseStep {
  return { id, title: id, detail: [], kind: "other", role, when: "", evidence: [], is_guess };
}

function links(...pairs: string[]): AgentCase["links"] {
  return pairs.map((pair) => ({ from: pair[0] ?? "", to: pair[1] ?? "", says: "" }));
}

function columns(steps: CaseStep[], between: AgentCase["links"]): string[][] {
  return caseColumns({ steps, links: between }).map((column) => column.map((each) => each.id));
}

describe("caseColumns", () => {
  it("puts each step after everything that leads to it", () => {
    const steps = [step("a"), step("b"), step("c"), step("d")];
    expect(columns(steps, links("ab", "bd", "ad", "ac"))).toEqual([["a"], ["b", "c"], ["d"]]);
  });

  it("cuts a loop rather than follow it", () => {
    expect(
      columns([step("a"), step("b")], links("ab", "ba"))
        .flat()
        .sort(),
    ).toEqual(["a", "b"]);
  });

  it("reads from cause to effect without links", () => {
    expect(columns([step("e", "effect"), step("c", "cause")], [])).toEqual([["c"], ["e"]]);
    expect(columns([], [])).toEqual([]);
  });
});

describe("caseWires", () => {
  it("marks a link to or from a guess", () => {
    const steps = [step("a", "cause", true), step("b"), step("c")];
    expect(caseWires({ steps, links: links("ab", "bc") }).map((wire) => wire.tone)).toEqual(["warn", "bad"]);
  });
});

describe("changedLines", () => {
  it("lists what goes, then what comes", () => {
    expect(changedLines("a", "b\nc")).toEqual([
      { sign: "-", text: "a" },
      { sign: "+", text: "b" },
      { sign: "+", text: "c" },
    ]);
    expect(changedLines("", "b")).toEqual([{ sign: "+", text: "b" }]);
  });
});
