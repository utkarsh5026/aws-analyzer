import { describe, expect, it } from "vitest";
import type { StepDetail } from "../api/stepfunctions";
import {
  executionOfArn,
  executionPage,
  executionReadAddress,
  onStep,
  runWords,
  slowestStep,
  stepBeside,
} from "./executionPage";
import { noOutputWords, stepNamed } from "./executions";
import { parseRoute } from "./route";

const STANDARD = {
  name: "r-1",
  arn: "arn:aws:states:us-east-1:1:execution:refunds:r-1",
  start: "2026-12-22T07:00:00Z",
};
const EXPRESS = { name: "e-1", arn: "arn:aws:states:us-east-1:1:express:resize:e-1:id", start: "2026-12-22T07:00:00Z" };

function step(index: number, name: string, change: Partial<StepDetail> = {}): StepDetail {
  return { index, name, type: "Task", depth: 0, status: "ok", offset: 0, seconds: 1, ...change } as StepDetail;
}

describe("an execution's own page", () => {
  it("names the execution and its state machine, and nothing it doesn't need", () => {
    expect(executionPage("refunds", STANDARD)).toBe("#/stepfunctions/@execution/r-1?machine=refunds");
    expect(executionPage("refunds", STANDARD, "4", { days: 30 })).toBe(
      "#/stepfunctions/@execution/r-1?machine=refunds&since=30d&step=4",
    );
  });

  it("is read by name, an Express one by its ARN and when it started", () => {
    const read = (hash: string) => new URLSearchParams(executionReadAddress(parseRoute(hash))?.split("?")[1]);
    expect(read(executionPage("refunds", STANDARD)).get("ref")).toBe("r-1");
    const express = read(executionPage("resize", EXPRESS));
    expect(express.get("ref")).toBe(EXPRESS.arn);
    expect(express.get("started")).toBe(EXPRESS.start);
    expect(executionReadAddress(parseRoute("#/stepfunctions/@execution/r-1"))).toBeNull();
  });

  it("keeps the rest of its address on another step", () => {
    const route = parseRoute(executionPage("refunds", STANDARD, "4", { days: 30 }));
    expect(onStep(route, "5")).toBe("#/stepfunctions/@execution/r-1?machine=refunds&since=30d&step=5");
  });

  it("finds an execution's name in either kind of ARN", () => {
    expect(executionOfArn(STANDARD.arn).name).toBe("r-1");
    expect(executionOfArn(EXPRESS.arn).name).toBe("e-1");
  });
});

describe("its steps", () => {
  const steps = [
    step(0, "Load"),
    step(1, "Each", { seconds: 9 }),
    step(2, "Resize", { depth: 1, seconds: 20 }),
    step(3, "Resize", { depth: 1, status: "failed" }),
    step(4, "Resize", { depth: 1 }),
  ];

  it("go one by one and stop at the ends", () => {
    expect(stepBeside(steps, steps[1] as StepDetail, 1)?.index).toBe(2);
    expect(stepBeside(steps, steps[0] as StepDetail, -1)).toBeUndefined();
    expect(stepBeside(steps, steps[4] as StepDetail, 1)).toBeUndefined();
  });

  it("say which run of a state they are, and a state opens its failed one", () => {
    expect(runWords(steps, steps[3] as StepDetail)).toBe("run 2 of 3");
    expect(runWords(steps, steps[0] as StepDetail)).toBe("");
    expect(stepNamed(steps, "Resize")?.index).toBe(3);
    expect(stepNamed(steps, "Gone")).toBeUndefined();
  });

  it("name the slowest at the top level", () => {
    expect(slowestStep(steps)?.name).toBe("Each");
    expect(slowestStep([step(0, "Wait", { seconds: null })])).toBeUndefined();
  });

  it("don't call a running execution's missing output a failure", () => {
    expect(noOutputWords("RUNNING")).toContain("hasn't ended");
    expect(noOutputWords("FAILED")).toContain("didn't succeed");
  });
});
