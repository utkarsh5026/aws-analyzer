import { describe, expect, it } from "vitest";
import type { ListedMachine, MachineList } from "../api/machines";
import {
  analyzeAddress,
  chipCounts,
  FIRST_SORT,
  failureShare,
  failureSplit,
  glanceFacts,
  listAddress,
  listPage,
  listTotals,
  loggingWords,
  machineStatus,
  matchesSearch,
  nextSorting,
  nextStep,
  offeredChips,
  parseRemembered,
  rememberedKey,
  shownMachines,
  sortMachines,
  stepLines,
  totalWords,
} from "./machineList";

function machine(name: string, overrides: Partial<ListedMachine> = {}): ListedMachine {
  return {
    name,
    arn: `arn:aws:states:us-east-1:123456789012:stateMachine:${name}`,
    type: "STANDARD",
    status: "ACTIVE",
    description: "",
    created: "2026-11-01T10:00:00Z",
    log_level: "ALL",
    tracing: false,
    states: 4,
    functions: [],
    children: [],
    keeps_history: true,
    tone: "ok",
    headline: "",
    warnings: 0,
    findings: [],
    started: 100,
    succeeded: 100,
    unsuccessful: 0,
    failed: 0,
    timed_out: 0,
    aborted: 0,
    throttled: 0,
    failure_rate: 0,
    avg_ms: 1200,
    monthly_cost: 0.5,
    trend: [],
    rank: [0, 0, 0, 100],
    describe_error: "",
    ...overrides,
  };
}

const failing = machine("order-pipeline", {
  tone: "bad",
  warnings: 2,
  started: 1239,
  unsuccessful: 49,
  failed: 42,
  timed_out: 7,
  failure_rate: 49 / 1239,
  functions: ["charge-card"],
  rank: [3, 2, 49, 1239],
});
const risky = machine("refund-approvals", { tone: "warn", warnings: 1, rank: [2, 1, 0, 21], started: 21 });
const healthy = machine("image-resize-express", { type: "EXPRESS", log_level: "OFF", started: 182399 });
const idle = machine("kb-sync", { tone: "idle", started: 0, failure_rate: null, avg_ms: null, rank: [0, 0, 0, 0] });
const unread = machine("new-one", { tone: "", started: null, failure_rate: null, avg_ms: null, monthly_cost: null });

describe("machineStatus", () => {
  it("puts the worst first", () => {
    expect(machineStatus(failing)).toEqual({ label: "Failing", tone: "bad" });
    expect(machineStatus(risky)).toEqual({ label: "Worth a look", tone: "warn" });
    expect(machineStatus(healthy)).toEqual({ label: "Healthy", tone: "ok" });
    expect(machineStatus(idle)).toEqual({ label: "Not run", tone: "idle" });
    expect(machineStatus(unread)).toEqual({ label: "Reading", tone: "" });
  });

  it("says when it couldn't be described", () => {
    expect(machineStatus(machine("hidden", { describe_error: "AccessDenied" })).label).toBe("Can't read");
  });

  it("tells a definition's warning before the numbers are in", () => {
    expect(machineStatus({ ...unread, tone: "warn", warnings: 1 }).label).toBe("Worth a look");
  });
});

describe("the views", () => {
  const all = [failing, risky, healthy, idle, unread];

  it("count what each keeps", () => {
    const counts = chipCounts(all);
    expect(counts.all).toBe(5);
    expect(counts.attention).toBe(2);
    expect(counts.healthy).toBe(1);
    expect(counts.express).toBe(1);
    expect(counts.nologs).toBe(1);
    expect(counts.notrun).toBe(1);
  });

  it("leave out the ones that keep nothing, unless picked", () => {
    const counts = chipCounts([failing]);
    expect(offeredChips(counts, "all").map((chip) => chip.key)).toEqual(["all", "attention", "healthy"]);
    expect(offeredChips(counts, "express").map((chip) => chip.key)).toContain("express");
  });
});

describe("search and order", () => {
  it("matches every word in the name, type or the functions it calls", () => {
    expect(matchesSearch(failing, "order charge")).toBe(true);
    expect(matchesSearch(healthy, "express")).toBe(true);
    expect(matchesSearch(failing, "refund")).toBe(false);
  });

  it("puts problems first, and the unread last when sorting by a number", () => {
    expect(sortMachines([healthy, risky, failing], FIRST_SORT).map((each) => each.name)).toEqual([
      "order-pipeline",
      "refund-approvals",
      "image-resize-express",
    ]);
    const byRuns = sortMachines([unread, risky, healthy], { column: "runs", descending: true });
    expect(byRuns.map((each) => each.name)).toEqual(["image-resize-express", "refund-approvals", "new-one"]);
  });

  it("flips on a second click and starts names A to Z", () => {
    expect(nextSorting(FIRST_SORT, "problems")).toEqual({ column: "problems", descending: false });
    expect(nextSorting(FIRST_SORT, "name")).toEqual({ column: "name", descending: false });
    expect(nextSorting(FIRST_SORT, "cost")).toEqual({ column: "cost", descending: true });
  });

  it("keeps what the view and the search keep", () => {
    const shown = shownMachines([failing, risky, healthy], { chip: "attention", text: "order", sorting: FIRST_SORT });
    expect(shown.map((each) => each.name)).toEqual(["order-pipeline"]);
  });
});

describe("words", () => {
  it("says the failure share and its split", () => {
    expect(failureShare(failing)).toBe("4.0%");
    expect(failureShare(idle)).toBe("—");
    expect(failureShare(unread)).toBe("");
    expect(failureShare(machine("few", { failure_rate: 0.0004 }))).toBe("<0.1%");
    expect(failureSplit(failing)).toBe("42 failed, 7 timed out");
    expect(failureSplit(healthy)).toBe("");
  });

  it("says its logging", () => {
    expect(loggingWords(healthy)).toBe("Off");
    expect(loggingWords(machine("e", { log_level: "ERROR" }))).toBe("Errors only");
    expect(loggingWords(machine("x", { log_level: "" }))).toBe("—");
  });

  it("shows six facts at a glance", () => {
    const facts = glanceFacts(healthy, { days: 7 }, Date.parse("2026-11-02T10:00:00Z"));
    expect(facts.map((fact) => fact.label)).toEqual([
      "Type",
      "States",
      "Logging",
      "Created",
      "Runs, 7 days",
      "Cost / month",
    ]);
    expect(facts[0]?.value).toBe("Express");
    expect(facts[4]?.value).toBe("182.4K");
  });
});

describe("addresses and steps", () => {
  it("reads each step and the page", () => {
    expect(listAddress("list")).toBe("api/stepfunctions/machines?step=list");
    expect(listAddress("numbers", true)).toBe("api/stepfunctions/machines?step=numbers&refresh=true");
    expect(analyzeAddress("a b", { days: 7 })).toBe("api/stepfunctions/machines/a%20b?days=7");
    expect(listPage()).toBe("#/stepfunctions/machines");
  });

  it("reads the next step until both are read", () => {
    const listing = { steps: ["list"] } as MachineList;
    expect(nextStep(listing)).toBe("numbers");
    expect(nextStep({ ...listing, steps: ["list", "numbers"] })).toBeNull();
  });

  it("tracks where each step stands", () => {
    expect(stepLines(["list"], "numbers", false).map((line) => line.state)).toEqual(["done", "reading"]);
    expect(stepLines([], "list", true).map((line) => line.state)).toEqual(["failed", "waiting"]);
  });
});

describe("the remembered list", () => {
  it("is kept under its own key", () => {
    expect(rememberedKey("")).toBe("aa-ml:default");
  });

  it("is read back only when it's a list", () => {
    const listing = { machines: [], steps: ["list"], read_at: "2026-12-12T10:00:00Z" };
    expect(parseRemembered(JSON.stringify(listing))?.read_at).toBe(listing.read_at);
    expect(parseRemembered("{oops")).toBeNull();
    expect(parseRemembered(JSON.stringify({ functions: [] }))).toBeNull();
    expect(parseRemembered(null)).toBeNull();
  });
});

describe("listTotals", () => {
  it("adds the region up, and says it in a line's pieces", () => {
    const totals = listTotals([
      machine("a", { started: 900, unsuccessful: 30, monthly_cost: 1.5 }),
      machine("b", { started: 300, unsuccessful: 0, monthly_cost: 0.5 }),
      machine("unread", { started: null, unsuccessful: null, monthly_cost: null }),
    ]);
    expect(totals).toEqual({ started: 1200, unsuccessfulShare: 0.025, monthlyCost: 2 });
    expect(totals && totalWords(totals, { days: 7 })).toEqual([
      "1,200 executions in 7 days",
      "2.5% didn't succeed",
      "about $2.00 a month",
    ]);
  });

  it("says nothing before the numbers are in, or when none ran", () => {
    expect(listTotals([machine("a", { started: null })])).toBeNull();
    expect(listTotals([machine("a", { started: 0 })])).toBeNull();
  });
});
