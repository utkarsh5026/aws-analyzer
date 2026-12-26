import { describe, expect, it } from "vitest";
import { matchesTyped, readPasted, s3Place, typedWords } from "./pasted";

const HOME = "us-east-1:123456789012";

describe("readPasted", () => {
  it("reads an s3:// path as the bucket", () => {
    expect(readPasted("s3://acme-raw/incoming/2026/")).toEqual({ service: "s3", name: "acme-raw", region: "" });
  });

  it.each([
    [`arn:aws:lambda:${HOME}:function:orders-etl`, "lambda_functions", "orders-etl"],
    [`arn:aws:lambda:${HOME}:function:orders-etl:prod`, "lambda_functions", "orders-etl"],
    [`arn:aws:states:${HOME}:stateMachine:report-flow`, "stepfunctions", "report-flow"],
    [`arn:aws:states:${HOME}:execution:report-flow:run-1`, "stepfunctions", "report-flow"],
    [`arn:aws:dynamodb:${HOME}:table/orders`, "dynamodb", "orders"],
    [`arn:aws:dynamodb:${HOME}:table/orders/index/by-day`, "dynamodb", "orders"],
    [`arn:aws:sqs:${HOME}:orders-dlq`, "messaging", "orders-dlq"],
    [`arn:aws:sns:${HOME}:alerts:0f1e2d3c`, "messaging", "alerts"],
    ["arn:aws:apigateway:us-east-1::/restapis/a1b2c3/stages/prod", "apigateway", "a1b2c3"],
    [`arn:aws:execute-api:${HOME}:a1b2c3/prod/GET/orders`, "apigateway", "a1b2c3"],
    [`arn:aws:bedrock:${HOME}:knowledge-base/KB12345678`, "bedrock_kb", "KB12345678"],
    [`arn:aws:es:${HOME}:domain/docs`, "opensearch", "docs"],
    [`arn:aws:aoss:${HOME}:collection/abc123`, "opensearch", "abc123"],
    [`arn:aws:logs:${HOME}:log-group:/aws/lambda/orders-etl:*`, "cloudwatch_logs", "/aws/lambda/orders-etl"],
    [`arn:aws:ecs:${HOME}:service/prod/checkout-api`, "ecs", "prod/checkout-api"],
    [`arn:aws:glue:${HOME}:table/sales/orders`, "athena", "sales.orders"],
    [`arn:aws:ec2:${HOME}:vpc/vpc-0a1b`, "vpc", "vpc-0a1b"],
  ])("reads %s", (arn, service, name) => {
    expect(readPasted(arn)).toEqual({ service, name, region: "us-east-1" });
  });

  it("reads an S3 object's ARN as its bucket, and other partitions", () => {
    expect(readPasted("arn:aws:s3:::acme-raw/incoming/a.csv")).toEqual({ service: "s3", name: "acme-raw", region: "" });
    expect(readPasted("arn:aws-cn:sqs:cn-north-1:123:jobs")?.name).toBe("jobs");
  });

  it("reads an ARN copied with its quotes, comma and spaces", () => {
    expect(readPasted(` "arn:aws:lambda:${HOME}:function:orders-etl", `)?.name).toBe("orders-etl");
  });

  it("reads a role from its ARN, one it's being used as, and the console, none of which name a region", () => {
    const role = { service: "iam", name: "etl", region: "" };
    expect(readPasted("arn:aws:iam::123456789012:role/service-role/etl")).toEqual(role);
    expect(readPasted("arn:aws:sts::123456789012:assumed-role/etl/session")).toEqual(role);
    expect(
      readPasted("https://us-east-1.console.aws.amazon.com/iam/home#/roles/details/etl?section=permissions"),
    ).toEqual(role);
  });

  it("leaves alone an ARN of something it can't search, or one half typed", () => {
    expect(readPasted(`arn:aws:ec2:${HOME}:instance/i-1`)).toBeNull();
    expect(readPasted(`arn:aws:iam::123456789012:user/ana`)).toBeNull();
    expect(readPasted(`arn:aws:events:${HOME}:rule/nightly`)).toBeNull();
    expect(readPasted(`arn:aws:lambda:${HOME}:function:`)).toBeNull();
    expect(readPasted("arn:aws:lambda:")).toBeNull();
  });

  it("reads console links, and leaves other text alone", () => {
    const link = "https://us-east-1.console.aws.amazon.com/lambda/home?region=us-east-1#/functions/orders-etl?tab=code";
    expect(readPasted(link)).toEqual({ service: "lambda_functions", name: "orders-etl", region: "us-east-1" });
    const service =
      "https://us-east-1.console.aws.amazon.com/ecs/v2/clusters/prod/services/checkout-api/health?region=us-east-1";
    expect(readPasted(service)).toEqual({ service: "ecs", name: "prod/checkout-api", region: "us-east-1" });
    const cluster =
      "https://us-east-1.console.aws.amazon.com/redshiftv2/home?region=us-east-1#/cluster-details?cluster=orders-dw";
    const database =
      "https://us-east-1.console.aws.amazon.com/rds/home?region=us-east-1#database:id=orders-db;is-cluster=false";
    expect(readPasted(database)).toEqual({ service: "rds", name: "orders-db", region: "us-east-1" });
    expect(readPasted(cluster)).toEqual({ service: "redshift", name: "orders-dw", region: "us-east-1" });
    expect(readPasted("https://example.com/lambda/")).toBeNull();
    expect(readPasted("orders")).toBeNull();
  });
});

describe("s3Place", () => {
  it.each([
    ["s3://acme-raw/incoming/a.csv", "s3://acme-raw/incoming/a.csv"],
    [' "s3://acme-raw/incoming/", ', "s3://acme-raw/incoming/"],
    ["arn:aws:s3:::acme-raw/in/a:b.csv", "s3://acme-raw/in/a:b.csv"],
    [
      "https://us-east-1.console.aws.amazon.com/s3/object/acme-raw?prefix=in/my+file.csv",
      "s3://acme-raw/in/my file.csv",
    ],
  ])("keeps the whole path of %s", (address, uri) => {
    expect(s3Place(address)).toBe(uri);
  });

  it.each([
    "s3://acme-raw",
    "s3://acme-raw/",
    "arn:aws:s3:::acme-raw",
    "https://s3.console.aws.amazon.com/s3/buckets/acme-raw",
    `arn:aws:sqs:${HOME}:jobs`,
    "orders",
  ])("is empty for %s", (address) => {
    expect(s3Place(address)).toBe("");
  });

  it("finds the bucket of an S3 console link", () => {
    const link = "https://s3.console.aws.amazon.com/s3/buckets/acme-raw?prefix=in/";
    expect(readPasted(link)).toEqual({ service: "s3", name: "acme-raw", region: "" });
  });
});

describe("matchesTyped", () => {
  const line = {
    service: "lambda_functions",
    names: ["orders-etl"],
    region: "us-east-1",
    text: "orders-etl Python 3.12 orders-queue",
  };

  it("finds the one thing an ARN of its service names, in its region", () => {
    expect(matchesTyped(line, `arn:aws:lambda:${HOME}:function:orders-etl`)).toBe(true);
    expect(matchesTyped(line, `arn:aws:lambda:${HOME}:function:orders`)).toBe(false);
    expect(matchesTyped(line, "arn:aws:lambda:eu-west-1:123456789012:function:orders-etl")).toBe(false);
  });

  it("looks for another service's ARN by its name, and for every word typed", () => {
    expect(matchesTyped(line, `arn:aws:sqs:${HOME}:orders-queue`)).toBe(true);
    expect(matchesTyped(line, "python ETL")).toBe(true);
    expect(matchesTyped(line, "python zzz")).toBe(false);
    expect(matchesTyped(line, "")).toBe(true);
  });
});

describe("typedWords", () => {
  it("is the name in an ARN, else the words", () => {
    expect(typedWords(`arn:aws:glue:${HOME}:table/sales/Orders`)).toEqual(["sales.orders"]);
    expect(typedWords(" Orders  etl ")).toEqual(["orders", "etl"]);
  });
});
