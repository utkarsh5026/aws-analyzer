import { describe, expect, it } from "vitest";
import { checksFirst, isOnSamePage, pageFocus } from "./askFocus";
import { parseRoute } from "./route";

const focusAt = (address: string) => pageFocus(parseRoute(address));

describe("pageFocus", () => {
  it("reads a function's Code tab with the file and line open", () => {
    const focus = focusAt("#/lambda_functions/@function/orders-etl?tab=code&file=src/handler.py&line=12");
    expect(focus?.kind).toBe("code");
    expect(focus?.target).toBe("orders-etl");
    expect(focus?.parts.map((part) => part.text)).toEqual(["orders-etl", "Code tab", "handler.py", "line 12"]);
    expect(focus?.parts.find((part) => part.key === "file")?.value).toBe("src/handler.py");
  });

  it("reads a function's Overview as the function, and a run picked in Logs as a run", () => {
    expect(focusAt("#/lambda_functions/@function/orders-etl")?.kind).toBe("function");
    const run = focusAt("#/lambda_functions/@function/orders-etl?tab=logs&request=c0ffee00-1d2e-4f00");
    expect(run?.kind).toBe("run");
    expect(run?.parts.at(-1)).toEqual({ key: "request_id", value: "c0ffee00-1d2e-4f00", text: "run c0ffee00" });
  });

  it("reads a bucket's page, and a folder or file in the browser", () => {
    expect(focusAt("#/s3/@bucket/acme-raw")?.parts[0]?.value).toBe("s3://acme-raw/");
    const folder = focusAt("#/s3/browse?uri=s3://acme-raw/incoming/");
    expect(folder).toMatchObject({ kind: "folder", target: "acme-raw", title: "acme-raw/incoming/" });
    const looked = focusAt("#/s3/browse?uri=s3://acme-raw/incoming/&view=analytics&look=duplicates");
    expect(looked?.parts.at(-1)?.text).toBe("Analytics · Duplicates");
    const file = focusAt("#/s3/browse?uri=s3://acme-raw/incoming/&file=s3://acme-raw/incoming/a.csv");
    expect(file).toMatchObject({ kind: "file", title: "a.csv" });
    expect(focusAt("#/s3/@file/acme-raw%2Fincoming%2Fa.csv")).toEqual(file);
  });

  it("reads a knowledge base and the file open on it", () => {
    expect(focusAt("#/bedrock_kb/@kb/support-docs")?.kind).toBe("knowledge_base");
    expect(focusAt("#/bedrock_kb/@kb/support-docs?tab=files&file=s3://docs/a.pdf")?.kind).toBe("file");
  });

  it("offers nothing on a page that isn't about one thing", () => {
    expect(focusAt("#/lambda_functions/errors?name=orders-etl")).toBeNull();
    expect(focusAt("#/s3/browse")).toBeNull();
    expect(focusAt("#/")).toBeNull();
  });
});

describe("isOnSamePage", () => {
  it("keeps another tab of the same thing on the page, and sends the rest to a new tab", () => {
    const focus = focusAt("#/lambda_functions/@function/orders-etl");
    if (!focus) throw new Error("no focus");
    expect(isOnSamePage(focus, "#/lambda_functions/@function/orders-etl?tab=errors")).toBe(true);
    expect(isOnSamePage(focus, "#/lambda_functions/@function/report-api")).toBe(false);
    expect(isOnSamePage(focus, "#/lambda_functions/errors?name=orders-etl&run=1")).toBe(false);
  });
});

describe("checksFirst", () => {
  it("puts the checks about what the page shows first, the rest as listed", () => {
    const checks = ["health", "explain", "cost", "explain-code", "slow"].map((name) => ({ name }));
    const code = focusAt("#/lambda_functions/@function/orders-etl?tab=code");
    if (!code) throw new Error("no focus");
    expect(checksFirst(checks, code).map((check) => check.name)).toEqual([
      "explain-code",
      "explain",
      "health",
      "cost",
      "slow",
    ]);
  });
});
