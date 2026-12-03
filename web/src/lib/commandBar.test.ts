import { describe, expect, it } from "vitest";
import type { Command, Parameter } from "../api/types";
import { matchingCommands, optionsLabel, splitParameters } from "./commandBar";

function parameter(name: string, extra: Partial<Parameter> = {}): Parameter {
  return { name, default: "None", required: false, kind: "text", positional: false, ...extra };
}

function command(name: string, title: string, parameters: Parameter[] = []): Command {
  return {
    name,
    title,
    signature: "()",
    about: `About ${name}`,
    doc: "",
    group: "g",
    parameters,
    runs_on_open: false,
    filter: "",
  };
}

const errors = command("errors", "Errors by cause", [
  parameter("name", { required: true, default: "", positional: true }),
  parameter("since", { default: "'24h'" }),
  parameter("region"),
  parameter("limit", { default: "10000" }),
]);

describe("splitParameters", () => {
  it("leaves out the parameter a list's filter box stands in for", () => {
    const kbs = { ...command("kbs", "Knowledge bases", [parameter("match", { positional: true })]), filter: "match" };
    expect(splitParameters(kbs)).toEqual({ inBar: [], options: [] });
  });

  it("puts what the call is about in the bar and folds the options", () => {
    const { inBar, options } = splitParameters(errors);
    expect(inBar.map((each) => each.name)).toEqual(["name"]);
    expect(options.map((each) => each.name)).toEqual(["since", "region", "limit"]);
  });

  it("keeps a positional parameter with a default in the bar", () => {
    const ls = command("ls", "What's in a folder", [parameter("uri", { default: "''", positional: true })]);
    expect(splitParameters(ls).inBar.map((each) => each.name)).toEqual(["uri"]);
  });

  it("folds the main parameters past the bar's room", () => {
    const many = ["a", "b", "c", "d"].map((name) => parameter(name, { positional: true }));
    const { inBar, options } = splitParameters(command("x", "X", many));
    expect(inBar).toHaveLength(3);
    expect(options.map((each) => each.name)).toEqual(["d"]);
  });
});

describe("optionsLabel", () => {
  const { options } = splitParameters(errors);

  it("counts the options when none is set", () => {
    expect(optionsLabel(options, {})).toBe("3 options");
    expect(optionsLabel(options.slice(0, 1), {})).toBe("1 option");
  });

  it("names the options that are set, as the call writes them", () => {
    expect(optionsLabel(options, { since: "7d" })).toBe("since='7d' +2");
    expect(optionsLabel(options, { since: "7d", region: "eu-west-1", limit: "5" })).toBe(
      "since='7d', region='eu-west-1' +1",
    );
  });
});

describe("matchingCommands", () => {
  const all = [errors, command("logs", "Read the logs"), command("code", "The package")];

  it("lists every command when nothing is typed", () => {
    expect(matchingCommands(all, "  ")).toEqual(all);
  });

  it("finds a command by its title, its name or its description", () => {
    expect(matchingCommands(all, "read LOGS").map((each) => each.name)).toEqual(["logs"]);
    expect(matchingCommands(all, "errors").map((each) => each.name)).toEqual(["errors"]);
    expect(matchingCommands(all, "about code").map((each) => each.name)).toEqual(["code"]);
  });

  it("lists the commands whose title or name holds the words before those whose description does", () => {
    const described = { ...command("runs", "Runs as a table"), about: "Read from the logs" };
    expect(matchingCommands([described, ...all], "read logs").map((each) => each.name)).toEqual(["logs", "runs"]);
  });
});
