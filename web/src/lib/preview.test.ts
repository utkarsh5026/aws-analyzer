import { describe, expect, it } from "vitest";
import {
  cellText,
  isGzipped,
  isJsonLines,
  isShownByBrowser,
  jsonReading,
  parseDelimited,
  parseJsonLines,
  previewKind,
  rowsOfObjects,
  safeLink,
  separatorOf,
  typeOfName,
  wordWords,
} from "./preview";

describe("which preview a file gets", () => {
  it("reads tables, Parquet, JSON and text in the page", () => {
    expect(previewKind("csv", "a.csv")).toBe("table");
    expect(previewKind("csv", "a.csv.gz")).toBe("table");
    expect(previewKind("parquet", "part-0.parquet")).toBe("parquet");
    expect(previewKind("json", "a.json")).toBe("json");
    expect(previewKind("jsonl", "a.jsonl.gz")).toBe("jsonl");
    expect(previewKind("log", "app.log")).toBe("text");
    expect(previewKind("", "_SUCCESS")).toBe("text");
  });

  it("lets the browser show pictures, sound, video and PDFs, but not compressed ones", () => {
    expect(previewKind("png", "a.png")).toBe("image");
    expect(previewKind("mp4", "a.mp4")).toBe("video");
    expect(previewKind("pdf", "a.pdf")).toBe("pdf");
    expect(isShownByBrowser("pdf")).toBe(true);
    expect(previewKind("png", "a.png.gz")).toBe("report");
  });

  it("lays out Word files as pages, but not compressed or old binary ones", () => {
    expect(previewKind("docx", "Report.docx")).toBe("word");
    expect(previewKind("dotx", "letter.dotx")).toBe("word");
    expect(previewKind("docx", "a.docx.zst")).toBe("report");
    expect(previewKind("docx", "a.docx.gz")).toBe("report");
    expect(isShownByBrowser("word")).toBe(false);
  });

  it("keeps only the links a Word file may open", () => {
    expect(safeLink("https://example.com/a")).toBe("https://example.com/a");
    expect(safeLink(" mailto:team@example.com")).toBe("mailto:team@example.com");
    expect(safeLink("#_Toc123")).toBe("#_Toc123");
    expect(safeLink("javascript:alert(1)")).toBe("");
    expect(safeLink("file:///etc/passwd")).toBe("");
    expect(safeLink("../other.docx")).toBe("");
  });

  it("says how many pages it laid out", () => {
    expect(wordWords(1, "48 KB")).toBe("1 page. The whole file, 48 KB.");
    expect(wordWords(1200, "")).toBe("1,200 pages. The whole file.");
  });

  it("leaves the rest to the notebook's report", () => {
    expect(previewKind("doc", "a.doc")).toBe("report");
    expect(previewKind("pptx", "a.pptx")).toBe("report");
    expect(previewKind("csv", "a.csv.zst")).toBe("report");
    expect(previewKind("npy", "a.npy")).toBe("report");
    expect(isGzipped("a.csv.GZ")).toBe(true);
    expect(separatorOf("tsv")).toBe("\t");
  });

  it("works out a type from a name, for a file not listed yet", () => {
    expect(typeOfName("part-0.parquet")).toBe("parquet");
    expect(typeOfName("a.CSV.gz")).toBe("csv");
    expect(typeOfName("x.jpeg")).toBe("jpg");
    expect(typeOfName("README")).toBe("");
    expect(typeOfName(".hidden")).toBe("");
  });
});

describe("reading the first bytes", () => {
  it("reads delimited text with quotes, doubled quotes and line breaks in a field", () => {
    const text = 'id,name,note\n1,"Smith, J","said ""hi"""\r\n2,Lee,"two\nlines"\n';
    expect(parseDelimited(text, ",", 10)).toEqual({
      columns: ["id", "name", "note"],
      rows: [
        ["1", "Smith, J", 'said "hi"'],
        ["2", "Lee", "two\nlines"],
      ],
    });
  });

  it("stops at the rows asked for, and leaves out a row cut off by the read", () => {
    const text = "a|b\n1|2\n3|4\n5|";
    expect(parseDelimited(text, "|", 1).rows).toEqual([["1", "2"]]);
    expect(parseDelimited(text, "|", 10, true).rows).toEqual([
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  it("reads JSON Lines into a column per key", () => {
    const values = parseJsonLines('{"a":1,"b":"x"}\n\nnot json\n{"b":"y","c":[1]}\n{"cut', 10, true);
    expect(values).toEqual([{ a: 1, b: "x" }, "not json", { b: "y", c: [1] }]);
    expect(rowsOfObjects(values)).toEqual({
      columns: ["a", "b", "c"],
      rows: [
        ["1", "x", ""],
        ["", "", ""],
        ["", "y", "[1]"],
      ],
    });
  });

  it("knows JSON Lines kept under a .json name", () => {
    expect(isJsonLines('{"a":1}\n{"a":2}\n')).toBe(true);
    expect(isJsonLines('{"a":1}\n{"a"', true)).toBe(true);
    expect(isJsonLines("hello\nworld")).toBe(false);
    expect(isJsonLines("")).toBe(false);
  });

  it("reads an object on one line as JSON, not as JSON Lines of one row", () => {
    expect(jsonReading('{"claim":"C-1","notes":"long"}')).toEqual({
      kind: "value",
      value: { claim: "C-1", notes: "long" },
    });
    expect(jsonReading('{"a":1}\n{"a":2}\n')).toEqual({ kind: "lines" });
    expect(jsonReading('{"a":1}\n{"a"', true)).toEqual({ kind: "lines" });
    expect(jsonReading("{not json")).toEqual({ kind: "text" });
  });

  it("writes cells readably", () => {
    expect(cellText(null)).toBe("");
    expect(cellText(12n)).toBe("12");
    expect(cellText(new Date("2026-11-01T00:00:00Z"))).toBe("2026-11-01T00:00:00Z");
    expect(cellText({ big: 3n })).toBe('{"big":"3"}');
    expect(cellText(new Uint8Array(4))).toBe("4 bytes");
  });
});
