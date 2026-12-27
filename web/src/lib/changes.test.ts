import { describe, expect, it } from "vitest";
import type { ChangesPage, FileChange, VersionStop } from "../api/changes";
import {
  callsByLine,
  changesAddress,
  changesRoute,
  diffRows,
  isBetween,
  linesSkipped,
  railStops,
  shownFile,
  stopName,
} from "./changes";

const DIFF = ["@@ -2,2 +2,3 @@", " a", "+b", " c", "@@ -10 +11 @@", "-old", "+new"];

function file(path: string, lines: string[] = []): FileChange {
  return {
    path,
    lines,
    status: "changed",
    old_size: 1,
    new_size: 1,
    added: 0,
    removed: 0,
    definitions: [],
    truncated: false,
    note: null,
  };
}

function stop(ref: string): VersionStop {
  return { ref, description: "", changed: null, same_code: null };
}

function pageOf(old: string, after: string, refs: string[]): ChangesPage {
  const side = (ref: string) => ({ ref, label: ref, changed: null });
  return {
    old: old ? side(old) : null,
    new: side(after),
    versions: refs.map(stop),
  } as unknown as ChangesPage;
}

describe("the tab's addresses", () => {
  it("name only what was picked", () => {
    expect(changesAddress("etl", {})).toBe("api/lambda_functions/functions/etl/changes");
    expect(changesAddress("etl", { old: "3", new: "$LATEST", file: "app.py" })).toBe(
      "api/lambda_functions/functions/etl/changes?old=3&new=%24LATEST",
    );
    expect(changesRoute("etl", {})).toBe("#/lambda_functions/@function/etl?tab=changes");
    expect(changesRoute("etl", { new: "4", file: "app.py" })).toContain("tab=changes&new=4&file=app.py");
  });
});

describe("diffRows", () => {
  it("numbers each line on the side it's on", () => {
    expect(diffRows(DIFF).map((row) => [row.kind, row.old, row.new, row.text])).toEqual([
      ["hunk", null, null, "@@ -2,2 +2,3 @@"],
      ["same", 2, 2, "a"],
      ["added", null, 3, "b"],
      ["same", 3, 4, "c"],
      ["hunk", null, null, "@@ -10 +11 @@"],
      ["removed", 10, null, "old"],
      ["added", null, 11, "new"],
    ]);
  });

  it("counts the lines left out between hunks", () => {
    const rows = diffRows(DIFF);
    expect(linesSkipped(rows, 0)).toBe(0);
    expect(linesSkipped(rows, 4)).toBe(6);
  });
});

it("opens the file asked for, else the first with lines to read", () => {
  const files = [file("logo.png"), file("app.py", DIFF)];
  expect(shownFile(files, "logo.png")?.path).toBe("logo.png");
  expect(shownFile(files, "gone.py")?.path).toBe("app.py");
  expect(shownFile([file("logo.png")], "")?.path).toBe("logo.png");
  expect(shownFile([], "")).toBeNull();
});

it("puts a file's new calls on their lines", () => {
  const call = { label: "S3 PutObject", permission: "s3:PutObject", file: "app.py", line: 7 };
  const found = callsByLine([call, { ...call, label: "SQS SendMessage" }, { ...call, file: "b.py" }], "app.py");
  expect(found.get(7)?.map((each) => each.label)).toEqual(["S3 PutObject", "SQS SendMessage"]);
  expect(found.size).toBe(1);
});

describe("the rail", () => {
  const refs = ["$LATEST", ...Array.from({ length: 14 }, (_, index) => String(14 - index))];

  it("shows the newest versions oldest first, and an older one compared", () => {
    const shown = railStops(pageOf("2", "$LATEST", refs)).map((each) => each.ref);
    expect(shown).toHaveLength(10);
    expect(shown[0]).toBe("2");
    expect(shown.at(-1)).toBe("$LATEST");
  });

  it("joins the versions between the two compared", () => {
    const page = pageOf("12", "14", refs);
    const stops = railStops(page);
    const joined = stops.filter((_, index) => isBetween(stops, page, index)).map((each) => each.ref);
    expect(joined).toEqual(["12", "13", "14"]);
    expect(isBetween(stops, pageOf("", "14", refs), 3)).toBe(false);
  });

  it("names a version under its dot", () => {
    expect([stopName("3"), stopName("$LATEST")]).toEqual(["v3", "$LATEST"]);
  });
});
