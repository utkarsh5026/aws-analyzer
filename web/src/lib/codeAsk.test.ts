import { describe, expect, it } from "vitest";
import type { AgentTurn } from "../api/agent";
import type { PageCause } from "../api/errors";
import type { PageFocus } from "./askFocus";
import {
  answerAbout,
  answeredIn,
  changeFits,
  changeReplaces,
  changeRows,
  chipWords,
  failingLines,
  focusOnCode,
  indentStep,
  linesNamed,
  linesOfTurn,
  placeOf,
  readPlace,
} from "./codeAsk";

const FILE = ["def handler(event):", "    for row in rows:", "        db.insert(row)", "        table.put(row)"].join(
  "\n",
);
const turn = (number: number, focus: string[]) => ({ number, focus, thread: "t" }) as AgentTurn;

function cause(line: number, code: string, more: Partial<PageCause> = {}): PageCause {
  const example = `[ERROR] KeyError: 'id'\nTraceback:\n  File "/var/task/etl.py", line ${line}, in handler\n    ${code}`;
  const frame = { path: "etl.py", line, function: "handler", library: false };
  return { kind: "KeyError", message: "KeyError: 'id'", example, count: 19, frame, ...more } as PageCause;
}

describe("naming lines", () => {
  it("writes and reads the place a question carries", () => {
    const lines = { file: "src/etl.py", first: 19, last: 23 };
    expect(placeOf(lines)).toBe("src/etl.py:19-23");
    expect(readPlace("src/etl.py:19-23")).toEqual(lines);
    expect(readPlace("etl.py:22")).toEqual({ file: "etl.py", first: 22, last: 22 });
    expect(readPlace("orders-etl")).toBeNull();
    expect(chipWords(lines)).toBe("etl.py 19–23");
  });

  it("puts the lines in the page's focus in place of the file's line", () => {
    const parts = [
      { key: "function", value: "orders-etl", text: "orders-etl" },
      { key: "file", value: "old.py", text: "old.py" },
      { key: "line", value: "4", text: "line 4" },
    ];
    const focus = {
      service: "lambda_functions",
      kind: "function",
      region: "",
      parts,
      target: "",
      title: "",
    } as PageFocus;
    const about = focusOnCode(focus, "etl.py", { file: "etl.py", first: 2, last: 3 });
    expect(about.kind).toBe("code");
    expect(about.parts.map((part) => part.value)).toEqual(["orders-etl", "etl.py:2-3"]);
    expect(focusOnCode(focus, "etl.py", null).parts.map((part) => part.key)).toEqual(["function", "file"]);
  });
});

describe("answers about lines", () => {
  const turns = [turn(1, ["orders-etl", "etl.py:2-3"]), turn(2, ["orders-etl"]), turn(3, ["etl.py:2-3"])];

  it("finds where a file was asked about, and the newest answer there", () => {
    expect(linesOfTurn(turns[1] as AgentTurn)).toBeNull();
    expect(answeredIn(turns, "etl.py")).toEqual([{ file: "etl.py", first: 2, last: 3, count: 2 }]);
    expect(answeredIn(turns, "db.py")).toEqual([]);
    expect(answerAbout(turns, { file: "etl.py", first: 2, last: 3 })?.number).toBe(3);
    expect(answerAbout(turns, { file: "etl.py", first: 2, last: 4 })).toBeNull();
  });

  it("splits an answer where it names lines of the file", () => {
    expect(linesNamed("It stops on line 22, inside lines 19-23.", 26)).toEqual([
      { text: "It stops on ", lines: null },
      { text: "line 22", lines: { first: 22, last: 22 } },
      { text: ", inside ", lines: null },
      { text: "lines 19-23", lines: { first: 19, last: 23 } },
      { text: ".", lines: null },
    ]);
    expect(linesNamed("See line 90 of the log", 26)).toEqual([{ text: "See line 90 of the log", lines: null }]);
  });
});

describe("the lines that failed", () => {
  it("marks the line the traceback numbers while it holds the logged code", () => {
    expect(failingLines([cause(4, "table.put(row)")], "etl.py", FILE)).toEqual([
      { line: 4, label: "KeyError: 'id' · 19 times in 24 h", count: 19 },
    ]);
  });

  it("follows code that moved, and blames no line for code that's gone", () => {
    expect(failingLines([cause(41, "table.put(row)")], "etl.py", FILE)[0]?.line).toBe(4);
    expect(failingLines([cause(4, "row['id']")], "etl.py", FILE)).toEqual([]);
    expect(failingLines([cause(4, "table.put(row)")], "db.py", FILE)).toEqual([]);
    expect(failingLines([cause(4, "", { frame: null })], "etl.py", FILE)).toEqual([]);
  });

  it("keeps the most frequent cause of a line", () => {
    const rarer = cause(4, "table.put(row)", { count: 2, message: "Timeout", kind: "Timeout" });
    expect(failingLines([rarer, cause(4, "table.put(row)")], "etl.py", FILE)).toHaveLength(1);
    expect(failingLines([rarer, cause(4, "table.put(row)")], "etl.py", FILE)[0]?.count).toBe(19);
  });
});

describe("a suggested change", () => {
  const change = { function: "orders-etl", file: "etl.py", start: 2, why: "Skips bad rows" };
  const old = ["    for row in rows:", "        db.insert(row)"];

  it("leaves the lines it repeats as they are", () => {
    const now = [old[0] ?? "", "        if bad(row):", "            continue", old[1] ?? ""];
    const rows = changeRows({ ...change, old, new: now });
    expect(rows).toEqual({ removed: [], added: [{ after: 2, lines: [now[1], now[2]] }], end: 3 });
  });

  it("takes out what's replaced, and puts the new lines under it", () => {
    const rows = changeRows({ ...change, old, new: ["    db.insert_all(rows)"] });
    expect(rows).toEqual({ removed: [2, 3], added: [{ after: 3, lines: ["    db.insert_all(rows)"] }], end: 3 });
    expect(changeRows({ ...change, old, new: [] })).toEqual({ removed: [2, 3], added: [], end: 3 });
  });

  it("fits only the file it was read from", () => {
    expect(changeFits({ ...change, old, new: [] }, FILE)).toBe(true);
    expect(changeFits({ ...change, old, new: [] }, FILE.replace("db.insert", "db.add"))).toBe(false);
    expect(changeFits({ ...change, start: 4, old, new: [] }, FILE)).toBe(false);
    expect(changeReplaces({ ...change, old, new: [] })).toBe("lines 2–3");
  });
});

it("reads how deep a file's levels are", () => {
  expect(indentStep(FILE)).toBe(4);
  expect(indentStep("a:\n  b:\n    c: 1")).toBe(2);
  expect(indentStep("a = 1")).toBe(4);
});
