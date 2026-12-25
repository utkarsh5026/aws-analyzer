/**
 * What a report's checks found. A report about one thing shows each finding as a callout: a tinted box with its
 * level's icon, what's wrong in bold over why it matters, what it costs pinned on the right, each AWS CLI command it
 * gives whole with a Copy button, and a button per command the page can run for it. An overview (a report about many
 * things) shows them as a list instead: a line each, warnings first, what it costs
 * on the right, opening in place to the same detail, with a switch to show only warnings or only notes.
 */

import { ChevronRight, Info, Play, TriangleAlert } from "lucide-preact";
import { createContext } from "preact";
import { useContext, useState } from "preact/hooks";
import { CodeText } from "../ui/Coloured";
import { Icon } from "../ui/Icon";
import { B_NOTE } from "../ui/look";
import { ActionsContext, CopyButton, Prose } from "./actions";
import {
  cliCommands,
  type FindingLevel,
  findingImpact,
  findingLevel,
  findingsLayout,
  levelCounts,
  plainText,
  runnableCalls,
  warningsFirst,
} from "./findingParts";
import type { Action, Finding, FindingsBlock } from "./types";

/** Whether the report being drawn is an overview, a report about many things, whose findings are a list. */
export const OverviewContext = createContext(false);

const LEVEL_WORDS: Record<FindingLevel, string> = { warn: "Warning", info: "Note" };
const FILTER_WORDS: Record<FindingLevel, string> = { warn: "Warnings", info: "Notes" };

type Filter = "all" | FindingLevel;

const B_CALLOUTS = "aa-b-findings aa-b-callouts tw:[&_>_ul]:m-0 tw:[&_>_ul]:p-0 tw:[&_>_ul]:list-none";
const B_CALLOUT = [
  "aa-b-finding aa-b-callout tw:flex tw:gap-3.5 tw:py-3.5 tw:pr-4 tw:pl-3.5 tw:border tw:rounded-xl",
  "tw:[&+&]:mt-2.5 tw:[&:is(html_*)_p]:m-0 tw:[&.aa-b-warn]:bg-warn-soft tw:[&.aa-b-warn]:border-warn-ring",
  "tw:[&.aa-b-info]:bg-surface tw:[&.aa-b-info]:border-line",
].join(" ");
const B_BADGE = [
  "aa-b-finding-badge tw:grid tw:place-items-center tw:flex-none tw:w-7 tw:h-7 tw:rounded-lg",
  "tw:[.aa-b-warn_&]:text-warn tw:[.aa-b-warn_&]:bg-surface tw:[.aa-b-warn_&]:shadow-[inset_0_0_0_1px_var(--warn-ring)]",
  "tw:[.aa-b-info_&]:text-muted tw:[.aa-b-info_&]:bg-paper-2",
].join(" ");
const B_HEAD_ROW = "aa-b-finding-top tw:flex tw:items-start tw:gap-2.5 tw:min-h-7";
const B_HEAD = [
  "aa-b-finding-head tw:flex-1 tw:min-w-0 tw:font-semibold tw:text-[.95rem] tw:leading-[1.45]",
  "tw:[letter-spacing:-.005em] tw:pt-[3px]",
].join(" ");
const B_IMPACT = [
  "aa-b-impact tw:flex-none tw:font-mono tw:text-[.76rem] tw:font-medium tw:leading-none tw:py-[5px] tw:px-2",
  "tw:rounded-md tw:whitespace-nowrap tw:[font-variant-numeric:tabular-nums] tw:mt-0.5",
  "tw:[.aa-b-warn_&]:text-warn tw:[.aa-b-warn_&]:bg-surface tw:[.aa-b-warn_&]:shadow-[inset_0_0_0_1px_var(--warn-ring)]",
  "tw:[.aa-b-info_&]:text-muted tw:[.aa-b-info_&]:bg-paper-2",
].join(" ");
const B_POINTS = [
  "aa-b-points tw:[&:is(html_*)]:mt-1 tw:[&:is(html_*)]:mx-0 tw:[&:is(html_*)]:mb-0 tw:pl-4.5",
  "tw:text-ink tw:opacity-[.86] tw:text-[.9rem] tw:leading-[1.55] tw:[&_li+li]:mt-0.5",
].join(" ");
const B_DETAIL =
  "aa-b-finding-detail tw:[&:is(html_*)]:mt-1 tw:text-ink tw:opacity-[.86] tw:text-[.9rem] tw:leading-[1.55]";
const B_COMMAND = [
  "aa-b-command tw:flex tw:items-center tw:gap-2 tw:mt-2.5 tw:min-w-0 tw:py-1 tw:pl-2.5 tw:pr-1 tw:border",
  "tw:border-line tw:rounded-lg tw:bg-[color-mix(in_srgb,var(--surface)_80%,transparent)]",
  "tw:[&_.aa-copy]:flex-none tw:[&_.aa-copy]:inline-flex tw:[&_.aa-copy]:items-center",
].join(" ");
const B_COMMAND_TEXT = [
  "aa-b-command-text tw:flex-1 tw:min-w-0 tw:overflow-x-auto tw:whitespace-nowrap tw:font-mono tw:text-[.78rem]",
  "tw:leading-[1.9] tw:text-ink tw:[scrollbar-width:thin]",
].join(" ");
const B_ACTIONS = "aa-b-finding-actions tw:flex tw:flex-wrap tw:gap-1.5 tw:mt-3";
const B_RUN = [
  "aa-b-run tw:inline-flex tw:items-center tw:gap-1.5 tw:h-7 tw:px-2.5 tw:border tw:rounded-[7px]",
  "tw:font-sans tw:text-[.8rem] tw:font-medium tw:leading-none tw:cursor-pointer tw:whitespace-nowrap",
  "tw:border-line-2 tw:bg-surface tw:text-accent-deep tw:shadow-[0_1px_1px_rgba(0,0,0,.04)]",
  "tw:hover:border-accent tw:hover:bg-accent-soft tw:active:translate-y-[.5px]",
  "tw:motion-safe:[transition:background-color_.12s_ease,border-color_.12s_ease,color_.12s_ease]",
].join(" ");
const B_LIST = "aa-b-findings aa-b-findings-list";
const B_TOOLS = "aa-b-findings-tools tw:flex tw:items-center tw:gap-3 tw:mb-2.5";
const B_FILTERS = "aa-b-filters tw:inline-flex tw:m-0 tw:p-[3px] tw:gap-0.5 tw:border-0 tw:rounded-[9px] tw:bg-paper-2";
const B_FILTER = [
  "aa-b-filter tw:inline-flex tw:items-center tw:gap-1.5 tw:py-1 tw:px-2.5 tw:border-0 tw:rounded-[7px]",
  "tw:bg-transparent tw:font-sans tw:text-[.8rem] tw:font-medium tw:text-muted tw:cursor-pointer",
  "tw:hover:text-ink tw:aria-pressed:bg-surface tw:aria-pressed:text-ink",
  "tw:aria-pressed:shadow-[0_1px_2px_rgba(0,0,0,.08)]",
].join(" ");
const B_COUNT = "aa-b-count tw:font-mono tw:text-[.72rem] tw:text-muted tw:[font-variant-numeric:tabular-nums]";
const B_SORTED = "aa-b-sorted tw:ml-auto tw:text-muted tw:text-[.8rem]";
const B_LINES = [
  "aa-b-lines tw:[&:is(html_*)]:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-xl tw:overflow-hidden",
  "tw:bg-surface",
].join(" ");
const B_LINE = "aa-b-finding aa-b-line tw:border-t tw:border-t-line tw:first:border-t-0 tw:[&:is(html_*)_p]:m-0";
const B_LINE_BUTTON = [
  "aa-b-line-face tw:grid tw:grid-cols-[14px_minmax(0,1fr)_auto_16px] tw:gap-3 tw:items-center tw:w-full",
  "tw:py-2.5 tw:px-4 tw:border-0 tw:bg-transparent tw:text-left tw:font-sans tw:text-[.92rem] tw:text-ink",
  "tw:cursor-pointer tw:hover:bg-paper tw:aria-expanded:bg-paper",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:-2px]",
].join(" ");
const B_DOT = [
  "aa-b-dot tw:w-[7px] tw:h-[7px] tw:rounded-full tw:justify-self-center",
  "tw:[.aa-b-warn_&]:bg-warn tw:[.aa-b-warn_&]:shadow-[0_0_0_3px_var(--warn-soft)]",
  "tw:[.aa-b-info_&]:bg-muted tw:[.aa-b-info_&]:opacity-70 tw:[&.aa-b-warn]:bg-warn tw:[&.aa-b-info]:bg-muted",
  "tw:[&.aa-b-info]:opacity-70",
].join(" ");
const B_LINE_TEXT = "aa-b-line-text tw:font-medium tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap";
const B_CHEVRON = [
  "aa-b-chevron tw:text-muted tw:[transition:transform_.18s_ease] tw:in-aria-expanded:rotate-90",
  "tw:motion-reduce:[transition:none]",
].join(" ");
const B_LINE_BODY = "aa-b-line-body tw:pt-0.5 tw:pr-4 tw:pb-4 tw:pl-[46px] tw:bg-paper";
const B_LEVEL_WORD = "aa-b-level-word tw:sr-only";

/** A button per command the page can run for the finding, its words the command's title. */
export function RunButtons({ actions }: { actions: Action[] }) {
  const { run, titles } = useContext(ActionsContext);
  if (!actions.length) return null;
  const commands = actions.map((action) => action.command ?? "");
  const isRepeated = (command: string) => commands.filter((each) => each === command).length > 1;
  return (
    <div class={B_ACTIONS}>
      {actions.map((action) => {
        const command = action.command ?? "";
        const title = titles?.get(command);
        const words = title && !isRepeated(command) ? title : action.call;
        return (
          <button
            key={action.call}
            type="button"
            class={B_RUN}
            title={`Run ${action.call} here`}
            onClick={() => run(action)}
          >
            <Icon of={Play} size={12} />
            {words}
          </button>
        );
      })}
    </div>
  );
}

/** Each AWS CLI command the finding gives, whole, to copy. */
export function Commands({ actions }: { actions: Action[] }) {
  return (
    <>
      {actions.map((action) => (
        <div key={action.call} class={B_COMMAND}>
          <code class={B_COMMAND_TEXT}>
            <CodeText text={action.call} />
          </code>
          <CopyButton text={action.call} />
        </div>
      ))}
    </>
  );
}

/** Why it matters and what to do: the finding's points, its commands whole, and what the page can run for it. */
function FindingDetail({ finding }: { finding: Finding }) {
  const { offered } = useContext(ActionsContext);
  const [onlyPoint] = finding.points;
  return (
    <>
      {finding.points.length > 1 ? (
        <ul class={B_POINTS}>
          {finding.points.map((point, index) => (
            <li key={index}>
              <Prose parts={point} shortCli />
            </li>
          ))}
        </ul>
      ) : null}
      {finding.points.length === 1 && onlyPoint ? (
        <p class={B_DETAIL}>
          <Prose parts={onlyPoint} shortCli />
        </p>
      ) : null}
      <Commands actions={cliCommands(finding)} />
      <RunButtons actions={runnableCalls(finding, offered)} />
    </>
  );
}

function LevelIcon({ level }: { level: FindingLevel }) {
  return (
    <span class={B_BADGE}>
      <Icon of={level === "warn" ? TriangleAlert : Info} size={16} alone />
    </span>
  );
}

function Callout({ finding }: { finding: Finding }) {
  const level = findingLevel(finding);
  const impact = findingImpact(finding);
  return (
    <li class={`${B_CALLOUT} aa-b-${level}`}>
      <LevelIcon level={level} />
      <div class="aa-b-finding-body tw:flex-1 tw:min-w-0">
        <div class={B_HEAD_ROW}>
          <p class={B_HEAD}>
            <span class={B_LEVEL_WORD}>{`${LEVEL_WORDS[level]}: `}</span>
            <Prose parts={finding.headline.length ? finding.headline : [{ text: finding.message }]} shortCli />
          </p>
          {impact ? <span class={B_IMPACT}>{impact}</span> : null}
        </div>
        <FindingDetail finding={finding} />
      </div>
    </li>
  );
}

function Callouts({ findings }: { findings: Finding[] }) {
  return (
    <section class={B_CALLOUTS} aria-label="Findings">
      <ul>
        {findings.map((finding) => (
          <Callout key={finding.message} finding={finding} />
        ))}
      </ul>
    </section>
  );
}

function Line({ finding, open, onToggle }: { finding: Finding; open: boolean; onToggle: () => void }) {
  const level = findingLevel(finding);
  const impact = findingImpact(finding);
  const headline = finding.headline.length ? plainText(finding.headline) : finding.message;
  return (
    <li class={`${B_LINE} aa-b-${level}`}>
      <button type="button" class={B_LINE_BUTTON} aria-expanded={open} onClick={onToggle}>
        <span class={B_DOT} />
        <span class={B_LINE_TEXT} title={headline}>
          <span class={B_LEVEL_WORD}>{`${LEVEL_WORDS[level]}: `}</span>
          {headline}
        </span>
        {impact ? <span class={B_IMPACT}>{impact}</span> : <span />}
        <span class={B_CHEVRON}>
          <Icon of={ChevronRight} size={15} alone />
        </span>
      </button>
      {open ? (
        <div class={B_LINE_BODY}>
          <FindingDetail finding={finding} />
        </div>
      ) : null}
    </li>
  );
}

function FilterSwitch({
  findings,
  filter,
  onPick,
}: {
  findings: Finding[];
  filter: Filter;
  onPick: (f: Filter) => void;
}) {
  const counts = levelCounts(findings);
  const options: [Filter, string, number][] = [
    ["all", "All", findings.length],
    ["warn", FILTER_WORDS.warn, counts.warn],
    ["info", FILTER_WORDS.info, counts.info],
  ];
  return (
    <fieldset class={B_FILTERS} aria-label="Show">
      {options.map(([value, words, count]) => (
        <button
          key={value}
          type="button"
          class={B_FILTER}
          aria-pressed={filter === value}
          onClick={() => onPick(value)}
        >
          {value === "all" ? null : <span class={`${B_DOT} aa-b-${value}`} />}
          {words}
          <span class={B_COUNT}>{count}</span>
        </button>
      ))}
    </fieldset>
  );
}

function FindingLines({ findings }: { findings: Finding[] }) {
  const ordered = warningsFirst(findings);
  const [filter, setFilter] = useState<Filter>("all");
  const [opened, setOpened] = useState<Set<string>>(() => new Set(ordered[0] ? [ordered[0].message] : []));
  const counts = levelCounts(findings);
  const hasBoth = counts.warn > 0 && counts.info > 0;
  const shown = ordered.filter((finding) => filter === "all" || findingLevel(finding) === filter);
  const toggle = (message: string) => {
    const next = new Set(opened);
    if (next.has(message)) next.delete(message);
    else next.add(message);
    setOpened(next);
  };
  return (
    <section class={B_LIST} aria-label="Findings">
      {hasBoth ? (
        <div class={B_TOOLS}>
          <FilterSwitch findings={findings} filter={filter} onPick={setFilter} />
          <span class={B_SORTED}>Warnings first</span>
        </div>
      ) : null}
      <ul class={B_LINES}>
        {shown.map((finding) => (
          <Line
            key={finding.message}
            finding={finding}
            open={opened.has(finding.message)}
            onToggle={() => toggle(finding.message)}
          />
        ))}
      </ul>
    </section>
  );
}

/** What the report's checks found: callouts, or a list of lines for an overview. */
export function Findings({ block }: { block: FindingsBlock }) {
  const isOverview = useContext(OverviewContext);
  if (!block.items.length) {
    return block.empty ? <p class={`${B_NOTE} aa-b-ok`}>{block.empty}</p> : null;
  }
  if (findingsLayout(isOverview) === "list") return <FindingLines findings={block.items} />;
  return <Callouts findings={warningsFirst(block.items)} />;
}
