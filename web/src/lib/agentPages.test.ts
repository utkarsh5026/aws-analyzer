import { describe, expect, it } from "vitest";
import { PAGE_MESSAGE, PAGE_SHORTEST, PAGE_TALLEST, pageAddress, pageHeight } from "./agent";

describe("pageHeight", () => {
  it("reads the height a page sends, kept between the shortest and tallest", () => {
    expect(pageHeight({ kind: PAGE_MESSAGE, height: 612.4 })).toBe(613);
    expect(pageHeight({ kind: PAGE_MESSAGE, height: 10 })).toBe(PAGE_SHORTEST);
    expect(pageHeight({ kind: PAGE_MESSAGE, height: 99999 })).toBe(PAGE_TALLEST);
  });

  it("ignores anything else", () => {
    expect(pageHeight(null)).toBeNull();
    expect(pageHeight("600")).toBeNull();
    expect(pageHeight({ kind: "other", height: 600 })).toBeNull();
    expect(pageHeight({ kind: PAGE_MESSAGE, height: "600" })).toBeNull();
    expect(pageHeight({ kind: PAGE_MESSAGE, height: Number.NaN })).toBeNull();
  });
});

describe("pageAddress", () => {
  it("is relative, so it works behind the notebook's proxy", () => {
    expect(pageAddress("ab12")).toBe("api/agent/pages/ab12");
    expect(pageAddress("ab12", true)).toBe("api/agent/pages/ab12?download=1");
  });
});
