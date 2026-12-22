import { describe, expect, it } from "vitest";
import type { StateLine } from "../api/stepfunctions";
import { matchingStates, riskMarks, stateAtLine, stateText, writtenStates } from "./definition";

const TEXT = `{
  "StartAt": "Each",
  "States": {
    "Each": {
      "Type": "Map",
      "ItemProcessor": {
        "States": {
          "Resize": {
            "Type": "Task"
          }
        }
      },
      "Next": "Done"
    },
    "Done": {
      "Type": "Succeed"
    }
  }
}`;

function state(name: string, first: number, last: number, more: Partial<StateLine> = {}): StateLine {
  return {
    name,
    kind: "",
    does: "",
    calls: [],
    limits: [],
    tone: "",
    why: "",
    first_line: first,
    last_line: last,
    ...more,
  } as unknown as StateLine;
}

const EACH = state("Each", 4, 14, { kind: "Map state" });
const RESIZE = state("Resize", 8, 10, { kind: "Lambda: Invoke", does: "λ thumbnailer", tone: "warn", why: "no Retry" });
const DONE = state("Done", 15, 17);
const STATES = [EACH, DONE, RESIZE];

describe("writtenStates", () => {
  it("lists them as they're written, without the ones that have no lines", () => {
    const names = writtenStates([...STATES, state("Lost", 0, 0)]).map((each) => each.name);
    expect(names).toEqual(["Each", "Resize", "Done"]);
  });
});

describe("stateAtLine", () => {
  it("names the innermost state, and none on the workflow's own lines", () => {
    expect(stateAtLine(STATES, 5)?.name).toBe("Each");
    expect(stateAtLine(STATES, 9)?.name).toBe("Resize");
    expect(stateAtLine(STATES, 13)?.name).toBe("Each");
    expect(stateAtLine(STATES, 2)).toBeUndefined();
  });
});

describe("matchingStates", () => {
  it("keeps the states with every word in their name, kind or what they call", () => {
    expect(matchingStates(STATES, "lambda THUMB")).toEqual([RESIZE]);
    expect(matchingStates(STATES, " ")).toEqual(STATES);
    expect(matchingStates(STATES, "nothing")).toEqual([]);
  });
});

describe("stateText", () => {
  it("is the state's own lines, without its margin or the comma after it", () => {
    expect(stateText(TEXT, RESIZE)).toBe('"Resize": {\n  "Type": "Task"\n}');
    expect(stateText(TEXT, EACH).split("\n").at(-1)).toBe("}");
    expect(JSON.parse(`{${stateText(TEXT, EACH)}}`).Each.Next).toBe("Done");
  });
});

describe("riskMarks", () => {
  it("marks the first line of each risky state with why, and its limits or where its fix is", () => {
    const [mark] = riskMarks(STATES);
    expect(mark).toMatchObject({ line: 8, kind: "warn", label: "No Retry" });
    expect(mark?.detail).toContain("Fix first");
    expect(riskMarks([{ ...RESIZE, limits: ["Waits 5m.", "Cap it."] }])[0]?.detail).toBe("Waits 5m. Cap it.");
  });
});
