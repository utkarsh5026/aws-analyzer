import { describe, expect, it } from "vitest";
import type { KbFile } from "../api/kb";
import type { Command } from "../api/types";
import {
  chipCounts,
  filesShown,
  formTextsOf,
  isStillInS3,
  kbActionRoute,
  kbPage,
  kbPageForAction,
  kbTabOf,
  matchesSearch,
  rankWords,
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

describe("opening a file in S3", () => {
  it("is offered for a file found in its bucket", () => {
    expect(isStillInS3(file("faq/account.md", "indexed"))).toBe(true);
    expect(isStillInS3(file("faq/empty.md", "skipped", { size: 0 }))).toBe(true);
  });

  it("isn't for one deleted from it, or a web page", () => {
    expect(isStillInS3(file("faq/old.md", "deleted", { size: null }))).toBe(false);
    expect(isStillInS3(file("refunds", "indexed", { uri: "https://acme.example/refunds" }))).toBe(false);
  });
});

describe("a knowledge base's page", () => {
  it("has its address, the first tab without one", () => {
    expect(kbPage("support-docs")).toBe("#/bedrock_kb/@kb/support-docs");
    expect(kbPage("support-docs", "overview")).toBe("#/bedrock_kb/@kb/support-docs");
    expect(kbPage("support-docs", "files", { state: "failed" })).toBe(
      "#/bedrock_kb/@kb/support-docs?tab=files&state=failed",
    );
  });

  it("reads its tab from the address, the first for one there isn't", () => {
    expect(kbTabOf({ tab: "syncs" }).key).toBe("syncs");
    expect(kbTabOf({ tab: "nope" }).key).toBe("overview");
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

  it("asks a search, a comparison and test questions on the Search tab, and ask() on the Chat tab", () => {
    const page = "#/bedrock_kb/@kb/support-docs?tab=search";
    expect(kbPageForAction("support-docs", call("search", ["refunds", 10], { search_type: "HYBRID" }))).toBe(
      `${page}&question=refunds&n=10&type=HYBRID`,
    );
    expect(kbPageForAction("support-docs", call("compare", ["refunds"], { kb: "support-docs" }))).toBe(
      `${page}&mode=compare&question=refunds`,
    );
    expect(kbPageForAction("support-docs", call("evaluate", [[["Why?", "a.md"]]]))).toBe(
      `${page}&mode=questions&cases=Why%3F+%7C+a.md`,
    );
    expect(kbPageForAction("support-docs", call("search", ["refunds"], { where: { team: "x" } }))).toBeNull();
    expect(kbPageForAction("support-docs", call("ask", ["refunds?"]))).toBe(
      "#/bedrock_kb/@kb/support-docs?tab=chat&question=refunds%3F",
    );
  });

  it("opens Files for documents() and unsynced()", () => {
    expect(kbPageForAction("support-docs", call("documents", [], { status: "FAILED" }))).toBe(
      "#/bedrock_kb/@kb/support-docs?tab=files&state=failed",
    );
    expect(kbPageForAction("support-docs", call("unsynced", ["support-docs"]))).toBe(
      "#/bedrock_kb/@kb/support-docs?tab=files",
    );
  });

  it("leaves for elsewhere when it's about another knowledge base or has no place here", () => {
    expect(kbPageForAction("support-docs", call("syncs", [], { kb: "hr-policies" }))).toBeNull();
    expect(kbPageForAction("support-docs", call("chunk", [1]))).toBeNull();
    expect(kbPageForAction("support-docs", { call: "aws bedrock-agent ...", cli: true })).toBeNull();
  });

  it("runs a command with no place here on its own page, its arguments as form texts", () => {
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
    const chunk = { ...search, name: "chunk", parameters: [{ ...search.parameters[0], name: "rank" }] } as Command;
    expect(kbActionRoute("support-docs", call("chunk", [2]), [chunk])).toBe("#/bedrock_kb/chunk?rank=2&run=1");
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

describe("a question asked of a file", () => {
  it("say where a file ranks", () => {
    expect(rankWords(2, 20)).toBe("#2 of the top 20");
    expect(rankWords(null, 20)).toBe("not in the top 20");
  });
});
