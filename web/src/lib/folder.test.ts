import { describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../api/types";
import {
  browseRoute,
  countTypes,
  filterEntries,
  folderBelow,
  isTypeAsked,
  mergeEntries,
  parentUri,
  parseFilter,
  placeOf,
  sortEntries,
  toggleType,
  totalsOf,
} from "./folder";
import { parseRoute } from "./route";

function file(key: string, size = 1, modified = "2026-11-01T00:00:00+00:00", types?: string[]): BrowsedEntry {
  const name = key.split("/").at(-1) ?? key;
  const type = name.includes(".") ? (name.split(".")[1] ?? "") : "";
  return {
    kind: "file",
    name,
    key,
    uri: `s3://lake/${key}`,
    size,
    modified,
    storage_class: "STANDARD",
    archived: false,
    type,
    types: types ?? (type ? [type] : []),
    icon: "📄",
  };
}

function folder(key: string): BrowsedEntry {
  const name = key.replace(/\/$/, "").split("/").at(-1) ?? key;
  return { ...file(key), kind: "folder", name, size: null, modified: null, type: "", types: [] };
}

const names = (entries: BrowsedEntry[]) => entries.map((entry) => entry.name);

describe("the search box", () => {
  it("reads words, file types and patterns, as the notebook explorer does", () => {
    const filter = parseFilter("Events  .CSV, *.parquet ext:jpeg part-0*");
    expect(filter.words).toEqual(["events"]);
    expect(filter.types).toEqual(["csv", "parquet", "jpg"]);
    expect(filter.patterns.map((pattern) => pattern.test("part-0001.csv"))).toEqual([true]);
  });

  it("keeps names with every word, files of a type asked for, and only folders or files", () => {
    const entries = [
      folder("raw/csv/"),
      file("raw/a.csv"),
      file("raw/b.csv.gz", 1, undefined, ["csv", "csv.gz", "gz"]),
    ];
    expect(names(filterEntries(entries, ".csv"))).toEqual(["a.csv", "b.csv.gz"]);
    expect(names(filterEntries(entries, "csv", "folders"))).toEqual(["csv"]);
    expect(names(filterEntries(entries, "b .csv", "files"))).toEqual(["b.csv.gz"]);
    expect(names(filterEntries(entries, "a.c?v"))).toEqual(["a.csv"]);
  });

  it("turns a type's chip on and off in the box's text", () => {
    expect(toggleType("events", "csv")).toBe("events .csv");
    expect(toggleType("events .CSV", "csv")).toBe("events");
    expect(isTypeAsked("x *.csv", "csv")).toBe(true);
  });
});

describe("the list", () => {
  it("puts folders first and names in natural order", () => {
    const entries = [file("part-10.csv"), folder("b/"), file("part-2.csv"), folder("a/")];
    expect(names(sortEntries(entries))).toEqual(["a", "b", "part-2.csv", "part-10.csv"]);
    expect(names(sortEntries(entries, "name", true))).toEqual(["b", "a", "part-10.csv", "part-2.csv"]);
  });

  it("sorts files by size or date, folders staying by name", () => {
    const entries = [file("big", 9, "2026-01-01T00:00:00Z"), folder("z/"), folder("y/"), file("small", 1)];
    expect(names(sortEntries(entries, "size", true))).toEqual(["y", "z", "big", "small"]);
    expect(names(sortEntries(entries, "modified"))).toEqual(["y", "z", "big", "small"]);
  });

  it("sorts by whole path when subfolders are listed, so each folder comes before what's in it", () => {
    const entries = [file("raw/b.csv"), folder("raw/a/"), file("raw/a/x-10.csv"), file("raw/a/x-2.csv")];
    expect(sortEntries(entries, "name", false, true).map((entry) => entry.key)).toEqual([
      "raw/a/",
      "raw/a/x-2.csv",
      "raw/a/x-10.csv",
      "raw/b.csv",
    ]);
    const folders = [folder("raw/b/01/"), folder("raw/a/02/"), folder("raw/a/01/")];
    expect(sortEntries(folders, "size", true, true).map((entry) => entry.key)).toEqual([
      "raw/a/01/",
      "raw/a/02/",
      "raw/b/01/",
    ]);
  });

  it("counts types and totals, and merges what's listed later without repeats", () => {
    const entries = [folder("raw/"), file("a.csv", 10), file("b.csv", 5), file("c.json", 7), file("README", 1)];
    expect(countTypes(entries)).toEqual([
      { type: "csv", files: 2, bytes: 15 },
      { type: "json", files: 1, bytes: 7 },
    ]);
    expect(totalsOf(entries)).toEqual({ folders: 1, files: 4, bytes: 23, archived: 0 });
    expect(names(mergeEntries(entries.slice(0, 2), entries.slice(1, 3)))).toEqual(["raw", "a.csv", "b.csv"]);
  });

  it("says where an entry sits below the folder listed with its subfolders", () => {
    expect(folderBelow(file("raw/events/2026/a.csv"), "raw/")).toBe("events/2026/");
    expect(folderBelow(folder("raw/events/2026/"), "raw/")).toBe("events/");
    expect(folderBelow(file("raw/a.csv"), "raw/")).toBe("");
  });
});

describe("the browser's address", () => {
  it("names the folder, the file beside it and the subfolders switch", () => {
    const hash = browseRoute({ uri: "s3://lake/raw/", file: "s3://lake/raw/a.csv", deep: true });
    expect(placeOf(parseRoute(hash).args)).toEqual({ uri: "s3://lake/raw/", file: "s3://lake/raw/a.csv", deep: true });
    expect(browseRoute({})).toBe("#/s3/browse");
  });

  it("goes up a folder at a time, to every bucket", () => {
    expect(parentUri("s3://lake/raw/events/")).toBe("s3://lake/raw/");
    expect(parentUri("s3://lake/raw/")).toBe("s3://lake/");
    expect(parentUri("s3://lake/")).toBe("");
    expect(parentUri("")).toBe("");
  });
});
