import { describe, expect, it } from "vitest";
import type { Callee } from "../api/stepfunctions";
import { calleeLink, serviceLink, startedExecutionRoute } from "./callees";

const DAYS = 7;

function callee(kind: string, name: string, extra: Partial<Callee> = {}): Callee {
  return {
    service: "dynamodb",
    title: kind,
    kind,
    action: "",
    name,
    reference: name,
    chosen_by: "",
    region: "",
    account: "",
    elsewhere: "",
    console: "",
    execution: "",
    ...extra,
  };
}

describe("where a callee opens", () => {
  it.each([
    ["function", "orders-etl", "#/lambda_functions/@function/orders-etl"],
    ["state_machine", "refunds", "#/stepfunctions/@machine/refunds"],
    ["table", "inventory", "#/dynamodb/table_info?table=inventory&run=1"],
    ["queue", "approvals", "#/messaging/queue_info?name=approvals&run=1"],
    ["topic", "order-updates", "#/messaging/topic_info?name=order-updates&run=1"],
    ["rule", "nightly", "#/messaging/rule_info?name=nightly&run=1"],
    ["bus", "orders", "#/messaging/rules"],
    ["bucket", "acme-raw", "#/s3/@bucket/acme-raw"],
    ["workgroup", "primary", "#/athena/queries?workgroup=primary&run=1"],
    ["database", "sales", "#/athena/catalog?database=sales&run=1"],
    ["crawler", "raw", "#/athena/crawlers?run=1"],
    ["training_job", "churn-1", "#/sagemaker_env/training_job?name=churn-1&run=1"],
    ["endpoint", "churn", "#/sagemaker_env/endpoints?run=1"],
    ["pipeline", "train", "#/sagemaker_env/pipeline_run?pipeline=train&run=1"],
    ["kb", "KB12345678", "#/bedrock_kb/@kb/KB12345678"],
    ["model", "us.amazon.nova-pro-v1:0", "#/bedrock_kb/models?q=amazon.nova-pro-v1%3A0"],
    ["api", "a1b2c3", "#/apigateway/@api/a1b2c3"],
    ["domain", "docs", "#/opensearch/indexes?target=docs&run=1"],
    ["vpc", "vpc-1", "#/vpc/@vpc/vpc-1"],
  ])("opens a %s in the app", (kind, name, href) => {
    expect(calleeLink(callee(kind, name), DAYS)).toEqual({ href, isConsole: false });
  });

  it("opens what the app has no page for, or can't read from here, in the console", () => {
    const console = "https://us-east-1.console.aws.amazon.com/x";
    expect(calleeLink(callee("job", "nightly", { console }), DAYS)).toEqual({ href: console, isConsole: true });
    expect(calleeLink(callee("table", "orders", { console, elsewhere: "eu-west-1" }), DAYS)?.isConsole).toBe(true);
    expect(calleeLink(callee("table", "orders", { elsewhere: "account 999" }), DAYS)).toBeNull();
    expect(calleeLink(callee("http", "api.stripe.com"), DAYS)).toBeNull();
  });

  it("opens the service for a target chosen at run time", () => {
    const chosen = callee("table", "", { chosen_by: "$.table" });
    expect(calleeLink(chosen, DAYS)).toBeNull();
    expect(serviceLink(chosen)).toEqual({ href: "#/dynamodb", title: "DynamoDB" });
    expect(serviceLink(callee("table", "inventory"))).toBeNull();
    expect(serviceLink(callee("", "", { service: "ses" }))).toBeNull();
  });
});

describe("the execution a step started", () => {
  it("opens a Standard one by name and an Express one by ARN", () => {
    const standard = "arn:aws:states:us-east-1:1:execution:refunds:r-1";
    const express = "arn:aws:states:us-east-1:1:express:refunds:r-1:id";
    const route = (execution: string) => startedExecutionRoute(callee("state_machine", "refunds", { execution }), DAYS);
    expect(route(standard)).toBe("#/stepfunctions/@machine/refunds?tab=executions&execution=r-1");
    expect(route(express)).toContain(encodeURIComponent(express));
    expect(route("")).toBeNull();
  });
});
