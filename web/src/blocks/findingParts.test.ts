import { describe, expect, it } from "vitest";
import {
  cliCommands,
  findingImpact,
  findingsLayout,
  isOverviewCommand,
  levelCounts,
  plainText,
  runnableCalls,
  shortCommand,
  warningsFirst,
} from "./findingParts";
import type { Finding } from "./types";

const RETENTION = "aws logs put-retention-policy --log-group-name /aws/lambda/etl --retention-in-days 30";

const logs: Finding = {
  level: "info",
  message: "Logs are kept forever: ...",
  headline: [{ text: "Its log group keeps logs forever" }],
  points: [
    [{ text: "24.5 GB so far, " }, { money: "$0.73/month" }, { text: " and growing." }],
    [{ text: "Keep 30 days: " }, { call: RETENTION, action: { call: RETENTION, cli: true } }, { text: "." }],
  ],
};

const failing: Finding = {
  level: "warn",
  message: "224 calls failed: ...",
  headline: [{ text: "224 of 35,130 calls failed" }],
  points: [
    [
      { call: "errors('etl')", action: { call: "errors('etl')", command: "errors" } },
      { text: " groups them; " },
      { call: "diff('etl')", action: { call: "diff('etl')", command: "diff" } },
      { text: " and " },
      { call: "errors('etl')", action: { call: "errors('etl')", command: "errors" } },
    ],
  ],
};

describe("findingParts", () => {
  it("finds the first amount of money a finding names", () => {
    expect(findingImpact(logs)).toBe("$0.73/month");
    expect(findingImpact(failing)).toBe("");
  });

  it("keeps the calls the page offers, each once, and the CLI commands apart", () => {
    expect(runnableCalls(failing, new Set(["errors"])).map((action) => action.call)).toEqual(["errors('etl')"]);
    expect(runnableCalls(logs, new Set(["errors"]))).toEqual([]);
    expect(cliCommands(logs).map((action) => action.call)).toEqual([RETENTION]);
  });

  it("shortens a CLI command to its program, service and operation", () => {
    expect(shortCommand(RETENTION)).toBe("aws logs put-retention-policy …");
    expect(shortCommand("aws s3 ls")).toBe("aws s3 ls");
    expect(plainText(logs.points[1] ?? [])).toBe("Keep 30 days: aws logs put-retention-policy ….");
  });

  it("puts warnings first and counts each level", () => {
    expect(warningsFirst([logs, failing])).toEqual([failing, logs]);
    expect(levelCounts([logs, failing, failing])).toEqual({ warn: 2, info: 1 });
  });

  it("lists an overview's findings and shows a report's as callouts", () => {
    expect(findingsLayout(false)).toBe("callouts");
    expect(findingsLayout(true)).toBe("list");
    expect(isOverviewCommand("overview", "")).toBe(true);
    expect(isOverviewCommand("functions", "functions")).toBe(true);
    expect(isOverviewCommand("function_info", "functions")).toBe(false);
  });
});
