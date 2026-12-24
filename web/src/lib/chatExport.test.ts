import { describe, expect, it } from "vitest";
import type { ChatTurn } from "../api/chat";
import type { Source } from "../blocks/bedrockTypes";
import { chatFileName, chatJson, chatMarkdown } from "./chatExport";

const NOW = new Date("2026-12-22T10:00:00Z");

const source: Source = {
  number: 1,
  name: "refunds.pdf",
  page: 3,
  uri: "s3://docs/refunds.pdf",
  score: 0.8,
  score_share: 1,
  cited_as: null,
  parts: [
    { text: "Refunds take ", hit: false },
    { text: "5 days", hit: true },
    { text: ".\nNo fee.", hit: false },
  ],
  snippet: [],
  metadata: [],
  no_own_metadata: "",
};

function turn(more: Partial<ChatTurn>): ChatTurn {
  return {
    number: 1,
    question: "How long?",
    retrieve_only: false,
    kb: { id: "KB1", name: "support docs" },
    model: "Claude Haiku 4.5",
    grounded: 1,
    cited: 1,
    sources: 1,
    cost: "<$0.01",
    seconds: 2,
    streamed: true,
    text: "Five days.",
    marked: "Five days [1].",
    settings: { n: 5 },
    files: [],
    report: { box_class: "", badge: "", rules: [], blocks: [{ kind: "sources", sources: [source] }] },
    ...more,
  };
}

const search = turn({ question: "fees\nand taxes", retrieve_only: true, text: "", marked: "", grounded: null });

describe("chatMarkdown", () => {
  it("writes each question, its answer with citations and the sources they name", () => {
    expect(chatMarkdown([turn({})], NOW)).toBe(
      [
        "# Chat with support docs",
        "1 question, saved 2026-12-22",
        "## Question 1",
        "> How long?",
        "Five days [1].",
        "**Sources**",
        "- [1] refunds.pdf · p.3 (`s3://docs/refunds.pdf`)",
        "*Claude Haiku 4.5 · 100% grounded · 1 source cited · ≈ <$0.01 · 2.0s*\n",
      ].join("\n\n"),
    );
  });

  it("writes a search's passages whole, and says when it found none", () => {
    const text = chatMarkdown([turn({}), search], NOW);
    expect(text).toContain("## Question 2\n\n> fees\n> and taxes\n\n- [1] refunds.pdf");
    expect(text).toContain("> Refunds take 5 days.\n> No fee.");
    const nothing = turn({ retrieve_only: true, report: { box_class: "", badge: "", rules: [], blocks: [] } });
    expect(chatMarkdown([nothing], NOW)).toContain("No passage matches this question.");
  });
});

describe("chatJson", () => {
  it("is a record per question, each passage with its text", () => {
    const read = JSON.parse(chatJson([turn({}), search], NOW));
    expect(read.saved).toBe("2026-12-22T10:00:00.000Z");
    expect(read.turns[0]).toMatchObject({ kind: "answer", answer: "Five days.", settings: { n: 5 } });
    expect(read.turns[0].sources[0].text).toBe("Refunds take 5 days.\nNo fee.");
    expect(read.turns[1]).toMatchObject({ kind: "search", answer: null });
  });
});

describe("chatFileName", () => {
  it("names the knowledge base and the day, in characters any disk takes", () => {
    expect(chatFileName([turn({})], "markdown", NOW)).toBe("support-docs-chat-2026-12-22.md");
    expect(chatFileName([turn({ kb: { id: "K", name: "../文" } })], "json", NOW)).toBe(
      "knowledge-base-chat-2026-12-22.json",
    );
  });
});
