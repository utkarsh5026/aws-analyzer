import { describe, expect, it } from "vitest";
import { changeableAddress, pageAddress } from "./agent";

describe("pageAddress", () => {
  it("is relative, so it works behind the notebook's proxy", () => {
    expect(pageAddress("ab12")).toBe("api/agent/pages/ab12");
    expect(pageAddress("ab12", true)).toBe("api/agent/pages/ab12?download=1");
  });

  it("opens a page that can be changed at the part that changed", () => {
    expect(changeableAddress("ab12", 0)).toBe("api/agent/pages/ab12?change=1");
    expect(changeableAddress("ab12", 3)).toBe("api/agent/pages/ab12?change=1#aa-piece-3");
  });
});
