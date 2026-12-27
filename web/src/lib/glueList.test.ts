import { describe, expect, it } from "vitest";
import type { JobListing, JobRun, ListedJob } from "../api/glue";
import {
  chipCounts,
  emptyWords,
  FIRST_SORT,
  leadingJob,
  listAddress,
  listTotals,
  nextSorting,
  nextStep,
  offeredChips,
  recentBars,
  runsWords,
  shownJobs,
  sortJobs,
  stepLines,
} from "./glueList";

function job(name: string, overrides: Partial<ListedJob> = {}): ListedJob {
  return {
    name,
    kind: "Spark",
    version: "Glue 5.0",
    size: "10 × G.1X",
    starts: "every day at 02:15 UTC",
    status: "Healthy",
    tone: "ok",
    why: "",
    findings: [],
    runs: 7,
    failed: 0,
    typical_seconds: 60,
    recent: [],
    cost: 1,
    failed_cost: 0,
    monthly: 4,
    rank: [0, 0],
    ...overrides,
  };
}

const WARNING = { level: "warn", message: "", headline: [], points: [], actions: [] } as ListedJob["findings"][number];
const FAILING = job("orders", {
  status: "Failing",
  tone: "bad",
  failed: 3,
  failed_cost: 0.5,
  rank: [3, 0],
  findings: [WARNING],
});
const IDLE = job("month-end", { runs: 0, cost: 0, monthly: 0, typical_seconds: null, tone: "warn", rank: [1, 0] });
const JOBS = [job("clicks", { typical_seconds: 900 }), IDLE, FAILING];

function names(jobs: ListedJob[]): string[] {
  return jobs.map((each) => each.name);
}

describe("the job list", () => {
  it("puts problems first, and one with nothing to sort by last", () => {
    expect(names(sortJobs(JOBS, FIRST_SORT))).toEqual(["orders", "month-end", "clicks"]);
    expect(names(sortJobs(JOBS, { column: "typical", descending: true }))).toEqual(["clicks", "orders", "month-end"]);
    expect(names(sortJobs(JOBS, { column: "typical", descending: false }))).toEqual(["orders", "clicks", "month-end"]);
    expect(nextSorting(FIRST_SORT, "name")).toEqual({ column: "name", descending: false });
    expect(nextSorting(FIRST_SORT, "problems")).toEqual({ column: "problems", descending: false });
  });

  it("offers only the views that keep something", () => {
    const counts = chipCounts(JOBS);
    expect(counts).toEqual({ all: 3, worth: 2, failed: 1, going: 0, idle: 1 });
    expect(offeredChips(counts, "all").map((chip) => chip.key)).toEqual(["all", "worth", "failed", "idle"]);
  });

  it("searches names, status and a pasted ARN", () => {
    const shown = (text: string) => names(shownJobs(JOBS, { chip: "all", text, sorting: FIRST_SORT }));
    expect(shown("failing")).toEqual(["orders"]);
    expect(shown("arn:aws:glue:us-east-1:123456789012:job/clicks")).toEqual(["clicks"]);
    expect(names(shownJobs(JOBS, { chip: "idle", text: "", sorting: FIRST_SORT }))).toEqual(["month-end"]);
  });

  it("leads with a job that's down, never one that's only worth a look", () => {
    expect(leadingJob(JOBS)?.name).toBe("orders");
    expect(leadingJob([IDLE])).toBeUndefined();
  });

  it("adds up the window", () => {
    expect(listTotals(JOBS)).toEqual({ runs: 14, failed: 3, cost: 2, failedCost: 0.5 });
    expect(runsWords(FAILING, { days: 7 })).toBe("7 runs, 3 failed");
    expect(runsWords(IDLE, { days: 7 })).toBe("none in 7 days");
  });

  it("draws the shortest run too", () => {
    const runs = [
      { id: "a", tone: "ok", seconds: 100 },
      { id: "b", tone: "bad", seconds: 1 },
    ] as JobRun[];
    expect(recentBars(runs)).toEqual([
      { id: "a", tone: "ok", height: 1 },
      { id: "b", tone: "bad", height: 0.18 },
    ]);
  });

  it("reads in two steps", () => {
    const listing = { steps: ["list"], jobs: [], region: "us-east-1" } as unknown as JobListing;
    expect(nextStep(listing)).toBe("runs");
    expect(listAddress("runs", true)).toBe("api/glue/jobs?step=runs&refresh=true");
    expect(stepLines(["list"], "runs", true).map((line) => line.state)).toEqual(["done", "failed"]);
    expect(emptyWords(listing, "")).toBe("No Glue jobs in us-east-1.");
  });
});
