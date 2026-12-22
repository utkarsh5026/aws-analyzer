/**
 * A conversation on the Chat page as a file to keep: Markdown to read or share (each question, its answer with its
 * [n] citations and the sources they name; a search's passages whole), or JSON to work on in code. Pure: the page
 * already holds every turn, so nothing is asked of the server.
 */

import type { ChatTurn } from "../api/chat";
import type { Hit, Source } from "../blocks/bedrockTypes";
import { sourceName, turnFacts, turnParts } from "./chat";

export type ChatFormat = "markdown" | "json";

const EXTENSIONS: Record<ChatFormat, string> = { markdown: "md", json: "json" };
const JSON_INDENT = 2;
const DAY_LENGTH = "2026-12-22".length;

function passageText(parts: Hit[]): string {
  return parts.map((part) => part.text).join("");
}

function quoted(text: string): string {
  return text
    .trim()
    .split("\n")
    .map((line) => `> ${line}`.trimEnd())
    .join("\n");
}

function day(now: Date): string {
  return now.toISOString().slice(0, DAY_LENGTH);
}

function kbNames(turns: ChatTurn[]): string {
  return [...new Set(turns.map((turn) => turn.kb.name))].join(", ");
}

/** '2 questions', '1 question'. */
export function questionCount(turns: ChatTurn[]): string {
  return `${turns.length} ${turns.length === 1 ? "question" : "questions"}`;
}

function sourceLine(source: Source): string {
  const where = source.uri ? ` (\`${source.uri}\`)` : "";
  return `- [${source.number}] ${sourceName(source)}${where}`;
}

function sourcesSection(turn: ChatTurn, sources: Source[]): string[] {
  if (!sources.length) return turn.retrieve_only ? ["No passage matches this question."] : [];
  if (!turn.retrieve_only) return ["**Sources**", sources.map(sourceLine).join("\n")];
  return sources.flatMap((source) => [sourceLine(source), quoted(passageText(source.parts))]);
}

function turnMarkdown(turn: ChatTurn, index: number): string {
  const { sources } = turnParts(turn.report);
  const answer = turn.retrieve_only ? [] : [turn.marked.trim()];
  return [
    `## Question ${index + 1}`,
    quoted(turn.question),
    ...answer,
    ...sourcesSection(turn, sources),
    `*${turnFacts(turn).join(" · ")}*`,
  ].join("\n\n");
}

/** The conversation as Markdown. */
export function chatMarkdown(turns: ChatTurn[], now: Date): string {
  const head = `# Chat with ${kbNames(turns)}\n\n${questionCount(turns)}, saved ${day(now)}`;
  return `${[head, ...turns.map(turnMarkdown)].join("\n\n")}\n`;
}

function sourceRecord(source: Source) {
  const { number, name, page, uri, score } = source;
  return { number, name, page, uri, score, text: passageText(source.parts) };
}

function turnRecord(turn: ChatTurn) {
  return {
    question: turn.question,
    kind: turn.retrieve_only ? "search" : "answer",
    answer: turn.retrieve_only ? null : turn.text,
    knowledge_base: turn.kb,
    model: turn.model || null,
    grounded: turn.grounded,
    estimated_cost: turn.cost,
    seconds: turn.seconds,
    settings: turn.settings,
    sources: turnParts(turn.report).sources.map(sourceRecord),
  };
}

/** The conversation as JSON: a record per question, each passage with its text. */
export function chatJson(turns: ChatTurn[], now: Date): string {
  return `${JSON.stringify({ saved: now.toISOString(), turns: turns.map(turnRecord) }, null, JSON_INDENT)}\n`;
}

/** What the file is called: 'support-docs-chat-2026-12-22.md'. */
export function chatFileName(turns: ChatTurn[], format: ChatFormat, now: Date): string {
  const kb = (turns[0]?.kb.name ?? "").replace(/[^\w.-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  return `${kb || "knowledge-base"}-chat-${day(now)}.${EXTENSIONS[format]}`;
}
