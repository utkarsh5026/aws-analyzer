/**
 * The trip a run's event took, box by box: what most likely called it, the function, then the places its code goes in
 * the code's order, each with how far the run got there. Lambda records neither the caller nor the calls made, so the
 * panel says it's worked out from the code and the log, and a place that may have run says so.
 */

import type { RunPage, RunSide, RunStop } from "../../../api/run";
import { CODE_TAB, functionPage } from "../../../lib/pages";
import { isFailed, reachedWords } from "../../../lib/runPage";
import { runTime } from "../../../lib/runs";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../../look";
import { CENTER, NODE, NODE_KIND, NODE_NAME } from "../../overview/Parts";

const TRIP = "aa-run-trip tw:flex tw:flex-wrap tw:gap-y-3 tw:m-0 tw:p-0 tw:list-none tw:items-stretch";
const PLACE = "aa-run-place tw:flex tw:items-stretch tw:flex-[1_1_170px] tw:min-w-[150px] tw:max-w-[340px]";
const WIRE = [
  "aa-run-wire tw:self-center tw:flex-none tw:w-6 tw:h-0 tw:border-t-2 tw:border-line-2",
  "tw:[&.aa-tone-bad]:border-dashed tw:[&.aa-tone-bad]:border-bad",
].join(" ");
const BOX = "tw:flex-1 tw:gap-0.5";
const SAYS = "tw:text-[.76rem] tw:text-muted tw:[overflow-wrap:anywhere]";

function toneOf(stop: RunStop, failed: boolean): string {
  if (stop.state === "stopped") return "bad";
  return failed && stop.changes && stop.state === "ran" ? "warn" : "";
}

function StopBox({ page, stop }: { page: RunPage; stop: RunStop }) {
  const tone = toneOf(stop, isFailed(page.run));
  const isDim = stop.state === "not reached" || stop.state === "maybe";
  return (
    <li class={PLACE}>
      <span class={`${WIRE} aa-tone-${tone === "bad" ? "bad" : ""}`} aria-hidden="true" />
      <div class={`${NODE} ${BOX} aa-tone-${tone}${isDim ? " tw:border-dashed" : ""}`}>
        <span class={NODE_KIND}>{tone === "warn" ? "Ran, and wrote" : reachedWords(stop.state)}</span>
        <a
          class={NODE_NAME}
          href={functionPage(page.function, CODE_TAB, { file: stop.file, line: String(stop.line) })}
          title={stop.code}
        >
          {stop.name}
        </a>
        <span class={SAYS}>{`line ${stop.line} of ${stop.file}`}</span>
      </div>
    </li>
  );
}

function CallerBox({ side }: { side: RunSide }) {
  const { caller } = side;
  return (
    <li class={PLACE}>
      <div class={`${NODE} ${BOX}`}>
        <span class={NODE_KIND}>{caller.kind ? `Called by · ${caller.kind}` : "Called by"}</span>
        <strong class={NODE_NAME} title={caller.source}>
          {caller.source || caller.kind || "Not known"}
        </strong>
        <span class={SAYS}>{caller.basis}</span>
      </div>
    </li>
  );
}

function FunctionBox({ page }: { page: RunPage }) {
  const { run } = page;
  const ending: Record<string, string> = { failed: ", then failed", timeout: ", then was cut off" };
  return (
    <li class={PLACE}>
      <span class={WIRE} aria-hidden="true" />
      <div class={`${CENTER} ${BOX}`}>
        <span class={NODE_KIND}>Function</span>
        <strong class={NODE_NAME}>{page.function}</strong>
        <span class={SAYS}>{`${run.cold ? "cold start, " : ""}ran ${runTime(run.duration_ms)}${
          ending[run.status] ?? ""
        }`}</span>
      </div>
    </li>
  );
}

export function Trip({ page, side }: { page: RunPage; side: RunSide }) {
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="The trip this event took">
      <div class={OV_PANEL_HEAD}>
        <h2>The trip this event took</h2>
        <span>worked out from the code and the log</span>
      </div>
      <ol class={TRIP}>
        <CallerBox side={side} />
        <FunctionBox page={page} />
        {side.stops.map((stop) => (
          <StopBox key={`${stop.file}:${stop.line}:${stop.name}`} page={page} stop={stop} />
        ))}
      </ol>
      {side.next_step ? (
        <p class={`${QUIET} aa-run-next tw:mt-3 tw:mb-0`}>
          <strong class="tw:text-ink tw:font-semibold">What happens next </strong>
          {side.next_step}
        </p>
      ) : null}
    </section>
  );
}
