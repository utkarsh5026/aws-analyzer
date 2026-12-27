import { describe, expect, it } from "vitest";
import { pageAddress } from "./agent";

describe("pageAddress", () => {
  it("is relative, so it works behind the notebook's proxy", () => {
    expect(pageAddress("ab12")).toBe("api/agent/pages/ab12");
    expect(pageAddress("ab12", true)).toBe("api/agent/pages/ab12?download=1");
  });
});
