import { describe, expect, it } from "vitest";
import type { Resource } from "../api/types";
import { matchScore, nameParts, rankResources, searchHints } from "./search";

function fn(name: string, detail = "python3.12"): Resource {
  return { kind: "function", name, detail, command: "function_info", arguments: { name }, facts: [] };
}

const FUNCTIONS = [fn("process-orders-v1"), fn("orders-backfill"), fn("orders"), fn("report-api"), fn("orders-etl")];

describe("rankResources", () => {
  it("puts the exact name first, then names that start with it, then words in them", () => {
    expect(rankResources(FUNCTIONS, "orders").map((each) => each.name)).toEqual([
      "orders",
      "orders-backfill",
      "orders-etl",
      "process-orders-v1",
    ]);
  });

  it("needs every word, and finds letters typed in order", () => {
    expect(rankResources(FUNCTIONS, "orders etl").map((each) => each.name)).toEqual(["orders-etl"]);
    expect(rankResources(FUNCTIONS, "oetl").map((each) => each.name)).toEqual(["orders-etl"]);
  });

  it("matches the line about a resource last, and lists everything when nothing is typed", () => {
    const node = fn("thumbs", "nodejs20.x");
    expect(rankResources([...FUNCTIONS, node], "nodejs")).toEqual([node]);
    expect(rankResources(FUNCTIONS, " ")).toHaveLength(FUNCTIONS.length);
    expect(rankResources(FUNCTIONS, "", 2)).toHaveLength(2);
    expect(matchScore(fn("orders-etl"), "zzz")).toBe(0);
  });
});

describe("matchScore", () => {
  it("finds a resource by the ID its listing gave, which an ARN may hold instead of its name", () => {
    const collection = { ...fn("docs", "Serverless collection"), facts: [{ label: "ID", value: "abc123xyz" }] };
    expect(matchScore(collection, "abc123xyz")).toBeGreaterThan(0);
  });
});

describe("nameParts", () => {
  it("marks each word typed where it appears, ignoring case", () => {
    expect(nameParts("Orders-ETL", "etl ord")).toEqual([
      { text: "Ord", isMatch: true },
      { text: "ers-", isMatch: false },
      { text: "ETL", isMatch: true },
    ]);
  });

  it("leaves the name whole when nothing typed is in it", () => {
    expect(nameParts("orders-etl", "")).toEqual([{ text: "orders-etl", isMatch: false }]);
    expect(nameParts("orders-etl", "oet")).toEqual([{ text: "orders-etl", isMatch: false }]);
  });
});

describe("searchHints", () => {
  it("offers names, then an ARN and a console link", () => {
    expect(searchHints("lambda_functions", "12 functions")).toEqual([
      "Search 12 functions by name…",
      "Paste an ARN…",
      "Paste a console link…",
    ]);
  });

  it("offers an s3:// path for S3", () => {
    expect(searchHints("s3", "4 buckets")[1]).toBe("Paste an s3:// path…");
  });
});
