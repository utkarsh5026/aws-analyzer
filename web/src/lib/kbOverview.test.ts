import { describe, expect, it } from "vitest";
import type { KbOverview, KbSync, StateCount } from "../api/kb";
import { countShares, kbVerdictLinks, noSyncWords, syncDots, syncLanes, syncWords, waitingWords } from "./kbOverview";

const NOW = Date.parse("2026-12-04T12:00:00Z");

function sync(overrides: Partial<KbSync>): KbSync {
  return {
    data_source: "docs-s3",
    started: "2026-12-01T12:00:00Z",
    updated: null,
    status: "COMPLETE",
    scanned: 48,
    new: 0,
    modified: 4,
    deleted: 0,
    failed: 0,
    reasons: [],
    ...overrides,
  };
}

function page(overrides: Partial<KbOverview>): KbOverview {
  return {
    tally: { total: 10, current: 10, failed: 0, waiting: 0, unread: 0 },
    sources: [],
    syncs: [],
    last_sync: sync({}),
    newest_sync: sync({}),
    sync_days: 30,
    ...overrides,
  } as KbOverview;
}

describe("kbVerdictLinks", () => {
  it("puts the failed files first and fills the last button", () => {
    const links = kbVerdictLinks(page({ tally: { total: 9, current: 4, failed: 2, waiting: 3, unread: 0 } }), "kb");
    expect(links.map((link) => link.label)).toEqual(["Failed files", "Files to sync"]);
    expect(links[0]?.href).toContain("state=failed");
    expect(links.map((link) => link.isPrimary)).toEqual([false, true]);
  });

  it("offers the Syncs tab when a data source was never synced", () => {
    const never = page({ last_sync: null, sources: [{ name: "crm" } as KbOverview["sources"][number]] });
    expect(kbVerdictLinks(never, "kb")).toEqual([
      { label: "Syncs", href: "#/bedrock_kb/@kb/kb?tab=syncs", isPrimary: true },
    ]);
  });

  it("has no button for a healthy knowledge base", () => {
    expect(kbVerdictLinks(page({}), "kb")).toEqual([]);
  });
});

describe("waitingWords and countShares", () => {
  const counts: StateCount[] = [
    { state: "failed", label: "Failed", tone: "bad", count: 2 },
    { state: "changed", label: "Changed", tone: "warn", count: 1 },
    { state: "deleted", label: "Deleted", tone: "warn", count: 1 },
    { state: "indexed", label: "Indexed", tone: "ok", count: 16 },
  ];

  it("names the waiting files by state", () => {
    expect(waitingWords(counts)).toBe("1 changed · 1 deleted");
    expect(waitingWords([])).toBe("");
  });

  it("turns counts into shares of the whole", () => {
    expect(countShares(counts).map((part) => part.share)).toEqual([0.1, 0.05, 0.05, 0.8]);
  });
});

describe("syncDots", () => {
  it("puts each sync on its lane, sized by what it changed and toned by how it went", () => {
    const syncs = [
      sync({ data_source: "web", modified: 16, started: "2026-12-03T12:00:00Z" }),
      sync({ failed: 2 }),
      sync({ status: "FAILED", modified: 0, started: "2026-11-29T12:00:00Z" }),
    ];
    const dots = syncDots({ sources: [{ name: "docs-s3" } as KbOverview["sources"][number]], syncs }, NOW);
    expect(syncLanes({ sources: [{ name: "docs-s3" } as KbOverview["sources"][number]], syncs })).toEqual([
      "docs-s3",
      "web",
    ]);
    expect(dots.map((dot) => dot.lane)).toEqual([1, 0, 0]);
    expect(dots.map((dot) => dot.tone)).toEqual(["", "warn", "bad"]);
    expect(dots.map((dot) => dot.daysAgo)).toEqual([1, 3, 5]);
    expect(dots[0]?.radius).toBe(13);
    expect(dots[2]?.radius).toBe(4);
  });
});

describe("syncWords and noSyncWords", () => {
  it("says what a sync did", () => {
    expect(syncWords(sync({ failed: 2 }))).toBe("1 Dec, docs-s3: done, 4 changed, 2 failed");
    expect(syncWords(sync({ status: "FAILED", reasons: ["Couldn't connect"] }))).toBe(
      "1 Dec, docs-s3: failed (Couldn't connect)",
    );
  });

  it("says why there's nothing to draw", () => {
    expect(noSyncWords({ newest_sync: null, sync_days: 30 }, "")).toBe(
      "It has never been synced, so there is nothing to draw.",
    );
    expect(noSyncWords({ newest_sync: sync({ status: "FAILED" }), sync_days: 30 }, "2 mo ago")).toBe(
      "No sync in the last 30 days. The newest, 2 mo ago, failed.",
    );
  });
});
