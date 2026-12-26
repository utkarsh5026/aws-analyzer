/**
 * The part an upload and a copy share: where the files go, how they'll be laid out, what will happen, the same thing in
 * Python, and the one button that starts it. Nothing is sent before that button.
 */

import { CircleAlert, CircleCheck, Copy, CopyPlus, Upload } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { ArrivalPlan } from "../../../api/s3arrivals";
import {
  buttonWords,
  type Choices,
  type Consequence,
  consequencesOf,
  goingOf,
  headline,
  type Kind,
  pythonFor,
  type Row,
  rowsOf,
  topNames,
} from "../../../lib/arrivals";
import { CodeCard } from "../../CodeCard";
import { Icon } from "../../Icon";
import { GHOST, RUN, SPIN } from "../../look";
import { PermissionsCheck } from "../../PermissionsCheck";
import { DestinationField } from "./DestinationField";
import { Layout } from "./Layout";
import { AR_LABEL, AR_LINK, AR_SUB, AR_TITLE } from "./look";
import { canTake, type Planned, useDestination, usePlan } from "./usePlan";

const WHAT = [
  "aa-ar-what tw:m-0 tw:p-0 tw:list-none tw:text-[.87rem] tw:[&_li]:flex tw:[&_li]:gap-2 tw:[&_li]:py-1",
  "tw:[&_strong]:font-semibold tw:[&_span]:text-muted tw:[&_svg]:mt-[5px] tw:[&_svg]:text-ok",
  "tw:[&_.aa-warn_svg]:text-warn tw:[&_.aa-bad_svg]:text-bad tw:[&_.aa-bad_strong]:text-bad",
].join(" ");
const GO = [
  "aa-ar-go tw:sticky tw:-bottom-3.5 tw:z-10 tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mt-auto tw:-mx-4",
  "tw:-mb-3.5 tw:py-3 tw:px-4 tw:border-t tw:border-t-line tw:bg-paper",
].join(" ");

export interface ReviewProps {
  kind: Kind;
  /** What's sent: another value means another plan. */
  sending: string;
  ask: (destination: string) => Promise<ArrivalPlan>;
  text: string;
  onText: (text: string) => void;
  /** The folder on screen, offered when it isn't where the files go. */
  onScreen: string;
  /** The choices, kept by the panel so adding files keeps them. */
  choices: Choices;
  onChoices: (choices: Choices) => void;
  onPlan: (planned: Planned) => void;
  /** Hears the names at the top of the destination that will come in: 'week-51/', 'notes.md'. */
  onComing?: (names: string[]) => void;
  onStart: (plan: ArrivalPlan, rows: Row[]) => void;
  onCancel: () => void;
  cancelWords: string;
  /** What stands between the headline and the destination: the archives. */
  children?: ComponentChildren;
  title: string;
  close: ComponentChildren;
}

function What({ found }: { found: Consequence[] }) {
  if (!found.length) return null;
  return (
    <section>
      <h3 class={AR_LABEL}>What will happen</h3>
      <ul class={WHAT}>
        {found.map((each) => (
          <li key={each.lead} class={`aa-${each.tone}`}>
            <Icon of={each.tone === "ok" ? CircleCheck : CircleAlert} alone />
            <p class="tw:m-0">
              <strong>{each.lead}</strong> <span>{each.rest}</span>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function InPython({ code }: { code: string }) {
  if (!code) return null;
  return (
    <details class="aa-ar-python tw:mt-2.5 tw:text-muted tw:text-[.85rem]">
      <summary class="tw:cursor-pointer">The same thing in Python, for the first file</summary>
      <div class="tw:mt-2">
        <CodeCard code={code} language="python" />
      </div>
    </details>
  );
}

export function Review(props: ReviewProps) {
  const { kind, sending, text, onText, onScreen, choices, onChoices, children } = props;
  const [again, setAgain] = useState(0);
  const { checked, isChecking } = useDestination(text, again);
  const destination = !isChecking && canTake(checked.found) ? checked.found.uri : "";
  const key = destination && sending ? `${again} ${destination}\n${sending}` : "";
  const planned = usePlan(key, () => props.ask(destination));
  useEffect(() => props.onPlan(planned), [planned.plan, key]);

  const { plan } = planned;
  const rows = plan ? rowsOf(plan, kind, choices) : [];
  const going = goingOf(rows);
  const access = plan && going.length ? plan.access : null;
  const isBlocked = access?.state === "blocked";
  const verb = kind === "upload" ? "Upload" : "Copy";
  const start = () => plan && props.onStart(plan, rows);
  const coming = topNames(going);
  useEffect(() => props.onComing?.(coming), [coming.join("\n")]);
  return (
    <>
      <div class="tw:flex tw:items-start tw:gap-2.5">
        <h2 class={`${AR_TITLE} tw:flex-1`} aria-live="polite">
          {plan ? headline(rows, kind, plan.bucket) : props.title}
        </h2>
        {props.close}
      </div>
      {children}
      <section>
        <h3 class={`${AR_LABEL} tw:[&]:mt-1`}>Goes to</h3>
        <DestinationField text={text} onText={onText} checked={checked} isChecking={isChecking} />
        {onScreen && onScreen !== text ? (
          <p class={AR_SUB}>
            <button type="button" class={AR_LINK} onClick={() => onText(onScreen)}>
              Use the folder on screen
            </button>
          </p>
        ) : null}
      </section>
      {planned.isPlanning ? (
        <p class={AR_SUB} role="status">
          <span class={`${SPIN} tw:[vertical-align:-2px]`} aria-hidden="true" /> Checking every name against what's
          there…
        </p>
      ) : null}
      {planned.problem ? (
        <p class="tw:m-0 tw:text-bad" role="alert">
          {`${planned.problem} `}
          <button type="button" class={GHOST} onClick={() => setAgain(again + 1)}>
            Try again
          </button>
        </p>
      ) : null}
      {plan ? (
        <>
          {access ? <PermissionsCheck access={access} verb={verb} onAgain={() => setAgain(again + 1)} /> : null}
          <section>
            <h3 class={`${AR_LABEL} tw:[&]:mt-1`}>How it will be laid out</h3>
            <Layout key={sending} plan={plan} rows={rows} kind={kind} choices={choices} onChoices={onChoices} />
          </section>
          <What found={consequencesOf(plan, rows, kind)} />
          <InPython code={pythonFor(plan, rows, kind)} />
        </>
      ) : null}
      <div class={GO}>
        <button
          type="button"
          class={`${RUN} aa-ar-start`}
          disabled={!plan || !going.length || isBlocked}
          onClick={start}
        >
          <Icon of={kind === "upload" ? Upload : going.length > 1 ? CopyPlus : Copy} alone />
          {plan ? buttonWords(rows, kind) : verb}
        </button>
        {isBlocked ? (
          <button
            type="button"
            class={`${GHOST} aa-ar-anyway`}
            title="The check can be wrong. If AWS refuses a file, it stops there, and files already sent stay."
            onClick={start}
          >
            Try anyway
          </button>
        ) : null}
        <button type="button" class={GHOST} onClick={props.onCancel}>
          {props.cancelWords}
        </button>
      </div>
    </>
  );
}
