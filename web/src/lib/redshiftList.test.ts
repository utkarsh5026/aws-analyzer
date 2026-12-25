import { describe, expect, it } from "vitest";
import type { ListedWarehouse, WarehouseListing } from "../api/redshift";
import {
  chipCounts,
  emptyWords,
  FIRST_SORT,
  leadingWarehouse,
  listAddress,
  matchesSearch,
  nextSorting,
  nextStep,
  offeredChips,
  shownWarehouses,
  sortWarehouses,
  stepLines,
  totalCost,
  usedShare,
  waitingTone,
} from "./redshiftList";

function warehouse(ref: string, overrides: Partial<ListedWarehouse> = {}): ListedWarehouse {
  const [kind = "", name = ""] = ref.split("/");
  return {
    ref,
    id: name,
    kind: kind as ListedWarehouse["kind"],
    name,
    size: "4 × ra3.xlplus",
    database: "sales",
    status: "Healthy",
    tone: "ok",
    why: "",
    findings: [],
    cpu_average: 20,
    cpu_peak: 60,
    disk: 40,
    waiting: 0.01,
    idle: 0.1,
    rpu_hours: null,
    stored_gb: 100,
    monthly_cost: 1000,
    rank: [0],
    ...overrides,
  };
}

const orders = warehouse("cluster/orders-dw");
const unused = warehouse("cluster/ml", { status: "Not used", tone: "warn", idle: 1, rank: [2], monthly_cost: 700 });
const adhoc = warehouse("serverless/adhoc", {
  id: "0f1e2d",
  status: "Queries off",
  tone: "bad",
  idle: 0.9,
  rank: [5],
  monthly_cost: null,
});
const all = [orders, unused, adhoc];

describe("the views", () => {
  it("doesn't count a workgroup as billed while idle", () => {
    expect(chipCounts(all)).toEqual({ all: 3, worth: 2, idle: 1, cluster: 2, serverless: 1 });
    expect(offeredChips(chipCounts([orders]), "all").map((chip) => chip.key)).toEqual(["all", "cluster"]);
  });

  it("finds a warehouse by kind, status, or a pasted ARN of its kind", () => {
    expect(matchesSearch(adhoc, "serverless off")).toBe(true);
    expect(matchesSearch(orders, "arn:aws:redshift:us-east-1:1:cluster:orders-dw")).toBe(true);
    expect(matchesSearch(adhoc, "arn:aws:redshift-serverless:us-east-1:1:workgroup/0f1e2d")).toBe(true);
    expect(matchesSearch(orders, "arn:aws:redshift-serverless:us-east-1:1:workgroup/0f1e2d")).toBe(false);
  });
});

describe("the order", () => {
  it("puts problems first, and what has no price last either way", () => {
    const shown = shownWarehouses(all, { chip: "all", text: "", sorting: FIRST_SORT });
    expect(shown.map((each) => each.name)).toEqual(["adhoc", "ml", "orders-dw"]);
    for (const descending of [true, false])
      expect(sortWarehouses(all, { column: "cost", descending }).at(-1)?.name).toBe("adhoc");
  });

  it("turns round on a second click", () => {
    expect(nextSorting(FIRST_SORT, "name")).toEqual({ column: "name", descending: false });
    expect(nextSorting({ column: "cost", descending: true }, "cost").descending).toBe(false);
  });

  it("leads with the worst warehouse that has a warning", () => {
    const warned = { ...unused, findings: [{ level: "warn" }] } as unknown as ListedWarehouse;
    expect(leadingWarehouse([orders, warned, adhoc])?.name).toBe("ml");
    expect(leadingWarehouse([orders])).toBeUndefined();
  });
});

describe("the numbers", () => {
  it("adds up the costs known and turns idle hours into hours in use", () => {
    expect(totalCost(all)).toBe(1700);
    expect(usedShare(orders)).toBeCloseTo(0.9);
    expect(usedShare(warehouse("cluster/a", { idle: null }))).toBeNull();
    expect([waitingTone(0.34), waitingTone(0.05), waitingTone(null)]).toEqual(["bad", "", ""]);
  });
});

describe("reading in steps", () => {
  const listing = { steps: ["list"], warehouses: [], region: "us-east-1" } as unknown as WarehouseListing;

  it("reads the numbers after the list", () => {
    expect(nextStep(listing)).toBe("usage");
    expect(listAddress("usage", true)).toBe("api/redshift/warehouses?step=usage&refresh=true");
    expect(stepLines(["list"], "usage", true).map((line) => line.state)).toEqual(["done", "failed"]);
  });

  it("says why there's nothing", () => {
    expect(emptyWords(listing, "x")).toContain("No Redshift warehouses in us-east-1");
    expect(emptyWords({ ...listing, warehouses: all }, "x")).toBe("No warehouse matches 'x'.");
  });
});
