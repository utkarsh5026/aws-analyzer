import { describe, expect, it } from "vitest";
import type { Notification, UnderWay } from "../api/notifications";
import { agentLook, briefing, newsOf } from "./briefing";
import { FIRST, type NimAsk } from "./nimAnswers";

const MINUTE = 60_000;
const NOON = new Date(2026, 11, 26, 12, 0).getTime();

function news(id: string, more: Partial<Notification> = {}): Notification {
  return {
    id,
    source: "invoke",
    service: "lambda_functions",
    tone: "ok",
    title: `${id}: It worked in 1.2 s`,
    more: "",
    href: "#/x",
    at: new Date(NOON).toISOString(),
    action: "See its run",
    thing: `function|${id}`,
    state: "",
    ended_at: null,
    is_read: false,
    ...more,
  };
}

const failed = news("order-pipeline", {
  tone: "bad",
  more: "States.TaskFailed",
  thing: "state machine|order-pipeline",
});
const ongoing = news("orders-dlq", { tone: "bad", state: "going_on", is_read: true, source: "watch" });
const cameBack = news("etl", {
  tone: "bad",
  state: "recovered",
  ended_at: new Date(NOON + 12 * MINUTE).toISOString(),
});
const going: UnderWay = { ...news("slow"), title: "Call to slow", can_drop: false };

function told(notifications: Notification[], under_way: UnderWay[] = []) {
  return briefing({ notifications, under_way, revision: "" });
}

function answerTo(asks: NimAsk[], question: string): string[] {
  const ask = asks.find((each) => each.question === question);
  if (!ask || !("answer" in ask)) return [];
  return [ask.answer.headline, ...ask.answer.points].map((parts) =>
    parts.map((part) => ("text" in part ? part.text : "")).join(""),
  );
}

describe("what the list asks of you", () => {
  it("is what failed and wasn't looked at, or still fails even when it was", () => {
    const { needs, finished, recovered } = newsOf([failed, ongoing, cameBack, news("a"), { ...failed, is_read: true }]);
    expect(needs).toEqual([failed, ongoing]);
    expect([finished.length, recovered.length]).toEqual([1, 1]);
  });
});

describe("what Nim says", () => {
  it("starts with what needs you, then the good news", () => {
    const said = told([failed, news("a"), news("b"), cameBack], [going]);
    expect([said.mood, said.tone, said.headline, said.start]).toEqual([
      "flopped",
      "bad",
      "One thing needs you.",
      failed,
    ]);
    expect(said.detail).toBe(
      "It's order-pipeline: It worked in 1.2 s. The rest is good news: 2 things finished fine, 1 thing came back without you and 1 thing is still going.",
    );
    expect(told([failed, ongoing]).headline).toBe("2 things need you.");
  });

  it("cheers when everything went well", () => {
    const said = told([news("a")]);
    expect([said.mood, said.headline, said.detail]).toEqual([
      "cheering",
      "It's done, and it went well.",
      "a: It worked in 1.2 s.",
    ]);
    expect(told([news("a"), news("b")], [going]).detail).toBe("1 thing is still going.");
  });

  it("doesn't cheer for a failure that came back", () => {
    const said = told([cameBack]);
    expect([said.mood, said.headline]).toEqual(["", "One thing broke and came back."]);
  });

  it("watches what's under way, naps when nothing is new, and says what it's for when nothing ever was", () => {
    expect(told([], [going]).headline).toBe("I'm keeping an eye on 1 thing for you.");
    expect(told([], [going]).mood).toBe("working");
    expect(told([{ ...news("a"), is_read: true }]).mood).toBe("napping");
    expect(told([]).headline).toBe("Nothing to tell you yet.");
  });
});

describe("what Nim can be asked", () => {
  it("is only what the list answers", () => {
    expect(told([]).asks).toEqual([]);
    expect(told([failed, news("a"), cameBack]).asks.map((ask) => ask.question)).toEqual([
      FIRST,
      "What finished?",
      "What came back by itself?",
    ]);
  });

  it("says where to start, why, and what's next", () => {
    expect(answerTo(told([failed, ongoing]).asks, FIRST)).toEqual([
      "Look at order-pipeline: It worked in 1.2 s.",
      "States.TaskFailed",
      "The agent can look into it for you: ask it on its line below.",
      "Then orders-dlq: It worked in 1.2 s.",
    ]);
    expect(answerTo(told([cameBack]).asks, "What came back by itself?")[1]).toBe(
      "etl: It worked in 1.2 s, for 12 min.",
    );
  });

  it("lists a few and counts the rest", () => {
    const many = Array.from({ length: 7 }, (_, index) => news(`f${index}`));
    expect(answerTo(told(many).asks, "What finished?").at(-1)).toBe("And 3 more, below.");
  });
});

describe("the agent", () => {
  it("looks into a failure of a thing it has a command for", () => {
    expect(agentLook(failed)).toBe("#/agent?command=failed-runs&service=stepfunctions&target=order-pipeline");
    expect(agentLook(news("a"))).toBeNull();
    expect(agentLook({ ...failed, thing: "" })).toBeNull();
    expect(agentLook({ ...failed, thing: "table|orders" })).toBeNull();
  });
});
