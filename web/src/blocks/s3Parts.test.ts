import { describe, expect, it } from "vitest";
import { barWidth, groupFlow, headingLevel, isHeading, pictureSource, stepPage } from "./s3Parts";
import type { FlowItem } from "./s3Types";

describe("pictureSource", () => {
  it("makes a data: address for an image type", () => {
    expect(pictureSource("image/png", "AAAA")).toBe("data:image/png;base64,AAAA");
    expect(pictureSource("image/svg+xml", "AAAA")).toBe("data:image/svg+xml;base64,AAAA");
  });

  it("refuses anything that isn't an image, or has no bytes", () => {
    expect(pictureSource("text/html", "AAAA")).toBe("");
    expect(pictureSource('image/png" onerror="x', "AAAA")).toBe("");
    expect(pictureSource("", "AAAA")).toBe("");
    expect(pictureSource("image/png", "")).toBe("");
  });
});

describe("groupFlow", () => {
  it("gathers list items that follow each other into one list", () => {
    const items: FlowItem[] = [
      { role: "p", text: "a" },
      { role: "li", text: "one", numbered: false },
      { role: "li", text: "two", numbered: false },
      { role: "p", text: "b" },
      { role: "li", text: "three", numbered: false },
    ];
    const groups = groupFlow(items);
    expect(groups.map((group) => (group.list ? group.items.length : 0))).toEqual([0, 2, 0, 1]);
  });
});

describe("the rest", () => {
  it("draws a sliver for a small share and nothing for none", () => {
    expect(barWidth(0)).toBe("0%");
    expect(barWidth(0.001)).toBe("1.0%");
    expect(barWidth(0.5)).toBe("50.0%");
  });

  it("reads heading levels", () => {
    expect(headingLevel("title")).toBe(0);
    expect(headingLevel("h1")).toBe(1);
    expect(headingLevel("h6")).toBe(3);
    expect(isHeading("h2")).toBe(true);
    expect(isHeading("p")).toBe(false);
  });

  it("steps through pages without leaving them", () => {
    expect(stepPage(0, -1, 3)).toBe(0);
    expect(stepPage(1, 1, 3)).toBe(2);
    expect(stepPage(2, 1, 3)).toBe(2);
  });
});
