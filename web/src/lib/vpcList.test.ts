import { describe, expect, it } from "vitest";
import type { ListedSubnet, ListedVpc, VpcListing } from "../api/vpcList";
import {
  bannerTarget,
  chipCounts,
  dayHeights,
  emptyWords,
  FIRST_SORT,
  leadingVpc,
  listAddress,
  MOST_SQUARES,
  matchesSearch,
  nextSorting,
  nextStep,
  noNatWords,
  offeredChips,
  parseRemembered,
  shownVpcs,
  sortVpcs,
  stepLines,
  subnetSquares,
  subnetWords,
} from "./vpcList";

function subnet(label: string, overrides: Partial<ListedSubnet> = {}): ListedSubnet {
  return { label, zone: "us-east-1a", state: "out", way: "", things: 1, free_ips: 200, ...overrides };
}

function vpc(name: string, overrides: Partial<ListedVpc> = {}): ListedVpc {
  return {
    id: `vpc-${name}`,
    name,
    label: name,
    ref: name,
    cidr: "10.0.0.0/16",
    more_cidrs: 0,
    is_default: false,
    subnets: [subnet("private-a")],
    zones: 1,
    private_subnets: 1,
    getting_out: 1,
    nat_gateways: 1,
    has_internet_gateway: true,
    things: [{ kind: "lambda", words: "Lambda functions", count: 2 }],
    status: "Healthy",
    tone: "ok",
    why: "",
    headline: "",
    findings: [],
    nat_gb: 10,
    trend: [],
    monthly_cost: 40,
    cost_note: "",
    rank: [1, 0, 0, 2, 1],
    ...overrides,
  };
}

const WARNING = { level: "warn", message: "", headline: [], points: [], actions: [] };
const STUCK = vpc("prod", {
  tone: "bad",
  status: "Can't get out",
  rank: [3, 1, 1, 4, 1],
  subnets: [subnet("private-a"), subnet("private-c", { state: "broken", zone: "us-east-1c" })],
  findings: [WARNING],
});
const EMPTY = vpc("sandbox", {
  tone: "idle",
  status: "Empty",
  things: [],
  rank: [0, 0, 0, 0, 1],
  nat_gateways: 0,
  nat_gb: null,
  monthly_cost: 0,
});
const FINE = vpc("data");
const LISTING: VpcListing = {
  region: "us-east-1",
  steps: ["list"],
  days: 30,
  until: null,
  vpcs: [EMPTY, FINE, STUCK],
  notes: [],
  metrics_read: 0,
  read_cost: 0,
  read_at: "2026-12-01T00:00:00Z",
  from_memory: false,
};

describe("the views and the search", () => {
  it("count what each view keeps, and offer only the ones that keep something", () => {
    expect(chipCounts(LISTING.vpcs)).toEqual({ all: 3, stranded: 1, worth: 1, nat: 2, empty: 1 });
    expect(offeredChips(chipCounts([FINE]), "all").map((chip) => chip.key)).toEqual(["all", "nat"]);
  });

  it("finds a VPC by its range, a subnet or what runs inside, every word at once", () => {
    expect(matchesSearch(STUCK, "lambda private-c")).toBe(true);
    expect(matchesSearch(FINE, "lambda private-c")).toBe(false);
    expect(matchesSearch(FINE, "10.0.")).toBe(true);
    expect(shownVpcs(LISTING.vpcs, { chip: "empty", text: "", sorting: FIRST_SORT })).toEqual([EMPTY]);
    expect(emptyWords(LISTING, "nope", "all")).toBe("No VPC matches 'nope'.");
  });
});

describe("the order", () => {
  it("puts problems first, and one with nothing read last either way", () => {
    expect(sortVpcs(LISTING.vpcs, FIRST_SORT).map((each) => each.name)).toEqual(["prod", "data", "sandbox"]);
    const upwards = sortVpcs(LISTING.vpcs, { column: "traffic", descending: false });
    expect(upwards.at(-1)?.name).toBe("sandbox");
  });

  it("turns round on a second click, names A to Z at first", () => {
    expect(nextSorting(FIRST_SORT, "name")).toEqual({ column: "name", descending: false });
    expect(nextSorting({ column: "cost", descending: true }, "cost").descending).toBe(false);
  });
});

describe("a VPC's line", () => {
  it("draws a square a subnet by zone, and says how many it left out", () => {
    const { zones, more } = subnetSquares(STUCK);
    expect(zones.map((each) => each.zone)).toEqual(["us-east-1a", "us-east-1c"]);
    expect(zones[1]?.squares[0]).toMatchObject({ tone: "bad", isLivedIn: true });
    expect(more).toBe(0);
    const many = vpc("big", { subnets: Array.from({ length: MOST_SQUARES + 6 }, (_, at) => subnet(`s${at}`)) });
    expect(subnetSquares(many).more).toBe(6);
  });

  it("says its subnets and gateways in words", () => {
    expect(subnetWords(FINE)).toBe("1 of 1 private get out");
    expect(subnetWords(vpc("d", { private_subnets: 0 }))).toBe("1 in 1 zone");
    expect(subnetWords(vpc("d", { subnets: [] }))).toBe("no subnets");
    expect(noNatWords(EMPTY)).toBe("internet gateway only");
    expect(dayHeights([1, 4])).toEqual([0.25, 1]);
    expect(dayHeights([0, 0])).toEqual([]);
  });
});

describe("the banner and the steps", () => {
  it("leads with the worst VPC, and opens it", () => {
    expect(leadingVpc(LISTING.vpcs)?.name).toBe("prod");
    expect(bannerTarget(STUCK)).toBe("#/vpc/@vpc/prod");
    expect(leadingVpc([FINE])).toBeUndefined();
  });

  it("reads the traffic after the list", () => {
    expect(nextStep(LISTING)).toBe("traffic");
    expect(nextStep({ ...LISTING, steps: ["list", "traffic"] })).toBeNull();
    expect(stepLines(["list"], "traffic", false).map((line) => line.state)).toEqual(["done", "reading"]);
    expect(listAddress("list", true)).toBe("api/vpc/vpcs?step=list&refresh=true");
  });

  it("keeps a list for the next visit, and drops what isn't one", () => {
    expect(parseRemembered(JSON.stringify(LISTING))?.vpcs).toHaveLength(3);
    expect(parseRemembered("{")).toBeNull();
    expect(parseRemembered('{"vpcs":[]}')).toBeNull();
  });
});
