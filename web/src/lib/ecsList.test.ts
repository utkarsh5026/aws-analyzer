import { describe, expect, it } from "vitest";
import type { EcsListing, ListedService } from "../api/ecs";
import {
  chipCounts,
  emptyWords,
  FIRST_SORT,
  leadingService,
  listAddress,
  matchesSearch,
  nextSorting,
  nextStep,
  offeredChips,
  shareTone,
  shownServices,
  sortServices,
  stepLines,
  taskSquares,
  taskWords,
  totalCost,
} from "./ecsList";

function service(name: string, overrides: Partial<ListedService> = {}): ListedService {
  return {
    ref: `prod/${name}`,
    name,
    cluster: "prod",
    launch: "Fargate",
    size: "",
    definition: `${name}:1`,
    running: 2,
    desired: 2,
    pending: 0,
    failed: 0,
    status: "Healthy",
    tone: "ok",
    why: "",
    findings: [],
    cpu_peak: null,
    memory_peak: null,
    monthly_cost: 10,
    rank: [0],
    ...overrides,
  };
}

const down = service("search", { running: 0, tone: "bad", status: "Down", rank: [5], monthly_cost: null, failed: 2 });
const zero = service("reports", { running: 0, desired: 0, tone: "idle", status: "Scaled to zero" });

describe("the views", () => {
  it("counts and offers only those that keep something", () => {
    const counts = chipCounts([down, zero, service("web")]);
    expect(counts).toEqual({ all: 3, worth: 1, short: 1, failing: 1, zero: 1 });
    expect(offeredChips(chipCounts([service("web")]), "all").map((chip) => chip.key)).toEqual(["all"]);
  });

  it("finds a service by cluster, status or a pasted ARN", () => {
    expect(matchesSearch(down, "prod down")).toBe(true);
    expect(matchesSearch(down, "arn:aws:ecs:us-east-1:1:service/prod/search")).toBe(true);
    expect(matchesSearch(down, "arn:aws:ecs:us-east-1:1:service/staging/search")).toBe(false);
  });
});

describe("the order", () => {
  it("puts problems first, and what has no price last either way", () => {
    expect(shownServices([zero, down], { chip: "all", text: "", sorting: FIRST_SORT })[0]?.name).toBe("search");
    const web = service("web", { monthly_cost: 5 });
    for (const descending of [true, false])
      expect(sortServices([down, web], { column: "cost", descending }).at(-1)?.name).toBe("search");
  });

  it("turns round on a second click", () => {
    expect(nextSorting(FIRST_SORT, "name")).toEqual({ column: "name", descending: false });
    expect(nextSorting({ column: "cost", descending: true }, "cost").descending).toBe(false);
  });
});

describe("a service's tasks", () => {
  it("draws those up, then starting, then missing", () => {
    const squares = taskSquares(service("api", { running: 2, desired: 4, pending: 1 }));
    expect(squares).toEqual({ squares: ["up", "up", "starting", "missing"], more: 0 });
  });

  it("keeps a missing one in sight when there are too many to draw", () => {
    const { squares, more } = taskSquares(service("api", { running: 39, desired: 40 }));
    expect([squares.length, squares.at(-1), more]).toEqual([16, "missing", 24]);
  });

  it("says them in words", () => {
    expect(taskWords(zero)).toBe("none wanted");
    expect(taskWords(down)).toBe("0 of 2 running");
    expect([shareTone(93, true), shareTone(93, false), shareTone(null, true)]).toEqual(["bad", "", ""]);
  });
});

describe("reading it", () => {
  const listing = { region: "us-east-1", steps: ["list"], services: [down, zero] } as unknown as EcsListing;

  it("reads the steps in turn", () => {
    expect(nextStep(listing)).toBe("usage");
    expect(listAddress("list", true)).toBe("api/ecs/services?step=list&refresh=true");
    expect(stepLines(["list"], "usage", false).map((line) => line.state)).toEqual(["done", "reading"]);
  });

  it("leads with the worst one that has a warning", () => {
    const warned = service("api", { rank: [3], findings: [{ level: "warn" }] as never });
    expect(leadingService([down, warned])?.name).toBe("api");
    expect(totalCost([down, zero])).toBe(10);
    expect(emptyWords(listing, "zzz")).toBe("No service matches 'zzz'.");
  });
});
