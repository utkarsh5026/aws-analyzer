/**
 * The page of an OpenSearch domain or Serverless collection (`#/opensearch/@store/vectors-prod`): its tabs, what each
 * holds in the address (the index, a filter, the document open, a question), what the server is asked for each, and
 * where a call in a finding goes on it (sample('vectors-prod/support-docs', ...) -> that index's Documents).
 */

import type { PageIndex, PageVector, StorePage, VectorState } from "../api/opensearch";
import type { Action } from "../blocks/types";
import { pageRoute } from "./route";

export const OPENSEARCH = "opensearch";
export const STORE_KIND = "store";
/** The list's address, #/opensearch/stores: it takes the place of the overview() report. */
export const STORE_LIST_PAGE = "stores";
export const OVERVIEW_TAB = "overview";
export const INDEXES_TAB = "indexes";
export const DOCUMENTS_TAB = "documents";
export const SEARCH_TAB = "search";

export interface StoreTab {
  key: string;
  label: string;
  about: string;
  shows: string[];
  reads: string;
}

export const STORE_TABS: StoreTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    about: "Is it healthy, what's in it and what does it cost?",
    shows: ["Its indexes at a glance", "What to fix first", "How it's set up, and its cost"],
    reads: "its settings, and its indexes' sizes, fields and counts, never a document",
  },
  {
    key: INDEXES_TAB,
    label: "Indexes",
    about: "How is each index set up, and how do I query it?",
    shows: ["Its vector fields and the memory they need", "The fields to filter on", "A search to copy, as Python"],
    reads: "what the Overview read, so nothing more",
  },
  {
    key: DOCUMENTS_TAB,
    label: "Documents",
    about: "What's in an index, and are its vectors any good?",
    shows: ["A sample of its documents", "The ones without a vector, or with a repeated one", "One document whole"],
    reads: "one search of the index",
  },
  {
    key: SEARCH_TAB,
    label: "Search",
    about: "What does it find for a question?",
    shows: ["The documents nearest to a question, or to another document", "How close each one is"],
    reads: "one search of the index, and a Bedrock model to embed the question (a fraction of a cent)",
  },
];

/** The tab an address names, the Overview when it names none or one there isn't. */
export function storeTabOf(args: Record<string, string>): StoreTab {
  return STORE_TABS.find((tab) => tab.key === args.tab) ?? (STORE_TABS[0] as StoreTab);
}

/** A store's page, on a tab (the Overview when ''), with options for it. */
export function storePage(name: string, tab = "", options: Record<string, string> = {}): string {
  return pageRoute(OPENSEARCH, STORE_KIND, name, tab && tab !== OVERVIEW_TAB ? { tab, ...options } : options);
}

function address(part: string, params: Record<string, string>): string {
  const asked = Object.entries(params).filter(([, value]) => value !== "");
  return `api/${OPENSEARCH}/${part}?${new URLSearchParams(asked)}`;
}

/** What the server is asked for a store's page; `again` counts the times it was asked to read it afresh. */
export function storeAddress(store: string, again = 0): string {
  return address("store", { store, refresh: again ? "true" : "", again: again ? String(again) : "" });
}

export function indexAddress(store: string, index: string): string {
  return address("index", { store, index });
}

export function documentAddress(store: string, index: string, id: string): string {
  return address("document", { store, index, id });
}

/** What the Documents tab asks for: a filter as typed, how many documents, and the vector field to check. */
export interface DocumentsAsk {
  where: string;
  n: string;
  field: string;
}

export const SAMPLE_SIZES = ["50", "100", "200"];
const FIRST_SAMPLE = SAMPLE_SIZES[0] as string;

export function documentsAskOf(args: Record<string, string>): DocumentsAsk {
  const n = args.n ?? "";
  return { where: args.where ?? "", n: SAMPLE_SIZES.includes(n) ? n : FIRST_SAMPLE, field: args.field ?? "" };
}

/** The Documents tab's address for what it asks, with the document open in it when there's one. */
export function documentsPage(store: string, index: string, ask: Partial<DocumentsAsk> = {}, doc = ""): string {
  const { where = "", n = FIRST_SAMPLE, field = "" } = ask;
  return storePage(store, DOCUMENTS_TAB, { index, where, n: n === FIRST_SAMPLE ? "" : n, field, doc });
}

export function documentsAddress(store: string, index: string, ask: DocumentsAsk): string {
  return address("documents", { store, index, n: ask.n, where: ask.where, field: ask.field });
}

/** What the Search tab asks: a question, or `like`, the ID of a document to find the nearest to. */
export interface StoreSearchAsk {
  question: string;
  like: string;
  k: string;
  where: string;
  field: string;
  model: string;
}

export const HIT_COUNTS = ["10", "5", "20", "50"];
const FIRST_COUNT = HIT_COUNTS[0] as string;
export const NO_ASK: StoreSearchAsk = { question: "", like: "", k: FIRST_COUNT, where: "", field: "", model: "" };

export function searchAskOf(args: Record<string, string>): StoreSearchAsk {
  const { question = "", like = "", k = "", where = "", field = "", model = "" } = args;
  return { question, like: question ? "" : like, k: HIT_COUNTS.includes(k) ? k : FIRST_COUNT, where, field, model };
}

/** The Search tab's address for an ask. */
export function searchPage(store: string, index: string, ask: Partial<StoreSearchAsk> = {}): string {
  const { k, ...others } = { ...NO_ASK, ...ask };
  return storePage(store, SEARCH_TAB, { index, ...others, k: k === FIRST_COUNT ? "" : k });
}

/** What the server is asked for a search, or null while there's nothing to look for. */
export function searchAddress(store: string, index: string, ask: StoreSearchAsk): string | null {
  if (!index || !(ask.question.trim() || ask.like)) return null;
  return address("search", { store, index, ...ask });
}

/** The vector field a search uses: the one asked for, else the first. */
export function vectorOf(vectors: PageVector[], ask: StoreSearchAsk): PageVector | undefined {
  return vectors.find((vector) => vector.path === ask.field) ?? vectors[0];
}

/**
 * Why a question can't be sent yet, or '': only the model that embedded the documents can embed it, so one has to be
 * picked when there's no usual one, and a document's neighbours are all there is to find when no Bedrock model fits.
 */
export function whyNoQuestion(vector: PageVector | undefined, ask: StoreSearchAsk): string {
  if (!vector || ask.like || ask.model || vector.usual_model) return "";
  const size = vector.dimension === null ? "" : `${vector.dimension.toLocaleString("en-US")}-dimension `;
  if (vector.models.length) return `Pick the model that embedded its documents: several make ${size}vectors.`;
  return `No Bedrock text model makes ${size}vectors, so a question can't be embedded here. Open a document and choose Nearest documents instead.`;
}

/** The index a tab opens on: the one the address names, else the first with vectors, else the first. */
export function indexOf(indexes: PageIndex[], args: Record<string, string>): string {
  if (args.index) return args.index;
  return (indexes.find((index) => index.vector_fields.length) ?? indexes[0])?.name ?? "";
}

/** 'store/index' as the notebook names an index; a web address keeps the slashes of its own. */
function partsOf(target: string): { store: string; index: string } {
  const scheme = target.match(/^https?:\/\//i)?.[0] ?? "";
  const rest = target.slice(scheme.length);
  const slash = rest.indexOf("/");
  if (slash < 0) return { store: target, index: "" };
  return { store: scheme + rest.slice(0, slash), index: rest.slice(slash + 1) };
}

const CONDITION_WORDS: Record<string, string> = {
  missing: "is missing",
  not_exists: "is missing",
  exists: "is set",
  contains: "contains",
  prefix: "starts with",
  begins_with: "starts with",
};
const COMPARISONS = new Set(["=", "!=", ">", ">=", "<", "<="]);

function valueText(value: unknown): string {
  const text = String(value);
  const looksOther = /^([+-]?\d+(\.\d+)?|true|false)$/i.test(text);
  return typeof value === "string" && looksOther ? `'${text}'` : text;
}

function conditionText(field: string, condition: unknown): string | null {
  if (["string", "number", "boolean"].includes(typeof condition)) return `${field} = ${valueText(condition)}`;
  if (!Array.isArray(condition)) return null;
  const [op, value] = condition as unknown[];
  if (typeof op !== "string") return null;
  if (COMPARISONS.has(op) && condition.length === 2) return `${field} ${op} ${valueText(value)}`;
  const words = CONDITION_WORDS[op];
  if (!words) return null;
  return condition.length === 1 ? `${field} ${words}` : `${field} ${words} ${String(value)}`;
}

/** where={'embedding': ('missing',)} -> 'embedding is missing', as the filter box takes it; null for one it can't say. */
export function whereText(where: unknown): string | null {
  if (where === undefined || where === null) return "";
  if (typeof where === "string") return where;
  if (typeof where !== "object" || Array.isArray(where)) return null;
  const conditions = Object.entries(where).map(([field, condition]) => conditionText(field, condition));
  return conditions.includes(null) ? null : conditions.join("; ");
}

function textOf(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

/** The store and index a call is about: what it names, else the ones the page is on. */
function placeOf(action: Action, here: { store: string; index: string }): { store: string; index: string } {
  const kwargs = action.kwargs ?? {};
  const isSearch = action.command === "search";
  const named = isSearch ? textOf(kwargs.target) : textOf(action.args?.[0]) || textOf(kwargs.target);
  if (!named) return { store: here.store, index: textOf(kwargs.index) || here.index };
  const { store, index } = partsOf(named);
  return { store, index: index || textOf(isSearch ? kwargs.index : (action.args?.[1] ?? kwargs.index)) };
}

/**
 * Where a call goes: indexes() -> the Indexes tab, index_info() -> an index on it, sample() -> its Documents, search()
 * -> its Search with the same question; null for a CLI command, one the pages can't say, or one about no store.
 */
export function storePageForAction(action: Action, here = { store: "", index: "" }): string | null {
  if (action.cli || !action.command) return null;
  const { store, index } = placeOf(action, here);
  const where = whereText(action.kwargs?.where);
  if (!store || where === null) return null;
  switch (action.command) {
    case "indexes":
      return storePage(store, INDEXES_TAB);
    case "use":
    case "index_info":
      return storePage(store, INDEXES_TAB, { index });
    case "sample":
      return documentsPage(store, index, { where });
    case "search": {
      const like = action.kwargs?.like;
      const known = typeof like === "string" || typeof like === "number" ? String(like) : "";
      return searchPage(store, index, {
        question: textOf(action.args?.[0]) || textOf(action.kwargs?.question),
        like: known,
        where,
      });
    }
    default:
      return null;
  }
}

const PLACE_LABELS: Record<string, string> = {
  indexes: "See the indexes",
  index_info: "Open the index",
  sample: "See the documents",
  search: "Search",
};

/** What a link to a finding's place on the page says. */
export function storeLabelFor(action: Action): string {
  return PLACE_LABELS[action.command ?? ""] ?? "Open it";
}

/** The verdict's buttons on the Overview: its documents and its search, when an index has vectors. */
export function storeVerdictLinks(page: StorePage, name: string) {
  const first = page.indexes.find((index) => index.vector_fields.length);
  if (!first)
    return page.indexes.length ? [{ label: "Indexes", href: storePage(name, INDEXES_TAB), isPrimary: true }] : [];
  const gappy = page.indexes.find((index) => index.missing > 0);
  const missing = gappy?.vector_fields[0]
    ? {
        label: "See the ones without a vector",
        href: documentsPage(name, gappy.name, { where: `${gappy.vector_fields[0]} is missing` }),
        isPrimary: false,
      }
    : { label: "Documents", href: documentsPage(name, first.name), isPrimary: false };
  return [missing, { label: "Search it", href: searchPage(name, first.name), isPrimary: true }];
}

/** How each document's vector looks, in words, with the tone of its pill. */
export const STATE_WORDS: Record<Exclude<VectorState, "">, { label: string; tone: string; about: string }> = {
  fine: { label: "Fine", tone: "ok", about: "It has a vector of its own" },
  missing: { label: "No vector", tone: "warn", about: "Vector search never finds it" },
  zeros: { label: "All zeros", tone: "warn", about: "Its vector is all zeros, so it matches nothing" },
  repeat: { label: "Repeat", tone: "warn", about: "Another document here has the same vector" },
  broken: { label: "Not numbers", tone: "bad", about: "Its vector holds something that isn't a number" },
};

/** 0.98 -> '0.98', 12.5 -> '12.5', null -> '—': a vector's length, or a similarity. */
export function numberWords(value: number | null): string {
  if (value === null) return "—";
  return Math.abs(value) >= 100 ? Math.round(value).toLocaleString("en-US") : String(Number(value.toFixed(2)));
}

/** The lengths of the vectors looked at: '1' when they're all the same, else '0.4 to 2.4'. */
export function lengthWords(min: number | null, max: number | null): string {
  const [least, most] = [numberWords(min), numberWords(max)];
  return least === most ? least : `${least} to ${most}`;
}

/** The last part of a source's address: 's3://acme/articles/refunds.md' -> 'refunds.md'. */
export function sourceName(source: string): string {
  const parts = source.split("/").filter(Boolean);
  return parts.at(-1) ?? source;
}
