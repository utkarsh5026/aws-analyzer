/**
 * SQS, SNS and EventBridge's page as the server sends it (GET /api/messaging/overview?days=,
 * server/messaging_pages.py): the verdict, the strip's numbers, the region as a map, what to fix, the dead-letter
 * queues, what waits, what it costs, and the Queues, Topics and Rules lists; and a queue's, topic's or rule's own page
 * (GET /api/messaging/thing, server/messaging_things.py).
 */

import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";

export interface RegionVerdict {
  headline: string;
  detail: string;
  /** 'bad', 'warn', 'ok', or '' when there's nothing to judge. */
  tone: string;
}

export interface DayCount {
  day: string;
  arrived: number;
}

export interface RegionNumbers {
  queues: number;
  topics: number;
  rules: number;
  arrived: number;
  daily: DayCount[];
  /** Deliveries SNS and EventBridge gave up on; null when CloudWatch couldn't be read. */
  failed: number | null;
  attempted: number | null;
  dead: number;
  /** Seconds until the oldest message in a dead-letter queue is deleted. */
  dead_left_s: number | null;
  unread: number;
  unread_queue: string;
}

/** Where a box goes when it's clicked: a command (its page when it has one) and its arguments. */
export interface Opens {
  service: string;
  command: string;
  args: Record<string, string>;
}

export interface MapBox {
  key: string;
  /** 0 sends, 1 lands in, 2 reads or catches its failures. */
  column: number;
  /** Its place in the column, from 0; fractional where it sits between the things it links. */
  row: number;
  kind: string;
  name: string;
  detail: string;
  /** 'bad', 'warn', 'quiet' or ''. */
  tone: string;
  /** Empty for something the page can't open (an HTTPS endpoint). */
  opens: Opens | Record<string, never>;
  /** The messages a dead-letter queue holds, 0 for anything else. */
  stuck: number;
  /** Whether it's the thing the map is about (a thing's own page). */
  is_here: boolean;
}

export interface MapWire {
  source: string;
  target: string;
  /** 'bad' when every message on it fails, 'quiet' when nothing went along it, else ''. */
  tone: string;
  label: string;
  /** How many went along it in the window, at most; null when it wasn't read. */
  messages: number | null;
}

export interface RegionMap {
  boxes: MapBox[];
  wires: MapWire[];
  left_out: number;
}

export interface LetIn {
  senders: string;
  receiver: string;
  receiver_kind: string;
  command: string;
  note: string;
}

export interface DeadLetterRow {
  name: string;
  messages: number;
  oldest_s: number | null;
  kept_s: number;
  left_s: number | null;
  catches: string[];
  /** The functions that read the queues those messages failed in: their logs say why. */
  failed_in: string[];
  move_back: string;
  findings: PageFinding[];
}

export interface WaitingRow {
  name: string;
  waiting: number;
  in_flight: number;
  oldest_s: number | null;
  has_reader: boolean;
  is_dlq: boolean;
}

export interface CostPart {
  label: string;
  monthly: number;
}

/** What every line of a list says: the thing's name, how it stands in a word or two, and in what tone. */
export interface Listed {
  name: string;
  status: string;
  tone: string;
}

export interface ListedQueue extends Listed {
  /** 'standard', 'FIFO' or 'dead letters'. */
  kind: string;
  waiting: number;
  in_flight: number;
  oldest_s: number | null;
  kept_s: number;
  /** Null when CloudWatch wasn't read, and for a dead-letter queue, whose arrivals it doesn't count. */
  sent: number | null;
  handled: number | null;
  daily: number[];
  senders: string[];
  readers: string[];
  dlq: string;
  monthly: number | null;
}

export interface ListedTopic extends Listed {
  kind: string;
  receivers: string[];
  pending: number;
  published: number | null;
  delivered: number | null;
  failed: number | null;
  filtered: number | null;
  daily: number[];
  monthly: number | null;
}

export interface ListedRule extends Listed {
  bus: string;
  matches: string;
  is_schedule: boolean;
  receivers: string[];
  matched: number | null;
  sent: number | null;
  failed: number | null;
  daily: number[];
}

export interface Listings {
  queues: ListedQueue[];
  topics: ListedTopic[];
  rules: ListedRule[];
  /** The sentence each tab opens with, by the tab's key. */
  verdicts: Record<string, RegionVerdict>;
}

export interface MessagingPage {
  region: string;
  days: number;
  until?: string | null;
  read_at: string;
  verdict: RegionVerdict;
  numbers: RegionNumbers;
  map: RegionMap;
  findings: PageFinding[];
  passing: string[];
  let_in: LetIn[];
  dead_letters: DeadLetterRow[];
  waiting: WaitingRow[];
  cost: CostPart[];
  monthly: number | null;
  notes: string[];
  errors: Record<string, string>;
  lists: Listings;
}

export interface StripNumber {
  label: string;
  /** Null when it wasn't read, or there's none. */
  value: number | null;
  unit: "count" | "seconds" | "money";
  note: string;
  tone: string;
  daily: number[];
}

export interface Setting {
  name: string;
  value: string;
  meaning: string;
}

/** Something on one side of a queue, topic or rule, with facts about the link as label and value. */
export interface Neighbour {
  kind: string;
  name: string;
  status: string;
  tone: string;
  facts: [string, string][];
  /** A subscription's filter policy as written, null for none. */
  source: Record<string, unknown> | null;
  opens: Opens | Record<string, never>;
}

export interface DaySides {
  day: string;
  first: number;
  second: number;
}

export interface ThingStory {
  kind_words: string;
  about: string;
  verdict: RegionVerdict;
  strip: StripNumber[];
  passing: string[];
  settings: Setting[];
  before: Neighbour[];
  after: Neighbour[];
  /** What `daily`'s two numbers are ('Came in', 'Handled'); the second counts failures when `second_is_bad`. */
  first: string;
  second: string;
  second_is_bad: boolean;
  daily: DaySides[];
  /** A rule's event pattern as written, null for a schedule and anything else. */
  source: Record<string, unknown> | null;
}

/** One look at a queue; `dead` is what its dead-letter queue held, null without one or when it wasn't read. */
export interface QueueLook {
  at: string;
  visible: number;
  in_flight: number;
  delayed: number;
  dead: number | null;
}

/** A queue as its live stream sends it (GET /api/live/messaging/queue?name=, server/queue_live.py). */
export interface QueueSample {
  read_at: string;
  queue: string;
  visible: number;
  in_flight: number;
  delayed: number;
  dead: number | null;
  dead_letter_queue: string;
  /** CloudWatch's, a few minutes behind; null for an empty queue or when it wasn't read. */
  oldest_s: number | null;
  /** Whether it catches other queues' failures. */
  is_catcher: boolean;
  /** The Lambda functions that read it. */
  readers: string[];
  /** What it's doing right now, and how many messages failed over the looks kept. */
  story: RegionVerdict & { failed: number };
  /** Every look the server keeps, oldest first. */
  history: QueueLook[];
}

export interface ThingPage {
  kind: "queue" | "topic" | "rule";
  name: string;
  arn: string;
  region: string;
  days: number;
  until?: string | null;
  read_at: string;
  story: ThingStory;
  map: RegionMap;
  findings: PageFinding[];
  let_in: LetIn[];
  notes: string[];
  /** What Nim answers when asked; empty when nothing's wrong. */
  answers: NimAnswer[];
}
