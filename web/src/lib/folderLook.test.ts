import { describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../api/types";
import {
  changesBetween,
  hasChanges,
  type KeptLooks,
  lookOf,
  MOST_FOLDERS_KEPT,
  recordLook,
  spaceBySubfolder,
  spaceByType,
  VISIT_GAP_MS,
} from "./folderLook";

function file(key: string, size: number, modified = "2026-11-01T00:00:00Z", type = "csv"): BrowsedEntry {
  const name = key.split("/").at(-1) ?? key;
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
    types: [type],
  };
}

function memoryStore(): KeptLooks & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    read: (key) => items.get(key) ?? null,
    write: (key, text) => void items.set(key, text),
    remove: (key) => void items.delete(key),
  };
}

describe("where a folder's space goes", () => {
  const entries = [
    file("raw/a/1.csv", 10),
    file("raw/a/b/2.csv", 5),
    file("raw/c/3.csv", 4),
    file("raw/x.json", 1, undefined, "json"),
  ];

  it("adds files up by the subfolder they're in, files directly in it as one part", () => {
    expect(spaceBySubfolder(entries, "lake", "raw/")).toEqual([
      { label: "a/", value: 15, target: "s3://lake/raw/a/" },
      { label: "c/", value: 4, target: "s3://lake/raw/c/" },
      { label: "files here", value: 1, target: "" },
    ]);
  });

  it("adds them up by type when only one level is listed", () => {
    expect(spaceByType(entries)).toEqual([
      { label: ".csv", value: 19, target: "" },
      { label: ".json", value: 1, target: "" },
    ]);
  });
});

describe("what changed since the last visit", () => {
  it("says what was added, removed and changed, and how much it grew", () => {
    const before = lookOf([file("a.csv", 10), file("b.csv", 5), file("c.csv", 1)], 1000);
    const after = lookOf([file("a.csv", 10), file("b.csv", 8, "2026-11-02T00:00:00Z"), file("d.csv", 4)], 2000);
    const changes = changesBetween(before, after);
    expect(changes).toEqual({ since: 1000, added: ["d.csv"], removed: ["c.csv"], changed: ["b.csv"], grown: 6 });
    expect(hasChanges(changes)).toBe(true);
    expect(hasChanges(changesBetween(after, after))).toBe(false);
  });

  it("compares with the visit before, a visit lasting while looks are close together", () => {
    const store = memoryStore();
    const first = 1_000_000;
    expect(recordLook(store, "s3://lake/raw/", lookOf([file("a.csv", 1)], first))).toBeNull();
    expect(
      recordLook(store, "s3://lake/raw/", lookOf([file("a.csv", 1), file("b.csv", 2)], first + 60_000)),
    ).toBeNull();
    const later = first + VISIT_GAP_MS * 2;
    const changes = recordLook(
      store,
      "s3://lake/raw/",
      lookOf([file("a.csv", 1), file("b.csv", 2), file("c.csv", 3)], later),
    );
    expect(changes?.added).toEqual(["c.csv"]);
    expect(changes?.since).toBe(first + 60_000);
  });

  it("keeps only the folders looked at last", () => {
    const store = memoryStore();
    for (let i = 0; i <= MOST_FOLDERS_KEPT; i += 1) recordLook(store, `s3://lake/f${i}/`, lookOf([], i));
    expect(store.read("aa-s3-look:s3://lake/f0/")).toBeNull();
    expect(store.read(`aa-s3-look:s3://lake/f${MOST_FOLDERS_KEPT}/`)).not.toBeNull();
  });
});
