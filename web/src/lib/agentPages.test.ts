import { describe, expect, it } from "vitest";
import { changeableAddress, pageAddress } from "./agent";

const EMBER = { style: "ember", accent: "" };
const TEAL = { style: "compact", accent: "#0a7480" };

describe("pageAddress", () => {
  it("is relative, so it works behind the notebook's proxy", () => {
    expect(pageAddress("ab12", EMBER)).toBe("api/agent/pages/ab12?style=ember");
    expect(pageAddress("ab12", TEAL, true)).toBe("api/agent/pages/ab12?download=1&style=compact&accent=0a7480");
  });

  it("opens a page that can be changed at the part that changed", () => {
    expect(changeableAddress("ab12", EMBER, 0)).toBe("api/agent/pages/ab12?style=ember&change=1");
    expect(changeableAddress("ab12", EMBER, 3)).toBe("api/agent/pages/ab12?style=ember&change=1#aa-piece-3");
  });
});
