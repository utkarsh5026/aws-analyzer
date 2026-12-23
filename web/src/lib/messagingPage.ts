/**
 * SQS, SNS and EventBridge's page (`#/messaging/overview`): its tabs, each a page of the service's own (so
 * `#/messaging/dead_letters` opens the Dead letters tab, not the command's report), where a call in a finding goes on
 * it, where a box on the map opens, the verdict's buttons and the words its side column says durations in.
 */

import type { MapBox, MessagingPage, MessagingTable } from "../api/messaging";
import type { Action } from "../blocks/types";
import { openRoute } from "./pages";
import { routeFor } from "./route";

export const MESSAGING = "messaging";
export const OVERVIEW_TAB = "overview";
export const DEAD_TAB = "dead_letters";
export const DEFAULT_DAYS = 7;
export const MOST_DAYS = 90;

/** One of the verdict's buttons: where it goes, and whether it's the one to press first. */
export interface MessagingLink {
  label: string;
  href: string;
  isPrimary: boolean;
}

/** One tab of the page: its address, what it says, and the table of the page's data it draws ('' for Overview). */
export interface MessagingTab {
  key: string;
  label: string;
  table: MessagingTable | "";
  about: string;
  shows: string[];
  reads: string;
}

export const MESSAGING_TABS: MessagingTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    table: "",
    about: "Do messages get where they're going, and what should I fix first?",
    shows: ["Where messages go, as a map", "What failed, waits or is about to be deleted", "What to fix first"],
    reads: "SQS, SNS and EventBridge's settings, CloudWatch's daily numbers and Lambda's triggers",
  },
  {
    key: "queues",
    label: "Queues",
    table: "queues",
    about: "Which queues keep up, and which hold messages no one reads?",
    shows: ["Every queue: waiting, in flight, oldest, readers", "Its dead-letter queue and cost"],
    reads: "SQS's attributes and CloudWatch's AWS/SQS numbers",
  },
  {
    key: "topics",
    label: "Topics",
    table: "topics",
    about: "Who does each topic deliver to, and what fails?",
    shows: ["Every topic: published, delivered, failed", "Its subscriptions and cost"],
    reads: "SNS's topics and subscriptions and CloudWatch's AWS/SNS numbers",
  },
  {
    key: "rules",
    label: "Rules",
    table: "rules",
    about: "What does each rule match, and where does it send it?",
    shows: ["Every rule's pattern or schedule in words", "Matched, invoked and failed"],
    reads: "EventBridge's rules and targets and CloudWatch's AWS/Events numbers",
  },
  {
    key: DEAD_TAB,
    label: "Dead letters",
    table: "dead",
    about: "What failed too many times, and how long until it's deleted?",
    shows: ["Every dead-letter queue and what it catches", "The command that moves messages back"],
    reads: "SQS's attributes and redrive policies",
  },
];

/** The tab named `key`, the Overview for one there isn't. */
export function messagingTabOf(key: string): MessagingTab {
  return MESSAGING_TABS.find((tab) => tab.key === key) ?? (MESSAGING_TABS[0] as MessagingTab);
}

/** The days an address asks for (days=), DEFAULT_DAYS when it asks for none or a number out of range. */
export function daysOf(args: Record<string, string>): number {
  const days = Number(args.days);
  const isUsable = Number.isInteger(days) && days >= 1 && days <= MOST_DAYS;
  return isUsable ? days : DEFAULT_DAYS;
}

/** A tab of the page, for `days` days (left out of the address when it's the default). */
export function messagingPage(tab = OVERVIEW_TAB, days = DEFAULT_DAYS): string {
  return routeFor(MESSAGING, tab, days === DEFAULT_DAYS ? {} : { days: String(days) });
}

/** What a tab's label counts: queues, topics, rules or messages in dead-letter queues; null for none. */
export function tabCount(page: MessagingPage, tab: MessagingTab): number | null {
  const counts: Record<string, number> = {
    queues: page.numbers.queues,
    topics: page.numbers.topics,
    rules: page.numbers.rules,
    dead: page.numbers.dead,
  };
  return tab.table ? (counts[tab.table] ?? null) : null;
}

/**
 * Where a call in a finding goes on the page: dead_letters() -> Dead letters, overview() -> Overview; null for a call
 * the page shows as a report of its own (queue_info, follow) or a command.
 */
export function messagingPageForAction(action: Action, days = DEFAULT_DAYS): string | null {
  if (action.cli || !action.command) return null;
  if (action.command === "dead_letters") return messagingPage(DEAD_TAB, days);
  return action.command === "overview" ? messagingPage(OVERVIEW_TAB, days) : null;
}

/** The report a queue's name in a table opens: queue_info('orders') -> orders' own; null for any other call. */
export function queuePageFor(action: Action): string | null {
  const queue = action.args?.[0];
  if (action.cli || action.command !== "queue_info" || typeof queue !== "string") return null;
  return openRoute(MESSAGING, "queue_info", { name: queue });
}

/** What a link to a finding's place on the page says. */
export function messagingLabelFor(action: Action): string {
  return action.command === "dead_letters" ? "Open Dead letters" : "Open the overview";
}

/** Where a box on the map opens: its page or its report, run; null for one the page can't open (an HTTPS endpoint). */
export function boxRoute(box: MapBox): string | null {
  const opens = box.opens;
  if (!("command" in opens)) return null;
  return openRoute(opens.service, opens.command, opens.args);
}

function failingTopic(page: MessagingPage): string {
  const isFailingTopic = (box: MapBox) => box.kind === "SNS topic" && box.tone === "bad";
  return page.map.boxes.find(isFailingTopic)?.name ?? "";
}

/**
 * The verdict's buttons: Dead letters first when a dead-letter queue holds messages, then where the first topic that
 * fails sends its messages (follow), or the Queues tab when messages wait with no reader.
 */
export function messagingVerdictLinks(page: MessagingPage): MessagingLink[] {
  const links: MessagingLink[] = [];
  if (page.numbers.dead) {
    links.push({ label: "Open dead letters", href: messagingPage(DEAD_TAB, page.days), isPrimary: true });
  }
  const topic = failingTopic(page);
  if (topic) {
    const href = routeFor(MESSAGING, "follow", { name: topic, run: "1" });
    links.push({ label: `Follow ${topic}`, href, isPrimary: !links.length });
  } else if (page.numbers.unread) {
    links.push({ label: "Open queues", href: messagingPage("queues", page.days), isPrimary: !links.length });
  }
  return links;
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
