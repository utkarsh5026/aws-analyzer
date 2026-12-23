/**
 * The logs side by side: the log is one column while the execution does one thing, and splits into lanes when it does,
 * a lane per branch of a Parallel or per item a Map works on at once. A row is one moment across every lane, so what
 * happened together stands together. Each lane's head stays in view with its task's clock and a bar against how long
 * it usually takes; under a fork, a sentence says what it came to.
 */

import { computed } from "@preact/signals";
import { Check, ChevronDown, X } from "lucide-preact";
import { memo } from "preact/compat";
import { useMemo, useState } from "preact/hooks";
import {
  type Cell,
  countBy,
  isSifting,
  type Row,
  rowsOf,
  type Section,
  type Sift,
  type Span,
  spanState,
} from "../../../lib/liveRun";
import { clockWords, forkWords, joinWords } from "../../../lib/liveWords";
import { secondsWords } from "../../../lib/machinePage";
import { Icon } from "../../Icon";
import { CellBody, clockShort, laneStyle, Marked, TIME, usePop } from "./parts";
import type { Watch } from "./useWatch";

const TIME_WIDTH = "62px";
const LANE_LEAST = "230px";

const TITLE = "aa-lx-sh tw:relative tw:flex tw:items-center tw:gap-2.5 tw:pt-3.5 tw:pr-4 tw:pb-1.5 tw:pl-[62px]";
const FOLD = [
  "aa-lx-fold tw:absolute tw:left-8 tw:p-0.5 tw:border-0 tw:bg-transparent tw:text-muted tw:cursor-pointer",
  "tw:motion-safe:[transition:rotate_.2s] tw:[&.aa-shut]:-rotate-90",
].join(" ");
const GRID = "aa-lx-grid tw:relative tw:grid tw:mr-3.5";
const UNDER = [
  "tw:border-0 tw:border-l-2 tw:border-solid tw:border-[color-mix(in_srgb,var(--lane)_38%,var(--surface))]",
  "tw:bg-surface tw:mr-2 tw:rounded-r-[7px]",
].join(" ");
const HEAD = [
  "aa-lx-lane tw:sticky tw:top-0 tw:z-2 tw:mr-2 tw:pt-1.5 tw:px-3 tw:pb-2 tw:overflow-hidden tw:text-left",
  "tw:border-0 tw:border-l-2 tw:border-solid tw:border-[var(--lane)] tw:rounded-tr-[7px] tw:text-ink",
  "tw:bg-[color-mix(in_srgb,var(--lane)_11%,var(--surface))] tw:[&.aa-bad]:bg-bad-soft",
  "tw:[&.aa-bad]:[--lane:var(--bad)] tw:enabled:cursor-pointer tw:enabled:hover:[&_b]:underline",
].join(" ");
const HEAD_BAR = [
  "tw:absolute tw:left-0 tw:bottom-0 tw:h-0.5 tw:w-full tw:bg-[var(--lane)] tw:[transform-origin:0_0]",
  "tw:[scale:var(--share)_1]",
].join(" ");
const HEAD_CLOCK = [
  "tw:ml-auto tw:text-[.76rem] tw:font-medium tw:text-[var(--lane)] tw:[.aa-done_&]:text-ok",
  "tw:[.aa-retry_&]:text-warn tw:[.aa-stopped_&]:text-muted",
].join(" ");
const CELL = [
  "aa-lx-cell tw:relative tw:min-w-0 tw:pr-4.5 tw:pl-3",
  "tw:[&.aa-lx-error]:[background:linear-gradient(var(--bad-soft),var(--bad-soft))_2px_0/calc(100%_-_10px)_100%_no-repeat]",
].join(" ");
const NAME = [
  "aa-lx-name tw:flex tw:items-center tw:gap-1.5 tw:mt-1.5 tw:p-0 tw:py-0.5 tw:border-0 tw:bg-transparent tw:font-mono",
  "tw:text-[.77rem] tw:font-semibold tw:text-[var(--lane)] tw:cursor-pointer tw:hover:underline",
].join(" ");
const JOIN = [
  "aa-lx-join tw:flex tw:items-center tw:gap-2 tw:mr-[22px] tw:ml-[62px] tw:py-2 tw:px-3 tw:text-[.82rem]",
  "tw:border tw:border-line tw:border-t-0 tw:rounded-b-[9px] tw:bg-surface tw:[&.aa-bad]:bg-bad-soft",
  "tw:[&.aa-bad]:text-bad",
].join(" ");

export interface LayoutProps {
  sections: Section[];
  watch: Watch;
  sift: Sift;
  onPick: (span: Span) => void;
}

const CellView = memo(function CellView(props: { cell: Cell; sift: Sift; watch: Watch; onPick: (span: Span) => void }) {
  const { cell, sift, watch, onPick } = props;
  const pop = usePop(watch);
  const isError = cell.line?.level === "error" ? "aa-lx-error" : "";
  return (
    <div class={`${CELL} ${isError} ${pop}`} style={laneStyle(cell.lane)}>
      {cell.kind === "name" ? (
        <button type="button" class={NAME} onClick={() => onPick(cell.span)}>
          {cell.span.title}
          <span class="tw:font-sans tw:font-normal tw:text-[.73rem] tw:text-muted">{cell.span.about}</span>
        </button>
      ) : (
        <CellBody cell={cell} sift={sift} />
      )}
    </div>
  );
});

const RowView = memo(function RowView(props: { row: Row; place: number } & Omit<LayoutProps, "sections">) {
  const { row, place, watch, sift, onPick } = props;
  return (
    <>
      <div class={TIME} style={{ gridArea: `${place}/1` }}>
        {clockShort(row.at)}
      </div>
      {row.cells.map((cell) => (
        <div key={cell.key} class="tw:min-w-0" style={{ gridArea: `${place}/${cell.lane + 2}` }}>
          <CellView cell={cell} sift={sift} watch={watch} onPick={onPick} />
        </div>
      ))}
    </>
  );
});

function LaneHead(props: { section: Section; lane: number } & Omit<LayoutProps, "sections">) {
  const { section, lane, watch, sift, onPick } = props;
  const t = watch.view.value;
  const span = section.spans.findLast((each) => each.lane === lane && each.shownAt <= t);
  const isTrouble = section.isCrowd && lane === section.lanes - 1;
  const state = span ? spanState(span, t) : "idle";
  const took = span ? Math.min(t, span.end ?? t) - span.start : 0;
  const isGoing = state === "run" || state === "retry";
  const share = span?.usual && isGoing ? Math.min(1, took / span.usual) : 0;
  const name = span?.title ?? (isTrouble ? "Went wrong" : "");
  const about = span?.about ?? (isTrouble ? "nothing so far" : "");
  return (
    <button
      type="button"
      class={`${HEAD} aa-${state}`}
      style={{ ...(state === "bad" ? {} : laneStyle(lane)), "--share": share, gridArea: `1/${lane + 2}` }}
      disabled={!span}
      onClick={() => span && onPick(span)}
    >
      <span class="tw:flex tw:items-baseline tw:gap-2 tw:whitespace-nowrap">
        <b class="tw:font-mono tw:text-[.8rem] tw:font-semibold tw:overflow-hidden tw:text-ellipsis">
          <Marked text={name} words={sift.words} />
        </b>
        <span class="tw:text-[.73rem] tw:text-muted tw:overflow-hidden tw:text-ellipsis">
          <Marked text={about} words={sift.words} />
        </span>
        <span class={HEAD_CLOCK}>{span ? clockWords(span, t) : ""}</span>
      </span>
      <i class={HEAD_BAR} aria-hidden="true" />
    </button>
  );
}

function Took({ section, watch }: { section: Section; watch: Watch }) {
  const t = watch.view.value;
  const { offset, end } = section.step;
  const isOver = end !== null && t >= end;
  const took = secondsWords(Math.max(0, (isOver ? end : t) - offset));
  return <span class="tw:ml-auto tw:text-[.78rem] tw:text-muted">{isOver ? took : `${took} so far`}</span>;
}

function Join({ section, watch }: { section: Section; watch: Watch }) {
  const pop = usePop(watch);
  const isBad = section.step.status === "failed";
  return (
    <p class={`tw:m-0 ${JOIN} ${isBad ? "aa-bad" : ""} ${pop}`}>
      <span class={isBad ? "" : "tw:text-ok"}>
        <Icon of={isBad ? X : Check} size={14} alone />
      </span>
      {joinWords(section)}
    </p>
  );
}

function SectionView(props: { section: Section } & Omit<LayoutProps, "sections">) {
  const { section, watch, sift, onPick } = props;
  const [isShut, setShut] = useState(false);
  const pop = usePop(watch);
  const rows = useMemo(() => rowsOf(section, sift), [section, sift]);
  const count = useMemo(() => computed(() => countBy(rows, watch.view.value)), [rows, watch.view]);
  const hasEnded = useMemo(
    () => computed(() => section.step.end !== null && watch.view.value >= section.step.end),
    [section, watch.view],
  );
  const { step, lanes, kind } = section;
  const isFork = kind !== "one";
  const about = isFork ? forkWords(section) : (section.spans[0]?.about ?? "");
  const lanesList = Array.from({ length: lanes }, (_, lane) => lane);
  if (isSifting(sift) && !count.value) return null;
  return (
    <section class={`aa-lx-section ${pop}`} aria-label={step.name}>
      <div class={TITLE}>
        <button
          type="button"
          class={`${FOLD} ${isShut ? "aa-shut" : ""}`}
          aria-expanded={!isShut}
          aria-label={`Fold ${step.name}`}
          onClick={() => setShut(!isShut)}
        >
          <Icon of={ChevronDown} size={14} alone />
        </button>
        <h3 class="tw:m-0 tw:font-mono tw:text-[.88rem] tw:font-semibold">{step.name}</h3>
        <span class="tw:text-[.78rem] tw:text-muted">{about || section.state?.does || step.type}</span>
        <Took section={section} watch={watch} />
      </div>
      {isShut ? null : (
        <div class={GRID} style={{ gridTemplateColumns: `${TIME_WIDTH} repeat(${lanes}, minmax(${LANE_LEAST}, 1fr))` }}>
          {lanesList.map((lane) => (
            <i
              key={`under${lane}`}
              class={UNDER}
              aria-hidden="true"
              style={{ ...laneStyle(lane), gridArea: `1/${lane + 2}/${count.value + 2}/${lane + 3}` }}
            />
          ))}
          {isFork
            ? lanesList.map((lane) => (
                <LaneHead key={`head${lane}`} section={section} lane={lane} watch={watch} sift={sift} onPick={onPick} />
              ))
            : null}
          {rows.slice(0, count.value).map((row, place) => (
            <RowView key={row.key} row={row} place={place + 2} watch={watch} sift={sift} onPick={onPick} />
          ))}
        </div>
      )}
      {isFork && !isShut && hasEnded.value ? <Join section={section} watch={watch} /> : null}
    </section>
  );
}

/** Every section begun by the moment shown. */
export function SideBySide(props: LayoutProps) {
  const { sections, watch } = props;
  const starts = useMemo(() => sections.map((section) => ({ at: section.step.offset })), [sections]);
  const count = useMemo(() => computed(() => countBy(starts, watch.view.value)), [starts, watch.view]);
  return (
    <>
      {sections.slice(0, count.value).map((section) => (
        <SectionView {...props} key={section.step.id} section={section} />
      ))}
    </>
  );
}
