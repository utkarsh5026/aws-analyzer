import { describe, expect, it } from "vitest";
import {
  aboutFocus,
  checksFirst,
  isOnSamePage,
  pageFocus,
  partId,
  partsAsked,
  tagsOf,
  whereOf,
  withShown,
} from "./askFocus";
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

  it("reads any service's thing, its tab, and what's picked on it", () => {
    const machine = focusAt("#/stepfunctions/@machine/order-fulfilment?tab=executions&since=7d&execution=ord-4");
    expect(machine).toMatchObject({ kind: "execution", target: "order-fulfilment", title: "order-fulfilment" });
    expect(machine?.parts.map((part) => part.text)).toEqual([
      "order-fulfilment",
      "Executions tab",
      "Last 7 days",
      "ord-4",
    ]);
    expect(focusAt("#/stepfunctions/@machine/order-fulfilment")?.kind).toBe("machine");
    expect(focusAt("#/dynamodb/@table/sessions?tab=schema")).toMatchObject({ kind: "schema", target: "sessions" });
    expect(focusAt("#/messaging/@queue/email-jobs")?.parts[0]).toMatchObject({ key: "queue", value: "email-jobs" });
    expect(focusAt("#/ecs/@service/prod/checkout?tab=tasks")?.target).toBe("prod/checkout");
  });

  it("reads one run on its own page as about the thing that ran", () => {
    const run = focusAt("#/stepfunctions/@execution/ord-4?machine=order-fulfilment&view=logs");
    expect(run).toMatchObject({ kind: "execution", target: "order-fulfilment", title: "ord-4" });
    expect(focusAt("#/stepfunctions/@execution/ord-4")).toBeNull();
  });

  it("reads a service's list, however it was opened", () => {
    const tables = focusAt("#/dynamodb/tables?since=1d");
    expect(tables).toMatchObject({ kind: "tables", target: "", title: "Tables" });
    expect(tables?.parts.at(-1)?.text).toBe("Last day");
    expect(focusAt("#/dynamodb")?.kind).toBe("tables");
    expect(focusAt("#/lambda_functions")?.kind).toBe("functions");
    expect(focusAt("#/messaging")?.kind).toBe("overview");
    expect(focusAt("#/s3/browse")?.kind).toBe("buckets");
  });

  it("offers nothing on a page that isn't about a thing or a list", () => {
    expect(focusAt("#/lambda_functions/errors?name=orders-etl")).toBeNull();
    expect(focusAt("#/bedrock_kb/chat")).toBeNull();
    expect(focusAt("#/")).toBeNull();
  });
});

describe("the panel's words", () => {
  const focus = focusAt("#/lambda_functions/@function/orders-etl?tab=logs&since=1h&request=c0ffee00-1d2e");
  if (!focus) throw new Error("no focus");

  it("names the tab in its head and the rest as tags", () => {
    expect(whereOf(focus)).toBe("Logs");
    expect(tagsOf(focus).map((tag) => tag.text)).toEqual(["Last hour", "run c0ffee00"]);
  });

  it("asks without the tags left out, and with what was pointed at, once", () => {
    const range = tagsOf(focus)[0];
    if (!range) throw new Error("no range");
    const other = { key: "request_id", value: "beef", text: "run beef" };
    const asked = partsAsked(focus, new Set([partId(range)]), [other, focus.parts[0] ?? other]);
    expect(asked.map((part) => part.text)).toEqual(["orders-etl", "Logs tab", "run c0ffee00", "run beef"]);
  });

  it("is about the thing a page picked by itself, unless the address names one", () => {
    const list = focusAt("#/stepfunctions/@machine/order-fulfilment?tab=executions");
    const named = focusAt("#/stepfunctions/@machine/order-fulfilment?tab=executions&execution=ord-1");
    const shown = { kind: "execution", part: { key: "execution", value: "ord-4", text: "ord-4" } };
    if (!list || !named) throw new Error("no focus");
    expect(withShown(list, shown)).toMatchObject({ kind: "execution" });
    expect(withShown(list, shown).parts.at(-1)?.value).toBe("ord-4");
    expect(withShown(named, shown)).toBe(named);
    expect(withShown(list, null)).toBe(list);
  });

  it("keeps a session for each thing, and one for each list", () => {
    expect(aboutFocus(focus)).toBe("lambda_functions|orders-etl");
    const queues = focusAt("#/messaging/queues");
    expect(queues && aboutFocus(queues)).toBe("messaging|(queues)");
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
