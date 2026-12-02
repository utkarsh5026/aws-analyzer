import { describe, expect, it } from "vitest";
import type { LineMark, PageFile } from "../api/code";
import { fileScore, filesWarned, findFiles, markCounts, marksIn, readGoTo, withoutTab, withTab } from "./codeEditor";

const files: PageFile[] = [
  { path: "orders/handler.py", size: 900, kind: "own" },
  { path: "orders/parse.py", size: 400, kind: "own" },
  { path: "dateutil/parser/_parser.py", size: 50_000, kind: "library" },
  { path: "sparse.py", size: 10, kind: "own" },
  { path: ".env", size: 20, kind: "secret" },
];

const mark = (file: string, line: number, kind: LineMark["kind"]): LineMark => ({
  file,
  line,
  kind,
  label: kind,
  detail: "",
});

describe("the editor's Go to box", () => {
  it("reads a file, a file and a line, or a line alone", () => {
    expect(readGoTo(" pars ")).toEqual({ query: "pars", line: 0 });
    expect(readGoTo("parse.py:12")).toEqual({ query: "parse.py", line: 12 });
    expect(readGoTo(":40")).toEqual({ query: "", line: 40 });
  });

  it("scores a name's start before its middle, its path and its letters in order", () => {
    expect(fileScore("orders/parse.py", "pars")).toBeLessThan(fileScore("sparse.py", "pars"));
    expect(fileScore("sparse.py", "pars")).toBeLessThan(fileScore("orders/parse.py", "orders"));
    expect(fileScore("orders/handler.py", "ohp")).toBeGreaterThan(fileScore("orders/handler.py", "orders"));
    expect(fileScore("orders/handler.py", "zzz")).toBe(-1);
  });

  it("finds its own files first and never a secrets file", () => {
    expect(findFiles(files, "pars").map((file) => file.path)).toEqual([
      "orders/parse.py",
      "sparse.py",
      "dateutil/parser/_parser.py",
    ]);
    expect(findFiles(files, "env")).toEqual([]);
    expect(findFiles(files, "", 2).map((file) => file.path)).toEqual(["sparse.py", "orders/parse.py"]);
  });
});

describe("the editor's tabs", () => {
  it("adds a file once and drops the oldest past the most", () => {
    expect(withTab(["a.py"], "a.py")).toEqual(["a.py"]);
    expect(withTab(["a.py", "b.py"], "c.py", 2)).toEqual(["b.py", "c.py"]);
  });

  it("shows a neighbour when the tab shown is closed", () => {
    expect(withoutTab(["a.py", "b.py", "c.py"], "b.py", "b.py")).toEqual({ tabs: ["a.py", "c.py"], shown: "c.py" });
    expect(withoutTab(["a.py", "b.py"], "b.py", "b.py")).toEqual({ tabs: ["a.py"], shown: "a.py" });
    expect(withoutTab(["a.py", "b.py"], "a.py", "b.py")).toEqual({ tabs: ["b.py"], shown: "b.py" });
    expect(withoutTab(["a.py"], "a.py", "a.py")).toEqual({ tabs: [], shown: "" });
  });
});

describe("the marks on a file's lines", () => {
  const marks = [mark("b.py", 9, "aws"), mark("a.py", 20, "warn"), mark("a.py", 3, "aws"), mark("a.py", 4, "info")];

  it("keeps one file's, in line order", () => {
    expect(marksIn(marks, "a.py").map((each) => each.line)).toEqual([3, 4, 20]);
  });

  it("says which files have a warning and counts each kind", () => {
    expect([...filesWarned(marks)]).toEqual(["a.py"]);
    expect(markCounts(marksIn(marks, "a.py"))).toEqual({ aws: 1, warn: 1, info: 1 });
  });
});
