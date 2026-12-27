import { describe, expect, it } from "vitest";
import type { FunctionList, ListedFunction } from "../api/functions";
import {
  analyzeAddress,
  chipCounts,
  errorShare,
  FIRST_SORT,
  functionCounts,
  functionStatus,
  glanceFacts,
  lastCalled,
  listAddress,
  listPage,
  matchesSearch,
  monthlyMoney,
  nextSorting,
  nextStep,
  offeredChips,
  parseRemembered,
  rememberedKey,
  runTime,
  savingLine,
  shortCount,
  shownFunctions,
  sortFunctions,
  stepLines,
  tookWords,
} from "./functionList";

function fn(name: string, overrides: Partial<ListedFunction> = {}): ListedFunction {
  return {
    name,
    arn: `arn:aws:lambda:us-east-1:123456789012:function:${name}`,
    region: "us-east-1",
    description: "",
    runtime: "python3.12",
    runtime_label: "python3.12",
    runtime_state: "supported",
    runtime_tone: "",
    memory_mb: 128,
    timeout_s: 3,
    architecture: "x86_64",
    package_type: "Zip",
    last_modified: null,
    triggers: [],
    is_public: false,
    tone: "ok",
    headline: "",
    warnings: 0,
    findings: [],
    calls: 100,
    errors: 0,
    error_rate: 0,
    error_level: "",
    throttles: 0,
    avg_ms: 120,
    max_ms: 400,
    last_called: "2026-11-28T10:00:00Z",
    monthly_cost: 1.5,
    trend: [],
    rank: [1, 0, 0, 100],
    ...overrides,
  };
}

const failing = fn("orders-etl", {
  tone: "bad",
  warnings: 2,
  errors: 40,
  error_rate: 0.04,
  calls: 1000,
  rank: [3, 2, 40, 1000],
  triggers: ["SQS"],
});
const idle = fn("old-report", { calls: 0, error_rate: null, avg_ms: null, tone: "idle", rank: [0, 0, 0, 0] });
const unread = fn("image-resize", { calls: null, errors: null, error_rate: null, avg_ms: null, rank: [0, 0, 0, -1] });
const functions = [idle, failing, unread, fn("api")];

describe("the function list", () => {
  it("counts what each view keeps: a function not read yet is neither worth a look nor healthy", () => {
    expect(chipCounts(functions)).toEqual({ all: 4, attention: 2, healthy: 1, old: 0, save: 0 });
  });

  it("offers the old-runtime view only when a function is on one, and keeps both ended and ending ones", () => {
    const ended = fn("legacy", { runtime_state: "deprecated" });
    const ending = fn("soon", { runtime_state: "ending" });
    expect(offeredChips(chipCounts(functions), "all").map((chip) => chip.key)).toEqual(["all", "attention", "healthy"]);
    expect(offeredChips(chipCounts(functions), "old").map((chip) => chip.key)).toContain("old");
    const withOld = [...functions, ended, ending];
    expect(offeredChips(chipCounts(withOld), "all").map((chip) => chip.key)).toContain("old");
    expect(
      shownFunctions(withOld, { chip: "old", text: "", sorting: FIRST_SORT })
        .map((each) => each.name)
        .sort(),
    ).toEqual(["legacy", "soon"]);
  });

  it("says each function's status in a word or two, the worst first", () => {
    expect(functionStatus(failing)).toEqual({ label: "Failing", tone: "bad" });
    expect(functionStatus(idle)).toEqual({ label: "Not used", tone: "idle" });
    expect(functionStatus(fn("old", { runtime_state: "deprecated", warnings: 1, tone: "warn" })).label).toBe(
      "Runtime ended",
    );
    expect(functionStatus(fn("soon", { runtime_state: "ending" })).label).toBe("Runtime ending");
    expect(functionStatus(fn("costly", { warnings: 1 })).label).toBe("Worth a look");
    expect(functionStatus(unread)).toEqual({ label: "Reading", tone: "" });
    expect(functionStatus(fn("api"))).toEqual({ label: "Healthy", tone: "ok" });
  });

  it("shows six facts at a glance from the list alone", () => {
    const now = Date.parse("2026-12-02T09:00:00Z");
    const facts = glanceFacts(fn("api", { last_modified: "2026-11-28T09:00:00Z" }), { days: 30 }, now);
    expect(facts.map((each) => `${each.label}: ${each.value}`)).toEqual([
      "Memory: 128 MB",
      "Timeout: 3 s",
      "Last deploy: 4 d ago",
      "Calls, 30 days: 100",
      "Avg run: 120 ms",
      "Cost / month: $1.50",
    ]);
    expect(glanceFacts(unread, { days: 30 }, now)[3]?.value).toBe("—");
    expect(analyzeAddress("a b", { days: 30 })).toBe("api/lambda_functions/functions/a%20b?days=30");
  });

  it("searches every word in the name, runtime and triggers", () => {
    expect(matchesSearch(failing, "orders sqs")).toBe(true);
    expect(matchesSearch(failing, "orders api")).toBe(false);
    expect(matchesSearch(failing, "PYTHON")).toBe(true);
  });

  it("puts problems first by default, and keeps unread numbers last", () => {
    expect(sortFunctions(functions, FIRST_SORT)[0]?.name).toBe("orders-etl");
    const byCalls = sortFunctions(functions, { column: "calls", descending: false });
    expect(byCalls.map((each) => each.name)).toEqual(["old-report", "api", "orders-etl", "image-resize"]);
    expect(sortFunctions(functions, { column: "calls", descending: true }).at(-1)?.name).toBe("image-resize");
  });

  it("sorts names A to Z first and the rest largest first, a second click the other way", () => {
    expect(nextSorting(FIRST_SORT, "name")).toEqual({ column: "name", descending: false });
    expect(nextSorting(FIRST_SORT, "cost")).toEqual({ column: "cost", descending: true });
    expect(nextSorting({ column: "cost", descending: true }, "cost").descending).toBe(false);
  });

  it("filters by view and search together", () => {
    const shown = shownFunctions(functions, { chip: "attention", text: "orders", sorting: FIRST_SORT });
    expect(shown.map((each) => each.name)).toEqual(["orders-etl"]);
    expect(
      shownFunctions(functions, { chip: "healthy", text: "", sorting: FIRST_SORT }).map((each) => each.name),
    ).toEqual(["api"]);
  });

  it("says the numbers in words", () => {
    expect(shortCount(12_400)).toBe("12.4K");
    expect(shortCount(null)).toBe("—");
    expect(errorShare(failing)).toBe("4.0%");
    expect(errorShare(idle)).toBe("—");
    expect(runTime(5700)).toBe("5.7 s");
    expect(monthlyMoney(0.001)).toBe("<$0.01");
    expect(monthlyMoney(12.4)).toBe("$12.40");
    const now = Date.parse("2026-11-29T09:00:00Z");
    expect(lastCalled(failing, { days: 30 }, now)).toBe("yesterday");
    expect(lastCalled(fn("x", { last_called: null }), { days: 30 }, now)).toBe("not in 30d");
    expect(lastCalled(unread, { days: 30 }, now)).toBe("");
  });

  it("reads the steps in order", () => {
    const listing = { steps: ["list"] } as FunctionList;
    expect(nextStep(listing)).toBe("numbers");
    expect(nextStep({ ...listing, steps: ["list", "numbers", "extras"] })).toBeNull();
  });

  it("writes the addresses", () => {
    expect(listAddress("", "numbers")).toBe("api/lambda_functions/functions?step=numbers");
    expect(listAddress("all", "list", true)).toBe("api/lambda_functions/functions?step=list&region=all&refresh=true");
    expect(listPage("eu-west-1")).toBe("#/lambda_functions/list?region=eu-west-1");
  });
});

function listing(region: string, regions: string[], listed: ListedFunction[]): FunctionList {
  return {
    region,
    regions,
    region_choices: [],
    steps: ["list"],
    days: 14,
    until: null,
    functions: listed,
    notes: [],
    metrics_read: 0,
    read_cost: 0,
    read_at: "2026-11-30T10:00:00Z",
    from_memory: false,
    skipped: [],
  };
}

describe("counting functions per region", () => {
  it("counts a region's list, and every region's list by each function's region", () => {
    const tokyo = fn("jp-catalog", { region: "ap-northeast-1" });
    const everywhere = listing("all", ["us-east-1", "eu-west-1", "ap-northeast-1"], [failing, fn("api"), tokyo]);
    const later = listing("", ["us-east-1"], [failing]);
    expect(functionCounts([everywhere])).toEqual({ "us-east-1": 2, "eu-west-1": 0, "ap-northeast-1": 1 });
    expect(functionCounts([everywhere, later])["us-east-1"]).toBe(1);
  });
});

describe("the loading tracker", () => {
  it("marks the steps read, the one being read and the rest", () => {
    const lines = stepLines(["list"], "numbers", false);
    expect(lines.map((line) => line.state)).toEqual(["done", "reading", "waiting"]);
  });

  it("marks the step that failed", () => {
    expect(stepLines([], "list", true).map((line) => line.state)).toEqual(["failed", "waiting", "waiting"]);
  });

  it("says how long a step took", () => {
    expect(tookWords(420)).toBe("0.4 s");
    expect(tookWords(12_300)).toBe("12 s");
    expect(tookWords(65_000)).toBe("1 min 5 s");
  });
});

describe("the list kept between visits", () => {
  it("keeps one key per region", () => {
    expect(rememberedKey("")).toBe("aa-fl:default");
    expect(rememberedKey("ap-south-1")).toBe("aa-fl:ap-south-1");
  });

  it("reads back a list and refuses anything else", () => {
    const listing = { functions: [fn("a")], steps: ["list"], read_at: "2026-11-28T10:00:00Z" };
    expect(parseRemembered(JSON.stringify(listing))?.functions).toHaveLength(1);
    expect(parseRemembered(null)).toBeNull();
    expect(parseRemembered("{not json")).toBeNull();
    expect(parseRemembered(JSON.stringify({ functions: [] }))).toBeNull();
  });
});

describe("what AWS suggests saving", () => {
  it("shows the saving under the cost and offers the Can save view only when one saves", () => {
    const [first, second] = [fn("etl"), fn("api")];
    const saving = {
      ...first,
      suggestion: { suggested_mb: 512, monthly_saving: 31.2, risk: "Low", headline: "", tone: "ok" },
    };
    const right = {
      ...second,
      suggestion: { suggested_mb: null, monthly_saving: null, risk: "", headline: "", tone: "ok" },
    };
    expect(savingLine(saving)).toBe("AWS: −$31.20");
    expect(savingLine(right)).toBe("");
    expect(offeredChips(chipCounts([saving, right]), "all").map((chip) => chip.key)).toContain("save");
    expect(offeredChips(chipCounts([right]), "all").map((chip) => chip.key)).not.toContain("save");
  });
});
