import { describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../api/types";
import {
  isAboutFolders,
  isTermOn,
  matchesQuery,
  parseQuery,
  pickedIn,
  splitTerms,
  termWords,
  toggleTerm,
  withoutTerm,
  withPick,
} from "./nameQuery";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const DAY = 86_400_000;

function file(key: string, size: number, daysOld: number, more: Partial<BrowsedEntry> = {}): BrowsedEntry {
  const name = key.split("/").at(-1) ?? key;
  const type = name.split(".")[1] ?? "";
  return {
    kind: "file",
    name,
    key,
    uri: `s3://lake/${key}`,
    size,
    modified: new Date(NOW - daysOld * DAY).toISOString(),
    storage_class: "STANDARD",
    archived: false,
    type,
    types: type ? [type] : [],
    ...more,
  };
}

const FOLDER: BrowsedEntry = { ...file("raw/2026/", 0, 0), kind: "folder", name: "2026", size: null, modified: null };
const FILES = [
  file("raw/2026/part-0001.csv", 5 * 1024 ** 2, 1),
  file("raw/2026/part-0002.csv", 200 * 1024 ** 2, 40),
  file("raw/tmp/report.json", 512, 3),
  file("raw/q3 report.parquet", 2 * 1024 ** 3, 120, { storage_class: "GLACIER", archived: true }),
  FOLDER,
];

function found(text: string): string[] {
  const terms = parseQuery(text, NOW);
  return FILES.filter((entry) => matchesQuery(entry, terms)).map((entry) => entry.name);
}

describe("splitting a search into terms", () => {
  it("keeps a quoted phrase and a regular expression whole", () => {
    expect(splitTerms('report "q3 sales",.csv /a b{1,2}/ -"x y"')).toEqual([
      "report",
      '"q3 sales"',
      ".csv",
      "/a b{1,2}/",
      '-"x y"',
    ]);
  });

  it("reads a slash that doesn't close a regular expression as part of a word", () => {
    expect(splitTerms("in:raw/2026/ x")).toEqual(["in:raw/2026/", "x"]);
  });
});

describe("what a search finds", () => {
  it("finds by words, phrases, patterns and regular expressions, any case", () => {
    expect(found("PART")).toEqual(["part-0001.csv", "part-0002.csv"]);
    expect(found('"q3 report"')).toEqual(["q3 report.parquet"]);
    expect(found("part-000?.csv")).toEqual(["part-0001.csv", "part-0002.csv"]);
    expect(found("/^part-\\d+2/")).toEqual(["part-0002.csv"]);
  });

  it("leaves out what a '-' term finds", () => {
    expect(found("report -json")).toEqual(["q3 report.parquet"]);
    expect(found("report -in:tmp/")).toEqual(["q3 report.parquet"]);
    expect(found("-.csv is:file")).toEqual(["report.json", "q3 report.parquet"]);
  });

  it("finds files by size, never folders", () => {
    expect(found(">100MB")).toEqual(["part-0002.csv", "q3 report.parquet"]);
    expect(found("size:<1KB")).toEqual(["report.json"]);
    expect(found(">=1gb")).toEqual(["q3 report.parquet"]);
  });

  it("finds by when a file changed, by age or by day", () => {
    expect(found("newer:7d")).toEqual(["part-0001.csv", "report.json"]);
    expect(found("older:30d")).toEqual(["part-0002.csv", "q3 report.parquet"]);
    expect(found("changed:<2d")).toEqual(["part-0001.csv"]);
    expect(found("before:2026-11-10")).toEqual(["part-0002.csv", "q3 report.parquet"]);
    expect(found("after:2026-12-10 .csv")).toEqual(["part-0001.csv"]);
  });

  it("finds by storage, kind and folder, any of several types or classes", () => {
    expect(found("class:glacier")).toEqual(["q3 report.parquet"]);
    expect(found("is:archived")).toEqual(["q3 report.parquet"]);
    expect(found(".json .parquet")).toEqual(["report.json", "q3 report.parquet"]);
    expect(found("is:folder")).toEqual(["2026"]);
    expect(found("in:2026/")).toEqual(["part-0001.csv", "part-0002.csv"]);
  });

  it("keeps a term it can't read as a problem that finds everything", () => {
    const [broken] = parseQuery("/[/", NOW);
    expect(broken?.kind).toBe("problem");
    expect(found("/[/ .json")).toEqual(["report.json"]);
    expect(parseQuery("newer:soon", NOW)[0]?.problem).toContain("isn't a time");
  });
});

describe("a search's terms in words", () => {
  it("says each term the way its chip shows it", () => {
    const words = parseQuery('>100MB newer:7d older:3mo before:2026-01-01 -tmp .csv class:ia "a b"', NOW).map(
      termWords,
    );
    expect(words).toEqual([
      "larger than 100.0 MB",
      "changed in the last 7 days",
      "changed over 3 months ago",
      "changed before 1 Jan 2026",
      "not: name has “tmp”",
      ".csv files",
      "stored as STANDARD_IA",
      "name has “a b”",
    ]);
  });
});

describe("editing the search from the filters", () => {
  it("replaces a size, a time or a kind with the one picked, or takes it out", () => {
    expect(withPick("report >1MB", "size", ">1GB", NOW)).toBe("report >1GB");
    expect(withPick("report newer:24h", "date", "", NOW)).toBe("report");
    expect(withPick("x", "show", "is:file", NOW)).toBe("x is:file");
    expect(pickedIn("x newer:7d", "date", NOW)).toBe("newer:7d");
  });

  it("turns a type or storage class on and off, and a chip's ✕ takes its term out", () => {
    expect(toggleTerm("events", ".csv", NOW)).toBe("events .csv");
    expect(toggleTerm("events ext:CSV", ".csv", NOW)).toBe("events");
    expect(isTermOn("x *.csv", ".csv", NOW)).toBe(true);
    expect(withoutTerm('a "b c" d', '"b c"')).toBe("a d");
  });
});

describe("folders by what they hold", () => {
  const held = (size: number, daysOld: number, files: number): BrowsedEntry => ({
    ...FOLDER,
    size,
    files,
    modified: new Date(NOW - daysOld * DAY).toISOString(),
  });
  const keeps = (text: string, entry: BrowsedEntry) => matchesQuery(entry, parseQuery(text, NOW));

  it("knows which searches need the folders counted", () => {
    const counted = ["has:newer:4h", "-only:.csv", "files:0", "is:folder newer:4h", "is:folder >1GB", "is:folder .csv"];
    const plain = ["newer:4h", "is:folder raw", "is:file >1GB", "-is:folder newer:4h", "has:"];
    expect(counted.filter((text) => isAboutFolders(parseQuery(text, NOW)))).toEqual(counted);
    expect(plain.filter((text) => isAboutFolders(parseQuery(text, NOW)))).toEqual([]);
  });

  it("keeps the folders the server counted, held to the terms about the folder itself", () => {
    const folder = held(2048, 1, 12);
    expect(keeps("has:.csv 2026", folder)).toBe(true);
    expect(keeps("is:folder .csv newer:2d >1KB files:>10", folder)).toBe(true);
    expect(keeps("is:folder older:2d", folder)).toBe(false);
    expect(keeps("files:12", folder)).toBe(true);
    expect(keeps("-files:12", folder)).toBe(false);
    expect(keeps("has:.csv", FOLDER)).toBe(false);
    expect(found("has:.csv")).toEqual([]);
  });

  it("splits and says them whole", () => {
    expect(splitTerms('has:"q3 report" -only:/a b/ has: x')).toEqual(['has:"q3 report"', "-only:/a b/", "has:", "x"]);
    const words = (text: string) => parseQuery(text, NOW).map(termWords);
    expect(words("has:newer:4h has:.csv has:tmp has:-.csv")).toEqual([
      "holds a file that changed in the last 4 hours",
      "holds a file that is .csv",
      "holds a file that has a name with “tmp”",
      "holds a file that isn't one that is .csv",
    ]);
    expect(words("only:older:30d files:>100 files:0 -has:>1GB")).toEqual([
      "every file in it changed over 30 days ago",
      "holds over 100 files",
      "empty folders",
      "not: holds a file that is larger than 1.0 GB",
    ]);
    expect(words("has:is:file")[0]).toContain("has: takes a term about files");
  });

  it("reads a time of day in UTC", () => {
    const [after] = parseQuery("after:2026-12-15T14:00", NOW);
    expect(after?.amount).toBe(Date.parse("2026-12-15T14:00:00Z"));
    expect(after && termWords(after)).toBe("changed since 15 Dec 2026, 14:00 UTC");
  });
});
