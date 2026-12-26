/**
 * What the OpenSearch pages read: GET /api/opensearch/stores (server/os_list.py, every domain and Serverless
 * collection), /store and /index (os_pages.py), /documents and /document (os_documents.py) and /search (os_search.py).
 */

import type { Part } from "../blocks/types";
import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";

/** The steps the list is read in, in order: the names, then each one's settings and Serverless's capacity. */
export type StoreListStep = "list" | "details";

/** One domain's or collection's line in the list, as far as the steps have read it. */
export interface ListedStore {
  kind: "domain" | "collection";
  id: string;
  name: string;
  /** What opens its page: its name, or a collection's ID when a domain has the same name. */
  ref: string;
  kind_words: string;
  description: string;
  /** Whether its settings were read yet; before that only its name, kind and status are known. */
  is_described: boolean;
  /** Its pill: a word or two, its tone ('bad', 'warn', 'ok', 'idle', '' before it's described) and why. */
  status: string;
  tone: string;
  why: string;
  headline: string;
  warnings: number;
  /** Who can reach it: 'public', 'VPC only', 'AWS only', or '' when that isn't known. */
  reach: string;
  /** What it's billed for: '3 nodes', '2 OCU'. */
  runs_on: string;
  created: string | null;
  monthly_cost: number | null;
  cost_note: string;
  /** The collections that share its OCUs, and so its cost. */
  shares_with: string[];
  /** Its place in a "problems first" order, compared item by item, higher first. */
  rank: number[];
  /** Why it couldn't be described, in words; '' when it was. */
  describe_error: string;
}

/** Collections that share OCUs, and what they bill with no traffic. */
export interface CapacityGroup {
  label: string;
  ocus: number;
  names: string[];
  monthly: number;
}

/** A region's Serverless capacity in OCUs: billed at least, used lately (null when not known) and the most allowed. */
export interface ServerlessCapacity {
  minimum: number;
  groups: CapacityGroup[];
  indexing: number | null;
  search: number | null;
  hours: number;
  limit: number | null;
  monthly: number;
  monthly_minimum: number;
  monthly_limit: number | null;
}

/** A note above the list, its words as parts. */
export interface StoreListNote {
  level: string;
  message: string;
  parts: Part[];
}

/** The domains and collections in a region as far as `steps` have read them. */
export interface StoreListing {
  region: string;
  steps: StoreListStep[];
  stores: ListedStore[];
  capacity: ServerlessCapacity | null;
  notes: StoreListNote[];
  read_at: string;
  from_memory: boolean;
}

/** A page's first sentence, the numbers behind it, and its tone: 'bad', 'warn', 'ok' or ''. */
export interface StoreVerdict {
  headline: string;
  detail: string;
  tone: string;
}

/** The domain, collection or address a page is about. */
export interface PageStore {
  kind: "domain" | "collection" | "endpoint";
  name: string;
  id: string;
  arn: string;
  region: string;
  kind_words: string;
  description: string;
  endpoint: string;
  dashboard: string;
  reach: string;
  created: string | null;
  is_serverless: boolean;
}

/** One index's line on its store's page. */
export interface PageIndex {
  name: string;
  documents: number | null;
  size_bytes: number | null;
  /** Its first vector field in words, '' without one. */
  vectors: string;
  vector_fields: string[];
  /** Documents without a vector, which vector search never finds. */
  missing: number;
  /** What its graphs need in memory over every copy, in bytes; null when it can't be told. */
  memory: number | null;
  text_field: string;
  created: string | null;
  status: { label: string; tone: string; why: string };
}

/** The strip's numbers, over every index. */
export interface StoreNumbers {
  indexes: number;
  vector_indexes: number;
  documents: number;
  size_bytes: number;
  missing: number;
  vector_memory: number | null;
  /** What the data nodes can hold; null on Serverless, which manages its own memory. */
  knn_memory: number | null;
  health: string;
}

/** One line of how something is set up. */
export interface PageSetting {
  label: string;
  value: string;
}

/** What it costs a month, in words too, and the collections it shares that with. */
export interface StoreCost {
  monthly: number | null;
  note: string;
  shares_with: string[];
}

/** GET /api/opensearch/store: the page of one domain or collection. */
export interface StorePage {
  store: PageStore;
  read_at: string;
  verdict: StoreVerdict;
  /** null when its indexes couldn't be read from here; `unread` then says why. */
  numbers: StoreNumbers | null;
  indexes: PageIndex[];
  findings: PageFinding[];
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  passing: string[];
  cost: StoreCost;
  cost_parts: { label: string; monthly: number | null }[];
  capacity: ServerlessCapacity | null;
  settings: PageSetting[];
  unread: Part[];
  notes: string[];
}

/** One vector field of an index, and the Bedrock models whose vectors fit it. */
export interface PageVector {
  path: string;
  dimension: number | null;
  engine: string;
  similarity: string;
  graph: string;
  compression: string;
  documents: number | null;
  memory: number | null;
  nested_in: string;
  score_meaning: string;
  models: { id: string; label: string }[];
  /** The one used when none is picked; '' when there's no saying which made the vectors. */
  usual_model: string;
}

/** A field a filter can use, with a condition on it as the filter box takes it. */
export interface FilterField {
  path: string;
  kind: string;
  has_exact: boolean;
  example: string;
}

/** GET /api/opensearch/index: one index. */
export interface IndexPage {
  index: PageIndex;
  verdict: StoreVerdict;
  shards: string;
  vectors: PageVector[];
  filters: FilterField[];
  findings: PageFinding[];
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  /** A k-NN search as Python to copy; '' for an index without vectors. */
  query: string;
  mapping: Record<string, unknown>;
  settings: PageSetting[];
  notes: string[];
}

/** How a sampled document's vector looks; '' when that can't be told. */
export type VectorState = "fine" | "missing" | "zeros" | "repeat" | "broken" | "";

/** One document's line in the sample. */
export interface PageDocument {
  id: string;
  text: string;
  source: string;
  fields: { name: string; value: string }[];
  state: VectorState;
}

/** What the vectors looked at are like. */
export interface VectorCheck {
  field: string;
  vectors: number;
  /** [dimensions, how many vectors have that many]. */
  dimensions: [number, number][];
  length_min: number | null;
  length_max: number | null;
  length_mean: number | null;
  missing: number;
  zeros: number;
  repeats: number;
  broken: number;
}

/** GET /api/opensearch/documents: a sample of an index's documents. */
export interface DocumentsPage {
  index: string;
  field: string;
  where: string;
  total: number | null;
  is_random: boolean;
  took_ms: number | null;
  verdict: StoreVerdict;
  documents: PageDocument[];
  states: Partial<Record<VectorState, number>>;
  check: VectorCheck | null;
  findings: PageFinding[];
}

/** GET /api/opensearch/document: one document whole, its vectors in a few words. */
export interface DocumentPage {
  index: string;
  id: string;
  text: string;
  source: string;
  fields: Record<string, unknown>;
  vectors: { field: string; dimensions: number; length: number | null; starts: (number | null)[] }[];
}

/** One document a search found; `share` is how full its bar is, 0 to 1. */
export interface SearchHit {
  rank: number;
  id: string;
  score: number;
  similarity: number | null;
  share: number;
  text: string;
  source: string;
  fields: { name: string; value: string }[];
}

/** GET /api/opensearch/search: the documents nearest to a question, or to another document. */
export interface StoreSearchPage {
  index: string;
  field: string;
  question: string;
  like: string;
  where: string;
  k: number;
  /** What's read back from a score: 'Cosine', 'Inner product', 'Squared L2 distance'. */
  similarity: string;
  verdict: StoreVerdict;
  hits: SearchHit[];
  findings: PageFinding[];
  embedding: { model: string; tokens: number | null; cost: number | null } | null;
  took_ms: number | null;
  seconds: number;
  python: string;
}
