import { describe, expect, it } from "vitest";
import type { KbFile } from "../api/kb";
import type { Command } from "../api/types";
import {
  chipCounts,
  chunkBars,
  filesShown,
  formTextsOf,
  kbActionRoute,
  kbCommandArguments,
  kbPage,
  kbPageForAction,
  kbTabOf,
  matchesSearch,
  rankWords,
  splitOverlap,
  stepFile,
} from "./kbPages";
import { openRoute } from "./pages";

const call = (command: string, args: unknown[], kwargs: Record<string, unknown> = {}) => ({
  call: `${command}(...)`,
  command,
  args,
  kwargs,
});

function file(key: string, state: string, more: Partial<KbFile> = {}): KbFile {
  const name = key.split("/").pop() ?? key;
  return {
    uri: `s3://docs/${key}`,
    name,
    key,
    folder: key.includes("/") ? `${key.slice(0, key.lastIndexOf("/"))}/` : "",
    data_source_id: "DS1",
    data_source: "docs-s3",
    state,
    state_label: state,
    tone: "",
    note: "",
    status: "",
    reason: "",
    size: 100,
    modified: null,
    indexed: null,
    storage_class: "STANDARD",
    has_metadata: false,
    searchable: state === "indexed",
    type: name.split(".").pop() ?? "",
    ...more,
  };
}

const FILES = [
  file("policies/scanned.pdf", "failed", { reason: "a scanned image with no text layer", size: 4000 }),
  file("faq/holiday.md", "new", { modified: "2026-11-28T10:00:00Z", size: 50 }),
  file("faq/account.md", "indexed", { modified: "2026-11-01T10:00:00Z", size: 300 }),
];

describe("a knowledge base's page", () => {
  it("has its address, the first tab without one", () => {
    expect(kbPage("support-docs")).toBe("#/bedrock_kb/@kb/support-docs");
    expect(kbPage("support-docs", "overview")).toBe("#/bedrock_kb/@kb/support-docs");
    expect(kbPage("support-docs", "files", { state: "failed" })).toBe(
      "#/bedrock_kb/@kb/support-docs?tab=files&state=failed",
    );
  });

  it("reads its tab from the address, the first for one there isn't", () => {
    expect(kbTabOf({ tab: "syncs" }).command).toBe("syncs");
    expect(kbTabOf({ tab: "nope" }).key).toBe("overview");
  });

  it("gives a report tab its knowledge base and options, not what only the page reads", () => {
    expect(kbCommandArguments("support-docs", { tab: "syncs", n: "20", file: "a.pdf" })).toEqual({
      kb: "support-docs",
      n: "20",
    });
  });

  it("is where kb_info opens", () => {
    expect(openRoute("bedrock_kb", "kb_info", { kb: "support-docs" })).toBe("#/bedrock_kb/@kb/support-docs");
  });
});

describe("a call on a knowledge base's page", () => {
  it("opens its place here when it's about this knowledge base", () => {
    expect(kbPageForAction("support-docs", call("syncs", [], { kb: "support-docs" }))).toBe(
      "#/bedrock_kb/@kb/support-docs?tab=syncs",
    );
    expect(kbPageForAction("support-docs", call("kb_info", ["support-docs"]))).toBe("#/bedrock_kb/@kb/support-docs");
    expect(kbPageForAction("support-docs", call("files", [], { status: "failed", kb: "support-docs" }))).toBe(
      "#/bedrock_kb/@kb/support-docs?tab=files&state=failed",
    );
    expect(kbPageForAction("support-docs", call("file", ["policies/a.pdf"], { kb: "support-docs" }))).toBe(
      "#/bedrock_kb/@kb/support-docs?tab=files&file=policies%2Fa.pdf",
    );
    expect(kbPageForAction("support-docs", call("search_file", ["a.pdf", "How long?"]))).toBe(
      "#/bedrock_kb/@kb/support-docs?tab=files&file=a.pdf&ask=How+long%3F",
    );
  });

  it("leaves for elsewhere when it's about another knowledge base or has no place here", () => {
    expect(kbPageForAction("support-docs", call("syncs", [], { kb: "hr-policies" }))).toBeNull();
    expect(kbPageForAction("support-docs", call("search", ["refunds"]))).toBeNull();
    expect(kbPageForAction("support-docs", { call: "aws bedrock-agent ...", cli: true })).toBeNull();
  });

  it("runs another command on its own page, its arguments as form texts", () => {
    const search: Command = {
      name: "search",
      signature: "",
      about: "",
      doc: "",
      group: "",
      parameters: [
        { name: "question", kind: "text", default: "", required: true, positional: true, about: "" },
        { name: "kb", kind: "text", default: "None", required: false, positional: true, about: "" },
      ],
    } as unknown as Command;
    expect(formTextsOf(search, call("search", ["refunds"], { n: 3 }))).toEqual({ question: "refunds", n: "3" });
    expect(formTextsOf(search, call("search", [["a"]]))).toBeNull();
    expect(kbActionRoute("support-docs", call("search", ["refunds"]), [search])).toBe(
      "#/bedrock_kb/search?question=refunds&run=1",
    );
  });
});

describe("the Files tab", () => {
  it("keeps the files a chip and a search name, in the order picked", () => {
    expect(filesShown(FILES, { state: "new" }).map((each) => each.name)).toEqual(["holiday.md"]);
    expect(filesShown(FILES, { search: "faq" }).map((each) => each.name)).toEqual(["holiday.md", "account.md"]);
    expect(filesShown(FILES, { search: "scanned image" }).map((each) => each.name)).toEqual(["scanned.pdf"]);
    expect(filesShown(FILES, { sort: "size" }).map((each) => each.name)).toEqual([
      "scanned.pdf",
      "account.md",
      "holiday.md",
    ]);
    expect(filesShown(FILES, { sort: "changed" })[0]?.name).toBe("holiday.md");
  });

  it("reads '.pdf' as a type of file", () => {
    expect(matchesSearch(FILES[0] as KbFile, ".pdf")).toBe(true);
    expect(matchesSearch(FILES[1] as KbFile, ".pdf")).toBe(false);
  });

  it("counts each chip within the search", () => {
    const counts = [
      { state: "failed", label: "Failed", tone: "bad" as const, count: 1 },
      { state: "new", label: "New", tone: "warn" as const, count: 1 },
    ];
    expect(chipCounts(FILES, counts, "faq")).toEqual({ "": 2, failed: 0, new: 1 });
  });

  it("steps through the files shown", () => {
    expect(stepFile(FILES, FILES[1]?.uri ?? "", 1)?.name).toBe("account.md");
    expect(stepFile(FILES, FILES[0]?.uri ?? "", -1)).toBeNull();
  });
});

describe("a file's chunks", () => {
  it("draw as bars against the biggest, a tiny one still showing", () => {
    expect(chunkBars([300, 150, 1])).toEqual([1, 0.5, 0.04]);
    expect(chunkBars([])).toEqual([]);
  });

  it("mark what they repeat from the chunk before", () => {
    expect(splitOverlap("abcdef", 2)).toEqual(["ab", "cdef"]);
    expect(splitOverlap("abc", 10)).toEqual(["abc", ""]);
    expect(splitOverlap("abc", 0)).toEqual(["", "abc"]);
  });

  it("say where a file ranks", () => {
    expect(rankWords(2, 20)).toBe("#2 of the top 20");
    expect(rankWords(null, 20)).toBe("not in the top 20");
  });
});
