/**
 * What the Executions tab's list, its inspector and the pages' tables share: the tables' look, an execution's or step's status as a pill in its tone (a
 * running one with a pulsing dot), and a piece of data (an input, an output) folded as a JSON tree when it's JSON, as
 * text when it isn't, with Copy and a word when it was cut. An input and its output are shown one at a time, each as
 * wide as its box, because ARNs and S3 keys break over many lines in half of it.
 */

import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { CopyButton } from "../../blocks/actions";
import { JsonTree } from "../../blocks/JsonTree";
import { dataSize, jsonOf, toneOf } from "../../lib/executions";
import { statusTone, statusWords } from "../../lib/machinePage";
import type { MenuGroup, MenuOption } from "../../lib/menu";
import { QUIET, SEG } from "../look";
import { OptionMenu } from "../OptionMenu";

const PILL = [
  "aa-sfn-status tw:inline-flex tw:items-center tw:gap-1.5 tw:text-[.72rem]",
  "tw:font-semibold tw:whitespace-nowrap tw:leading-[1.6] tw:text-muted",
  "tw:[&.aa-t-bad]:text-bad tw:[&.aa-t-warn]:text-warn",
  "tw:[&.aa-t-ok]:text-ok",
  "tw:[&.aa-t-run]:text-accent",
].join(" ");
const DOT = [
  "aa-sfn-dot tw:relative tw:inline-block tw:w-1.5 tw:h-1.5 tw:rounded-full tw:bg-current",
  "tw:[.aa-t-run_&]:after:absolute tw:[.aa-t-run_&]:after:-inset-1 tw:[.aa-t-run_&]:after:rounded-full",
  "tw:[.aa-t-run_&]:after:border tw:[.aa-t-run_&]:after:border-current",
  "tw:[.aa-t-run_&]:after:motion-safe:[animation:aa-ping_1.8s_ease-out_infinite]",
].join(" ");
const MENU_DOT = [
  "tw:flex-none tw:w-1.75 tw:h-1.75 tw:rounded-full tw:bg-accent",
  "tw:[&.aa-t-ok]:bg-ok tw:[&.aa-t-bad]:bg-bad",
].join(" ");
/** The status of the execution an option picks, '' for one that isn't an execution. */
type StatusOf = (value: string) => string;
const DATA_HEAD = [
  "aa-sfn-data-head tw:flex tw:items-center tw:justify-between tw:gap-2 tw:mb-1.5 tw:text-[.72rem]",
  "tw:font-semibold tw:text-muted",
].join(" ");
const TEXT = [
  "aa-sfn-text tw:m-0 tw:max-h-[42vh] tw:overflow-auto tw:py-2 tw:px-2.5 tw:border tw:border-line tw:rounded-lg",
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
/** An execution in a menu, its status as a dot in its tone. */
export function ExecutionMenu(props: {
  label: string;
  value: string;
  groups: MenuGroup[];
  statusOf: StatusOf;
  onPick: (value: string) => void;
}) {
  const { statusOf, ...menu } = props;
  const markOf = (option: MenuOption) => {
    const status = statusOf(option.value);
    return status ? <i class={`${MENU_DOT} aa-t-${statusTone(status)}`} aria-hidden="true" /> : null;
  };
  return <OptionMenu {...menu} markOf={markOf} />;
}

/** An execution's or step's status as a pill in its tone. */
export function StatusPill({ status, words }: { status: string; words?: string }) {
  return (
    <span class={`${PILL} aa-t-${toneOf(status)}`}>
      <i class={DOT} aria-hidden="true" />
      {words ?? statusWords(status)}
    </span>
  );
}

/** The colour of what's still running, for a legend. */
export function RunningMark() {
  return <i class="tw:inline-block tw:w-2 tw:h-2 tw:rounded-[2px] tw:bg-accent" aria-hidden="true" />;
}

/** A small heading over a part of the inspector, with what goes on its right. */
export function PartHead({ title, children }: { title: string; children?: ComponentChildren }) {
  return (
    <div class={DATA_HEAD}>
      <span>{title}</span>
      {children ? <span class="tw:font-normal">{children}</span> : null}
    </div>
  );
}

interface DataProps {
  text: string;
  cut?: boolean;
  empty: string;
}

/** A piece of data: a JSON tree to fold when it's JSON, else the text. */
function DataBody({ text, cut, empty }: DataProps) {
  const value = jsonOf(text);
  return (
    <>
      {!text ? (
        <p class={QUIET}>{empty}</p>
      ) : value === undefined ? (
        <pre class={TEXT}>{text}</pre>
      ) : (
        <JsonTree value={value} />
      )}
      {cut ? (
        <p class={`${QUIET} tw:mt-1`}>Cut short: it's longer than the page shows. Copy has what's shown.</p>
      ) : null}
    </>
  );
}

/** A piece of data under its title, with Copy beside it. */
export function DataBox({ title, ...data }: DataProps & { title: string }) {
  return (
    <div class="aa-sfn-data tw:min-w-0">
      <PartHead title={title}>{data.text ? <CopyButton text={data.text} /> : null}</PartHead>
      <DataBody {...data} />
    </div>
  );
}

/** An input and its output, one at a time: a button each, saying what it holds, over the one picked. */
export function InputOutput({ of, input, output }: { of: string; input: DataProps; output: DataProps }) {
  const [side, setSide] = useState<"input" | "output">("input");
  const sides = [
    { key: "input", label: "Input", data: input },
    { key: "output", label: "Output", data: output },
  ] as const;
  const shown = side === "input" ? input : output;
  return (
    <div class="aa-sfn-data tw:min-w-0">
      <div class="tw:flex tw:items-center tw:justify-between tw:gap-2 tw:mb-2">
        <fieldset class={SEG} aria-label={`${of}'s input or output`}>
          {sides.map(({ key, label, data }) => (
            <button
              key={key}
              type="button"
              class={side === key ? "aa-on" : ""}
              aria-pressed={side === key}
              onClick={() => setSide(key)}
            >
              {label}
              <small class="tw:ml-1.5 tw:opacity-70">{dataSize(data.text)}</small>
            </button>
          ))}
        </fieldset>
        {shown.text ? <CopyButton text={shown.text} /> : null}
      </div>
      <DataBody key={side} {...shown} />
    </div>
  );
}
