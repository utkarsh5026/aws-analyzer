/**
 * Where each private subnet's internet traffic goes, as the server worked it out (vpc/analysis/routing.py): the
 * subnets on the left, a card each under its zone with what runs there; the ways out in the middle (NAT and internet
 * gateways, endpoints, and the S3 endpoint that's missing); where they lead on the right. A subnet that gets out has a
 * green wire, one that can't a red dotted wire with a cross where it's refused, and what lies beyond a way out a faint
 * one. Dots go from each subnet where something runs, out through its gateway, or bounce off the cross. The cards are
 * HTML; the wires are one SVG over them, drawn between the cards as they're laid out.
 */

import type { LucideIcon } from "lucide-preact";
import { Box, Cloud, Database, Globe, Network, Server } from "lucide-preact";
import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Exit, PageSubnet, Resident, VpcPage } from "../../api/vpc";
import { type Curve, dotsFor, type Flow, wirePath } from "../../lib/traffic";
import {
  exitOf,
  gbWords,
  mappedExits,
  mappedSubnets,
  publicSubnets,
  residentRoute,
  residentsShown,
  stateWords,
} from "../../lib/vpcPage";
import { Icon } from "../Icon";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { TRAFFIC_WORDS, Traffic } from "../Traffic";

const MOST_RESIDENTS = 4;
const CROSS_RADIUS = 7;
const CROSS_ARM = 3;
const CROSS_BEFORE = 20;
const INTERNET = "end-internet";
const PRIVATELY = "end-aws";
const SERVICE_ICONS: Record<string, string> = { lambda: "lambda", opensearch: "opensearch", sagemaker: "sagemaker" };
const KIND_ICONS: Record<string, LucideIcon> = { instance: Server, rds: Database, load_balancer: Network };
const EXIT_KINDS: Record<string, string> = {
  nat: "NAT gateway",
  igw: "Internet gateway",
  gateway_endpoint: "Gateway endpoint",
  interface_endpoint: "Interface endpoint",
  missing: "Missing",
};

const MAP = [
  "aa-vpc-map tw:relative tw:grid tw:grid-cols-[minmax(260px,1.5fr)_minmax(60px,.7fr)_minmax(170px,1fr)_minmax(40px,.5fr)_minmax(120px,.7fr)]",
  "tw:items-center tw:gap-y-3",
].join(" ");
const CARD = [
  "aa-vpc-card tw:relative tw:rounded-[10px] tw:border tw:border-line-2 tw:bg-paper tw:py-2 tw:px-3 tw:min-w-0",
  "tw:[&.aa-tone-bad]:border-[color-mix(in_srgb,var(--bad)_45%,var(--surface))] tw:[&.aa-tone-bad]:bg-bad-soft",
  "tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-tone-warn]:bg-warn-soft",
  "tw:[&.aa-tone-ok]:border-[color-mix(in_srgb,var(--ok)_35%,var(--line-2))]",
].join(" ");
const PILL = [
  "aa-vpc-pill tw:flex-none tw:py-px tw:px-2 tw:rounded-full tw:text-[.68rem] tw:font-semibold tw:bg-paper-2",
  "tw:text-muted tw:[&.aa-tone-ok]:text-ok tw:[&.aa-tone-ok]:bg-[color-mix(in_srgb,var(--ok)_12%,var(--surface))]",
  "tw:[&.aa-tone-bad]:text-bad tw:[&.aa-tone-bad]:bg-[color-mix(in_srgb,var(--bad)_14%,var(--surface))]",
  "tw:[&.aa-tone-warn]:text-warn tw:[&.aa-tone-warn]:bg-warn-soft",
].join(" ");
const CHIP = [
  "aa-vpc-thing tw:inline-flex tw:items-center tw:gap-1 tw:py-0.5 tw:px-1.5 tw:rounded-md tw:border tw:border-line",
  "tw:bg-surface tw:text-[.72rem] tw:font-mono tw:text-ink tw:no-underline tw:max-w-[150px] tw:overflow-hidden",
  "tw:text-ellipsis tw:whitespace-nowrap tw:[&_img]:w-3.5 tw:[&_img]:h-3.5 tw:[&_img]:rounded-[3px]",
  "tw:[&.aa-stranded]:border-[color-mix(in_srgb,var(--bad)_40%,var(--line))] tw:[a&:hover]:border-accent",
].join(" ");
const WAY = [
  "aa-vpc-way tw:rounded-[10px] tw:border tw:border-line-2 tw:bg-paper tw:py-2 tw:px-3 tw:min-w-0",
  "tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-bad]:bg-bad-soft",
  "tw:[&.aa-tone-warn]:border-dashed tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-tone-warn]:bg-warn-soft",
].join(" ");
const WAY_KIND = "tw:text-[.6rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.07em] tw:text-muted";
const END = [
  "aa-vpc-end tw:flex tw:flex-col tw:items-center tw:gap-1 tw:text-center tw:text-[.78rem] tw:text-muted",
  "tw:[&_svg]:text-ink",
].join(" ");
const ZONE = "aa-vpc-zone tw:text-[.66rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.08em] tw:text-muted";
const WIRE = "aa-vpc-wire tw:fill-none";
const WIRE_LOOKS: Record<string, string> = {
  ok: "tw:stroke-[color-mix(in_srgb,var(--ok)_70%,var(--line))] tw:[stroke-dasharray:5_7]",
  bad: "aa-bad tw:stroke-bad tw:[stroke-dasharray:3_4]",
  quiet: "aa-quiet tw:stroke-line-2 tw:[stroke-dasharray:2_5]",
};

interface Link {
  from: string;
  to: string;
  tone: "ok" | "bad" | "quiet";
  label?: string;
}

interface Rect {
  left: number;
  right: number;
  middle: number;
}

function subnetKey(subnet: PageSubnet): string {
  return `subnet-${subnet.id}`;
}

function exitKey(exit: Exit): string {
  return `exit-${exit.id}`;
}

function brokenLabel(exit: Exit): string {
  return exit.kind === "igw" ? "no public address" : "goes nowhere";
}

function subnetLink(subnet: PageSubnet, exits: Exit[]): Link | null {
  const exit = exitOf(subnet, exits);
  if (subnet.state === "private") {
    const endpoint = exits.find((each) => each.kind.endsWith("endpoint"));
    return endpoint ? { from: subnetKey(subnet), to: exitKey(endpoint), tone: "quiet" } : null;
  }
  if (!exit) return null;
  const link: Link = { from: subnetKey(subnet), to: exitKey(exit), tone: "ok" };
  return subnet.state === "broken" ? { ...link, tone: "bad", label: brokenLabel(exit) } : link;
}

function onwardLink(exit: Exit): Link | null {
  if (exit.kind === "missing") return null;
  const isPrivate = exit.kind.endsWith("endpoint");
  return { from: exitKey(exit), to: isPrivate ? PRIVATELY : INTERNET, tone: exit.tone === "bad" ? "bad" : "quiet" };
}

/** Every wire the map draws: each private subnet to its way out, and each way out to where it leads. */
export function mapLinks(subnets: PageSubnet[], exits: Exit[]): Link[] {
  const links: Link[] = [];
  for (const subnet of subnets) {
    const link = subnetLink(subnet, exits);
    if (link) links.push(link);
  }
  for (const exit of exits) {
    const link = onwardLink(exit);
    if (link) links.push(link);
  }
  return links;
}

function ResidentIcon({ kind }: { kind: string }) {
  const service = SERVICE_ICONS[kind];
  if (service) return <img src={`static/icons/${service}.svg`} alt="" />;
  return <Icon of={KIND_ICONS[kind] ?? Box} size={13} />;
}

function ResidentChip({ resident }: { resident: Resident }) {
  const href = residentRoute(resident.kind, resident.name);
  const look = `${CHIP}${resident.stranded ? " aa-stranded" : ""}`;
  const title = `${resident.kind_words} ${resident.name}${resident.stranded ? ": can't get out from here" : ""}`;
  const inside = (
    <>
      <ResidentIcon kind={resident.kind} />
      {resident.name}
    </>
  );
  return href ? (
    <a class={look} href={href} title={title}>
      {inside}
    </a>
  ) : (
    <span class={look} title={title}>
      {inside}
    </span>
  );
}

function freeWords(subnet: PageSubnet): string {
  return `${subnet.cidr} · ${subnet.free_ips.toLocaleString("en-US")} free`;
}

function SubnetCard({ subnet, step }: { subnet: PageSubnet; step: number }) {
  const { shown, more } = residentsShown(subnet.residents, MOST_RESIDENTS);
  const tone = subnet.tone ? ` aa-tone-${subnet.tone}` : "";
  return (
    <div
      class={`${CARD}${tone} ${OV_ENTER}`}
      style={{ "--aa-step": step }}
      data-key={subnetKey(subnet)}
      title={subnet.says}
    >
      <div class="tw:flex tw:items-center tw:gap-2 tw:min-w-0">
        <span class="tw:font-mono tw:text-[.84rem] tw:font-semibold tw:whitespace-nowrap">{subnet.label}</span>
        <span class="tw:flex-1" />
        <span class={`${PILL}${tone}`}>{stateWords(subnet)}</span>
      </div>
      <p class="tw:mt-0.5 tw:mb-1.5 tw:text-muted tw:text-[.72rem] tw:font-mono">{freeWords(subnet)}</p>
      {shown.length ? (
        <div class="tw:flex tw:flex-wrap tw:gap-1">
          {shown.map((resident) => (
            <ResidentChip key={`${resident.kind}|${resident.name}`} resident={resident} />
          ))}
          {more ? <span class="tw:text-muted tw:text-[.72rem] tw:self-center">{`+${more} more`}</span> : null}
        </div>
      ) : (
        <p class="tw:m-0 tw:text-muted tw:text-[.74rem]">nothing runs here</p>
      )}
    </div>
  );
}

function exitName(exit: Exit): string {
  return exit.kind === "nat" || exit.kind === "igw" ? exit.detail : exit.label;
}

function exitDetail(exit: Exit): string {
  if (exit.kind === "nat") return exit.problem || `zone ${exit.zone || "?"} · ${gbWords(exit.gb)} carried`;
  if (exit.kind === "igw") return "only for a public address";
  return exit.detail;
}

function ExitBox({ exit, step }: { exit: Exit; step: number }) {
  const tone = exit.tone ? ` aa-tone-${exit.tone}` : "";
  return (
    <div
      class={`${WAY}${tone} ${OV_ENTER}`}
      style={{ "--aa-step": step }}
      data-key={exitKey(exit)}
      title={exit.problem}
    >
      <div class={WAY_KIND}>{EXIT_KINDS[exit.kind] ?? exit.kind}</div>
      <div class="tw:font-mono tw:text-[.78rem] tw:font-medium tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
        {exitName(exit)}
      </div>
      <div class="tw:text-muted tw:text-[.72rem] tw:overflow-hidden tw:text-ellipsis">{exitDetail(exit)}</div>
    </div>
  );
}

function rectOf(element: Element, box: DOMRect): Rect {
  const own = element.getBoundingClientRect();
  return { left: own.left - box.left, right: own.right - box.left, middle: own.top - box.top + own.height / 2 };
}

/** Each card's place in the map, read from the page as it's laid out and again whenever the map changes size. */
function useRects(): [RefObject<HTMLDivElement | null>, Map<string, Rect>] {
  const ref = useRef<HTMLDivElement>(null);
  const [rects, setRects] = useState(new Map<string, Rect>());
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const box = element.getBoundingClientRect();
      const found = new Map<string, Rect>();
      for (const card of element.querySelectorAll<HTMLElement>("[data-key]")) {
        found.set(card.dataset.key ?? "", rectOf(card, box));
      }
      setRects(found);
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);
  return [ref, rects];
}

function Cross({ x, y }: { x: number; y: number }) {
  return (
    <g class="aa-vpc-cross">
      <circle cx={x} cy={y} r={CROSS_RADIUS} class="tw:fill-surface tw:stroke-bad" stroke-width="1.5" />
      <path
        d={`M${x - CROSS_ARM} ${y - CROSS_ARM}L${x + CROSS_ARM} ${y + CROSS_ARM}M${x + CROSS_ARM} ${y - CROSS_ARM}L${x - CROSS_ARM} ${y + CROSS_ARM}`}
        class="tw:stroke-bad"
        stroke-width="1.6"
        stroke-linecap="round"
      />
    </g>
  );
}

function curveOf(from: Rect, to: Rect): Curve {
  return { startX: from.right, startY: from.middle, endX: to.left - 3, endY: to.middle };
}

const DOTS_FROM_A_SUBNET = 2;

/**
 * What moves on the map: from each subnet where something runs to its way out, turned away where there is none, then on
 * from each gateway something got to, more dots from one that carried more.
 */
export function wayFlows(subnets: PageSubnet[], exits: Exit[], rects: Map<string, Rect>): Flow[] {
  const isLivedIn = new Set(subnets.filter((subnet) => subnet.residents.length).map(subnetKey));
  const links = mapLinks(subnets, exits);
  const reached = new Set(
    links.filter((link) => link.tone === "ok" && isLivedIn.has(link.from)).map((link) => link.to),
  );
  const busiest = Math.max(0, ...exits.map((exit) => exit.gb ?? 0));
  const amounts = new Map(exits.map((exit) => [exitKey(exit), exit.gb]));
  return links.flatMap((link) => {
    const from = rects.get(link.from);
    const to = rects.get(link.to);
    const isOnward = reached.has(link.from);
    const isFromSubnet = isLivedIn.has(link.from) && link.tone !== "quiet";
    if (!(from && to) || !(isOnward || isFromSubnet)) return [];
    const carried = amounts.get(link.from) ?? null;
    const dots = isFromSubnet ? DOTS_FROM_A_SUBNET : carried === null ? 1 : dotsFor(carried, busiest);
    return [
      {
        key: `${link.from}>${link.to}`,
        curve: curveOf(from, to),
        dots,
        refused: link.tone === "bad" ? dots : 0,
        stopsBefore: CROSS_BEFORE + CROSS_RADIUS,
        leg: isOnward ? 1 : 0,
      },
    ];
  });
}

function Wire({ link, from, to }: { link: Link; from: Rect; to: Rect }) {
  const curve = curveOf(from, to);
  const { endX } = curve;
  const look = WIRE_LOOKS[link.tone];
  const path = wirePath(curve);
  return (
    <>
      <path class={`${WIRE} ${look}`} stroke-width={link.tone === "bad" ? 1.8 : 1.6} d={path} />
      {link.tone === "bad" ? <Cross x={endX - CROSS_BEFORE} y={to.middle} /> : null}
      {link.label ? (
        <text x={endX - CROSS_BEFORE - 12} y={to.middle - 10} text-anchor="end" class="tw:fill-bad tw:text-[.66rem]">
          {link.label}
        </text>
      ) : null}
    </>
  );
}

function Wires({ links, rects }: { links: Link[]; rects: Map<string, Rect> }) {
  return (
    <svg
      class="tw:absolute tw:inset-0 tw:w-full tw:h-full tw:overflow-visible tw:pointer-events-none"
      aria-hidden="true"
    >
      {links.map((link) => {
        const from = rects.get(link.from);
        const to = rects.get(link.to);
        return from && to ? <Wire key={`${link.from}>${link.to}`} link={link} from={from} to={to} /> : null;
      })}
    </svg>
  );
}

function Subnets({ subnets }: { subnets: PageSubnet[] }) {
  let zone = "";
  return (
    <div class="tw:[grid-column:1] tw:[grid-row:1] tw:flex tw:flex-col tw:gap-2 tw:min-w-0">
      {subnets.map((subnet, index) => {
        const isNewZone = subnet.zone !== zone;
        zone = subnet.zone;
        return (
          <div key={subnet.id} class="tw:flex tw:flex-col tw:gap-1">
            {isNewZone ? <span class={ZONE}>{subnet.zone}</span> : null}
            <SubnetCard subnet={subnet} step={4 + Math.min(index, 10) / 2} />
          </div>
        );
      })}
    </div>
  );
}

function Exits({ exits }: { exits: Exit[] }) {
  return (
    <div class="tw:[grid-column:3] tw:[grid-row:1] tw:flex tw:flex-col tw:gap-3 tw:justify-center tw:self-stretch">
      {exits.map((exit, index) => (
        <ExitBox key={exit.id} exit={exit} step={5 + Math.min(index, 8) / 2} />
      ))}
    </div>
  );
}

function Ends({ hasEndpoints }: { hasEndpoints: boolean }) {
  return (
    <div class="tw:[grid-column:5] tw:[grid-row:1] tw:flex tw:flex-col tw:gap-10 tw:justify-center tw:self-stretch">
      <div class={END} data-key={INTERNET}>
        <Icon of={Globe} size={26} />
        The internet
      </div>
      {hasEndpoints ? (
        <div class={END} data-key={PRIVATELY}>
          <Icon of={Cloud} size={26} />
          AWS APIs, privately
        </div>
      ) : null}
    </div>
  );
}

function LegendLine({ tone }: { tone: keyof typeof WIRE_LOOKS }) {
  return (
    <svg width="26" height="6" aria-hidden="true">
      <line x1="0" x2="26" y1="3" y2="3" class={`${WIRE} ${WIRE_LOOKS[tone]}`} stroke-width="1.6" />
    </svg>
  );
}

function Legend() {
  const said: [keyof typeof WIRE_LOOKS, string][] = [
    ["ok", "gets out"],
    ["bad", "no way out: calls wait for their timeout"],
    ["quiet", "onward, or endpoints only"],
  ];
  return (
    <p class="aa-vpc-legend tw:flex tw:flex-wrap tw:gap-4.5 tw:items-center tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.76rem]">
      {said.map(([tone, words]) => (
        <span key={words} class="tw:inline-flex tw:items-center tw:gap-1.5">
          <LegendLine tone={tone} />
          {words}
        </span>
      ))}
      <span>{TRAFFIC_WORDS}</span>
    </p>
  );
}

function PublicLine({ page }: { page: VpcPage }) {
  const shown = publicSubnets(page);
  if (!shown.length) return null;
  return (
    <p class="aa-vpc-public tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:mt-3 tw:mb-0 tw:text-muted tw:text-[.78rem]">
      Public subnets:
      {shown.map((subnet) => (
        <span key={subnet.id} class={PILL} title={subnet.says}>
          {subnet.label}
          {subnet.residents.length ? ` · ${subnet.residents.map((resident) => resident.name).join(", ")}` : ""}
        </span>
      ))}
      routed straight to the internet gateway.
    </p>
  );
}

function describeMap(subnets: PageSubnet[]): string {
  const broken = subnets.filter((subnet) => subnet.state === "broken").map((subnet) => subnet.label);
  const said = `A map of ${subnets.length} private subnets and where their internet traffic goes.`;
  return broken.length ? `${said} No way out: ${broken.join(", ")}.` : said;
}

function Canvas({ page }: { page: VpcPage }) {
  const subnets = mappedSubnets(page);
  const exits = mappedExits(page);
  const [ref, rects] = useRects();
  const hasEndpoints = exits.some((exit) => exit.kind.endsWith("endpoint"));
  return (
    <div ref={ref} class={MAP} role="img" aria-label={describeMap(subnets)}>
      <Wires links={mapLinks(subnets, exits)} rects={rects} />
      <Subnets subnets={subnets} />
      <Exits exits={exits} />
      <Ends hasEndpoints={hasEndpoints} />
      <Traffic flows={wayFlows(subnets, exits, rects)} />
    </div>
  );
}

/** The panel holding the map, its legend and the public subnets in one line. */
export function VpcMap({ page }: { page: VpcPage }) {
  const subnets = mappedSubnets(page);
  return (
    <section class={`${OV_PANEL} aa-vpc-flow ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="Where traffic goes">
      <div class={OV_PANEL_HEAD}>
        <h2>Where each subnet's internet traffic goes</h2>
        <span>the 0.0.0.0/0 route of each subnet's route table · a thing opens its page</span>
      </div>
      {subnets.length ? (
        <>
          <Canvas page={page} />
          <Legend />
        </>
      ) : (
        <p class={QUIET}>This VPC has no private subnets: everything in it is routed straight to the internet.</p>
      )}
      <PublicLine page={page} />
    </section>
  );
}
