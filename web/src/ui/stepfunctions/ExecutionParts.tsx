/**
 * What the Executions tab's list, its inspector and the pages' tables share: the tables' look, an execution's or step's status as a pill in its tone (a
 * running one with a pulsing dot), and a piece of data (an input, an output) folded as a JSON tree when it's JSON, as
 * text when it isn't, with Copy and a word when it was cut.
 */

import type { ComponentChildren } from "preact";
import { CopyButton } from "../../blocks/actions";
import { JsonTree } from "../../blocks/JsonTree";
import { jsonOf, toneOf } from "../../lib/executions";
import { statusWords } from "../../lib/machinePage";
import { QUIET } from "../look";

const PILL = [
  "aa-sfn-status tw:inline-flex tw:items-center tw:gap-1.5 tw:py-px tw:px-2 tw:rounded-full tw:text-[.72rem]",
  "tw:font-semibold tw:whitespace-nowrap tw:leading-[1.6] tw:bg-paper-2 tw:text-muted",
  "tw:[&.aa-t-bad]:bg-bad-soft tw:[&.aa-t-bad]:text-bad tw:[&.aa-t-warn]:bg-warn-soft tw:[&.aa-t-warn]:text-warn",
  "tw:[&.aa-t-ok]:[background:color-mix(in_srgb,var(--ok)_12%,var(--surface))] tw:[&.aa-t-ok]:text-ok",
  "tw:[&.aa-t-run]:bg-accent-soft tw:[&.aa-t-run]:text-accent",
].join(" ");
const DOT = [
  "aa-sfn-dot tw:relative tw:inline-block tw:w-1.5 tw:h-1.5 tw:rounded-full tw:bg-current",
  "tw:[.aa-t-run_&]:after:absolute tw:[.aa-t-run_&]:after:-inset-1 tw:[.aa-t-run_&]:after:rounded-full",
  "tw:[.aa-t-run_&]:after:border tw:[.aa-t-run_&]:after:border-current",
  "tw:[.aa-t-run_&]:after:motion-safe:[animation:aa-ping_1.8s_ease-out_infinite]",
].join(" ");
const DATA_HEAD = [
  "aa-sfn-data-head tw:flex tw:items-center tw:justify-between tw:gap-2 tw:mb-1.5 tw:text-[.72rem]",
  "tw:font-semibold tw:uppercase tw:tracking-[.07em] tw:text-muted",
].join(" ");
const TEXT = [
  "aa-sfn-text tw:m-0 tw:max-h-[42vh] tw:overflow-auto tw:py-2 tw:px-2.5 tw:border tw:border-line tw:rounded-[9px]",
  "tw:bg-surface tw:font-mono tw:text-[.78rem] tw:leading-[1.55] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
].join(" ");

/** A table of states: quiet rows between hairlines, small capitals over them. */
export const SFN_TABLE = [
  "aa-sfn-table tw:w-full tw:[border-collapse:collapse] tw:text-[.82rem]",
  "tw:[&_:is(th,td)]:py-1.5 tw:[&_:is(th,td)]:px-2.5 tw:[&_:is(th,td)]:border-b tw:[&_:is(th,td)]:border-b-line",
  "tw:[&_:is(th,td)]:text-left tw:[&_:is(th,td)]:font-normal tw:[&_:is(th,td)]:align-top",
  "tw:[&_:is(th,td)]:[overflow-wrap:anywhere] tw:[&_thead_th]:text-muted tw:[&_thead_th]:text-[.76rem]",
  "tw:[&_tbody_tr:last-child_:is(th,td)]:border-b-0 tw:[&_tbody_tr:hover_:is(th,td)]:bg-paper",
  "tw:[&_tr.aa-on_:is(th,td)]:bg-accent-soft",
].join(" ");
/** A state's name in such a table, a button that picks it. */
export const STATE_NAME = [
  "aa-sfn-state-name tw:p-0 tw:border-0 tw:bg-transparent tw:text-ink tw:text-left tw:cursor-pointer tw:font-mono",
  "tw:text-[.8rem] tw:[overflow-wrap:anywhere] tw:hover:text-accent tw:hover:underline",
].join(" ");
/** A list of executions to pick one from. */
export const SFN_PICK = [
  "tw:max-w-full tw:font-mono tw:text-[.78rem] tw:py-[3px] tw:px-2 tw:border tw:border-line-2 tw:rounded-md",
  "tw:bg-surface tw:text-ink",
].join(" ");

/** An execution's or step's status as a pill in its tone. */
export function StatusPill({ status, words }: { status: string; words?: string }) {
  return (
    <span class={`${PILL} aa-t-${toneOf(status)}`}>
      <i class={DOT} aria-hidden="true" />
      {words ?? statusWords(status)}
    </span>
  );
}

/** A small heading over a part of the inspector, with what goes on its right. */
export function PartHead({ title, children }: { title: string; children?: ComponentChildren }) {
  return (
    <div class={DATA_HEAD}>
      <span>{title}</span>
      {children ? <span class="tw:normal-case tw:tracking-normal tw:font-normal">{children}</span> : null}
    </div>
  );
}

/** A piece of data under its title: a JSON tree to fold when it's JSON, else the text; Copy beside the title. */
export function DataBox(props: { title: string; text: string; cut?: boolean; empty: string; openLevels?: number }) {
  const { title, text, cut, empty, openLevels = 2 } = props;
  const value = jsonOf(text);
  return (
    <div class="aa-sfn-data tw:min-w-0">
      <PartHead title={title}>{text ? <CopyButton text={text} /> : null}</PartHead>
      {!text ? (
        <p class={QUIET}>{empty}</p>
      ) : value === undefined ? (
        <pre class={TEXT}>{text}</pre>
      ) : (
        <JsonTree value={value as never} openLevels={openLevels} />
      )}
      {cut ? (
        <p class={`${QUIET} tw:mt-1`}>Cut short: it's longer than the page shows. Copy has what's shown.</p>
      ) : null}
    </div>
  );
}
