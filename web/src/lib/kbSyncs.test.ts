import { describe, expect, it } from "vitest";
import type { ListedSync } from "../api/kb";
import { syncEffect, syncStarted, syncsVerdictLinks } from "./kbSyncs";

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
