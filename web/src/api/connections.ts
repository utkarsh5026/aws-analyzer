/** What a knowledge base is connected to, as the server answers it (server/kb_connections.py). */

import type { Tone } from "../blocks/types";
import type { PageFinding } from "./errors";
import type { FilePage, KbSummary } from "./kb";

export interface ConnectionFact {
  label: string;
  value: string;
  tone: Tone;
  /** A value to read letter by letter: an ID, a field's name. */
  code: boolean;
}

/** What a thing on the map opens; `lib/connections.ts` turns it into an address. */
export interface Opening {
  label: string;
  /**
   * 'bucket' (its files), 'store', 'index', 'documents', 'function', 'queue', 'topic', 'rule',
   * 'bus', 'bucket_page', 'kb', 'models', 'tab' or 'console'.
   */
  kind: string;
  target: string;
  options: Record<string, string>;
}

/** One thing on the map. */
export interface ConnectionNode {
  key: string;
  /** Where it's drawn: 'files', 'cut', 'model', 'store', 'index', 'field', 'beside', 'agent', 'function', 'here', 'kb'; on a bucket's, 'in', 'here', 'readers', 'out', 'rules'. */
  lane: string;
  icon: string;
  name: string;
  /** What it is, in words. */
  kind: string;
  says: string;
  note: string;
  tone: Tone;
  facts: ConnectionFact[];
  opens: Opening[];
  /** What stops if it goes away. */
  gone: string;
  /** On the region's map, the knowledge bases that rely on it. */
  users: string[];
}

export interface ConnectionWire {
  start: string;
  end: string;
  tone: Tone;
  /** One is part of the other: a path runs through it, but there's no wire to draw. */
  is_inside: boolean;
}

export interface Connections {
  kb: KbSummary;
  headline: string;
  nodes: ConnectionNode[];
  wires: ConnectionWire[];
  notes: string[];
  role: { name: string; console: string };
  read_at: string;
  from_memory: boolean;
}

/** What a check found out about one thing on the map. */
export interface NodeNews {
  key: string;
  facts: ConnectionFact[];
  name: string;
  note: string;
  tone: Tone;
}

/** One thing the knowledge base's role needs, and what its IAM policies say. */
export interface RoleCheck {
  words: string;
  decision: "allowed" | "denied" | "unknown";
  action: string;
  resource: string;
  node: string;
  why: string;
}

export interface ConnectionChecks {
  news: NodeNews[];
  role: RoleCheck[];
  role_note: string;
  problems: string[];
  notes: string[];
}

export interface TraceField {
  role: string;
  /** '' for a store that keeps the vector itself, not in a field. */
  name: string;
}

/** One file followed into the index. */
export interface TracePage {
  page: FilePage;
  trace: { reached: number; headline: string; says: string; tone: Tone; needs_sync: boolean };
  cut: string;
  model: string;
  dims: number | null;
  store: string;
  store_name: string;
  index: string;
  fields: TraceField[];
  sync_command: string;
}

export interface RegionConnections {
  region: string;
  headline: string;
  nodes: ConnectionNode[];
  wires: ConnectionWire[];
  notes: string[];
  read_at: string;
}

const KBS = "api/bedrock_kb/kbs";
export const REGION_CONNECTIONS = "api/bedrock_kb/connections";

export function connectionsAddress(kb: string): string {
  return `${KBS}/${encodeURIComponent(kb)}/connections`;
}

export function traceAddress(kb: string, uri: string): string {
  return `${KBS}/${encodeURIComponent(kb)}/trace?${new URLSearchParams({ uri })}`;
}

/** What a bucket is connected to by its own settings (server/s3_connections.py). */
export interface BucketConnections {
  bucket: string;
  headline: string;
  nodes: ConnectionNode[];
  wires: ConnectionWire[];
  findings: PageFinding[];
  notes: string[];
  read_at: string;
}

export function bucketConnectionsAddress(bucket: string): string {
  return `api/s3/buckets/${encodeURIComponent(bucket)}/connections`;
}
