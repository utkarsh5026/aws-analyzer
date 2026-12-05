import { describe, expect, it } from "vitest";
import type { AgentCommandInfo } from "../api/agent";
import {
  agentAbout,
  commandAsked,
  commandRoute,
  commandsFor,
  commandUsage,
  completed,
  isCommandText,
  namedCommand,
  pageTarget,
  slashMatches,
  typedName,
} from "./agentCommands";
import { parseRoute } from "./route";

function command(name: string, fields: Partial<AgentCommandInfo> = {}): AgentCommandInfo {
  return {
    name,
    title: name,
    about: "",
    target: "optional",
    shared: false,
    runbook: "",
    services: ["lambda_functions"],
    usage: { lambda_functions: `/${name} [function]` },
    everywhere: `/${name} [function]`,
    ...fields,
  };
}

const HEALTH = command("health", {
  title: "Health check",
  shared: true,
  services: ["lambda_functions", "s3"],
  usage: { lambda_functions: "/health [function]", s3: "/health [bucket]" },
});
const SLOW = command("slow", { title: "Why is it slow?" });
const CODE = command("explain-code", { title: "Explain the code", target: "required" });
const SPACE = command("where-space-goes", { title: "Where does the space go?", services: ["s3"] });
const RUNNING = command("running-now", { title: "What's running", target: "", services: ["sagemaker_env"] });
const ALL = [HEALTH, SLOW, CODE, SPACE, RUNNING];

describe("which commands a service gets", () => {
  it("keeps the ones that run on it, in order", () => {
    expect(commandsFor(ALL, "s3").map((each) => each.name)).toEqual(["health", "where-space-goes"]);
    expect(commandsFor(ALL, "athena")).toEqual([]);
  });

  it("knows the thing a function's, bucket's or knowledge base's page is about", () => {
    expect(pageTarget(parseRoute("#/lambda_functions/@function/orders-etl?tab=errors"))).toBe("orders-etl");
    expect(pageTarget(parseRoute("#/s3/@bucket/acme-raw"))).toBe("acme-raw");
    expect(pageTarget(parseRoute("#/lambda_functions/errors?name=orders-etl"))).toBe("");
    expect(pageTarget(parseRoute("#/s3/@function/x"))).toBe("");
  });
});

describe("a command's address", () => {
  it("names the command, its service and the thing when it takes one", () => {
    expect(commandRoute(SLOW, "lambda_functions", "orders-etl")).toBe(
      "#/agent?command=slow&service=lambda_functions&target=orders-etl",
    );
    expect(commandRoute(RUNNING, "sagemaker_env", "ignored")).toBe("#/agent?command=running-now&service=sagemaker_env");
  });

  it("is read back as the command to run, or to finish typing when it needs a thing", () => {
    const route = parseRoute(commandRoute(SLOW, "lambda_functions", "orders-etl"));
    expect(commandAsked(route.args, ALL)).toEqual({
      text: "/slow",
      scope: { service: "lambda_functions", target: "orders-etl" },
      runNow: true,
    });
    expect(commandAsked({ command: "explain-code", service: "lambda_functions" }, ALL)?.runNow).toBe(false);
    expect(commandAsked({ command: "gone" }, ALL)?.runNow).toBe(false);
    expect(commandAsked({}, ALL)).toBeNull();
  });

  it("says how it's typed where it runs", () => {
    expect(commandUsage(HEALTH, "s3")).toBe("/health [bucket]");
    expect(commandUsage(RUNNING, "")).toBe("/running-now [function]");
  });
});

describe("the / list", () => {
  it("opens only while a name is being typed", () => {
    expect(typedName("/")).toBe("");
    expect(typedName("/sl")).toBe("sl");
    expect(typedName("/slow orders")).toBeNull();
    expect(typedName("why")).toBeNull();
  });

  it("lists names starting with what's typed first, then the rest that hold it", () => {
    expect(slashMatches("/", ALL).map((each) => each.name)).toEqual(ALL.map((each) => each.name));
    expect(slashMatches("/s", ALL).map((each) => each.name)).toEqual(["slow", "where-space-goes", "running-now"]);
    expect(slashMatches("/code", ALL).map((each) => each.name)).toEqual(["explain-code"]);
    expect(slashMatches("/zzz", ALL)).toEqual([]);
  });

  it("puts the scope's service first", () => {
    expect(slashMatches("/", ALL, "s3").map((each) => each.name)).toEqual([
      "health",
      "where-space-goes",
      "slow",
      "explain-code",
      "running-now",
    ]);
  });

  it("completes a command and finds the one a box names", () => {
    expect(completed(SLOW)).toBe("/slow ");
    expect(namedCommand("/Slow orders-etl", ALL)).toBe(SLOW);
    expect(namedCommand("slow", ALL)).toBeUndefined();
    expect(isCommandText("  /health")).toBe(true);
    expect(isCommandText("health")).toBe(false);
  });
});

describe("a command asked about a thing from its page", () => {
  it("names the command, the service and the thing, and reads back the same", () => {
    const address = agentAbout("explain-code", "lambda_functions", "orders etl");
    expect(address).toBe("#/agent?command=explain-code&service=lambda_functions&target=orders+etl");
    expect(parseRoute(address).args).toMatchObject({ command: "explain-code", target: "orders etl" });
  });
});
