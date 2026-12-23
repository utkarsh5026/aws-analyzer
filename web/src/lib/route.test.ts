import { describe, expect, it } from "vitest";
import { commandArgs, isPage, isSameRoute, pageRoute, parseRoute, routeFor } from "./route";

describe("the address", () => {
  it("names the service, the command and the form's texts", () => {
    expect(parseRoute("#/lambda_functions/errors?name=orders-etl&since=7d&run=1")).toEqual({
      service: "lambda_functions",
      command: "errors",
      name: "",
      args: { name: "orders-etl", since: "7d", run: "1" },
    });
  });

  it("is the home page when it's empty, and a service's page without a command", () => {
    expect(parseRoute("")).toEqual({ service: "", command: "", name: "", args: {} });
    expect(parseRoute("#/s3")).toEqual({ service: "s3", command: "", name: "", args: {} });
  });

  it("keeps a question mark typed in an address", () => {
    expect(parseRoute("#/s3/ls?uri=how+long?").args).toEqual({ uri: "how long?" });
  });

  it("leaves empty boxes out and comes back as it went in", () => {
    const hash = routeFor("s3", "ls", { uri: "s3://acme lake/raw/", limit: "", run: "1" });
    expect(hash).toBe("#/s3/ls?uri=s3%3A%2F%2Facme+lake%2Fraw%2F&run=1");
    expect(parseRoute(hash).args).toEqual({ uri: "s3://acme lake/raw/", run: "1" });
  });

  it("knows two addresses of the same command and arguments, however they're written", () => {
    expect(
      isSameRoute("#/s3/summary?uri=s3://acme/&run=1", routeFor("s3", "summary", { uri: "s3://acme/", run: "1" })),
    ).toBe(true);
    expect(isSameRoute("#/s3/ls?uri=a&limit=5", "#/s3/ls?limit=5&uri=a")).toBe(true);
    expect(isSameRoute("#/s3/ls?uri=a", "#/s3/ls?uri=b")).toBe(false);
    expect(isSameRoute("#/s3/ls?uri=a", "#/s3/tree?uri=a")).toBe(false);
  });

  it("keeps a list's filter for the page: the same list however it's filtered, and never sent to the command", () => {
    expect(isSameRoute("#/bedrock_chat/kbs?q=support", "#/bedrock_chat/kbs")).toBe(true);
    expect(commandArgs({ uri: "s3://a/", run: "1", q: "csv" })).toEqual({ uri: "s3://a/" });
  });

  it("names a thing's page, its kind and its name, apart from a command", () => {
    const hash = pageRoute("lambda_functions", "function", "orders-etl", { tab: "errors", request: "" });
    expect(hash).toBe("#/lambda_functions/@function/orders-etl?tab=errors");
    const route = parseRoute(hash);
    expect(route).toEqual({
      service: "lambda_functions",
      command: "@function",
      name: "orders-etl",
      args: { tab: "errors" },
    });
    expect(isPage(route)).toBe(true);
    expect(isPage(parseRoute("#/lambda_functions/errors?name=orders-etl"))).toBe(false);
    expect(isSameRoute(hash, pageRoute("lambda_functions", "function", "report-api", { tab: "errors" }))).toBe(false);
  });
});
