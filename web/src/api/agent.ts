/**
 * The agent's endpoints: what it answers with and reads (server/agent_chat.py), and its sessions, several conversations
 * at once (server/agent_sessions.py): each question a job (its steps streamed as 'step' events while it works, then a
 * 'turn'), the choice on a big read, a session's title, and the day's limit.
 */

import type { MarkdownNode } from "../blocks/bedrockTypes";
import type { Finding } from "../blocks/types";
import { api, apiDelete, apiPatch } from "./client";
import type { ModelRoute } from "./models";
import type { JobSummary } from "./types";

/** A View command an answer names, as the page's own command it opens. */
export interface CallLink {
  service: string;
  command: string;
  args: Record<string, string>;
  call: string;
}

/** A command worth running next: as written, what it shows, and where the page opens it (null when it can't). */
export interface NextCall {
  call: string;
  shows: string;
  link: CallLink | null;
}

/** A big read a call waits on: what it would read, what each choice does, and what Go costs. */
export interface BigRead {
  what: string;
  go: string;
  smaller: string;
  cost: number | null;
  limit: string;
  choice: string | null;
}

/** How a tool call went: running, read, failed, not run, or waiting for a choice. */
export type CallState = "run" | "ok" | "err" | "off" | "ask";

/** One tool call the agent made. */
export interface AgentCall {
  key: string;
  /** What an answer cites it as ([3]); 0 until it's numbered. */
  ref: number;
  /** The investigate call it ran inside, else 0. */
  within: number;
  name: string;
  call: string;
  code: string;
  words: string;
  services: string[];
  reads: string[];
  state: CallState;
  seconds: number;
  summary: string;
  error: string | null;
  refused: string | null;
  covered: string;
  next: NextCall[];
  result: unknown;
  result_cut: boolean;
  waiting: BigRead | null;
  /** The helper agent it started, null for a call the agent made itself. */
  helper: AgentHelper | null;
}

/** A helper agent: what it reads ('Lambda'), its task in the agent's words, and what it reported ('' until it ends). */
export interface AgentHelper {
  title: string;
  services: string[];
  task: string;
  conclusion: string;
}

export interface PlanStep {
  text: string;
  status: "pending" | "in_progress" | "completed";
}

/** How an investigation stands: still looking, or how it ended. */
export type CaseStatus = "looking" | "found" | "likely" | "not_found" | "harmless";

/** A step of the chain from the cause to what the user sees; `evidence` is the refs of the calls that show it. */
export interface CaseStep {
  id: string;
  title: string;
  detail: MarkdownNode[];
  kind: string;
  role: "cause" | "step" | "effect" | "aside";
  when: string;
  evidence: number[];
  /** No check shows it: it only fits. */
  is_guess: boolean;
}

/** Something to do about it: a command to run, or lines to change in a file. */
export interface CaseFix {
  title: string;
  why: MarkdownNode[];
  command: string;
  file: string;
  before: string;
  after: string;
  evidence: number[];
}

export interface CaseNote {
  text: MarkdownNode[];
  evidence: number[];
}

/** What an investigation has found so far (agent/cases/case.py), filled in as the agent works. */
export interface AgentCase {
  status: CaseStatus;
  headline: string;
  detail: string;
  steps: CaseStep[];
  links: { from: string; to: string; says: string }[];
  fixes: CaseFix[];
  ruled_out: CaseNote[];
  unexplained: CaseNote[];
  /** The page's problems it explains, as the page words them. */
  explained: string[];
  /** Names and numbers in it that no tool returned. */
  doubts: string[];
}

/** Something the agent did while answering, as it did it. */
export interface AgentStep {
  kind: "thinking" | "tool" | "asking" | "tool_done" | "plan" | "case";
  text?: string;
  plan?: PlanStep[];
  call?: AgentCall;
  case?: AgentCase;
}

/** What it found: the agent's own findings (with the command that shows more), then how the answer was reached. */
export interface AgentFinding extends Finding {
  from_agent: boolean;
  evidence: number[];
  shows: string;
  link: CallLink | null;
  call: string;
}

export interface AgentNumbers {
  calls: number;
  failed: number;
  aws_reads: number;
  blocked: number;
  tokens: number;
  model_calls: number;
  cost: number | null;
  aws_cost: number;
  seconds: number;
  operations: Record<string, number>;
}

/** A page the agent designed: its id, title and size in bytes. */
export interface AgentPageInfo {
  id: string;
  title: string;
  size: number;
  /** What the versions of one page share, and which one this is, from 1. */
  series: string;
  version: number;
  /** What this version changed, in a few words ('' for the first), and the part to look at first (from 1; 0: none). */
  what: string;
  changed: number;
  /** The style the agent chose for it ('' when it left that to the user), and the version it chose it for. */
  style: string;
  styled: number;
  /** What its parts are called, in order; none for a page the agent wrote as HTML of its own. */
  parts: string[];
}

/** A file the agent made (agent/made_files/): what it holds, where its values were copied from and how it was checked. */
export interface AgentFileInfo {
  id: string;
  name: string;
  /** In bytes. */
  size: number;
  rows: number;
  source_rows: number;
  columns: string[];
  /** 'check [2], its failed list'. */
  source: string;
  /** What was kept, renamed and sorted, in words. */
  steps: string[];
  notes: string[];
  /** Why its source is only a part of what there is, or ''. */
  partial: string;
  /** Its rows come from code the agent wrote. */
  is_computed: boolean;
  /** How many values were read back and compared with the source, all the same. */
  checked: number;
  /** Its first rows, for its first columns, as text. */
  preview: string[][];
}

/** A change to a file the agent suggests from the code editor: `new` goes in place of `old`, which starts at `start`. */
export interface CodeChange {
  function: string;
  file: string;
  start: number;
  old: string[];
  new: string[];
  why: string;
}

/** One question and its answer, as the page draws it. */
export interface AgentTurn {
  number: number;
  question: string;
  thread: string;
  asked: string | null;
  model: string;
  provider: string;
  /** The command it was asked as ('why-failing'), its question the command as typed; '' for a question. */
  command: string;
  /** What the page showed when it was asked, as chips ('orders-etl', 'Code tab'); [] when asked from no page. */
  focus: string[];
  text: string;
  answer: MarkdownNode[];
  findings: AgentFinding[];
  plan: PlanStep[];
  calls: AgentCall[];
  charts: { title: string; src: string }[];
  /** Pages the agent designed for the answer (show_page), each served by its id from api/agent/pages/. */
  pages: AgentPageInfo[];
  /** Files the agent made for the user (save_file), each served by its id from api/agent/files/. */
  files?: AgentFileInfo[];
  /** Changes to the code it suggests, asked from the code editor; nothing applies them. */
  suggested?: CodeChange[];
  numbers: AgentNumbers;
  next: NextCall[];
  stopped: string | null;
  error: string | null;
  runbooks: string[];
  investigated: string[];
  rechecked: boolean;
  /** Questions the user may want to ask next, written by the model from the conversation; none already asked. */
  follow_ups?: string[];
  /** What an investigation found; null for any other question. */
  case?: AgentCase | null;
  waiting: AgentCall[];
}

export interface ProviderChoice {
  name: string;
  title: string;
  default: string;
  example: string;
  key_env: string;
  /** Model names worth offering as chips (its default first); Bedrock's own come from `readAgentModels`. */
  suggestions: string[];
}

/** A Bedrock model the agent could answer with, and every way to call it. */
export interface PickerModel {
  id: string;
  name: string;
  status: string;
  in_use: boolean;
  /** Whether Converse can give it tools: the agent can't work with one that can't. */
  calls_tools: boolean;
  routes: ModelRoute[];
}

export interface PickerCompany {
  provider: string;
  models: PickerModel[];
}

/** A model offered first: 'fast', 'balanced' or 'capable'. */
export interface QuickPick {
  kind: string;
  title: string;
  why: string;
  model_id: string;
}

/** The region's Bedrock models for the model picker (server/agent_models.py). */
export interface AgentModels {
  region: string;
  read_at: string;
  /** The route the agent answers with now, '' when it isn't one listed here. */
  in_use: string;
  picks: QuickPick[];
  providers: PickerCompany[];
  problems: string[];
}

/** The model the agent answers with, or why there's none and how to give it one. */
export interface AgentModel {
  ready: boolean;
  provider: string;
  title: string;
  model: string;
  place: string;
  price: string;
  hint: string;
  providers: ProviderChoice[];
}

export interface AgentToolkit {
  name: string;
  title: string;
  tools: number;
  services: string[];
}

export interface Suggestion {
  question: string;
  services: string[];
}

/** One of the agent's ready-made commands (/health, /why-failing ...: agent/commands.py). */
export interface AgentCommandInfo {
  name: string;
  title: string;
  about: string;
  /** Whether it's about one thing: '' takes none, 'optional' or 'required'. */
  target: "" | "optional" | "required";
  /** One name for every service, worded for the service it's run on. */
  shared: boolean;
  runbook: string;
  /** The catalog's services it runs on. */
  services: string[];
  /** How it's typed on each of those services ('/health [bucket]'). */
  usage: Record<string, string>;
  /** How it's typed with no service picked. */
  everywhere: string;
}

/** The commands, and what a target is on each of the page's services ('function' on Lambda's). */
export interface AgentCommands {
  commands: AgentCommandInfo[];
  kinds: Record<string, string>;
}

/** The service and thing a command runs on when it names none itself: the page's it was opened from. */
export interface CommandScope {
  service: string;
  target: string;
}

/** What the page opens with. */
export interface AgentSetup extends AgentCommands {
  /** The model new sessions answer with. */
  model: AgentModel;
  toolkits: AgentToolkit[];
  suggestions: Suggestion[];
  region: string;
}

/** What a session is doing: waiting for its turn, working, waiting for a choice, or how its last question ended. */
export type SessionState = "queued" | "working" | "needs_you" | "done" | "failed" | "stopped";

/** A session as the list shows it. */
export interface SessionLine {
  id: string;
  title: string;
  /** What it was started about, as the page that started it named it ('lambda_functions|orders-etl'); '' for nothing. */
  about: string;
  state: SessionState;
  /** What it's doing now, what it waits for, why it failed, or how its last answer begins. */
  more: string;
  questions: number;
  /** How many questions start before a queued one. */
  ahead: number;
  /** The job of the question at work, '' for none. */
  job: string;
  /** How long the question at work has taken, else the last one. */
  seconds: number;
  /** null when its model's price isn't known. */
  cost: number | null;
  updated: string;
  /** How many helper agents it has at work. */
  helpers: number;
}

/** What today's questions cost, every session's together, and the limits. */
export interface AgentDay {
  usd: number;
  usd_limit: number;
  /** Tokens of models whose price isn't known, held to a limit of their own. */
  unpriced_tokens: number;
  tokens_limit: number;
  at_once: number;
}

export interface AgentSessions {
  sessions: SessionLine[];
  /** null before the first session. */
  day: AgentDay | null;
}

/** A session as its page opens it. */
export interface OpenedSession {
  session: SessionLine;
  /** The model it answers with, which stays its own when another is picked for new sessions. */
  model: AgentModel;
  turns: AgentTurn[];
  busy: JobSummary | null;
  /** Its last question when that ended without an answer, and why. */
  unanswered: string;
  problem: string;
}

/** A question taken: its session, and the job to follow it by. */
export interface AskedSession {
  session: SessionLine;
  job: JobSummary;
}

export interface ModelAsked {
  provider: string;
  model: string;
  endpoint: string;
  api_key: string;
  deployment: string;
  api_version: string;
}

const BASE = "api/agent";

export function readSetup(): Promise<AgentSetup> {
  return api<AgentSetup>(`${BASE}/setup`);
}

/** What goes with a question: for a command the page's scope, and what the page shows. */
export interface Asking {
  scope?: CommandScope;
  focus?: AskedFocus;
}

function questionBody(question: string, { scope, focus }: Asking) {
  return { question, ...(scope ?? {}), ...(focus ? { focus } : {}) };
}

function sessionPath(id: string): string {
  return `${BASE}/sessions/${encodeURIComponent(id)}`;
}

/** Every session, the one that changed last first. */
export function readSessions(): Promise<AgentSessions> {
  return api<AgentSessions>(`${BASE}/sessions`);
}

export function readSession(id: string): Promise<OpenedSession> {
  return api<OpenedSession>(sessionPath(id));
}

/** Starts a session with a question (or a command, run on the scope when it names no target). */
export function startSession(question: string, about: string, asking: Asking): Promise<AskedSession> {
  return api<AskedSession>(`${BASE}/sessions`, { ...questionBody(question, asking), about });
}

/** What to investigate: a page's thing, the problems it shows, and the one clicked (from 1; 0 for all of them). */
export interface InvestigationAsked {
  service: string;
  name: string;
  region: string;
  verdict: string;
  issues: { level: string; text: string }[];
  clicked: number;
  about: string;
}

/** Starts a session that investigates what a page shows. */
export function startInvestigation(asked: InvestigationAsked): Promise<AskedSession> {
  return api<AskedSession>(`${BASE}/investigations`, asked);
}

/** Asks a session something more. */
export function askSession(id: string, question: string, asking: Asking): Promise<AskedSession> {
  return api<AskedSession>(`${sessionPath(id)}/ask`, questionBody(question, asking));
}

/** A change to a page: the part picked (from 1; 0 for the whole page) and what to do to it. */
export interface PageChange {
  page: string;
  piece: number;
  words: string;
}

/** Asks a session to change a page one of its answers made; the answer has the page's next version. */
export function changePage(id: string, change: PageChange): Promise<AskedSession> {
  return api<AskedSession>(`${sessionPath(id)}/change`, change);
}

/** Goes on with a session's question that waits on a big read. */
export function resumeSession(id: string, choice: "go" | "smaller" | "skip"): Promise<AskedSession> {
  return api<AskedSession>(`${sessionPath(id)}/resume`, { choice });
}

export function renameSession(id: string, title: string): Promise<{ session: SessionLine }> {
  return apiPatch<{ session: SessionLine }>(sessionPath(id), { title });
}

/** Forgets a session, stopping it first; the ones left. */
export function deleteSession(id: string): Promise<AgentSessions> {
  return apiDelete<AgentSessions>(sessionPath(id));
}

/** Stops a session's question: it answers with what it has read. */
export function stopSession(id: string): Promise<{ session: SessionLine }> {
  return api<{ session: SessionLine }>(`${sessionPath(id)}/stop`, {});
}

/** Changes what a day's questions may cost, in USD. */
export function setDayLimit(usd: number): Promise<AgentDay> {
  return api<AgentDay>(`${BASE}/limits`, { usd });
}

/** What a page shows, as the sessions' routes and POST /api/agent/focus take it (lib/askFocus.ts's PageFocus, without its extras). */
export interface AskedFocus {
  service: string;
  kind: string;
  region: string;
  parts: { key: string; value: string; text: string }[];
  /** What the page says about itself, in its own words, and that verdict's tone. */
  says?: string;
  tone?: string;
}

/** A page's focus read back: its chips, the line the model is told, and the questions worth asking about it. */
export interface FocusRead {
  chips: string[];
  told: string;
  questions: string[];
  /** Whether the agent has tools that read the page's service. */
  reads: boolean;
}

/** Reads a page's focus back, with the questions worth asking about it (rules on the server, no model call). */
export function readFocus(focus: AskedFocus): Promise<FocusRead> {
  return api<FocusRead>(`${BASE}/focus`, focus);
}

/** The region's Bedrock models, kept by the server for a few minutes; `refresh` lists them afresh. */
export function readAgentModels(refresh = false): Promise<AgentModels> {
  return api<AgentModels>(`${BASE}/models${refresh ? "?refresh=true" : ""}`);
}

/** Picks the model new sessions answer with. */
export function useModel(asked: ModelAsked): Promise<AgentSetup> {
  return api<AgentSetup>(`${BASE}/model`, asked);
}
