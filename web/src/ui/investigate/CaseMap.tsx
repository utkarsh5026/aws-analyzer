/**
 * An investigation's chain as a map: a card per step in columns from what started it to what the user sees, wires
 * between them (the connection maps' Canvas, so pointing at a step lights its path), the cause marked, and a step no
 * check shows dashed and said to be a guess. Each card's numbers open the checks it rests on.
 */

import {
  Activity,
  Box,
  CircleAlert,
  CircleDollarSign,
  Code,
  Database,
  GitCompare,
  KeyRound,
  type LucideIcon,
  SlidersHorizontal,
  TriangleAlert,
  Waypoints,
} from "lucide-preact";
import { useContext } from "preact/hooks";
import type { AgentCase, CaseStep } from "../../api/agent";
import { MarkContext, Markdown } from "../../blocks/Markdown";
import { caseColumns, caseWires } from "../../lib/caseMap";
import { type Bound, Canvas } from "../connections/Canvas";
import { Icon } from "../Icon";

const CARD = [
  "aa-iv-step tw:relative tw:z-2 tw:py-2.5 tw:px-3 tw:border tw:border-line-2 tw:rounded-[10px] tw:bg-surface",
  "tw:min-w-0 tw:text-[.84rem] tw:motion-safe:[transition:opacity_.18s,border-color_.18s]",
  "tw:motion-safe:[animation:aa-rise_.4s_cubic-bezier(.2,.7,.2,1)_both]",
  "tw:[&.aa-cause]:border-bad tw:[&.aa-cause]:bg-bad-soft tw:[&.aa-guess]:border-dashed tw:[&.aa-guess]:bg-paper",
].join(" ");
const KIND = [
  "aa-iv-kind tw:flex tw:items-center tw:gap-1.5 tw:m-0 tw:text-[.74rem] tw:text-muted",
  "tw:[.aa-cause_&]:text-bad tw:[.aa-cause_&]:font-semibold",
].join(" ");
const DETAIL = "aa-iv-detail tw:mt-1 tw:text-muted tw:[&_p]:m-0 tw:[&_.aa-md]:text-[.82rem] tw:leading-[1.45]";

const KINDS: Record<string, { label: string; icon: LucideIcon }> = {
  change: { label: "A change", icon: GitCompare },
  code: { label: "In the code", icon: Code },
  setting: { label: "A setting", icon: SlidersHorizontal },
  permission: { label: "A permission", icon: KeyRound },
  error: { label: "An error", icon: TriangleAlert },
  data: { label: "The data", icon: Database },
  traffic: { label: "How it runs", icon: Activity },
  resource: { label: "Another resource", icon: Box },
  cost: { label: "Cost", icon: CircleDollarSign },
  impact: { label: "What it does", icon: CircleAlert },
};
const ANY_KIND = { label: "A step", icon: Waypoints };

function wordsFor(step: CaseStep, label: string): string {
  const said = step.role === "cause" ? `Cause: ${label.toLowerCase()}` : label;
  return step.is_guess ? `${said}, a guess` : said;
}

function StepCard({ step, bound, dimmed }: { step: CaseStep; bound: Bound; dimmed: string }) {
  const cite = useContext(MarkContext);
  const kind = KINDS[step.kind] ?? ANY_KIND;
  const looks = [CARD, step.role === "cause" ? "aa-cause" : "", step.is_guess ? "aa-guess" : "", dimmed];
  return (
    <article
      class={looks.join(" ")}
      data-key={bound["data-key"]}
      onMouseEnter={bound.onMouseEnter}
      onMouseLeave={bound.onMouseLeave}
    >
      <p class={KIND} title={step.is_guess ? "It fits, but no check shows it" : undefined}>
        <Icon of={kind.icon} size={13} />
        {wordsFor(step, kind.label)}
      </p>
      <h4 class="tw:m-0 tw:mt-0.5 tw:text-[.9rem] tw:font-semibold tw:leading-snug tw:[overflow-wrap:anywhere]">
        {step.title}
        {cite && step.evidence.length ? cite(step.evidence.join(",")) : null}
      </h4>
      {step.when ? <p class="tw:m-0 tw:text-[.78rem] tw:text-muted">{step.when}</p> : null}
      {step.detail.length ? (
        <div class={DETAIL}>
          <Markdown nodes={step.detail} />
        </div>
      ) : null}
    </article>
  );
}

export function CaseMap({ found }: { found: AgentCase }) {
  const columns = caseColumns(found);
  if (!columns.length) return null;
  const drawn = JSON.stringify([found.steps, found.links]);
  return (
    <Canvas
      label="How it happened"
      wires={caseWires(found)}
      columns={`repeat(${columns.length}, minmax(0, 1fr))`}
      picked=""
      onPick={() => undefined}
      drawn={drawn}
    >
      {({ bind, dimmed }) =>
        columns.map((steps, index) => (
          <div key={index} class="tw:flex tw:flex-col tw:gap-3.5 tw:my-auto tw:min-w-0">
            {steps.map((step) => (
              <StepCard key={step.id} step={step} bound={bind(step.id)} dimmed={dimmed(step.id)} />
            ))}
          </div>
        ))
      }
    </Canvas>
  );
}
