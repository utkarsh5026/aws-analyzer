import { describe, expect, it } from "vitest";
import type { ReadMore, RunsPage } from "../api/types";
import { askBody, keptWords, moreWords, raiseWords, readsAsRequest, searchParts } from "./logAsk";

const MORE: ReadMore = {
  limit: 3000,
  since: "2026-11-01",
  covered_from: "2026-11-18",
  found: 0,
  read: 0,
  needs: 22000,
  next: 30000,
  is_enough: true,
};
const asIs = (iso: string) => iso;

describe("asking in words", () => {
  it("sends the function's own fields and its runs' times, and no line", () => {
    const page = {
      timeout_s: 60,
      runs: [{ duration_ms: 900 }, { duration_ms: null }, { duration_ms: 100 }, { duration_ms: 5000 }],
      fields: [
        { name: "duration", logged: false },
        { name: "rows", logged: true },
      ],
    } as unknown as RunsPage;
    expect(askBody("slow", page, "the last hour", "UTC")).toEqual({
      words: "slow",
      fields: ["rows"],
      seen: { runs: 3, median_ms: 900, slowest_ms: 5000, timeout_s: 60, window: "the last hour" },
      zone: "UTC",
    });
    expect(askBody("slow", null, "", "UTC").seen.median_ms).toBeNull();
  });

  it("tells a request from a search", () => {
    expect(readsAsRequest("payment errors in the last 20 days")).toBe(true);
    expect(readsAsRequest("Task timed out")).toBe(false);
    expect(readsAsRequest("KeyError AND refund OR card")).toBe(false);
    expect(readsAsRequest("duration > 5s and cold")).toBe(false);
  });

  it("takes either part off a search that has both", () => {
    const [words, condition] = searchParts("KeyError", "duration > 5s");
    expect(words?.without).toEqual({ search: "duration > 5s", where: "" });
    expect(condition?.without).toEqual({ search: "KeyError", where: "" });
    expect(searchParts("KeyError", "")).toEqual([]);
  });
});

describe("what a read left out", () => {
  it("says how far it got and asks to raise the limit", () => {
    expect(moreWords(MORE, asIs)).toContain("only got back to 2026-11-18");
    expect(raiseWords(MORE)).toContain("from 3,000 to 30,000 log lines, which should cover all of it?");
    expect(raiseWords({ ...MORE, is_enough: false })).toContain("may not reach the end");
  });

  it("says when some of the runs found weren't read, and when there's no bigger limit", () => {
    const some = { ...MORE, covered_from: null, found: 342, read: 30, next: null };
    expect(moreWords(some, asIs)).toContain("in 342 places, and only the newest 30");
    expect(moreWords(some, asIs)).toContain("the most one search reads");
    expect(raiseWords(some)).toBe("");
  });

  it("names the days the log group no longer has", () => {
    expect(keptWords({ days: 7, asked_days: 20 })).toContain("kept for 7 days");
  });
});
