import { describe, expect, it } from "vitest";
import type { CopyGroup, FolderSides, FolderTie, KeyHistory, ShapedFolder, SizedBucket } from "../api/s3looks";
import type { Landscape, MapPart } from "../api/s3space";
import type { Attention } from "../api/types";
import { agePlace, ageWords, daysAt, daysWords, OLDEST_DAYS, stepped } from "./ageScale";
import { filesShown, sideBars, suggestions } from "./compareLook";
import { deleteScript, everyCopy, flowOf, mirrorOf, tickedTotal, tiesAt } from "./copiesLook";
import { bucketTiles, notSized, troubleOf } from "./everyBucket";
import { axisTotals, bandWords, filesOfPick, isIn, pickOf } from "./filesField";
import { factRows, gapOf, stateCounts, totalWords } from "./insideLook";
import { blocksOf, legendOf, lensOf, monthsFilled } from "./spaceMap";
import { dotsOf, freedBy, retentionWords } from "./versionsLook";

const GB = 1024 ** 3;

describe("the line of ages", () => {
  it("runs from today to five years, and lands on round days", () => {
    expect([agePlace(0), agePlace(OLDEST_DAYS), agePlace(9999)]).toEqual([0, 1, 1]);
    expect(daysAt(agePlace(30))).toBe(30);
    expect(daysAt(agePlace(370))).toBe(365);
    expect([daysAt(-1), daysAt(2)]).toEqual([1, OLDEST_DAYS]);
    expect([stepped(30, 1), stepped(30, -1), stepped(1, -1)]).toEqual([35, 29, 1]);
  });

  it("says days in words", () => {
    expect([daysWords(1), daysWords(45), daysWords(730)]).toEqual(["1 day", "45 days", "2 years"]);
    expect([ageWords(0.2), ageWords(45), ageWords(800)]).toEqual(["today", "6 weeks", "2.2 years"]);
  });
});

const part = (outer: string, inner: string, size: number, days: number, more: Partial<MapPart> = {}): MapPart => ({
  ...{ outer, inner, uri: `s3://b/${outer}${inner}`, files: 1, size, cost_month: size / 100, average_days: days },
  ...{ storage_class: "STANDARD", type: "csv", ...more },
});

describe("the map of a folder", () => {
  const parts = [part("raw/", "a/", 60, 5), part("raw/", "b/", 20, 400), part("", "", 20, 50, { type: "pt" })];

  it("puts subfolders inside their folder, by size", () => {
    const blocks = blocksOf(parts, "size", 800, 400, 24);
    expect(blocks.map((block) => [block.label, block.share])).toEqual([
      ["raw/", 0.8],
      ["files right here", 0.2],
    ]);
    expect(blocks[0]?.tiles.map((tile) => tile.label)).toEqual(["a/", "b/"]);
    expect(blocksOf(parts, "size", 0, 400, 24)).toEqual([]);
  });

  it("says what each colour means and covers", () => {
    expect(legendOf(parts, "age", "size").map((each) => [each.key, each.share])).toEqual([
      ["month", 0.6],
      ["quarter", 0.2],
      ["older", 0.2],
    ]);
    expect(lensOf(parts[2] as MapPart, "type").key).toBe("model");
  });

  it("keeps the empty months between", () => {
    const months = [
      { month: "2025-11", files: 1, size: 5 },
      { month: "2026-02", files: 1, size: 9 },
    ];
    expect(monthsFilled(months, 12).map((each) => each.size)).toEqual([5, 0, 0, 9]);
    expect(monthsFilled(months, 2).map((each) => each.month)).toEqual(["2026-01", "2026-02"]);
  });
});

describe("the field of files", () => {
  const file = (key: string, size: number) => ({ key, size, modified: "", storage_class: "STANDARD" });
  const cell = (size_band: number, age_band: number, size: number) => ({
    ...{ size_band, age_band, size, files: 30, cost_month: 1, largest: [file(`f${size}`, size)] },
  });
  const field = {
    sizes: ["under 1 KB", "1 KB to 1 MB", "1 to 10 MB", "10 to 100 MB", "100 MB to 1 GB"],
    ages: ["today", "this week", "1 to 4 weeks", "1 to 3 months", "3 to 12 months"],
    cells: [cell(4, 4, 90), cell(0, 0, 10)],
    largest: [file("big", 90)],
  } as Partial<Landscape> as Landscape;

  it("adds up its edges and lights what a pick is about", () => {
    expect(axisTotals(field).bySize).toEqual([10, 0, 0, 0, 90]);
    expect(isIn(pickOf("bigold"), { size: 4, age: 4 })).toBe(true);
    expect(isIn(pickOf("bigold"), { size: 0, age: 4 })).toBe(false);
    expect(pickOf("what").kind).toBe("largest");
  });

  it("lists a cell's files and says how many of them", () => {
    const picked = filesOfPick(field, { kind: "cell", size: 4, age: 4 });
    expect(picked.title).toBe("Files 100 MB to 1 GB, last changed 3 to 12 months ago");
    expect(picked.note).toBe("the largest 1 of 30");
    expect(bandWords(field, { size: 0, age: 0 })).toBe("under 1 KB, last changed today");
    expect(filesOfPick(field, pickOf("bigold")).files.map((each) => each.key)).toEqual(["f90"]);
  });
});

describe("copies", () => {
  const listed = (key: string) => ({ key, size: GB, modified: "", storage_class: "STANDARD" });
  const groups: CopyGroup[] = [
    { size: GB, cost_month: 4, matched_by: "ETag", why: "", files: ["o/a", "b/a", "c/a"].map(listed), more: 0 },
  ];
  const tie = (source: string, target: string, size: number): FolderTie => ({
    ...{ source, target, cost: 1, copies: { count: 1, size } },
  });

  it("add up as they're ticked, never the one kept", () => {
    const ticked = new Set(["o/a", "b/a"]);
    expect(tickedTotal(groups, ticked, {})).toEqual({ files: 1, size: GB, cost: 2 });
    expect(tickedTotal(groups, ticked, { 0: "c/a" }).files).toBe(2);
    expect(everyCopy(groups, { 0: "b/a" })).toEqual(["o/a", "c/a"]);
  });

  it("are deleted by a script that checks the kept file first", () => {
    const script = deleteScript("lake", groups, new Set(["b/a"]), {});
    expect(script).toContain('"o/a": ["b/a"],');
    expect(script.indexOf("head_object")).toBeLessThan(script.indexOf("delete_objects"));
  });

  it("tie folders, at the depth asked, and find the two that mirror each other", () => {
    const ties = [tie("o/d=1/", "bak/o/d=1/", 5), tie("o/d=2/", "bak/o/d=2/", 6), tie("o/", "x/", 7)];
    expect(tiesAt(ties, 1).map((each) => [each.source, each.target, each.copies.size])).toEqual([
      ["o/", "bak/", 11],
      ["o/", "x/", 7],
    ]);
    expect(mirrorOf(ties)).toEqual({ source: "o/", target: "bak/o/" });
    expect(mirrorOf([tie("o/", "o/", 1)])).toBeNull();
    expect(flowOf(tiesAt(ties, 1), 200).ribbons).toHaveLength(2);
  });
});

describe("old versions", () => {
  const version = (id: string, at: string, replaced: string | null, newer: number) => ({
    ...{ id, at, replaced, newer, size: 5, is_marker: false, is_current: replaced === null },
  });
  const now = Date.parse("2026-12-03T00:00:00Z");

  it("are freed by days and by how many newer ones are kept", () => {
    const ages: [number, number, number, number, number][] = [
      [40, 0, 1, 10, 1],
      [40, 3, 2, 20, 2],
      [5, 9, 1, 30, 3],
    ];
    expect(freedBy(ages, { days: 30, keep: 0 })).toEqual({ files: 3, size: 30, cost: 3 });
    expect(freedBy(ages, { days: 30, keep: 3 }).size).toBe(20);
    expect(retentionWords({ days: 1, keep: 0 })).toBe("deleted 1 day after they're replaced");
  });

  it("are dots that go or stay", () => {
    const history: KeyHistory = {
      ...{ key: "k", old: { count: 1, size: 5 }, cost_month: 0, is_deleted: false, more: 0 },
      versions: [
        version("new", "2026-12-01T00:00:00Z", null, 0),
        version("old", "2026-09-01T00:00:00Z", "2026-10-01T00:00:00Z", 0),
      ],
    };
    expect(dotsOf(history, { days: 30, keep: 0 }, now).map((dot) => dot.goes)).toEqual([true, false]);
    expect(dotsOf(history, { days: 30, keep: 1 }, now).some((dot) => dot.goes)).toBe(false);
  });
});

describe("two folders compared", () => {
  const none = { count: 0, size: 0 };
  const sides = (folder: string, more: Partial<FolderSides>): FolderSides => ({
    ...{ folder, only_a: none, only_b: none, different: none, same: none, unsure: none, ...more },
  });

  it("are bars on both sides of a line, the longest filling its half", () => {
    const [first] = sideBars([sides("a/", { same: { count: 1, size: 1 }, only_a: { count: 3, size: 3 } })], "count");
    expect(first?.a).toEqual([
      { kind: "same", share: 0.25 },
      { kind: "only", share: 0.75 },
    ]);
    expect(first?.b).toHaveLength(1);
  });

  it("list the files of a subfolder and kind", () => {
    const file = (path: string, kind: "only_a" | "different") => ({
      ...{ path, kind, size_a: 1, size_b: null, modified_a: null, modified_b: null, newer: "" as const },
    });
    const files = [file("x/one.csv", "only_a"), file("two.csv", "different")];
    expect(filesShown(files, { kind: "", folder: "", words: "" })).toEqual([files[1]]);
    expect(filesShown(files, { kind: "only_a", folder: null, words: "ONE" })).toEqual([files[0]]);
  });

  it("are suggested: a backup beside it first, then the same path elsewhere", () => {
    const offered = suggestions(
      "s3://lake/raw/",
      ["s3://lake/raw/", "s3://lake/x/", "s3://lake/raw-backup/"],
      ["lake", "dr"],
    );
    expect(offered.map((each) => each.uri)).toEqual(["s3://lake/raw-backup/", "s3://lake/x/", "s3://dr/raw/"]);
  });
});

describe("what's in the files", () => {
  it("counts states problems first, and says totals and facts in words", () => {
    const file = (state: "ok" | "broken") => ({
      ...{ key: "k", size: 1, kind: "csv", state, summary: "", problem: "", notes: [], facts: { rows: 1200 } },
    });
    expect(stateCounts([file("ok"), file("broken"), file("ok")])).toEqual([
      { state: "broken", files: 1 },
      { state: "ok", files: 2 },
    ]);
    expect(factRows(file("ok"))[0]?.text).toBe("1,200");
    const kind = {
      kind: "csv",
      words: "CSV",
      files: 1,
      size: 9,
      problems: 0,
      totals: { rows: 1 },
      estimated: ["rows"],
    };
    expect(totalWords(kind)).toBe("about 1 row");
  });

  it("says what a table lacks and adds against the usual", () => {
    const usual = { columns: ["id", "amount"], files: ["a", "b"], rows: 1, is_usual: true };
    const odd = { columns: ["id", "total"], files: ["c"], rows: 1, is_usual: false };
    const folder: ShapedFolder = {
      folder: "s/",
      kind: "csv",
      columns: ["id", "amount", "total"],
      more_columns: 0,
      shapes: [usual, odd],
    };
    expect(gapOf(folder, odd)).toEqual({ missing: ["amount"], added: ["total"] });
  });
});

describe("every bucket", () => {
  const bucket = (name: string, size: number | null): SizedBucket => ({
    ...{ name, size, region: "", created: null, files: 1, cost_month: size },
  });

  it("is a tile when it has a size, toned by the worst said about it", () => {
    const buckets = [bucket("small", 25), bucket("new", null), bucket("big", 75)];
    expect(bucketTiles(buckets, "size", 4).map((tile) => [tile.bucket.name, tile.share])).toEqual([
      ["big", 0.75],
      ["small", 0.25],
    ]);
    expect(notSized(buckets).map((each) => each.name)).toEqual(["new"]);
    const concern = (level: string) => ({ level, targets: [{ name: "big" }] });
    const attention = { concerns: [concern("bad"), concern("warn"), concern("info")] } as unknown as Attention;
    expect(troubleOf(attention).get("big")).toBe("bad");
    expect(troubleOf(undefined).size).toBe(0);
  });
});
