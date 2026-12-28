import { describe, expect, it } from "vitest";
import type { Notification } from "../api/notifications";
import {
  type CornerNews,
  newsOfCommand,
  newsOfStarted,
  newsOfWatched,
  newsThatMatters,
  reactionTo,
} from "./cornerNews";

const NOTIFICATION: Notification = {
  id: "invoke|1",
  source: "invoke",
  service: "lambda_functions",
  tone: "ok",
  title: "orders-etl: It worked",
  more: "",
  href: "#/",
  at: "2026-12-28T10:00:00Z",
  action: "See its run",
  thing: "",
  state: "",
  ended_at: null,
  is_read: false,
};

const started = (change: Partial<Notification>) => newsOfStarted({ ...NOTIFICATION, ...change });
const watched = (what: "started" | "recovered" | "told" | "", tone: "bad" | "ok", more = "") =>
  newsOfWatched({ id: "function|orders-etl", what, tone, title: "orders-etl", more });

describe("reactionTo", () => {
  it("greets each kind of good news in its own small way", () => {
    expect(reactionTo(newsOfCommand({ id: 1, state: "ready" }))).toEqual({ mood: "", gesture: "blink" });
    expect(reactionTo(started({}))).toEqual({ mood: "", gesture: "wave" });
    expect(reactionTo(started({ source: "chat" }))).toEqual({ mood: "", gesture: "peer" });
    expect(reactionTo(watched("told", "ok"))).toEqual({ mood: "", gesture: "hop" });
    expect(reactionTo(watched("recovered", "ok")).mood).toBe("relieved");
  });

  it("holds up its question when the agent waits for a choice, which isn't a failure", () => {
    expect(reactionTo(started({ source: "agent", tone: "bad", action: "Choose" })).mood).toBe("asking");
    expect(reactionTo(started({ source: "agent", tone: "bad", action: "See why" })).mood).toBe("worried");
  });

  it("reads what kind of failure it is from its words", () => {
    expect(reactionTo(watched("started", "bad", "AccessDeniedException: not authorized")).mood).toBe("locked");
    expect(reactionTo(watched("", "bad", "Failed to fetch")).mood).toBe("offline");
    expect(reactionTo(started({ tone: "bad", more: "NoSuchKey" })).mood).toBe("puzzled");
  });

  it("doesn't take a thing's name for what went wrong", () => {
    expect(reactionTo(started({ tone: "bad", title: "permission-sync: KeyError: 'id'" })).mood).toBe("worried");
  });

  it("never storms: any other failure gets the warning sign", () => {
    for (const more of ["KeyError: 'customer_id'", "Task timed out after 15.00 seconds", ""]) {
      expect(reactionTo(started({ tone: "bad", more })).mood).toBe("worried");
    }
    expect(reactionTo(newsOfCommand({ id: 2, state: "failed" })).mood).toBe("worried");
  });
});

describe("newsThatMatters", () => {
  const ready = newsOfCommand({ id: 1, state: "ready" });
  const back = watched("recovered", "ok");
  const broken = watched("started", "bad");

  it("is what went wrong, then what came back, then the first", () => {
    const matters = (...showing: CornerNews[]) => newsThatMatters(showing);
    expect(matters(ready, back, broken)).toBe(broken);
    expect(matters(ready, back)).toBe(back);
    expect(matters(started({}), ready)?.happening).toBe("ended");
    expect(matters()).toBeUndefined();
  });
});
