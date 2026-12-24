import { describe, expect, it } from "vitest";
import { parseRoute } from "./route";
import { openTabAbout } from "./tabTips";

describe("openTabAbout", () => {
  it("names a function's page and its tab", () => {
    const about = openTabAbout(parseRoute("#/lambda_functions/@function/orders-etl?tab=errors&since=7d"));
    expect(about).toEqual({ kind: "Lambda function · Errors tab", facts: [{ label: "since", value: "7d" }] });
  });

  it("names a knowledge base's page, on its first tab when the address names none", () => {
    expect(openTabAbout(parseRoute("#/bedrock_kb/@kb/support-docs")).kind).toBe("Knowledge base · Overview tab");
  });

  it("calls a command a report and keeps its options, but not run", () => {
    const about = openTabAbout(parseRoute("#/s3/bucket_info?bucket=acme&run=1"));
    expect(about).toEqual({ kind: "Report: bucket_info()", facts: [{ label: "bucket", value: "acme" }] });
  });

  it("says what the browser and the function list are", () => {
    expect(openTabAbout(parseRoute("#/s3/browse?uri=s3://acme/")).kind).toBe("Buckets and files to click through");
    const rule = openTabAbout(parseRoute("#/s3/browse?uri=s3://acme/&view=analytics&look=rule"));
    expect(rule).toEqual({ kind: "S3 Analytics · Try a rule", facts: [{ label: "uri", value: "s3://acme/" }] });
    expect(openTabAbout(parseRoute("#/lambda_functions/list")).kind).toBe("Every function in a region");
    expect(openTabAbout(parseRoute("#/lambda_functions")).kind).toBe("Every function in a region");
  });

  it("knows Home and a service's own page", () => {
    expect(openTabAbout(parseRoute("#/")).kind).toBe("Search every service");
    expect(openTabAbout(parseRoute("#/dynamodb")).kind).toMatch(/^Service page/);
  });
});
