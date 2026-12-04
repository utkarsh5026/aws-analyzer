import { describe, expect, it } from "vitest";
import type { ReachPath } from "../api/vpc";
import { answerLabel, connectPage, matchingSources, opensFirst, pathsInOrder, pathTitle } from "./vpc";

const path = (verdict: ReachPath["verdict"], subnet_name: string): ReachPath => ({
  subnet_id: `subnet-${subnet_name}`,
  subnet_name,
  zone: "us-east-1a",
  verdict,
  via: "route",
  steps: [],
});

describe("Can it connect?", () => {
  it("is an address that runs it", () => {
    expect(connectPage("lambda:orders-etl", "s3")).toBe("#/vpc/connect?source=lambda%3Aorders-etl&to=s3&run=1");
    expect(connectPage("", "internet", false)).toBe("#/vpc/connect?to=internet");
  });

  it("says the answer in words", () => {
    expect(answerLabel("partly")).toBe("Partly");
    expect(answerLabel("no")).toBe("It can't connect");
  });

  it("shows the blocked paths first and open", () => {
    const open = path("ok", "private-a");
    const stopped = path("blocked", "private-b");
    const paths = [open, stopped, path("unknown", "data-a")];
    expect(pathsInOrder(paths).map((p) => p.subnet_name)).toEqual(["private-b", "data-a", "private-a"]);
    expect(opensFirst(open, 3)).toBe(false);
    expect(opensFirst(open, 1)).toBe(true);
    expect(pathTitle(stopped)).toBe("private-b · us-east-1a");
  });

  it("matches the choices by what's typed", () => {
    const sources = [
      { kind: "function", name: "orders-etl", ref: "lambda:orders-etl" },
      { kind: "notebook", name: "research", ref: "notebook:research" },
    ];
    expect(matchingSources(sources, "ORDERS").map((s) => s.name)).toEqual(["orders-etl"]);
    expect(matchingSources(sources, "")).toHaveLength(2);
  });
});
