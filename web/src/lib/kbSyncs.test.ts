import { describe, expect, it } from "vitest";
import type { ListedSync, SyncPlan, SyncStep } from "../api/kb";
import { followEvery, planWords, stepsShown, syncEffect, syncedWords, syncStarted, syncsVerdictLinks } from "./kbSyncs";

const SYNC = { status: "COMPLETE", new: 0, modified: 0, deleted: 0, failed: 0 };

describe("a sync in words", () => {
  it("says what it did to the index, or that nothing had changed", () => {
    expect(syncEffect({ ...SYNC, new: 1200, failed: 2 })).toBe("1,200 added, 2 failed");
    expect(syncEffect(SYNC)).toBe("nothing had changed");
    expect(syncEffect({ ...SYNC, status: "FAILED" })).toBe("nothing indexed");
  });

  it("starts at a UTC time", () => {
    expect(syncStarted({ started: "2026-12-01T09:30:00+00:00" })).toBe("1 Dec, 09:30");
    expect(syncStarted({ started: null })).toBe("");
  });
});

describe("the verdict's button", () => {
  it("opens the failed files before the waiting ones", () => {
    const newest = [
      { data_source: "help", failed: 0 },
      { data_source: "docs", failed: 2 },
      { data_source: "docs", failed: 0 },
    ] as ListedSync[];
    expect(syncsVerdictLinks({ history: newest, waiting: 3 }, "kb")[0]?.href).toContain("state=failed");
    expect(syncsVerdictLinks({ history: newest.slice(2), waiting: 3 }, "kb")[0]?.label).toBe("Files to sync");
    expect(syncsVerdictLinks({ history: newest.slice(2), waiting: 0 }, "kb")).toEqual([]);
  });
});

const PLAN: SyncPlan = {
  total: 44,
  current: 37,
  new: 1,
  changed: 1,
  deleted: 1,
  failed: 2,
  unread: 2,
  expected: 5,
  is_partial: false,
};

describe("what the next sync has to do", () => {
  it("counts the files synced and what waits", () => {
    expect(syncedWords(PLAN)).toBe("37 of 44 files synced");
    expect(syncedWords({ ...PLAN, is_partial: true })).toBe("37 of at least 44 files synced");
    expect(planWords(PLAN)).toBe(
      "The next sync adds 1, updates 1, removes 1 and tries 2 that failed again. 2 can't be read by Bedrock.",
    );
  });

  it("says when nothing waits, or nothing is known", () => {
    const done = { ...PLAN, new: 0, changed: 0, deleted: 0, failed: 0, unread: 0 };
    expect(planWords(done)).toBe("Nothing is waiting for a sync.");
    expect(planWords({ ...done, new: 3 })).toBe("The next sync adds 3.");
    expect(syncedWords(null)).toBe("Bedrock keeps no list of its files");
  });

  it("keeps a data source on screen once its sync is done", () => {
    const step = (id: string, needs: boolean, running = "") =>
      ({ data_source_id: id, needs_sync: needs, running }) as SyncStep;
    const steps = [step("a", true), step("b", false), step("c", false, "J1"), step("d", false)];
    expect(stepsShown(steps, new Set(["d"])).map((each) => each.data_source_id)).toEqual(["a", "c", "d"]);
  });

  it("asks less often once a sync has been going a while", () => {
    expect(followEvery(0)).toBeLessThan(followEvery(10 * 60 * 1000));
  });
});
