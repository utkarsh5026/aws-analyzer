import { describe, expect, it } from "vitest";
import type { NotificationList, UnderWay } from "../api/notifications";
import { followId, idsFromText, isSamePage, leftBehind, promiseWords, withLetGo } from "./follows";

const RUN: UnderWay = {
  id: "glue_run|etl|jr_1",
  source: "glue_run",
  service: "glue",
  title: "etl: Glue run",
  href: "#/glue/@job_run/jr_1?job=etl",
  at: "2026-10-14T09:00:00Z",
  can_drop: true,
};
const ANSWER: UnderWay = { ...RUN, id: "agent|a", source: "agent" };

function going(...under_way: UnderWay[]): NotificationList {
  return { notifications: [], under_way, revision: "1" };
}

describe("what's followed", () => {
  it("is named the way the server names its notification", () => {
    expect(followId({ kind: "glue_run", parts: ["etl", "jr_1"] })).toBe("glue_run|etl|jr_1");
  });

  it("remembers what was let go, the newest fifty", () => {
    const many = Array.from({ length: 50 }, (_, index) => `id-${index}`);
    expect(withLetGo(many, "new", true)).toHaveLength(50);
    expect(withLetGo(many, "new", true).at(-1)).toBe("new");
    expect(withLetGo(["a", "b"], "a", true)).toEqual(["b", "a"]);
    expect(withLetGo(["a", "b"], "a", false)).toEqual(["b"]);
  });

  it("reads what the browser kept, whatever it holds", () => {
    expect(idsFromText('["a", 3, "b"]')).toEqual(["a", "b"]);
    for (const broken of [null, "", "{", '{"a": 1}']) expect(idsFromText(broken)).toEqual([]);
  });
});

describe("moving on while something runs", () => {
  const leaving = { ids: [RUN.id, ANSWER.id], from: "#/glue/@job_run/jr_1?job=etl", to: "#/s3/browse", followed: [] };

  it("promises what's left, and not an answer, which its own page tells", () => {
    expect(leftBehind(going(RUN, ANSWER), leaving)).toEqual([RUN]);
  });

  it("promises nothing for another tab of the page, its own page, one followed there, or one that ended", () => {
    expect(isSamePage("#/glue/@job/etl?tab=runs", "#/glue/@job/etl")).toBe(true);
    expect(leftBehind(going(RUN), { ...leaving, to: `${leaving.from}&tab=log` })).toEqual([]);
    expect(leftBehind(going(RUN), { ...leaving, from: "#/glue/@job/etl", to: RUN.href })).toEqual([]);
    expect(leftBehind(going(RUN), { ...leaving, followed: [RUN.id] })).toEqual([]);
    expect(leftBehind(going(), leaving)).toEqual([]);
    expect(leftBehind(null, leaving)).toEqual([]);
  });

  it("says it of one thing by name, and of several by how many", () => {
    expect(promiseWords([RUN])).toEqual({ title: "I'll tell you when it's done", more: "etl: Glue run" });
    expect(promiseWords([RUN, RUN, RUN]).title).toBe("I'll tell you as each of the 3 ends");
  });
});
