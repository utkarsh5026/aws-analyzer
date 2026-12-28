/**
 * A test as the page draws it, built from its events one at a time (`applyEvent`), so a page that watched from the start
 * and one opened later show the same. Every moment is in seconds since the test started. Pure.
 */

import type {
  Answer,
  Call,
  Fact,
  LabEvent,
  Mark,
  MarkerCheck,
  Point,
  Question,
  Sheet,
  Slip,
  TestState,
  Verdict,
} from "./api";

/** One thing the agent did: a thought in its words, or a tool call. */
export interface Step {
  key: string;
  from: number;
  /** null while the call runs. */
  to: number | null;
  text: string;
  call: Call | null;
}

export interface Item {
  question: Question;
  writtenAt: number;
  askedAt: number | null;
  answeredAt: number | null;
  markedAt: number | null;
  steps: Step[];
  answer: Answer | null;
  mark: Mark | null;
  /** Why it isn't right, when it isn't. */
  slips: Slip[];
}

export interface Test {
  state: TestState;
  reading: string;
  sheet: Sheet | null;
  sheetAt: number | null;
  /** How many questions are being written, 0 until it's known. */
  planned: number;
  items: Item[];
  thrownAway: { text: string; why: string }[];
  marker: MarkerCheck | null;
  /** What facts that have moved since say now, by key. */
  moved: Record<string, string>;
  /** null when a price isn't known, undefined before anything was asked. */
  cost: number | null | undefined;
  problem: string;
  endedAt: number | null;
}

export const EMPTY_TEST: Test = {
  state: "running",
  reading: "",
  sheet: null,
  sheetAt: null,
  planned: 0,
  items: [],
  thrownAway: [],
  marker: null,
  moved: {},
  cost: undefined,
  problem: "",
  endedAt: null,
};

export type Stage = "waiting" | "answering" | "marking" | "marked";

export function stageOf(item: Item): Stage {
  if (item.mark) return "marked";
  if (item.answeredAt !== null) return "marking";
  return item.askedAt === null ? "waiting" : "answering";
}

function change(test: Test, number: number, changed: (item: Item) => Partial<Item>): Test {
  const items = test.items.map((item) => (item.question.number === number ? { ...item, ...changed(item) } : item));
  return { ...test, items };
}

function withStep(steps: Step[], at: number, text: string, call: Call | undefined): Step[] {
  if (!call) return text ? [...steps, { key: `said-${steps.length}`, from: at, to: at, text, call: null }] : steps;
  const to = call.state === "running" ? null : at;
  if (steps.some((step) => step.key === call.key)) {
    return steps.map((step) => (step.key === call.key ? { ...step, to, call } : step));
  }
  return [...steps, { key: call.key, from: at, to, text: "", call }];
}

function withQuestion(test: Test, question: Question, at: number): Test {
  const item: Item = {
    question,
    writtenAt: at,
    askedAt: null,
    answeredAt: null,
    markedAt: null,
    steps: [],
    answer: null,
    mark: null,
    slips: [],
  };
  return { ...test, items: [...test.items, item].sort((a, b) => a.question.number - b.question.number) };
}

/** The test after one more of its events. */
export function applyEvent(test: Test, event: LabEvent): Test {
  const { at } = event;
  switch (event.kind) {
    case "reading":
      return { ...test, reading: event.data.text };
    case "facts":
      return { ...test, sheet: event.data, sheetAt: at };
    case "writing":
      return { ...test, planned: event.data.count };
    case "turned_down":
      return { ...test, thrownAway: [...test.thrownAway, event.data] };
    case "question":
      return withQuestion(test, event.data, at);
    case "asking":
      return change(test, event.data.number, () => ({ askedAt: at }));
    case "step": {
      const { text, call } = event.data.step;
      return change(test, event.data.number, (item) => ({ steps: withStep(item.steps, at, text, call) }));
    }
    case "answered":
      return change(test, event.data.number, () => ({ answer: event.data.answer, answeredAt: at }));
    case "marked":
      return change(test, event.data.number, () => {
        const { mark, slips } = event.data;
        return { mark, slips, markedAt: at };
      });
    case "diagnosed":
      return change(test, event.data.number, () => ({ slips: event.data.slips }));
    case "moved":
      return { ...test, moved: Object.fromEntries(event.data.facts.map((fact) => [fact.key, fact.says])) };
    case "marker":
      return { ...test, marker: event.data };
    case "cost":
      return { ...test, cost: event.data.usd };
    case "limit":
    case "problem":
      return { ...test, problem: event.data.text };
    case "ended":
      return { ...test, state: event.data.state, endedAt: at };
    default:
      return test;
  }
}

export const VERDICT_ORDER: Verdict[] = ["right", "partly", "missed", "unsure", "wrong", "failed"];

export type Tone = "right" | "part" | "wrong";

export const VERDICTS: Record<Verdict, { label: string; tone: Tone; means: string }> = {
  right: { label: "Right", tone: "right", means: "It says everything a right answer says, and nothing untrue." },
  partly: { label: "Incomplete", tone: "part", means: "What it says is right, but it left something out." },
  missed: { label: "Missed it", tone: "part", means: "Nothing in it is untrue, but it doesn't answer the question." },
  wrong: { label: "Wrong", tone: "wrong", means: "It says something the account contradicts." },
  unsure: { label: "Check it", tone: "part", means: "The marker couldn't settle it, so read this one yourself." },
  failed: { label: "No answer", tone: "wrong", means: "The agent failed before it answered." },
};

const KINDS: Record<string, string> = {
  look_up: "Look up",
  diagnose: "Find out why",
  compare: "Compare",
  advise: "What to fix",
  trap: "Trap",
};

export const kindLabel = (kind: string) => KINDS[kind] ?? kind;

export type Counts = Partial<Record<Verdict, number>>;

export function countVerdicts(items: Item[]): Counts {
  const counts: Counts = {};
  for (const { mark } of items) if (mark) counts[mark.verdict] = (counts[mark.verdict] ?? 0) + 1;
  return counts;
}

export const markedIn = (counts: Counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);

export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function joined(parts: string[]): string {
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

function shortfalls(counts: Counts): string {
  const parts = [
    counts.wrong ? `${plural(counts.wrong, "is", "are")} wrong` : "",
    counts.partly ? `${counts.partly} left something out` : "",
    counts.missed ? `${counts.missed} missed the question` : "",
    counts.failed ? `${counts.failed} got no answer` : "",
    counts.unsure ? `${plural(counts.unsure, "needs", "need")} your own look` : "",
  ].filter(Boolean);
  return parts.length ? `${joined(parts)}.` : "";
}

function openingHeadline(test: Test): string {
  if (test.state === "stopped") return "Stopped before any answer was marked";
  if (test.state !== "running") return "This test couldn't run";
  if (!test.sheet) return "Reading what's true in your account";
  if (!test.items.length) return `Writing ${plural(test.planned, "question", "questions")} from what it found`;
  return `The agent is on its first ${test.items.length === 1 ? "question" : "questions"}`;
}

/** What the test came to, or has so far: a sentence, and the one after it. */
export function verdictOf(test: Test): { headline: string; detail: string } {
  const counts = countVerdicts(test.items);
  const marked = markedIn(counts);
  if (!marked) return { headline: openingHeadline(test), detail: test.problem || (test.sheet ? "" : test.reading) };
  const isRunning = test.state === "running";
  const right = counts.right ?? 0;
  const soFar = isRunning ? " so far" : "";
  const headline =
    right === marked && marked > 1
      ? `${marked === 2 ? "Both" : `All ${marked}`} answers${soFar} are right`
      : `${right} of ${plural(marked, "answer", "answers")}${soFar} ${right === 1 ? "is" : "are"} right`;
  const unmarked = isRunning ? 0 : test.items.length - marked;
  const never = unmarked ? `${plural(unmarked, "question was", "questions were")} never marked.` : "";
  const short = test.state === "done" && !test.problem ? test.planned - test.items.length : 0;
  const unwritten = short > 0 ? `${short} of the ${test.planned} questions asked for couldn't be written.` : "";
  return { headline, detail: [shortfalls(counts), test.problem, never, unwritten].filter(Boolean).join(" ") };
}

/** Whether to read the marks with care; '' when the marker passed its own test, or hasn't sat it yet. */
export function markerDoubt(marker: MarkerCheck | null): string {
  if (!marker || marker.got_right === marker.given) return "";
  const wrong = marker.given - marker.got_right;
  return `The marker got ${wrong} of the ${marker.given} answers it was tested on wrong, so check its marks yourself, or have a stronger model mark.`;
}

/** The question to show while nobody has picked one: what's being answered longest, else the first that isn't right. */
export function followed(items: Item[]): Item | null {
  const answering = items.filter((item) => stageOf(item) === "answering");
  const longest = answering.sort((a, b) => (a.askedAt ?? 0) - (b.askedAt ?? 0))[0];
  const marking = items.find((item) => stageOf(item) === "marking");
  return longest ?? marking ?? items.find((item) => item.mark && item.mark.verdict !== "right") ?? items[0] ?? null;
}

/** How the agent did on each kind of question it has marks for. */
export function byKind(items: Item[]): { kind: string; right: number; marked: number }[] {
  const kinds = [...new Set(items.map((item) => item.question.kind))];
  const counted = kinds.map((kind) => {
    const marked = items.filter((item) => item.question.kind === kind && item.mark);
    return { kind, marked: marked.length, right: marked.filter((item) => item.mark?.verdict === "right").length };
  });
  return counted.filter(({ marked }) => marked > 0);
}

/** The facts a point rests on, each with what it says now when it has moved. */
export function factsBehind(point: Point, test: Test): { fact: Fact; now: string }[] {
  const facts = test.sheet?.facts ?? [];
  return point.facts.flatMap((key) => {
    const fact = facts.find((each) => each.key === key);
    return fact ? [{ fact, now: test.moved[key] ?? "" }] : [];
  });
}

export function formatSeconds(seconds: number): string {
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  return `${Math.floor(seconds / 60)}m ${String(Math.floor(seconds % 60)).padStart(2, "0")}s`;
}

export function formatCost(cost: number | null | undefined): string {
  if (cost === undefined) return "nothing yet";
  if (cost === null) return "price not known";
  return cost > 0 && cost < 0.01 ? "under $0.01" : `$${cost.toFixed(2)}`;
}

/** The counts in a few words, for a list: '7 right, 1 incomplete'. */
export function countsLine(counts: Counts): string {
  const parts = VERDICT_ORDER.flatMap((verdict) =>
    counts[verdict] ? [`${counts[verdict]} ${VERDICTS[verdict].label.toLowerCase()}`] : [],
  );
  return parts.join(", ") || "stopped early";
}
