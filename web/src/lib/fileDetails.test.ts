import { describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../api/types";
import { bucketOf, dateTimeWords, fileFacts, modifiedWords, typeWords, untilWords } from "./fileDetails";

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

  it("says its type in words", () => {
    expect(typeWords(ENTRY)).toBe("JSON · Data or settings");
    expect(typeWords({ kind: "file", type: "" })).toBe("File");
  });

  it("says when it changed, with how long ago", () => {
    const now = Date.parse("2026-11-30T12:30:00Z");
    expect(modifiedWords(ENTRY.modified, now, "UTC")).toBe("30 Nov 2026, 09:00 UTC (3 h ago)");
    expect(modifiedWords(null, now)).toBe("Not known");
    expect(dateTimeWords("2027-01-02T00:00:00+00:00", "UTC")).toBe("2 Jan 2027, 00:00 UTC");
    expect(dateTimeWords("soon")).toBe("soon");
  });

  it("says how long until a time to come", () => {
    const now = Date.parse("2026-11-30T12:00:00Z");
    expect(untilWords("2026-12-05T12:00:00Z", now)).toBe("in 5 d");
    expect(untilWords("2027-03-30T12:00:00Z", now)).toBe("in 4 mo");
    expect(untilWords("2029-01-01T00:00:00Z", now)).toBe("in 2 y");
    expect(untilWords("2026-11-30T20:00:00Z", now)).toBe("today");
    expect(untilWords("2020-01-01T00:00:00Z", now)).toBe("now");
  });

  it("lists every fact in order, the places to copy marked", () => {
    const facts = fileFacts(ENTRY, Date.now(), "UTC");
    expect(facts.map((fact) => fact.label)).toEqual(["Name", "Type", "Last modified", "Bucket", "Key", "S3 path"]);
    expect(facts.filter((fact) => fact.copies).map((fact) => fact.value)).toEqual(["demo-lake", ENTRY.key, ENTRY.uri]);
  });
});
