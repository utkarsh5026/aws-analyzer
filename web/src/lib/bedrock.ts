/**
 * Bedrock as the page shows it, pure: one service with a row of pages (its knowledge bases, a chat, test runs, the
 * models), though the server has two, `bedrock_kb` and `bedrock_chat`, a View each. The second is part of the first:
 * it has no icon or page of its own, its commands show under Bedrock's tabs, and its old addresses open the page that
 * took their place.
 */

import { KB_LIST_PAGE } from "./kbList";
import { BEDROCK_KB } from "./kbPages";
import { FILTER_ARG, type Route, routeFor } from "./route";

export const BEDROCK_CHAT = "bedrock_chat";
export const CHAT_PAGE = "chat";
export const CONNECTIONS_PAGE = "connections";
export const TEST_PAGE = "test";
export const MODELS_PAGE = "models";

/** A service that is part of another, by its key: it's shown there and nowhere else. */
const PART_OF: Record<string, string> = { [BEDROCK_CHAT]: BEDROCK_KB };

/** The service whose icon and pages `service` is shown under: 'bedrock_chat' -> 'bedrock_kb', any other itself. */
export function homeOf(service: string): string {
  return PART_OF[service] ?? service;
}

/** The services with a place of their own in the rail, on Home and in its lists. */
export function ownServices<Each extends { key: string }>(services: Each[]): Each[] {
  return services.filter((service) => !(service.key in PART_OF));
}

/** One of Bedrock's pages: what the address and the tab call it, and what its hover card says. */
export interface BedrockTab {
  key: string;
  label: string;
  /** What the page answers, in one sentence. */
  about: string;
  /** What's on it, a few words each. */
  shows: string[];
  /** Where it reads from. */
  reads: string;
}

export const BEDROCK_TABS: BedrockTab[] = [
  {
    key: KB_LIST_PAGE,
    label: "Knowledge bases",
    about: "Which knowledge bases are there, and which can't answer?",
    shows: ["Every one in the region, the failing ones first", "Its files, last sync and vector store"],
    reads: "Bedrock's settings and syncs",
  },
  {
    key: CONNECTIONS_PAGE,
    label: "Connections",
    about: "What do the knowledge bases share, and does anything use this database?",
    shows: [
      "Every bucket, knowledge base, vector database and model on one map",
      "What's broken, what's shared and what nothing uses",
    ],
    reads: "Bedrock's settings and agents, and OpenSearch Serverless's collections",
  },
  {
    key: CHAT_PAGE,
    label: "Chat",
    about: "What do my documents say about this?",
    shows: ["An answer written as you watch, with the passages it cites", "Your earlier chats"],
    reads: "Bedrock, once per question: the model's tokens are billed",
  },
  {
    key: TEST_PAGE,
    label: "Test",
    about: "Which model and settings answer my questions best?",
    shows: ["A list of questions asked in one go", "Setups tried side by side and ranked", "Every run so far"],
    reads: "Bedrock, once per question and setup",
  },
  {
    key: MODELS_PAGE,
    label: "Models",
    about: "Which models can I use, and what's the cheapest way to call each?",
    shows: ["Models by company, with prices", "Every way to call each, and the ID to pass"],
    reads: "Bedrock's models and inference profiles",
  },
];

/** The address of one of Bedrock's pages: '#/bedrock_kb/chat?kb=support-docs'. */
export function bedrockPage(tab: string, args: Record<string, string> = {}): string {
  return routeFor(BEDROCK_KB, tab, args);
}

const PROFILES_COMMAND = "inference_profiles";

/** The tab a command of Bedrock chat's is shown under: the inference profiles with the models, the rest as tests. */
export function tabOfCommand(command: string): string {
  return command === PROFILES_COMMAND ? MODELS_PAGE : TEST_PAGE;
}

/** The chat commands a conversation on the Chat page does. */
const ASKING = new Set(["", CHAT_PAGE, "ask", "retrieve", "new_chat"]);

/**
 * Where an address of Bedrock chat's from before it was a page of Bedrock goes: '#/bedrock_chat/chat?kb=docs' ->
 * '#/bedrock_kb/chat?kb=docs', kbs -> the knowledge bases, models -> the models; null for a command that still shows
 * its report (a test run).
 */
export function movedTo({ service, command, args }: Route): string | null {
  if (service !== BEDROCK_CHAT) return null;
  if (ASKING.has(command)) return bedrockPage(CHAT_PAGE, { kb: args.kb ?? "", question: args.question ?? "" });
  if (command === "kbs") return bedrockPage(KB_LIST_PAGE);
  if (command === MODELS_PAGE) return bedrockPage(MODELS_PAGE, { q: args[FILTER_ARG] ?? args.match ?? "" });
  return null;
}

/** A command of Bedrock chat's on the Test page: what it's for, in a line. */
export interface TestLine {
  command: string;
  title: string;
  about: string;
}

export interface TestGroup {
  title: string;
  lines: TestLine[];
}

/** The Test page's lines, in the order a comparison is made: pick what to test, ask, compare. */
export const TEST_GROUPS: TestGroup[] = [
  {
    title: "Set up",
    lines: [
      {
        command: "use",
        title: "Pick what to test",
        about: "The knowledge base, model, data source and files the test questions go to",
      },
      {
        command: "set",
        title: "Change a setting",
        about: "What the test questions are sent with: passages, temperature, a filter. The chat box keeps its own",
      },
    ],
  },
  {
    title: "Ask",
    lines: [
      {
        command: "ask_all",
        title: "Ask test questions",
        about: "A list of questions, with the file each should cite, and how each did",
      },
      {
        command: "sweep",
        title: "Try every setup",
        about: "The same questions with different models and settings, ranked best first",
      },
    ],
  },
  {
    title: "Compare",
    lines: [
      { command: "runs", title: "Every test run", about: "Newest first, with its setup, score and cost" },
      {
        command: "results",
        title: "A test run again",
        about: "One run's questions and answers. Nothing is asked again",
      },
      {
        command: "compare_runs",
        title: "Compare test runs",
        about: "Side by side, question by question, and which setup to use",
      },
      { command: "use_run", title: "Use a run's setup", about: "The next tests are asked the way your best run was" },
      { command: "load_runs", title: "Load saved runs", about: "From a file saved with save_runs() in a notebook" },
    ],
  },
];
