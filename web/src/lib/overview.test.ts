import { describe, expect, it } from "vitest";
import type { FunctionPage, WireNode } from "../api/function";
import { busiestDay, chartDays, costParts, dayWords, monthlyTotal, overviewCards, wireTarget } from "./overview";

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
    expect(busiestDay(days)).toBe(600);
    expect(dayWords(days[1] as (typeof days)[number])).toBe("27 Nov: 600 calls, 30 failed, deployed changed");
  });

  it("tones the cards only where the page's marks say so", () => {
    const cards = Object.fromEntries(overviewCards(page()).map((card) => [card.label, card]));
    expect(cards["Error rate"]).toMatchObject({ value: "4.0%", tone: "bad", series: [30, 10] });
    expect(cards["Avg / longest run"]).toMatchObject({ value: "500 ms / 58.2 s", tone: "warn" });
    expect(cards.Timeout?.tone).toBe("warn");
    expect(cards.Triggers?.tone).toBe("");
    expect(cards["Est. cost / month"]?.value).toBe("$17.89");
    expect(cards.Runtime?.tone).toBe("bad");
  });

  it("has no numbers' cards when CloudWatch wasn't read", () => {
    const labels = overviewCards(page({ metrics: null })).map((card) => card.label);
    expect(labels).not.toContain("Error rate");
  });

  it("splits the cost largest first, leaving out what's free", () => {
    const parts = costParts(page());
    expect(parts.map((part) => part.label)).toEqual(["Log ingestion", "Run time", "Requests"]);
    expect(parts[0]?.share).toBeCloseTo(15.48 / 17.89, 3);
    expect(monthlyTotal(page({ monthly_cost: {} }))).toBeNull();
  });

  it("links each box to its own page", () => {
    expect(wireTarget(node("SQS queue", "arn:aws:sqs:us-east-1:1:orders-queue"), "etl")).toBe(
      "#/messaging/queue_info?name=orders-queue&run=1",
    );
    expect(wireTarget(node("S3 bucket", "arn:aws:s3:::acme-uploads"), "etl")).toBe(
      "#/s3/browse?uri=s3%3A%2F%2Facme-uploads%2F",
    );
    expect(wireTarget(node("On failure", "arn:aws:lambda:us-east-1:1:function:dlq-reader"), "etl")).toBe(
      "#/lambda_functions/@function/dlq-reader",
    );
    expect(wireTarget(node("Logs", "/aws/lambda/etl"), "etl")).toBe("#/lambda_functions/@function/etl?tab=logs");
    expect(wireTarget(node("Allowed to use", "arn:aws:iam::1:role/etl-role"), "etl")).toBe("");
  });
});
