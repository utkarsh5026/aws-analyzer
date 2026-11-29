import { describe, expect, it } from "vitest";
import { pathKey, safeHref, scoreText, shareWidth, treeMarks } from "./bedrockParts";

describe("the Bedrock blocks' parts", () => {
  it("opens only http(s) and mailto links", () => {
    expect(safeHref(" https://acme.example/a ")).toBe("https://acme.example/a");
    expect(safeHref("mailto:help@acme.example")).toBe("mailto:help@acme.example");
    expect(safeHref("javascript:alert(1)")).toBe("");
    expect(safeHref("data:text/html,x")).toBe("");
    expect(safeHref("")).toBe("");
  });

  it("finds a JSON path's mark and note whatever the key's type", () => {
    const marked = treeMarks(
      [{ path: ["retrievalConfiguration", "vectorSearchConfiguration", "numberOfResults"], why: "yours" }],
      [{ path: ["items", 0], note: "first" }],
    );
    expect(marked.marks.get(pathKey(["retrievalConfiguration", "vectorSearchConfiguration", "numberOfResults"]))).toBe(
      "yours",
    );
    expect(marked.notes.get(pathKey(["items", "0"]))).toBe("first");
    expect(pathKey(["a.b", "c"])).not.toBe(pathKey(["a", "b.c"]));
  });

  it("keeps a bar inside its track and writes scores as the reports do", () => {
    expect(shareWidth(0.5)).toBe("50.0%");
    expect(shareWidth(1.4)).toBe("100.0%");
    expect(shareWidth(null)).toBe("0.0%");
    expect(scoreText(0.8213)).toBe("0.82");
    expect(scoreText(0.8213, 3)).toBe("0.821");
    expect(scoreText(null)).toBe("");
  });
});
