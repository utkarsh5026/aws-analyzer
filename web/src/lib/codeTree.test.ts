import { describe, expect, it } from "vitest";
import type { PageFile } from "../api/code";
import { byFile, foundRanges, languageOf, openAtFirst, openTo, toggled, treeRows } from "./codeTree";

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

  it("finds where a search's text falls, case aside", () => {
    expect(foundRanges("load_orders(Orders)", "orders")).toEqual([
      [5, 11],
      [12, 18],
    ]);
    expect(foundRanges("x = 1", "")).toEqual([]);
  });

  it("groups search matches by file in the order found", () => {
    const groups = byFile([{ file: "b.py" }, { file: "a.py" }, { file: "b.py" }]);
    expect(groups.map(([file, matches]) => [file, matches.length])).toEqual([
      ["b.py", 2],
      ["a.py", 1],
    ]);
  });
});
