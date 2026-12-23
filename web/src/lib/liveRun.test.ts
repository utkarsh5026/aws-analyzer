import { describe, expect, it } from "vitest";
import type { LiveExecution, LiveStep, LiveTry, PlannedState } from "../api/stepfunctions";
import type { RunInfo } from "../api/types";
import {
  brokenSpan,
  causeWords,
  countBy,
  flowColumns,
  itemStates,
  liveRun,
  MOST_LANES,
  retryAt,
  rowsOf,
  type Section,
  type Sift,
  spanState,
  stateRun,
  streamOf,
  troubles,
} from "./liveRun";
import {
  clockWords,
  endingWords,
  forkWords,
  freshWords,
  gapWords,
  isLate,
  joinWords,
  leftWords,
  sayAt,
} from "./liveWords";

const START = Date.parse("2026-12-01T10:00:00Z");
const ALL: Sift = { words: "", onlyProblems: false };

function at(seconds: number): string {
  return new Date(START + seconds * 1000).toISOString();
}

function attempt(number: number, offset: number, end: number | null, error = ""): LiveTry {
  const outcome = error ? "failed" : end === null ? "running" : "succeeded";
  return { number, offset, end, outcome, error, request_id: `r${offset}`, matched: "request" };
}

function step(id: number, name: string, over: Partial<LiveStep>): LiveStep {
  const made = { offset: 0, end: null, status: "ok", ...over };
  return {
    id,
    index: id,
    name,
    type: "Task",
    parent: 0,
    iteration: null,
    branch: 0,
    label: "",
    function: name.toLowerCase(),
    calls: "",
    items: null,
    error: "",
    cause: "",
    tries: [attempt(1, made.offset, made.end)],
    ...made,
  };
}

function state(name: string, over: Partial<PlannedState> = {}): PlannedState {
  return {
    name,
    type: "Task",
    icon: "lambda",
    does: "",
    next: "",
    inside: [],
    distributed: false,
    usual: null,
    ...over,
  };
}

function ran(lines: [number, string, boolean?][]): RunInfo {
  const last = lines.at(-1)?.[0] ?? 0;
  return {
    key: `k${lines[0]?.[0]}${lines[0]?.[1]}`,
    request_id: "r",
    stream: "s",
    version: null,
    status: "ok",
    start: at(lines[0]?.[0] ?? 0),
    end: at(last),
    cold: false,
    duration_ms: null,
    billed_ms: null,
    memory_mb: null,
    max_memory_mb: null,
    init_ms: null,
    error: null,
    lines: lines.map(([when, body, error]) => ({
      time: at(when),
      level: error ? "error" : "info",
      body,
      fields: [],
      error: Boolean(error),
    })),
  } as unknown as RunInfo;
}

function sampleOf(steps: LiveStep[], over: Partial<LiveExecution> = {}, stop: number | null = null): LiveExecution {
  return {
    machine: "m",
    execution: { name: "e", status: stop === null ? "RUNNING" : "SUCCEEDED", start: at(0), stop: stop && at(stop) },
    console: "",
    read_at: at(9),
    logs_read_at: at(8),
    steps,
    steps_left_out: 0,
    states: [],
    start_at: steps[0]?.name ?? "",
    usual_seconds: null,
    usual_from: 0,
    notes: {},
    functions_left_out: 0,
    settled: false,
    verdict: null,
    redrive: "",
    lines_left_out: 0,
    runs: {},
    ...over,
  } as unknown as LiveExecution;
}

const FORK = [
  step(1, "Check", { offset: 0, end: 1 }),
  step(2, "Prepare", { type: "Parallel", offset: 1, end: 8, function: "", tries: [] }),
  step(3, "Charge", { parent: 2, branch: 0, offset: 1, end: 4 }),
  step(4, "Fraud", { parent: 2, branch: 1, offset: 1, end: 8 }),
];

const FORK_STATES = [
  state("Check", { next: "Prepare" }),
  state("Prepare", { type: "Parallel", inside: ["Charge", "Fraud"], next: "Tell" }),
  state("Charge"),
  state("Fraud", { usual: 3 }),
  state("Tell"),
];

const FORK_RUNS = {
  "1.1": ran([[0.2, "valid"]]),
  "3.1": ran([
    [1.5, "asking the bank"],
    [3.5, "paid"],
  ]),
  "4.1": ran([
    [1.55, "loading the model"],
    [6, "timeout", true],
  ]),
};

function forked(over: Partial<LiveExecution> = {}, stop: number | null = null) {
  return liveRun(sampleOf(FORK, { states: FORK_STATES, runs: FORK_RUNS, ...over }, stop));
}

function sectionAt(run: { sections: Section[] }, place: number): Section {
  const section = run.sections[place];
  if (!section) throw new Error(`no section ${place}`);
  return section;
}

/** `count` items, each taking 2 s, `width` at once. */
function mapSteps(count: number, width: number): LiveStep[] {
  const items = Array.from({ length: count }, (_, item) => {
    const offset = Math.floor(item / width) * 2;
    return step(item + 2, "Resize", { parent: 1, iteration: item, label: `${item}.png`, offset, end: offset + 2 });
  });
  const end = Math.ceil(count / width) * 2;
  return [step(1, "Each", { type: "Map", offset: 0, end, items: count, function: "", tries: [] }), ...items];
}

describe("the log laid out", () => {
  it("is one column until it forks, then a lane per branch", () => {
    const run = forked();
    expect(run.sections.map((section) => [section.kind, section.lanes])).toEqual([
      ["one", 1],
      ["parallel", 2],
    ]);
  });

  it("puts what happened together in one row, whichever lane it's in", () => {
    const rows = rowsOf(sectionAt(forked(), 1), ALL);
    const row = rows.find((each) => each.cells.some((cell) => cell.line?.text === "asking the bank"));
    expect(row?.cells.map((cell) => cell.line?.text)).toEqual(["asking the bank", "loading the model"]);
    const times = rows.map((each) => each.at);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("finds words in every lane, and problems alone", () => {
    const section = sectionAt(forked(), 1);
    const texts = (sift: Sift) =>
      rowsOf(section, sift).flatMap((row) => row.cells.flatMap((cell) => (cell.line ? [cell.line.text] : [])));
    expect(texts({ words: "MODEL", onlyProblems: false })).toEqual(["loading the model"]);
    expect(texts({ words: "", onlyProblems: true })).toEqual(["timeout"]);
    expect(countBy(troubles(forked()), 5)).toBe(0);
    expect(countBy(troubles(forked()), 7)).toBe(1);
  });

  it("is the same lines in one stream, in time order", () => {
    const rows = streamOf(forked().sections, ALL);
    const lines = rows.flatMap((row) => (row.cell?.line ? [row.cell.line.text] : []));
    expect(lines).toEqual(["valid", "asking the bank", "loading the model", "paid", "timeout"]);
  });

  it("gives each item of a Map a lane, taking one that's free again", () => {
    const run = liveRun(sampleOf(mapSteps(6, 3)));
    const section = sectionAt(run, 0);
    expect(section).toMatchObject({ kind: "map", lanes: 3, peak: 3, total: 6, isCrowd: false });
    expect(section.spans.map((span) => span.lane)).toEqual([0, 1, 2, 0, 1, 2]);
    expect(itemStates(section, 3, run.states)).toEqual(["done", "done", "done", "run", "run", "run"]);
    expect(itemStates(section, 1, run.states).slice(3)).toEqual(["idle", "idle", "idle"]);
  });

  it("follows three items of a crowd, and shows another once it goes wrong", () => {
    const steps = mapSteps(40, 20);
    const broken = steps[10];
    if (broken) Object.assign(broken, { status: "failed", error: "Boom", tries: [attempt(1, 0, 2, "Boom")] });
    const section = sectionAt(liveRun(sampleOf(steps)), 0);
    expect(section).toMatchObject({ lanes: MOST_LANES, isCrowd: true, peak: 20 });
    const shown = section.spans.filter((span) => span.lane === MOST_LANES - 1);
    expect(shown.map((span) => span.title)).toEqual(["9.png"]);
    expect(shown[0]?.shownAt).toBe(2);
  });
});

describe("a task at a moment", () => {
  const tried = step(1, "Charge", { end: 6, tries: [attempt(1, 0, 1, "Throttled"), attempt(2, 3, 6)] });
  const span = sectionAt(liveRun(sampleOf([tried])), 0).spans[0];
  if (!span) throw new Error("no span");

  it("waits between its tries, then is on the next", () => {
    expect(spanState(span, 0.5)).toBe("run");
    expect(retryAt(span, 2)).toBe(3);
    expect(clockWords(span, 2)).toBe("retrying in 1.0 s");
    expect(clockWords(span, 4)).toBe("try 2 · 4.0 s");
    expect(spanState(span, 6)).toBe("done");
    expect(endingWords(span)).toBe("done in 6.0 s");
  });
});

describe("the flow", () => {
  it("is what it went through, then the states ahead", () => {
    const columns = flowColumns(forked());
    expect(columns.map((column) => [column.kind, column.name])).toEqual([
      ["one", "Check"],
      ["parallel", "Prepare"],
      ["one", "Tell"],
    ]);
    expect(columns[1]?.branches).toEqual([["Charge"], ["Fraud"]]);
  });

  it("knows a state's run at a moment", () => {
    const run = forked();
    expect(stateRun(run, "Fraud", 0.5).step).toBeUndefined();
    expect(stateRun(run, "Fraud", 2)).toMatchObject({ step: { id: 4 }, times: 1 });
  });
});

describe("what it says", () => {
  it("says what it's doing, and what it waits for", () => {
    expect(sayAt(liveRun(sampleOf([])), 0).headline).toBe("Starting");
    expect(sayAt(forked(), 6).headline).toContain("Waiting for Fraud");
    const map = liveRun(sampleOf(mapSteps(6, 3)));
    expect(sayAt(map, 3)).toMatchObject({ tone: "", headline: "Each: 3 of 6 items done, 3 running" });
  });

  it("gives the verdict once it has ended, and not before", () => {
    const verdict = { headline: "Succeeded in 9s", detail: "", tone: "ok" };
    const run = forked({ verdict } as Partial<LiveExecution>, 9);
    expect(sayAt(run, 9)).toEqual(verdict);
    expect(sayAt(run, 6).headline).toContain("Waiting");
  });

  it("sums a fork up", () => {
    const section = sectionAt(forked(), 1);
    expect(forkWords(section)).toBe("2 branches at once");
    expect(joinWords(section)).toBe("All 2 branches are done. Fraud came last: the others waited 4.0 s for it.");
    expect(joinWords(sectionAt(liveRun(sampleOf(mapSteps(6, 3))), 0))).toBe("All 6 items are done in 4.0 s.");
  });

  it("finds what broke it", () => {
    const failed = step(1, "Load", { end: 2, status: "failed", error: "KeyError" });
    expect(brokenSpan(liveRun(sampleOf([failed], {}, 2)))?.step.id).toBe(1);
    expect(brokenSpan(forked())).toBeUndefined();
    expect(causeWords('{"errorMessage": "no id"}')).toBe("no id");
    expect(causeWords("RequestId: 1f-2 Error: signal: killed")).toBe("signal: killed");
    expect(causeWords("plain")).toBe("plain");
  });

  it("says how long is left, how fresh it is and what's missing", () => {
    expect(leftWords(forked(), 3)).toBe("so far");
    expect(leftWords(forked({ usual_seconds: 5 }), 3)).toBe("usually done in 5.0 s");
    expect(leftWords(forked({ usual_seconds: 5 }), 7)).toContain("longer than usual");
    expect(isLate(9, 3)).toBe(true);
    expect(isLate(3, null)).toBe(false);
    expect(freshWords(forked().sample, START + 10_000)).toBe("Logs read 2 s ago");
    expect(gapWords(forked().sample)).toEqual([]);
    expect(gapWords(forked({ notes: { fraud: "its log group isn't there" } }).sample)[0]).toContain("fraud");
  });
});
