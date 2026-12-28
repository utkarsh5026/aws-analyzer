/**
 * The blocks every service's reports are made of, drawn as the page's own components: the title, the cards of the
 * numbers that matter, the verdict, notes, the findings panel, text and code, and the next steps, each a call that
 * runs with a click or copies.
 */

import { Play } from "lucide-preact";
import { useContext } from "preact/hooks";
import { readDenied } from "../lib/denied";
import { AccessNeeded } from "../ui/AccessNeeded";
import { CodeText } from "../ui/Coloured";
import { Icon } from "../ui/Icon";
import { B_FOLD, B_H, B_NOTE, B_PRE, B_WRAP } from "../ui/look";
import { ActionsContext, CopyButton, isRunnable, Prose } from "./actions";
import { CardValue } from "./arriving";
import type { CardsBlock, NextBlock, NextStep, NoteBlock, TextBlock, TitleBlock, VerdictBlock } from "./types";

const B_TITLE = [
  "aa-b-title tw:mt-3.5 tw:[&_h2]:flex tw:[&_h2]:items-center tw:[&_h2]:gap-2.5",
  "tw:[&:is(html_*):is(html_*)_h2]:m-0 tw:[&_h2]:text-[1.25rem] tw:[&_h2]:font-semibold",
  "tw:[&_h2]:[letter-spacing:-.01em] tw:[&_h2]:leading-[1.3]",
].join(" ");
const B_SUB = [
  "aa-b-sub tw:[&:is(html_*)]:mt-[3px] tw:[&:is(html_*)]:mx-0 tw:[&:is(html_*)]:mb-0 tw:text-muted",
  "tw:text-[.9rem]",
].join(" ");
const B_CARD = [
  "aa-b-card tw:[&:is(html_*)]:m-0 tw:flex tw:items-baseline tw:justify-between tw:gap-4 tw:py-[9px] tw:border-b tw:border-b-line",
  "tw:[&_dt]:text-muted tw:[&_dt]:text-[.88rem]",
  "tw:[&:is(html_*):is(html_*)_dd]:m-0 tw:[&_dd]:text-[.95rem] tw:[&_dd]:text-right",
  "tw:[&_dd]:font-semibold tw:[&_dd]:leading-[1.35]",
  "tw:[&.aa-tone-warn_dd]:text-warn tw:[&.aa-tone-bad_dd]:text-bad",
  "tw:[&.aa-tone-ok_dd]:text-ok",
].join(" ");
const B_VERDICT = [
  "aa-b-verdict tw:py-1 tw:[&.aa-tone-bad_.aa-b-verdict-head]:text-bad tw:[&.aa-tone-warn_.aa-b-verdict-head]:text-warn",
  "tw:[&:is(html_*):is(html_*)_p]:m-0",
].join(" ");
const STEP_RUN = [
  "aa-step-run tw:mr-2 tw:whitespace-nowrap tw:opacity-100 tw:py-0 tw:px-2 tw:border tw:border-line-2",
  "tw:rounded-sm tw:bg-surface tw:text-accent tw:text-[.75rem] tw:leading-[1.6] tw:cursor-pointer",
  "tw:hover:border-accent tw:[.aa-b-step-do_&]:mr-0",
].join(" ");
const B_NEXT = [
  "aa-b-next tw:[&_ol]:m-0 tw:[&_ol]:pl-5.5 tw:[&_li]:py-1 tw:[&_li]:px-0",
  "tw:[.aa-b-part_>_&:is(html_*):is(html_*)]:mt-4.5 tw:[.aa-b-part_>_&]:pt-3.5",
  "tw:[.aa-b-part_>_&]:border-t tw:[.aa-b-part_>_&]:border-t-line",
].join(" ");

function levelClass(level: string): string {
  return level === "warn" || level === "ok" ? level : "info";
}

/** The report's title, its service's badge before it and its line under it. */
export function Title({ block }: { block: TitleBlock }) {
  return (
    <header class={B_TITLE}>
      <h2>{block.text}</h2>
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
    <dl class="aa-b-cards tw:grid tw:grid-cols-[repeat(auto-fill,minmax(min(100%,250px),1fr))] tw:gap-x-11 tw:border-t tw:border-t-line-2 tw:mb-0">
      {block.items.map((card) => (
        <div key={card.label} class={card.tone ? `${B_CARD} aa-tone-${card.tone}` : B_CARD}>
          <dt>{card.label}</dt>
          <dd>
            <CardValue text={card.value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The report's answer in one sentence, the numbers behind it under it. */
export function Verdict({ block }: { block: VerdictBlock }) {
  return (
    <div class={`${B_VERDICT} aa-tone-${block.tone || "bad"}`} role="status">
      <p class="aa-b-verdict-head tw:font-semibold tw:text-[1.2rem] tw:leading-snug tw:[letter-spacing:-.012em]">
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

const REFUSED_BY_AWS = "is not authorized to perform";

/** A sentence on its own, its lead in bold; a command AWS refused shows the permission it needs instead. */
export function Note({ block }: { block: NoteBlock }) {
  const denied = block.text.includes(REFUSED_BY_AWS) ? readDenied(block.text) : null;
  if (denied) return <AccessNeeded denied={denied} words={block.text} isSmall />;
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

export { Findings } from "./Findings";

/** Text shown as it is: a snippet to copy, or a secondary view folded under its title. */
export function Text({ block }: { block: TextBlock }) {
  const body = (
    <div class={B_PRE}>
      {block.code ? <CopyButton text={block.text} /> : null}
      <pre class={block.wrap ? B_WRAP : ""}>{block.code ? <CodeText text={block.text} /> : block.text}</pre>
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
