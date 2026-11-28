import { describe, expect, it } from "vitest";
import { kindOf, kindOfType, kindWords } from "./fileKinds";

describe("a file's kind", () => {
  it("groups types the way the reports' icons do", () => {
    expect(kindOfType("parquet")).toBe("table");
    expect(kindOfType("CSV")).toBe("table");
    expect(kindOfType("safetensors")).toBe("model");
    expect(kindOfType("tar")).toBe("archive");
    expect(kindOfType("jpg")).toBe("image");
    expect(kindOfType("ipynb")).toBe("notebook");
  });

  it("is a plain file for a type it doesn't know, or none", () => {
    expect(kindOfType("weird")).toBe("file");
    expect(kindOfType("")).toBe("file");
  });

  it("puts buckets and folders first, whatever their names", () => {
    expect(kindOf({ kind: "bucket", type: "" })).toBe("bucket");
    expect(kindOf({ kind: "folder", type: "" })).toBe("folder");
    expect(kindOf({ kind: "file", type: "log" })).toBe("log");
    expect(kindWords("sheet")).toBe("Spreadsheet");
  });
});
