import { describe, expect, it } from "vitest";
import type { ChatTurn } from "../api/chat";
import { isSendKey, NO_PLACE, placeFromText, startingKb, startingModel, turnFacts } from "./chat";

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
    settings: {},
    report: { box_class: "", badge: "", rules: [], blocks: [] },
    ...more,
  };
}

describe("placeFromText", () => {
  it("reads a kept place and forgives anything else", () => {
    expect(placeFromText('{"chat":"c","kb":"B","model":"m1"}')).toEqual({ chat: "c", kb: "B", model: "m1" });
    expect(placeFromText('{"chat":3}')).toEqual(NO_PLACE);
    expect(placeFromText("not json")).toEqual(NO_PLACE);
    expect(placeFromText(null)).toEqual(NO_PLACE);
  });
});

describe("startingKb", () => {
  it("keeps the one kept, else the first active one", () => {
    expect(startingKb(kbs, "A")).toBe("A");
    expect(startingKb(kbs, "gone")).toBe("B");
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
