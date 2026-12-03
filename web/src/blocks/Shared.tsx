/**
 * The blocks every service's reports are made of, drawn as the page's own components: the title, the cards of the
 * numbers that matter, the verdict, notes, the findings panel, text and code, and the next steps, each a call that
 * runs with a click or copies.
 */

import { Play } from "lucide-preact";
import { useContext } from "preact/hooks";
import { Icon } from "../ui/Icon";
import { B_FOLD, B_H, B_NOTE, B_PRE, B_WRAP, LEVEL } from "../ui/look";
import { ActionsContext, CopyButton, isRunnable, Prose } from "./actions";
import type {
  CardsBlock,
  Finding,
  FindingsBlock,
  NextBlock,
  NextStep,
  NoteBlock,
  TextBlock,
  TitleBlock,
  VerdictBlock,
} from "./types";

const B_TITLE = [
  "aa-b-title tw:mt-3.5 tw:[&_h2]:flex tw:[&_h2]:items-center tw:[&_h2]:gap-2.5",
  "tw:[&:is(html_*):is(html_*)_h2]:m-0 tw:[&_h2]:text-[1.25rem] tw:[&_h2]:font-semibold",
  "tw:[&_h2]:[letter-spacing:-.01em] tw:[&_h2]:leading-[1.3]",
].join(" ");
const B_BADGE = [
  "aa-b-badge tw:py-0 tw:px-2 tw:border tw:border-line-2 tw:rounded-full tw:text-muted tw:text-[.7rem]",
  "tw:font-semibold tw:[letter-spacing:.05em] tw:leading-[1.8] tw:uppercase",
].join(" ");
const B_SUB = [
  "aa-b-sub tw:[&:is(html_*)]:mt-[3px] tw:[&:is(html_*)]:mx-0 tw:[&:is(html_*)]:mb-0 tw:text-muted",
  "tw:text-[.9rem]",
].join(" ");
const B_CARD = [
  "aa-b-card tw:[&:is(html_*)]:m-0 tw:py-[9px] tw:px-3 tw:border tw:border-line tw:rounded-[9px]",
  "tw:bg-paper tw:[&_dt]:text-muted tw:[&_dt]:text-[.74rem] tw:[&_dt]:font-semibold",
  "tw:[&_dt]:[letter-spacing:.05em] tw:[&_dt]:uppercase tw:[&:is(html_*):is(html_*)_dd]:mt-0.5",
  "tw:[&:is(html_*):is(html_*)_dd]:mx-0 tw:[&:is(html_*):is(html_*)_dd]:mb-0 tw:[&_dd]:text-[1.15rem]",
  "tw:[&_dd]:font-semibold tw:[&_dd]:leading-[1.35] tw:[&.aa-tone-warn]:border-warn",
  "tw:[&.aa-tone-warn_dd]:text-warn tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-bad_dd]:text-bad",
  "tw:[&.aa-tone-ok_dd]:text-ok",
].join(" ");
const B_VERDICT = [
  "aa-b-verdict tw:py-2.5 tw:px-3.5 tw:[border-top-width:1px] tw:[border-top-style:solid]",
  "tw:border-t-line-2 tw:[border-right-width:1px] tw:[border-right-style:solid] tw:border-r-line-2",
  "tw:[border-bottom-width:1px] tw:[border-bottom-style:solid] tw:border-b-line-2",
  "tw:[border-left-style:solid] tw:border-l-line-2 tw:[border-left-width:3px] tw:rounded-[9px]",
  "tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-warn]:border-warn tw:[&.aa-tone-ok]:border-ok",
  "tw:[&:is(html_*):is(html_*)_p]:m-0",
].join(" ");
const B_FINDING = [
  "aa-b-finding tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:gap-[4px_12px] tw:[align-items:start]",
  "tw:py-2.5 tw:px-3.5 tw:border-t tw:border-t-line tw:first:border-t-0 tw:[&:is(html_*)_p]:m-0",
].join(" ");
const B_POINTS = [
  "aa-b-points tw:[&:is(html_*)]:mt-[3px] tw:[&:is(html_*)]:mx-0 tw:[&:is(html_*)]:mb-0 tw:pl-4.5",
  "tw:text-muted tw:text-[.9rem] tw:leading-[1.55]",
].join(" ");
const B_FINDING_DETAIL = "aa-b-finding-detail tw:[&:is(html_*)]:mt-0.5 tw:text-muted tw:text-[.9rem] tw:leading-[1.55]";
const B_FINDINGS = [
  "aa-b-findings tw:[&:is(html_*)_>_ul]:m-0 tw:[&_>_ul]:p-0 tw:[&_>_ul]:list-none tw:[&_>_ul]:border",
  "tw:[&_>_ul]:border-line tw:[&:is(html_*)_>_ul]:rounded-[10px]",
].join(" ");
const STEP_RUN = [
  "aa-step-run tw:mr-2 tw:whitespace-nowrap tw:opacity-100 tw:py-0 tw:px-2 tw:border tw:border-line-2",
  "tw:rounded-[5px] tw:bg-surface tw:text-accent tw:text-[.75rem] tw:leading-[1.6] tw:cursor-pointer",
  "tw:hover:border-accent tw:[.aa-b-step-do_&]:mr-0",
].join(" ");
const B_NEXT = [
  "aa-b-next tw:[&_ol]:m-0 tw:[&_ol]:pl-5.5 tw:[&_li]:py-1 tw:[&_li]:px-0",
  "tw:[.aa-b-part_>_&:is(html_*):is(html_*)]:mt-4.5 tw:[.aa-b-part_>_&]:pt-3.5",
  "tw:[.aa-b-part_>_&]:border-t tw:[.aa-b-part_>_&]:border-t-line",
].join(" ");

const LEVEL_WORDS: Record<string, string> = { warn: "Warning", ok: "Good", info: "Note" };

function levelClass(level: string): string {
  return level === "warn" || level === "ok" ? level : "info";
}

/** The report's title, its service's badge before it and its line under it. */
export function Title({ block }: { block: TitleBlock }) {
  return (
    <header class={B_TITLE}>
      <h2>
        {block.badge ? <span class={B_BADGE}>{block.badge}</span> : null}
        {block.text}
      </h2>
      {block.sub_parts.length ? (
        <p class={B_SUB}>
          <Prose parts={block.sub_parts} />
        </p>
      ) : null}
    </header>
  );
}

/** The few numbers that matter, a card each, coloured only when a warning in the report is about it. */
export function Cards({ block }: { block: CardsBlock }) {
  return (
    <dl class="aa-b-cards tw:grid tw:grid-cols-[repeat(auto-fit,minmax(128px,1fr))] tw:gap-2.5 tw:mb-0">
      {block.items.map((card) => (
        <div key={card.label} class={card.tone ? `${B_CARD} aa-tone-${card.tone}` : B_CARD}>
          <dt>{card.label}</dt>
          <dd>{card.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The report's answer in one sentence, the numbers behind it under it. */
export function Verdict({ block }: { block: VerdictBlock }) {
  return (
    <div class={`${B_VERDICT} aa-tone-${block.tone || "bad"}`} role="status">
      <p class="aa-b-verdict-head tw:font-semibold tw:text-[1.02rem]">
        <Prose parts={block.headline_parts} />
      </p>
      {block.detail_parts.length ? (
        <p class="aa-b-verdict-detail tw:[&:is(html_*)]:mt-0.5 tw:text-muted tw:text-[.9rem]">
          <Prose parts={block.detail_parts} />
        </p>
      ) : null}
    </div>
  );
}

/** A sentence on its own, its lead in bold. */
export function Note({ block }: { block: NoteBlock }) {
  return (
    <p class={`${B_NOTE} aa-b-${levelClass(block.level)}`}>
      {block.lead.length ? (
        <strong class="aa-b-lead">
          <Prose parts={block.lead} />{" "}
        </strong>
      ) : null}
      <Prose parts={block.body} />
    </p>
  );
}

function FindingItem({ finding }: { finding: Finding }) {
  const level = levelClass(finding.level);
  return (
    <li class={`${B_FINDING} aa-b-${level}`}>
      <span class={`${LEVEL} aa-level-${level === "info" ? "info" : "warn"}`}>{LEVEL_WORDS[level]}</span>
      <div>
        {finding.headline.length ? (
          <p class="aa-b-finding-head tw:font-semibold tw:leading-[1.45]">
            <Prose parts={finding.headline} />
          </p>
        ) : null}
        {finding.points.length > 1 ? (
          <ul class={B_POINTS}>
            {finding.points.map((point, index) => (
              <li key={index}>
                <Prose parts={point} />
              </li>
            ))}
          </ul>
        ) : null}
        {finding.points.length === 1 && finding.points[0] ? (
          <p class={B_FINDING_DETAIL}>
            <Prose parts={finding.points[0]} />
          </p>
        ) : null}
      </div>
    </li>
  );
}

/** What the report's checks found, warnings first, each what's wrong over why it matters and what to do. */
export function Findings({ block }: { block: FindingsBlock }) {
  if (!block.items.length) {
    return block.empty ? <p class={`${B_NOTE} aa-b-ok`}>{block.empty}</p> : null;
  }
  return (
    <section class={B_FINDINGS} aria-label="Findings">
      <ul>
        {block.items.map((finding) => (
          <FindingItem key={finding.message} finding={finding} />
        ))}
      </ul>
    </section>
  );
}

/** Text shown as it is: a snippet to copy, or a secondary view folded under its title. */
export function Text({ block }: { block: TextBlock }) {
  const body = (
    <div class={B_PRE}>
      {block.code ? <CopyButton text={block.text} /> : null}
      <pre class={block.wrap ? B_WRAP : ""}>{block.text}</pre>
    </div>
  );
  if (block.collapsed) {
    return (
      <details class={B_FOLD}>
        <summary>{block.title || "Text"}</summary>
        {body}
      </details>
    );
  }
  return (
    <div class="aa-b-text">
      {block.title ? <h3 class={B_H}>{block.title}</h3> : null}
      {body}
    </div>
  );
}

function Step({ step }: { step: NextStep }) {
  const { offered, run } = useContext(ActionsContext);
  return (
    <li>
      <code class="aa-b-step-call tw:text-accent-deep tw:[overflow-wrap:anywhere]">{step.call}</code>
      <span class="aa-b-step-do tw:inline-flex tw:gap-1.5 tw:ml-2 tw:[vertical-align:1px]">
        {isRunnable(step.action, offered) ? (
          <button class={STEP_RUN} type="button" title={`Run ${step.call} here`} onClick={() => run(step.action)}>
            <Icon of={Play} />
            Run
          </button>
        ) : null}
        <CopyButton text={step.call} />
      </span>
      {step.why_parts.length ? (
        <span class="aa-b-step-why tw:block tw:text-muted tw:text-[.88rem]">
          <Prose parts={step.why_parts} />
        </span>
      ) : null}
    </li>
  );
}

/** The commands worth running next, with their arguments filled in from the report. */
export function Next({ block }: { block: NextBlock }) {
  if (!block.items.length) return null;
  return (
    <section class={B_NEXT}>
      <h3 class={B_H}>{block.title || "Next"}</h3>
      <ol>
        {block.items.map((step) => (
          <Step key={step.call} step={step} />
        ))}
      </ol>
    </section>
  );
}
