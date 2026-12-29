/** What the lab's server answers (agent_lab/app.py, lab.py and events.py), and asking it. */

export type Verdict = "right" | "partly" | "missed" | "wrong" | "unsure" | "failed";
export type PointVerdict = "stated" | "missing" | "wrong" | "unsure";
/** Why an answer isn't right (agent_lab/trials/diagnosis.py says what each means). */
export type Cause =
  | "no_answer"
  | "made_up"
  | "misread"
  | "worked_out"
  | "other_window"
  | "vague"
  | "disagree"
  | "no_look"
  | "read_failed"
  | "wrong_tool"
  | "not_returned"
  | "left_out"
  | "untraced"
  | "marker"
  | "unsettled";
export type TestState = "running" | "done" | "stopped" | "failed";

export interface Fact {
  key: string;
  /** The function or bucket it's about, '' for all of them. */
  about: string;
  says: string;
}

export interface Sheet {
  place: string;
  names: number;
  looked_at: string[];
  problems: string[];
  facts: Fact[];
}

export interface Point {
  says: string;
  facts: string[];
}

export interface Question {
  number: number;
  kind: string;
  about: string;
  text: string;
  points: Point[];
}

export interface Call {
  key: string;
  ref: number;
  /** What it does, in plain words. */
  words: string;
  /** The call as written. */
  code: string;
  state: "running" | "done" | "failed" | "refused";
  seconds: number;
  summary: string;
  error: string;
  covered: string;
  result: string;
  is_cut: boolean;
}

export type Inline =
  | { t: "text" | "mark"; text: string }
  | { t: "br" }
  | { t: "code" | "em" | "strong" | "strongem" | "del" | "a"; children: Inline[] };

export type Block =
  | { t: "p"; children: Inline[] }
  | { t: "h"; level: number; children: Inline[] }
  | { t: "hr" }
  | { t: "code"; lang: string; text: string }
  | { t: "quote"; children: Block[] }
  | { t: "list"; ordered: boolean; start: number; items: Block[][] }
  | { t: "table"; header: Inline[][]; rows: Inline[][][] };

export interface Answer {
  nodes: Block[];
  error: string;
  findings: { tone: string; says: string }[];
  calls: Call[];
  aws_reads: number;
  tokens: number;
  cost: number | null;
  seconds: number;
  was_rechecked: boolean;
  /** Names and numbers in it that no tool returned. */
  unbacked: string[];
}

export interface Mark {
  verdict: Verdict;
  why: string;
  points: { verdict: PointVerdict; quote: string }[];
  wrong_claims: { quote: string; fact: string; why: string }[];
}

/** Where a tool result holds a value. */
export interface Place {
  /** The call's key, its number among the answer's calls, and the call as written. */
  call: string;
  ref: number;
  code: string;
  /** The way to it in the result: "cloudwatch.errors". */
  path: string;
  holds: string;
  value: string;
}

/** One thing an answer got wrong or left out, followed from the account to the answer. */
export interface Slip {
  cause: Cause;
  why: string;
  /** Which point, from 1; 0 for another wrong claim (`claim`, its place among them) or a failed answer. */
  point: number;
  claim: number;
  truth: string[];
  said: string[];
  truth_at: Place[];
  said_at: Place[];
  /** Where another question's call returned the truth. */
  elsewhere: Place | null;
}

export interface MarkerCheck {
  given: number;
  got_right: number;
  mistakes: string[];
}

interface EventData {
  reading: { text: string };
  facts: Sheet;
  writing: { count: number };
  turned_down: { text: string; why: string };
  question: Question;
  asking: { number: number };
  step: { number: number; step: { kind: string; text: string; call?: Call } };
  answered: { number: number; answer: Answer };
  marking: { number: number };
  moved: { facts: { key: string; says: string }[] };
  marked: { number: number; mark: Mark; slips: Slip[] };
  diagnosed: { number: number; slips: Slip[] };
  marker: MarkerCheck;
  cost: { usd: number | null };
  limit: { text: string };
  problem: { text: string };
  ended: { state: TestState };
}

/** Something that happened in a test, `at` seconds after it started. */
export type LabEvent = { [K in keyof EventData]: { kind: K; at: number; data: EventData[K] } }[keyof EventData];

export interface TestSummary {
  id: string;
  state: TestState;
  started_at: string;
  seconds: number;
  service: string;
  questions: number;
  side_by_side: number;
  model: string;
  marker: string;
  verdicts: Partial<Record<Verdict, number>>;
}

export interface Provider {
  name: string;
  title: string;
  key_env: string;
  asks_key: boolean;
  asks_endpoint: boolean;
  asks_version: boolean;
  suggestions: string[];
}

/** What a test can be about: "the S3 buckets in this account", and what of it goes to the model. */
export interface Service {
  key: string;
  title: string;
  things: string;
  place: string;
  sends: string;
}

export interface LabOptions {
  model: { is_ready: boolean; name: string; provider: string; place: string; price: string; hint: string };
  saved_models: string[];
  providers: Provider[];
  is_demo: boolean;
  region: string;
  services: Service[];
  most_questions: number;
  most_side_by_side: number;
  tests: TestSummary[];
}

export interface TestAsked {
  service: string;
  questions: number;
  side_by_side: number;
  usd: number | null;
  model: string;
  marker: string;
}

export interface ModelAsked {
  provider: string;
  model: string;
  endpoint: string;
  api_key: string;
  api_version: string;
}

const token = () => document.querySelector<HTMLMetaElement>('meta[name="lab-token"]')?.content ?? "";

/** The server refused, or can't be reached: the message is for the reader. `status` is 0 when nothing answered. */
export class LabError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function ask<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { "X-Agent-Lab-Token": token() };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const sent = { method, headers, body: body === undefined ? null : JSON.stringify(body), signal: signal ?? null };
  const answer = await fetch(`api/${path}`, sent).catch((error: unknown) => {
    if (signal?.aborted) throw error;
    throw new LabError("The lab isn't answering. Is it still running in the terminal?", 0);
  });
  const said = await answer.json().catch(() => ({}));
  if (answer.ok) return said as T;
  const why = typeof said.detail === "string" ? said.detail : `The lab answered ${answer.status}.`;
  throw new LabError(why, answer.status);
}

export const readLab = () => ask<LabOptions>("lab");
export const useModel = (asked: ModelAsked) => ask<LabOptions>("model", "POST", asked);
export const startTest = (asked: TestAsked) => ask<TestSummary>("tests", "POST", asked);
export const stopTest = (id: string) => ask<TestSummary>(`tests/${encodeURIComponent(id)}`, "DELETE");
export const followTest = (id: string, after: number, signal: AbortSignal) =>
  ask<{ test: TestSummary; events: LabEvent[] }>(
    `tests/${encodeURIComponent(id)}?after=${after}`,
    "GET",
    undefined,
    signal,
  );
