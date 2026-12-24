/**
 * The parts the looks of Analytics share: a panel with its title, a row of choices of which one is on, a handle dragged
 * along a line, and code to copy.
 */

import type { ComponentChildren, RefObject } from "preact";
import { useRef } from "preact/hooks";
import { CopyButton } from "../../../blocks/actions";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, SEG } from "../../look";

const PERCENT = 100;

export const GRID = [
  "aa-an-grid tw:grid tw:grid-cols-[minmax(0,1fr)_330px] tw:gap-4.5 tw:[align-items:start]",
  "tw:[@media(max-width:1100px)]:grid-cols-[minmax(0,1fr)]",
].join(" ");
export const COLUMN = "tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0";
export const TOOLS =
  "aa-an-tools tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:gap-y-2 tw:text-[.8rem] tw:text-muted";
const CODE = [
  "aa-an-code tw:relative tw:rounded-lg tw:border tw:border-line tw:bg-paper tw:[&_pre]:m-0 tw:[&_pre]:py-2.5",
  "tw:[&_pre]:pl-3 tw:[&_pre]:pr-20 tw:[&_pre]:overflow-auto tw:[&_pre]:max-h-72 tw:[&_pre]:font-mono",
  "tw:[&_pre]:text-[.78rem] tw:[&_pre]:leading-[1.55] tw:[&_pre]:whitespace-pre-wrap",
  "tw:[&_pre]:[overflow-wrap:anywhere] tw:[&_.aa-copy]:absolute tw:[&_.aa-copy]:top-1.5 tw:[&_.aa-copy]:right-1.5",
].join(" ");
const HANDLE = [
  "aa-an-handle tw:absolute tw:inset-y-0 tw:z-2 tw:w-7 tw:-ml-3.5 tw:cursor-ew-resize tw:touch-none tw:select-none",
  "tw:rounded-md tw:before:[content:''] tw:before:absolute tw:before:inset-y-0 tw:before:left-1/2 tw:before:w-0.5",
  "tw:before:-ml-px tw:before:bg-(--aa-handle) tw:after:[content:''] tw:after:absolute tw:after:left-1/2",
  "tw:after:top-1/2 tw:after:w-3.5 tw:after:h-6 tw:after:-ml-[7px] tw:after:-mt-3 tw:after:rounded-[5px]",
  "tw:after:border-2 tw:after:border-(--aa-handle) tw:after:bg-surface tw:after:shadow-[0_1px_4px_rgba(43,38,34,.18)]",
  "tw:motion-safe:after:[transition:scale_.15s] tw:hover:after:scale-110 tw:active:after:scale-115",
  "tw:focus-visible:[outline:2px_solid_var(--focus)]",
].join(" ");

/** A panel of a look, rising into place after the ones before it. */
export function Panel(props: {
  title: string;
  note?: ComponentChildren;
  step: number;
  name?: string;
  children: ComponentChildren;
}) {
  return (
    <section class={`${OV_PANEL} ${OV_ENTER} ${props.name ?? ""}`} style={{ "--aa-step": props.step }}>
      <div class={OV_PANEL_HEAD}>
        <h2>{props.title}</h2>
        {props.note ? <span>{props.note}</span> : null}
      </div>
      {props.children}
    </section>
  );
}

export interface Choice<Value extends string> {
  value: Value;
  label: string;
}

/** A row of choices, one of them on: 'Colour by' Age, Class or Type. */
export function Choices<Value extends string>(props: {
  label: string;
  choices: Choice<Value>[];
  value: Value;
  onPick: (value: Value) => void;
}) {
  return (
    <div class="tw:inline-flex tw:items-center tw:gap-2">
      <span>{props.label}</span>
      <fieldset class={SEG} aria-label={props.label}>
        {props.choices.map((choice) => (
          <button
            key={choice.value}
            type="button"
            class={choice.value === props.value ? "aa-on" : ""}
            aria-pressed={choice.value === props.value}
            onClick={() => props.onPick(choice.value)}
          >
            {choice.label}
          </button>
        ))}
      </fieldset>
    </div>
  );
}

/** A colour and what it means. */
export function Swatch({ colour, children }: { colour: string; children: ComponentChildren }) {
  return (
    <span class="aa-an-swatch tw:inline-flex tw:items-center tw:gap-1.5 tw:whitespace-nowrap">
      <i class="tw:w-2.5 tw:h-2.5 tw:rounded-[3px] tw:flex-none" style={{ background: colour }} aria-hidden="true" />
      {children}
    </span>
  );
}

/**
 * A handle on a line `track` holds: dragged, it says its place there (0 to 1), and arrow keys step it. `right` counts
 * places from the right edge, for a line that runs back in time.
 */
export function Handle(props: {
  track: RefObject<HTMLElement | null>;
  place: number;
  label: string;
  value: number;
  valueText: string;
  colour: string;
  isFromRight?: boolean;
  onPlace: (place: number) => void;
  onStep: (direction: 1 | -1) => void;
}) {
  const isDragged = useRef(false);
  const tell = (event: PointerEvent) => {
    const box = props.track.current?.getBoundingClientRect();
    if (!box?.width) return;
    const place = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    props.onPlace(props.isFromRight ? 1 - place : place);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const isBack = event.key === "ArrowLeft" || event.key === "ArrowDown";
    if (!isBack && event.key !== "ArrowRight" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const towards = isBack ? -1 : 1;
    props.onStep((props.isFromRight ? -towards : towards) as 1 | -1);
  };
  const left = props.isFromRight ? 1 - props.place : props.place;
  return (
    <div
      class={HANDLE}
      style={{ left: `${left * PERCENT}%`, "--aa-handle": props.colour }}
      role="slider"
      tabIndex={0}
      aria-label={props.label}
      aria-valuemin={1}
      aria-valuemax={1825}
      aria-valuenow={props.value}
      aria-valuetext={props.valueText}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        isDragged.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (isDragged.current) tell(event);
      }}
      onPointerUp={() => {
        isDragged.current = false;
      }}
      onPointerCancel={() => {
        isDragged.current = false;
      }}
    />
  );
}

/** A command or a rule to copy, whole. */
export function Code({ text }: { text: string }) {
  return (
    <div class={CODE}>
      <pre>
        <code>{text}</code>
      </pre>
      <CopyButton text={text} />
    </div>
  );
}
