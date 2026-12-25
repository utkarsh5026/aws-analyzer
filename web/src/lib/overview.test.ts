import { describe, expect, it } from "vitest";
import type { FunctionPage, WireNode } from "../api/function";
import { chartDays, costParts, monthlyTotal, wireTarget } from "./overview";

function page(overrides: Partial<FunctionPage> = {}): FunctionPage {
  return {
    function: {
      name: "orders-etl",
      arn: "arn:aws:lambda:us-east-1:123456789012:function:orders-etl",
      description: "",
      runtime: "python3.9",
      memory: 1024,
      timeout: 60,
      architecture: "x86_64",
      last_modified: "2026-11-27T14:02:00Z",
    },
    runtime: { label: "python3.9 (ended)", tone: "bad", state: "deprecated" },
    detail: { versions: [{ version: "7", last_modified: "2026-11-25T09:00:00Z", description: "" }], triggers: [] },
    wiring: { inputs: [], name: "orders-etl", runs: "python3.9", outputs: [], empty: "", clashes: [] },
    marks: { errors_level: "warn", near_timeout: true, caller_gives_up: false, is_public: false },
    limits: [],
    metrics: {
      invocations: 1000,
      errors: 40,
      throttles: 0,
      duration_sum: 500_000,
      duration_max: 58_200,
      period: 86400,
      daily: [
        {
          start: "2026-11-27T00:00:00Z",
          invocations: 600,
          errors: 30,
          throttles: 0,
          duration_sum: 300_000,
          duration_max: 58_200,
        },
        {
          start: "2026-11-28T00:00:00Z",
          invocations: 400,
          errors: 10,
          throttles: 0,
          duration_sum: 200_000,
          duration_max: 900,
        },
      ],
    },
    monthly_cost: { requests: 0.01, compute: 2.4, logs: 15.48, log_storage: 0 },
    cost_workings: [],
    prices: "us-east-1 list prices",
    findings: [],
    days: 3,
    read_at: "2026-11-28T10:00:00Z",
    verdict: { headline: "Failing", detail: "", tone: "bad" },
    change: null,
    passing: [],
    settings: { verdict: { headline: "", detail: "", tone: "" }, groups: [] },
    cost_verdict: null,
    answers: [],
    errors: {},
    ...overrides,
  };
}

function node(kind: string, arn: string): WireNode {
  return { kind, name: "x", detail: "", tone: "", arn, why: "", fix: "", why_parts: [], fix_parts: [] };
}

describe("the Overview tab", () => {
  it("lays out every day of the window, the deploys on their day", () => {
    const days = chartDays(page());
    expect(days.map((day) => day.day)).toEqual(["2026-11-26", "2026-11-27", "2026-11-28"]);
    expect(days[0]?.calls).toBe(0);
    expect(days[1]).toMatchObject({ calls: 600, failed: 30, deploys: ["changed"] });
  });

  it("splits the cost largest first, leaving out what's free", () => {
    const parts = costParts(page());
    expect(parts.map((part) => part.label)).toEqual(["Log ingestion", "Run time", "Requests"]);
    expect(parts[0]?.share).toBeCloseTo(15.48 / 17.89, 3);
    expect(monthlyTotal(page({ monthly_cost: {} }))).toBeNull();
  });

  it("links each box to its own page", () => {
    const own = "arn:aws:lambda:us-east-1:1:function:etl";
    const target = (kind: string, arn: string) => wireTarget(node(kind, arn), "etl", own, "us-east-1");
    expect(target("API Gateway", "arn:aws:execute-api:us-east-1:1:a1b2c3/*/POST/orders")).toBe(
      "#/apigateway/@api/a1b2c3",
    );
    expect(target("Step Functions", "arn:aws:states:us-east-1:1:stateMachine:refunds")).toBe(
      "#/stepfunctions/@machine/refunds",
    );
    expect(target("On failure", "arn:aws:sqs:us-east-1:2:their-queue")).toBeNull();
    expect(target("Logs", "/aws/lambda/etl")).toBe("#/lambda_functions/@function/etl?tab=logs");
    expect(target("Allowed to use", "arn:aws:iam::1:role/etl-role")).toBe("#/iam/@role/etl-role");
    expect(target("Function URL", "")).toBeNull();
  });
});
