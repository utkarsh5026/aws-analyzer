import { describe, expect, it } from "vitest";
import type { PageTable, ReadFound } from "../api/dynamodb";
import { countWordsOf, foundWords, reachesFor, wholeReadWords } from "./tableReads";

const FOUND = {
  kind: "count",
  scanned: 12_000,
  read_units: 300,
  cost: 0.0000375,
  is_whole: true,
  is_stopped: false,
  matched: 40,
  missing: 0,
  distinct: 0,
  values: [],
  largest: [],
} as ReadFound;
const ON_DEMAND = { read_price: 0.000000125 } as PageTable;

describe("a read of many items", () => {
  it("offers only what's less than all of it, then all of it", () => {
    expect(reachesFor(500).map((reach) => reach.limit)).toEqual([undefined]);
    expect(reachesFor(50_000).map((reach) => reach.limit)).toEqual([10_000, undefined]);
    expect(reachesFor(null)).toHaveLength(3);
  });

  it("says first what it would read and cost", () => {
    expect(wholeReadWords(ON_DEMAND, 1200, 80 * 1024)).toBe("about 1,200 items, 10 read units, under a cent");
    expect(wholeReadWords(ON_DEMAND, 9e8, 800 * 1024 ** 3)).toContain("about $13.11");
    expect(wholeReadWords({ read_price: null } as PageTable, 1, 50)).toBe("about 1 item, 1 read unit");
    expect(wholeReadWords(ON_DEMAND, 408, 0)).toBe("about 408 items");
    expect(wholeReadWords(ON_DEMAND, null, null)).toContain("hasn't said");
  });

  it("says what it went through, and when it was stopped", () => {
    expect(foundWords(FOUND)).toBe("12,000 items read, all there are · 300 read units");
    expect(foundWords({ ...FOUND, is_whole: false })).toContain("the first ones");
    expect(foundWords({ ...FOUND, is_whole: false, is_stopped: true, cost: 1.2 })).toContain("until you stopped it");
  });

  it("counts what matches, at least when it was stopped", () => {
    expect(countWordsOf({ ...FOUND, matched: 12_000 }, false)).toBe("12,000 items");
    expect(countWordsOf(FOUND, true)).toBe("40 of 12,000 items match");
    expect(countWordsOf({ ...FOUND, matched: 1, is_stopped: true }, true)).toBe("at least 1 of 12,000 items matches");
  });
});
