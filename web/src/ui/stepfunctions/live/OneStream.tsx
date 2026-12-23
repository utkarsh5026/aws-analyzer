/** The logs as one stream: every line in time order, the lanes going at that moment drawn as rails beside it. */

import { computed } from "@preact/signals";
import { memo } from "preact/compat";
import { useMemo } from "preact/hooks";
import { countBy, type Section, type Sift, type Span, type StreamRow, streamOf } from "../../../lib/liveRun";
import { forkWords, joinWords } from "../../../lib/liveWords";
import { CellBody, clockShort, laneStyle, TIME, usePop } from "./parts";
import type { LayoutProps } from "./SideBySide";
import type { Watch } from "./useWatch";

const RAIL_FROM = 10;
const RAIL_STEP = 13;

const ROW = [
  "aa-lx-row tw:grid tw:grid-cols-[62px_64px_172px_minmax(0,1fr)] tw:pr-4 tw:hover:bg-surface",
  "tw:[&.aa-lx-error]:bg-bad-soft",
].join(" ");
const RAIL = "tw:absolute tw:inset-y-0 tw:w-0.5 tw:bg-[var(--lane)]";
const KNOT = [
  "tw:absolute tw:top-[7px] tw:w-2 tw:h-2 tw:-ml-[3px] tw:rounded-full tw:bg-[var(--lane)]",
  "tw:[box-shadow:0_0_0_2px_var(--paper)]",
].join(" ");
const WHO = [
  "aa-lx-who tw:p-0 tw:pr-3 tw:border-0 tw:bg-transparent tw:text-left tw:font-mono tw:text-[.74rem] tw:leading-[1.75]",
  "tw:font-semibold tw:text-[var(--lane)] tw:whitespace-nowrap tw:overflow-hidden tw:text-ellipsis tw:cursor-pointer",
  "tw:self-start tw:max-w-full tw:hover:underline",
].join(" ");

function railAt(lane: number): string {
  return `${RAIL_FROM + (lane % 4) * RAIL_STEP}px`;
}

function markWords(section: Section, mark: string): string {
  return mark === "end" ? joinWords(section) : `${section.step.name}: ${forkWords(section)}`;
}

const RowView = memo(function RowView(props: { row: StreamRow; sift: Sift; watch: Watch; onPick: (s: Span) => void }) {
  const { row, sift, watch, onPick } = props;
  const pop = usePop(watch);
  const { cell } = row;
  const isError = cell?.line?.level === "error" ? "aa-lx-error" : "";
  return (
    <div class={`${ROW} ${isError} ${pop}`}>
      <span class={TIME}>{clockShort(row.at)}</span>
      <span class="tw:relative" aria-hidden="true">
        {row.open.map((lane) => (
          <i key={lane} class={RAIL} style={{ ...laneStyle(lane), left: railAt(lane) }} />
        ))}
        {cell ? <i class={KNOT} style={{ ...laneStyle(cell.lane), left: railAt(cell.lane) }} /> : null}
      </span>
      {cell && row.showsName ? (
        <button type="button" class={WHO} style={laneStyle(cell.lane)} onClick={() => onPick(cell.span)}>
          {cell.span.title}
        </button>
      ) : (
        <span />
      )}
      {cell ? (
        <CellBody cell={cell} sift={sift} />
      ) : (
        <p class="tw:m-0 tw:pt-1.5 tw:pb-1 tw:text-[.82rem] tw:font-semibold">{markWords(row.section, row.mark)}</p>
      )}
    </div>
  );
});

export function OneStream({ sections, watch, sift, onPick }: LayoutProps) {
  const rows = useMemo(() => streamOf(sections, sift), [sections, sift]);
  const count = useMemo(() => computed(() => countBy(rows, watch.view.value)), [rows, watch.view]);
  return (
    <div class="tw:pt-2">
      {rows.slice(0, count.value).map((row) => (
        <RowView key={row.key} row={row} sift={sift} watch={watch} onPick={onPick} />
      ))}
    </div>
  );
}
