/**
 * A state machine's flow drawn the way the console draws it, from the layout the server worked out
 * (stepfunctions/analysis/layout.py): Start and End, a box per state with its service's icon and what it calls, a
 * Map's or Parallel's states inside its box, right-angled arrows labelled with each Choice rule and the errors a Catch
 * takes (dashed). Coloured by `marks` (where executions stop, where the time goes, one execution's path flowing along
 * the arrows it took). Drag to move it, the buttons or Ctrl and the wheel to zoom; pointing at a box lights its arrows
 * up; a click, or Enter on a box reached with Tab, picks its state.
 */

import type { LucideIcon } from "lucide-preact";
import {
  ArrowRight,
  Box,
  Brain,
  Archive as Bucket,
  ChartColumn,
  Check,
  Clock,
  Columns3,
  Cpu,
  Database,
  LayoutGrid,
  Mail,
  Maximize,
  Settings,
  Shield,
  Split,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { FlowEdge, FlowLayout, FlowNode, PageMarks, StateLine, StateMark } from "../../api/stepfunctions";
import { arrowed, clampZoom, fitZoom, MARK_WORDS, neighbours, roundedPath } from "../../lib/machinePage";
import { Icon } from "../Icon";
import { GHOST } from "../look";

const VIEW_HEIGHT = 560;
const ZOOM_STEP = 1.25;
const PAN_STEP = 48;
const NAME_CHARS = 26;
const KIND_CHARS = 32;
const NOTE_CHARS = 34;
const LABEL_CHARS = 26;
const LABEL_CHAR_WIDTH = 5.9;
const ICON_SIZE = 30;
const CONTAINER_ICON_SIZE = 24;
const FADED = 0.28;

const ICONS: Record<string, LucideIcon> = {
  compute: Cpu,
  database: Database,
  messaging: Mail,
  storage: Bucket,
  ml: Brain,
  analytics: ChartColumn,
  security: Shield,
  management: Settings,
  service: Box,
  choice: Split,
  wait: Clock,
  pass: ArrowRight,
  map: LayoutGrid,
  parallel: Columns3,
  succeed: Check,
  fail: X,
};

const ICON_COLOURS: Record<string, string> = {
  lambda: "#e8730c",
  compute: "#e8730c",
  database: "#3b48cc",
  messaging: "#c7135f",
  storage: "#3f8624",
  ml: "#01a88d",
  analytics: "#8c4fff",
  security: "#dd344c",
  management: "#c7135f",
  service: "#5a6b86",
  choice: "#5a6b86",
  wait: "#5a6b86",
  pass: "#5a6b86",
  map: "#5a6b86",
  parallel: "#5a6b86",
  succeed: "#3f8624",
  fail: "#dd344c",
};

interface Paint {
  fill: string;
  stroke: string;
  dashed: boolean;
  faint: boolean;
}

function mixed(colour: string, share: number): string {
  return `color-mix(in oklab, ${colour} ${share}%, var(--surface))`;
}

const PAINTS: Record<StateMark, Paint> = {
  ok: { fill: mixed("var(--ok)", 12), stroke: "var(--ok)", dashed: false, faint: false },
  failed: { fill: mixed("var(--bad)", 16), stroke: "var(--bad)", dashed: false, faint: false },
  running: { fill: mixed("var(--accent)", 14), stroke: "var(--accent)", dashed: false, faint: false },
  skip: { fill: "var(--paper)", stroke: "var(--line-2)", dashed: true, faint: true },
  h1: { fill: mixed("var(--bad)", 10), stroke: mixed("var(--bad)", 55), dashed: false, faint: false },
  h2: { fill: mixed("var(--bad)", 24), stroke: mixed("var(--bad)", 80), dashed: false, faint: false },
  h3: { fill: mixed("var(--bad)", 42), stroke: "var(--bad)", dashed: false, faint: false },
  t1: { fill: mixed("var(--accent)", 10), stroke: mixed("var(--accent)", 55), dashed: false, faint: false },
  t2: { fill: mixed("var(--accent)", 24), stroke: mixed("var(--accent)", 80), dashed: false, faint: false },
  t3: { fill: mixed("var(--accent)", 42), stroke: "var(--accent)", dashed: false, faint: false },
};

const BADGE_PX = 20;
const PLAIN_PAINT: Paint = { fill: "var(--surface)", stroke: "var(--line-2)", dashed: false, faint: false };

const STATUS_PATHS: Partial<Record<StateMark, string>> = {
  ok: "M-3.2 0.2l2.1 2.1 4-4.4",
  failed: "M-2.6-2.6l5.2 5.2M2.6-2.6l-5.2 5.2",
  running: "M0-3.6a3.6 3.6 0 1 1-3.6 3.6",
};

function clipped(text: string, most: number): string {
  return text.length > most ? `${text.slice(0, most - 1)}…` : text;
}

function secondLine(node: FlowNode): string {
  return node.icon === "lambda" && node.does.startsWith("λ ") ? node.does.slice(2) : node.kind;
}

function paintOf(marks: PageMarks | null, name: string): Paint {
  const mark = marks?.states[name];
  return mark ? PAINTS[mark] : PLAIN_PAINT;
}

function StateIcon({ icon, x, y, size }: { icon: string; x: number; y: number; size: number }) {
  const Drawing = ICONS[icon];
  const inset = size * 0.2;
  return (
    <g>
      <rect x={x} y={y} width={size} height={size} rx={size / 4} fill={ICON_COLOURS[icon] ?? ICON_COLOURS.service} />
      {Drawing ? (
        <Drawing x={x + inset} y={y + inset} size={size - 2 * inset} color="#fff" stroke-width={2.4} />
      ) : (
        <text
          x={x + size / 2}
          y={y + size * 0.72}
          text-anchor="middle"
          font-size={size * 0.62}
          font-weight="700"
          fill="#fff"
        >
          λ
        </text>
      )}
    </g>
  );
}

/** A state's icon by its kind ('lambda', 'database', ...), on its own. */
export function IconBadge({ icon, size = BADGE_PX }: { icon: string; size?: number }) {
  return (
    <svg class="tw:flex-none" width={size} height={size} aria-hidden="true">
      <StateIcon icon={icon} x={0} y={0} size={size} />
    </svg>
  );
}

/** A state's icon as the graph draws it, small enough for a list. */
export function StateBadge({ layout, state }: { layout: FlowLayout; state: StateLine }) {
  return <IconBadge icon={layout.nodes.find((node) => node.name === state.name)?.icon ?? "service"} />;
}

function StatusBadge({ mark, x, y }: { mark: StateMark | undefined; x: number; y: number }) {
  const path = mark ? STATUS_PATHS[mark] : undefined;
  if (!(mark && path)) return null;
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="8" fill={PAINTS[mark].stroke} />
      <path d={path} fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" />
    </g>
  );
}

interface BoxProps {
  node: FlowNode;
  marks: PageMarks | null;
  isPicked: boolean;
  isFaded: boolean;
  onPick: (name: string) => void;
  onPoint: (name: string) => void;
}

function boxWords(node: FlowNode, marks: PageMarks | null): string {
  const mark = marks?.states[node.name];
  return [node.name, node.kind, node.does, marks?.notes[node.name] ?? "", mark ? MARK_WORDS[mark] : ""]
    .filter(Boolean)
    .join(", ");
}

function keyPicks(event: KeyboardEvent, pick: () => void): void {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    event.stopPropagation();
    pick();
  }
}

function StateBox({ node, marks, isPicked, isFaded, onPick, onPoint }: BoxProps) {
  const paint = paintOf(marks, node.name);
  const mark = marks?.states[node.name];
  const note = marks?.notes[node.name] ?? "";
  const isContainer = node.inner.length > 0;
  const textX = node.x + (isContainer ? 44 : 52);
  const [nameY, kindY] = isContainer
    ? [node.y + 22, node.y + 36]
    : note
      ? [node.y + 22, node.y + 38]
      : [node.y + 27, node.y + 44];
  return (
    // biome-ignore lint/a11y/useSemanticElements: an SVG group is the box; a button can't sit inside an SVG.
    <g
      role="button"
      tabIndex={0}
      aria-label={boxWords(node, marks)}
      aria-pressed={isPicked}
      class="aa-sfn-box tw:cursor-pointer tw:outline-none tw:[transition:opacity_.15s]"
      style={{ opacity: isFaded ? FADED : paint.faint ? 0.6 : 1 }}
      onClick={(event) => {
        event.stopPropagation();
        onPick(node.name);
      }}
      onKeyDown={(event) => keyPicks(event, () => onPick(node.name))}
      onPointerEnter={() => onPoint(node.name)}
      onPointerLeave={() => onPoint("")}
      onFocus={() => onPoint(node.name)}
      onBlur={() => onPoint("")}
    >
      <title>{boxWords(node, marks)}</title>
      {isPicked ? (
        <rect
          x={node.x - 4}
          y={node.y - 4}
          width={node.width + 8}
          height={node.height + 8}
          rx={isContainer ? 15 : 13}
          fill="none"
          stroke="var(--accent)"
          stroke-width="2.5"
        />
      ) : null}
      <rect
        class="aa-sfn-face"
        x={node.x}
        y={node.y}
        width={node.width}
        height={node.height}
        rx={isContainer ? 12 : 10}
        fill={isContainer ? mixed(paint.fill, 60) : paint.fill}
        stroke={paint.stroke}
        stroke-width={mark === "failed" || mark === "running" ? 2 : 1.3}
        stroke-dasharray={paint.dashed || isContainer ? "5 4" : undefined}
      />
      <StateIcon
        icon={node.icon}
        x={node.x + 12}
        y={isContainer ? node.y + 11 : node.y + (node.height - ICON_SIZE) / 2}
        size={isContainer ? CONTAINER_ICON_SIZE : ICON_SIZE}
      />
      <text x={textX} y={nameY} fill="var(--ink)" font-size="12.5" font-weight="600">
        {clipped(node.name, NAME_CHARS)}
      </text>
      <text x={textX} y={kindY} fill="var(--muted)" font-size="11" font-family="var(--mono)">
        {clipped(isContainer ? node.kind : secondLine(node), KIND_CHARS)}
      </text>
      {note ? (
        <text
          x={isContainer ? node.x + node.width - 16 : textX}
          y={isContainer ? node.y + 36 : node.y + 53}
          text-anchor={isContainer ? "end" : undefined}
          fill={paint.stroke}
          font-size="11"
          font-weight="600"
        >
          {clipped(note, NOTE_CHARS)}
        </text>
      ) : null}
      {node.dividers.map((x) => (
        <path
          key={x}
          d={`M${x} ${node.y + 44} V${node.y + node.height - 10}`}
          stroke="var(--line-2)"
          stroke-dasharray="4 4"
        />
      ))}
      <StatusBadge mark={mark} x={node.x + node.width - 2} y={node.y + 2} />
    </g>
  );
}

function Pill({ pill, isFaded }: { pill: FlowNode; isFaded: boolean }) {
  return (
    <g style={{ opacity: isFaded ? FADED : 1 }}>
      <rect
        x={pill.x}
        y={pill.y}
        width={pill.width}
        height={pill.height}
        rx={pill.height / 2}
        fill="var(--paper-2)"
        stroke="var(--line-2)"
      />
      <text
        x={pill.x + pill.width / 2}
        y={pill.y + pill.height / 2 + 4}
        text-anchor="middle"
        fill="var(--muted)"
        font-size="11"
        font-weight="600"
      >
        {pill.type}
      </text>
    </g>
  );
}

function edgeColour(edge: FlowEdge, isTaken: boolean, isLit: boolean): string {
  if (isTaken) return "var(--ok)";
  if (isLit) return "var(--accent)";
  return edge.kind === "catch" ? mixed("var(--bad)", 70) : "var(--muted)";
}

function Arrow({
  edge,
  isTaken,
  isLit,
  isFaded,
}: {
  edge: FlowEdge;
  isTaken: boolean;
  isLit: boolean;
  isFaded: boolean;
}) {
  if (edge.points.length < 2) return null;
  const { line, head } = arrowed(edge.points);
  const drawn = roundedPath(line);
  const colour = edgeColour(edge, isTaken, isLit);
  return (
    <g style={{ opacity: isFaded ? 0.14 : 1 }}>
      <path
        d={drawn}
        fill="none"
        stroke={colour}
        stroke-width={isTaken || isLit ? 2.4 : 1.3}
        stroke-dasharray={edge.kind === "catch" ? "5 4" : undefined}
      />
      {isTaken ? (
        <path
          d={drawn}
          fill="none"
          stroke="var(--surface)"
          stroke-width="1.4"
          stroke-dasharray="4 8"
          class="tw:motion-safe:[animation:aa-flow_1.2s_linear_8]"
        />
      ) : null}
      <path d={head} fill={colour} />
    </g>
  );
}

function ArrowLabel({ edge, isTaken, isFaded }: { edge: FlowEdge; isTaken: boolean; isFaded: boolean }) {
  if (!(edge.label && edge.label_at)) return null;
  const [x, y] = edge.label_at;
  const text = clipped(edge.label, LABEL_CHARS);
  const width = text.length * LABEL_CHAR_WIDTH + 14;
  return (
    <g style={{ opacity: isFaded ? 0.14 : 1 }}>
      <title>{edge.label}</title>
      <rect
        x={x - width / 2}
        y={y - 9}
        width={width}
        height="18"
        rx="9"
        fill="var(--paper)"
        stroke={isTaken ? "var(--ok)" : edge.kind === "catch" ? mixed("var(--bad)", 60) : "var(--line-2)"}
      />
      <text x={x} y={y + 3.6} text-anchor="middle" fill="var(--muted)" font-size="10.5">
        {text}
      </text>
    </g>
  );
}

interface View {
  zoom: number;
  x: number;
  y: number;
}

function centred(layout: FlowLayout, zoom: number, width: number, height: number): View {
  return { zoom, x: (width - layout.width * zoom) / 2, y: Math.max(12, (height - layout.height * zoom) / 2) };
}

function useView(layout: FlowLayout, frame: { current: HTMLDivElement | null }) {
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const fitView = () => {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    setView(centred(layout, fitZoom(layout, box.width, box.height), box.width, box.height));
  };
  useLayoutEffect(fitView, [layout]);
  const zoomBy = (factor: number) => {
    const box = frame.current?.getBoundingClientRect();
    const middleX = (box?.width ?? 0) / 2;
    const middleY = (box?.height ?? 0) / 2;
    setView((now) => {
      const zoom = clampZoom(now.zoom * factor);
      const scale = zoom / now.zoom;
      return { zoom, x: middleX - (middleX - now.x) * scale, y: middleY - (middleY - now.y) * scale };
    });
  };
  return { view, setView, fitView, zoomBy };
}

const HELD_ELSEWHERE = ".aa-sfn-box, .aa-sfn-zoom";

function useDrag(setView: (change: (now: View) => View) => void) {
  const from = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (event: PointerEvent) => {
      const isOnBackground = !(event.target as Element).closest(HELD_ELSEWHERE);
      if (event.button !== 0 || !isOnBackground) return;
      from.current = { x: event.clientX, y: event.clientY };
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent) => {
      const start = from.current;
      if (!start) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      from.current = { x: event.clientX, y: event.clientY };
      setView((now) => ({ ...now, x: now.x + dx, y: now.y + dy }));
    },
    onPointerUp: () => {
      from.current = null;
    },
  };
}

const PAN_KEYS: Record<string, [number, number]> = {
  ArrowLeft: [PAN_STEP, 0],
  ArrowRight: [-PAN_STEP, 0],
  ArrowUp: [0, PAN_STEP],
  ArrowDown: [0, -PAN_STEP],
};

function Controls({ zoom, onZoom, onFit }: { zoom: number; onZoom: (factor: number) => void; onFit: () => void }) {
  return (
    <div class="aa-sfn-zoom tw:absolute tw:top-2.5 tw:right-2.5 tw:flex tw:items-center tw:gap-1 tw:bg-paper tw:border tw:border-line tw:rounded-lg tw:p-0.5 tw:shadow-sm">
      <button type="button" class={GHOST} aria-label="Zoom out" title="Zoom out" onClick={() => onZoom(1 / ZOOM_STEP)}>
        <Icon of={ZoomOut} alone />
      </button>
      <span class="tw:text-[.74rem] tw:text-muted tw:w-10 tw:text-center tw:[font-variant-numeric:tabular-nums]">
        {`${Math.round(zoom * 100)}%`}
      </span>
      <button type="button" class={GHOST} aria-label="Zoom in" title="Zoom in" onClick={() => onZoom(ZOOM_STEP)}>
        <Icon of={ZoomIn} alone />
      </button>
      <button type="button" class={GHOST} aria-label="Fit the graph" title="Fit the graph" onClick={onFit}>
        <Icon of={Maximize} alone />
      </button>
    </div>
  );
}

export interface FlowGraphProps {
  layout: FlowLayout;
  marks: PageMarks | null;
  picked: string;
  onPick: (name: string) => void;
  label: string;
  /** The frame's height in CSS; by default as tall as the graph, up to VIEW_HEIGHT. */
  height?: string | undefined;
  /** What's laid over the graph in its own coordinates (a replay's tokens), given how far it's zoomed. */
  over?: (zoom: number) => ComponentChildren;
}

/** The graph, sized to fit its frame first, with its zoom in the corner. */
export function FlowGraph({ layout, marks, picked, onPick, label, height, over }: FlowGraphProps) {
  const frame = useRef<HTMLDivElement | null>(null);
  const { view, setView, fitView, zoomBy } = useView(layout, frame);
  const drag = useDrag(setView);
  const [pointed, setPointed] = useState("");
  const near = pointed ? neighbours(layout, pointed) : null;
  const taken = new Set((marks?.taken ?? []).map(([source, target]) => `${source}→${target}`));
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      zoomBy(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [layout]);
  const onKeyDown = (event: KeyboardEvent) => {
    const pan = PAN_KEYS[event.key];
    if (pan) {
      event.preventDefault();
      setView((now) => ({ ...now, x: now.x + pan[0], y: now.y + pan[1] }));
    } else if (event.key === "+" || event.key === "=") zoomBy(ZOOM_STEP);
    else if (event.key === "-") zoomBy(1 / ZOOM_STEP);
    else if (event.key === "0") fitView();
  };
  const isLit = (edge: FlowEdge) => pointed !== "" && (edge.source === pointed || edge.target === pointed);
  const containers = layout.nodes.filter((node) => node.inner.length > 0).sort((a, b) => a.depth - b.depth);
  const leaves = layout.nodes.filter((node) => node.inner.length === 0);
  const boxProps = (node: FlowNode): BoxProps => ({
    node,
    marks,
    isPicked: node.name === picked,
    isFaded: near !== null && !near.has(node.name),
    onPick,
    onPoint: setPointed,
  });
  return (
    <div
      ref={frame}
      class="aa-sfn-graph tw:relative tw:overflow-hidden tw:rounded-xl tw:border tw:border-line tw:bg-paper tw:cursor-grab tw:active:cursor-grabbing tw:select-none tw:focus-visible:outline-2 tw:focus-visible:outline-focus tw:[touch-action:none]"
      style={{
        height: height ?? `${Math.min(VIEW_HEIGHT, Math.max(320, layout.height + 48))}px`,
        backgroundImage: "radial-gradient(var(--line) 1px, transparent 1px)",
        backgroundSize: `${18 * view.zoom}px ${18 * view.zoom}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the frame takes the arrow keys and + and - that move and zoom it.
      tabIndex={0}
      role="application"
      aria-label={`${label}. Arrow keys move it, plus and minus zoom, 0 fits it; Tab reaches each state.`}
      onKeyDown={onKeyDown}
      {...drag}
    >
      <svg class="tw:block tw:w-full tw:h-full">
        <title>{label}</title>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}>
          {containers.map((node) => (
            <StateBox key={node.name} {...boxProps(node)} />
          ))}
          {layout.edges.map((edge) => (
            <Arrow
              key={`${edge.source}→${edge.target}|${edge.label}`}
              edge={edge}
              isTaken={taken.has(`${edge.source}→${edge.target}`)}
              isLit={isLit(edge)}
              isFaded={pointed !== "" && !isLit(edge)}
            />
          ))}
          {leaves.map((node) => (
            <StateBox key={node.name} {...boxProps(node)} />
          ))}
          {layout.edges.map((edge) => (
            <ArrowLabel
              key={`label|${edge.source}→${edge.target}|${edge.label}`}
              edge={edge}
              isTaken={taken.has(`${edge.source}→${edge.target}`)}
              isFaded={pointed !== "" && !isLit(edge)}
            />
          ))}
          {layout.pills.map((pill) => (
            <Pill key={pill.name} pill={pill} isFaded={near !== null && !near.has(pill.name)} />
          ))}
        </g>
      </svg>
      {over ? (
        <div
          class="tw:absolute tw:top-0 tw:left-0 tw:w-0 tw:h-0 tw:pointer-events-none"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, transformOrigin: "0 0" }}
          aria-hidden="true"
        >
          {over(view.zoom)}
        </div>
      ) : null}
      <Controls zoom={view.zoom} onZoom={zoomBy} onFit={fitView} />
    </div>
  );
}
