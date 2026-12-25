import { Check, CircleHelp, Minus, X } from "lucide-preact";
import type { Verdict } from "../api";
import { type Counts, countsLine, type Tone, VERDICT_ORDER, VERDICTS } from "../test";

const TONE_ICONS = { right: Check, part: Minus, wrong: X } satisfies Record<Tone, unknown>;

/** A verdict as it's stamped on an answer. */
export function Stamp({ verdict, isLarge = false }: { verdict: Verdict; isLarge?: boolean }) {
  const { label, tone, means } = VERDICTS[verdict];
  const Icon = verdict === "unsure" ? CircleHelp : TONE_ICONS[tone];
  return (
    <span class={`stamp tone-${tone}${isLarge ? " stamp-large" : ""}`} title={means}>
      <Icon size={isLarge ? 18 : 14} strokeWidth={2.75} aria-hidden="true" />
      {label}
    </span>
  );
}

/** A cell per question, coloured as answers are marked. */
export function VerdictCells({ counts, all }: { counts: Counts; all: number }) {
  const marked = VERDICT_ORDER.flatMap((verdict) => Array<Verdict>(counts[verdict] ?? 0).fill(verdict));
  const cells = [...marked, ...Array<null>(Math.max(0, all - marked.length)).fill(null)];
  return (
    <span class="cells" role="img" aria-label={countsLine(counts)}>
      {cells.map((verdict, place) => (
        <i key={place} class={verdict ? `tone-${VERDICTS[verdict].tone}` : ""} />
      ))}
    </span>
  );
}
