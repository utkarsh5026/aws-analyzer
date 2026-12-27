/** What GET /api/vpc/vpcs answers: the region's VPCs, read in two steps (server/vpc_list.py). */

import type { Part } from "../blocks/types";
import type { PageFinding } from "./errors";
import type { WayState } from "./vpc";

/** The steps the list is read in, in order: the VPCs with everything in them, then their NAT gateways' traffic. */
export type VpcListStep = "list" | "traffic";

/** One subnet, a square on its VPC's line. */
export interface ListedSubnet {
  label: string;
  zone: string;
  state: WayState;
  /** Its way out in words. */
  way: string;
  /** How many things run in it. */
  things: number;
  free_ips: number;
}

/** How many things of a kind run in a VPC: { kind: 'lambda', words: 'Lambda functions', count: 2 }. */
export interface ThingCount {
  kind: string;
  words: string;
  count: number;
}

/** One VPC's line in the list, as far as the steps have read it. */
export interface ListedVpc {
  id: string;
  name: string;
  label: string;
  /** What opens its page: its name, or its ID when it has none or shares it. */
  ref: string;
  cidr: string;
  more_cidrs: number;
  is_default: boolean;
  subnets: ListedSubnet[];
  zones: number;
  /** Private subnets where something runs, and how many of them get out. */
  private_subnets: number;
  getting_out: number;
  nat_gateways: number;
  has_internet_gateway: boolean;
  things: ThingCount[];
  /** Its pill: a word or two, its tone ('bad', 'warn', 'ok', 'idle') and why. */
  status: string;
  tone: string;
  why: string;
  headline: string;
  findings: PageFinding[];
  /** The NAT gateways' GB over the list's days; null until it's read, or when CloudWatch couldn't be. */
  nat_gb: number | null;
  /** That GB a UTC day, oldest first. */
  trend: number[];
  monthly_cost: number | null;
  cost_note: string;
  /** Its place in a "problems first" order, compared item by item, higher first. */
  rank: number[];
}

/** A note above the list, its words as parts. */
export interface VpcListNote {
  level: string;
  message: string;
  parts: Part[];
}

/** The VPCs in a region as far as `steps` have read them. */
export interface VpcListing {
  region: string;
  steps: VpcListStep[];
  days: number;
  until: string | null;
  vpcs: ListedVpc[];
  notes: VpcListNote[];
  metrics_read: number;
  read_cost: number;
  read_at: string;
  from_memory: boolean;
}
