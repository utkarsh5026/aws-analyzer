import { describe, expect, it } from "vitest";
import type { ListedKb } from "../api/kbList";
import {
  askAddress,
  askOf,
  askOptions,
  casesText,
  costWords,
  metadataLabels,
  modeOf,
  parseCases,
  sourceMenu,
  sourcesOf,
  whyNotYet,
} from "./kbSearch";

describe("what the Search tab asks", () => {
  it("is read from the address, a plain search when it names no way of asking", () => {
    expect(askOf({ question: "refunds?", n: "10" })).toMatchObject({ mode: "search", question: "refunds?", n: "10" });
    expect(modeOf("nope").endpoint).toBe("search");
    expect(modeOf("questions").endpoint).toBe("check");
  });

  it("offers every data source, each with where its files are, and keeps the address's", () => {
    const docs = { id: "DS1", name: "docs", kind: "S3", location: "s3://docs/" };
    const values = (picked: string) =>
      sourceMenu([docs], picked).map((group) => group.options.map((each) => [each.value, each.note]));
    expect(values("docs")).toEqual([[["", undefined]], [["docs", "s3://docs/"]]]);
    expect(values("gone").at(-1)).toEqual([["gone", undefined]]);
  });

  it("goes back into the address with only what its way of asking uses", () => {
    const ask = askOf({ question: " refunds? ", n: "10", type: "HYBRID", rerank: "True", cases: "a | b" });
    expect(askOptions(ask)).toEqual({ question: "refunds?", n: "10", type: "HYBRID", rerank: "True" });
    expect(askOptions({ ...ask, mode: "compare" })).toEqual({ mode: "compare", question: "refunds?" });
    expect(askOptions({ ...ask, mode: "questions" })).toEqual({
      mode: "questions",
      cases: "a | b",
      n: "10",
      type: "HYBRID",
    });
  });

  it("becomes the API's address, nothing while there's nothing to ask", () => {
    const ask = askOf({ question: "refunds?", source: "DS1", where: "team = billing", type: "HYBRID" });
    expect(askAddress("support docs", ask)).toBe(
      "api/bedrock_kb/kbs/support%20docs/search?question=refunds%3F&search_type=HYBRID&source=DS1&where=team+%3D+billing",
    );
    expect(askAddress("kb", { ...ask, mode: "compare", source: "", where: "" })).toBe(
      "api/bedrock_kb/kbs/kb/compare?question=refunds%3F",
    );
    expect(askAddress("support-docs", askOf({}))).toBeNull();
    expect(whyNotYet(askOf({}))).toBe("Type a question first.");
  });
});

describe("test questions", () => {
  it("are a line each, parted at the last |", () => {
    expect(parseCases("How long? | refunds.pdf\n\na | b? | c.md")).toEqual({
      pairs: [
        ["How long?", "refunds.pdf"],
        ["a | b?", "c.md"],
      ],
      unread: [],
    });
    const address = askAddress("kb", askOf({ mode: "questions", cases: 'Is it "new"? | a.md' }));
    expect(new URLSearchParams(address?.split("?")[1]).get("cases")).toBe('[["Is it \\"new\\"?","a.md"]]');
  });

  it("say which lines name no file", () => {
    const ask = askOf({ mode: "questions", cases: "How long?\nWhy? | a.md\n | b.md" });
    expect(whyNotYet(ask)).toContain("Lines 1, 3");
    expect(askAddress("kb", ask)).toBeNull();
  });

  it("come back from a call's pairs", () => {
    expect(casesText([["How long?", "a.md"]])).toBe("How long? | a.md");
    expect(casesText([["How long?", ["a.md", "b.md"]]])).toBeNull();
    expect(casesText("nope")).toBeNull();
  });
});

describe("sourcesOf", () => {
  it("finds the knowledge base by its name or its ID", () => {
    const sources = [{ id: "DS1", name: "docs", kind: "S3", location: "s3://docs/" }];
    const kbs = [{ id: "KB1", ref: "support-docs", name: "support-docs", sources }] as unknown as ListedKb[];
    expect(sourcesOf(kbs, "support-docs")).toBe(sources);
    expect(sourcesOf(kbs, "KB1")).toBe(sources);
    expect(sourcesOf(kbs, "gone")).toEqual([]);
  });
});

describe("the results in words", () => {
  it("say what a search costs without a row of zeros", () => {
    expect(costWords(0.000004)).toBe("under $0.01");
    expect(costWords(0.124)).toBe("$0.12");
  });

  it("write a passage's metadata as labels", () => {
    expect(metadataLabels({ team: "billing", years: [2024] })).toEqual(["team: billing", "years: [2024]"]);
  });
});
