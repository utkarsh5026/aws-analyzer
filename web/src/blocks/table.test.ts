import { describe, expect, it } from "vitest";
import { cellText, nextSort, sortedRows, splitPath } from "./table";
import type { TableBlock } from "./types";

function table(rows: TableBlock["rows"], sortValues: TableBlock["sort_values"]): TableBlock {
  return {
    kind: "table",
    title: "",
    title_parts: [],
    headers: ["file", "size"],
    rows,
    prose: {},
    bars: null,
    bar_label: "",
    tree: false,
    max_rows: 0,
    code_cols: [],
    path_cols: [],
    prose_cols: [],
    collapsed: false,
    sortable: true,
    sort_values: sortValues,
    sort_kinds: ["text", "number"],
  };
}

describe("cellText", () => {
  it("reads a status, a number and an empty cell", () => {
    expect(cellText({ text: "failing", tone: "bad" })).toBe("failing");
    expect(cellText(42)).toBe("42");
    expect(cellText(null)).toBe("");
  });
});

describe("nextSort", () => {
  it("goes largest first, then smallest, then the report's order", () => {
    const first = nextSort(null, 1, "number");
    expect(first).toEqual({ column: 1, descending: true });
    const second = nextSort(first, 1, "number");
    expect(second).toEqual({ column: 1, descending: false });
    expect(nextSort(second, 1, "number")).toBeNull();
  });

  it("puts text A to Z and ages newest first", () => {
    expect(nextSort(null, 0, "text")).toEqual({ column: 0, descending: false });
    expect(nextSort(null, 0, "age")).toEqual({ column: 0, descending: false });
  });

  it("starts again on another column", () => {
    expect(nextSort({ column: 0, descending: true }, 1, "text")).toEqual({ column: 1, descending: false });
  });
});

describe("sortedRows", () => {
  const sizes = table(
    [
      ["a.csv", "2 KB"],
      ["b.csv", ""],
      ["c.csv", "1.5 MB"],
    ],
    [
      [null, 2048],
      [null, null],
      [null, 1572864],
    ],
  );

  it("sorts by what a cell stands for, empty cells last", () => {
    expect(sortedRows(sizes, { column: 1, descending: true })).toEqual([2, 0, 1]);
    expect(sortedRows(sizes, { column: 1, descending: false })).toEqual([0, 2, 1]);
  });

  it("sorts text by its words and numbers in it", () => {
    const names = table([["file10"], ["file9"], ["File1"]], [[null], [null], [null]]);
    expect(sortedRows(names, { column: 0, descending: false })).toEqual([2, 1, 0]);
  });

  it("keeps the report's order with no sort", () => {
    expect(sortedRows(sizes, null)).toEqual([0, 1, 2]);
  });
});

describe("splitPath", () => {
  it("splits a key into its folder and name", () => {
    expect(splitPath("raw/2024/a.csv")).toEqual({ folder: "raw/2024/", name: "a.csv" });
    expect(splitPath("raw/2024/")).toEqual({ folder: "raw/", name: "2024/" });
    expect(splitPath("a.csv")).toEqual({ folder: "", name: "a.csv" });
  });
});
