import { describe, expect, it } from "vitest";
import { chatLookFrom, clampChatWidth, FIRST_LOOK, nextSize, textPx } from "./codeChat";

describe("the editor's chat", () => {
  it("reads its look back, and starts over on what isn't one", () => {
    const look = { place: "code", size: "large", width: 410, isWhole: true } as const;
    expect(chatLookFrom(JSON.stringify(look))).toEqual(look);
    expect(chatLookFrom(null)).toEqual(FIRST_LOOK);
    expect(chatLookFrom("null")).toEqual(FIRST_LOOK);
    expect(chatLookFrom("{oops")).toEqual(FIRST_LOOK);
    expect(chatLookFrom('{"place":"moon","size":9,"width":-4,"isWhole":"yes"}')).toEqual(FIRST_LOOK);
  });

  it("goes round the text sizes, bigger as a tab", () => {
    expect(nextSize("small")).toBe("medium");
    expect(nextSize("large")).toBe("small");
    expect(textPx({ place: "tab", size: "small" })).toBeGreaterThan(textPx({ place: "code", size: "small" }));
  });

  it("keeps the panel wide enough to read and the code in view", () => {
    expect(clampChatWidth(100, 1400)).toBe(300);
    expect(clampChatWidth(1200, 1400)).toBe(840);
    expect(clampChatWidth(400, 1400)).toBe(400);
  });
});
