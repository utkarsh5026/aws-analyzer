import { describe, expect, it } from "vitest";
import type { AgentCase, SessionLine } from "../api/agent";
import {
  caseAbout,
  causeIssue,
  earlierOnes,
  investigationsOf,
  isCaseCall,
  issuesOf,
  standingMood,
  standingOf,
  standingWords,
  topLabel,
} from "./investigate";

const CALM = { headline: "All good", detail: "", tone: "ok" };
const BAD = { headline: "19 calls failed", detail: "The last today", tone: "bad" };

function session(id: string, about: string): SessionLine {
  const plain = { title: id, state: "done" as const, more: "", questions: 1, ahead: 0, job: "", seconds: 1 };
  return { id, about, ...plain, cost: null, updated: "", helpers: 0 };
}

describe("a page's problems", () => {
  it("are its findings, else its verdict when that's a warning", () => {
    expect(issuesOf([{ level: "info", message: "It logs a lot" }], BAD)).toEqual([
      { level: "info", text: "It logs a lot" },
    ]);
    expect(issuesOf([], BAD)).toEqual([{ level: "warn", text: "19 calls failed. The last today" }]);
    expect(issuesOf([], CALM)).toEqual([]);
  });

  it("are investigated, and a page without a warning looked at deeper", () => {
    expect(topLabel([{ level: "warn", text: "x" }])).toBe("Investigate");
    expect(topLabel([{ level: "info", text: "x" }])).toBe("Look deeper");
    expect(topLabel([])).toBe("Look deeper");
  });

  it("can be a cause from the logs", () => {
    const cause = { kind: "KeyError", message: "KeyError: 'id'", count: 19, state_says: "still failing" };
    expect(causeIssue(cause).text).toBe("KeyError happened 19 times in its logs, still failing: KeyError: 'id'");
    expect(causeIssue({ ...cause, count: 1 }).text).toContain("happened once in its logs");
  });
});

describe("a page's investigations", () => {
  const about = caseAbout("lambda_functions", "etl");
  const all = [session("b", about), session("x", "lambda_functions|etl"), session("a", about)];

  it("are found by a name the Ask drawer doesn't use", () => {
    expect(investigationsOf(all, about).map((each) => each.id)).toEqual(["b", "a"]);
    expect(earlierOnes(investigationsOf(all, about), "b").map((each) => each.id)).toEqual(["a"]);
  });
});

describe("how a case stands", () => {
  it("leaves Nim relieved, not cheering, once the cause is found", () => {
    expect(standingMood("looking")).toBe("working");
    expect(standingMood("found")).toBe("relieved");
  });

  it("was cut short when it still looks and nothing works on it", () => {
    const looking = { status: "looking" } as AgentCase;
    expect(standingOf(looking, true)).toBe("looking");
    expect(standingWords(standingOf(looking, false))).toBe("Stopped early");
    expect(standingOf({ status: "harmless" } as AgentCase, false)).toBe("harmless");
  });

  it("leaves the calls that only draw it out of the checks", () => {
    expect(isCaseCall({ name: "show_case" })).toBe(true);
    expect(isCaseCall({ name: "function_errors" })).toBe(false);
  });
});
