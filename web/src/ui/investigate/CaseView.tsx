/**
 * What an investigation found, as a page's panel and the Agent page both draw it: how it stands and what's behind it in
 * a sentence, the chain as a map, then what to do in order (a command to copy, or the lines to change) beside what it
 * doesn't explain and what it ruled out. The numbers after a sentence open the checks it rests on, through the
 * MarkContext around it.
 */

import { Check, CircleHelp } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useContext, useRef } from "preact/hooks";
import type { AgentCase, CaseFix, CaseNote } from "../../api/agent";
import { CopyButton } from "../../blocks/actions";
import { MarkContext, Markdown } from "../../blocks/Markdown";
import { changedLines } from "../../lib/caseMap";
import { type Standing, standingMood, standingOf, standingWords } from "../../lib/investigate";
import { CodeCard } from "../CodeCard";
import { Icon } from "../Icon";
import { PILL } from "../look";
import { LiveNim } from "../nim/LiveNim";
import { CaseMap } from "./CaseMap";

const NIM_SIZE = 60;
const HEAD = "aa-iv-head tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:gap-4 tw:items-center";
const TITLE = [
  "aa-iv-title tw:m-0 tw:mt-1 tw:text-[1.2rem] tw:font-semibold tw:leading-[1.3] tw:[letter-spacing:-.01em]",
  "tw:[text-wrap:balance]",
].join(" ");
const PILL_TONES: Record<Standing, string> = {
  looking: "",
  found: "aa-tone-bad",
  likely: "aa-tone-warn",
  not_found: "aa-tone-warn",
  harmless: "aa-tone-ok",
  stopped: "aa-tone-warn",
};
const COLUMNS = "aa-iv-columns tw:grid tw:grid-cols-[minmax(0,1fr)_330px] tw:gap-8";
const HEADING = "tw:m-0 tw:mb-2.5 tw:text-[.92rem] tw:font-semibold";
const NUMBER = [
  "tw:grid tw:place-items-center tw:w-[22px] tw:h-[22px] tw:rounded-full tw:bg-accent-soft tw:text-accent-deep",
  "tw:[font:600_.74rem_var(--mono)]",
].join(" ");
const WHY = "tw:mt-0.5 tw:text-muted tw:max-w-[76ch] tw:[&_p]:m-0 tw:[&_.aa-md]:text-[.88rem]";
const DIFF = [
  "aa-iv-diff tw:relative tw:mt-2 tw:border tw:border-line-2 tw:rounded-lg tw:bg-paper tw:overflow-hidden",
  "tw:[&_pre]:m-0 tw:[&_pre]:py-2 tw:[&_pre]:overflow-auto tw:[&_pre]:[font:.78rem/1.65_var(--code)]",
].join(" ");
const DIFF_HEAD = [
  "tw:flex tw:items-center tw:justify-between tw:gap-2 tw:py-1 tw:pr-1.5 tw:pl-3 tw:border-b tw:border-b-line",
  "tw:bg-paper-2 tw:text-muted tw:[font:.74rem_var(--mono)]",
].join(" ");
const DIFF_LINE = [
  "tw:block tw:px-3 tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere] tw:[&.aa-gone]:bg-bad-soft",
  "tw:[&.aa-new]:[background:color-mix(in_srgb,var(--ok)_13%,transparent)]",
].join(" ");
const NOTES = [
  "tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-2 tw:[&_li]:grid tw:[&_li]:grid-cols-[16px_minmax(0,1fr)]",
  "tw:[&_li]:gap-2 tw:[&_svg]:mt-[3px] tw:[&_svg]:text-muted tw:[&_p]:m-0 tw:[&_.aa-md]:text-[.86rem]",
].join(" ");
const DOUBT = "aa-iv-doubts tw:m-0 tw:py-2 tw:px-3 tw:rounded-lg tw:bg-warn-soft tw:text-[.86rem]";

function Refs({ of: refs }: { of: number[] }) {
  const cite = useContext(MarkContext);
  return cite && refs.length ? <span>{cite(refs.join(","))}</span> : null;
}

/** The lines to change in a file: what goes in red, what comes in green, and the new lines to copy. */
function Change({ fix }: { fix: CaseFix }) {
  return (
    <div class={DIFF}>
      <div class={DIFF_HEAD}>
        <span>{fix.file || "The code"}</span>
        {fix.after ? <CopyButton text={fix.after} /> : null}
      </div>
      <pre>
        {changedLines(fix.before, fix.after).map((line, index) => (
          <span key={index} class={`${DIFF_LINE} ${line.sign === "-" ? "aa-gone" : "aa-new"}`}>
            {`${line.sign} ${line.text}`}
          </span>
        ))}
      </pre>
    </div>
  );
}

function Fixes({ fixes }: { fixes: CaseFix[] }) {
  if (!fixes.length) return null;
  return (
    <section class="aa-iv-fixes tw:min-w-0">
      <h3 class={HEADING}>{fixes.length > 1 ? "Do this, in order" : "Do this"}</h3>
      <ol class="tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-4.5">
        {fixes.map((fix, index) => (
          <li key={fix.title} class="tw:grid tw:grid-cols-[24px_minmax(0,1fr)] tw:gap-2.5">
            <span class={NUMBER}>{index + 1}</span>
            <div class="tw:min-w-0">
              <p class="tw:m-0 tw:font-semibold tw:text-[.94rem] tw:leading-snug">
                {fix.title}
                <Refs of={fix.evidence} />
              </p>
              {fix.why.length ? (
                <div class={WHY}>
                  <Markdown nodes={fix.why} />
                </div>
              ) : null}
              {fix.command ? (
                <div class="tw:mt-2">
                  <CodeCard code={fix.command} />
                </div>
              ) : null}
              {fix.before || fix.after ? <Change fix={fix} /> : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Notes({ title, notes, icon }: { title: string; notes: CaseNote[]; icon: typeof Check }) {
  if (!notes.length) return null;
  return (
    <section>
      <h3 class={HEADING}>{title}</h3>
      <ul class={NOTES}>
        {notes.map((note, index) => (
          <li key={index}>
            <Icon of={icon} size={14} />
            <span class="tw:flex tw:items-baseline tw:gap-1">
              <Markdown nodes={note.text} />
              <Refs of={note.evidence} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What to do, beside what it leaves open and what it isn't; one column when there's only one of the two. */
function Findings({ found }: { found: AgentCase }) {
  const hasNotes = found.unexplained.length > 0 || found.ruled_out.length > 0;
  if (!(found.fixes.length || hasNotes)) return null;
  return (
    <div class={found.fixes.length && hasNotes ? COLUMNS : ""}>
      <Fixes fixes={found.fixes} />
      {hasNotes ? (
        <div class="aa-iv-notes tw:flex tw:flex-col tw:gap-5 tw:min-w-0">
          <Notes title="Not explained by this" notes={found.unexplained} icon={CircleHelp} />
          <Notes
            title={found.status === "harmless" ? "What it checked" : "Checked, and it isn't"}
            notes={found.ruled_out}
            icon={Check}
          />
        </div>
      ) : null}
    </div>
  );
}

/** `isLive` while the agent works on it; `actions` go on the right of its head. */
export function CaseView(props: { found: AgentCase; isLive: boolean; actions?: ComponentChildren }) {
  const { found, isLive } = props;
  const standing = standingOf(found, isLive);
  const sawTheWork = useRef(false);
  if (isLive) sawTheWork.current = true;
  return (
    <div class="aa-iv-case tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <header class={HEAD}>
        <LiveNim key={standing} mood={standingMood(standing)} size={NIM_SIZE} isTold={!sawTheWork.current} />
        <div class="tw:min-w-0">
          <span class={`aa-iv-standing ${PILL} ${PILL_TONES[standing]}`}>{standingWords(standing)}</span>
          <h2 class={TITLE}>{found.headline}</h2>
          {found.detail ? (
            <p class="tw:mt-1 tw:mb-0 tw:text-muted tw:text-[.9rem] tw:max-w-[88ch]">{found.detail}</p>
          ) : null}
        </div>
        {props.actions}
      </header>
      <CaseMap found={found} />
      {found.doubts.length ? (
        <p class={DOUBT}>{`Check these before you act on them: no check returned ${found.doubts.join(", ")}.`}</p>
      ) : null}
      <Findings found={found} />
    </div>
  );
}
