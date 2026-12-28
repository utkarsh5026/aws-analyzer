import { describe, expect, it } from "vitest";
import type { PageFile } from "../api/code";
import { isMention, MOST_MENTIONED, mentionAt, mentionParts, mentionsIn, withMention } from "./mentions";

const file = (path: string, kind: PageFile["kind"] = "own"): PageFile => ({ path, kind, size: 10 });
const FILES = [file("etl.py"), file("src/db.py"), file("a/util.py"), file("b/util.py"), file(".env", "secret")];

describe("the @ being typed", () => {
  it("is found at the cursor, wherever that is", () => {
    expect(mentionAt("look at @db", 11)).toEqual({ from: 8, query: "db" });
    expect(mentionAt("@", 1)).toEqual({ from: 0, query: "" });
    expect(mentionAt("(@db and more", 4)).toEqual({ from: 1, query: "db" });
  });

  it("isn't an email address, nor an @ already finished", () => {
    expect(mentionAt("ana@acme", 8)).toBeNull();
    expect(mentionAt("@db.py why", 10)).toBeNull();
  });

  it("becomes the file picked, keeping the words after it", () => {
    expect(withMention("is @db right?", { from: 3, query: "db" }, "src/db.py")).toEqual({
      text: "is @src/db.py right?",
      caret: 14,
    });
  });
});

describe("the files a question names", () => {
  it("are read by path or by a name only one file has, each once", () => {
    expect(mentionsIn("compare @etl.py, @db.py and @src/db.py.", FILES)).toEqual([
      { file: "etl.py", lines: "" },
      { file: "src/db.py", lines: "" },
    ]);
  });

  it("can name lines", () => {
    expect(mentionsIn("see @db.py:20-30 (@etl.py:4)", FILES)).toEqual([
      { file: "src/db.py", lines: "20-30" },
      { file: "etl.py", lines: "4" },
    ]);
  });

  it("leave out one that isn't there, that two files share, and a secrets file", () => {
    expect(mentionsIn("@nothing.py @util.py @.env", FILES)).toEqual([]);
  });

  it("are at most a few", () => {
    const many = Array.from({ length: MOST_MENTIONED + 3 }, (_, index) => file(`f${index}.py`));
    expect(mentionsIn(many.map((each) => `@${each.path}`).join(" "), many)).toHaveLength(MOST_MENTIONED);
  });

  it("go with the question as parts of what it's about", () => {
    expect(mentionParts([{ file: "src/db.py", lines: "20-30" }])).toEqual([
      { key: "mentioned_file", value: "src/db.py:20-30", text: "@src/db.py:20-30" },
    ]);
    expect(isMention("@src/db.py:20-30")).toBe(true);
    expect(isMention("etl.py:20-30")).toBe(false);
  });
});
