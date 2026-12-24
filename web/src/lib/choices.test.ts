import { describe, expect, it } from "vitest";
import { choiceScore, fileChoices, kbChoices, modelChoices, rankChoices, rankFiles, stepTo, withFile } from "./choices";

const kbs = kbChoices([
  { id: "ABCDE12345", name: "kb-bajaj-general-finders-ai-hierarchical-chunking", status: "ACTIVE", description: "" },
  { id: "QWERT67890", name: "kb-bajaj-general-finders-ai-fixed-chunking", status: "ACTIVE", description: "" },
  { id: "ZXCVB11111", name: "support-docs", status: "FAILED", description: "The help centre's articles" },
]);

const names = (choices: { name: string }[]) => choices.map((choice) => choice.name);

describe("kbChoices", () => {
  it("notes a knowledge base that isn't active, and nothing on one that is", () => {
    expect(kbs.map((kb) => kb.note)).toEqual(["", "", "failed"]);
  });
});

describe("modelChoices", () => {
  it("says the provider and how the model is called", () => {
    const [model] = modelChoices([
      { id: "us.m", foundation: "m", name: "Claude", provider: "Anthropic", via: "inference profile" },
    ]);
    expect(model?.about).toBe("Anthropic · inference profile");
  });
});

describe("rankChoices", () => {
  it("keeps every line in order when nothing is typed", () => {
    expect(rankChoices(kbs, "  ")).toBe(kbs);
  });

  it("finds a knowledge base by its name", () => {
    expect(names(rankChoices(kbs, "support"))).toEqual(["support-docs"]);
  });

  it("finds one by its whole ID, in any case", () => {
    expect(names(rankChoices(kbs, "qwert67890"))).toEqual(["kb-bajaj-general-finders-ai-fixed-chunking"]);
  });

  it("finds one by part of its ID", () => {
    expect(names(rankChoices(kbs, "E123"))).toEqual(["kb-bajaj-general-finders-ai-hierarchical-chunking"]);
  });

  it("tells apart names that share a prefix by a later word", () => {
    expect(names(rankChoices(kbs, "kb- fixed"))).toEqual(["kb-bajaj-general-finders-ai-fixed-chunking"]);
  });

  it("puts a name's start ahead of a word inside it", () => {
    const both = kbChoices([
      { id: "A1", name: "old-docs", status: "ACTIVE", description: "" },
      { id: "B2", name: "docs", status: "ACTIVE", description: "" },
    ]);
    expect(names(rankChoices(both, "docs"))).toEqual(["docs", "old-docs"]);
  });

  it("matches the description and state only when nothing better does", () => {
    const scores = kbs.map((kb) => choiceScore(kb, "help"));
    expect(scores.map((score) => score > 0)).toEqual([false, false, true]);
    expect(names(rankChoices(kbs, "failed"))).toEqual(["support-docs"]);
  });

  it("finds nothing when a word matches nothing", () => {
    expect(rankChoices(kbs, "support nothing-like-it")).toEqual([]);
  });
});

describe("stepTo", () => {
  it("moves down and up, round the ends", () => {
    expect(stepTo(0, 1, 3)).toBe(1);
    expect(stepTo(2, 1, 3)).toBe(0);
    expect(stepTo(0, -1, 3)).toBe(2);
  });

  it("starts at the first or last line when none is marked", () => {
    expect(stepTo(-1, 1, 3)).toBe(0);
    expect(stepTo(-1, -1, 3)).toBe(2);
  });

  it("has nowhere to go in an empty list", () => {
    expect(stepTo(0, 1, 0)).toBe(-1);
  });
});

describe("files", () => {
  const refunds = { uri: "s3://docs/policies/refunds.pdf", name: "refunds.pdf", folder: "policies/", source: "" };
  const files = [
    { ...refunds, is_partial: false },
    { uri: "s3://docs/faq.md", name: "faq.md", folder: "", source: "faq", is_partial: true },
  ];

  it("lists each with its folder and source, a picked one that isn't listed first", () => {
    const lines = fileChoices(files, ["s3://docs/gone.pdf", refunds.uri]);
    expect(lines.map((line) => line.name)).toEqual(["gone.pdf", "refunds.pdf", "faq.md"]);
    expect(lines.map((line) => line.about)).toEqual(["s3://docs/gone.pdf", "policies/", "faq"]);
    expect(lines[2]?.note).toBe("partly indexed");
  });
  it("finds a file by name or folder, and offers a whole path that isn't listed", () => {
    const lines = fileChoices(files, []);
    expect(rankFiles(lines, "polic").map((line) => line.id)).toEqual([refunds.uri]);
    expect(rankFiles(lines, refunds.uri).map((line) => line.id)).toEqual([refunds.uri]);
    expect(rankFiles(lines, " s3://docs/new.pdf ").map((line) => line.id)).toEqual(["s3://docs/new.pdf"]);
    expect(rankFiles(lines, "s3://docs/")).toHaveLength(2);
  });
  it("ticks and unticks", () => {
    expect(withFile(["a"], "b")).toEqual(["a", "b"]);
    expect(withFile(["a", "b"], "a")).toEqual(["b"]);
  });
});
