import { describe, expect, it } from "vitest";
import { excerptOf } from "./excerpt";

describe("what a cell shows of a long text", () => {
  it("is its start, on one line", () => {
    expect(excerptOf("one\n  two three", 9, "")).toBe("one two…");
    expect(excerptOf("short", 60, "")).toBe("short");
  });

  it("is the part round a match that's further in", () => {
    const text = `${"a".repeat(5000)} refund ${"b".repeat(5000)}`;
    const shown = excerptOf(text, 60, "refund");
    expect(shown).toContain("refund");
    expect(shown.startsWith("…") && shown.endsWith("…")).toBe(true);
    expect(shown.length).toBeLessThan(70);
  });
});
