/**
 * What moves along a map's wires (ui/Traffic.tsx): how many dots each wire gets, by how much went along it next to the
 * busiest, and each dot's way along the wire's curve as steps the browser can play by itself. One that's refused gets as
 * far as the cross, bounces off it and drops.
 */

/** A wire from the right of one box to the left of another, as the maps draw them. */
export interface Curve {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

/** What goes along one wire. */
export interface Flow {
  key: string;
  curve: Curve;
  /** How many dots are on it at once. */
  dots: number;
  /** How many of them are refused, 0 for none. */
  refused: number;
  /** Where a refused one stops, in pixels before the wire's end. */
  stopsBefore?: number;
  /** Which leg of the way it is, from 0: a later one starts once the first dots have reached it. */
  leg?: number;
}

/** One dot's whole way, for Element.animate(). */
export interface Course {
  keyframes: { translate: string; opacity: number; scale: string; offset: number }[];
  duration: number;
  delay: number;
  isRefused: boolean;
}

export const MOST_DOTS = 28;
const MOST_ON_A_WIRE = 4;
const STEPS = 14;
const MS_PER_PIXEL = 9;
const SHORTEST_MS = 1300;
const LONGEST_MS = 2800;
const FADE = 0.1;
const BUMP_SHARE = 0.72;
const DROP = 16;
const BOUNCE = 13;

/** Dots for an amount beside the busiest wire's: none for nothing, one for a trickle, more on a square root. */
export function dotsFor(amount: number | null, busiest: number, most = MOST_ON_A_WIRE): number {
  if (!amount || !busiest) return 0;
  return Math.max(1, Math.round(most * Math.sqrt(Math.min(1, amount / busiest))));
}

/** The SVG path of a wire. */
export function wirePath({ startX, startY, endX, endY }: Curve): string {
  const middle = (startX + endX) / 2;
  return `M${startX} ${startY}C${middle} ${startY} ${middle} ${endY} ${endX} ${endY}`;
}

/** The point a share of the way along a wire, 0 to 1. */
export function pointOn(curve: Curve, share: number): [number, number] {
  const rest = 1 - share;
  const middle = (curve.startX + curve.endX) / 2;
  const ends = rest ** 3 * curve.startX + share ** 3 * curve.endX;
  const x = ends + 3 * rest * share * middle;
  const isStart = rest ** 3 + 3 * rest ** 2 * share;
  return [x, isStart * curve.startY + (1 - isStart) * curve.endY];
}

function moved([x, y]: [number, number]): string {
  return `${x.toFixed(1)}px ${y.toFixed(1)}px`;
}

function lengthOf(curve: Curve): number {
  return Math.hypot(curve.endX - curve.startX, curve.endY - curve.startY);
}

/** The share of a wire at which its x is `pixels` before its end, found by halving. */
function shareBefore(curve: Curve, pixels: number): number {
  const wanted = curve.endX - pixels;
  let low = 0;
  let high = 1;
  for (let turn = 0; turn < 12; turn += 1) {
    const middle = (low + high) / 2;
    if (pointOn(curve, middle)[0] < wanted) low = middle;
    else high = middle;
  }
  return low;
}

function wayAlong(curve: Curve, until: number, takes: number): Course["keyframes"] {
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const share = step / STEPS;
    return {
      translate: moved(pointOn(curve, share * until)),
      opacity: share < FADE ? share / FADE : 1,
      scale: "1",
      offset: share * takes,
    };
  });
}

function arrives(curve: Curve): Course["keyframes"] {
  const way = wayAlong(curve, 1, 1);
  const last = way.at(-1);
  if (last) last.opacity = 0;
  return way;
}

function isTurnedAway(curve: Curve, stopsBefore: number): Course["keyframes"] {
  const until = shareBefore(curve, stopsBefore);
  const [x, y] = pointOn(curve, until);
  return [
    ...wayAlong(curve, until, BUMP_SHARE),
    { translate: moved([x + 1, y]), opacity: 1, scale: ".7 1.25", offset: BUMP_SHARE + 0.03 },
    { translate: moved([x - BOUNCE, y - 5]), opacity: 1, scale: "1", offset: BUMP_SHARE + 0.11 },
    { translate: moved([x - BOUNCE - 6, y + DROP]), opacity: 0, scale: ".8", offset: 1 },
  ];
}

/** Every dot's course on a wire, spread so they follow each other evenly; the refused ones come last. */
export function coursesOf(flow: Flow): Course[] {
  const duration = Math.min(LONGEST_MS, Math.max(SHORTEST_MS, lengthOf(flow.curve) * MS_PER_PIXEL));
  return Array.from({ length: flow.dots }, (_, index) => {
    const isRefused = index >= flow.dots - flow.refused;
    return {
      keyframes: isRefused ? isTurnedAway(flow.curve, flow.stopsBefore ?? 0) : arrives(flow.curve),
      duration,
      delay: (flow.leg ?? 0) * duration + (index * duration) / flow.dots,
      isRefused,
    };
  });
}

/** The same flows with at most MOST_DOTS dots between them: the busiest wires lose theirs first, none loses its last. */
export function cappedFlows(flows: Flow[], most = MOST_DOTS): Flow[] {
  const kept = flows.filter((flow) => flow.dots > 0).map((flow) => ({ ...flow }));
  let over = kept.reduce((sum, flow) => sum + flow.dots, 0) - most;
  while (over > 0) {
    const busiest = kept.reduce((top, flow) => (flow.dots > top.dots ? flow : top), kept[0] as Flow);
    if (busiest.dots <= 1) break;
    busiest.dots -= 1;
    busiest.refused = Math.min(busiest.refused, busiest.dots);
    over -= 1;
  }
  return kept.slice(0, most);
}
