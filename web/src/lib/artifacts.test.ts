import { describe, expect, it } from "vitest";
import type { AgentCall, AgentPageInfo, AgentTurn } from "../api/agent";
import { startWork, type Work } from "./agent";
import {
  artifactRequest,
  changePlaceholder,
  freshPage,
  isChanging,
  isMaking,
  kindsFor,
  makingOf,
  pickedPart,
  versionsOf,
  versionWords,
} from "./artifacts";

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

describe("kindsFor", () => {
  const kinds = (...names: string[]) =>
    kindsFor({ ...turn(1), calls: names.map((name) => ({ name })) } as unknown as AgentTurn).map(({ kind }) => kind);

  it("offers the code and the costs only when the answer is about something with them", () => {
    expect(kinds("find_tables")).toEqual(["report", "walkthrough", "summary"]);
    expect(kinds("find_tables", "function_errors")).toEqual(["report", "walkthrough", "code", "cost", "summary"]);
    expect(kinds("table_details")).toEqual(["report", "walkthrough", "cost", "summary"]);
    expect(kinds("read_notebook_file")).toContain("code");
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

const version = (number: number, more: Partial<AgentPageInfo> = {}): AgentPageInfo => ({
  id: `p${number}`,
  title: "Why",
  size: 1,
  series: "p1",
  version: number,
  what: "",
  changed: 0,
  style: "",
  styled: 0,
  parts: ["One", "Two"],
  ...more,
});

describe("changing a page", () => {
  it("is known from the question, or from the call in a chat", () => {
    expect(isChanging(working("Change “Two” in “Why”: shorter"))).toBe(true);
    expect(isMaking(working("Change “Why”: shorter"))).toBe(true);
    expect(isChanging(working("Make it shorter", { name: "change_page", state: "run" }))).toBe(true);
    expect(isChanging(working("/artifact report"))).toBe(false);
    expect(makingOf(working("Change “Why”: shorter")).now).toBe("Working out the change");
  });

  it("takes only the number of one of the page's parts from the page", () => {
    expect(pickedPart({ kind: "aa-change", piece: 2 }, version(1))).toBe(2);
    for (const bad of [null, "2", { piece: 2 }, { kind: "aa-change" }, { kind: "aa-change", piece: "2" }]) {
      expect(pickedPart(bad, version(1))).toBeNull();
    }
    for (const piece of [0, 3, 1.5, Number.NaN]) {
      expect(pickedPart({ kind: "aa-change", piece }, version(1))).toBeNull();
    }
  });

  it("says what it's about, and the version when it's an old one", () => {
    expect(changePlaceholder(version(1), 2, 1)).toBe("What should change in “Two”?");
    expect(changePlaceholder(version(1), 0, 3)).toBe("What should change in this page, from version 1?");
  });
});

describe("versions", () => {
  it("are one page's, the newest first, each saying what it changed", () => {
    const turns = [
      { pages: [version(1), version(1, { id: "x", series: "x" })] },
      { pages: [version(2, { what: "Shorter" })] },
      { pages: [version(3)] },
    ] as unknown as AgentTurn[];
    const versions = versionsOf(turns, version(1));
    expect(versions.map((page) => page.id)).toEqual(["p3", "p2", "p1"]);
    expect(versions.map(versionWords)).toEqual(["Changed", "Shorter", "As first made"]);
  });
});
