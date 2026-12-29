import { parser } from "@lezer/python";
import { describe, expect, it } from "vitest";
import { ParsedFile } from "./parsed";

const CODE = `import json

def load(rows):
    for row in rows:
        save(row)

def save(row):
    print(row.id)
`;
const file = new ParsedFile(CODE, parser.parse(CODE));

describe("a parsed file", () => {
  it("knows its lines", () => {
    expect(file.lines).toBe(9);
    expect(file.lineText(3)).toBe("def load(rows):");
    expect(file.lineText(9)).toBe("");
    expect(file.clamp(40)).toBe(9);
  });

  it("leaves Windows line endings out of its lines", () => {
    const windows = new ParsedFile("a = 1\r\nb = 2\r\n");
    expect([windows.lineText(1), windows.lineText(2)]).toEqual(["a = 1", "b = 2"]);
    expect(windows.placeOf(7)).toEqual({ line: 2, column: 1 });
  });

  it("colours one line at a time, whole", () => {
    const pieces = file.lineInColour(3);
    expect(pieces.map(({ text }) => text).join("")).toBe("def load(rows):");
    expect(pieces[0]).toEqual({ text: "def", style: "tok-keyword" });
    expect(file.lineInColour(2)).toEqual([]);
  });

  it("says what a line is inside", () => {
    expect(file.path(5).map(({ label }) => label)).toEqual(["load", "for row in rows"]);
  });

  it("finds the name at a place and what the file says of it", () => {
    const name = file.nameAt(5, 10);
    expect(name).toEqual({ name: "save", line: 5, column: 9 });
    expect(name && file.factsOf(name)).toEqual({ name: "save", line: 7, isDefined: true, uses: 2 });
    expect(file.nameAt(1, 3)).toBeNull();
  });

  it("says nothing of an attribute the file doesn't define", () => {
    const name = file.nameAt(8, 16);
    expect(name?.name).toBe("id");
    expect(name && file.factsOf(name)).toBeNull();
  });

  it("is plain text before it's parsed", () => {
    const plain = new ParsedFile(CODE);
    expect(plain.lineInColour(1)).toEqual([{ text: "import json", style: "" }]);
    expect(plain.outline()).toEqual([]);
  });
});
