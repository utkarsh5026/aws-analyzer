import { describe, expect, it } from "vitest";
import type { AccessLane, BilledThing, JobLine, StepBox } from "../api/sagemaker";
import { openRoute, pageForCall } from "./pages";
import {
  attentionOn,
  dollars,
  errorPieces,
  isNotRunning,
  jobBar,
  laneWords,
  phaseShares,
  pickedStep,
  pickedThing,
  placeBetween,
  sagemakerPageForAction,
  spanLabel,
  tabAddress,
  tabDays,
  timeTicks,
  wholeDollars,
} from "./sagemakerPage";

const SINCE = "2026-12-16T00:00:00Z";
const UNTIL = "2026-12-23T00:00:00Z";

function thing(name: string, extra: Partial<BilledThing> = {}): BilledThing {
  return { key: `arn:${name}`, name, title: name, lookup: "", is_forgotten: false, ...extra } as BilledThing;
}

function call(command: string, args: unknown[] = [], kwargs: Record<string, unknown> = {}) {
  return { call: command, command, args, kwargs };
}

describe("where SageMaker's calls open", () => {
  it.each([
    [call("instance"), "#/sagemaker_env/machine"],
    [call("instance", ["old-experiment"]), "#/sagemaker_env/running?pick=old-experiment"],
    [call("disk", ["data/raw"]), "#/sagemaker_env/disk?path=data%2Fraw"],
    [call("training_jobs", ["30d"], { status: "Failed" }), "#/sagemaker_env/training?since=30d"],
    [call("training_job", ["bert-1"]), "#/sagemaker_env/@training_job/bert-1"],
    [call("pipeline_run", ["churn"], { run: 1 }), "#/sagemaker_env/pipelines?run=1&pipeline=churn"],
    [call("access", [], { days: 90 }), "#/sagemaker_env/access?days=90"],
  ])("%o", (action, href) => {
    expect(sagemakerPageForAction(action)).toBe(href);
  });

  it("leaves what runs in a cell or a terminal alone", () => {
    expect(sagemakerPageForAction(call("new_env", ["3.11"]))).toBeNull();
    expect(sagemakerPageForAction({ call: "aws sagemaker ...", cli: true })).toBeNull();
  });

  it("takes the place of every report", () => {
    expect(openRoute("sagemaker_env", "envs", {})).toBe("#/sagemaker_env/envs");
    expect(openRoute("sagemaker_env", "training_job", { name: "bert-1" })).toBe("#/sagemaker_env/@training_job/bert-1");
    expect(pageForCall("sagemaker_env", call("endpoints"))).toBe("#/sagemaker_env/endpoints");
  });
});

describe("what a tab reads", () => {
  it("takes its days from the address, its own when they can't be read", () => {
    expect(tabDays("training", {})?.days).toEqual({ days: 7 });
    expect(tabDays("training", { since: "30d" })?.days).toEqual({ days: 30 });
    expect(tabDays("access", { days: "999" })?.days).toEqual({ days: 30 });
    expect(tabDays("envs", {})).toBeNull();
    expect(tabAddress("training", { days: "1" })).toBe("api/sagemaker_env/training?since=1d");
    const past = { since: "2026-11-03", until: "2026-11-09" };
    const now = new Date("2026-12-01T15:20:00Z");
    expect(tabAddress("endpoints", past, now)).toBe("api/sagemaker_env/endpoints?days=7&until=2026-11-09");
    expect(tabAddress("training", past, now)).toContain("until=2026-11-10T00%3A00%3A00Z");
    expect(tabAddress("disk", {})).toBe("api/sagemaker_env/disk");
    expect(tabAddress("disk", { path: "data" })).toBe("api/sagemaker_env/disk?path=data");
  });

  it("counts what needs a look, and nothing when nothing does", () => {
    expect(attentionOn("running", { totals: { forgotten: 3 } })).toEqual({ count: 3, isBad: false });
    expect(attentionOn("training", { totals: { failed: 2 } })).toEqual({ count: 2, isBad: true });
    expect(attentionOn("access", { totals: null })).toBeNull();
    expect(attentionOn("machine", {})).toBeNull();
    expect(attentionOn("running", null)).toBeNull();
  });
});

describe("what's picked", () => {
  const running = [thing("dear"), thing("forgotten", { is_forgotten: true }), thing("space", { lookup: "d-1/space" })];

  it("finds a running thing by its key, name or domain and space, else the first forgotten", () => {
    expect(pickedThing(running, undefined)?.name).toBe("forgotten");
    expect(pickedThing(running, "arn:dear")?.name).toBe("dear");
    expect(pickedThing(running, "d-1/space")?.name).toBe("space");
    expect(pickedThing(running, "gone")?.name).toBe("forgotten");
    expect(pickedThing([], "gone")).toBeUndefined();
  });

  it("knows when the one asked for isn't running", () => {
    expect(isNotRunning(running, "gone")).toBe(true);
    expect(isNotRunning(running, "forgotten")).toBe(false);
    expect(isNotRunning(running, undefined)).toBe(false);
  });

  it("opens a run on the step that broke", () => {
    const steps = [
      { name: "a", tone: "ok" },
      { name: "b", tone: "bad" },
    ] as StepBox[];
    expect(pickedStep(steps, undefined)?.name).toBe("b");
    expect(pickedStep(steps, "a")?.name).toBe("a");
  });
});

describe("the charts", () => {
  it("places moments in the window, kept inside it", () => {
    expect(placeBetween("2026-12-19T12:00:00Z", SINCE, UNTIL)).toBe(50);
    expect(placeBetween("2026-12-01T00:00:00Z", SINCE, UNTIL)).toBe(0);
    expect(timeTicks(SINCE, UNTIL, 3, Date.parse(UNTIL)).map((tick) => tick.label)).toEqual([
      "Dec 16",
      "Dec 19",
      "now",
    ]);
    const later = Date.parse(UNTIL) + 5 * 86_400_000;
    expect(timeTicks(SINCE, UNTIL, 3, later).map((tick) => tick.label)).not.toContain("now");
  });

  it("draws a job that never started at its creation, and a running one up to now", () => {
    const never = { created: "2026-12-19T12:00:00Z", started: null, ended: null, tone: "bad" } as JobLine;
    expect(jobBar(never, SINCE, UNTIL)).toEqual({ left: 50, width: 0 });
    const live = { created: SINCE, started: "2026-12-19T12:00:00Z", ended: null, tone: "live" } as JobLine;
    expect(jobBar(live, SINCE, UNTIL)).toEqual({ left: 50, width: 50 });
  });

  it("keeps a short phase wide enough to read", () => {
    const phases = [
      { name: "Starting", seconds: 990, is_billed: false },
      { name: "Training", seconds: 10, is_billed: true },
    ];
    expect(phaseShares(phases)).toEqual([0.99, 0.14]);
  });
});

describe("the words", () => {
  it("writes money and times", () => {
    expect(dollars(0.004)).toBe("<$0.01");
    expect(dollars(null)).toBe("—");
    expect(wholeDollars(4289.3)).toBe("$4,289");
    expect(spanLabel("2026-12-22T23:51:00Z", "2026-12-23T00:14:00Z")).toBe("Dec 22 23:51 to Dec 23 00:14 UTC");
    expect(spanLabel("2026-12-23T16:51:00Z", "2026-12-23T16:55:00Z")).toBe("Dec 23 16:51 to 16:55 UTC");
  });

  it("marks the file and the line an error names", () => {
    const line = '  File "/opt/ml/code/train.py", line 4, in <module>';
    const marked = errorPieces(line, "/opt/ml/code/train.py", 4).filter((piece) => piece.isMarked);
    expect(marked.map((piece) => piece.text)).toEqual(["train.py", "4"]);
    expect(errorPieces("    import x", "/opt/ml/code/train.py", 4)).toEqual([
      { text: "    import x", isMarked: false },
    ]);
  });

  it("says what a person did and from where", () => {
    const lane = { refused: 2, sign_ins: 1, ips: ["1.2.3.4"], moments: [] } as unknown as AccessLane;
    expect(laneWords(lane)).toBe("refused twice, opened once · 1.2.3.4");
    expect(laneWords({ ...lane, refused: 0, sign_ins: 0, ips: ["a", "b"] })).toBe(
      "started or stopped a notebook · 2 addresses",
    );
  });
});
