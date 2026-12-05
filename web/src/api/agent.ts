/**
 * The agent's endpoints (server/agent_chat.py): what it answers with and reads, a question asked as a job (its steps
 * streamed as 'step' events while it works, then a 'turn'), the choice on a big read, a new conversation and another
 * model.
 */

import type { MarkdownNode } from "../blocks/bedrockTypes";
import type { Finding } from "../blocks/types";
import { api } from "./client";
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
}

export interface PlanStep {
  text: string;
  status: "pending" | "in_progress" | "completed";
}

/** Something the agent did while answering, as it did it. */
export interface AgentStep {
  kind: "thinking" | "tool" | "asking" | "tool_done" | "plan";
  text?: string;
  plan?: PlanStep[];
  call?: AgentCall;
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
  numbers: AgentNumbers;
  next: NextCall[];
  stopped: string | null;
  error: string | null;
  runbooks: string[];
  investigated: string[];
  rechecked: boolean;
  /** Questions the user may want to ask next, written by the model from the conversation; none already asked. */
  follow_ups?: string[];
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

export interface AgentConversation {
  thread: string;
  turns: AgentTurn[];
  waiting: boolean;
}

/** What the page opens with. */
export interface AgentSetup extends AgentConversation, AgentCommands {
  model: AgentModel;
  toolkits: AgentToolkit[];
  suggestions: Suggestion[];
  region: string;
  busy: JobSummary | null;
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

/**
 * Starts a question (or a command, run on `scope` when it names no target); its job's events stream the agent's
 * steps, then the turn.
 */
export function askAgent(
  question: string,
  isNew = false,
  scope?: CommandScope,
  focus?: AskedFocus,
): Promise<{ job: JobSummary }> {
  return api<{ job: JobSummary }>(`${BASE}/ask`, {
    question,
    new: isNew,
    ...(scope ?? {}),
    ...(focus ? { focus } : {}),
  });
}

/** What a page shows, as POST /api/agent/ask and /focus take it (lib/askFocus.ts's PageFocus, without its extras). */
export interface AskedFocus {
  service: string;
  kind: string;
  region: string;
  parts: { key: string; value: string; text: string }[];
}

/** A page's focus read back: its chips, the line the model is told, and the questions worth asking about it. */
export interface FocusRead {
  chips: string[];
  told: string;
  questions: string[];
}

/** Reads a page's focus back, with the questions worth asking about it (rules on the server, no model call). */
export function readFocus(focus: AskedFocus): Promise<FocusRead> {
  return api<FocusRead>(`${BASE}/focus`, focus);
}

/** The commands the agent can run, for a service's side and the question box's / list. */
export function readCommands(): Promise<AgentCommands> {
  return api<AgentCommands>(`${BASE}/commands`);
}

/** Goes on with the question that waits on a big read. */
export function resumeAgent(choice: "go" | "smaller" | "skip"): Promise<{ job: JobSummary }> {
  return api<{ job: JobSummary }>(`${BASE}/resume`, { choice });
}

export function newConversation(): Promise<AgentConversation> {
  return api<AgentConversation>(`${BASE}/new`, {});
}

/** The region's Bedrock models, kept by the server for a few minutes; `refresh` lists them afresh. */
export function readAgentModels(refresh = false): Promise<AgentModels> {
  return api<AgentModels>(`${BASE}/models${refresh ? "?refresh=true" : ""}`);
}

export function useModel(asked: ModelAsked): Promise<AgentSetup> {
  return api<AgentSetup>(`${BASE}/model`, asked);
}
