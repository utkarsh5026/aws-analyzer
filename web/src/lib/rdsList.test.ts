import { describe, expect, it } from "vitest";
import type { DatabaseListing, Limit, ListedDatabase } from "../api/rds";
import {
  chipCounts,
  costSlices,
  emptyWords,
  FIRST_SORT,
  limitIn,
  listAddress,
  matchesSearch,
  nextSorting,
  nextStep,
  offeredChips,
  runningOut,
  setupWords,
  shownDatabases,
  sortDatabases,
  stepLines,
  urgency,
} from "./rdsList";

const FULL: Limit = {
  key: "storage",
  label: "Storage",
  member: "",
  share: 0.9,
  says: "",
  tone: "warn",
  days: 6,
  warns_at: 0.9,
};

function database(ref: string, overrides: Partial<ListedDatabase> = {}): ListedDatabase {
  const [kind = "", name = ""] = ref.split("/");
  return {
    ref,
    kind: kind as ListedDatabase["kind"],
    name,
    engine: "PostgreSQL",
    version: "16.4",
    size: "db.m7g.large",
    members: [name],
    copy_of: "",
    status: "Healthy",
    tone: "ok",
    why: "",
    findings: [],
    limits: [],
    closest: null,
    monthly_cost: 100,
    rank: [0],
    ...overrides,
  };
}

const orders = database("instance/orders-db", {
  status: "Filling up",
  tone: "warn",
  limits: [FULL],
  closest: FULL,
  rank: [3],
  findings: [{ level: "warn", headline: [], points: [], commands: [] }] as unknown as ListedDatabase["findings"],
});
const copy = database("instance/orders-copy", { copy_of: "orders-db", monthly_cost: null });
const checkout = database("cluster/checkout", { engine: "Aurora PostgreSQL", members: ["checkout-1"], rank: [1] });
const all = [copy, checkout, orders];
const listing = (steps: string[], databases = all) => ({ steps, databases, region: "us-east-1" }) as DatabaseListing;

describe("the views and the search", () => {
  it("counts what each view keeps, and offers only those that keep something", () => {
    const counts = chipCounts(all);
    expect(counts).toEqual({ all: 3, worth: 1, limit: 1, unused: 0, aurora: 1, rds: 2 });
    expect(offeredChips(counts, "all").map((chip) => chip.key)).toEqual(["all", "worth", "limit", "aurora", "rds"]);
  });

  it("finds a database by its engine, one of its instances or its ARN", () => {
    expect(matchesSearch(checkout, "aurora 16.4")).toBe(true);
    expect(matchesSearch(checkout, "checkout-1")).toBe(true);
    expect(matchesSearch(orders, "arn:aws:rds:us-east-1:123456789012:db:orders-db")).toBe(true);
    expect(matchesSearch(copy, "arn:aws:rds:us-east-1:123456789012:db:orders-db")).toBe(false);
  });

  it("narrows by both", () => {
    const names = shownDatabases(all, { chip: "rds", text: "copy", sorting: FIRST_SORT }).map((each) => each.name);
    expect(names).toEqual(["orders-copy"]);
  });
});

describe("the order", () => {
  it("puts problems first, and what isn't known last either way", () => {
    expect(sortDatabases(all, FIRST_SORT).map((each) => each.name)).toEqual(["orders-db", "checkout", "orders-copy"]);
    for (const descending of [true, false])
      expect(sortDatabases(all, { column: "cost", descending }).at(-1)?.name).toBe("orders-copy");
    expect(sortDatabases(all, { column: "storage", descending: true })[0]?.name).toBe("orders-db");
  });

  it("turns round on a second click, and starts names from A", () => {
    expect(nextSorting(FIRST_SORT, "problems").descending).toBe(false);
    expect(nextSorting(FIRST_SORT, "name").descending).toBe(false);
  });
});

describe("words", () => {
  it("leads with what runs out next", () => {
    expect(runningOut(all).map(({ database: each }) => each.name)).toEqual(["orders-db"]);
    expect(runningOut([checkout])).toEqual([]);
  });

  it("puts how urgent a limit is in one figure", () => {
    expect(urgency(FULL)).toEqual({ figure: "6 days", words: "until its disk is full" });
    expect(urgency({ ...FULL, days: 0.2 }).figure).toBe("Under a day");
    expect(urgency({ ...FULL, key: "connections", share: 0.93, days: null }).figure).toBe("93%");
  });

  it("puts Serverless capacity under CPU, the closer of the two", () => {
    const limits = [
      { ...FULL, key: "cpu" as const, share: 0.5 },
      { ...FULL, key: "capacity" as const, share: 1 },
    ];
    expect(limitIn(database("cluster/a", { limits }), "cpu")?.key).toBe("capacity");
    expect(limitIn(copy, "storage")).toBeNull();
  });

  it("splits the bill, the largest first, and marks what nobody uses", () => {
    const unused = database("instance/old", { status: "Not used", monthly_cost: 340 });
    expect(costSlices([copy, checkout, unused])).toEqual([
      { name: "old", monthly: 340, isUnused: true },
      { name: "checkout", monthly: 100, isUnused: false },
    ]);
  });

  it("says what a database is", () => {
    expect(setupWords(copy)).toBe("PostgreSQL 16.4 · db.m7g.large · copy of orders-db");
    const aurora = database("cluster/a", { engine: "Aurora MySQL", version: "8.0.mysql_aurora.3.08.0", size: "" });
    expect(setupWords(aurora)).toBe("Aurora MySQL 8.0");
  });

  it("reads in two steps", () => {
    expect(nextStep(listing(["list"]))).toBe("usage");
    expect(nextStep(listing(["list", "usage"]))).toBeNull();
    expect(listAddress("list", true)).toBe("api/rds/databases?step=list&refresh=true");
    expect(stepLines(["list"], "usage", false).map((line) => line.state)).toEqual(["done", "reading"]);
    expect(emptyWords(listing([], []), "")).toBe("No RDS or Aurora databases in us-east-1.");
    expect(emptyWords(listing([]), "zz")).toBe("No database matches 'zz'.");
  });
});
