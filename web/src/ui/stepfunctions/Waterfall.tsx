/**
 * One execution's waterfall: a row per state it entered, in that order, each a bar on one time axis from its start
 * to its end, its tries green or red, a try that was retried amber, the back-off between them faint, a Map's
 * iterations drawn as one row with their count. Under the Overview's graph it's a picture; in the Executions tab a
 * row is a button that picks its step (`onPick`), the picked one marked.
 */

import type { PageMarks, PageStepRow } from "../../api/stepfunctions";
import { secondsWords } from "../../lib/machinePage";
import { routeFor } from "../../lib/route";
import { OV_PANEL, OV_PANEL_HEAD } from "../look";

const PERCENT = 100;
const AXIS_TICKS = 4;

const SEGMENT_COLOURS: Record<string, string> = {
  ok: "var(--ok)",
  failed: "var(--bad)",
  retry: "var(--warn)",
  wait: "repeating-linear-gradient(135deg, var(--line-2) 0 3px, transparent 3px 6px)",
  running: "var(--accent)",
  sdk: "color-mix(in oklab, var(--ok) 60%, var(--surface))",
  choice: "var(--muted)",
};

const ROW = [
  "aa-sfn-wf-row tw:grid tw:grid-cols-[minmax(120px,220px)_minmax(0,1fr)] tw:gap-3 tw:items-center",
  "tw:text-[.78rem] tw:w-full tw:py-[3px] tw:px-1.5 tw:rounded-md tw:border-0 tw:bg-transparent tw:text-left",
  "tw:text-ink tw:[font-family:inherit]",
].join(" ");
const PICKABLE = "tw:cursor-pointer tw:hover:bg-paper tw:[&.aa-on]:bg-accent-soft";

function Bar({ row, index }: { row: PageStepRow; index: number }) {
  return (
    <span class="tw:relative tw:h-3.5 tw:rounded tw:bg-paper-2">
      {row.segments.map((segment) => (
        <i
          key={`${segment.start}|${segment.kind}`}
          title={segment.label}
          class="aa-sfn-wf-seg tw:absolute tw:top-0 tw:bottom-0 tw:rounded-[3px] tw:origin-left tw:motion-safe:[animation:aa-grow-right_.5s_both]"
          style={{
            left: `${segment.start * PERCENT}%`,
            width: `max(2px, ${segment.width * PERCENT}%)`,
            background: SEGMENT_COLOURS[segment.kind] ?? "var(--muted)",
            animationDelay: `${Math.min(index, 30) * 18}ms`,
          }}
        />
      ))}
    </span>
  );
}

function Name({ row }: { row: PageStepRow }) {
  const about = [row.does, row.count > 1 ? `${row.count} runs, ${row.failed} failed` : ""].filter(Boolean).join(" · ");
  return (
    <span
      class={`tw:font-mono tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap ${row.failed ? "tw:text-bad" : ""}`}
      style={{ paddingLeft: `${row.depth * 14}px` }}
      title={about}
    >
      {row.name}
      {row.count > 1 ? <small class="tw:text-muted">{` ×${row.count}`}</small> : null}
    </span>
  );
}

function Axis({ seconds }: { seconds: number }) {
  const ticks = Array.from({ length: AXIS_TICKS + 1 }, (_, index) => index / AXIS_TICKS);
  return (
    <div class="tw:grid tw:grid-cols-[minmax(120px,220px)_minmax(0,1fr)] tw:gap-3 tw:px-1.5 tw:mt-1">
      <span />
      <span class="tw:relative tw:h-4 tw:whitespace-nowrap tw:text-[10.5px] tw:text-muted tw:[font-variant-numeric:tabular-nums]">
        {ticks.map((share) => (
          <span
            key={share}
            class="tw:absolute tw:top-0"
            style={{
              left: `${share * PERCENT}%`,
              transform: share === 1 ? "translateX(-100%)" : share ? "translateX(-50%)" : "",
            }}
          >
            {share ? `+${secondsWords(share * seconds)}` : "start"}
          </span>
        ))}
      </span>
    </div>
  );
}

/** The rows alone, each a button when `onPick` is given. */
export function WaterfallRows(props: { marks: PageMarks; picked?: string; onPick?: (name: string) => void }) {
  const { marks, picked, onPick } = props;
  return (
    <>
      <ol class="aa-sfn-wf tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-px">
        {marks.steps.map((row, index) => (
          <li key={`${row.name}|${row.depth}`}>
            {onPick ? (
              <button
                type="button"
                class={`${ROW} ${PICKABLE}${row.name === picked ? " aa-on" : ""}`}
                aria-pressed={row.name === picked}
                onClick={() => onPick(row.name)}
              >
                <Name row={row} />
                <Bar row={row} index={index} />
              </button>
            ) : (
              <div class={ROW}>
                <Name row={row} />
                <Bar row={row} index={index} />
              </div>
            )}
          </li>
        ))}
      </ol>
      <Axis seconds={marks.seconds} />
    </>
  );
}

/** The waterfall in its own panel, as the Overview shows it under the graph for one execution. */
export function Waterfall({ marks }: { marks: PageMarks }) {
  if (!marks.steps.length) return null;
  return (
    <section class={`${OV_PANEL} aa-sfn-waterfall`} aria-label="Where its time went">
      <div class={OV_PANEL_HEAD}>
        <h2>{`Where ${marks.execution?.name ?? "its"} time went`}</h2>
        <span>{secondsWords(marks.seconds)}</span>
      </div>
      <WaterfallRows marks={marks} />
      {marks.failed_step?.function ? (
        <p class="tw:mt-2 tw:mb-0 tw:text-[.8rem]">
          {"It stopped in "}
          <a
            href={routeFor("lambda_functions", "logs", {
              name: marks.failed_step.function,
              request_id: marks.failed_step.request_id,
              run: "1",
            })}
          >
            {`${marks.failed_step.function}'s run`}
          </a>
          {`: ${marks.failed_step.error}`}
        </p>
      ) : null}
    </section>
  );
}
