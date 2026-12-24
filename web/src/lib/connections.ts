/**
 * The pure side of the connection maps (a knowledge base's Connections tab and the region's): what lights up with the
 * thing pointed at, where what it opens is, the checks' news put on the map, and the wires' curves.
 */

import type {
  ConnectionChecks,
  ConnectionNode,
  ConnectionWire,
  NodeNews,
  Opening,
  RoleCheck,
} from "../api/connections";
import { bedrockPage, MODELS_PAGE } from "./bedrock";
import { browseRoute } from "./folder";
import { FILES_TAB, kbPage } from "./kbPages";
import { functionPage } from "./pages";
import { DOCUMENTS_TAB, INDEXES_TAB, storePage } from "./storePage";
import type { Curve } from "./traffic";
import { wirePath } from "./traffic";

export const STORE_KEY = "store";
export const INDEX_KEY = "index";
export const ROLE_KEY = "role";
/** How a wire between two things in one column is drawn: straight down, or round the right side. */
const ROUND = 18;

/** Where an opening goes: an address of the page, or the AWS console's. `kb` is the knowledge base the map is about. */
export function openingAddress(opening: Opening, kb: string): string {
  const { kind, target, options } = opening;
  const { tab = "", ...others } = options;
  switch (kind) {
    case "bucket":
      return browseRoute({ uri: target });
    case "store":
      return storePage(target);
    case "index":
      return storePage(target, INDEXES_TAB, options);
    case "documents":
      return storePage(target, DOCUMENTS_TAB, options);
    case "function":
      return functionPage(target, tab, others);
    case "kb":
      return kbPage(target, tab);
    case "models":
      return bedrockPage(MODELS_PAGE, { q: target });
    case "tab":
      return kbPage(kb, target, options);
    default:
      return target;
  }
}

/** The database and its index are one place on the wires: a path that reaches one reaches both. */
function placeOf(key: string): string {
  return key === INDEX_KEY ? STORE_KEY : key;
}

function follow(key: string, next: Map<string, string[]>): Set<string> {
  const seen = new Set([key]);
  const waiting = [key];
  for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
    for (const each of next.get(at) ?? []) {
      if (seen.has(each)) continue;
      seen.add(each);
      waiting.push(each);
    }
  }
  return seen;
}

function grouped(wires: ConnectionWire[], from: "start" | "end", to: "start" | "end"): Map<string, string[]> {
  const next = new Map<string, string[]>();
  for (const wire of wires) next.set(wire[from], [...(next.get(wire[from]) ?? []), wire[to]]);
  return next;
}

/** Everything on the way to and from a thing: what feeds it, and what it feeds, but not what its neighbours feed. */
export function pathThrough(key: string, wires: ConnectionWire[]): Set<string> {
  const place = placeOf(key);
  const lit = new Set([
    ...follow(place, grouped(wires, "start", "end")),
    ...follow(place, grouped(wires, "end", "start")),
  ]);
  if (lit.has(STORE_KEY)) lit.add(INDEX_KEY);
  return lit;
}

const NAMES_THE_STORE = new Set(["store", "index", "documents"]);

function told(node: ConnectionNode, news: NodeNews | undefined, storeName: string): ConnectionNode {
  const opens = storeName
    ? node.opens.map((each) => (NAMES_THE_STORE.has(each.kind) ? { ...each, target: storeName } : each))
    : node.opens;
  if (!news) return { ...node, opens };
  return {
    ...node,
    opens,
    name: news.name || node.name,
    note: news.note || node.note,
    tone: news.tone || node.tone,
    facts: [...node.facts, ...news.facts],
  };
}

/** The map's things with what the checks found out about them. */
export function withNews(nodes: ConnectionNode[], checks: ConnectionChecks | null): ConnectionNode[] {
  if (!checks) return nodes;
  const news = new Map(checks.news.map((each) => [each.key, each]));
  const storeName = news.get(STORE_KEY)?.name ?? "";
  return nodes.map((node) => told(node, news.get(node.key), storeName));
}

/** What the role's permissions come to, in a few words. */
export function roleWords(checks: RoleCheck[]): string {
  const denied = checks.filter((check) => check.decision === "denied").length;
  const unknown = checks.filter((check) => check.decision === "unknown").length;
  if (denied) return `${denied} of the ${checks.length} things it needs ${denied === 1 ? "isn't" : "aren't"} allowed`;
  if (unknown)
    return `${checks.length - unknown} of the ${checks.length} things it needs are allowed, the rest not known`;
  return `its policies allow the ${checks.length} things it needs`;
}

/** A card's place on the map, in pixels from the map's corner. */
export interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function middleOf(rect: Rect): number {
  return (rect.top + rect.bottom) / 2;
}

function isSameColumn(from: Rect, to: Rect): boolean {
  return to.left < from.right && from.left < to.right;
}

/** The curve from the right of one card to the left of another, or null when they're in one column. */
export function curveBetween(from: Rect, to: Rect): Curve | null {
  if (isSameColumn(from, to)) return null;
  return { startX: from.right, startY: middleOf(from), endX: to.left, endY: middleOf(to) };
}

/** The SVG path of a wire. In one column it goes straight down, or `isRound` the right side past what's between. */
export function wireBetween(from: Rect, to: Rect, isRound: boolean): string {
  const curve = curveBetween(from, to);
  if (curve) return wirePath(curve);
  if (!isRound) {
    const x = (Math.max(from.left, to.left) + Math.min(from.right, to.right)) / 2;
    return `M${x} ${from.bottom}V${to.top}`;
  }
  const outside = Math.max(from.right, to.right) + ROUND;
  return `M${from.right} ${middleOf(from)}C${outside} ${middleOf(from)} ${outside} ${middleOf(to)} ${to.right} ${middleOf(to)}`;
}

/** A way of looking at the region's map: what it keeps lit. */
export interface RegionView {
  key: string;
  label: string;
  keys: Set<string>;
}

/** The region's map as it can be looked at: what's broken, what nothing uses and what's shared, when there's any. */
export function regionViews(nodes: ConnectionNode[], wires: ConnectionWire[]): RegionView[] {
  const isBroken = nodes.filter((node) => node.tone === "bad").map((node) => node.key);
  const isUnused = nodes.filter((node) => node.lane === "store" && !node.users.length).map((node) => node.key);
  const isShared = nodes.filter((node) => node.users.length > 1).map((node) => node.key);
  return [
    { key: "broken", label: "What's broken", keys: new Set(isBroken) },
    { key: "unused", label: "Unused", keys: new Set(isUnused) },
    { key: "shared", label: "Shared", keys: new Set(isShared.flatMap((key) => [...pathThrough(key, wires)])) },
  ].filter((view) => view.keys.size > 0);
}

/** The address of a file followed into the index, on the Files tab. */
export function followFile(kb: string, file: string, chunk = 0): string {
  return kbPage(kb, FILES_TAB, { file, follow: "1", chunk: chunk ? String(chunk + 1) : "" });
}

/** The chunk an address names, by its place from 0, kept within the chunks there are. */
export function chunkOf(args: Record<string, string>, count: number): number {
  const asked = Number.parseInt(args.chunk ?? "", 10) - 1;
  return Number.isInteger(asked) && asked >= 0 && asked < count ? asked : 0;
}
