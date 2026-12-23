import { describe, expect, it } from "vitest";
import type { PageIndex, PageVector, StorePage } from "../api/opensearch";
import type { Action } from "../blocks/types";
import { pageForCall, pageForCommand } from "./pages";
import {
  documentsAddress,
  documentsAskOf,
  documentsPage,
  indexOf,
  lengthWords,
  numberWords,
  searchAddress,
  searchAskOf,
  searchPage,
  sourceName,
  storeAddress,
  storePage,
  storePageForAction,
  storeTabOf,
  storeVerdictLinks,
  whereText,
  whyNoQuestion,
} from "./storePage";

function action(command: string, args: unknown[] = [], kwargs: Record<string, unknown> = {}): Action {
  return { call: command, command, args, kwargs };
}

function index(name: string, vectorFields: string[], missing = 0): PageIndex {
  return {
    name,
    documents: 10,
    size_bytes: 100,
    health: "green",
    status: { label: "Fine", tone: "ok", why: "" },
    vectors: "",
    vector_fields: vectorFields,
    missing,
    memory: null,
    text_field: "text",
    created: null,
  } as PageIndex;
}

function argsOf(target: string | null): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(target?.split("?")[1] ?? ""));
}

describe("addresses", () => {
  it("opens on the Overview, without saying so", () => {
    expect(storePage("vectors-prod")).toBe("#/opensearch/@store/vectors-prod");
    expect(storePage("vectors-prod", "indexes", { index: "docs" })).toBe(
      "#/opensearch/@store/vectors-prod?tab=indexes&index=docs",
    );
    expect(storeTabOf({ tab: "nope" }).key).toBe("overview");
  });

  it("reads the store afresh only when asked to", () => {
    expect(storeAddress("kb-support")).toBe("api/opensearch/store?store=kb-support");
    expect(storeAddress("kb-support", 2)).toContain("refresh=true");
  });

  it("asks for a sample as the address says, and leaves out what's usual", () => {
    expect(documentsAskOf({ where: "lang = en", n: "7" })).toEqual({ where: "lang = en", n: "50", field: "" });
    const target = documentsPage("s", "docs", { where: "a = 1", n: "100" }, "id 1");
    expect(argsOf(target)).toEqual({ tab: "documents", index: "docs", where: "a = 1", n: "100", doc: "id 1" });
    expect(argsOf(documentsPage("s", "docs"))).toEqual({ tab: "documents", index: "docs" });
    expect(documentsAddress("s", "docs", documentsAskOf({}))).toBe("api/opensearch/documents?store=s&index=docs&n=50");
  });

  it("searches only once there's something to look for, a question over a document", () => {
    expect(searchAddress("s", "docs", searchAskOf({}))).toBeNull();
    expect(searchAddress("s", "", searchAskOf({ question: "refunds" }))).toBeNull();
    expect(searchAskOf({ question: "refunds", like: "d1" }).like).toBe("");
    expect(searchAddress("s", "docs", searchAskOf({ like: "d1" }))).toBe(
      "api/opensearch/search?store=s&index=docs&like=d1&k=10",
    );
    expect(argsOf(searchPage("s", "docs", { question: "refunds" }))).toEqual({
      tab: "search",
      index: "docs",
      question: "refunds",
    });
  });

  it("opens a tab on the index named, else the first with vectors", () => {
    const indexes = [index("logs", []), index("docs", ["embedding"])];
    expect(indexOf(indexes, {})).toBe("docs");
    expect(indexOf(indexes, { index: "logs" })).toBe("logs");
    expect(indexOf([index("logs", [])], {})).toBe("logs");
    expect(indexOf([], {})).toBe("");
  });
});

describe("the model a question needs", () => {
  const titan = { id: "titan", label: "Titan" };
  const vector = { path: "embedding", dimension: 1536, models: [titan], usual_model: "" } as unknown as PageVector;
  const ask = searchAskOf({ question: "refunds" });

  it("is asked for when there's no saying which made the vectors", () => {
    expect(whyNoQuestion(vector, ask)).toContain("Pick the model that embedded its documents");
    expect(whyNoQuestion(vector, { ...ask, model: "titan" })).toBe("");
    expect(whyNoQuestion({ ...vector, usual_model: "titan" }, ask)).toBe("");
  });

  it("can't be found for some sizes, where a document's neighbours still can", () => {
    const odd = { ...vector, dimension: 768, models: [] };
    expect(whyNoQuestion(odd, ask)).toContain("No Bedrock text model makes 768-dimension vectors");
    expect(whyNoQuestion(odd, searchAskOf({ like: "d1" }))).toBe("");
  });
});

describe("where a call goes", () => {
  it("opens the place on the store it names", () => {
    expect(storePageForAction(action("indexes", ["prod"]))).toBe("#/opensearch/@store/prod?tab=indexes");
    expect(argsOf(storePageForAction(action("index_info", ["prod/docs"])))).toEqual({ tab: "indexes", index: "docs" });
    const gaps = action("sample", ["prod/docs"], { where: { embedding: ["missing"] } });
    expect(argsOf(storePageForAction(gaps))).toEqual({
      tab: "documents",
      index: "docs",
      where: "embedding is missing",
    });
  });

  it("searches the index the page is on when the call names none", () => {
    const here = { store: "prod", index: "docs" };
    expect(argsOf(storePageForAction(action("search", ["refunds"]), here))).toEqual({
      tab: "search",
      index: "docs",
      question: "refunds",
    });
    expect(argsOf(storePageForAction(action("search", [], { target: "dev/faq", like: "d1" }), here))).toEqual({
      tab: "search",
      index: "faq",
      like: "d1",
    });
    expect(storePageForAction(action("search", ["refunds"]))).toBeNull();
  });

  it("keeps a web address whole", () => {
    expect(storePageForAction(action("index_info", ["https://localhost:9200/docs"]))).toContain(
      "@store/https%3A%2F%2Flocalhost%3A9200",
    );
  });

  it("goes nowhere for a CLI command, another command or a filter it can't say", () => {
    expect(storePageForAction({ call: "aws opensearch ...", cli: true })).toBeNull();
    expect(storePageForAction(action("overview", ["prod"]))).toBeNull();
    expect(storePageForAction(action("sample", ["prod/docs"], { where: { a: { b: 1 } } }))).toBeNull();
  });

  it("takes old addresses and other services' calls there too", () => {
    expect(pageForCommand("opensearch", "indexes", { target: "prod" })).toBe("#/opensearch/@store/prod?tab=indexes");
    expect(pageForCommand("opensearch", "overview", {})).toBe("#/opensearch/stores");
    expect(pageForCall("opensearch", action("indexes", ["prod"]))).toBe("#/opensearch/@store/prod?tab=indexes");
  });
});

describe("words", () => {
  it("writes a filter as the box takes it", () => {
    expect(whereText({ lang: "en", year: [">=", 2024], code: "42" })).toBe("lang = en; year >= 2024; code = '42'");
    expect(whereText({ title: ["contains", "refund"] })).toBe("title contains refund");
    expect(whereText(undefined)).toBe("");
    expect(whereText({ a: ["near", 1] })).toBeNull();
  });

  it("writes numbers and sources short", () => {
    expect(numberWords(0.984)).toBe("0.98");
    expect(numberWords(null)).toBe("—");
    expect(lengthWords(1, 1.0001)).toBe("1");
    expect(lengthWords(0.4, 2.4)).toBe("0.4 to 2.4");
    expect(sourceName("s3://acme/articles/refunds.md")).toBe("refunds.md");
  });

  it("sends the verdict's buttons to the documents without a vector, then to a search", () => {
    const page = { indexes: [index("logs", []), index("docs", ["embedding"], 3)] } as StorePage;
    const [documents, search] = storeVerdictLinks(page, "prod");
    expect(argsOf(documents?.href ?? "")).toMatchObject({ index: "docs", where: "embedding is missing" });
    expect(argsOf(search?.href ?? "")).toEqual({ tab: "search", index: "docs" });
    expect(storeVerdictLinks({ indexes: [] as PageIndex[] } as StorePage, "prod")).toEqual([]);
  });
});
