import { describe, expect, it } from "vitest";
import type { AgentDay, SessionLine } from "../api/agent";
import {
  aboutThing,
  dayWords,
  groupSessions,
  readLimit,
  runningWords,
  sessionAbout,
  sessionAddress,
  sessionIdOf,
  sessionsBadge,
  underTitle,
} from "./agentSessions";
import { parseRoute } from "./route";

function session(id: string, fields: Partial<SessionLine> = {}): SessionLine {
  const plain = { title: id, about: "", state: "done" as const, more: "", questions: 1, ahead: 0, job: "", seconds: 1 };
  return { id, ...plain, cost: 0.1, helpers: 0, updated: "2026-12-26T10:00:00Z", ...fields };
}

describe("a session's address", () => {
  it("opens it, and #/agent starts a new one", () => {
    expect(sessionAddress("a-B_9")).toBe("#/agent/a-B_9");
    expect(sessionIdOf(parseRoute("#/agent/a-B_9"))).toBe("a-B_9");
    expect(sessionIdOf(parseRoute("#/agent?command=slow&service=s3"))).toBe("");
    expect(sessionIdOf(parseRoute("#/s3/browse"))).toBe("");
  });
});

describe("the list", () => {
  it("puts what needs you first, then what works before what waits, the next in line first", () => {
    const listed = [
      session("answered"),
      session("last", { state: "queued", ahead: 1 }),
      session("next", { state: "queued" }),
      session("busy", { state: "working" }),
      session("asks", { state: "needs_you" }),
      session("broke", { state: "failed" }),
    ];
    const groups = groupSessions(listed).map((group) => [group.key, group.sessions.map((each) => each.id)]);
    expect(groups).toEqual([
      ["needs_you", ["asks"]],
      ["working", ["busy", "next", "last"]],
      ["ended", ["answered", "broke"]],
    ]);
    expect(groupSessions([])).toEqual([]);
  });

  it("says what each is doing", () => {
    expect(underTitle(session("a", { state: "working" }))).toBe("Working out how to answer");
    expect(underTitle(session("a", { state: "working", more: "Reading logs" }))).toBe("Reading logs");
    expect(underTitle(session("a", { state: "queued", ahead: 2 }))).toBe("Waiting its turn, after 2 others");
    expect(underTitle(session("a", { state: "queued" }))).toContain("Next in line");
  });

  it("finds the newest session about a thing", () => {
    const about = aboutThing("lambda_functions", "orders-etl");
    expect(sessionAbout([session("new", { about }), session("old", { about })], about)).toBe("new");
    expect(sessionAbout([session("other")], about)).toBe("");
  });
});

describe("the bar", () => {
  it("says who needs you before who works, and opens the only one", () => {
    const working = session("w", { state: "working" });
    const asks = session("n", { state: "needs_you" });
    expect(sessionsBadge([session("done")])).toBeNull();
    expect(sessionsBadge([working, session("q", { state: "queued" })])).toEqual({
      text: "2 working",
      tone: "working",
      target: "#/agent",
    });
    expect(sessionsBadge([working, asks])).toEqual({ text: "1 needs you", tone: "warn", target: "#/agent/n" });
    expect(sessionsBadge([asks, asks])?.text).toBe("2 need you");
  });
});

describe("the day's money", () => {
  const day: AgentDay = { usd: 0.42, usd_limit: 10, unpriced_tokens: 0, tokens_limit: 5_000_000, at_once: 3 };

  it("says what was spent of the limit", () => {
    expect(dayWords(day)).toBe("$0.42 of $10 today");
    expect(dayWords({ ...day, unpriced_tokens: 12_000 })).toContain("12,000 tokens with no known price");
  });

  it("reads a limit as typed", () => {
    expect(readLimit(" $1,250.50 ")).toBe(1250.5);
    for (const text of ["", "0", "-3", "ten", "Infinity"]) expect(readLimit(text)).toBeNull();
  });
});

describe("what's running", () => {
  const task = { key: "a", title: "", doing: "", services: [] };

  it("is counted by kind, leaving out what there's none of", () => {
    const helper = { ...task, isHelper: true };
    expect(runningWords([helper, helper, { ...task, isHelper: false }], 1)).toBe("2 helpers, 1 step, 1 other session");
    expect(runningWords([], 2)).toBe("2 other sessions");
  });

  it("names a session's helpers before what it's doing", () => {
    expect(underTitle(session("a", { state: "working", more: "Reading logs", helpers: 2 }))).toBe(
      "2 helpers · Reading logs",
    );
  });
});
