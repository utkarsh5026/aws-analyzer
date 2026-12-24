import { describe, expect, it } from "vitest";
import {
  analyticsRoute,
  crumbsOf,
  isAnalytics,
  lookOf,
  lookOptions,
  S3_COMMANDS,
  s3PlaceOfCall,
  s3PlaceOfCommand,
} from "./s3Analytics";

const LAKE = "uri=s3%3A%2F%2Flake%2F";
const RAW = "uri=s3%3A%2F%2Flake%2Fraw%2F";

describe("Analytics' addresses", () => {
  it("leaves the first look out, and keeps the others' options", () => {
    expect(analyticsRoute("s3://lake/")).toBe(`#/s3/browse?${LAKE}&view=analytics`);
    expect(analyticsRoute("", "space")).toBe("#/s3/browse?view=analytics");
    expect(analyticsRoute("s3://lake/", "files", { ranking: "newest", n: "" })).toBe(
      `#/s3/browse?${LAKE}&view=analytics&look=files&ranking=newest`,
    );
  });

  it("reads a look from the address, the first for one there isn't", () => {
    expect(lookOf({ look: "rule" }).command).toBe("what_if");
    expect(lookOf({ look: "nope" }).key).toBe("space");
    expect(isAnalytics({ view: "analytics" })).toBe(true);
    expect(isAnalytics({})).toBe(false);
    expect(lookOptions({ uri: "s3://lake/", view: "analytics", look: "rule", to: "GLACIER" })).toEqual({
      to: "GLACIER",
    });
  });

  it("says each folder on the way down, as the server's listing does", () => {
    expect(crumbsOf("s3://lake/raw/2026/")).toEqual([
      { label: "All buckets", uri: "" },
      { label: "lake", uri: "s3://lake/" },
      { label: "raw", uri: "s3://lake/raw/" },
      { label: "2026", uri: "s3://lake/raw/2026/" },
    ]);
    expect(crumbsOf("").map((crumb) => crumb.label)).toEqual(["All buckets"]);
    expect(crumbsOf("s3://lake//x/").map((crumb) => crumb.label)).toEqual(["All buckets", "lake", "(no name)", "x"]);
  });
});

describe("where an S3 command goes", () => {
  it.each([
    ["summary", { uri: "s3://lake/raw" }, `#/s3/browse?${RAW}&view=analytics`],
    ["largest", { uri: "lake/raw/", n: "50" }, `#/s3/browse?${RAW}&view=analytics&look=files&ranking=largest&n=50`],
    [
      "duplicates",
      { uri: "s3://lake/", method: "etag" },
      `#/s3/browse?${LAKE}&view=analytics&look=duplicates&method=etag`,
    ],
    ["what_if", { uri: "s3://lake/" }, `#/s3/browse?${LAKE}&view=analytics&look=rule`],
    ["overview", {}, "#/s3/browse?view=analytics"],
    ["buckets", {}, "#/s3/browse"],
    ["ls", { uri: "s3://lake/raw" }, `#/s3/browse?${RAW}`],
    ["bucket_info", { bucket: "lake" }, "#/s3/@bucket/lake"],
    ["policy", { bucket: "s3://lake/" }, "#/s3/@bucket/lake"],
    ["deleted", { uri: "s3://lake/" }, "#/s3/@bucket/lake?tab=deleted"],
    ["uploads", { uri: "s3://lake/raw/" }, `#/s3/@bucket/lake?tab=uploads&${RAW}`],
  ])("%s", (command, args, route) => {
    expect(s3PlaceOfCommand(command, args as Record<string, string>)).toBe(route);
  });

  it("opens a file's command beside its folder", () => {
    expect(s3PlaceOfCommand("preview", { uri: "s3://lake/raw/a.csv" })).toBe(
      `#/s3/browse?${RAW}&file=s3%3A%2F%2Flake%2Fraw%2Fa.csv`,
    );
  });

  it("has none for a command that doesn't say what it's about, or a search with conditions", () => {
    expect(s3PlaceOfCommand("summary", {})).toBeNull();
    expect(s3PlaceOfCommand("bucket_info", {})).toBeNull();
    expect(s3PlaceOfCommand("find", { uri: "s3://lake/", pattern: "*.csv" })).toBeNull();
    expect(S3_COMMANDS).toContain("find");
    expect(S3_COMMANDS).not.toContain("downloads");
  });
});

describe("where a call in a report goes", () => {
  it("runs a rule and a comparison, which say what to work out", () => {
    const rule = { call: "", command: "what_if", args: ["s3://lake/"], kwargs: { move_after: 30, to: "STANDARD_IA" } };
    expect(s3PlaceOfCall(rule)).toBe(`#/s3/browse?${LAKE}&view=analytics&look=rule&move_after=30&to=STANDARD_IA&run=1`);
    const compare = { call: "", command: "compare", args: ["s3://lake/raw/", "s3://copy/raw/"] };
    expect(s3PlaceOfCall(compare)).toBe(
      `#/s3/browse?${RAW}&view=analytics&look=compare&other=s3%3A%2F%2Fcopy%2Fraw%2F&run=1`,
    );
  });

  it("leaves a call it can't read, and a command line, where they are", () => {
    expect(
      s3PlaceOfCall({ call: "", command: "what_if", args: ["s3://lake/"], kwargs: { move_after: { 30: "X" } } }),
    ).toBeNull();
    expect(s3PlaceOfCall({ call: "aws s3 ls", cli: true })).toBeNull();
  });
});
