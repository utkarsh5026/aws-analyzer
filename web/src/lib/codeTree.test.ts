import { describe, expect, it } from "vitest";
import type { PageFile } from "../api/code";
import {
  byFile,
  foundRanges,
  isName,
  languageOf,
  markFound,
  openAtFirst,
  openTo,
  toggled,
  treeRows,
  withoutLastBreak,
} from "./codeTree";

const files: PageFile[] = [
  { path: "app.py", size: 120, kind: "own" },
  { path: "lib/store.py", size: 300, kind: "own" },
  { path: "lib/sql/queries.sql", size: 50, kind: "other" },
  { path: "requests/__init__.py", size: 900, kind: "library" },
  { path: "requests/api.py", size: 400, kind: "library" },
  { path: ".env", size: 20, kind: "secret" },
];

const names = (rows: { path: string }[]) => rows.map((row) => row.path);

describe("the Code tab's tree", () => {
  it("opens the function's own folders and folds the libraries", () => {
    const open = openAtFirst(files, "app.py");
    expect([...open]).toEqual(["lib"]);
    const rows = treeRows(files, open);
    expect(names(rows)).toEqual(["lib", "lib/sql", "lib/store.py", "requests", ".env", "app.py"]);
    const requests = rows.find((row) => row.path === "requests");
    expect(requests).toMatchObject({ isFolder: true, isOpen: false, kind: "library", files: 2, size: 1300 });
    expect(rows.find((row) => row.path === "lib/store.py")?.depth).toBe(1);
  });

  it("opens and shuts a folder, and opens the way to a file", () => {
    const open = toggled(new Set(["lib"]), "requests");
    expect(names(treeRows(files, open))).toContain("requests/api.py");
    expect(toggled(open, "requests").has("requests")).toBe(false);
    expect([...openTo(new Set(), "lib/sql/queries.sql")].sort()).toEqual(["lib", "lib/sql"]);
  });

  it("filters to the files whose path holds the text, with their folders open", () => {
    const rows = treeRows(files, new Set(), "API");
    expect(names(rows)).toEqual(["requests", "requests/api.py"]);
    expect(rows[0]).toMatchObject({ isOpen: true, files: 1, size: 400 });
    expect(treeRows(files, new Set(), "nothing")).toEqual([]);
  });
});

describe("the Code tab's file view", () => {
  it("highlights a file by its extension", () => {
    expect(languageOf("app.py")).toBe("python");
    expect(languageOf("src/index.MJS")).toBe("javascript");
    expect(languageOf("types.d.ts")).toBe("typescript");
    expect(languageOf("template.yml")).toBe("yaml");
    expect(languageOf("Makefile")).toBe("");
  });

  it("marks what a search found across pieces, case aside, keeping their colours", () => {
    expect(foundRanges("load_orders(Orders)", "orders")).toEqual([
      [5, 11],
      [12, 18],
    ]);
    const marked = markFound(
      [
        { text: "load_", style: "tok-variableName" },
        { text: "orders", style: "tok-variableName" },
      ],
      "d_ord",
    );
    expect(marked).toEqual([
      { text: "loa", style: "tok-variableName", found: false },
      { text: "d_", style: "tok-variableName", found: true },
      { text: "ord", style: "tok-variableName", found: true },
      { text: "ers", style: "tok-variableName", found: false },
    ]);
    const plain = [{ text: "x = 1", style: "" }];
    expect(markFound(plain, "nothing")).toBe(plain);
  });

  it("looks up names, not keywords, and drops the line a final newline leaves", () => {
    expect(isName({ text: "handler", style: "tok-variableName tok-definition" })).toBe(true);
    expect(isName({ text: "def", style: "tok-keyword" })).toBe(false);
    expect(withoutLastBreak([[{ text: "a", style: "" }], []])).toHaveLength(1);
    expect(withoutLastBreak([[]])).toHaveLength(1);
  });

  it("groups search matches by file in the order found", () => {
    const groups = byFile([{ file: "b.py" }, { file: "a.py" }, { file: "b.py" }]);
    expect(groups.map(([file, matches]) => [file, matches.length])).toEqual([
      ["b.py", 2],
      ["a.py", 1],
    ]);
  });
});
