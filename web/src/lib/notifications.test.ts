import { describe, expect, it } from "vitest";
import type { Notification } from "../api/notifications";
import {
  bellWords,
  byDay,
  countWords,
  dayOf,
  justEnded,
  lasted,
  shownAt,
  spanWords,
  standing,
  titleParts,
  unread,
} from "./notifications";

const NOW = new Date(2026, 11, 26, 15, 0);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();

function notification(id: string, more: Partial<Notification> = {}): Notification {
  return {
    id,
    source: "watch",
    service: "lambda_functions",
    tone: "bad",
    title: "orders-etl: Failing",
    more: "",
    href: "#/lambda_functions/@function/orders-etl?tab=errors",
    at: at(26, 14),
    action: "See the cause",
    thing: "function|orders-etl",
    state: "",
    ended_at: null,
    is_read: false,
    ...more,
  };
}

describe("the bell", () => {
  it("counts what wasn't looked at", () => {
    const all = [notification("a"), notification("b", { is_read: true })];
    expect(unread(all).map((each) => each.id)).toEqual(["a"]);
    expect([countWords(3), countWords(120)]).toEqual(["3", "99+"]);
    expect([bellWords(0), bellWords(2)]).toEqual(["Notifications", "Notifications, 2 not looked at"]);
  });
});

describe("the list", () => {
  it("is cut into days on the reader's calendar", () => {
    const all = [notification("a"), notification("b", { at: at(26, 0, 5) }), notification("c", { at: at(25, 23, 55) })];
    expect(byDay(all, NOW).map(({ day, items }) => [day, items.length])).toEqual([
      ["Today", 2],
      ["Yesterday", 1],
    ]);
    expect(dayOf(at(3, 9), NOW)).toBe("3 Dec");
  });

  it("says how a failure stands", () => {
    const ended = (day: number) => notification("a", { state: "recovered", ended_at: at(day, 14, 20), at: at(25, 14) });
    expect(standing(notification("a"), NOW)).toBe("");
    expect(standing(notification("a", { state: "going_on" }), NOW)).toBe("Not recovered yet");
    expect(standing(notification("a", { state: "let_go" }), NOW)).toBe("No longer watched");
    expect(standing(ended(25), NOW)).toBe("Back to normal by 14:20");
    expect(standing(ended(26), NOW)).toBe("Back to normal by today 14:20");
  });
});

describe("what the page on screen shows", () => {
  const failing = notification("failing", { state: "going_on" });
  const over = notification("over", { state: "recovered" });
  const command = notification("command", { source: "command", href: "#/s3/browse?uri=s3%3A%2F%2Facme" });

  it("is the page a notification opens", () => {
    expect(shownAt("#/s3/browse?uri=s3%3A%2F%2Facme", [failing, command])).toEqual(["command"]);
    expect(shownAt("#/", [failing, over, command])).toEqual([]);
  });

  it("is, on the wall, what the wall still says, never a failure that came and went", () => {
    expect(shownAt("#/watch", [failing, over, command])).toEqual(["failing"]);
    expect(shownAt("#/watch", [{ ...failing, is_read: true }])).toEqual([]);
  });
});

describe("a line", () => {
  it("tells what it's about from what happened to it", () => {
    expect(titleParts(notification("a"))).toEqual({ name: "orders-etl", said: "Failing" });
    const answer = notification("b", { thing: "", title: 'The agent answered "why: how?"' });
    expect(titleParts(answer)).toEqual({ name: "", said: answer.title });
  });

  it("says how long a failure lasted, or has so far", () => {
    expect(lasted(notification("a", { ended_at: at(26, 14, 12) }))).toBe("12 min");
    expect(lasted(notification("a"), NOW.getTime())).toBe("1 h");
    expect([spanWords(-3), spanWords(59.9), spanWords(3 * 86_400)]).toEqual(["0 s", "59 s", "3 days"]);
  });
});

describe("what's told in the corner", () => {
  it("is what the reader started that ended since, not what has a tray or a notice of its own", () => {
    const list = (notifications: Notification[]) => ({ notifications, under_way: [], revision: "" });
    const call = notification("call", { source: "invoke" });
    const others = [notification("copy", { source: "copy" }), notification("watched")];
    expect(justEnded(list([]), list([call, ...others]))).toEqual([call]);
    expect(justEnded(list([call]), list([call]))).toEqual([]);
    expect(justEnded(list([]), list([{ ...call, is_read: true }]))).toEqual([]);
  });
});
