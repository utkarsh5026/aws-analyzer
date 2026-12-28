/**
 * Why answers aren't right, as the page says it: what each cause means, whose it is and what to do about it, how the
 * causes add up over a test, and what the questions made of each fact. Pure.
 */

import type { Cause, Fact, Slip } from "./api";
import { type Item, plural, type Test, type Tone, VERDICTS } from "./test";

export type Owner = "model" | "tools" | "test" | "nobody";

export const OWNERS: Record<Owner, { name: string; blames: string }> = {
  model: { name: "The model", blames: "the model's doing" },
  tools: { name: "The tools", blames: "down to the tools" },
  test: { name: "The test itself", blames: "down to the test itself" },
  nobody: { name: "Not traced", blames: "not traced" },
};

interface Meaning {
  label: string;
  owner: Owner;
  /** What to do when several answers go wrong this way. */
  next: string;
  /** Which link broke: from the account to the tools, or from the tools to the answer. */
  breaks: "reading" | "saying" | null;
}

/** Every cause, the ones that say the most first: an answer with several is counted under its first. */
export const CAUSES: Record<Cause, Meaning> = {
  no_answer: { label: "It failed", owner: "model", breaks: null, next: "Fix the error it stopped with first." },
  made_up: {
    label: "Made up",
    owner: "model",
    breaks: "saying",
    next: "Nothing it read says this. Try a stronger model to answer.",
  },
  misread: {
    label: "Took the wrong value",
    owner: "model",
    breaks: "saying",
    next: "Two values sit close together in a tool's result. Name them more plainly there, or try a stronger model.",
  },
  worked_out: {
    label: "Worked it out itself",
    owner: "model",
    breaks: "saying",
    next: "Have the tool return this number ready-made, so the model copies it.",
  },
  other_window: {
    label: "Read another time window",
    owner: "model",
    breaks: "reading",
    next: "Look at the since= or days= it passed. The tool's description may need to say how to give the window.",
  },
  vague: {
    label: "The question names no time window",
    owner: "test",
    breaks: "reading",
    next: "Don't hold these against the agent: the question left it open.",
  },
  disagree: {
    label: "The tool says otherwise",
    owner: "tools",
    breaks: "reading",
    next: "The agent repeated its tool. Compare the tool's value with the fact, and fix or explain the one that's off.",
  },
  no_look: {
    label: "Never looked",
    owner: "model",
    breaks: "reading",
    next: "It answered without a tool call. Check that the model you use can call tools.",
  },
  read_failed: {
    label: "A read failed or stopped early",
    owner: "tools",
    breaks: "reading",
    next: "Give the missing permission, or raise the agent's limits.",
  },
  wrong_tool: {
    label: "Used the wrong tool",
    owner: "model",
    breaks: "reading",
    next: "A tool can return this. Its description should say so more plainly.",
  },
  not_returned: {
    label: "No tool returned it",
    owner: "tools",
    breaks: "reading",
    next: "The agent may have no way to know this. Have a tool return it.",
  },
  left_out: {
    label: "Left out",
    owner: "model",
    breaks: "saying",
    next: "It had this and didn't say it. Lists it cuts short are the usual reason.",
  },
  untraced: {
    label: "Not traced",
    owner: "nobody",
    breaks: null,
    next: "Only words differ, with no number or name to follow. Read these yourself.",
  },
  marker: {
    label: "The marker may be wrong",
    owner: "test",
    breaks: null,
    next: "The answer seems to say it after all. Have a stronger model mark.",
  },
  unsettled: {
    label: "The marker couldn't settle it",
    owner: "test",
    breaks: null,
    next: "Read these yourself, or have a stronger model mark.",
  },
};

const ORDER = Object.keys(CAUSES) as Cause[];

/** The cause an answer is counted under, null for one that's right or not marked. */
export function mainCause({ slips }: Item): Cause | null {
  return ORDER.find((cause) => slips.some((slip) => slip.cause === cause)) ?? null;
}

export interface CauseCount {
  cause: Cause;
  items: Item[];
}

/** Each cause with the answers counted under it, the commonest first. */
export function byCause(items: Item[]): CauseCount[] {
  const found = ORDER.map((cause) => ({ cause, items: items.filter((item) => mainCause(item) === cause) }));
  return found.filter((each) => each.items.length).sort((a, b) => b.items.length - a.items.length);
}

/** How many answers went wrong at whose hands, most first. */
export function byOwner(items: Item[]): { owner: Owner; count: number }[] {
  const counts = new Map<Owner, number>();
  for (const { cause, items: found } of byCause(items)) {
    const { owner } = CAUSES[cause];
    counts.set(owner, (counts.get(owner) ?? 0) + found.length);
  }
  return [...counts].map(([owner, count]) => ({ owner, count })).sort((a, b) => b.count - a.count);
}

/** Where to look first, in a sentence. */
export function blameLine(items: Item[]): string {
  const owners = byOwner(items);
  const [first] = owners;
  if (!first) return "";
  const all = owners.reduce((sum, each) => sum + each.count, 0);
  const { blames } = OWNERS[first.owner];
  if (first.count === all) {
    if (all === 1) return `The one that isn't right is ${blames}.`;
    return `${all === 2 ? "Both" : `All ${all}`} that aren't right are ${blames}.`;
  }
  const parts = owners.map(({ owner, count }) => `${count} ${count === 1 ? "is" : "are"} ${OWNERS[owner].blames}`);
  return `Of ${plural(all, "answer", "answers")} that aren't right, ${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}.`;
}

export interface FactUse {
  number: number;
  /** What the answer made of the points that rest on the fact, null until it's marked. */
  tone: Tone | null;
  label: string;
}

const POINT_TONES = { stated: "right", missing: "part", unsure: "part", wrong: "wrong" } as const;
const TONE_WORDS: Record<Tone, string> = { right: "said it", part: "didn't say it", wrong: "said otherwise" };
const WORST: Tone[] = ["wrong", "part", "right"];

function useOf(fact: Fact, { question, mark }: Item): FactUse | null {
  const resting = question.points.flatMap((point, place) => (point.facts.includes(fact.key) ? [place] : []));
  const isContradicted = mark?.wrong_claims.some((claim) => claim.fact === fact.key) ?? false;
  if (!resting.length && !isContradicted) return null;
  const { number } = question;
  if (!mark) return { number, tone: null, label: "not marked yet" };
  if (mark.verdict === "failed") return { number, tone: "wrong", label: VERDICTS.failed.label.toLowerCase() };
  const tones: Tone[] = resting.map((place) => POINT_TONES[mark.points[place]?.verdict ?? "unsure"]);
  if (isContradicted) tones.push("wrong");
  const tone = WORST.find((each) => tones.includes(each)) ?? "part";
  return { number, tone, label: TONE_WORDS[tone] };
}

export interface FactLine {
  fact: Fact;
  now: string;
  uses: FactUse[];
}

/** The facts by what they're about, each with the questions that rest on it. `onlyAsked` leaves out the ones nobody asked. */
export function factGroups(test: Test, onlyAsked: boolean): { about: string; lines: FactLine[] }[] {
  const groups = new Map<string, FactLine[]>();
  for (const fact of test.sheet?.facts ?? []) {
    const uses = test.items.flatMap((item) => useOf(fact, item) ?? []);
    if (onlyAsked && !uses.length) continue;
    const now = test.moved[fact.key] ?? "";
    groups.set(fact.about, [...(groups.get(fact.about) ?? []), { fact, now: now === fact.says ? "" : now, uses }]);
  }
  return [...groups].map(([about, lines]) => ({ about, lines }));
}

export interface Piece {
  text: string;
  isValue: boolean;
}

/** A text cut where it states one of the values, whole ones only: "50 of 1,673" doesn't hold 5. */
export function piecesOf(text: string, values: string[]): Piece[] {
  const written = values.map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s*"));
  if (!written.length) return [{ text, isValue: false }];
  written.sort((a, b) => b.length - a.length);
  const wanted = new RegExp(`(?<![\\w.,-])(${written.join("|")})(?![\\w-]|[.,]\\d)`, "gi");
  return text
    .split(wanted)
    .map((piece, place) => ({ text: piece, isValue: place % 2 === 1 }))
    .filter((piece) => piece.text);
}

/** What the slip is about, as the test states it: the point, or the fact another claim goes against. */
export function truthBehind(slip: Slip, item: Item, test: Test): { says: string; keys: string[] } {
  const point = item.question.points[slip.point - 1];
  if (point) return { says: point.says, keys: point.facts };
  const fact = test.sheet?.facts.find((each) => each.key === item.mark?.wrong_claims[slip.claim]?.fact);
  return { says: "", keys: fact ? [fact.key] : [] };
}

/** The answer's words a slip is about, '' when it said nothing. */
export function saidIn(slip: Slip, { mark }: Item): string {
  return (slip.point ? mark?.points[slip.point - 1]?.quote : mark?.wrong_claims[slip.claim]?.quote) ?? "";
}
