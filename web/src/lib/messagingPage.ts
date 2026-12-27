/**
 * SQS, SNS and EventBridge's pages: the region's tabs (`#/messaging/overview`, `queues`, `topics`, `rules`,
 * `dead_letters`) and a queue's, topic's or rule's own (`#/messaging/@queue/orders`). They're all messaging has here,
 * so this says where each of its commands' reports went, where a box on the map opens, the verdicts' buttons, what a
 * tab's search and chips keep, and the words durations are said in.
 */

import type { Listed, ListedQueue, MapBox, MessagingPage, Opens, ThingPage } from "../api/messaging";
import type { Action } from "../blocks/types";
import { askedDays, type DayWindow, dayArgs, dayLimits } from "./dayWindow";
import { openRoute } from "./pages";
import { pageRoute, routeFor } from "./route";

export const MESSAGING = "messaging";
export const OVERVIEW_TAB = "overview";
export const QUEUES_TAB = "queues";
export const TOPICS_TAB = "topics";
export const RULES_TAB = "rules";
export const DEAD_TAB = "dead_letters";
export const QUEUE_KIND = "queue";
export const TOPIC_KIND = "topic";
export const RULE_KIND = "rule";
/** An address that knows a name and not what it is (follow()'s): the server says which it is. */
export const ANY_KIND = "any";
export const DEFAULT_DAYS = 7;
export const MOST_DAYS = 90;
const USUAL: DayWindow = { days: DEFAULT_DAYS };
/** The days its pages can read. */
export const DAY_LIMITS = dayLimits("calendar", DEFAULT_DAYS, MOST_DAYS);

/** One of the verdict's buttons: where it goes, and whether it's the one to press first. */
export interface MessagingLink {
  label: string;
  href: string;
  isPrimary: boolean;
}

/** One tab of the page: its address and what it says. */
export interface MessagingTab {
  key: string;
  label: string;
  about: string;
  shows: string[];
  reads: string;
}

export const MESSAGING_TABS: MessagingTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    about: "Do messages get where they're going, and what should I fix first?",
    shows: ["Where messages go, as a map", "What failed, waits or is about to be deleted", "What to fix first"],
    reads: "SQS, SNS and EventBridge's settings, CloudWatch's daily numbers and Lambda's triggers",
  },
  {
    key: QUEUES_TAB,
    label: "Queues",
    about: "Which queues keep up, and which hold messages no one reads?",
    shows: ["Every queue: waiting, in flight, oldest, readers", "Its dead-letter queue and cost"],
    reads: "SQS's attributes and CloudWatch's AWS/SQS numbers",
  },
  {
    key: TOPICS_TAB,
    label: "Topics",
    about: "Who does each topic deliver to, and what fails?",
    shows: ["Every topic: published, delivered, failed", "Its subscriptions and cost"],
    reads: "SNS's topics and subscriptions and CloudWatch's AWS/SNS numbers",
  },
  {
    key: RULES_TAB,
    label: "Rules",
    about: "What does each rule match, and where does it send it?",
    shows: ["Every rule's pattern or schedule in words", "Matched, invoked and failed"],
    reads: "EventBridge's rules and targets and CloudWatch's AWS/Events numbers",
  },
  {
    key: DEAD_TAB,
    label: "Dead letters",
    about: "What failed too many times, and how long until it's deleted?",
    shows: ["Every dead-letter queue and what it catches", "The command that moves messages back"],
    reads: "SQS's attributes and redrive policies",
  },
];

/** The tab named `key`, the Overview for one there isn't. */
export function messagingTabOf(key: string): MessagingTab {
  return MESSAGING_TABS.find((tab) => tab.key === key) ?? (MESSAGING_TABS[0] as MessagingTab);
}

/** The days an address asks for: since= and until=, the usual ones when it asks for none. */
export function daysOf(args: Record<string, string>): DayWindow {
  return askedDays(args, DAY_LIMITS);
}

/** A tab of the page, for `days` days (left out of the address when it's the default). */
export function messagingPage(tab = OVERVIEW_TAB, days: DayWindow = USUAL): string {
  return routeFor(MESSAGING, tab, dayArgs(days, DEFAULT_DAYS));
}

/** What a tab's label counts: queues, topics, rules or messages in dead-letter queues; null for none. */
export function tabCount(page: MessagingPage, tab: MessagingTab): number | null {
  const counts: Record<string, number> = {
    [QUEUES_TAB]: page.numbers.queues,
    [TOPICS_TAB]: page.numbers.topics,
    [RULES_TAB]: page.numbers.rules,
    [DEAD_TAB]: page.numbers.dead,
  };
  return counts[tab.key] ?? null;
}

/** Which tab lists things of a kind. */
export function tabOfKind(kind: string): string {
  const tabs: Record<string, string> = {
    [QUEUE_KIND]: QUEUES_TAB,
    [TOPIC_KIND]: TOPICS_TAB,
    [RULE_KIND]: RULES_TAB,
  };
  return tabs[kind] ?? OVERVIEW_TAB;
}

/** A queue's, topic's or rule's own page, for `days` days (left out of the address when it's the default). */
export function thingPage(kind: string, name: string, days: DayWindow = USUAL): string {
  return pageRoute(MESSAGING, kind, name, dayArgs(days, DEFAULT_DAYS));
}

/** The dead letters tab with one queue picked. */
export function deadLettersPage(queue: string, days: DayWindow = USUAL): string {
  return routeFor(MESSAGING, DEAD_TAB, { queue, ...dayArgs(days, DEFAULT_DAYS) });
}

const DEFAULT_BUS = "default";
const KIND_OF_COMMAND: Record<string, string> = {
  queue_info: QUEUE_KIND,
  topic_info: TOPIC_KIND,
  rule_info: RULE_KIND,
  follow: ANY_KIND,
};
/** The commands these pages do, which is all of them. */
export const MESSAGING_COMMANDS = ["overview", "dead_letters", ...Object.keys(KIND_OF_COMMAND)];

/** A rule as its page's address names it: 'shop/order-placed' on a bus of its own, 'nightly' on the default one. */
function ruleName(name: string, bus: string): string {
  return bus && bus !== DEFAULT_BUS && !name.includes("/") ? `${bus}/${name}` : name;
}

/**
 * Where a command's report went: queue_info('orders') -> the queue's page, follow('orders-events') -> the map on
 * whichever has the name, dead_letters() -> its tab, and the Overview for anything else, or with no name.
 */
export function messagingPlaceOfCommand(command: string, args: Record<string, string>): string {
  const days = daysOf(args);
  if (command === "dead_letters") return messagingPage(DEAD_TAB, days);
  const kind = KIND_OF_COMMAND[command];
  if (!kind) return messagingPage(OVERVIEW_TAB, days);
  if (!args.name) return messagingPage(tabOfKind(kind), days);
  return thingPage(kind, kind === RULE_KIND ? ruleName(args.name, args.bus ?? "") : args.name, days);
}

/** Where a call in a finding or a report goes; null for an AWS command and a command that isn't messaging's. */
export function messagingPlaceOfCall(action: Action, days: DayWindow = USUAL): string | null {
  if (action.cli || !action.command || !MESSAGING_COMMANDS.includes(action.command)) return null;
  const { name, bus, days: asked } = action.kwargs ?? {};
  const args = {
    name: String(action.args?.[0] ?? name ?? ""),
    bus: String(action.args?.[1] ?? bus ?? ""),
    ...(asked ? { days: String(asked) } : dayArgs(days, DEFAULT_DAYS)),
  };
  return messagingPlaceOfCommand(action.command, args);
}

/** What a link to a finding's place says. */
export function messagingLabelFor(action: Action): string {
  if (action.command === "dead_letters") return "Open Dead letters";
  const named = action.args?.[0] ?? action.kwargs?.name;
  return typeof named === "string" && named ? `Open ${named}` : "Open the overview";
}

/** Where something the server names a command for opens: its page; null for what the page can't open. */
export function openingRoute(opens: Opens | Record<string, never>): string | null {
  return "command" in opens ? openRoute(opens.service, opens.command, opens.args) : null;
}

/** Where a box on the map opens: its page; null for one the page can't open (an HTTPS endpoint). */
export function boxRoute(box: MapBox): string | null {
  return openingRoute(box.opens);
}

function failingTopic(page: MessagingPage): string {
  const isFailingTopic = (box: MapBox) => box.kind === "SNS topic" && box.tone === "bad";
  return page.map.boxes.find(isFailingTopic)?.name ?? "";
}

/**
 * The verdict's buttons: Dead letters first when a dead-letter queue holds messages, then the page of the first topic
 * that fails, or the Queues tab when messages wait with no reader.
 */
export function messagingVerdictLinks(page: MessagingPage): MessagingLink[] {
  const links: MessagingLink[] = [];
  if (page.numbers.dead) {
    links.push({ label: "Open dead letters", href: messagingPage(DEAD_TAB, page), isPrimary: true });
  }
  const topic = failingTopic(page);
  if (topic) {
    const href = thingPage(TOPIC_KIND, topic, page);
    links.push({ label: `Open ${topic}`, href, isPrimary: !links.length });
  } else if (page.numbers.unread) {
    links.push({ label: "Open queues", href: messagingPage(QUEUES_TAB, page), isPrimary: !links.length });
  }
  return links;
}

/**
 * What a thing's verdict offers next: a dead-letter queue holding messages, why they failed; anything whose messages
 * end up in one, that queue.
 */
export function thingLinks(page: ThingPage): MessagingLink[] {
  const holding = page.map.boxes.find((box) => box.stuck > 0 && (box.is_here || page.kind === QUEUE_KIND));
  if (!holding) return [];
  const label = holding.is_here ? "Why they failed" : `Open ${holding.name}`;
  return [{ label, href: deadLettersPage(holding.name, page), isPrimary: true }];
}

const UNITS: [string, number][] = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

/** A duration as people say it: 129600 -> '1.5 days', 5400 -> '1.5 hours', 30 -> '30 seconds'. */
export function durationWords(seconds: number): string {
  for (const [unit, size] of UNITS) {
    if (seconds < size) continue;
    const amount = seconds / size;
    const text = amount >= 10 ? amount.toFixed(0) : amount.toFixed(1).replace(/\.0$/, "");
    return `${text} ${unit}${text === "1" ? "" : "s"}`;
  }
  const whole = Math.round(seconds);
  return `${whole} second${whole === 1 ? "" : "s"}`;
}

/** How much of a dead-letter queue's keeping time its oldest message has used, from 0 to 1 (0 when unknown). */
export function lifeUsed(oldestSeconds: number | null, keptSeconds: number): number {
  if (oldestSeconds === null || keptSeconds <= 0) return 0;
  return Math.min(1, Math.max(0, oldestSeconds / keptSeconds));
}

/** A tab's chip: its key ('' keeps every line) and what it says. */
export interface Chip {
  key: string;
  label: string;
}

const LOOK_CHIP = "look";
const QUEUE_MATCHES: Record<string, (queue: ListedQueue) => boolean> = {
  waiting: (queue) => queue.waiting > 0,
  unread: (queue) => !queue.readers.length && !queue.kind.startsWith("dead"),
  dead: (queue) => queue.kind.startsWith("dead"),
};
export const QUEUE_CHIPS: Chip[] = [
  { key: "", label: "All queues" },
  { key: LOOK_CHIP, label: "Need a look" },
  { key: "waiting", label: "Holding messages" },
  { key: "unread", label: "No Lambda reads" },
  { key: "dead", label: "Dead letters" },
];

/** Whether a line needs a look: its tone is bad or a warning. */
export function needsALook(line: Listed): boolean {
  return line.tone === "bad" || line.tone === "warn";
}

/** The chips of a list that has only its own state to pick by. */
export function lookChips(all: string): Chip[] {
  return [
    { key: "", label: all },
    { key: LOOK_CHIP, label: "Need a look" },
  ];
}

function isKept(line: Listed, chip: string): boolean {
  if (chip === LOOK_CHIP) return needsALook(line);
  const matches = QUEUE_MATCHES[chip];
  return !matches || matches(line as ListedQueue);
}

/** How many lines each chip keeps. */
export function chipCounts(lines: Listed[], chips: Chip[]): Record<string, number> {
  return Object.fromEntries(chips.map((chip) => [chip.key, lines.filter((line) => isKept(line, chip.key)).length]));
}

/** The lines a chip and the words typed keep: every word is somewhere in what the line says (`said`). */
export function keptLines<Line extends Listed>(
  lines: Line[],
  chip: string,
  text: string,
  said: (line: Line) => string[],
): Line[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return lines.filter((line) => {
    const searched = [line.name, line.status, ...said(line)].join(" ").toLowerCase();
    return isKept(line, chip) && words.every((word) => searched.includes(word));
  });
}

/** Names in a line's cell: 'a', 'a, b', or 'a and 3 more'. */
export function namesWords(names: string[]): string {
  const [first = "", second] = names;
  if (names.length === 2) return `${first}, ${second}`;
  return names.length > 2 ? `${first} and ${names.length - 1} more` : first;
}
