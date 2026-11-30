import { describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../api/types";
import { bucketOf, fileFacts, modifiedWords, sizeWords, typeWords } from "./fileDetails";

const ENTRY: BrowsedEntry = {
  kind: "file",
  name: "claim_metadata.json",
  key: "claims/2026/claim_metadata.json",
  uri: "s3://demo-lake/claims/2026/claim_metadata.json",
  size: 4_200,
  modified: "2026-11-30T09:00:00Z",
  storage_class: "STANDARD",
  archived: false,
  type: "json",
  types: ["json"],
};

describe("a file's details", () => {
  it("says where it is", () => {
    expect(bucketOf(ENTRY.uri)).toBe("demo-lake");
    expect(bucketOf("nope")).toBe("");
  });

  it("says its type and size in words", () => {
    expect(typeWords(ENTRY)).toBe("JSON · Data or settings");
    expect(typeWords({ kind: "file", type: "" })).toBe("File");
    expect(sizeWords(4_200)).toBe("4.1 KB (4,200 bytes)");
    expect(sizeWords(1)).toBe("1 byte");
    expect(sizeWords(null)).toBe("Not known");
  });

  it("says when it changed, with how long ago", () => {
    const now = Date.parse("2026-11-30T12:30:00Z");
    expect(modifiedWords(ENTRY.modified, now, "UTC")).toBe("30 Nov 2026, 09:00 UTC (3 h ago)");
    expect(modifiedWords(null, now)).toBe("Not known");
  });

  it("lists every fact in order, the places to copy marked", () => {
    const facts = fileFacts({ ...ENTRY, storage_class: "GLACIER", archived: true }, Date.now(), "UTC");
    expect(facts.map((fact) => fact.label)).toEqual([
      "Name",
      "Type",
      "Size",
      "Last modified",
      "Storage class",
      "Bucket",
      "Key",
      "S3 path",
    ]);
    expect(facts[4]?.value).toBe("Glacier (needs a restore before it can be read)");
    expect(facts.filter((fact) => fact.copies).map((fact) => fact.value)).toEqual(["demo-lake", ENTRY.key, ENTRY.uri]);
  });
});
