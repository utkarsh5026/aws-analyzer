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
    ["table", "inventory", "#/dynamodb/@table/inventory"],
    ["queue", "approvals", "#/messaging/queue_info?name=approvals&run=1"],
    ["topic", "order-updates", "#/messaging/topic_info?name=order-updates&run=1"],
    ["rule", "nightly", "#/messaging/rule_info?name=nightly&run=1"],
    ["bus", "orders", "#/messaging/rules"],
    ["bucket", "acme-raw", "#/s3/@bucket/acme-raw"],
    ["workgroup", "primary", "#/athena/queries?workgroup=primary"],
    ["database", "sales", "#/athena/tables?database=sales"],
    ["crawler", "raw", "#/athena/crawlers?crawler=raw"],
    ["training_job", "churn-1", "#/sagemaker_env/@training_job/churn-1"],
    ["endpoint", "churn", "#/sagemaker_env/endpoints"],
    ["pipeline", "train", "#/sagemaker_env/pipelines?pipeline=train"],
    ["kb", "KB12345678", "#/bedrock_kb/@kb/KB12345678"],
    ["model", "us.amazon.nova-pro-v1:0", "#/bedrock_kb/models?q=amazon.nova-pro-v1%3A0"],
    ["api", "a1b2c3", "#/apigateway/@api/a1b2c3"],
    ["domain", "docs", "#/opensearch/@store/docs"],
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

  it("opens a function in another region on its page here, by its ARN", () => {
    const reference = "arn:aws:lambda:eu-west-1:1:function:etl";
    const there = { region: "eu-west-1", elsewhere: "eu-west-1", reference: `${reference}:prod` };
    expect(calleeLink(callee("function", "etl", there), DAYS)).toEqual({
      href: `#/lambda_functions/@function/${encodeURIComponent(reference)}`,
      isConsole: false,
    });
    const theirs = { ...there, elsewhere: "account 999" };
    expect(calleeLink(callee("function", "etl", theirs), DAYS)).toBeNull();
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
    expect(route(standard)).toBe("#/stepfunctions/@execution/r-1?machine=refunds");
    expect(route(express)).toContain(encodeURIComponent(express));
    expect(route("")).toBeNull();
  });
});
