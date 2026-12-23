/**
 * Where the execution is: its states from left to right in the order it went through them, then the ones ahead as far
 * as the definition says without a choice. A Parallel's branches stand over each other, a Map is a square per item,
 * and each state shows its time against what's usual. A dot runs along a wire as the execution goes on to the next.
 */

import { computed } from "@preact/signals";
import type { RefObject } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { LiveStep, PlannedState } from "../../../api/stepfunctions";
import {
  type FlowColumn,
  flowColumns,
  itemStates,
  type LiveRun,
  type Section,
  type Span,
  type SpanState,
  spanOfStep,
  stateRun,
  stepState,
} from "../../../lib/liveRun";
import { isLate } from "../../../lib/liveWords";
import { secondsWords } from "../../../lib/machinePage";
import { prefersStillness } from "../../stillness";
import { IconBadge } from "../FlowGraph";
import type { Watch } from "./useWatch";

const MANY_ITEMS = 24;
const MOST_SQUARES = 400;
const MOST_BRANCHES = 5;
const TRAVEL_MS = 620;
const START = "start";
const END = "end";

const FLOW = [
  "aa-lx-flow tw:relative tw:flex tw:items-center tw:gap-[30px] tw:pt-3.5 tw:px-5 tw:pb-3 tw:min-w-max",
  "tw:min-h-[118px]",
].join(" ");
const NODE = [
  "aa-lx-node tw:relative tw:grid tw:grid-cols-[24px_auto] tw:justify-start tw:gap-x-2.5 tw:items-center tw:w-full",
  "tw:text-left tw:pt-1.5 tw:pr-2.5 tw:pb-2 tw:pl-2 tw:border tw:border-line-2 tw:rounded-[9px] tw:bg-surface",
  "tw:text-ink tw:overflow-hidden tw:motion-safe:[transition:background-color_.3s,border-color_.3s]",
  "tw:enabled:cursor-pointer tw:enabled:hover:border-accent",
  "tw:[&.aa-idle]:border-dashed tw:[&.aa-idle]:text-muted tw:[&.aa-idle_svg]:opacity-45",
  "tw:[&.aa-run]:border-accent tw:[&.aa-run]:bg-[color-mix(in_srgb,var(--accent)_7%,var(--surface))]",
  "tw:[&.aa-run]:[box-shadow:0_0_0_3px_color-mix(in_srgb,var(--accent)_13%,transparent)]",
  "tw:[&.aa-done]:bg-[color-mix(in_srgb,var(--ok)_7%,var(--surface))]",
  "tw:[&.aa-done]:border-[color-mix(in_srgb,var(--ok)_45%,var(--line))]",
  "tw:[&.aa-late]:border-warn tw:[&.aa-late.aa-run]:bg-warn-soft tw:[&.aa-bad]:border-bad tw:[&.aa-bad]:bg-bad-soft",
].join(" ");
const NODE_NOTE = [
  "tw:text-[.72rem] tw:leading-[1.35] tw:text-muted tw:whitespace-nowrap tw:[.aa-run_&]:text-accent-deep",
  "tw:[.aa-done_&]:text-ok tw:[.aa-late_&]:text-warn tw:[.aa-bad_&]:text-bad",
].join(" ");
const NODE_NAME = "tw:font-mono tw:text-[.77rem] tw:font-semibold tw:whitespace-nowrap";
const NODE_BAR = [
  "tw:absolute tw:left-0 tw:bottom-0 tw:h-[3px] tw:w-full tw:bg-accent tw:[transform-origin:0_0]",
  "tw:[scale:var(--share)_1] tw:[.aa-late_&]:bg-warn",
].join(" ");
const SQUARE = [
  "aa-lx-item tw:grid tw:place-items-center tw:p-0 tw:border-0 tw:rounded-[4px] tw:bg-paper-2 tw:text-muted",
  "tw:font-mono tw:text-[.68rem] tw:enabled:cursor-pointer tw:motion-safe:[transition:background-color_.3s]",
  "tw:enabled:hover:[outline:2px_solid_var(--accent)] tw:[&.aa-run]:text-ink tw:[&.aa-done]:text-ink",
  "tw:[&.aa-run]:bg-[color-mix(in_srgb,var(--accent)_38%,var(--surface))]",
  "tw:[&.aa-done]:bg-[color-mix(in_srgb,var(--ok)_42%,var(--surface))]",
  "tw:[&.aa-retry]:bg-warn-ring tw:[&.aa-retry]:text-ink tw:[&.aa-bad]:bg-bad tw:[&.aa-bad]:text-surface",
  "tw:[&.aa-stopped]:[background:repeating-linear-gradient(45deg,var(--paper-2)_0_3px,var(--line-2)_3px_6px)]",
].join(" ");
const DOT_END = [
  "aa-lx-end tw:flex-none tw:w-3 tw:h-3 tw:rounded-full tw:border-2 tw:border-line-2 tw:bg-surface",
  "tw:[&.aa-done]:bg-ok tw:[&.aa-done]:border-ok tw:[&.aa-bad]:bg-bad tw:[&.aa-bad]:border-bad",
].join(" ");
const WIRE = [
  "aa-lx-wire tw:fill-none tw:stroke-line-2 tw:[stroke-width:1.6] tw:motion-safe:[transition:stroke_.4s]",
  "tw:[&.aa-run]:stroke-accent tw:[&.aa-done]:stroke-ok tw:[&.aa-bad]:stroke-bad",
].join(" ");
const TRAVELLER = [
  "tw:absolute tw:left-0 tw:top-0 tw:w-2 tw:h-2 tw:rounded-full tw:bg-accent tw:pointer-events-none tw:opacity-0",
  "tw:[box-shadow:0_0_0_4px_color-mix(in_srgb,var(--accent)_22%,transparent)]",
].join(" ");

interface FlowProps {
  run: LiveRun;
  watch: Watch;
  onPick: (span: Span) => void;
}

interface Link {
  from: string;
  to: string;
}

/** The wires between columns: into each branch, along it, and out of it again. */
function linksOf(columns: FlowColumn[]): Link[] {
  const links: Link[] = [];
  let ends = [START];
  for (const column of columns) {
    const chains = column.kind === "parallel" ? column.branches.slice(0, MOST_BRANCHES) : [[column.key]];
    const next: string[] = [];
    for (const chain of chains) {
      const [first] = chain;
      if (!first) continue;
      links.push(...ends.map((from) => ({ from, to: first })));
      chain.slice(1).forEach((to, place) => {
        links.push({ from: chain[place] ?? first, to });
      });
      next.push(chain.at(-1) ?? first);
    }
    if (next.length) ends = next;
  }
  return [...links, ...ends.map((from) => ({ from, to: END }))];
}

function nodeState(run: LiveRun, name: string, t: number): SpanState {
  if (name === START) return "done";
  if (name === END) {
    if (run.end === null || t < run.end) return "idle";
    return run.sample.execution.status === "SUCCEEDED" ? "done" : "bad";
  }
  const { step } = stateRun(run, name, t);
  return step ? stepState(step, t) : "idle";
}

function noteOf(step: LiveStep | undefined, state: PlannedState | undefined, t: number, times: number): string {
  if (!step) return state?.usual != null ? `usually ${secondsWords(state.usual)}` : (state?.type ?? "");
  const took = Math.max(0, Math.min(t, step.end ?? t) - step.offset);
  const again = times > 1 ? `, run ${times}` : "";
  const tries = step.tries.filter((attempt) => attempt.offset <= t).length;
  const tried = tries > 1 && stepState(step, t) === "run" ? `, try ${tries}` : "";
  const usual = isLate(took, state?.usual ?? null) ? `, usually ${secondsWords(state?.usual ?? null)}` : "";
  return `${secondsWords(took)}${usual}${tried}${again}`;
}

function StateNode({ run, watch, onPick, name }: FlowProps & { name: string }) {
  const t = watch.view.value;
  const state = run.states.get(name);
  const { step, times } = stateRun(run, name, t);
  const stands = step ? stepState(step, t) : "idle";
  const took = step ? Math.min(t, step.end ?? t) - step.offset : 0;
  const late = step && stands !== "bad" && isLate(took, state?.usual ?? null) ? "aa-late" : "";
  const share = stands === "run" && state?.usual ? Math.min(1, took / state.usual) : 0;
  const span = step ? spanOfStep(run, step.id) : undefined;
  return (
    <button
      type="button"
      class={`${NODE} aa-${stands} ${late}`}
      style={{ "--share": share }}
      data-key={name}
      disabled={!span}
      onClick={() => span && onPick(span)}
    >
      <span class="tw:row-span-2 tw:grid">
        <IconBadge icon={state?.icon ?? "service"} size={24} />
      </span>
      <span class={NODE_NAME}>{name}</span>
      <span class={NODE_NOTE}>{noteOf(step, state, t, times)}</span>
      <i class={NODE_BAR} aria-hidden="true" />
    </button>
  );
}

function Squares(props: { section: Section; states: SpanState[]; onPick: (span: Span) => void }) {
  const { section, states, onPick } = props;
  const isMany = section.total > MANY_ITEMS;
  const look = isMany
    ? "tw:grid tw:grid-cols-[repeat(25,8px)] tw:gap-0.5 tw:[&>*]:h-2 tw:[&>*]:rounded-[2px]"
    : "tw:grid tw:grid-cols-[repeat(6,minmax(24px,1fr))] tw:gap-1 tw:[&>*]:h-[21px]";
  const pick = (item: number) => {
    const span = section.spans.findLast((each) => each.item === item);
    if (span) onPick(span);
  };
  return (
    <div class={look}>
      {states.slice(0, MOST_SQUARES).map((state, place) => (
        <button
          key={place}
          type="button"
          class={`${SQUARE} aa-${state}`}
          title={`Item ${place + 1}`}
          aria-label={`Item ${place + 1}`}
          tabIndex={isMany ? -1 : 0}
          disabled={state === "idle"}
          onClick={() => pick(place + 1)}
        >
          {isMany ? null : place + 1}
        </button>
      ))}
    </div>
  );
}

function MapNode({ run, watch, onPick, name }: FlowProps & { name: string }) {
  const t = watch.view.value;
  const state = run.states.get(name);
  const section = run.sections.findLast((each) => each.step.name === name && each.step.offset <= t);
  const stands = section ? stepState(section.step, t) : "idle";
  const states = section && !state?.distributed ? itemStates(section, t, run.states) : [];
  const done = states.filter((each) => each === "done").length;
  const note = states.length ? `${done} of ${states.length}` : noteOf(section?.step, state, t, 1);
  return (
    <div class={`${NODE} tw:[&]:block tw:[&]:pt-2 aa-${stands}`} data-key={name} style={{ "--share": 0 }}>
      <div class="tw:flex tw:items-center tw:gap-2">
        <IconBadge icon="map" size={20} />
        <span class={NODE_NAME}>{name}</span>
        <span class={`tw:ml-auto ${NODE_NOTE}`}>{note}</span>
      </div>
      {section && states.length ? (
        <div class="tw:mt-1.5">
          <Squares section={section} states={states} onPick={onPick} />
        </div>
      ) : null}
    </div>
  );
}

function Column(props: FlowProps & { column: FlowColumn }) {
  const { column } = props;
  if (column.kind === "map") {
    return (
      <div class="tw:flex-[1_1_220px]" data-column="">
        <MapNode {...props} name={column.name} />
      </div>
    );
  }
  if (column.kind === "unknown") {
    return (
      <p data-key={column.key} data-column="" class="tw:m-0 tw:text-[.76rem] tw:text-muted tw:whitespace-nowrap">
        then what it chooses
      </p>
    );
  }
  if (column.kind === "one") {
    return (
      <div class="tw:flex-[0_1_170px]" data-column="">
        <StateNode {...props} name={column.name} />
      </div>
    );
  }
  const left = column.branches.length - MOST_BRANCHES;
  return (
    <div class="tw:flex tw:flex-[1.4_1_auto] tw:flex-col tw:gap-1.5" data-column="">
      {column.branches.slice(0, MOST_BRANCHES).map((names) => (
        <div key={names[0]} class="tw:flex tw:gap-[30px] tw:[&>*]:flex-auto">
          {names.map((name) => (
            <StateNode key={name} {...props} name={name} />
          ))}
        </div>
      ))}
      {left > 0 ? <p class="tw:m-0 tw:text-[.74rem] tw:text-muted">{`and ${left} more branches`}</p> : null}
    </div>
  );
}

interface Rect {
  left: number;
  right: number;
  middle: number;
}

/** Each state's place in the flow, measured as it's laid out and whenever it changes size. */
function useRects(ref: RefObject<HTMLDivElement | null>, columns: FlowColumn[]): Map<string, Rect> {
  const [rects, setRects] = useState(new Map<string, Rect>());
  const shape = columns.map((column) => column.key).join("|");
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const box = element.getBoundingClientRect();
      const found = new Map<string, Rect>();
      for (const node of element.querySelectorAll<HTMLElement>("[data-key]")) {
        const own = node.getBoundingClientRect();
        const middle = own.top - box.top + own.height / 2;
        found.set(node.dataset.key ?? "", { left: own.left - box.left, right: own.right - box.left, middle });
      }
      setRects(found);
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    for (const node of element.querySelectorAll("[data-key]")) watcher.observe(node);
    return () => watcher.disconnect();
  }, [ref, shape]);
  return rects;
}

function wireTone(run: LiveRun, link: Link, t: number): "" | "run" | "done" | "bad" {
  const from = nodeState(run, link.from, t);
  const to = nodeState(run, link.to, t);
  if (from === "idle" || to === "idle" || to === "stopped") return "";
  if (link.to === END) return from === "done" ? "done" : "";
  if (to === "bad") return "bad";
  return to === "done" ? "done" : "run";
}

function Wire(props: { run: LiveRun; watch: Watch; link: Link; path: string; dots: RefObject<HTMLDivElement | null> }) {
  const { run, watch, link, path, dots } = props;
  const tone = wireTone(run, link, watch.view.value);
  const before = useRef<string | null>(null);
  useEffect(() => {
    const isNew = before.current === "" && tone !== "" && watch.isFollowing.peek();
    before.current = tone;
    if (!isNew || prefersStillness() || !dots.current) return;
    const dot = document.createElement("i");
    dot.className = TRAVELLER;
    dot.style.offsetPath = `path("${path}")`;
    dots.current.append(dot);
    const steps = [
      { offsetDistance: "0%", opacity: 1 },
      { offsetDistance: "100%", opacity: 1 },
    ];
    dot.animate(steps, { duration: TRAVEL_MS, easing: "cubic-bezier(.4,0,.2,1)" }).onfinish = () => dot.remove();
  }, [tone]);
  return <path class={`${WIRE} ${tone ? `aa-${tone}` : ""}`} d={path} />;
}

function curve(from: Rect, to: Rect): string {
  const middle = (from.right + to.left) / 2;
  return `M${from.right} ${from.middle}C${middle} ${from.middle} ${middle} ${to.middle} ${to.left} ${to.middle}`;
}

function EndDot({ run, watch, name }: { run: LiveRun; watch: Watch; name: string }) {
  return <i class={`${DOT_END} aa-${nodeState(run, name, watch.view.value)}`} data-key={name} aria-hidden="true" />;
}

/** Keeps the state it's at in sight when the flow is wider than the page. */
function useInSight(run: LiveRun, watch: Watch, columns: FlowColumn[], box: RefObject<HTMLDivElement | null>) {
  const at = useMemo(
    () =>
      computed(() => {
        const t = watch.view.value;
        const isAt = (column: FlowColumn) =>
          [column.name, ...column.branches.flat()].some((name) => name && stateRun(run, name, t).step);
        return columns.findLastIndex(isAt);
      }),
    [run, columns, watch.view],
  );
  const place = at.value;
  useEffect(() => {
    const element = box.current;
    const column = element?.querySelectorAll<HTMLElement>("[data-column]")[place];
    if (!element || !column || element.scrollWidth <= element.clientWidth) return;
    const isLast = place === columns.length - 1;
    const left = isLast ? element.scrollWidth : column.offsetLeft - (element.clientWidth - column.offsetWidth) / 2;
    element.scrollTo({ left, behavior: prefersStillness() ? "auto" : "smooth" });
  }, [place, columns.length]);
}

export function LiveFlow({ run, watch, onPick }: FlowProps) {
  const flow = useRef<HTMLDivElement>(null);
  const dots = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const columns = useMemo(() => flowColumns(run), [run]);
  const links = useMemo(() => linksOf(columns), [columns]);
  const rects = useRects(flow, columns);
  useInSight(run, watch, columns, box);
  return (
    <div ref={box} class="tw:relative tw:overflow-x-auto tw:[scrollbar-width:thin]">
      <div ref={flow} class={FLOW}>
        <svg class="tw:absolute tw:inset-0 tw:w-full tw:h-full tw:pointer-events-none" aria-hidden="true">
          {links.map((link) => {
            const from = rects.get(link.from);
            const to = rects.get(link.to);
            const key = `${link.from}|${link.to}`;
            return from && to ? (
              <Wire key={key} run={run} watch={watch} link={link} path={curve(from, to)} dots={dots} />
            ) : null;
          })}
        </svg>
        <EndDot run={run} watch={watch} name={START} />
        {columns.map((column) => (
          <Column key={column.key} run={run} watch={watch} onPick={onPick} column={column} />
        ))}
        <EndDot run={run} watch={watch} name={END} />
        <div ref={dots} class="tw:absolute tw:inset-0 tw:pointer-events-none" aria-hidden="true" />
      </div>
    </div>
  );
}
