/**
 * Where messages go in the region, as the server laid it out (messaging/analysis/region.py's region_map): what sends
 * in the left column, the queues, functions and endpoints it lands in in the middle, what reads each queue and the
 * dead-letter queue that catches its failures on the right. Each box opens its page or report; a wire every message
 * on fails is red and dotted with a cross where it's refused, one nothing went along in the window is faint, and dots
 * go along the rest, more on a busier one, the refused ones bouncing off the cross. The messages a dead-letter queue
 * holds stand on its box. The boxes are links laid over one SVG of the wires. A queue's, topic's or rule's own page
 * draws the part of the map about it (thing_map), its own box marked.
 */

import type { MapBox, MapWire, MessagingPage, RegionMap } from "../../api/messaging";
import { type DayWindow, inDays } from "../../lib/dayWindow";
import { boxRoute, messagingPage, QUEUES_TAB } from "../../lib/messagingPage";
import { type Curve, dotsFor, type Flow, wirePath } from "../../lib/traffic";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { TRAFFIC_WORDS, Traffic } from "../Traffic";
import { useWidth } from "../useWidth";

const ROW_HEIGHT = 54;
const BOX_HEIGHT = 44;
const HEADS_HEIGHT = 26;
const WIDEST_BOX = 240;
const NARROWEST_BOX = 150;
const GUTTERS = 2;
const LEAST_GUTTER = 70;
const CROSS_RADIUS = 7;
const CROSS_ARM = 3;
const CROSS_BEFORE = 22;
const LABEL_BEFORE = 8;
const MOST_PILED = 6;
const PILED_ENOUGH = 40;
const PILE_ABOVE = 8;
const COLUMN_HEADS = ["Sends", "Lands in", "Read by, or fails to"];

const NODE = [
  "aa-mx-node tw:absolute tw:flex tw:flex-col tw:justify-center tw:py-1 tw:px-2.5 tw:rounded-lg tw:border",
  "tw:border-line-2 tw:bg-paper tw:text-[.74rem] tw:leading-snug tw:overflow-hidden tw:no-underline tw:text-ink",
  "tw:motion-safe:[transition:border-color_.15s,translate_.15s] tw:[&:is(a):hover]:border-accent",
  "tw:motion-safe:[&:is(a):hover]:-translate-y-px",
  "tw:[&.aa-tone-bad]:border-[color-mix(in_srgb,var(--bad)_45%,var(--surface))] tw:[&.aa-tone-bad]:bg-bad-soft",
  "tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-tone-warn]:bg-warn-soft tw:[&.aa-tone-quiet]:opacity-60",
  "tw:[&.aa-here]:opacity-100 tw:[&.aa-here]:[box-shadow:0_0_0_2px_var(--accent)]",
].join(" ");
const NODE_TITLE = "tw:flex tw:items-baseline tw:gap-1.5 tw:min-w-0 tw:whitespace-nowrap";
const NODE_KIND = [
  "tw:flex-none tw:text-[.6rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.07em] tw:text-muted",
].join(" ");
const NODE_NAME = "tw:font-mono tw:text-[.78rem] tw:font-medium tw:text-ink tw:overflow-hidden tw:text-ellipsis";
const NODE_DETAIL = [
  "tw:text-muted tw:whitespace-nowrap tw:overflow-hidden tw:text-ellipsis",
  "tw:[.aa-tone-bad_&]:text-bad tw:[.aa-tone-warn_&]:text-warn",
].join(" ");
const HEAD = [
  "aa-mx-head tw:absolute tw:top-0 tw:text-[.66rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.08em]",
  "tw:text-muted",
].join(" ");
const WIRE = "aa-mx-wire tw:fill-none";
const WIRE_LOOKS: Record<string, string> = {
  "": "tw:stroke-[color-mix(in_srgb,var(--accent)_55%,var(--line))] tw:[stroke-dasharray:5_7]",
  bad: "aa-bad tw:stroke-bad tw:[stroke-dasharray:3_4]",
  quiet: "aa-quiet tw:stroke-line-2 tw:[stroke-dasharray:2_5]",
};

function px(value: number): string {
  return `${value}px`;
}

interface Place {
  left: number;
  top: number;
  width: number;
}

interface Layout {
  columnWidth: number;
  lefts: number[];
  height: number;
}

function layoutFor(width: number, boxes: MapBox[]): Layout {
  const roomEach = (width - GUTTERS * LEAST_GUTTER) / 3;
  const columnWidth = Math.max(NARROWEST_BOX, Math.min(WIDEST_BOX, roomEach));
  const lefts = [0, (width - columnWidth) / 2, width - columnWidth];
  const lastRow = Math.max(0, ...boxes.map((box) => box.row));
  return { columnWidth, lefts, height: HEADS_HEIGHT + (lastRow + 1) * ROW_HEIGHT };
}

function placeOf(box: MapBox, layout: Layout): Place {
  return {
    left: layout.lefts[box.column] ?? 0,
    top: HEADS_HEIGHT + box.row * ROW_HEIGHT,
    width: layout.columnWidth,
  };
}

function Box({ box, place, step }: { box: MapBox; place: Place; step: number }) {
  const href = box.is_here ? null : boxRoute(box);
  const tone = `${box.tone ? ` aa-tone-${box.tone}` : ""}${box.is_here ? " aa-here" : ""}`;
  const style = {
    left: px(place.left),
    top: px(place.top),
    width: px(place.width),
    height: px(BOX_HEIGHT),
    "--aa-step": step,
  };
  const inside = (
    <>
      <span class={NODE_TITLE}>
        <span class={NODE_KIND}>{box.kind}</span>
        <span class={NODE_NAME}>{box.name}</span>
      </span>
      <span class={NODE_DETAIL}>{box.detail}</span>
    </>
  );
  const title = `${box.kind} ${box.name}${box.detail ? `: ${box.detail}` : ""}`;
  return href ? (
    <a class={`${NODE}${tone} ${OV_ENTER}`} style={style} href={href} title={title}>
      {inside}
    </a>
  ) : (
    <div class={`${NODE}${tone} ${OV_ENTER}`} style={style} title={title}>
      {inside}
    </div>
  );
}

function Cross({ x, y }: { x: number; y: number }) {
  return (
    <g class="aa-mx-cross">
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

function curveOf(from: Place, to: Place): Curve {
  return {
    startX: from.left + from.width,
    startY: from.top + BOX_HEIGHT / 2,
    endX: to.left - 3,
    endY: to.top + BOX_HEIGHT / 2,
  };
}

/** What moves along each wire: nothing on one that's quiet, and every message on a failing one turned away. */
export function messageFlows(map: RegionMap, places: Map<string, Place>): Flow[] {
  const busiest = Math.max(0, ...map.wires.map((wire) => wire.messages ?? 0));
  const columns = new Map(map.boxes.map((box) => [box.key, box.column]));
  return map.wires.flatMap((wire) => {
    const from = places.get(wire.source);
    const to = places.get(wire.target);
    if (!(from && to) || wire.tone === "quiet") return [];
    const dots = wire.messages === null ? 1 : dotsFor(wire.messages, busiest);
    const isRefused = wire.tone === "bad";
    return [
      {
        key: `${wire.source}>${wire.target}`,
        curve: curveOf(from, to),
        dots,
        refused: isRefused ? dots : 0,
        stopsBefore: CROSS_BEFORE + CROSS_RADIUS,
        leg: columns.get(wire.source) ?? 0,
      },
    ];
  });
}

/** How many of a dead-letter queue's messages stand on its box: a few for a few, a full row for many. */
export function pileOf(stuck: number): number {
  if (stuck <= 0) return 0;
  return Math.max(1, Math.round(MOST_PILED * Math.min(1, Math.sqrt(stuck / PILED_ENOUGH))));
}

function Pile({ box, place }: { box: MapBox; place: Place }) {
  const piled = pileOf(box.stuck);
  if (!piled) return null;
  return (
    <span class="aa-pile" style={{ left: px(place.left + 12), top: px(place.top - PILE_ABOVE) }} aria-hidden="true">
      {Array.from({ length: piled }, (_, index) => (
        <i key={index} style={{ "--aa-step": index }} />
      ))}
    </span>
  );
}

interface WireProps {
  wire: MapWire;
  from: Place;
  to: Place;
  /** Whether another wire with words ends in the same box, so these stand where the wire starts instead. */
  sharesEnd: boolean;
}

function WireLabel({ wire, from, to, sharesEnd }: WireProps) {
  const { startY, endY } = curveOf(from, to);
  const place = sharesEnd
    ? { x: from.left + from.width + LABEL_BEFORE, y: startY - 8, "text-anchor": "start" as const }
    : { x: to.left - LABEL_BEFORE, y: endY - 8, "text-anchor": "end" as const };
  return (
    <text {...place} class="tw:fill-muted tw:text-[.66rem]">
      {wire.label}
    </text>
  );
}

function Wire(props: WireProps) {
  const { wire, from, to } = props;
  const curve = curveOf(from, to);
  const { endY } = curve;
  const look = WIRE_LOOKS[wire.tone] ?? WIRE_LOOKS[""];
  return (
    <>
      <path class={`${WIRE} ${look}`} stroke-width={wire.tone === "bad" ? 1.8 : 1.6} d={wirePath(curve)} />
      {wire.tone === "bad" ? <Cross x={to.left - CROSS_BEFORE} y={endY} /> : null}
      {wire.label ? <WireLabel {...props} /> : null}
    </>
  );
}

function Wires({ map, places, layout, width }: { map: RegionMap; places: Map<string, Place> } & Sized) {
  const labelled = map.wires.filter((wire) => wire.label);
  const sharesEnd = (wire: MapWire) => labelled.some((each) => each !== wire && each.target === wire.target);
  return (
    <svg class="tw:absolute tw:inset-0 tw:overflow-visible" width={width} height={layout.height} aria-hidden="true">
      {map.wires.map((wire) => {
        const from = places.get(wire.source);
        const to = places.get(wire.target);
        if (!from || !to) return null;
        return (
          <Wire key={`${wire.source}>${wire.target}`} wire={wire} from={from} to={to} sharesEnd={sharesEnd(wire)} />
        );
      })}
    </svg>
  );
}

interface Sized {
  layout: Layout;
  width: number;
}

function LegendLine({ tone }: { tone: string }) {
  return (
    <svg width="26" height="6" aria-hidden="true">
      <line x1="0" x2="26" y1="3" y2="3" class={`${WIRE} ${WIRE_LOOKS[tone]}`} stroke-width="1.6" />
    </svg>
  );
}

function Legend({ days }: { days: DayWindow }) {
  const said: [string, string][] = [
    ["", "delivering"],
    ["bad", "every message fails"],
    ["quiet", `nothing ${inDays(days)}`],
  ];
  return (
    <p class="aa-mx-legend tw:flex tw:flex-wrap tw:gap-4.5 tw:items-center tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.76rem]">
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

function describeMap(map: RegionMap): string {
  const bad = map.boxes.filter((box) => box.tone === "bad").map((box) => box.name);
  const said = `A map of ${map.boxes.length} queues, topics, rules and what they reach.`;
  return bad.length ? `${said} Failing: ${bad.join(", ")}.` : said;
}

function Canvas({ map }: { map: RegionMap }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const layout = layoutFor(width, map.boxes);
  const places = new Map(map.boxes.map((each) => [each.key, placeOf(each, layout)]));
  return (
    <div
      ref={box}
      class="aa-mx-map tw:relative"
      style={{ height: px(layout.height) }}
      role="img"
      aria-label={describeMap(map)}
    >
      {width ? (
        <>
          <Wires map={map} places={places} layout={layout} width={width} />
          {COLUMN_HEADS.map((head, column) =>
            map.boxes.some((each) => each.column === column) ? (
              <span key={head} class={HEAD} style={{ left: px(layout.lefts[column] ?? 0) }}>
                {head}
              </span>
            ) : null,
          )}
          {map.boxes.map((each, index) => (
            <Box key={each.key} box={each} place={places.get(each.key) as Place} step={4 + Math.min(index, 12) / 2} />
          ))}
          {map.boxes.map((each) => (
            <Pile key={each.key} box={each} place={places.get(each.key) as Place} />
          ))}
          <Traffic flows={messageFlows(map, places)} />
        </>
      ) : null}
    </div>
  );
}

/** The map in a panel, with its legend and what was left out. */
function MapPanel({ map, days, about }: { map: RegionMap; days: DayWindow; about: string }) {
  return (
    <section class={`${OV_PANEL} aa-mx-flow ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="Where messages go">
      <div class={OV_PANEL_HEAD}>
        <h2>Where messages go</h2>
        <span>{about}</span>
      </div>
      {map.boxes.length ? (
        <>
          <Canvas map={map} />
          <Legend days={days} />
        </>
      ) : (
        <p class={QUIET}>Nothing sends to anything here yet: no topic has a subscription and no rule a target.</p>
      )}
      {map.left_out ? (
        <p class={`${QUIET} tw:mt-1.5 tw:mb-0 tw:text-[.8rem]`}>
          {`${map.left_out} more left out to keep it readable. `}
          <a href={messagingPage(QUEUES_TAB, days)}>The Queues, Topics and Rules tabs list every one.</a>
        </p>
      ) : null}
    </section>
  );
}

/** The whole region's map. */
export function FlowMap({ page }: { page: MessagingPage }) {
  const about = "senders, then what they land in, then who reads it · a click opens one";
  return <MapPanel map={page.map} days={page} about={about} />;
}

/** The part of the map about one thing; nothing when it stands alone, since there's no way to draw. */
export function ThingFlow({ map, days }: { map: RegionMap; days: DayWindow }) {
  if (map.boxes.length < 2) return null;
  return <MapPanel map={map} days={days} about="what sends to it, and everything a message reaches from it" />;
}
