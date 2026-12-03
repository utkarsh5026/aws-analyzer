import { describe, expect, it } from "vitest";
import { characterDelay, charactersPerStep, PLACEHOLDER_HOLD_MS, placeholderFrames, sharedStart } from "./typing";

describe("characterDelay", () => {
  it("types a short call slowly enough to read", () => {
    expect(characterDelay(10)).toBe(32);
  });

  it("types a long call quicker, so it still takes about the same time", () => {
    expect(characterDelay(50)).toBe(12);
  });

  it("never waits less than the fastest step", () => {
    expect(characterDelay(400)).toBe(8);
  });
});

describe("charactersPerStep", () => {
  it("adds one character at a time to a call of usual length", () => {
    expect(charactersPerStep(40)).toBe(1);
  });

  it("adds several to a very long one", () => {
    expect(charactersPerStep(300)).toBe(4);
  });
});

describe("placeholderFrames", () => {
  it("types the phrase, holds it, then takes back what the next phrase doesn't share", () => {
    const frames = placeholderFrames("Paste a link…", "Paste an ARN…", "Paste a link…");
    const texts = frames.map((frame) => frame.text);
    expect(texts[0]).toBe("Paste a");
    expect(frames.find((frame) => frame.waitMs === PLACEHOLDER_HOLD_MS)?.text).toBe("Paste an ARN…");
    expect(texts[texts.length - 1]).toBe("Paste an");
  });

  it("starts from nothing when the phrases share nothing", () => {
    expect(placeholderFrames("cd", "ab", "cd").map((frame) => frame.text)).toEqual(["", "a", "ab", "a"]);
  });
});

describe("sharedStart", () => {
  it("counts the characters two phrases start with alike", () => {
    expect(sharedStart("Search names", "Search ARNs")).toBe(7);
  });
});
