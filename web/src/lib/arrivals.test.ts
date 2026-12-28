import { expect, test } from "vitest";
import type { ArrivalPlan, Destination, PlannedFile } from "../api/s3arrivals";
import {
  buttonWords,
  type Choices,
  consequencesOf,
  destinationWords,
  goingOf,
  headline,
  leftOutReason,
  NO_CHOICES,
  pythonFor,
  rowsOf,
  topNames,
  treeLines,
  withRecent,
} from "./arrivals";

function planned(path: string, change: Partial<PlannedFile> = {}): PlannedFile {
  return {
    path,
    key: `raw/${path}`,
    size: 1024,
    state: "new",
    free_key: "",
    there_size: null,
    there_modified: null,
    there_etag: "",
    why: "",
    source: "",
    storage_class: "",
    ...change,
  };
}

function planOf(files: PlannedFile[], change: Partial<ArrivalPlan> = {}): ArrivalPlan {
  return {
    bucket: "lake",
    prefix: "raw/",
    files,
    folders_there: ["old/"],
    versioning: "Off",
    triggers: [],
    errors: {},
    storage_price: 0.023,
    put_price: 0.000005,
    parts_over: 8 * 1024 ** 2,
    access: null,
    ...change,
  };
}

const CLASH = planned("a.csv", { state: "taken", free_key: "raw/a-2.csv", there_size: 5 });

test("a taken name keeps both unless told otherwise", () => {
  const plan = planOf([CLASH, planned("b.csv")]);
  expect(rowsOf(plan, "upload", NO_CHOICES).map((row) => row.target)).toEqual(["raw/a-2.csv", "raw/b.csv"]);
  const replacing: Choices = { ...NO_CHOICES, taken: new Map([[0, "replace"]]) };
  const rows = rowsOf(plan, "upload", replacing);
  expect(rows[0]).toMatchObject({ target: "raw/a.csv", replaces: true });
  expect(buttonWords(rows, "upload")).toBe("Upload 2 files, replace 1");
  expect(goingOf(rowsOf(plan, "upload", { ...NO_CHOICES, taken: new Map([[0, "skip"]]) }))).toHaveLength(1);
});

test("a file that's there already isn't sent again", () => {
  const rows = rowsOf(planOf([CLASH]), "upload", { ...NO_CHOICES, same: new Set([0]) });
  expect(rows[0]).toMatchObject({ state: "same", target: "" });
  expect(headline(rows, "upload")).toBe("Nothing to upload: every file is already there or left out");
});

test("passwords and system files stay behind until they're ticked", () => {
  for (const path of [".env", "app/.env.local", "keys/id_rsa", "x.pem", ".aws/config", "credentials"]) {
    expect(leftOutReason(path)).toBe("Often holds passwords");
  }
  for (const path of [".DS_Store", "__MACOSX/a/b", "a/._b.csv", ".ipynb_checkpoints/x.ipynb"]) {
    expect(leftOutReason(path)).toContain("System file");
  }
  for (const path of ["environment.csv", "monkey.csv", "credentials_guide.md"]) expect(leftOutReason(path)).toBe("");
  const plan = planOf([planned(".env")]);
  expect(goingOf(rowsOf(plan, "upload", NO_CHOICES))).toHaveLength(0);
  expect(goingOf(rowsOf(plan, "upload", { ...NO_CHOICES, ticks: new Map([[0, true]]) }))).toHaveLength(1);
  expect(goingOf(rowsOf(plan, "copy", NO_CHOICES))).toHaveLength(1);
});

test("the tree puts files to decide on first and marks folders that are there", () => {
  const files = [planned("z.txt"), planned("old/x.csv"), planned("new/deep/y.csv"), CLASH];
  const rows = rowsOf(planOf(files), "upload", NO_CHOICES);
  const lines = treeLines(rows, new Set(["new/"]), new Set(["old/"]));
  expect(lines.map((line) => line.name)).toEqual(["a.csv", "new", "old", "x.csv", "z.txt"]);
  expect(lines.map((line) => line.kind === "folder" && line.exists)).toEqual([false, false, true, false, false]);
});

test("what will happen: what it starts, what's lost, what it costs", () => {
  const lambda = { target: "Lambda function", name: "etl", prefix: "raw/", suffix: ".csv" };
  const trigger = { ...lambda, on_whole: true, on_parts: false };
  const files = [CLASH, planned("b.csv"), planned("big.csv", { size: 9 * 1024 ** 2 }), planned("c.txt")];
  const plan = planOf(files, { triggers: [trigger] });
  const said = (choices: Choices, from = plan) => consequencesOf(from, rowsOf(from, "upload", choices), "upload");
  expect(said(NO_CHOICES).map((each) => each.lead)).toEqual([
    "Starts etl twice.",
    "Nothing is overwritten.",
    "Less than $0.01 a month to keep.",
  ]);
  const replace: Choices = { ...NO_CHOICES, taken: new Map([[0, "replace"]]) };
  expect(said(replace)[1]).toMatchObject({ tone: "bad", lead: "1 file will be gone for good." });
  expect(said(replace, { ...plan, versioning: "Enabled" })[1]?.tone).toBe("ok");
  expect(said(replace, { ...plan, versioning: "" })[1]?.lead).toContain("may be gone");
});

test("what the box says about a path", () => {
  const there: Destination = {
    uri: "s3://lake/raw/",
    bucket: "lake",
    prefix: "raw/",
    state: "exists",
    steps: [],
    folders: 1,
    files: 4,
    more: false,
    is_file: false,
    meant: "",
    suggestions: [],
    why: "",
  };
  expect(destinationWords(there)).toMatchObject({ tone: "ok", rest: "4 files and 1 folder in it now." });
  const steps = [
    { name: "lake", uri: "s3://lake/", exists: true },
    { name: "rwa", uri: "s3://lake/rwa/", exists: false },
  ];
  expect(destinationWords({ ...there, state: "new", steps })).toMatchObject({ rest: "rwa/ will be created." });
  expect(destinationWords({ ...there, state: "no_bucket" }).lead).toBe("There's no bucket called lake.");
});

test("what's coming in is named as it will be there", () => {
  const rows = rowsOf(
    planOf([CLASH, planned("week/a.csv"), planned("week/b.csv"), planned(".env")]),
    "upload",
    NO_CHOICES,
  );
  expect(topNames(goingOf(rows))).toEqual(["a-2.csv", "week/"]);
});

test("the same thing in Python, and recent places", () => {
  const plan = planOf([planned("b.csv", { source: "s3://other/x/b.csv" })]);
  const rows = rowsOf(plan, "copy", NO_CHOICES);
  expect(pythonFor(plan, rows, "upload")).toContain('s3.upload_file("b.csv", "lake", "raw/b.csv")');
  expect(pythonFor(plan, rows, "copy")).toContain(
    's3.copy(\n    {"Bucket": "other", "Key": "x/b.csv"},\n    "lake",\n',
  );
  expect(headline(rows, "copy", "lake")).toBe("1 file to copy, 1.0 KB");
  const there = planOf([planned("b.csv", { source: "s3://lake/raw/b.csv", state: "same" })]);
  expect(headline(rowsOf(there, "copy", NO_CHOICES), "copy", "lake")).toContain("where they are now");
  expect(withRecent(["a", "b", "c", "d"], "c")).toEqual(["c", "a", "b", "d"]);
});
