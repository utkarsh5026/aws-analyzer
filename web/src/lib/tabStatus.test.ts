import { describe, expect, it } from "vitest";
import type { Progress } from "../api/types";
import { type JobAt, tabShowing, tabStatus, titleCount, type Unseen } from "./tabStatus";

const ERRORS = "#/lambda_functions/errors?name=orders-etl&run=1";
const SUMMARY = "#/s3/summary?bucket=acme&run=1";
const HALF: Progress = { label: "Reading", unit: "objects", count: 50, total: 100, seconds: 2 } as Progress;
const NONE = new Map<string, Unseen>();

describe("tabStatus", () => {
  it("says a tab is running, with how far when the total is known", () => {
    const jobs: JobAt[] = [{ target: ERRORS, state: "running", progress: HALF }];
    expect(tabStatus(ERRORS, jobs, NONE)).toEqual({ kind: "running", share: 0.5 });
    expect(tabStatus(ERRORS, [{ ...jobs[0], progress: null } as JobAt], NONE)).toEqual({
      kind: "running",
      share: null,
    });
  });

  it("matches a job to its tab with or without run=1", () => {
    const jobs: JobAt[] = [{ target: ERRORS, state: "running", progress: null }];
    expect(tabStatus("#/lambda_functions/errors?name=orders-etl", jobs, NONE).kind).toBe("running");
  });

  it("uses the newest job: a run again after a failure is running", () => {
    const jobs: JobAt[] = [
      { target: ERRORS, state: "running", progress: null },
      { target: ERRORS, state: "failed", progress: null },
    ];
    expect(tabStatus(ERRORS, jobs, new Map([[ERRORS, "failed"]])).kind).toBe("running");
  });

  it("says what arrived unseen once the job is over, else nothing", () => {
    const jobs: JobAt[] = [{ target: ERRORS, state: "done", progress: null }];
    expect(tabStatus(ERRORS, jobs, new Map([[ERRORS, "ready"]])).kind).toBe("ready");
    expect(tabStatus(SUMMARY, jobs, new Map([[SUMMARY, "failed"]])).kind).toBe("failed");
    expect(tabStatus(ERRORS, jobs, NONE).kind).toBe("quiet");
  });
});

describe("tabShowing and titleCount", () => {
  it("finds the tab that shows a job's address", () => {
    expect(tabShowing("#/s3/summary?bucket=acme", ["#/", SUMMARY])).toBe(SUMMARY);
    expect(tabShowing(ERRORS, ["#/", SUMMARY])).toBeUndefined();
  });

  it("counts the waiting tabs before the title", () => {
    expect(titleCount(0)).toBe("");
    expect(titleCount(2)).toBe("(2) ");
  });
});
