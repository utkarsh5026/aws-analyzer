/**
 * A pipeline's run as a graph, laid out by the server (sagemaker_env/analysis/pipelines.py): a box per step coloured
 * by how it went, wires between them (solid where the run got through, dashed where it never did), a condition's
 * branches labelled. A click, or Enter on a box reached with Tab, picks its step.
 */

import type { RunStory, StepBox } from "../../api/sagemaker";
import { spanWords } from "../../lib/thisMachine";

const MOST_SCALE = 1.25;
const NAME_CHARS = 23;
const NOTE_CHARS = 30;
const LOOKS: Record<string, { fill: string; stroke: string }> = {
  ok: { fill: "color-mix(in srgb, var(--ok) 9%, var(--surface))", stroke: "var(--ok)" },
  bad: { fill: "var(--bad-soft)", stroke: "var(--bad)" },
  warn: { fill: "var(--warn-soft)", stroke: "var(--warn)" },
  live: { fill: "var(--accent-soft)", stroke: "var(--accent)" },
};
const NEVER = { fill: "var(--paper)", stroke: "var(--line-2)" };

function clip(text: string, most: number): string {
  return text.length > most ? `${text.slice(0, most - 1)}…` : text;
}

function noteOf(step: StepBox): string {
  if (step.is_cached) return `${step.type} · reused`;
  if (step.seconds !== null) return `${step.type} · ${spanWords(step.seconds)}`;
  return `${step.type} · ${step.status.toLowerCase()}`;
}

function Step(props: { step: StepBox; run: RunStory; isOn: boolean; onPick: (name: string) => void }) {
  const { step, run, isOn, onPick } = props;
  const look = LOOKS[step.tone] ?? NEVER;
  const press = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onPick(step.name);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: an SVG group can't be a <button>
    <g
      role="button"
      tabindex={0}
      aria-pressed={isOn}
      aria-label={`${step.name}, ${step.status}`}
      class="aa-sm-step tw:cursor-pointer"
      onClick={() => onPick(step.name)}
      onKeyDown={press}
    >
      <rect
        x={step.x}
        y={step.y}
        width={run.box_width}
        height={run.box_height}
        rx="9"
        fill={look.fill}
        stroke={look.stroke}
        stroke-width={isOn ? 2.5 : 1.2}
      />
      <text x={step.x + 12} y={step.y + 20} font-size="12.5" font-weight="600" fill="var(--ink)">
        {clip(step.name, NAME_CHARS)}
      </text>
      <text x={step.x + 12} y={step.y + 36} font-size="10.5" fill="var(--muted)">
        {clip(noteOf(step), NOTE_CHARS)}
      </text>
    </g>
  );
}

function Wire({ from, to, label, run }: { from: StepBox; to: StepBox; label: string; run: RunStory }) {
  const half = run.box_width / 2;
  const [startX, startY] = [from.x + half, from.y + run.box_height];
  const [endX, endY] = [to.x + half, to.y];
  const bend = (endY - startY) / 2;
  const gotThrough = to.start !== null;
  return (
    <>
      <path
        d={`M${startX} ${startY}C${startX} ${startY + bend} ${endX} ${endY - bend} ${endX} ${endY}`}
        fill="none"
        stroke={gotThrough ? "var(--ok)" : "var(--line-2)"}
        stroke-width="1.8"
        stroke-dasharray={gotThrough ? undefined : "4 4"}
      />
      {label ? (
        <text
          x={endX + (endX < startX ? -8 : 8)}
          y={endY - 8}
          font-size="10.5"
          fill="var(--muted)"
          text-anchor={endX < startX ? "end" : "start"}
        >
          {label}
        </text>
      ) : null}
    </>
  );
}

export function RunGraph({ run, picked, onPick }: { run: RunStory; picked: string; onPick: (name: string) => void }) {
  const byName = new Map(run.steps.map((step) => [step.name, step]));
  if (!run.steps.length) return null;
  return (
    <div class="tw:overflow-auto tw:max-h-[640px]">
      <svg
        class="aa-sm-graph tw:block tw:mx-auto tw:w-full"
        viewBox={`0 0 ${run.width} ${run.height}`}
        style={{ maxWidth: `${run.width * MOST_SCALE}px`, minWidth: `${run.width * 0.7}px` }}
        aria-label={`The steps of ${run.name}`}
      >
        {run.edges.map((edge) => {
          const from = byName.get(edge.source);
          const to = byName.get(edge.target);
          return from && to ? (
            <Wire key={`${edge.source}>${edge.target}`} from={from} to={to} label={edge.label} run={run} />
          ) : null;
        })}
        {run.steps.map((step) => (
          <Step key={step.name} step={step} run={run} isOn={step.name === picked} onPick={onPick} />
        ))}
      </svg>
    </div>
  );
}
