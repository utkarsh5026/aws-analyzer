import { describe, expect, it } from "vitest";
import {
  type Formatted,
  fileLine,
  formattedFile,
  formattedJson,
  formattedLine,
  LAID_OUT,
  NOT_JSON,
} from "./formatJson";

function laidOut(source: string): Formatted {
  const formatted = formattedFile(source);
  if (typeof formatted === "string") throw new Error(formatted);
  return formatted;
}

describe("JSON laid out", () => {
  it("reads as JSON.stringify writes it", () => {
    const values = [
      { a: 1, b: [], c: {}, d: [1, [2, { e: null }], "x, y: {z}"], 'f\\"g': [[], {}], h: { i: { j: true } } },
      [],
      {},
      [[[]]],
      'just "text"',
      -1.5,
    ];
    for (const value of values) {
      expect(formattedJson(JSON.stringify(value))?.text).toBe(JSON.stringify(value, null, 2));
      expect(formattedJson(JSON.stringify(value, null, 7))?.text).toBe(JSON.stringify(value, null, 2));
    }
  });

  it("keeps every number, escape and repeated key as written", () => {
    expect(formattedJson('{"id":12345678901234567890,"n":1.0,"e":1E5,"u":"\\u00e9","id":2}')?.text).toBe(
      '{\n  "id": 12345678901234567890,\n  "n": 1.0,\n  "e": 1E5,\n  "u": "\\u00e9",\n  "id": 2\n}',
    );
  });

  it("takes JSON Lines, a value after another", () => {
    const { text, cameFrom } = laidOut('{"a":1}\n{"b":[2]}\n\n3\n');
    expect(text).toBe('{\n  "a": 1\n}\n{\n  "b": [\n    2\n  ]\n}\n3');
    expect(cameFrom).toEqual([1, 1, 1, 2, 2, 2, 2, 2, 4]);
  });

  it("says why a file is shown as it is", () => {
    expect(formattedFile('{"a": 1,}')).toBe(NOT_JSON);
    expect(formattedFile("")).toBe(NOT_JSON);
    expect(formattedFile('{\n  "a": 1\n}\n')).toBe(LAID_OUT);
    expect(formattedJson("{a")).toBeNull();
  });

  it("drops the byte order mark some editors put first", () => {
    expect(laidOut('\uFEFF{"a":1}').text).toBe('{\n  "a": 1\n}');
  });

  it("finds a line of the file and back", () => {
    const formatted = laidOut('{"a":1,\n"b":[2,3]}');
    expect(formattedLine(formatted, 0)).toBe(0);
    expect(formattedLine(formatted, 2)).toBe(3);
    expect(formattedLine(formatted, 99)).toBe(7);
    expect(fileLine(formatted, 5)).toBe(2);
  });

  it("lays out a big file at once", () => {
    const rows = Array.from({ length: 40_000 }, (_, id) => ({ id, name: "order", tags: ["a", "b"] }));
    expect(laidOut(JSON.stringify(rows)).text).toBe(JSON.stringify(rows, null, 2));
  });
});
