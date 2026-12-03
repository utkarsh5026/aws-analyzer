import { describe, expect, it } from "vitest";
import type { ReportBlocks } from "../api/types";
import type { TableBlock } from "../blocks/types";
import { countRows, filterWords, rowMatches } from "./rowFilter";

function table(rows: TableBlock["rows"], extra: Partial<TableBlock> = {}): TableBlock {
  return {
    kind: "table",
    title: "",
    title_parts: [],
    headers: ["Profile", "Kind"],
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
    sort_values: [],
    sort_kinds: [],
    ...extra,
  };
}

const profiles = table([
  ["us.anthropic.claude-sonnet-5", { text: "cross-region · US", tone: "" }],
  ["global.anthropic.claude-opus-5", { text: "cross-region · Global", tone: "" }],
  ["support-chatbot", "yours"],
]);

function report(...tables: TableBlock[]): ReportBlocks[] {
  return [{ box_class: "", badge: "", rules: [], blocks: tables.map((each) => ({ ...each })) }];
}

describe("filterWords", () => {
  it("splits what's typed into lowercase words", () => {
    expect(filterWords("  Claude  SONNET ")).toEqual(["claude", "sonnet"]);
    expect(filterWords("")).toEqual([]);
  });
});

describe("rowMatches", () => {
  it("keeps a row holding every word, in any of its cells, a pill's text too", () => {
    expect(rowMatches(profiles, 0, ["claude", "us"])).toBe(true);
    expect(rowMatches(profiles, 1, ["global"])).toBe(true);
    expect(rowMatches(profiles, 2, ["claude"])).toBe(false);
  });

  it("keeps every row when nothing is typed, and a tree whole", () => {
    expect(rowMatches(profiles, 2, [])).toBe(true);
    expect(rowMatches(table([["a"]], { tree: true }), 0, ["zzz"])).toBe(true);
  });

  it("reads the sentences in a table's prose columns", () => {
    const warnings = table([["x", ""]], { prose: { "1": [[{ text: "Costs " }, { money: "$12.40" }]] } });
    expect(rowMatches(warnings, 0, ["$12.40"])).toBe(true);
  });
});

describe("countRows", () => {
  it("counts the rows left of every table, inside tabs too", () => {
    const tabs = { kind: "tabs", tabs: [{ name: "Yours", blocks: [{ ...table([["mine"]]) }] }] };
    const reports = report(profiles);
    reports[0]?.blocks.push(tabs);
    expect(countRows(reports, ["claude"])).toEqual({ shown: 2, total: 4 });
    expect(countRows(reports, [])).toEqual({ shown: 4, total: 4 });
  });
});
