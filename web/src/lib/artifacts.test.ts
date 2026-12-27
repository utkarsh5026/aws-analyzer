import { describe, expect, it } from "vitest";
import type { AgentCall, AgentTurn } from "../api/agent";
import { startWork, type Work } from "./agent";
import { artifactRequest, freshPage, isMaking, makingOf } from "./artifacts";

const turn = (number: number, pages: string[] = []) =>
  ({
    thread: "t",
    number,
    question: `Question\n${number}?`,
    pages: pages.map((id) => ({ id, title: id, size: 1 })),
  }) as unknown as AgentTurn;
const working = (question: string, ...calls: Partial<AgentCall>[]): Work => ({
  ...startWork(question),
  items: calls.map((call) => ({ kind: "call" as const, call: call as AgentCall })),
});

describe("artifactRequest", () => {
  it("names the answer only when it isn't the last one", () => {
    const turns = [turn(1), turn(2)];
    expect(artifactRequest("report", turns[1] as AgentTurn, turns)).toBe("/artifact report");
    expect(artifactRequest("summary", turns[0] as AgentTurn, turns)).toBe(
      '/artifact summary of your answer to "Question 1?"',
    );
  });
});

describe("isMaking", () => {
  it("is so once a page was asked for, or one was sent", () => {
    expect(isMaking(working("/artifact report"))).toBe(true);
    expect(isMaking(working("/artifacts"))).toBe(false);
    expect(isMaking(working("Which Lambda failed?", { name: "function_health", state: "ok" }))).toBe(false);
    expect(isMaking(working("Show me", { name: "show_page", state: "ok" }))).toBe(true);
  });
});

describe("makingOf", () => {
  it("says what was done and what's being done, never a step it can't see", () => {
    const read = { name: "function_details", words: "reading orders-etl", state: "run" as const };
    expect(makingOf(working("/artifact walkthrough"))).toEqual({
      title: "Making your walkthrough",
      done: [],
      now: "Choosing how to tell it, and writing the page",
    });
    expect(makingOf(working("/artifact", read)).now).toBe("Reading orders-etl");
    const sent = makingOf(working("/artifact", { ...read, state: "ok" }, { name: "show_page", state: "ok" }));
    expect(sent.title).toBe("Making your page");
    expect(sent.done).toEqual(["Reading orders-etl", "Drew the page"]);
    expect(sent.now).toBe("Checking it against what was read");
  });
});

describe("freshPage", () => {
  it("is the newest answer's last page, only when it came while the conversation was open", () => {
    const turns = [turn(1, ["a"]), turn(2, ["b", "c"])];
    expect(freshPage(turns, new Set(["t:2"]))?.id).toBe("c");
    expect(freshPage(turns, new Set(["t:1"]))).toBeNull();
    expect(freshPage([turn(1)], new Set(["t:1"]))).toBeNull();
    expect(freshPage([], new Set())).toBeNull();
  });
});
