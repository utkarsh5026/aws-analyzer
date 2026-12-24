/**
 * A VPC's own page (`#/vpc/@vpc/acme-prod`): its tabs (Overview, drawn from the page's data, and report
 * blocks for the rest), where VPC's commands went (every one is a tab, or the list of VPCs), where a call in a finding goes, where a thing running inside opens, the verdict's
 * buttons, and the map's sides: which subnets lead, and which ways out each zone row reaches.
 */

import type { Exit, PageSubnet, Resident, VpcPage, VpcTable, ZoneRow } from "../api/vpc";
import type { Action } from "../blocks/types";
import { pageRoute, routeFor } from "./route";

export const VPC = "vpc";
export const VPC_KIND = "vpc";
/** The list of VPCs: #/vpc/vpcs, which the service's own address opens too. */
export const VPC_LIST_PAGE = "vpcs";
export const OVERVIEW_TAB = "overview";
export const DEFAULT_DAYS = 30;
export const MOST_DAYS = 90;

/** One tab of a VPC's page: its address, what it says, and the report of the page's data it draws ('' for Overview). */
export interface VpcTab {
  key: string;
  label: string;
  table: VpcTable | "";
  /** The command whose calls open the tab. */
  command: string;
  about: string;
  shows: string[];
  reads: string;
}

export const VPC_TABS: VpcTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    table: "",
    command: "vpc_info",
    about: "Can what runs here get out, and what should I fix first?",
    shows: ["Where each subnet's internet traffic goes, as a map", "What to fix first", "NAT traffic and cost"],
    reads: "EC2's Describe calls for the VPC and CloudWatch's AWS/NATGateway numbers",
  },
  {
    key: "subnets",
    label: "Subnets",
    table: "subnets",
    command: "subnets",
    about: "Which subnets are running out of addresses?",
    shows: ["Every subnet: zone, range, free addresses", "Its route table and whether it gets out"],
    reads: "EC2's subnets and route tables",
  },
  {
    key: "routes",
    label: "Routes",
    table: "routes",
    command: "routes",
    about: "Where does each route table send traffic?",
    shows: ["Each route table and the subnets that use it", "Every route, the ones to something gone marked"],
    reads: "EC2's route tables",
  },
  {
    key: "groups",
    label: "Security groups",
    table: "groups",
    command: "security_groups",
    about: "What can reach what runs here from the internet?",
    shows: ["What each group lets in and out, in words", "The rules open to the internet, and what uses them"],
    reads: "EC2's security groups and network interfaces",
  },
  {
    key: "endpoints",
    label: "Endpoints",
    table: "endpoints",
    command: "endpoints",
    about: "Which AWS services does it reach without the NAT gateway?",
    shows: ["Gateway endpoints (free) and interface endpoints (by the hour)", "What's missing or half set up"],
    reads: "EC2's VPC endpoints",
  },
  {
    key: "inside",
    label: "Inside",
    table: "inside",
    command: "inside",
    about: "What runs in this VPC, and where?",
    shows: ["Every Lambda function, domain, instance and database", "Its subnets and public addresses"],
    reads: "EC2's network interfaces",
  },
];

const TAB_OF_COMMAND = new Map(VPC_TABS.map((tab) => [tab.command, tab.key]));

/** The commands a VPC's page and the list of VPCs do: every one VPC has on the page. */
export const VPC_COMMANDS = [VPC_LIST_PAGE, ...VPC_TABS.map((tab) => tab.command)];

/** The tab an address names, the Overview when it names none or one there isn't. */
export function vpcTabOf(args: Record<string, string>): VpcTab {
  return VPC_TABS.find((tab) => tab.key === args.tab) ?? (VPC_TABS[0] as VpcTab);
}

/** The days an address asks for (days=), DEFAULT_DAYS when it asks for none or a number out of range. */
export function daysOf(args: Record<string, string>): number {
  const days = Number(args.days);
  const isUsable = Number.isInteger(days) && days >= 1 && days <= MOST_DAYS;
  return isUsable ? days : DEFAULT_DAYS;
}

/** A VPC's page, on a tab (the Overview when ''), for `days` days (left out when it's the default). */
export function vpcPage(name: string, tab = "", days = DEFAULT_DAYS): string {
  const args: Record<string, string> = {};
  if (tab && tab !== OVERVIEW_TAB) args.tab = tab;
  if (days !== DEFAULT_DAYS) args.days = String(days);
  return pageRoute(VPC, VPC_KIND, name, args);
}

function namedVpc(action: Action): string {
  const named = action.kwargs?.vpc ?? action.args?.[0];
  return typeof named === "string" ? named : "";
}

/**
 * Where a call in a finding goes on `name`'s page (`label` and `id` being the VPC's other names): subnets() -> the
 * Subnets tab, security_groups() -> Security groups, vpc_info() -> Overview; null for a command, a call about another
 * VPC or one with no tab.
 */
export function vpcPageForAction(names: string[], action: Action, days = DEFAULT_DAYS): string | null {
  if (action.cli || !action.command) return null;
  const tab = TAB_OF_COMMAND.get(action.command);
  const named = namedVpc(action);
  const isAboutIt = named === "" || names.includes(named);
  if (!tab || !isAboutIt) return null;
  return vpcPage(names[0] ?? named, tab, days);
}

/** The place a command's form texts open: a tab of the VPC they name, else the list of VPCs. */
export function vpcPlaceOfCommand(command: string, args: Record<string, string>): string {
  const tab = TAB_OF_COMMAND.get(command);
  return tab && args.vpc ? vpcPage(args.vpc, tab, daysOf(args)) : routeFor(VPC, VPC_LIST_PAGE);
}

/** The place a call in a report opens; null for a CLI command or one that isn't VPC's. */
export function vpcPlaceOfCall(action: Action): string | null {
  if (action.cli || !action.command || !VPC_COMMANDS.includes(action.command)) return null;
  const days = String(action.kwargs?.days ?? "");
  return vpcPlaceOfCommand(action.command, { vpc: namedVpc(action), days });
}

/** What a link to a finding's place on the page says. */
export function vpcLabelFor(action: Action): string {
  const tab = VPC_TABS.find((each) => each.command === action.command);
  return tab ? `Open ${tab.label}` : "Open it";
}

/** Where a thing running in the VPC opens: a Lambda function's page, an OpenSearch domain's page; null otherwise. */
export function residentRoute(kind: string, name: string): string | null {
  if (!name) return null;
  if (kind === "lambda") return pageRoute("lambda_functions", "function", name);
  if (kind === "opensearch") return pageRoute("opensearch", "store", name);
  return null;
}

/** The private subnets of a zone first (they're what the map is about), then its public ones. */
export function privateFirst(row: ZoneRow): PageSubnet[] {
  return [...row.subnets].sort((a, b) => Number(a.is_public) - Number(b.is_public));
}

/** Every private subnet on the map, by zone; public subnets are said in one quiet line under it. */
export function mappedSubnets(page: VpcPage): PageSubnet[] {
  return page.map.zones.flatMap((row) => row.subnets.filter((subnet) => !subnet.is_public));
}

/** The public subnets, which the map names in one line. */
export function publicSubnets(page: VpcPage): PageSubnet[] {
  return page.map.zones.flatMap((row) => row.subnets.filter((subnet) => subnet.is_public));
}

/** The ways out the map draws as boxes, in the order it stacks them: NAT gateways, the internet gateway, endpoints. */
export function mappedExits(page: VpcPage): Exit[] {
  const order: Record<string, number> = { nat: 0, igw: 1, gateway_endpoint: 2, interface_endpoint: 3, missing: 4 };
  return [...page.map.exits].sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9));
}

/** The exit a subnet's wire goes to: its NAT or internet gateway, else none. */
export function exitOf(subnet: PageSubnet, exits: Exit[]): Exit | null {
  return exits.find((exit) => exit.id === subnet.exit) ?? null;
}

/** The residents a subnet's line names, the stranded first, at most `most`, and how many more. */
export function residentsShown(residents: Resident[], most: number): { shown: Resident[]; more: number } {
  const ordered = [...residents].sort((a, b) => Number(b.stranded) - Number(a.stranded));
  return { shown: ordered.slice(0, most), more: Math.max(0, ordered.length - most) };
}

/** 'gets out', "can't get out", ... for a subnet's state. */
export function stateWords(subnet: PageSubnet): string {
  const words: Record<string, string> = {
    out: "gets out",
    public: "public",
    broken: "can't get out",
    private: "endpoints only",
    elsewhere: "not followed",
    unknown: "not known",
  };
  return words[subnet.state] ?? subnet.state;
}

/**
 * The verdict's buttons: the fixes first when a subnet can't get out, then the Subnets tab when one is almost out of
 * addresses, else what runs inside.
 */
export function vpcVerdictLinks(page: VpcPage): { label: string; href: string; isPrimary: boolean }[] {
  const name = page.vpc.label;
  const links = [];
  const broken = mappedSubnets(page).filter((subnet) => subnet.state === "broken");
  if (broken.length) links.push({ label: "See the fix", href: "#aa-vpc-fixes", isPrimary: true });
  links.push({ label: "Subnets", href: vpcPage(name, "subnets", page.days), isPrimary: !broken.length });
  links.push({ label: "What runs inside", href: vpcPage(name, "inside", page.days), isPrimary: false });
  return links.slice(0, 2);
}

/** The GB a NAT gateway carried, in words: '106 GB', '0.4 GB', '—' when it wasn't read. */
export function gbWords(gb: number | null): string {
  if (gb === null) return "—";
  return gb >= 10 ? `${Math.round(gb).toLocaleString("en-US")} GB` : `${gb.toFixed(1)} GB`;
}
