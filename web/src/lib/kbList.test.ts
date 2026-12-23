import { describe, expect, it } from "vitest";
import type { KbListing, ListedKb } from "../api/kbList";
import {
  analyzeAddress,
  builtLine,
  chipCounts,
  emptyWords,
  FIRST_SORT,
  glanceFacts,
  kbStatus,
  listAddress,
  nextSorting,
  nextStep,
  offeredChips,
  parseRemembered,
  shownKbs,
  sortKbs,
  stepLines,
  syncedWords,
} from "./kbList";

const NOW = Date.parse("2026-12-23T12:00:00Z");

function kb(name: string, overrides: Partial<ListedKb> = {}): ListedKb {
  return {
    id: `ID-${name}`,
    name,
    ref: name,
    description: "",
    is_described: true,
    kind: "Vector search",
    vector_store: "S3 Vectors",
    embedding_model: "titan-embed-text",
    sources: [{ id: "DS1", name: "docs", kind: "S3", location: "s3://acme-docs/" }],
    status: "Healthy",
    tone: "ok",
    why: "",
    headline: "",
    warnings: 0,
    documents: 10,
    failed: 0,
    last_sync: "2026-12-20T12:00:00Z",
    last_sync_status: "COMPLETE",
    monthly_cost: null,
    cost_note: "",
    rank: [1, 0, 0, 0, 10],
    describe_error: "",
    ...overrides,
  };
}

const FAILING = kb("support", {
  status: "Files failed",
  tone: "bad",
  failed: 2,
  documents: 260,
  rank: [3, 0, 2, 1, 260],
});
const UNSYNCED = kb("sales", {
  status: "Never synced",
  tone: "bad",
  documents: null,
  failed: null,
  last_sync: null,
  last_sync_status: "",
  rank: [3, 0, 0, 1, 0],
});
const HEALTHY = kb("hr");
const KBS = [HEALTHY, UNSYNCED, FAILING];

function listing(overrides: Partial<KbListing> = {}): KbListing {
  return {
    region: "us-east-1",
    steps: ["list"],
    kbs: KBS,
    notes: [],
    read_at: "2026-12-23T12:00:00Z",
    from_memory: false,
    ...overrides,
  };
}

const names = (kbs: ListedKb[]) => kbs.map((each) => each.name);
const shown = (chip: string, text = "") => names(shownKbs(KBS, { chip, text, sorting: FIRST_SORT }));

describe("the views and the search", () => {
  it("counts each view, and offers one that keeps nothing only while it's picked", () => {
    expect(chipCounts(KBS)).toEqual({ all: 3, attention: 2, healthy: 1, nothing: 1 });
    const keys = (picked: string) => offeredChips(chipCounts([HEALTHY]), picked).map((chip) => chip.key);
    expect(keys("all")).toEqual(["all", "attention", "healthy"]);
    expect(keys("nothing")).toContain("nothing");
  });

  it("keeps the problems first, and those with every word", () => {
    expect(shown("all")).toEqual(["support", "sales", "hr"]);
    expect(shown("nothing")).toEqual(["sales"]);
    expect(shown("all", "ACME-docs titan")).toEqual(["support", "sales", "hr"]);
    expect(shown("all", "hr pinecone")).toEqual([]);
  });

  it("says why nothing shows", () => {
    expect(emptyWords(listing({ kbs: [] }), "", "all")).toContain("No knowledge bases in us-east-1");
    expect(emptyWords(listing(), "x", "healthy")).toBe("No knowledge base matches 'x' in this view.");
  });
});

describe("sorting", () => {
  it("puts one with nothing in the column last either way", () => {
    expect(names(sortKbs(KBS, { column: "documents", descending: true }))).toEqual(["support", "hr", "sales"]);
    expect(names(sortKbs(KBS, { column: "documents", descending: false }))).toEqual(["hr", "support", "sales"]);
  });

  it("turns round on a second click, and starts names A to Z", () => {
    expect(nextSorting(FIRST_SORT, "name")).toEqual({ column: "name", descending: false });
    expect(nextSorting(FIRST_SORT, "problems").descending).toBe(false);
  });
});

describe("a line's words", () => {
  it("says how it's built once that's read", () => {
    expect(builtLine(HEALTHY)).toBe("S3 Vectors · 1 data source");
    const unread = kb("new", { is_described: false, status: "", tone: "" });
    expect(builtLine(unread)).toBe("ID-new");
    expect(kbStatus(unread)).toEqual({ label: "Reading", tone: "" });
  });

  it("says when it synced, never only when that's known", () => {
    expect(syncedWords(HEALTHY, NOW)).toBe("3 d ago");
    expect(syncedWords(UNSYNCED, NOW)).toBe("never");
    expect(syncedWords(kb("x", { last_sync: null, status: "Not known" }), NOW)).toBe("—");
  });

  it("has six facts at a glance", () => {
    expect(glanceFacts(FAILING, NOW).map((fact) => fact.value)).toEqual([
      "S3 Vectors",
      "titan-embed-text",
      "3 d ago",
      "260",
      "2",
      "—",
    ]);
  });
});

describe("reading it", () => {
  it("asks each step in turn", () => {
    expect(nextStep(listing())).toBe("details");
    expect(nextStep(listing({ steps: ["list", "details"] }))).toBeNull();
    expect(listAddress("list", true)).toBe("api/bedrock_kb/kbs?step=list&refresh=true");
    expect(analyzeAddress("a b")).toBe("api/bedrock_kb/kbs/a%20b/overview");
    expect(stepLines(["list"], "details", true).map((line) => line.state)).toEqual(["done", "failed"]);
  });

  it("takes back only a list it kept", () => {
    expect(parseRemembered(JSON.stringify(listing()))?.kbs).toHaveLength(3);
    expect(parseRemembered("{}")).toBeNull();
    expect(parseRemembered("{cut")).toBeNull();
  });
});
