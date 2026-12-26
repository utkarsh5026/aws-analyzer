import { describe, expect, it } from "vitest";
import { readArn } from "./arn";
import { arnPage, backendRoute, residentRoute, thingPage } from "./links";

const HOME = { region: "us-east-1", account: "123456789012" };
const AT = "us-east-1:123456789012";

describe("where an ARN opens", () => {
  it.each([
    [`arn:aws:lambda:${AT}:function:orders-etl:prod`, "#/lambda_functions/@function/orders-etl"],
    ["arn:aws:s3:::acme-raw", "#/s3/@bucket/acme-raw"],
    [`arn:aws:dynamodb:${AT}:table/orders/stream/2026-12-01T00:00:00.000`, "#/dynamodb/@table/orders"],
    [`arn:aws:states:${AT}:stateMachine:refunds`, "#/stepfunctions/@machine/refunds"],
    [`arn:aws:execute-api:${AT}:a1b2c3/*/POST/orders`, "#/apigateway/@api/a1b2c3"],
    ["arn:aws:apigateway:us-east-1::/restapis/a1b2c3/stages/prod", "#/apigateway/@api/a1b2c3"],
    [`arn:aws:sqs:${AT}:orders-queue`, "#/messaging/@queue/orders-queue"],
    [`arn:aws:sns:${AT}:alerts`, "#/messaging/@topic/alerts"],
    [`arn:aws:events:${AT}:rule/nightly`, "#/messaging/@rule/nightly"],
    [`arn:aws:events:${AT}:rule/orders/nightly`, "#/messaging/@rule/orders%2Fnightly"],
    [`arn:aws:events:${AT}:event-bus/orders`, "#/messaging/rules"],
    [`arn:aws:logs:${AT}:log-group:/aws/lambda/etl:*`, "#/cloudwatch_logs/lines?groups=%2Faws%2Flambda%2Fetl"],
    [`arn:aws:glue:${AT}:table/sales/orders`, "#/athena/@glue_table/sales.orders"],
    [`arn:aws:bedrock:${AT}:knowledge-base/KB12345678`, "#/bedrock_kb/@kb/KB12345678"],
    [`arn:aws:aoss:${AT}:collection/abc123`, "#/opensearch/@store/abc123"],
    [`arn:aws:ecs:${AT}:service/prod/checkout-api`, "#/ecs/@service/prod%2Fcheckout-api"],
    [`arn:aws:rds:${AT}:db:orders-db`, "#/rds/@database/instance%2Forders-db"],
    [`arn:aws:rds:${AT}:cluster:checkout`, "#/rds/@database/cluster%2Fcheckout"],
    [`arn:aws:redshift:${AT}:cluster:orders-dw`, "#/redshift/@warehouse/cluster%2Forders-dw"],
    [`arn:aws:redshift-serverless:${AT}:workgroup/0f1e`, "#/redshift/@warehouse/serverless%2F0f1e"],
    ["arn:aws:iam::123456789012:role/service-role/etl", "#/iam/@role/etl"],
    ["arn:aws:sts::123456789012:assumed-role/etl/session", "#/iam/@role/etl"],
    [`arn:aws:sagemaker:${AT}:training-job/churn-1`, "#/sagemaker_env/@training_job/churn-1"],
  ])("opens %s", (arn, href) => {
    expect(arnPage(arn, HOME)).toBe(href);
  });

  it("opens a function in another region by its ARN, and nothing else there", () => {
    const there = "arn:aws:lambda:eu-west-1:123456789012:function:orders-etl";
    expect(arnPage(`${there}:prod`, HOME)).toBe(`#/lambda_functions/@function/${encodeURIComponent(there)}`);
    expect(arnPage("arn:aws:sqs:eu-west-1:123456789012:jobs", HOME)).toBeNull();
  });

  it("gives no link to another account's things, a pattern, or what has no page", () => {
    expect(arnPage("arn:aws:sqs:us-east-1:999999999999:jobs", HOME)).toBeNull();
    expect(arnPage(`arn:aws:execute-api:${AT}:*/*/GET/`, HOME)).toBeNull();
    expect(arnPage(`arn:aws:events:${AT}:rule/*`, HOME)).toBeNull();
    expect(arnPage("arn:aws:iam::999999999999:role/etl", HOME)).toBeNull();
    expect(arnPage("arn:aws:iam::123456789012:user/ana", HOME)).toBeNull();
    expect(arnPage(`arn:aws:sagemaker:${AT}:notebook-instance/mine`, HOME)).toBeNull();
    expect(arnPage("orders", HOME)).toBeNull();
  });

  it("links when the account or region the server reads isn't known", () => {
    expect(arnPage(`arn:aws:sqs:${AT}:jobs`, { region: "", account: "" })).toBe("#/messaging/@queue/jobs");
  });
});

describe("where a thing opens", () => {
  it("goes to a tab with its options", () => {
    expect(thingPage("function", "etl", "errors", { since: "7d" })).toBe(
      "#/lambda_functions/@function/etl?tab=errors&since=7d",
    );
    expect(thingPage("state_machine", "refunds", "failures")).toBe("#/stepfunctions/@machine/refunds?tab=failures");
  });

  it("is nowhere without a name or a page", () => {
    expect(thingPage("function", "")).toBeNull();
    expect(thingPage("secret", "db")).toBeNull();
  });

  it("knows an API's backends and what runs in a VPC", () => {
    expect(backendRoute({ kind: "Lambda", label: "orders-etl" })).toBe("#/lambda_functions/@function/orders-etl");
    expect(backendRoute({ kind: "HTTP", label: "example.com" })).toBeNull();
    expect(residentRoute("lambda", "orders-etl")).toBe("#/lambda_functions/@function/orders-etl");
    expect(residentRoute("opensearch", "search")).toBe("#/opensearch/@store/search");
    expect(residentRoute("instance", "i-1")).toBeNull();
  });
});

describe("reading an ARN", () => {
  it("says what it names and where", () => {
    expect(readArn(`arn:aws:sqs:${AT}:jobs`)).toEqual({
      service: "messaging",
      kind: "queue",
      name: "jobs",
      region: "us-east-1",
      account: "123456789012",
    });
  });
});
