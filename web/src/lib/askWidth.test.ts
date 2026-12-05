import { describe, expect, it } from "vitest";
import { askWidthFrom, clampAskWidth, NARROWEST, PAGE_KEPT, widthAt } from "./askWidth";

describe("the Ask drawer's width", () => {
  it("keeps a width within the window", () => {
    expect(clampAskWidth(500, 1600)).toBe(500);
    expect(clampAskWidth(800, 1600)).toBe(800);
    expect(clampAskWidth(100, 1600)).toBe(NARROWEST);
    expect(clampAskWidth(1500, 1600)).toBe(1600 - PAGE_KEPT);
  });

  it("never goes under the narrowest, even in a small window", () => {
    expect(clampAskWidth(900, 600)).toBe(NARROWEST);
  });

  it("reads the width from where the edge is dragged to", () => {
    expect(widthAt(1000, 1600, 1600)).toBe(600);
    expect(widthAt(1590, 1600, 1600)).toBe(NARROWEST);
  });

  it("reads a kept width back, or none", () => {
    expect(askWidthFrom("512")).toBe(512);
    expect(askWidthFrom(null)).toBeNull();
    expect(askWidthFrom("wide")).toBeNull();
    expect(askWidthFrom("-4")).toBeNull();
  });
});
