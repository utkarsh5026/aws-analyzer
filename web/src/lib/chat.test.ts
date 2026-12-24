import { describe, expect, it } from "vitest";
import type { ChatTurn } from "../api/chat";
import {
  chatsFromText,
  citedNumbers,
  isInS3,
  isSendKey,
  type KeptChat,
  kbNamed,
  NO_PLACE,
  placeFromText,
  sourceName,
  startingKb,
  startingModel,
  turnFacts,
  turnParts,
  whereOpened,
  withChat,
  withoutChat,
  withTurn,
} from "./chat";

const kbs = [
  { id: "A", name: "old", status: "FAILED", description: "" },
  { id: "B", name: "docs", status: "ACTIVE", description: "" },
];
const models = [
  { id: "m1", foundation: "m1", name: "One", provider: "x", via: "on-demand" },
  { id: "us.m2", foundation: "m2", name: "Two", provider: "x", via: "inference profile" },
];

function turn(more: Partial<ChatTurn>): ChatTurn {
  return {
    number: 1,
    question: "q",
    retrieve_only: false,
    kb: { id: "B", name: "docs" },
    model: "Claude Haiku 4.5",
    grounded: 0.815,
    cited: 1,
    sources: 3,
    cost: "<$0.01",
    seconds: 2.29,
    streamed: true,
    text: "",
    marked: "",
    settings: {},
    files: [],
    report: { box_class: "", badge: "", rules: [], blocks: [] },
    ...more,
  };
}

describe("placeFromText", () => {
  it("reads a kept place and forgives anything else", () => {
    expect(placeFromText('{"chat":"c","kb":"B","model":"m1"}')).toEqual({
      chat: "c",
      kb: "B",
      model: "m1",
      files: [],
    });
    expect(placeFromText('{"files":["s3://b/a.pdf",3]}').files).toEqual(["s3://b/a.pdf"]);
    expect(placeFromText('{"chat":3}')).toEqual(NO_PLACE);
    expect(placeFromText("not json")).toEqual(NO_PLACE);
    expect(placeFromText(null)).toEqual(NO_PLACE);
  });
});

describe("startingKb", () => {
  it("keeps the one kept, else the first active one", () => {
    expect(startingKb(kbs, "A")).toBe("A");
    expect(startingKb(kbs, "gone")).toBe("B");
    expect(startingKb(kbs, "B", kbs.find((kb) => kb.id === "A")?.name)).toBe("A");
    expect(startingKb(kbs, "A", "gone")).toBe("A");
    expect(startingKb([], "")).toBe("");
  });
});

describe("startingModel", () => {
  it("keeps the one kept, else the default, else the first", () => {
    expect(startingModel(models, "us.m2", "m1")).toBe("us.m2");
    expect(startingModel(models, "gone", "m2")).toBe("us.m2");
    expect(startingModel(models, "", "us.m2")).toBe("us.m2");
    expect(startingModel(models, "", "missing")).toBe("m1");
    expect(startingModel([], "", "fallback")).toBe("fallback");
  });
});

describe("turnFacts", () => {
  it("says an answer's model, grounding, sources, cost and time", () => {
    expect(turnFacts(turn({}))).toEqual(["Claude Haiku 4.5", "82% grounded", "1 source cited", "≈ <$0.01", "2.3s"]);
  });
  it("names the only files it looked in", () => {
    expect(turnFacts(turn({ files: ["s3://b/x/a.pdf"] }))[1]).toBe("only a.pdf");
    expect(turnFacts(turn({ retrieve_only: true, files: ["s3://b/a.pdf", "s3://b/b.pdf"] }))[2]).toBe("only 2 files");
  });
  it("says a search's passages", () => {
    expect(turnFacts(turn({ retrieve_only: true, grounded: null }))).toEqual([
      "docs",
      "search only",
      "3 passages",
      "2.3s",
    ]);
  });
});

describe("isSendKey", () => {
  it("sends on Enter only", () => {
    expect(isSendKey({ key: "Enter", shiftKey: false, isComposing: false })).toBe(true);
    expect(isSendKey({ key: "Enter", shiftKey: true, isComposing: false })).toBe(false);
    expect(isSendKey({ key: "Enter", shiftKey: false, isComposing: true })).toBe(false);
    expect(isSendKey({ key: "a", shiftKey: false, isComposing: false })).toBe(false);
  });
});

const NOON = Date.parse("2026-12-22T12:00:00Z");

function chat(id: string, at = "2026-12-22T11:00:00Z"): KeptChat {
  return { id, title: `about ${id}`, kb: "B", kbName: "docs", model: "m1", questions: 1, at };
}

describe("earlier conversations", () => {
  it("reads back the ones the server still holds and forgives anything else", () => {
    const text = JSON.stringify([chat("new"), chat("old", "2026-12-22T05:00:00Z"), { id: 3 }, null]);
    expect(chatsFromText(text, NOON).map((each) => each.id)).toEqual(["new"]);
    expect(chatsFromText("{}", NOON)).toEqual([]);
    expect(chatsFromText("not json", NOON)).toEqual([]);
    expect(chatsFromText(null, NOON)).toEqual([]);
  });
  it("puts the latest first, each once, and keeps a dozen", () => {
    const many = Array.from({ length: 15 }, (_, index) => chat(String(index)));
    const kept = many.reduce<KeptChat[]>(withChat, []);
    expect(kept).toHaveLength(12);
    expect(kept[0]?.id).toBe("14");
    expect(withChat([chat("a"), chat("b")], { ...chat("b"), questions: 2 }).map((each) => each.id)).toEqual(["b", "a"]);
    expect(withoutChat([chat("a"), chat("b")], "a").map((each) => each.id)).toEqual(["b"]);
  });
});

describe("turnParts", () => {
  const answer = { kind: "answer", text: "Yes", blocks: [] };
  const sources = { kind: "sources", retrieve_only: false, sources: [{ number: 1, name: "a.pdf" }] };
  const passed = { kind: "findings", items: [], empty: "Nothing to look at" };
  const warned = { kind: "findings", items: [{ level: "warn", message: "m", headline: [], points: [] }], empty: "" };
  const report = (blocks: unknown[]) => ({ box_class: "", badge: "", rules: [], blocks }) as ChatTurn["report"];

  it("takes the answer and sources out, and keeps only what's worth saying", () => {
    const parts = turnParts(report([answer, passed, sources]));
    expect(parts.answer?.text).toBe("Yes");
    expect(parts.sources).toHaveLength(1);
    expect(parts.rest.blocks).toEqual([]);
    expect(turnParts(report([answer, warned])).rest.blocks).toEqual([warned]);
  });
  it("has no answer for a search", () => {
    expect(turnParts(report([sources])).answer).toBeNull();
  });
});

describe("sources", () => {
  it("reads the numbers a marker names", () => {
    expect(citedNumbers("[1]")).toEqual([1]);
    expect(citedNumbers("[1][12]")).toEqual([1, 12]);
  });
  it("names a source with its page when it has one", () => {
    expect(sourceName({ name: "a.pdf", page: 3 })).toBe("a.pdf · p.3");
    expect(sourceName({ name: "a.txt", page: null })).toBe("a.txt");
  });
});

describe("a source's document", () => {
  it("is shown here only when it's in S3", () => {
    expect(isInS3("s3://docs/policies/refunds.pdf")).toBe(true);
    expect(isInS3("https://acme.example/refunds")).toBe(false);
    expect(isInS3("")).toBe(false);
  });

  it("says where it's open", () => {
    expect(whereOpened("pdf", 3, null)).toContain("page 3");
    expect(whereOpened("pdf", null, null)).toContain("open at its start");
    expect(whereOpened("text", null, "whole")).toContain("marked in the file");
    expect(whereOpened("word", null, "none")).toContain("changed since its last sync");
    expect(whereOpened("image", null, null)).toBe("");
  });
});

describe("a chat on one knowledge base's page", () => {
  it("finds it by ID or name, and no other in its place", () => {
    expect(kbNamed(kbs, "docs")).toBe("B");
    expect(kbNamed(kbs, "A")).toBe("A");
    expect(kbNamed(kbs, "gone")).toBe("");
  });

  it("puts an answer last once, though it was read meanwhile", () => {
    const [first, second] = [turn({ number: 1 }), turn({ number: 2 })];
    expect(withTurn([first], second)).toEqual([first, second]);
    expect(withTurn([first, second], second)).toEqual([first, second]);
  });
});
