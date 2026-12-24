import { describe, expect, it } from "vitest";
import type { Command, Service } from "../api/types";
import { findCommands } from "./find";
import {
  commandArguments,
  functionPage,
  listedCommands,
  openRoute,
  pageForAction,
  pageForCommand,
  tabOf,
} from "./pages";

const call = (command: string, args: unknown[], kwargs: Record<string, unknown> = {}) => ({
  call: `${command}(...)`,
  command,
  args,
  kwargs,
});

describe("a function's page", () => {
  it("has its address, the first tab without one", () => {
    expect(functionPage("orders-etl")).toBe("#/lambda_functions/@function/orders-etl");
    expect(functionPage("orders-etl", "overview")).toBe("#/lambda_functions/@function/orders-etl");
    expect(functionPage("orders-etl", "errors", { since: "7d" })).toBe(
      "#/lambda_functions/@function/orders-etl?tab=errors&since=7d",
    );
  });

  it("reads its tab from the address, the first for one there isn't", () => {
    expect(tabOf({ tab: "logs" }).label).toBe("Logs");
    expect(tabOf({ tab: "nope" }).key).toBe("overview");
  });

  it("passes the address's options to the tab's command, without the page's own", () => {
    expect(commandArguments("etl", { tab: "errors", since: "7d", request: "r1" })).toEqual({
      name: "etl",
      since: "7d",
    });
  });
});

describe("where a call goes on a function's page", () => {
  it("opens the tab a call about this function draws, with its options", () => {
    expect(pageForAction("etl", call("errors", ["etl"], { since: "7d" }))).toBe(
      "#/lambda_functions/@function/etl?tab=errors&since=7d",
    );
    expect(pageForAction("etl", call("function_info", ["etl"]))).toBe("#/lambda_functions/@function/etl");
  });

  it("opens a run in the Logs tab", () => {
    expect(pageForAction("etl", call("logs", ["etl"], { request_id: "c0ffee" }))).toBe(
      "#/lambda_functions/@function/etl?tab=logs&request=c0ffee",
    );
    expect(pageForAction("etl", call("logs", ["etl"], { n: 20 }))).toBeNull();
  });

  it("leaves for another function, a command with no tab, or an option a box can't hold", () => {
    expect(pageForAction("etl", call("errors", ["report-api"]))).toBeNull();
    expect(pageForAction("etl", call("diff", ["etl"]))).toBeNull();
    expect(pageForAction("etl", call("code", ["etl", "utils.py"]))).toBeNull();
    expect(pageForAction("etl", call("errors", ["etl"], { regions: ["a"] }))).toBeNull();
    expect(pageForAction("etl", { call: "aws lambda get-function", cli: true })).toBeNull();
  });
});

describe("the page a command's address is about", () => {
  it("is a function's page for function_info", () => {
    expect(pageForCommand("lambda_functions", "function_info", { name: "etl", run: "1" })).toBe(
      "#/lambda_functions/@function/etl",
    );
    expect(pageForCommand("lambda_functions", "errors", { name: "etl" })).toBeNull();
    expect(pageForCommand("s3", "bucket_info", { name: "b" })).toBeNull();
  });
});

describe("where a link to a thing goes", () => {
  it("is its page when it has one, else its command's report, run when opened", () => {
    expect(openRoute("lambda_functions", "function_info", { name: "etl" })).toBe("#/lambda_functions/@function/etl");
    expect(openRoute("s3", "bucket_info", { name: "lake" })).toBe("#/s3/bucket_info?name=lake&run=1");
  });
});

describe("the commands a service's menus list", () => {
  const command = (name: string) => ({ name, about: name, group: "g" }) as unknown as Command;
  const service = (key: string, names: string[]) =>
    ({ key, title: key, commands: names.map(command) }) as unknown as Service;

  it("leaves out Lambda's commands its own pages do better, and keeps them in the catalog", () => {
    const names = [
      "functions",
      "function_info",
      "errors",
      "logs",
      "runs",
      "performance",
      "code",
      "diff",
      "how_it_works",
    ];
    const lambda = service("lambda_functions", names);
    expect(listedCommands(lambda).map((each) => each.name)).toEqual([]);
    expect(lambda.commands).toHaveLength(9);
    expect(findCommands([lambda], "").map((hit) => hit.command.name)).not.toContain("function_info");
  });

  it("leaves out Bedrock chat's conversation and settings commands, which Bedrock's pages do", () => {
    const chat = service("bedrock_chat", [
      "use",
      "kbs",
      "models",
      "ask",
      "retrieve",
      "new_chat",
      "transcript",
      "last",
      "settings",
      "set",
      "ask_all",
    ]);
    expect(listedCommands(chat).map((each) => each.name)).toEqual(["ask_all"]);
  });

  it("lists every command of a service without such pages", () => {
    expect(listedCommands(service("another", ["ls", "overview"]))).toHaveLength(2);
  });
});
