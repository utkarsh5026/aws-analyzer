/**
 * The blocks every service's reports are made of, drawn as the page's own components: the title, the cards of the
 * numbers that matter, the verdict, notes, the findings panel, text and code, and the next steps, each a call that
 * runs with a click or copies.
 */

import { Play } from "lucide-preact";
import { useContext } from "preact/hooks";
import { Icon } from "../ui/Icon";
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

const LEVEL_WORDS: Record<string, string> = { warn: "Warning", ok: "Good", info: "Note" };

function levelClass(level: string): string {
  return level === "warn" || level === "ok" ? level : "info";
}

/** The report's title, its service's badge before it and its line under it. */
export function Title({ block }: { block: TitleBlock }) {
  return (
    <header class="aa-b-title">
      <h2>
        {block.badge ? <span class="aa-b-badge">{block.badge}</span> : null}
        {block.text}
      </h2>
      {block.sub_parts.length ? (
        <p class="aa-b-sub">
          <Prose parts={block.sub_parts} />
        </p>
      ) : null}
    </header>
  );
}

/** The few numbers that matter, a card each, coloured only when a warning in the report is about it. */
export function Cards({ block }: { block: CardsBlock }) {
  return (
    <dl class="aa-b-cards">
      {block.items.map((card) => (
        <div key={card.label} class={card.tone ? `aa-b-card aa-tone-${card.tone}` : "aa-b-card"}>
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
    <div class={`aa-b-verdict aa-tone-${block.tone || "bad"}`} role="status">
      <p class="aa-b-verdict-head">
        <Prose parts={block.headline_parts} />
      </p>
      {block.detail_parts.length ? (
        <p class="aa-b-verdict-detail">
          <Prose parts={block.detail_parts} />
        </p>
      ) : null}
    </div>
  );
}

/** A sentence on its own, its lead in bold. */
export function Note({ block }: { block: NoteBlock }) {
  return (
    <p class={`aa-b-note aa-b-${levelClass(block.level)}`}>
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
    <li class={`aa-b-finding aa-b-${level}`}>
      <span class={`aa-level aa-level-${level === "info" ? "info" : "warn"}`}>{LEVEL_WORDS[level]}</span>
      <div>
        {finding.headline.length ? (
          <p class="aa-b-finding-head">
            <Prose parts={finding.headline} />
          </p>
        ) : null}
        {finding.points.length > 1 ? (
          <ul class="aa-b-points">
            {finding.points.map((point, index) => (
              <li key={index}>
                <Prose parts={point} />
              </li>
            ))}
          </ul>
        ) : null}
        {finding.points.length === 1 && finding.points[0] ? (
          <p class="aa-b-finding-detail">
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
    return block.empty ? <p class="aa-b-note aa-b-ok">{block.empty}</p> : null;
  }
  return (
    <section class="aa-b-findings" aria-label="Findings">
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
    <div class="aa-b-pre">
      {block.code ? <CopyButton text={block.text} /> : null}
      <pre class={block.wrap ? "aa-b-wrap" : ""}>{block.text}</pre>
    </div>
  );
  if (block.collapsed) {
    return (
      <details class="aa-b-fold">
        <summary>{block.title || "Text"}</summary>
        {body}
      </details>
    );
  }
  return (
    <div class="aa-b-text">
      {block.title ? <h3 class="aa-b-h">{block.title}</h3> : null}
      {body}
    </div>
  );
}

function Step({ step }: { step: NextStep }) {
  const { offered, run } = useContext(ActionsContext);
  return (
    <li>
      <code class="aa-b-step-call">{step.call}</code>
      <span class="aa-b-step-do">
        {isRunnable(step.action, offered) ? (
          <button class="aa-step-run" type="button" title={`Run ${step.call} here`} onClick={() => run(step.action)}>
            <Icon of={Play} />
            Run
          </button>
        ) : null}
        <CopyButton text={step.call} />
      </span>
      {step.why_parts.length ? (
        <span class="aa-b-step-why">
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
    <section class="aa-b-next">
      <h3 class="aa-b-h">{block.title || "Next"}</h3>
      <ol>
        {block.items.map((step) => (
          <Step key={step.call} step={step} />
        ))}
      </ol>
    </section>
  );
}
