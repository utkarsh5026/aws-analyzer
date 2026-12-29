import { describe, expect, it } from "vitest";
import { BIGGEST_CODE, clampSideWidth, codeLookFrom, FIRST_CODE_LOOK, SMALLEST_CODE } from "./codeLook";

describe("the code editor's look", () => {
  it("comes back as it was kept", () => {
    const look = { theme: "dracula", size: 15, isSideOpen: false, sideWidth: 320, hasMap: true, isFormatted: true };
    expect(codeLookFrom(JSON.stringify(look))).toEqual(look);
  });

  it("is the first one for what can't be read", () => {
    for (const text of [null, "", "{", "null", '{"theme": "vim", "size": "big", "sideWidth": -4}']) {
      expect(codeLookFrom(text)).toEqual(FIRST_CODE_LOOK);
    }
  });

  it("leaves the map of the file off until it's asked for", () => {
    expect(codeLookFrom('{"theme": "dracula", "size": 15}').hasMap).toBe(false);
  });

  it("keeps sizes and widths within reason", () => {
    expect(codeLookFrom('{"size": 200}').size).toBe(BIGGEST_CODE);
    expect(codeLookFrom('{"size": 1}').size).toBe(SMALLEST_CODE);
    expect(clampSideWidth(20, 1400)).toBe(180);
    expect(clampSideWidth(2000, 1400)).toBe(700);
  });
});
