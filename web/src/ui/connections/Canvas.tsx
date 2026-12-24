/**
 * The canvas both connection maps are drawn on: things as HTML cards laid out by the page, and the wires between them
 * as one SVG measured from the cards. Pointing at a thing (or tabbing to it) lights everything on its path, up and
 * down, and dims the rest; a click picks it. Dots go along the wires for a few rounds, then rest (Traffic).
 */

import type { ComponentChildren, RefObject } from "preact";
import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ConnectionWire } from "../../api/connections";
import { curveBetween, pathThrough, type Rect, wireBetween } from "../../lib/connections";
import type { Flow } from "../../lib/traffic";
import { Traffic } from "../Traffic";
import { DIM } from "./parts";

const FRAME = "aa-cx-frame tw:overflow-x-auto tw:border tw:border-line tw:rounded-[14px] tw:bg-surface tw:min-w-0";
const MAP =
  "aa-cx-map tw:relative tw:grid tw:gap-x-[46px] tw:py-4.5 tw:px-5 tw:min-w-[780px] tw:max-[1380px]:gap-x-[30px] tw:max-[1380px]:px-3.5";
const WIRE = [
  "aa-cx-wire tw:fill-none tw:stroke-[color-mix(in_srgb,var(--muted)_45%,transparent)] tw:[stroke-width:1.5]",
  "tw:motion-safe:[transition:opacity_.18s,stroke_.18s] tw:[&.aa-tone-bad]:stroke-bad",
  "tw:[&.aa-tone-warn]:stroke-warn tw:[&.aa-tone-warn]:[stroke-dasharray:5_4]",
  "tw:[&.aa-lit]:stroke-accent tw:[&.aa-lit]:[stroke-width:2.5] tw:[&.aa-lit.aa-tone-bad]:stroke-bad",
  "tw:[&.aa-unlit]:opacity-20",
].join(" ");

/** What a card needs to be on the map: its key, whether it's lit, and what pointing at it and clicking it do. */
export interface Bound {
  "data-key": string;
  "aria-pressed": boolean;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocus: (event: FocusEvent) => void;
  onBlur: () => void;
  onClick: () => void;
}

export interface CanvasTools {
  bind: (key: string) => Bound;
  /** The class that dims a thing off the path, '' for one on it. */
  dimmed: (key: string) => string;
}

function useRects(drawn: string): [RefObject<HTMLDivElement | null>, Map<string, Rect>] {
  const ref = useRef<HTMLDivElement>(null);
  const [rects, setRects] = useState(new Map<string, Rect>());
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const box = element.getBoundingClientRect();
      const found = new Map<string, Rect>();
      for (const card of element.querySelectorAll<HTMLElement>("[data-key]")) {
        const own = card.getBoundingClientRect();
        const [left, top] = [own.left - box.left, own.top - box.top];
        found.set(card.dataset.key ?? "", { left, top, right: left + own.width, bottom: top + own.height });
      }
      setRects(found);
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [drawn]);
  return [ref, rects];
}

/** Dots on each wire that crosses from a column to the next, a column's setting off once the one before has arrived. */
function flowsOf(wires: ConnectionWire[], rects: Map<string, Rect>): Flow[] {
  const starts = [...new Set(wires.map((wire) => Math.round(rects.get(wire.start)?.left ?? 0)))].sort((a, b) => a - b);
  return wires.flatMap((wire) => {
    const from = rects.get(wire.start);
    const to = rects.get(wire.end);
    const curve = from && to && wire.tone !== "warn" ? curveBetween(from, to) : null;
    if (!(curve && from)) return [];
    return [
      { key: `${wire.start}>${wire.end}`, curve, dots: 1, refused: 0, leg: starts.indexOf(Math.round(from.left)) },
    ];
  });
}

interface WiresProps {
  wires: ConnectionWire[];
  rects: Map<string, Rect>;
  lit: Set<string> | null;
}

function Wires({ wires, rects, lit }: WiresProps) {
  return (
    <svg
      class="tw:absolute tw:inset-0 tw:w-full tw:h-full tw:overflow-visible tw:pointer-events-none tw:z-1"
      aria-hidden="true"
    >
      {wires.map((wire) => {
        const from = rects.get(wire.start);
        const to = rects.get(wire.end);
        if (!(from && to)) return null;
        const isLit = lit?.has(wire.start) && lit.has(wire.end);
        const light = lit ? (isLit ? "aa-lit" : "aa-unlit") : "";
        const isRound = wire.start.startsWith("agent:");
        return (
          <path
            key={`${wire.start}>${wire.end}`}
            class={`${WIRE} aa-tone-${wire.tone || "plain"} ${light}`}
            d={wireBetween(from, to, isRound)}
          />
        );
      })}
    </svg>
  );
}

interface CanvasProps {
  label: string;
  wires: ConnectionWire[];
  /** The CSS grid's columns. */
  columns: string;
  picked: string;
  onPick: (key: string) => void;
  /** What's lit while nothing is pointed at, null for everything. */
  lit?: Set<string> | null;
  /** What changes when the cards may have moved for a reason other than the map's size. */
  drawn: string;
  children: (tools: CanvasTools) => ComponentChildren;
  /** What goes under the map, inside its frame. */
  foot?: ComponentChildren;
}

export function Canvas({ label, wires, columns, picked, onPick, lit = null, drawn, children, foot }: CanvasProps) {
  const [pointed, setPointed] = useState("");
  const [ref, rects] = useRects(drawn);
  const path = useMemo(() => (pointed ? pathThrough(pointed, wires) : null), [pointed, wires]);
  const shown = path ?? lit;
  const outside = wires.filter((wire) => !wire.is_inside);
  const tools: CanvasTools = {
    bind: (key) => ({
      "data-key": key,
      "aria-pressed": key === picked,
      onMouseEnter: () => setPointed(key),
      onMouseLeave: () => setPointed(""),
      onFocus: (event) => (event.target as HTMLElement).matches(":focus-visible") && setPointed(key),
      onBlur: () => setPointed(""),
      onClick: () => onPick(key),
    }),
    dimmed: (key) => (shown && !shown.has(key) ? DIM : ""),
  };
  return (
    <section class={FRAME} aria-label={label}>
      <div ref={ref} class={MAP} style={{ gridTemplateColumns: columns }}>
        <Wires wires={outside} rects={rects} lit={shown} />
        <Traffic flows={flowsOf(outside, rects)} />
        {children(tools)}
      </div>
      {foot}
    </section>
  );
}

/** A column of the map under its title, its cards in the middle of its height. */
export function Lane({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <div class="aa-cx-lane tw:flex tw:flex-col tw:gap-3.5 tw:min-w-0">
      <h3 class="tw:m-0 tw:text-[.82rem] tw:font-semibold tw:text-muted">{title}</h3>
      <div class="tw:flex tw:flex-col tw:gap-3.5 tw:my-auto">{children}</div>
    </div>
  );
}
