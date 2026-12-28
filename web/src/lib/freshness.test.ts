import { describe, expect, it } from "vitest";
import type { PageExecution } from "../api/stepfunctions";
import { disagreement, FRESH_FOR_MS, isOld } from "./freshness";

const execution = (status: string, arn = "arn:1") => ({ arn, status }) as PageExecution;

describe("freshness", () => {
  it("is old once it was read a minute ago", () => {
    const readAt = "2026-12-28T10:00:00Z";
    expect(isOld(readAt, Date.parse(readAt) + FRESH_FOR_MS)).toBe(false);
    expect(isOld(readAt, Date.parse(readAt) + FRESH_FOR_MS + 1)).toBe(true);
  });

  it("names an execution the list still has running and its own page has ended", () => {
    expect(disagreement(execution("RUNNING"), execution("SUCCEEDED"))).toBe("arn:1 RUNNING SUCCEEDED");
    expect(disagreement(execution("RUNNING"), execution("RUNNING"))).toBe("");
    expect(disagreement(execution("RUNNING"), execution("SUCCEEDED", "arn:2"))).toBe("");
    expect(disagreement(execution("RUNNING"), undefined)).toBe("");
  });
});
