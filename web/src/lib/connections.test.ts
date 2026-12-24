import { describe, expect, it } from "vitest";
import type { ConnectionNode, ConnectionWire } from "../api/connections";
import {
  chunkOf,
  curveBetween,
  followFile,
  openingAddress,
  pathThrough,
  regionViews,
  roleWords,
  wireBetween,
  withNews,
} from "./connections";

function node(key: string, more: Partial<ConnectionNode> = {}): ConnectionNode {
  const plain = { lane: "store", icon: "", name: key, kind: "", says: "", note: "", tone: "" as const, gone: "" };
  return { key, ...plain, facts: [], opens: [], users: [], ...more };
}

function wire(start: string, end: string, is_inside = false): ConnectionWire {
  return { start, end, tone: "", is_inside };
}

const WIRES = [
  wire("source:a", "cut:a"),
  wire("cut:a", "cuts", true),
  wire("cuts", "model"),
  wire("cuts", "field:text"),
  wire("field:text", "store", true),
  wire("model", "field:vector"),
  wire("field:vector", "store", true),
  wire("store", "agent:1"),
];

describe("what lights up with a thing", () => {
  it("is what feeds it and what it feeds, not the fields beside it", () => {
    const lit = pathThrough("field:vector", WIRES);
    expect([...lit].sort()).toEqual(
      ["agent:1", "cut:a", "cuts", "field:vector", "index", "model", "source:a", "store"].sort(),
    );
  });
  it("is the whole way for a bucket, and the same for the index as for its database", () => {
    expect(pathThrough("source:a", WIRES).size).toBe(9);
    expect(pathThrough("index", WIRES)).toEqual(pathThrough("store", WIRES));
  });
  it("ends when two things feed each other", () => {
    expect(pathThrough("a", [wire("a", "b"), wire("b", "a")])).toEqual(new Set(["a", "b"]));
  });
});

describe("what a thing opens", () => {
  const opening = (kind: string, target: string, options: Record<string, string> = {}) =>
    openingAddress({ label: "", kind, target, options }, "support-docs");
  it("is a page here, or the console", () => {
    expect(opening("bucket", "s3://docs/a/")).toContain("#/s3/browse?uri=s3");
    expect(opening("bucket_page", "docs")).toBe("#/s3/@bucket/docs");
    expect(opening("queue", "uploads")).toBe("#/messaging/queue_info?name=uploads&run=1");
    expect(opening("documents", "kb-support", { index: "main" })).toBe(
      "#/opensearch/@store/kb-support?tab=documents&index=main",
    );
    expect(opening("function", "etl", { tab: "errors", region: "eu-west-1" })).toContain("/@function/etl?");
    expect(opening("tab", "files")).toBe("#/bedrock_kb/@kb/support-docs?tab=files");
    expect(opening("console", "https://console")).toBe("https://console");
  });
});

describe("the checks' news", () => {
  it("names the database, in its links too, and adds to its facts", () => {
    const store = node("store", { opens: [{ label: "Open", kind: "store", target: "id1", options: {} }] });
    const news = { key: "store", name: "kb-support", note: "", tone: "" as const, facts: [] };
    const checks = { news: [news], role: [], role_note: "", problems: [], notes: [] };
    const [told] = withNews([store], checks);
    expect(told?.name).toBe("kb-support");
    expect(told?.opens[0]?.target).toBe("kb-support");
    expect(withNews([store], null)).toEqual([store]);
  });
  it("puts the role in a few words", () => {
    const check = (decision: "allowed" | "denied" | "unknown") => {
      return { words: "", decision, action: "", resource: "", node: "", why: "" };
    };
    expect(roleWords([check("allowed"), check("denied")])).toBe("1 of the 2 things it needs isn't allowed");
    expect(roleWords([check("allowed"), check("unknown")])).toContain("the rest not known");
  });
});

describe("the wires", () => {
  const left = { left: 0, right: 100, top: 0, bottom: 40 };
  const right = { left: 150, right: 250, top: 20, bottom: 60 };
  const below = { left: 0, right: 100, top: 80, bottom: 120 };
  it("curve across, go straight down in one column, or round its side", () => {
    expect(curveBetween(left, right)).toEqual({ startX: 100, startY: 20, endX: 150, endY: 40 });
    expect(curveBetween(left, below)).toBeNull();
    expect(wireBetween(left, below, false)).toBe("M50 40V80");
    expect(wireBetween(left, below, true)).toBe("M100 20C118 20 118 100 100 100");
  });
});

describe("the region's views", () => {
  it("offers only the ones that hold something", () => {
    const nodes = [node("kb:1", { lane: "kb" }), node("store:1", { users: ["one"] }), node("store:2")];
    expect(regionViews(nodes, []).map((view) => view.key)).toEqual(["unused"]);
  });
});

describe("a file followed into the index", () => {
  it("keeps the chunk in the address, counted from 1", () => {
    expect(followFile("docs", "a.pdf")).toBe("#/bedrock_kb/@kb/docs?tab=files&file=a.pdf&follow=1");
    expect(followFile("docs", "a.pdf", 2)).toContain("chunk=3");
    expect(chunkOf({ chunk: "3" }, 5)).toBe(2);
    expect(chunkOf({ chunk: "9" }, 5)).toBe(0);
    expect(chunkOf({}, 5)).toBe(0);
  });
});
