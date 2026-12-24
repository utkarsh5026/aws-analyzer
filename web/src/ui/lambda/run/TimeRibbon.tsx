/** Where a run's time went, as one bar cut at its log lines: each stretch as wide as it was long. */

import type { RunPage } from "../../../api/run";
import { partShare } from "../../../lib/runPage";
import { runTime } from "../../../lib/runs";
import { OV_PANEL, OV_PANEL_HEAD } from "../../look";

const MS = 1000;
const LEAST_LABELLED = 0.08;
const FILLS = [
  "color-mix(in srgb, var(--accent) 14%, var(--surface))",
  "color-mix(in srgb, var(--accent) 28%, var(--surface))",
];
const PART = "aa-run-part tw:min-w-0 tw:py-2 tw:px-2.5 tw:overflow-hidden tw:text-[.78rem]";

export function TimeRibbon({ page }: { page: RunPage }) {
  const parts = page.time_parts;
  if (parts.length < 2) return null;
  const longest = Math.max(...parts.map((part) => part.seconds));
  return (
    <section class={OV_PANEL} aria-label="Where the time went">
      <div class={OV_PANEL_HEAD}>
        <h2>Where the time went</h2>
        <span>{`${runTime(page.run.duration_ms)}, cut at its log lines`}</span>
      </div>
      <ol class="tw:flex tw:gap-0.5 tw:m-0 tw:p-0 tw:list-none tw:rounded-lg tw:overflow-hidden">
        {parts.map((part, index) => {
          const share = partShare(part.seconds, page.run.duration_ms);
          const says = part.after ? `after “${part.after}”` : "before its first line";
          const isLongest = part.seconds === longest;
          const fill = isLongest ? "color-mix(in srgb, var(--accent) 45%, var(--surface))" : FILLS[index % 2];
          return (
            <li
              key={part.start}
              class={PART}
              style={{ flex: `${Math.max(part.seconds, 0.001)} 1 0`, background: fill }}
              title={`${runTime(part.seconds * MS)} ${says}`}
            >
              {share >= LEAST_LABELLED ? (
                <>
                  <strong class="tw:block tw:text-[.95rem] tw:font-semibold">{runTime(part.seconds * MS)}</strong>
                  <span class="tw:block tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">{says}</span>
                </>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
