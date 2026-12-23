import { describe, expect, it } from "vitest";
import { locatePassage } from "./locate";

function foundIn(text: string, passage: string): string[] {
  return locatePassage(text, passage).spans.map(([start, end]) => text.slice(start, end));
}

describe("where a passage is in its file", () => {
  it("finds it whatever its spaces, case and markup", () => {
    const file = "# Errors\n\n**Error E1234** means the\ncard issuer *declined* it.\n\nNext.";
    expect(locatePassage(file, "error E1234 means the card issuer declined it.").found).toBe("whole");
    expect(foundIn(file, "error E1234 means the card issuer declined it.")).toEqual([
      "Error E1234** means the\ncard issuer *declined* it",
    ]);
  });

  it("marks the sentences it finds when the whole isn't there in one stretch", () => {
    const file = "Refunds are issued within seven days.\nPage 3 of 9\nStore credit is issued instantly to you.";
    const passage = "Refunds are issued within seven days. Store credit is issued instantly to you.";
    expect(locatePassage(file, passage).found).toBe("parts");
    expect(foundIn(file, passage)).toEqual([
      "Refunds are issued within seven days",
      "Store credit is issued instantly to you",
    ]);
  });

  it("says when nothing of it is there, without taking a short sentence for it", () => {
    expect(locatePassage("See below. Something else.", "See below. The old text of this policy.").found).toBe("none");
    expect(locatePassage("Anything", "…").found).toBe("none");
    expect(locatePassage("", "words").found).toBe("none");
  });

  it("keeps its place past letters that lowercase to more than one", () => {
    expect(foundIn("İİİ 𝒜 été: Größe", "größe")).toEqual(["Größe"]);
  });
});
