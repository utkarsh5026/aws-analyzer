import { describe, expect, it } from "vitest";
import type { Block } from "../api/types";
import { blockName, reportLayout, shortLabel } from "./sections";

const title: Block = { kind: "title", text: "Errors in orders-etl" };
const verdict: Block = { kind: "verdict", headline: "8 events were lost" };
const cards: Block = { kind: "cards", items: [] };
const chart: Block = { kind: "html", block: "ErrorChart", label: "When it failed, a column per hour", html: "" };
const fates: Block = { kind: "html", block: "Fates", label: "What happened to the failed events", html: "" };
const findings: Block = { kind: "findings", items: [{ level: "warn" }, { level: "info" }], empty: "" };
const causes: Block = { kind: "html", block: "Causes", label: "Errors by cause (from its log lines: ...)", html: "" };
const lines: Block = { kind: "table", title: "The newest error lines", rows: [] };
const next: Block = { kind: "next", items: [] };
const ranWith: Block = { kind: "html", block: "Options", label: "⚙ Ran with", html: "" };

describe("shortLabel", () => {
  it("cuts a title to what it's about", () => {
    expect(shortLabel("Errors by cause (from its log lines: a failed call can log more than one)")).toBe(
      "Errors by cause",
    );
    expect(shortLabel("When it failed, a column per hour")).toBe("When it failed");
    expect(shortLabel("How it's wired: what calls it")).toBe("How it's wired");
    expect(shortLabel("Largest 10 objects")).toBe("Largest 10 objects");
  });

  it("shortens a long one", () => {
    expect(shortLabel("a".repeat(60))).toHaveLength(40);
  });
});

describe("blockName", () => {
  it("names a block by its title or label, else by what it is", () => {
    expect(blockName(lines)).toBe("The newest error lines");
    expect(blockName(findings)).toBe("Findings");
    expect(blockName({ kind: "html", block: "FunctionList", label: "", html: "" })).toBe("Function list");
    expect(blockName({ kind: "note", text: "Scanned 10 of 12" })).toBe("");
    expect(blockName({ kind: "table", title: "", rows: [] })).toBe("");
  });
});

describe("reportLayout", () => {
  it("keeps the answer on top, makes a part of each named block and leaves the notebook's folds out", () => {
    const layout = reportLayout([title, verdict, cards, chart, fates, findings, causes, lines, next, ranWith]);
    expect(layout.head).toEqual([title, verdict, cards]);
    expect(layout.sections.map((section) => section.label)).toEqual([
      "When it failed",
      "What happened to the failed events",
      "Findings",
      "Errors by cause",
      "The newest error lines",
    ]);
    expect(layout.sections[2]?.warnings).toBe(1);
    expect(layout.next).toEqual([next]);
  });

  it("puts a note before the first part on top, and one after it in the part before", () => {
    const early: Block = { kind: "note", text: "Scan stopped at the limit" };
    const late: Block = { kind: "note", text: "Costs are estimates" };
    const layout = reportLayout([title, early, lines, late]);
    expect(layout.head).toEqual([title, early]);
    expect(layout.sections[0]?.blocks).toEqual([lines, late]);
  });

  it("keeps a run of the same kind of block as one part", () => {
    const calls: Block = { kind: "html", block: "Columns", label: "Calls a day", html: "" };
    const failed: Block = { kind: "html", block: "Columns", label: "Failed calls a day", html: "" };
    const layout = reportLayout([title, calls, failed, lines]);
    expect(layout.sections.map((section) => section.label)).toEqual(["Calls a day", "The newest error lines"]);
  });

  it("keeps a document's text and its pages' pictures as one part", () => {
    const text: Block = { kind: "flow", title: "", label: "Document", items: [] };
    const page: Block = { kind: "pages", title: "Page 1", label: "Page 1", pictures: [] };
    const more: Block = { kind: "flow", title: "", label: "Document", items: [] };
    const layout = reportLayout([title, findings, text, page, more, lines]);
    expect(layout.sections.map((section) => section.label)).toEqual(["Findings", "Document", "The newest error lines"]);
  });

  it("keeps each page's text with the pages, as one part", () => {
    const first: Block = { kind: "pages", title: "Page 1", label: "Page 1", pictures: [] };
    const itsText: Block = { kind: "text", title: "Text of page 1", text: "" };
    const second: Block = { kind: "pages", title: "Page 2", label: "Page 2", pictures: [] };
    const layout = reportLayout([title, findings, first, itsText, second, itsText, lines]);
    expect(layout.sections.map((section) => section.label)).toEqual(["Findings", "Page 1", "The newest error lines"]);
  });

  it("gives parts of the same name keys of their own", () => {
    const layout = reportLayout([title, lines, findings, lines]);
    expect(layout.sections.map((section) => section.key)).toEqual([
      "The newest error lines",
      "Findings",
      "The newest error lines 2",
    ]);
  });
});
