import { describe, expect, it } from "vitest";
import {
  barWidth,
  groupFlow,
  headingLevel,
  isHeading,
  percentText,
  pictureSource,
  reportPictures,
  sharesOf,
  stepPage,
} from "./s3Parts";
import type { FlowItem, Picture } from "./s3Types";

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

describe("shares", () => {
  it("splits a total into shares", () => {
    expect(sharesOf([3, 1])).toEqual([0.75, 0.25]);
    expect(sharesOf([0, 0])).toEqual([0, 0]);
  });

  it("says a share in words", () => {
    expect(percentText(0.624)).toBe("62%");
    expect(percentText(0.004)).toBe("<1%");
    expect(percentText(0)).toBe("0%");
  });
});

describe("reportPictures", () => {
  it("lists every page of every pages block in order, and nothing else", () => {
    const page = (label: string) => ({ label, alt: "", mime: "image/png", data: "", size: "1 KB" }) as Picture;
    const blocks = [
      { kind: "pages", pictures: [page("Page 1")] },
      { kind: "text", title: "Text of page 1" },
      { kind: "pages", pictures: [page("Page 2"), page("Page 3")] },
    ];
    expect(reportPictures(blocks).map((picture) => picture.label)).toEqual(["Page 1", "Page 2", "Page 3"]);
  });
});
