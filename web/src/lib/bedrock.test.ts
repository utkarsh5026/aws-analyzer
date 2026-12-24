import { describe, expect, it } from "vitest";
import { BEDROCK_TABS, homeOf, movedTo, ownServices, TEST_GROUPS, tabOfCommand } from "./bedrock";
import { parseRoute } from "./route";
import { serviceOf } from "./tabs";

const moved = (hash: string) => movedTo(parseRoute(hash));

describe("Bedrock as one service", () => {
  it("shows Bedrock chat under Bedrock, and every other service as itself", () => {
    expect(homeOf("bedrock_chat")).toBe("bedrock_kb");
    expect(homeOf("s3")).toBe("s3");
    expect(ownServices([{ key: "bedrock_kb" }, { key: "bedrock_chat" }, { key: "s3" }])).toEqual([
      { key: "bedrock_kb" },
      { key: "s3" },
    ]);
  });

  it("groups its test runs' tabs with its other tabs", () => {
    expect(serviceOf("#/bedrock_chat/ask_all")).toBe(serviceOf("#/bedrock_kb/chat"));
  });

  it("opens the page that took an old address's place, with what it asked for", () => {
    expect(moved("#/bedrock_chat")).toBe("#/bedrock_kb/chat");
    expect(moved("#/bedrock_chat/chat?kb=docs&question=Why%3F")).toBe("#/bedrock_kb/chat?kb=docs&question=Why%3F");
    expect(moved("#/bedrock_chat/kbs?match=support")).toBe("#/bedrock_kb/kbs");
    expect(moved("#/bedrock_chat/models?match=claude")).toBe("#/bedrock_kb/models?q=claude");
  });

  it("leaves a test run's address, and every other service's", () => {
    expect(moved("#/bedrock_chat/ask_all?run=1")).toBeNull();
    expect(moved("#/bedrock_kb/kbs")).toBeNull();
    expect(moved("#/s3/ls")).toBeNull();
  });

  it("shows each command under one of its tabs", () => {
    const tabs = BEDROCK_TABS.map((tab) => tab.key);
    for (const line of TEST_GROUPS.flatMap((group) => group.lines)) expect(tabOfCommand(line.command)).toBe("test");
    expect(tabOfCommand("inference_profiles")).toBe("models");
    expect(tabs).toEqual(["kbs", "connections", "chat", "test", "models"]);
  });
});
