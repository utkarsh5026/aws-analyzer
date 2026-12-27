/**
 * A VPC's page as the server sends it (GET /api/vpc/vpcs/<vpc>?days=, server/vpc_pages.py): the verdict, the strip's
 * numbers, the zones and their subnets with where each one's internet traffic goes, what to fix, what runs inside,
 * the NAT gateways' traffic a day, what it costs, and the Subnets, Routes, Security groups, Endpoints and Inside tabs
 * as report blocks.
 */

import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";
import type { ReportBlocks } from "./types";

export interface PageVpc {
  id: string;
  name: string;
  label: string;
  cidr: string;
  region: string;
  is_default: boolean;
}

export interface VpcVerdict {
  headline: string;
  detail: string;
  /** 'bad', 'warn', 'ok', or '' when nothing runs there. */
  tone: string;
}

export interface VpcNumbers {
  private_subnets: number;
  getting_out: number;
  /** The fewest free addresses in a subnet where something runs; null when nothing runs. */
  fewest_free: number | null;
  fewest_free_subnet: string;
  /** GB through the NAT gateways in the window; null when CloudWatch couldn't be read. */
  nat_gb: number | null;
  things: number;
  monthly: number;
}

/** One thing running in a subnet. */
export interface Resident {
  kind: string;
  kind_words: string;
  name: string;
  interfaces: number;
  stranded: boolean;
}

/** 'out', 'public', 'broken', 'private', 'elsewhere' or 'unknown'. */
export type WayState = "out" | "public" | "broken" | "private" | "elsewhere" | "unknown";

export interface PageSubnet {
  id: string;
  label: string;
  zone: string;
  cidr: string;
  free_ips: number;
  size: number;
  route_table: string;
  state: WayState;
  tone: string;
  way: string;
  /** The id of the exit it goes to ('nat-…', 'igw-…'), '' for none. */
  exit: string;
  says: string;
  fix: string;
  is_public: boolean;
  residents: Resident[];
  endpoints: string[];
  pays_nat_for: string[];
}

export type ExitKind = "nat" | "igw" | "gateway_endpoint" | "interface_endpoint" | "missing";

export interface Exit {
  id: string;
  kind: ExitKind;
  label: string;
  detail: string;
  tone: string;
  zone: string;
  gb: number | null;
  problem: string;
}

export interface ZoneRow {
  zone: string;
  subnets: PageSubnet[];
}

export interface VpcMap {
  zones: ZoneRow[];
  exits: Exit[];
}

export interface PageThing {
  kind: string;
  kind_words: string;
  label: string;
  interfaces: number;
  subnets: string[];
  public_ips: string[];
  stuck: boolean;
}

export interface DayGb {
  day: string;
  gb: number;
}

export interface VpcCostPart {
  label: string;
  monthly: number;
  basis: string;
}

export type VpcTable = "subnets" | "routes" | "groups" | "endpoints" | "inside";

export interface VpcPage {
  vpc: PageVpc;
  days: number;
  until?: string | null;
  read_at: string;
  verdict: VpcVerdict;
  numbers: VpcNumbers;
  map: VpcMap;
  findings: PageFinding[];
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  passing: string[];
  things: PageThing[];
  nat_daily: DayGb[];
  cost: VpcCostPart[];
  monthly: number;
  notes: string[];
  errors: Record<string, string>;
  tables: Record<VpcTable, ReportBlocks>;
}
