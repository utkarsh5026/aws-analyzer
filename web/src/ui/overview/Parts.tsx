/**
 * What every Overview tab shares (the Lambda function's and the knowledge base's): the verdict panel, the strip of
 * numbers that count up, the numbered fixes with the checks that passed, and the side column's boxes, wires and cost
 * bar. A service's Overview says where a finding's call goes on its page (`pageFor`); the rest is drawn alike.
 */

import { ArrowRight, Check, ChevronDown } from "lucide-preact";
import { useState } from "preact/hooks";
import type { PageFinding } from "../../api/errors";
import { Prose } from "../../blocks/actions";
import { Commands, RunButtons } from "../../blocks/Findings";
import { cliCommands, findingImpact, runnableCalls } from "../../blocks/findingParts";
import type { Action } from "../../blocks/types";
import { type Issue, issuesOf, verdictText } from "../../lib/investigate";
import { type Mood, moodOfTone } from "../../lib/nim";
import { firstStep, type NimAsk } from "../../lib/nimAnswers";
import { fixGroups } from "../../lib/overviewCharts";
import { Icon } from "../Icon";
import {
  ExplainedAbove,
  InvestigateAll,
  InvestigateOne,
  InvestigationSlot,
  useCanInvestigate,
} from "../investigate/Investigations";
import { B_NOTE, OV_ENTER } from "../look";
import { LiveNim } from "../nim/LiveNim";
import { Bubble, Questions, useTalk } from "../nim/Talk";
import { useCountUp } from "../useCountUp";

const WIRE_HEIGHT = 26;
/** Nim's size beside a verdict: the smallest its weather still reads at. */
const VERDICT_NIM = 72;

export const VERDICT = [
  "aa-ov-verdict tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:gap-3.5 tw:items-center tw:py-4 tw:px-4.5",
  "tw:rounded-xl tw:border tw:border-line tw:bg-surface",
  "tw:[&.aa-tone-bad]:border-[color-mix(in_srgb,var(--bad)_20%,var(--line))]",
  "tw:[&.aa-tone-bad]:[background:linear-gradient(100deg,var(--bad-soft),var(--surface)_70%)]",
  "tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-tone-warn]:[background:linear-gradient(100deg,var(--warn-soft),var(--surface)_70%)]",
  "tw:[&.aa-tone-ok]:[background:linear-gradient(100deg,color-mix(in_srgb,var(--ok)_9%,var(--surface)),var(--surface)_70%)]",
].join(" ");
export const BUTTON = [
  "aa-ov-go tw:inline-flex tw:items-center tw:gap-1.5 tw:py-1.5 tw:px-3 tw:rounded-lg tw:border tw:border-line-2",
  "tw:bg-surface tw:text-ink tw:text-[.84rem] tw:font-medium tw:no-underline tw:whitespace-nowrap",
  "tw:motion-safe:[transition:border-color_.15s,background-color_.15s,translate_.15s] tw:hover:border-accent",
  "tw:motion-safe:hover:-translate-y-px tw:[&.aa-primary]:bg-accent tw:[&.aa-primary]:border-accent",
  "tw:[&.aa-primary]:text-surface tw:[&.aa-primary:hover]:bg-accent-deep",
].join(" ");
export const STRIP = [
  "aa-ov-strip tw:grid tw:grid-cols-[repeat(auto-fit,minmax(150px,1fr))] tw:m-0 tw:bg-surface tw:border",
  "tw:border-line tw:rounded-xl tw:overflow-hidden",
].join(" ");
export const STAT = [
  "aa-ov-stat tw:pt-3 tw:px-4 tw:pb-2.5 tw:min-w-0 tw:[&+&]:border-l tw:[&+&]:border-line tw:[&_dt]:text-[.76rem]",
  "tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:mt-px tw:[&_dd]:text-[1.3rem] tw:[&_dd]:font-semibold",
  "tw:[&_dd]:[letter-spacing:-.01em] tw:[&_dd]:[font-variant-numeric:tabular-nums]",
  "tw:[&_small]:ml-1.5 tw:[&_small]:text-[.76rem] tw:[&_small]:font-normal tw:[&_small]:text-muted",
  "tw:[&.aa-tone-bad_dd]:text-bad tw:[&.aa-tone-warn_dd]:text-warn",
].join(" ");
export const METER = "aa-ov-meter tw:relative tw:h-1.5 tw:mt-3.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden";
export const METER_FILL = [
  "tw:absolute tw:inset-y-0 tw:left-0 tw:rounded-[3px] tw:bg-accent tw:[.aa-tone-warn_&]:bg-warn",
  "tw:[transform-origin:left] tw:motion-safe:[animation:aa-grow-right_1.2s_cubic-bezier(.2,.7,.2,1)_.4s_both]",
].join(" ");
export const GROUP = [
  "aa-ov-group tw:flex tw:items-center tw:gap-2 tw:mt-1 tw:mb-2 tw:text-[.72rem] tw:font-semibold tw:uppercase",
  "tw:[letter-spacing:.07em] tw:text-muted tw:after:flex-1 tw:after:h-px tw:after:bg-line",
].join(" ");
export const FIX = [
  "aa-ov-fix tw:bg-surface tw:border tw:border-line tw:rounded-[10px]",
  "tw:motion-safe:[transition:border-color_.15s,box-shadow_.2s] tw:hover:border-line-2",
  "tw:hover:shadow-[0_4px_16px_rgba(43,38,34,.06)]",
].join(" ");
export const FIX_FACE = [
  "aa-ov-fix-face tw:grid tw:grid-cols-[26px_minmax(0,1fr)_auto_16px] tw:gap-x-3 tw:gap-y-0.5 tw:items-start tw:w-full",
  "tw:py-3 tw:px-3.5 tw:border-0 tw:bg-transparent tw:text-left tw:text-ink tw:font-sans tw:cursor-pointer",
  "tw:rounded-[10px] tw:[.aa-later_&]:py-2.5",
].join(" ");
export const RANK = [
  "aa-ov-rank tw:grid tw:place-items-center tw:w-[22px] tw:h-[22px] tw:rounded-full tw:font-mono tw:text-[.72rem]",
  "tw:font-semibold tw:bg-paper-2 tw:text-muted tw:[.aa-first_&]:bg-bad-soft tw:[.aa-first_&]:text-bad",
].join(" ");
export const IMPACT = [
  "aa-ov-impact tw:col-start-3 tw:row-start-1 tw:py-px tw:px-2 tw:rounded-full tw:text-[.74rem] tw:font-medium",
  "tw:whitespace-nowrap tw:bg-paper-2 tw:text-muted tw:[.aa-first_&]:bg-bad-soft tw:[.aa-first_&]:text-bad",
].join(" ");
export const CHEVRON = [
  "tw:col-start-4 tw:row-start-1 tw:justify-self-end tw:pt-0.5 tw:text-muted tw:motion-safe:[transition:rotate_.25s_ease]",
  "tw:in-aria-expanded:rotate-180",
].join(" ");
export const FIX_BODY = [
  "aa-ov-fix-body tw:grid tw:grid-rows-[0fr] tw:motion-safe:[transition:grid-template-rows_.35s_cubic-bezier(.2,.7,.2,1)]",
  "tw:[.aa-open_&]:grid-rows-[1fr]",
].join(" ");
export const FIX_INNER = [
  "tw:flex tw:flex-col tw:gap-2.5 tw:pt-0 tw:pr-3.5 tw:pb-3.5 tw:pl-[52px] tw:text-[.88rem]",
  "tw:[&_p]:m-0 tw:[&_.aa-b-command]:mt-0 tw:[&_.aa-b-finding-actions]:mt-0",
].join(" ");
export const PASSING = [
  "aa-ov-passing tw:flex tw:flex-wrap tw:gap-1.5 tw:m-0 tw:p-0 tw:list-none tw:[&_li]:inline-flex",
  "tw:[&_li]:items-center tw:[&_li]:gap-1 tw:[&_li]:py-0.5 tw:[&_li]:pl-2 tw:[&_li]:pr-2.5 tw:[&_li]:rounded-full",
  "tw:[&_li]:text-[.8rem] tw:[&_li]:[background:color-mix(in_srgb,var(--ok)_9%,var(--surface))]",
  "tw:[&_svg]:text-ok",
].join(" ");

export const NODE = [
  "aa-ov-node tw:flex tw:flex-col tw:min-w-0 tw:py-1.5 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg",
  "tw:bg-paper tw:text-[.8rem] tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-bad]:bg-bad-soft",
  "tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-tone-warn]:bg-warn-soft",
].join(" ");
export const NODE_KIND = [
  "aa-ov-node-kind tw:text-[.66rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.06em] tw:text-muted",
  "tw:[.aa-tone-bad_&]:text-bad tw:[.aa-tone-warn_&]:text-warn",
].join(" ");
export const NODE_NAME = [
  "aa-ov-node-name tw:font-mono tw:text-[.78rem] tw:text-ink tw:overflow-hidden tw:text-ellipsis",
  "tw:whitespace-nowrap tw:no-underline tw:[&:is(a):hover]:text-accent tw:[&:is(a):hover]:underline",
].join(" ");
export const CENTER = [
  "aa-ov-center tw:flex tw:flex-col tw:py-2 tw:px-3 tw:rounded-lg tw:text-[.8rem] tw:text-ink",
  "tw:bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] tw:border tw:border-accent",
  "tw:[&_.aa-ov-node-kind]:text-accent",
].join(" ");
export const COST_ROWS = [
  "aa-ov-cost-rows tw:grid tw:grid-cols-[10px_1fr_auto] tw:gap-x-2.5 tw:gap-y-1 tw:items-center tw:m-0",
  "tw:p-0 tw:text-[.84rem] tw:[&_i]:w-2 tw:[&_i]:h-2 tw:[&_i]:rounded-[2px] tw:[&_dd]:m-0 tw:[&_dd]:text-right",
].join(" ");
export const COST_BAR = "aa-ov-cost-bar tw:flex tw:h-2.5 tw:gap-0.5 tw:my-2.5 tw:rounded-[5px] tw:overflow-hidden";
export const GROW_RIGHT = [
  "tw:[transform-origin:left] tw:motion-safe:[animation:aa-grow-right_1s_cubic-bezier(.2,.7,.2,1)_both]",
  "tw:[animation-delay:.5s]",
].join(" ");
export const PART_COLOURS = [
  "var(--accent)",
  "color-mix(in srgb, var(--accent) 45%, var(--paper-2))",
  "color-mix(in srgb, var(--accent) 22%, var(--paper-2))",
  "var(--line-2)",
];

export function partColour(index: number): string {
  return PART_COLOURS[Math.min(index, PART_COLOURS.length - 1)] ?? "var(--line-2)";
}

/** A headline number that counts up into place, written by `format`. */
export function Counted({ value, format }: { value: number; format: (value: number) => string }) {
  const shown = useCountUp(value);
  return <>{format(shown)}</>;
}

export function whole(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function Stat(props: { label: string; tone?: string; children: preact.ComponentChildren }) {
  const tone = props.tone ? ` aa-tone-${props.tone}` : "";
  return (
    <div class={`${STAT}${tone}`}>
      <dt>{props.label}</dt>
      {props.children}
    </div>
  );
}

/** A short wire between two rows of boxes, events moving along it: red and faster when what it joins clashes. */
export function Wire({ isBad }: { isBad: boolean }) {
  const colour = isBad ? "var(--bad)" : "var(--accent)";
  return (
    <svg class="aa-ov-wire tw:block tw:mx-auto" width="12" height={WIRE_HEIGHT} aria-hidden="true">
      <line x1="6" x2="6" y1="0" y2={WIRE_HEIGHT} stroke="var(--line-2)" stroke-width="1.5" />
      <line
        x1="6"
        x2="6"
        y1="0"
        y2={WIRE_HEIGHT}
        stroke={colour}
        stroke-width="2"
        stroke-linecap="round"
        stroke-dasharray="2 10"
        class={`aa-ov-flow ${isBad ? "aa-bad tw:motion-safe:[animation:aa-march_.7s_linear_14]" : "tw:motion-safe:[animation:aa-march_1.1s_linear_9]"}`}
      />
    </svg>
  );
}

interface FixPlace {
  /** Where a finding's call goes on this page ('#/...?tab=errors'), or null for a call that has no place here. */
  pageFor: (action: Action) => string | null;
  /** What a link to that place says ('Open Errors'). */
  labelFor: (action: Action) => string;
  /** The commands the page can run, for the calls that have no place here. */
  offered: Set<string>;
}

function PageLinks({ finding, place }: { finding: PageFinding; place: FixPlace }) {
  const onPage = finding.actions.filter((action) => place.pageFor(action));
  if (!onPage.length) return null;
  return (
    <div class="aa-ov-fix-links tw:flex tw:flex-wrap tw:gap-3.5 tw:text-[.86rem]">
      {onPage.map((action) => (
        <a
          key={action.call}
          class="tw:font-medium tw:inline-flex tw:items-center tw:gap-1"
          href={place.pageFor(action) ?? ""}
        >
          {place.labelFor(action)}
          <Icon of={ArrowRight} size={13} />
        </a>
      ))}
    </div>
  );
}

interface FixProps {
  finding: PageFinding;
  /** Every problem the page shows, this one among them, for the agent to look into. */
  issues: Issue[];
  rank: number;
  isFirst: boolean;
  startsOpen: boolean;
  place: FixPlace;
  step: number;
}

function Fix({ finding, issues, rank, isFirst, startsOpen, place, step }: FixProps) {
  const [isOpen, setOpen] = useState(startsOpen);
  const impact = findingImpact(finding);
  const [why, ...rest] = finding.points;
  const shownWhy = isFirst ? why : undefined;
  const more = isFirst ? rest : finding.points;
  const offPage = runnableCalls(finding, place.offered).filter((action) => !place.pageFor(action));
  return (
    <li
      class={`${FIX} ${isFirst ? "aa-first" : "aa-later"}${isOpen ? " aa-open" : ""} ${OV_ENTER}`}
      style={{ "--aa-step": step }}
    >
      <div class="tw:flex tw:items-start">
        <button type="button" class={FIX_FACE} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          <span class={RANK}>{rank}</span>
          <span class="aa-ov-fix-head tw:font-semibold tw:text-[.92rem] tw:leading-snug tw:[.aa-later_&]:font-medium">
            <Prose parts={finding.headline} shortCli />
          </span>
          {impact ? <span class={IMPACT}>{impact}</span> : null}
          {shownWhy ? (
            <span class="aa-ov-fix-why tw:col-start-2 tw:col-span-2 tw:text-muted tw:text-[.86rem] tw:leading-normal">
              <Prose parts={shownWhy} shortCli />
            </span>
          ) : null}
          <span class={CHEVRON}>
            <Icon of={ChevronDown} size={15} />
          </span>
        </button>
        <span class="tw:flex-none tw:pt-2 tw:pr-2.5 tw:empty:hidden">
          <InvestigateOne issues={issues} clicked={issues.findIndex((issue) => issue.text === finding.message) + 1} />
        </span>
      </div>
      <ExplainedAbove text={finding.message} />
      <div class={FIX_BODY}>
        <div class="tw:overflow-hidden">
          <div class={FIX_INNER}>
            {more.map((point, index) => (
              <p key={index} class="tw:text-muted">
                <Prose parts={point} shortCli />
              </p>
            ))}
            <Commands actions={cliCommands(finding)} />
            <PageLinks finding={finding} place={place} />
            <RunButtons actions={offPage} />
          </div>
        </div>
      </div>
    </li>
  );
}

interface FixListProps {
  findings: PageFinding[];
  issues: Issue[];
  start: number;
  isFirst: boolean;
  place: FixPlace;
}

function FixList(props: FixListProps) {
  return (
    <ol class="aa-ov-fixes tw:flex tw:flex-col tw:gap-2 tw:m-0 tw:mb-4.5 tw:p-0 tw:list-none">
      {props.findings.map((finding, index) => (
        <Fix
          key={finding.message}
          finding={finding}
          issues={props.issues}
          rank={props.start + index}
          isFirst={props.isFirst}
          startsOpen={props.isFirst && index === 0}
          place={props.place}
          step={3 + Math.min(props.start + index, 8)}
        />
      ))}
    </ol>
  );
}

/**
 * What to fix, numbered: warnings under "Fix first" (the first one open), notes under "When you have time", each
 * opening to why, its commands whole with Copy, where on the page it's shown and the calls the page can run; then
 * the checks that passed. `empty` is said when there's nothing to fix.
 */
export function Fixes(props: { findings: PageFinding[]; passing: string[]; empty: string } & FixPlace) {
  const { first, later } = fixGroups(props.findings);
  const issues = props.findings.map((finding) => ({ level: finding.level, text: finding.message }));
  const place = { pageFor: props.pageFor, labelFor: props.labelFor, offered: props.offered };
  return (
    <div class="aa-ov-todo tw:min-w-0">
      {first.length ? (
        <>
          <h2 class={GROUP}>Fix first</h2>
          <FixList findings={first} issues={issues} start={1} isFirst place={place} />
        </>
      ) : null}
      {later.length ? (
        <>
          <h2 class={GROUP}>When you have time</h2>
          <FixList findings={later} issues={issues} start={first.length + 1} isFirst={false} place={place} />
        </>
      ) : null}
      {!props.findings.length ? <p class={`${B_NOTE} aa-b-ok`}>{props.empty}</p> : null}
      {props.passing.length ? (
        <>
          <h2 class={GROUP}>Passing</h2>
          <ul class={`${PASSING} ${OV_ENTER}`} style={{ "--aa-step": 9 }}>
            {props.passing.map((check) => (
              <li key={check}>
                <Icon of={Check} size={13} />
                {check}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** One of the verdict's buttons: where it goes, and whether it's the one to press first. */
export interface VerdictLink {
  label: string;
  href: string;
  isPrimary: boolean;
}

/**
 * The verdict that opens an Overview: Nim with the weather of its tone (or the mood given), the sentence in bold, the
 * numbers behind it, what Nim can be asked about it, and one or two buttons for what to do next, the first filled. On a
 * page that can be investigated (investigate/Investigations), Investigate comes first, and what it finds goes under it.
 */
export function VerdictPanel({
  verdict,
  links,
  mood = moodOfTone(verdict.tone),
  findings,
  issues,
  asks = [],
}: {
  verdict: { headline: string; detail: string; tone: string };
  links: VerdictLink[];
  mood?: Mood | undefined;
  /** The page's findings: the first warning is what Nim says to do first. */
  findings?: PageFinding[] | undefined;
  /** What the agent can be asked to look into here: its findings when not given; a tab with neither has no button. */
  issues?: Issue[] | undefined;
  /** What else Nim can be asked here. */
  asks?: NimAsk[];
}) {
  const canInvestigate = useCanInvestigate() && (issues ?? findings) !== undefined;
  const toLookInto = issues ?? issuesOf(findings ?? [], verdict);
  const talk = useTalk([...asks, ...firstStep(findings)]);
  const shownMood = talk.mood ?? mood;
  const tone = verdict.tone ? ` aa-tone-${verdict.tone}` : "";
  return (
    <>
      <section class={`${VERDICT}${tone} ${OV_ENTER}`} role="status" aria-label="Verdict">
        <LiveNim key={shownMood} mood={shownMood} size={VERDICT_NIM} isTalking={talk.isTalking} />
        <div class="tw:min-w-0">
          <h2 class="aa-ov-verdict-head tw:m-0 tw:text-[1.08rem] tw:font-semibold tw:leading-snug">
            {verdict.headline}
          </h2>
          {verdict.detail ? (
            <p class="aa-ov-verdict-detail tw:mt-0.5 tw:mb-0 tw:text-muted tw:text-[.88rem]">{verdict.detail}</p>
          ) : null}
          <Questions talk={talk} />
        </div>
        <div class="tw:flex tw:flex-wrap tw:justify-end tw:gap-2">
          {canInvestigate ? <InvestigateAll issues={toLookInto} verdict={verdictText(verdict)} /> : null}
          {links.map((link) => (
            <a
              key={link.label}
              class={`${BUTTON}${link.isPrimary && !canInvestigate ? " aa-primary" : ""}`}
              href={link.href}
            >
              {link.label}
              {link.isPrimary ? <Icon of={ArrowRight} size={14} /> : null}
            </a>
          ))}
        </div>
        <Bubble talk={talk} />
      </section>
      <InvestigationSlot />
    </>
  );
}
