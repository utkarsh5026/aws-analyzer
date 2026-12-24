/**
 * What SageMaker's tabs share: the two-column layout, a panel with its head, a list's row to pick, label and value
 * facts, a boxed note, the strip's numbers and what couldn't be read.
 */

import type { ComponentChildren } from "preact";
import { Fragment } from "preact";
import { PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { B_NOTE, OV_ENTER } from "../look";
import { STRIP, Stat } from "../overview/Parts";

/** The wide column and the one beside it. */
export const TWO = "aa-sm-two tw:grid tw:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] tw:gap-4.5 tw:items-start";
export const STACK = "tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0";
export const NAME = "tw:font-mono tw:text-[.84rem] tw:font-semibold tw:[overflow-wrap:anywhere]";
export const SMALL = "tw:block tw:text-[.76rem] tw:text-muted";
export const NUMBER = "tw:text-right tw:whitespace-nowrap tw:[font-variant-numeric:tabular-nums]";
/** A line that picks what's shown beside the list. */
export const ROW = [
  "aa-sm-row tw:grid tw:gap-3.5 tw:items-center tw:w-full tw:py-2 tw:px-3 tw:rounded-[10px] tw:border",
  "tw:border-transparent tw:bg-transparent tw:text-left tw:text-ink tw:[font:inherit] tw:text-[.86rem]",
  "tw:cursor-pointer tw:hover:bg-paper tw:[&.aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:[border-color:color-mix(in_srgb,var(--accent)_30%,transparent)]",
].join(" ");
export const TABLE = [
  "aa-sm-table tw:w-full tw:border-collapse tw:text-[.84rem] tw:[&_th]:text-left tw:[&_th]:text-[.7rem]",
  "tw:[&_th]:font-semibold tw:[&_th]:uppercase tw:[&_th]:tracking-[.06em] tw:[&_th]:text-muted tw:[&_th]:pb-2",
  "tw:[&_td]:py-2 tw:[&_td]:pr-4 tw:[&_th]:pr-4 tw:[&_td]:border-t tw:[&_td]:border-line tw:[&_td]:align-middle",
  "tw:[&_:is(th,td):last-child]:pr-0",
].join(" ");
const FACTS = [
  "aa-sm-facts tw:grid tw:gap-x-3 tw:gap-y-[7px] tw:mt-3 tw:mb-0 tw:text-[.84rem] tw:[&_dt]:text-muted",
  "tw:[&_dd]:m-0 tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");
const BOX = [
  "aa-sm-box tw:py-2.5 tw:px-3 tw:rounded-lg tw:border tw:border-line tw:bg-paper tw:text-[.86rem]",
  "tw:[&_p]:m-0 tw:[&_p+*]:mt-2 tw:[&_pre+p]:mt-2! tw:[&.aa-tone-warn]:bg-warn-soft tw:[&.aa-tone-warn]:border-warn-ring",
  "tw:[&.aa-tone-bad]:bg-bad-soft tw:[&.aa-tone-bad]:[border-color:color-mix(in_srgb,var(--bad)_22%,var(--line))]",
].join(" ");
const SUB = "aa-sm-sub tw:mt-px tw:mb-0 tw:text-[.74rem] tw:text-muted";

/** A panel: its title, a quiet note on the right, and what it holds, rising into place after `step` others. */
export function Panel(props: {
  title: ComponentChildren;
  note?: ComponentChildren;
  step?: number;
  children: ComponentChildren;
}) {
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": props.step ?? 2 }}>
      <div class={PANEL_HEAD}>
        <h2>{props.title}</h2>
        {props.note ? <span>{props.note}</span> : null}
      </div>
      {props.children}
    </section>
  );
}

/** Labels beside their values; an empty value is left out. */
export function Facts({ rows, wide }: { rows: [string, ComponentChildren][]; wide?: boolean }) {
  const columns = wide ? "tw:grid-cols-[160px_minmax(0,1fr)]" : "tw:grid-cols-[118px_minmax(0,1fr)]";
  return (
    <dl class={`${FACTS} ${columns}`}>
      {rows
        .filter(([, value]) => value !== "" && value !== null && value !== undefined)
        .map(([label, value]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
    </dl>
  );
}

export function Boxed({ tone = "", children }: { tone?: string; children: ComponentChildren }) {
  return <div class={`${BOX}${tone ? ` aa-tone-${tone}` : ""}`}>{children}</div>;
}

/** The strip of numbers under a verdict. */
export function Strip({ children }: { children: ComponentChildren }) {
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      {children}
    </dl>
  );
}

/** One of the strip's numbers: its label, the number with its unit, and what it's about. */
export function Figure(props: {
  label: string;
  tone?: string;
  unit?: string;
  about: string;
  children: ComponentChildren;
}) {
  return (
    <Stat label={props.label} tone={props.tone ?? ""}>
      <dd>
        {props.children}
        {props.unit ? <small>{props.unit}</small> : null}
      </dd>
      <p class={SUB}>{props.about}</p>
    </Stat>
  );
}

/** What couldn't be read, each in a sentence. */
export function Notes({ notes }: { notes: string[] }) {
  return (
    <>
      {notes.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-warn`}>
          {note}
        </p>
      ))}
    </>
  );
}
