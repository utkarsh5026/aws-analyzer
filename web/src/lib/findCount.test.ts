import { describe, expect, it } from "vitest";
import { countWords, firstFrom, MOST_MATCHES, matchAt } from "./findCount";

const MATCHES = [
  { from: 4, to: 7 },
  { from: 20, to: 23 },
  { from: 41, to: 44 },
];
const WORDS = { words: "row", isPattern: false, isReadable: true };

describe("matchAt", () => {
  it("counts the selected match from 1, and says 0 for a selection that isn't one", () => {
    expect(matchAt(MATCHES, { from: 20, to: 23 })).toBe(2);
    expect(matchAt(MATCHES, { from: 20, to: 22 })).toBe(0);
  });
});

describe("firstFrom", () => {
  it("goes on from where the reader was, then round to the top", () => {
    expect(firstFrom(MATCHES, 10)?.from).toBe(20);
    expect(firstFrom(MATCHES, 90)?.from).toBe(4);
    expect(firstFrom([], 0)).toBeNull();
  });
});

describe("countWords", () => {
  it("says which match is shown and of how many", () => {
    expect(countWords(WORDS, MATCHES, 2)).toBe("2 of 3");
    expect(countWords(WORDS, MATCHES, 0)).toBe("3 matches");
    expect(countWords(WORDS, MATCHES.slice(0, 1), 0)).toBe("1 match");
  });

  it("says there are none, and nothing before anything's typed", () => {
    expect(countWords(WORDS, [], 0)).toBe("No matches");
    expect(countWords({ ...WORDS, words: "" }, [], 0)).toBe("");
  });

  it("says a half-typed pattern can't be read rather than that it isn't there", () => {
    expect(countWords({ words: "row(", isPattern: true, isReadable: false }, [], 0)).toBe("Not a valid pattern");
  });

  it("doesn't claim a whole count past where it stops counting", () => {
    const many = Array.from({ length: MOST_MATCHES }, (_, from) => ({ from, to: from + 1 }));
    expect(countWords(WORDS, many, 5)).toBe(`5 of ${MOST_MATCHES}+`);
  });
});
