import { describe, expect, it } from "vitest";
import type { ListedTable, TableListing } from "../api/tableList";
import {
  bannerTarget,
  billingWords,
  chipCounts,
  emptyWords,
  FIRST_SORT,
  hourHeights,
  keyWords,
  leadingTable,
  listAddress,
  matchesSearch,
  nextSorting,
  nextStep,
  offeredChips,
  parseRemembered,
  shownTables,
  sortTables,
  stepLines,
  trafficWords,
} from "./tableList";

function table(name: string, overrides: Partial<ListedTable> = {}): ListedTable {
  return {
    name,
    partition_key: "pk",
    sort_key: "sk",
    indexes: [],
    items: 100,
    size_bytes: 2048,
    on_demand: true,
    capacity: "",
    has_backups: true,
    status: "Healthy",
    tone: "ok",
    why: "",
    headline: "",
    findings: [],
    read_units: 10,
    write_units: 5,
    trend: [],
    throttled: 0,
    capacity_used: null,
    monthly_cost: 1,
    rank: [1, 0, 0, 100],
    ...overrides,
  };
}

const THROTTLED = table("sessions", {
  status: "Throttled",
  tone: "bad",
  throttled: 12,
  capacity: "100 / 50",
  on_demand: false,
  capacity_used: 0.92,
  headline: "12 throttle events",
  findings: [{ level: "warn", message: "12 throttle events in 24h: ...", headline: [], points: [], actions: [] }],
  rank: [3, 12, 2, 100],
});
const UNPROTECTED = table("orders", {
  status: "No backups",
  tone: "warn",
  has_backups: false,
  indexes: ["by-status"],
  rank: [2, 0, 1, 100],
});
const QUIET = table("counters", { sort_key: "", read_units: 0, write_units: 0, items: 3 });
const TABLES = [QUIET, UNPROTECTED, THROTTLED];

function listing(overrides: Partial<TableListing> = {}): TableListing {
  return {
    region: "us-east-1",
    steps: ["list"],
    days: 1,
    until: null,
    tables: TABLES,
    notes: [],
    metrics_read: 0,
    read_at: "2026-12-24T00:00:00Z",
    from_memory: false,
    ...overrides,
  };
}

const names = (tables: ListedTable[]) => tables.map((each) => each.name);

describe("the table list", () => {
  it("puts problems first, and any column the other way with a second click", () => {
    expect(names(sortTables(TABLES, FIRST_SORT))).toEqual(["sessions", "orders", "counters"]);
    const byName = nextSorting(FIRST_SORT, "name");
    expect(byName).toEqual({ column: "name", descending: false });
    expect(nextSorting(byName, "name").descending).toBe(true);
    const unread = table("unread", { items: null });
    expect(names(sortTables([unread, QUIET, THROTTLED], { column: "items", descending: false }))).toEqual([
      "counters",
      "sessions",
      "unread",
    ]);
  });

  it("filters by view and by words in the name, keys and indexes", () => {
    expect(chipCounts(TABLES)).toEqual({ all: 3, throttled: 1, worth: 2, backups: 1, provisioned: 1 });
    expect(offeredChips(chipCounts([QUIET]), "all").map((chip) => chip.key)).toEqual(["all"]);
    expect(matchesSearch(UNPROTECTED, "by-status")).toBe(true);
    expect(names(shownTables(TABLES, { chip: "worth", text: "ord", sorting: FIRST_SORT }))).toEqual(["orders"]);
  });

  it("leads with the worst problem and where it's fixed", () => {
    expect(leadingTable(TABLES)?.name).toBe("sessions");
    expect(leadingTable([QUIET])).toBeUndefined();
    expect(bannerTarget(THROTTLED)).toBe("#/dynamodb/@table/sessions");
  });

  it("says what each cell holds", () => {
    expect(keyWords(UNPROTECTED)).toBe("pk and sk · 1 index");
    expect(keyWords(QUIET)).toBe("pk");
    expect(trafficWords(THROTTLED)).toBe("10 read, 5 written");
    expect(trafficWords(QUIET)).toBe("none");
    expect(trafficWords(table("x", { read_units: null }))).toBe("not read");
    expect(billingWords(THROTTLED)).toEqual({ label: "Provisioned", detail: "92% used at the busiest", isTight: true });
    expect(billingWords(QUIET).label).toBe("On demand");
    expect(hourHeights([0, 5, 10])).toEqual([0, 0.5, 1]);
    expect(hourHeights([0, 0])).toEqual([]);
  });

  it("is read in two steps, and says how far it is", () => {
    expect(listAddress("numbers", true)).toBe("api/dynamodb/tables?step=numbers&refresh=true");
    expect(nextStep(listing())).toBe("numbers");
    expect(nextStep(listing({ steps: ["list", "numbers"] }))).toBeNull();
    expect(stepLines([], "list", false).map((line) => line.label)).toEqual(["Tables and settings", "Reads and writes"]);
    expect(parseRemembered(JSON.stringify(listing()))?.tables).toHaveLength(3);
    expect(parseRemembered("{}")).toBeNull();
  });

  it("says why it shows nothing", () => {
    expect(emptyWords(listing({ tables: [] }), "", "all")).toContain("No DynamoDB tables in us-east-1");
    expect(emptyWords(listing(), "zzz", "worth")).toBe("No table matches 'zzz' in this view.");
  });
});
