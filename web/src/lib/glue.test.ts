import { describe, expect, it } from "vitest";
import type { JobPage, JobRun, MetricPoint, RunPage } from "../api/glue";
import { calleeLink } from "./callees";
import {
  againstUsual,
  barsOf,
  dayMarks,
  jobAddress,
  jobLinks,
  jobPage,
  jobTabOf,
  jobWindow,
  metricPath,
  runLinks,
  runLogAddress,
  runPage,
  runsShown,
  shortRunId,
  timeoutWords,
  timeTicks,
  windowOptions,
} from "./glue";
import { arnPage } from "./links";
import { pageForCommand } from "./pages";
import { readPasted } from "./pasted";
import { parseRoute } from "./route";

const NOW = new Date("2026-12-25T06:00:00Z");

function run(overrides: Partial<JobRun> = {}): JobRun {
  return {
    id: "jr_1",
    label: "Worked",
    tone: "ok",
    why: "",
    cause: "",
    started: "2026-12-20T00:00:00Z",
    ended: null,
    seconds: 60,
    dpu_hours: 1,
    cost: 0.44,
    attempt: 0,
    trigger: "",
    size: "",
    version: "5.0",
    is_flex: false,
    ...overrides,
  };
}

const FAILED = run({ id: "jr_bad", label: "Failed", tone: "bad", cause: "memory" });
const GOING = run({ id: "jr_now", label: "Running", tone: "going" });

function pageOf(runs: JobRun[], tone = "bad"): JobPage {
  return { job: { name: "etl" }, runs, verdict: { headline: "", detail: "", tone } } as unknown as JobPage;
}

describe("a job's addresses", () => {
  it("keeps the tab and window only when they aren't the usual ones", () => {
    expect(jobPage("orders-etl")).toBe("#/glue/@job/orders-etl");
    const month = jobWindow({ since: "30d" }, NOW);
    expect(jobPage("orders-etl", "runs", windowOptions(month))).toBe("#/glue/@job/orders-etl?tab=runs&since=30d");
    expect(windowOptions(jobWindow({}, NOW))).toEqual({});
    expect(jobTabOf({ tab: "nope" }).key).toBe("overview");
  });

  it("asks the server for the window", () => {
    expect(jobAddress("a b", jobWindow({}, NOW), NOW)).toBe("api/glue/job?name=a+b&since=7d");
    expect(runLogAddress("etl", "jr_1", "/x|y")).toBe("api/glue/run-log?job=etl&run=jr_1&stream=%2Fx%7Cy");
  });

  it("names a run and its job", () => {
    const route = parseRoute(runPage("etl", "jr_1_attempt_2"));
    expect([route.command, route.name, route.args.job]).toEqual(["@job_run", "jr_1_attempt_2", "etl"]);
    expect(shortRunId("jr_e560848becfd_attempt_1")).toBe("jr_e560848b · retry 1");
  });

  it("opens from an ARN, a console link, a command and a Step Functions step", () => {
    const home = { region: "us-east-1", account: "123456789012" };
    const arn = "arn:aws:glue:us-east-1:123456789012:job/etl";
    expect(arnPage(arn, home)).toBe("#/glue/@job/etl");
    expect(pageForCommand("glue", "job", { name: "etl" })).toBe("#/glue/@job/etl");
    const link = "https://us-east-1.console.aws.amazon.com/gluestudio/home?region=us-east-1#/editor/job/etl/runs";
    expect(readPasted(link)).toEqual({ service: "glue", name: "etl", region: "us-east-1" });
    const callee = { service: "glue", kind: "job", name: "etl", elsewhere: "", console: "https://x", reference: "etl" };
    expect(calleeLink(callee as unknown as Parameters<typeof calleeLink>[0], { days: 7 })?.href).toBe(
      "#/glue/@job/etl",
    );
  });
});

describe("the verdict's buttons", () => {
  it("open the newest run that failed, else the one going", () => {
    expect(jobLinks(pageOf([run(), FAILED]), {})[0]).toEqual({
      label: "See why it failed",
      href: "#/glue/@job_run/jr_bad?job=etl",
      isPrimary: true,
    });
    expect(jobLinks(pageOf([GOING, FAILED], "ok"), {})[0]?.label).toBe("See the run");
    expect(jobLinks(pageOf([]), {})).toEqual([]);
  });

  it("offer the last run that worked beside one that failed", () => {
    const page = { job: { name: "etl" }, run: FAILED, before: run() } as unknown as RunPage;
    expect(runLinks(page).map((link) => link.label)).toEqual(["Last run that worked", "The job"]);
    expect(runLinks({ ...page, run: run() }).map((link) => link.label)).toEqual(["The job"]);
  });
});

describe("the runs' chart", () => {
  it("draws a bar a run, oldest first", () => {
    const bars = barsOf([run({ id: "new" }), run({ id: "old" })], 10);
    expect(bars.map((bar) => bar.runs[0]?.id)).toEqual(["old", "new"]);
  });

  it("puts neighbours together when there are too many, as tall and as bad as the worst", () => {
    const runs = Array.from({ length: 9 }, (_, index) => run({ seconds: index, tone: index === 4 ? "bad" : "ok" }));
    const bars = barsOf(runs, 3);
    expect(bars.map((bar) => [bar.runs.length, bar.seconds, bar.tone])).toEqual([
      [3, 8, "ok"],
      [3, 5, "bad"],
      [3, 2, "ok"],
    ]);
    expect(barsOf([], 3)).toEqual([]);
  });

  it("labels days no closer than they fit, and rounds the times up the side", () => {
    const bars = barsOf(
      [23, 22, 21, 20].map((day) => run({ started: `2026-12-${day}T12:00:00Z` })),
      10,
    );
    expect(dayMarks(bars, 2).map((mark) => mark.label)).toEqual(["Dec 20", "Dec 22"]);
    expect(timeTicks(1680)).toEqual([0, 600, 1200, 1800]);
    expect(timeTicks(0)).toEqual([0, 1]);
  });
});

describe("what a run is said to be", () => {
  it("compares its length with the usual", () => {
    expect(againstUsual(252, 1560)).toBe("16% of the usual 26 min");
    expect(againstUsual(5040, 1620)).toBe("3.1x the usual 27 min");
    expect(againstUsual(60, null)).toBe("no other run to compare with");
    expect(timeoutWords(480)).toBe("8 h");
  });

  it("narrows to how runs went and why", () => {
    const runs = [run(), FAILED, GOING];
    expect(runsShown(runs, { show: "failed" })).toEqual([FAILED]);
    expect(runsShown(runs, { show: "worked" }).map((each) => each.id)).toEqual(["jr_1"]);
    expect(runsShown(runs, { cause: "column" })).toEqual([]);
  });

  it("breaks a metric's line where a moment has none", () => {
    const at = (minute: number, cpu: number | null) => ({ at: String(minute), cpu }) as unknown as MetricPoint;
    const path = metricPath([at(0, 0.5), at(1, null), at(2, 1)], "cpu", Number, (share) => share);
    expect(path).toBe("M0.0,0.5M2.0,1.0");
  });
});
