/**
 * What a run logged, whole, with its silences marked: a long stretch between two lines is where the time went, and the
 * log can't say on what, so the panel shows how long it was and how far the code got.
 */

import type { RunPage, RunSide } from "../../../api/run";
import { CopyButton } from "../../../blocks/actions";
import { linesText } from "../../../lib/logLines";
import { silences, silenceWords } from "../../../lib/runPage";
import { OV_PANEL, OV_PANEL_HEAD } from "../../look";
import { LOG_BOX, RunLines } from "../RunLog";

export function RunLogPanel({ page, side }: { page: RunPage; side: RunSide | null }) {
  const { run } = page;
  const notes = new Map(
    [...silences(run)].map(([place, gap]) => [place, silenceWords(gap, run.lines[place], side?.code.line ?? 0)]),
  );
  return (
    <section class={`${OV_PANEL} aa-run-log`} aria-label="What it logged">
      <div class={OV_PANEL_HEAD}>
        <h2>What it logged</h2>
        <span class="tw:flex tw:items-center tw:gap-2">
          {`${run.lines.length} lines`}
          <CopyButton text={linesText(run.lines)} label="Copy" />
        </span>
      </div>
      <div class={LOG_BOX}>
        <RunLines lines={run.lines} start={run.start} notes={notes} />
      </div>
    </section>
  );
}
