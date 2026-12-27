import { describe, expect, it } from "vitest";
import type { AgentFileInfo } from "../api/agent";
import { fileAddress, fileShape, markedParts } from "./agent";

const FILE: AgentFileInfo = {
  id: "ab12",
  name: "failed.csv",
  size: 40,
  rows: 2,
  source_rows: 14,
  columns: ["name", "errors"],
  source: "check [2], its failed list",
  steps: [],
  notes: [],
  partial: "",
  is_computed: false,
  checked: 4,
  preview: [["etl", "3"]],
};

describe("a file the agent made", () => {
  it("is downloaded from an address relative to the page", () => {
    expect(fileAddress("ab12")).toBe("api/agent/files/ab12");
  });

  it("says how much of its source it holds", () => {
    expect(fileShape(FILE)).toBe("2 of 14 rows · 2 columns");
    expect(fileShape({ ...FILE, rows: 14, columns: ["name"] })).toBe("14 rows · 1 column");
  });

  it("has its source's checks cut out, so each opens the check", () => {
    expect(markedParts(FILE.source)).toEqual(["check ", "[2]", ", its failed list"]);
    expect(markedParts("s3://acme/x.csv")).toEqual(["s3://acme/x.csv"]);
  });
});
