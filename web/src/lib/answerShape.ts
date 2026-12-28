/**
 * An answer about code in the parts the editor shows it in, the pure side: its first sentence as the headline, what
 * else it opens with, a point per line it's about, and its sections to fold. An answer written another way keeps its
 * headline and stays ordinary markdown under it: nothing it says is left out.
 */

import type { InlineNode, MarkdownNode } from "../blocks/bedrockTypes";
import { type LineRange, linesNamed } from "./codeAsk";

/** One thing it says about a line: a short title, and what's under it. */
export interface AnswerPoint {
  /** The lines it's about; null for a point that names none. */
  lines: LineRange | null;
  title: InlineNode[];
  detail: MarkdownNode[];
}

/** A section with a heading, shown folded. */
export interface AnswerSection {
  title: InlineNode[];
  /** How many things it lists; 0 when it isn't a list. */
  count: number;
  nodes: MarkdownNode[];
}

export interface AnswerShape {
  headline: InlineNode[];
  /** The rest of the headline's paragraph. */
  sub: InlineNode[];
  /** What else comes before its first heading, points left out. */
  text: MarkdownNode[];
  /** The heading its points were under, [] for none. */
  pointsTitle: InlineNode[];
  points: AnswerPoint[];
  sections: AnswerSection[];
}

const HEADLINE_MOST = 180;
const SENTENCE_END = /[.!?](?=\s|$)/;
const ENDS_SENTENCE = /[.!?]\s*$/;
const LINE_PREFIX = /^\s*lines?\s+\d+(?:\s*(?:-|–|to)\s*\d+)?\s*[:–—-]\s*/i;
const LINE_SUFFIX = /\s+(?:on|at|in)\s+lines?\s+\d+(?:\s*(?:-|–|to)\s*\d+)?$/i;
/** At least this share of a list's items name a line of the file, for the list to be its points. */
const POINTS_SHARE = 0.5;

const SPACE_BEFORE_STOP = /\s+(?=[.,;:!?](?:\s|$))/g;

/** Inline nodes as plain words, without citations. */
export function wordsOf(nodes: InlineNode[]): string {
  return rawWords(nodes).replace(SPACE_BEFORE_STOP, "");
}

function rawWords(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      if (node.t === "text") return node.text;
      if (node.t === "mark") return "";
      if (node.t === "br") return " ";
      return rawWords(node.children);
    })
    .join("");
}

function textNode(text: string): InlineNode[] {
  return text ? [{ t: "text", text, cited: false }] : [];
}

/** Without the spaces a cut leaves at the start. */
function trimmedStart(nodes: InlineNode[]): InlineNode[] {
  const [first, ...rest] = nodes;
  if (first?.t === "br") return trimmedStart(rest);
  if (first?.t !== "text") return nodes;
  const text = first.text.trimStart();
  return text ? [{ ...first, text }, ...rest] : trimmedStart(rest);
}

function isBold(node: InlineNode): boolean {
  return node.t === "strong" || node.t === "strongem";
}

/** Some words cut after their first sentence, the citations that follow it kept with it. */
export function firstSentence(nodes: InlineNode[]): [InlineNode[], InlineNode[]] {
  for (const [index, node] of nodes.entries()) {
    if (node.t === "br") return [nodes.slice(0, index), trimmedStart(nodes.slice(index))];
    if (node.t === "text") {
      const end = SENTENCE_END.exec(node.text);
      if (!end) continue;
      const at = end.index + 1;
      const head: InlineNode[] = [...nodes.slice(0, index), { ...node, text: node.text.slice(0, at) }];
      return withCitations(head, [...textNode(node.text.slice(at)), ...nodes.slice(index + 1)]);
    }
    if (isBold(node) && ENDS_SENTENCE.test(wordsOf([node]))) {
      return withCitations(nodes.slice(0, index + 1), nodes.slice(index + 1));
    }
  }
  return [nodes, []];
}

/** Moves the citations right after a sentence into it. */
function withCitations(head: InlineNode[], rest: InlineNode[]): [InlineNode[], InlineNode[]] {
  const left = trimmedStart(rest);
  const [next, ...others] = left;
  if (next?.t === "mark") return withCitations([...head, next], others);
  return [head, left];
}

/** Bold runs as plain ones: a headline and a title have a weight of their own. */
function unbold(nodes: InlineNode[]): InlineNode[] {
  return nodes.flatMap((node) => (isBold(node) && "children" in node ? unbold(node.children) : [node]));
}

/** 'twice [1].' as 'twice. [1]': in a headline the stop reads better before a citation's button. */
function stopFirst(nodes: InlineNode[]): InlineNode[] {
  const last = nodes.at(-1);
  if (last?.t !== "text" || !/^\s*[.!?]$/.test(last.text)) return nodes;
  const before = nodes.slice(0, -1);
  const at = before.findLastIndex((node) => node.t !== "mark");
  const said = before[at];
  if (said?.t !== "text" || at === before.length - 1) return nodes;
  const ended = { ...said, text: `${said.text.trimEnd()}${last.text.trim()} ` };
  return [...before.slice(0, at), ended, ...before.slice(at + 1)];
}

function linesIn(nodes: InlineNode[], fileLines: number): LineRange | null {
  return linesNamed(wordsOf(nodes), fileLines).find((piece) => piece.lines)?.lines ?? null;
}

function linesInBlocks(blocks: MarkdownNode[], fileLines: number): LineRange | null {
  for (const block of blocks) {
    const lines = block.t === "p" ? linesIn(block.children, fileLines) : null;
    if (lines) return lines;
  }
  return null;
}

/** A title without 'Line 22: ' before it or ' on line 22' after it (its number shows beside it), or its last full stop. */
function tidyTitle(nodes: InlineNode[]): InlineNode[] {
  const tidied = [...nodes];
  const first = tidied[0];
  if (first?.t === "text") {
    const text = first.text.replace(LINE_PREFIX, "");
    const isCut = text !== first.text;
    tidied[0] = { ...first, text: isCut ? text.charAt(0).toUpperCase() + text.slice(1) : text };
  }
  return withoutStop(tidied);
}

function withoutStop(nodes: InlineNode[]): InlineNode[] {
  const last = nodes.at(-1);
  if (last?.t !== "text") return nodes;
  const text = last.text
    .replace(/\.\s*$/, "")
    .trimEnd()
    .replace(LINE_SUFFIX, "");
  const before = nodes.slice(0, -1);
  return text ? [...before, { ...last, text }] : withoutStop(before);
}

/** A list's item as a point: its first sentence the title, its citations moved under it, where they can be clicked. */
function pointOf(item: MarkdownNode[], fileLines: number): AnswerPoint | null {
  const [first, ...others] = item;
  if (first?.t !== "p") return null;
  const [sentence, rest] = firstSentence(first.children);
  const words = unbold(sentence);
  const marks = words.filter((node) => node.t === "mark");
  const title = tidyTitle(words.filter((node) => node.t !== "mark"));
  if (!wordsOf(title).trim()) return null;
  const under = [...rest, ...(rest.length && marks.length ? textNode(" ") : []), ...marks];
  const detail: MarkdownNode[] = under.length ? [{ t: "p", children: under }, ...others] : others;
  return { lines: linesIn(sentence, fileLines) ?? linesInBlocks(detail, fileLines), title, detail };
}

/** A list as points, or null when it's an ordinary list: one that mostly doesn't say which line it's about. */
function pointsOf(node: MarkdownNode | undefined, fileLines: number): AnswerPoint[] | null {
  if (node?.t !== "list" || !node.items.length) return null;
  const points = node.items.map((item) => pointOf(item, fileLines));
  const named = points.filter((point) => point?.lines).length;
  if (points.includes(null) || named < node.items.length * POINTS_SHARE) return null;
  return points as AnswerPoint[];
}

/** The nodes before the first heading, then a part per heading; deeper headings stay in the part they're under. */
function parted(nodes: MarkdownNode[]): {
  lead: MarkdownNode[];
  parts: { title: InlineNode[]; nodes: MarkdownNode[] }[];
} {
  const levels = nodes.flatMap((node) => (node.t === "h" ? [node.level] : []));
  const top = Math.min(...levels);
  const lead: MarkdownNode[] = [];
  const parts: { title: InlineNode[]; nodes: MarkdownNode[] }[] = [];
  for (const node of nodes) {
    if (node.t === "hr") continue;
    if (node.t === "h" && node.level === top) parts.push({ title: node.children, nodes: [] });
    else (parts.at(-1)?.nodes ?? lead).push(node);
  }
  return { lead, parts };
}

function sectionOf({ title, nodes }: { title: InlineNode[]; nodes: MarkdownNode[] }): AnswerSection {
  const only = nodes.length === 1 ? nodes[0] : undefined;
  return { title: unbold(title), count: only?.t === "list" ? only.items.length : 0, nodes };
}

/** An answer's markdown in its parts, for a file of `fileLines` lines. */
export function shapeOf(nodes: MarkdownNode[], fileLines: number): AnswerShape {
  const { lead, parts } = parted(nodes);
  const [first, ...others] = lead;
  const [sentence, rest] = first?.t === "p" ? firstSentence(first.children) : [[], []];
  const isHeadline = sentence.length > 0 && wordsOf(sentence).length <= HEADLINE_MOST;
  const after = isHeadline ? others : lead;

  const at = after.findIndex((node) => pointsOf(node, fileLines));
  const inLead = pointsOf(after[at], fileLines);
  const under = inLead ? -1 : parts.findIndex((part) => pointsOf(part.nodes[0], fileLines));
  const inPart = parts[under];
  return {
    headline: isHeadline ? stopFirst(unbold(sentence)) : [],
    sub: isHeadline ? rest : [],
    text: [...after.filter((_, index) => index !== at), ...(inPart?.nodes.slice(1) ?? [])],
    pointsTitle: inPart ? unbold(inPart.title) : [],
    points: inLead ?? pointsOf(inPart?.nodes[0], fileLines) ?? [],
    sections: parts.filter((_, index) => index !== under).map(sectionOf),
  };
}

/** What an answer says in a line, for the one it folds to. */
export function headlineWords(shape: AnswerShape): string {
  if (shape.headline.length) return wordsOf(shape.headline).trim();
  const first = shape.text[0];
  return first?.t === "p" ? wordsOf(first.children).trim() : "";
}

/** The lines an answer is about when its question named none: from its first point's to its last's. */
export function pointsSpan(points: AnswerPoint[]): LineRange | null {
  const named = points.flatMap(({ lines }) => (lines ? [lines] : []));
  if (!named.length) return null;
  return {
    first: Math.min(...named.map(({ first }) => first)),
    last: Math.max(...named.map(({ last }) => last)),
  };
}
