import { describe, expect, it } from "vitest";
import { highlightLines, loadParser } from "./highlight";

const text = (lines: { text: string }[][]) => lines.map((line) => line.map((piece) => piece.text).join(""));

describe("the Code tab's highlighter", () => {
  it("colours Python line by line without losing a character", async () => {
    const source = "def handler(event, context):\n    return event['id']  # the id\n";
    const lines = highlightLines(source, await loadParser("python"));
    expect(text(lines)).toEqual(source.split("\n"));
    expect(lines[0]?.[0]).toEqual({ text: "def", style: "tok-keyword" });
    expect(lines[0]?.find((piece) => piece.text === "handler")?.style).toContain("tok-definition");
    expect(lines[1]?.find((piece) => piece.text === "'id'")?.style).toBe("tok-string");
    expect(lines[1]?.find((piece) => piece.text === "# the id")?.style).toBe("tok-comment");
  });

  it("reads TypeScript, JSON and YAML, and leaves other text plain", async () => {
    expect(
      highlightLines("const n: number = 1;", await loadParser("typescript"))[0]?.some((piece) =>
        piece.style.includes("typeName"),
      ),
    ).toBe(true);
    expect(
      highlightLines('{"a": true}', await loadParser("json"))[0]?.find((piece) => piece.text === "true")?.style,
    ).toContain("tok-bool");
    expect(text(highlightLines("key: value\nn: 3", await loadParser("yaml")))).toEqual(["key: value", "n: 3"]);
    expect(highlightLines("<b>not html</b>", await loadParser("ruby"))).toEqual([
      [{ text: "<b>not html</b>", style: "" }],
    ]);
  });
});
