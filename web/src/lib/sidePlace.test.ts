import { describe, expect, it } from "vitest";
import { otherPlace, sidePlaceFrom } from "./sidePlace";

describe("sidePlaceFrom", () => {
  it("reads back the edge that was kept", () => {
    expect(sidePlaceFrom("right")).toBe("right");
    expect(sidePlaceFrom("left")).toBe("left");
  });

  it("is the left when nothing usable was kept", () => {
    expect(sidePlaceFrom(null)).toBe("left");
    expect(sidePlaceFrom("top")).toBe("left");
  });
});

describe("otherPlace", () => {
  it("is the opposite edge", () => {
    expect(otherPlace("left")).toBe("right");
    expect(otherPlace("right")).toBe("left");
  });
});
