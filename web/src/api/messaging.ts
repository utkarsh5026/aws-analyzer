/**
 * SQS, SNS and EventBridge's page as the server sends it (GET /api/messaging/overview?days=,
 * server/messaging_pages.py): the verdict, the strip's numbers, the region as a map, what to fix, the dead-letter
 * queues, what waits, what it costs, and the Queues, Topics, Rules and Dead letters tabs as report blocks.
 */

import type { PageFinding } from "./errors";
import type { ReportBlocks } from "./types";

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
  move_back: string;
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

export type MessagingTable = "queues" | "topics" | "rules" | "dead";

export interface MessagingPage {
  region: string;
  days: number;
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
  tables: Record<MessagingTable, ReportBlocks>;
}
