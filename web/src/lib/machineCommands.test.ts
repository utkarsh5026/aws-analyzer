import { describe, expect, it } from "vitest";
import { daysOfSince, placeOfCall, placeOfCommand, readReference } from "./machineCommands";
import { listedCommands, pageForCommand } from "./pages";

const LIST = "#/stepfunctions/machines";
const PAGE = "#/stepfunctions/@machine/orders";
const EXPRESS = "arn:aws:states:us-east-1:123456789012:express:thumbs:rsz-1:0a1b";
const STANDARD = "arn:aws:states:us-east-1:123456789012:execution:orders:ord-1";

describe("placeOfCommand", () => {
  it("has a place for every old command's address", () => {
    expect(placeOfCommand("overview", { days: "7", run: "1" })).toBe(LIST);
    expect(placeOfCommand("state_machine", { name: "orders" })).toBe(PAGE);
    expect(placeOfCommand("graph", { name: "orders", timings: "True" })).toBe(`${PAGE}?by=timings`);
    expect(placeOfCommand("graph", { name: "orders", failures: "True", timings: "False" })).toBe(`${PAGE}?by=failures`);
    expect(placeOfCommand("graph", { name: "orders", execution: "ord-1" })).toBe(
      `${PAGE}?by=execution&execution=ord-1`,
    );
    expect(placeOfCommand("failures", { name: "orders", since: "30d" })).toBe(`${PAGE}?tab=failures&since=30d`);
    expect(placeOfCommand("executions", { name: "orders", status: "timed_out" })).toBe(
      `${PAGE}?tab=executions&status=failed`,
    );
  });

  it("opens an execution on its own page, and compare() on its Compare tab", () => {
    const own = "#/stepfunctions/@execution/ord-1?machine=orders";
    expect(placeOfCommand("execution", { ref: "orders/ord-1" })).toBe(own);
    expect(placeOfCommand("execution", { ref: "ord-1", machine: "orders" })).toBe(own);
    expect(placeOfCommand("execution", { ref: STANDARD })).toBe(own);
    expect(placeOfCommand("compare", { execution: "orders/ord-1", other: "ord-2" })).toBe(
      `${own}&other=ord-2&view=compare`,
    );
    expect(placeOfCommand("compare", { execution: "ord-1", machine: "orders" })).toBe(`${own}&view=compare`);
    expect(placeOfCommand("execution", { ref: EXPRESS })).toContain("@execution/rsz-1?machine=thumbs&ref=arn");
  });

  it("falls back to the list when it can't tell which thing is meant", () => {
    expect(placeOfCommand("execution", { ref: "ord-1" })).toBe(LIST);
    expect(placeOfCommand("failures", {})).toBe(LIST);
  });
});

describe("placeOfCall", () => {
  it("reads a call's arguments in order and by name", () => {
    const call = {
      call: "failures('orders', since='14d')",
      command: "failures",
      args: ["orders"],
      kwargs: { since: "14d" },
    };
    expect(placeOfCall(call)).toBe(`${PAGE}?tab=failures&since=14d`);
    expect(placeOfCall({ call: "aws stepfunctions list-executions", cli: true })).toBeNull();
    expect(placeOfCall({ call: "help()", command: "help" })).toBeNull();
  });
});

describe("daysOfSince", () => {
  it("reads the notebook's windows as days the page can show", () => {
    expect(["7d", "36h", "2w", "90d", "30", "30m", "2026-10-01", ""].map(daysOfSince)).toEqual([
      7, 2, 14, 30, 30, 1, 7, 7,
    ]);
  });
});

describe("readReference", () => {
  it("knows an ARN's state machine", () => {
    expect(readReference(EXPRESS)).toEqual({ machine: "thumbs", execution: { name: "rsz-1", arn: EXPRESS } });
  });
});

describe("the menus", () => {
  it("list no Step Functions command, and every address still has a page", () => {
    const names = ["overview", "state_machine", "graph", "executions", "execution", "compare", "failures"];
    const service = { key: "stepfunctions", commands: names.map((name) => ({ name })) } as never;
    expect(listedCommands(service)).toEqual([]);
    for (const name of names) expect(pageForCommand("stepfunctions", name, {})).toBe(LIST);
  });
});
