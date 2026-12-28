/**
 * What a page says about itself, for the agent's panel beside it: one sentence with its tone, and the rest of what's
 * worth telling the model (the verdict's detail, the first findings, the lines that need a look). Every word comes from
 * what the page already shows. Also the things on a page that can be pointed at (`askable`), and which of them an
 * answer's citation is about (`thingsCited`), so the panel can light them.
 */

import type { RunStatus } from "../api/types";
import type { FocusPart } from "./askFocus";
import { FAILING } from "./runs";

export interface Says {
  text: string;
  /** The rest, for the model alone. */
  more: string;
  /** 'bad', 'warn', 'ok', or ''. */
  tone: string;
}

const FINDINGS_TOLD = 3;
const LINES_TOLD = 5;

/** A text as a sentence: tidied, with a full stop unless it ends in a mark of its own. */
function sentenceOf(text: string): string {
  const tidy = text.replace(/\s+/g, " ").trim();
  return !tidy || /[.!?:]$/.test(tidy) ? tidy : `${tidy}.`;
}

function joined(texts: string[]): string {
  return texts.map(sentenceOf).filter(Boolean).join(" ");
}

/** What a verdict says: its headline, then its detail and the first problems for the model. */
export function verdictSays(
  verdict: { headline: string; detail: string; tone: string },
  findings: { message: string }[] = [],
): Says {
  const first = findings.slice(0, FINDINGS_TOLD).map((finding) => finding.message);
  return { text: sentenceOf(verdict.headline), more: joined([verdict.detail, ...first]), tone: verdict.tone };
}

/** A line of a list, as far as each list has it. */
export interface ListedLine {
  name: string;
  tone: string;
  headline?: string | undefined;
  why?: string | undefined;
  status?: string | undefined;
}

function lineSays(line: ListedLine): string {
  const said = line.headline || line.why || line.status || "";
  return !said || said.includes(line.name) ? sentenceOf(said) : sentenceOf(`${line.name}: ${said}`);
}

/** What a list says: the worst line's problem and how many need a look; null before there's a line to read. */
export function listSays(lines: ListedLine[], many: string): Says | null {
  if (!lines.length) return null;
  const bad = lines.filter((line) => line.tone === "bad");
  const troubled = [...bad, ...lines.filter((line) => line.tone === "warn")];
  const worst = troubled[0];
  if (!worst) return { text: `Nothing stands out in these ${lines.length} ${many}.`, more: "", tone: "ok" };
  const how = lines.length === 1 ? "" : `${troubled.length} of ${lines.length} ${many} need a look.`;
  const others = troubled.slice(1, LINES_TOLD).map(lineSays);
  return { text: joined([lineSays(worst), how]), more: joined(others), tone: worst.tone };
}

interface RunLine {
  status: RunStatus;
  error: { summary: string } | null;
}

/** What the runs a Logs tab read say: how many failed, and with what; null when it read none. */
export function runsSays(runs: RunLine[]): Says | null {
  if (!runs.length) return null;
  const many = runs.length === 1 ? "The one run read" : `the ${runs.length} runs read`;
  const failed = runs.filter((run) => FAILING.has(run.status));
  if (!failed.length)
    return { text: runs.length === 1 ? `${many} worked.` : `None of ${many} failed.`, more: "", tone: "ok" };
  const errors = [...new Set(failed.map((run) => run.error?.summary ?? "").filter(Boolean))];
  const how = runs.length === 1 ? `${many} failed` : `${failed.length} of ${many} failed`;
  const said = errors.length === 1 ? `${how}: ${errors[0]}` : how;
  return { text: sentenceOf(said), more: errors.length > 1 ? joined(errors.slice(0, LINES_TOLD)) : "", tone: "bad" };
}

/** A thing on the page that can be pointed at: its part of a question, and what to call it ('run', 'table'). */
export interface Askable {
  part: FocusPart;
  what: string;
}

const ASKABLE_TEXT_MOST = 60;

/** The attribute that makes a row one that can be pointed at; spread on its element. */
export function askable(what: string, value: string, { key = what, text = value } = {}): { "data-ask": string } {
  const short = text.length > ASKABLE_TEXT_MOST ? `${text.slice(0, ASKABLE_TEXT_MOST - 1)}…` : text;
  return { "data-ask": JSON.stringify({ what, part: { key, value, text: short } }) };
}

/** The attribute read back, null when it isn't one of ours. */
export function readAskable(text: string | null | undefined): Askable | null {
  if (!text) return null;
  try {
    const { what, part } = JSON.parse(text) as Askable;
    return what && part?.key && part.value ? { what, part } : null;
  } catch {
    return null;
  }
}

/** The most rows a citation lights: a call that read them all points at none. */
const LIT_MOST = 3;

function holds(text: string, value: string): boolean {
  return text.includes(`'${value}'`) || text.includes(`"${value}"`);
}

/**
 * The things on the page a cited call is about: the ones its arguments name, else the few its result holds. None when it
 * holds more than a few, since lighting every row says nothing.
 */
export function thingsCited(call: { call: string; result: unknown }, onPage: string[]): string[] {
  const values = [...new Set(onPage)];
  const named = values.filter((value) => holds(call.call, value));
  if (named.length) return named.slice(0, LIT_MOST);
  const result = JSON.stringify(call.result) ?? "";
  const found = values.filter((value) => holds(result, value));
  return found.length <= LIT_MOST ? found : [];
}
