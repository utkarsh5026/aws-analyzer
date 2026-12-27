import { describe, expect, it } from "vitest";
import type { Command, Service } from "../api/types";
import { findCommands } from "./find";
import { functionPage, listedCommands, openRoute, pageForAction, pageForCall, pageForCommand, tabOf } from "./pages";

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
    expect(pageForAction("etl", call("how_it_works", ["etl"]))).toBeNull();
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
    expect(pageForCommand("s3", "bucket_info", { name: "b" })).toBeNull();
  });
});

describe("where Lambda's commands went", () => {
  const place = (command: string, args: Record<string, string>) => pageForCommand("lambda_functions", command, args);
  const page = "#/lambda_functions/@function/etl";

  it("is the function's tab, with the options the tab reads", () => {
    expect(place("errors", { name: "etl", since: "7d", limit: "50", run: "1" })).toBe(`${page}?tab=errors&since=7d`);
    expect(place("performance", { name: "etl" })).toBe(`${page}?tab=performance`);
    expect(place("logs", { name: "etl", request_id: "c0ffee" })).toBe(`${page}?tab=logs&request=c0ffee`);
    expect(place("runs", { name: "etl", where: "cold", sort: "-duration", group_by: "hour" })).toBe(
      `${page}?tab=logs&search=cold&sort=-duration&group=hour`,
    );
    expect(place("code", { name: "etl", file: "app.py" })).toBe(`${page}?tab=code&file=app.py`);
    expect(place("diff", { name: "etl", old: "3", new: "5" })).toBe(`${page}?tab=changes&old=3&new=5`);
  });

  it("reads the whole day a moment is in, since a tab reads whole days", () => {
    expect(place("errors", { name: "etl", since: "2026-12-25T14:00:00Z" })).toBe(`${page}?tab=errors&since=2026-12-25`);
  });

  it("is the function list for functions(), or for a command that names no function", () => {
    expect(place("functions", {})).toBe("#/lambda_functions/list");
    expect(place("functions", { regions: "eu-west-1" })).toBe("#/lambda_functions/list?region=eu-west-1");
    expect(place("functions", { regions: "['us-east-1', 'eu-west-1']" })).toBe("#/lambda_functions/list?region=all");
    expect(place("errors", {})).toBe("#/lambda_functions/list");
  });

  it("is still the report for a command no page does, and for a name in another region", () => {
    expect(place("how_it_works", { name: "etl" })).toBeNull();
    expect(place("errors", { name: "etl", region: "eu-west-1" })).toBeNull();
  });

  it("is where a report's calls go too", () => {
    const goes = (command: string, args: unknown[], kwargs = {}) =>
      pageForCall("lambda_functions", call(command, args, kwargs));
    expect(goes("errors", ["etl"], { since: "7d" })).toBe(`${page}?tab=errors&since=7d`);
    expect(goes("code", ["etl", "app.py"])).toBe(`${page}?tab=code&file=app.py`);
    expect(goes("diff", ["etl", 3, 5])).toBe(`${page}?tab=changes&old=3&new=5`);
    expect(pageForCall("lambda_functions", { call: "aws lambda get-function", cli: true })).toBeNull();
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
