import { describe, expect, it } from "vitest";
import type { ListedStore, ServerlessCapacity, StoreListing } from "../api/opensearch";
import {
  capacityWords,
  chipCounts,
  createdWords,
  emptyWords,
  FIRST_SORT,
  glanceFacts,
  listAddress,
  nextSorting,
  nextStep,
  offeredChips,
  parseRemembered,
  shownStores,
  sortStores,
  storeStatus,
  typedAddress,
  usedOcus,
} from "./storeList";

const NOW = Date.parse("2026-12-23T12:00:00Z");

function store(name: string, overrides: Partial<ListedStore> = {}): ListedStore {
  return {
    id: `id-${name}`,
    name,
    ref: name,
    kind: "collection",
    kind_words: "Serverless · vector search",
    description: "",
    is_described: true,
    status: "Fine",
    tone: "ok",
    why: "",
    headline: "",
    warnings: 0,
    runs_on: "2 OCU",
    reach: "VPC only",
    created: "2026-12-13T12:00:00Z",
    monthly_cost: null,
    cost_note: "",
    shares_with: [],
    rank: [1, 0, 0],
    describe_error: "",
    ...overrides,
  } as ListedStore;
}

const OPEN = store("legacy", {
  kind: "domain",
  kind_words: "Domain",
  tone: "bad",
  status: "Open to anyone",
  reach: "public",
  runs_on: "1 node",
  created: null,
  warnings: 3,
  monthly_cost: 40,
  rank: [3, 3, 0],
});
const FINE = store("kb-support", { monthly_cost: 350 });
const LISTING = {
  region: "us-east-1",
  read_at: "2026-12-23T12:00:00Z",
  steps: ["list"],
  from_memory: false,
  stores: [FINE, OPEN],
  capacity: null,
  notes: [],
} as unknown as StoreListing;

const CAPACITY: ServerlessCapacity = {
  minimum: 5,
  indexing: 2,
  search: 2.2,
  limit: 20,
  hours: 24,
  monthly: 864,
  groups: [],
} as unknown as ServerlessCapacity;

describe("the OpenSearch list", () => {
  it("puts trouble first, then sorts by what's clicked", () => {
    expect(sortStores([FINE, OPEN], FIRST_SORT).map((each) => each.name)).toEqual(["legacy", "kb-support"]);
    const byCost = nextSorting(FIRST_SORT, "cost");
    expect(sortStores([OPEN, FINE], byCost).map((each) => each.name)).toEqual(["kb-support", "legacy"]);
    const byReach = nextSorting(FIRST_SORT, "reach");
    expect(sortStores([FINE, OPEN], byReach).map((each) => each.name)).toEqual(["legacy", "kb-support"]);
  });

  it("keeps the ones a view and the search ask for", () => {
    expect(shownStores([FINE, OPEN], { chip: "domain", text: "", sorting: FIRST_SORT })).toEqual([OPEN]);
    expect(shownStores([FINE, OPEN], { chip: "all", text: "public open", sorting: FIRST_SORT })).toEqual([OPEN]);
    expect(chipCounts([FINE, OPEN])).toMatchObject({ all: 2, attention: 1, collection: 1, domain: 1 });
    expect(offeredChips(chipCounts([FINE, FINE]), "all").map((chip) => chip.key)).not.toContain("domain");
  });

  it("knows an address typed in the search box", () => {
    expect(typedAddress(" https://localhost:9200/ ")).toBe("https://localhost:9200");
    expect(typedAddress("kb-support")).toBe("");
    expect(typedAddress("https://a/b")).toBe("");
  });

  it("says when each was made, and what's known at a glance", () => {
    expect(createdWords(OPEN, NOW)).toBe("—");
    expect(createdWords(FINE, NOW)).toContain("10");
    expect(glanceFacts(OPEN, NOW).map((fact) => fact.value)).toContain("public");
    expect(storeStatus({ ...FINE, is_described: false, status: "" })).toEqual({ label: "Reading", tone: "ok" });
  });

  it("says what Serverless bills, used or idle", () => {
    expect(usedOcus(CAPACITY)).toBeCloseTo(4.2);
    expect(capacityWords(CAPACITY)).toBe("5 OCU are billed with no traffic at all, and lately that's all it needed.");
    expect(capacityWords({ ...CAPACITY, search: 6 })).toContain("traffic took it to 8 on average over the last 24 h");
    expect(capacityWords({ ...CAPACITY, search: null })).toBe("5 OCU are billed with no traffic at all.");
  });

  it("reads its steps in turn and remembers only a list", () => {
    expect(listAddress("details")).toBe("api/opensearch/stores?step=details");
    expect(nextStep(LISTING)).toBe("details");
    expect(parseRemembered(JSON.stringify(LISTING))?.stores).toHaveLength(2);
    expect(parseRemembered("{}")).toBeNull();
  });

  it("says why there's nothing to show", () => {
    expect(emptyWords({ ...LISTING, stores: [] }, "", "all")).toContain(
      "No Serverless collection or domain in us-east-1",
    );
    expect(emptyWords(LISTING, "zzz", "all")).toBe("None matches 'zzz'.");
  });
});
