/**
 * A Lambda function's Errors tab, drawn from GET /api/lambda_functions/functions/<name>/errors: the verdict, the
 * chart of calls and failed calls with a lane of dots per cause under it and the deploys marked, the causes as a
 * triage list, the one picked in a panel beside it (what it means, what to do, the line it fails at, the runs that
 * hit it), then what happened to the failed events. Dragging across the chart narrows the list's counts to that
 * range in the page, with no new read. The time (since=, until=), picked with the TimePicker, is kept in the address; the notebook's report is a link.
 */

import { RotateCw } from "lucide-preact";
import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { ErrorsPage, EventFate, PageCause, SourcePage } from "../api/errors";
import type { RunsPage } from "../api/types";
import { CopyButton, Prose } from "../blocks/actions";
import { Findings } from "../blocks/Shared";
import type { ErrorsChartProps } from "../charts/ErrorsChart";
import { plotInset } from "../charts/layout";
import {
  type CauseRow,
  type Column,
  type ColumnRange,
  causeRows,
  chartColumns,
  deployDays,
  deployMarks,
  errorsAddress,
  failedIn,
  laneDots,
  rangeLabel,
  runAddress,
  sourceAddress,
  stateTone,
  windowOf,
} from "../lib/errors";
import { CODE_TAB, functionPage, LAMBDA, LOGS_TAB } from "../lib/pages";
import { routeFor } from "../lib/route";
import { type TimeWindow, windowArgs, windowKey } from "../lib/timeWindow";
import { Icon } from "./Icon";
import { RunLog } from "./lambda/RunLog";
import { B_NOTE, CHART, CHIP, GHOST, PILL, QUIET, SHEEN } from "./look";
import { TimePicker } from "./TimePicker";
import { useRead } from "./useRead";

const B_VERDICT = [
  "aa-b-verdict tw:py-2.5 tw:px-3.5 tw:[border-top-width:1px] tw:[border-top-style:solid]",
  "tw:border-t-line-2 tw:[border-right-width:1px] tw:[border-right-style:solid] tw:border-r-line-2",
  "tw:[border-bottom-width:1px] tw:[border-bottom-style:solid] tw:border-b-line-2",
  "tw:[border-left-style:solid] tw:border-l-line-2 tw:[border-left-width:3px] tw:rounded-[9px]",
  "tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-warn]:border-warn tw:[&.aa-tone-ok]:border-ok",
  "tw:[&:is(html_*):is(html_*)_p]:m-0",
].join(" ");
const ERR_LANE = [
  "aa-err-lane tw:flex tw:items-center tw:min-h-6.5 tw:[.aa-err-lane_+_&]:border-t",
  "tw:[.aa-err-lane_+_&]:[border-top-style:dashed] tw:[.aa-err-lane_+_&]:border-t-line",
  "tw:[&.aa-on]:bg-accent-soft",
].join(" ");
const ERR_LANE_NAME = [
  "aa-err-lane-name tw:[.aa-err_&]:flex-none tw:[.aa-err_&]:pt-0 tw:[.aa-err_&]:pr-2.5",
  "tw:[.aa-err_&]:pb-0 tw:[.aa-err_&]:pl-1 tw:[.aa-err_&]:border-0 tw:[.aa-err_&]:[background:none]",
  "tw:[.aa-err_&]:text-right tw:[.aa-err_&]:cursor-pointer tw:[.aa-err_&]:overflow-hidden",
  "tw:[.aa-err_&]:text-ellipsis tw:[.aa-err_&]:whitespace-nowrap",
  "tw:[.aa-err_&]:[font:.76rem_var(--mono)] tw:[.aa-err_&]:text-muted",
  "tw:[.aa-err_.aa-err-lane.aa-on_&]:text-ink tw:[.aa-err_.aa-err-lane.aa-on_&]:font-semibold",
].join(" ");
const ERR_DOT = [
  "aa-err-dot tw:[justify-self:center] tw:w-[9px] tw:h-[9px] tw:rounded-[50%] tw:bg-bad tw:opacity-45",
  "tw:[.aa-err-lane.aa-on_&]:opacity-100",
  "tw:[&.aa-hover]:[box-shadow:0_0_0_3px_var(--accent-soft),0_0_0_4px_var(--accent)]",
].join(" ");
const ERR_CAUSES = [
  "aa-err-causes tw:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-[10px] tw:bg-surface",
  "tw:[&_li_+_li]:border-t tw:[&_li_+_li]:border-t-line",
].join(" ");
const ERR_CAUSE = [
  "aa-err-cause tw:grid tw:grid-cols-[minmax(0,1fr)_auto_auto]",
  "tw:[grid-template-areas:'message_count_state'_'meta_count_state'] tw:gap-[2px_12px] tw:items-center",
  "tw:w-full tw:py-2.5 tw:px-3 tw:border-0 tw:[background:none] tw:text-left tw:cursor-pointer",
  "tw:hover:bg-paper tw:[&:is(html_*).aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:[box-shadow:inset_3px_0_0_var(--accent)]",
].join(" ");
const ERR_CAUSE_MESSAGE = [
  "aa-err-cause-message tw:[grid-area:message] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap",
  "tw:[font:.84rem_var(--mono)]",
].join(" ");
const ERR_CAUSE_COUNT =
  "aa-err-cause-count tw:[grid-area:count] tw:font-semibold tw:[font-variant-numeric:tabular-nums]";
const ERR_CODE = [
  "aa-err-code tw:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-lg tw:overflow-auto",
  "tw:[font:.78rem/1.65_var(--mono)] tw:[&_li]:grid tw:[&_li]:grid-cols-[3.4em_minmax(0,1fr)]",
  "tw:[&_li.aa-on]:bg-bad-soft",
].join(" ");
const ERR_RUNS_HEAD = [
  "aa-err-runs-head tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2",
  "tw:[&_[role='tablist']]:flex tw:[&_[role='tablist']]:gap-1.5",
].join(" ");
const ERR_PANEL = [
  "aa-err-panel tw:flex tw:flex-col tw:gap-2.5 tw:py-3.5 tw:px-4 tw:border tw:border-line tw:border-l-3",
  "tw:border-l-accent tw:rounded-[10px] tw:bg-surface tw:[box-shadow:var(--shadow)] tw:[&_h3]:mt-0",
  "tw:[&_h3]:mx-0 tw:[&_h3]:mb-1 tw:[&_h3]:text-[.86rem] tw:[&_h3]:font-semibold",
].join(" ");
const ERR_ADVICE = [
  "aa-err-advice tw:py-2.5 tw:px-3 tw:rounded-lg tw:bg-paper tw:[&_p]:mt-0 tw:[&_p]:mx-0 tw:[&_p]:mb-2",
  "tw:[&_ul]:mt-0 tw:[&_ul]:mx-0 tw:[&_ul]:mb-2 tw:[&_ul]:pl-4.5",
].join(" ");
const ERR_EXAMPLE = [
  "aa-err-example tw:[&_summary]:text-accent tw:[&_summary]:cursor-pointer tw:[&_summary]:text-[.86rem]",
  "tw:[&_pre]:max-h-[220px] tw:[&_pre]:my-1.5 tw:[&_pre]:mx-0 tw:[&_pre]:py-2 tw:[&_pre]:px-2.5",
  "tw:[&_pre]:overflow-auto tw:[&:is(html_*)_pre]:rounded-lg tw:[&_pre]:bg-paper",
  "tw:[&_pre]:[font:.76rem_var(--mono)] tw:[&_pre]:whitespace-pre-wrap",
].join(" ");
const ERR_FATE = [
  "aa-err-fate tw:flex tw:flex-col tw:gap-1 tw:py-2.5 tw:px-3 tw:border tw:border-line tw:rounded-[9px]",
  "tw:bg-surface tw:text-[.86rem] tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-warn]:border-warn",
].join(" ");
const ERR_FATES = [
  "aa-err-fates tw:[&_h2]:mt-0 tw:[&_h2]:mx-0 tw:[&_h2]:mb-2 tw:[&_h2]:text-[1rem]",
  "tw:[&_h2]:font-semibold tw:[&_ul]:grid tw:[&_ul]:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]",
  "tw:[&_ul]:gap-2.5 tw:[&_ul]:m-0 tw:[&_ul]:p-0 tw:[&_ul]:list-none",
].join(" ");
const ERR_RANGE = [
  "aa-err-range tw:flex tw:flex-wrap tw:items-center tw:gap-2.5 tw:mt-2 tw:mx-0 tw:mb-0",
  "tw:text-[.86rem]",
].join(" ");
const ERR_CHART = [
  "aa-err-chart tw:pt-3 tw:px-3.5 tw:pb-2.5 tw:border tw:border-line tw:rounded-[10px] tw:bg-surface",
  "tw:select-none",
].join(" ");
const ERR_BODY = [
  "aa-err-body tw:grid tw:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] tw:gap-4 tw:[align-items:start]",
  "tw:[@media(max-width:1100px)]:grid-cols-[minmax(0,1fr)]",
].join(" ");
const ERR = [
  "aa-err tw:[.aa-pagetabs_+_&]:mt-4.5 tw:flex tw:flex-col tw:gap-3.5",
  "tw:[&:is(html_*):is(html_*)_button]:[font:inherit] tw:[&:is(html_*):is(html_*)_button]:text-inherit",
  "tw:[&:is(html_*):is(html_*)_:is(button,a):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(button,a):focus-visible]:[outline-offset:2px]",
  "tw:[&:is(html_*)_:is(button,a):focus-visible]:rounded-md",
].join(" ");

const ERRORS_TAB = "errors";
const RUNS_SHOWN = 3;
const FATE_TONES: Record<string, string> = { lost: "bad", "at risk": "warn", kept: "warn", waiting: "", safe: "ok" };

/** The chart, loaded with import() the first time the tab draws, so the page's first load carries no Recharts. */
function useChart(): ComponentType<ErrorsChartProps> | null {
  const [chart, setChart] = useState<ComponentType<ErrorsChartProps> | null>(null);
  useEffect(() => {
    import("../charts/ErrorsChart").then((module) => setChart(() => module.default));
  }, []);
  return chart;
}

function VerdictLine({ page }: { page: ErrorsPage }) {
  return (
    <div class={`${B_VERDICT} aa-tone-${page.verdict.tone || "bad"}`} role="status">
      <p class="aa-b-verdict-head tw:font-semibold tw:text-[1.02rem]">{page.verdict.headline}</p>
      {page.verdict.detail ? (
        <p class="aa-b-verdict-detail tw:[&:is(html_*)]:mt-0.5 tw:text-muted tw:text-[.9rem]">{page.verdict.detail}</p>
      ) : null}
    </div>
  );
}

interface LanesProps {
  page: ErrorsPage;
  hovered: number | null;
  picked: number;
  onPick: (lane: number) => void;
}

/** A row per cause under the chart, a dot in each column it logged a line in, lined up with the chart's columns. */
function Lanes({ page, hovered, picked, onPick }: LanesProps) {
  const inset = plotInset();
  const columns = page.chart.starts.length;
  const dots = laneDots(page);
  return (
    <div
      class="aa-err-lanes tw:flex tw:flex-col tw:mt-1 tw:border-t tw:border-t-line"
      style={{ paddingRight: `${inset.right}px` }}
    >
      {page.causes.map((cause, lane) => (
        <div key={cause.message} class={lane === picked ? `${ERR_LANE} aa-on` : ERR_LANE}>
          <button type="button" class={ERR_LANE_NAME} style={{ width: `${inset.left}px` }} onClick={() => onPick(lane)}>
            {cause.kind}
          </button>
          <div
            class="aa-err-lane-cells tw:flex-1 tw:grid tw:items-center tw:min-w-0"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {dots
              .filter((dot) => dot.lane === lane)
              .map((dot) => (
                <span
                  key={dot.index}
                  class={dot.index === hovered ? `${ERR_DOT} aa-hover` : ERR_DOT}
                  style={{ gridColumn: `${dot.index + 1}` }}
                  title={`${cause.kind}: ${dot.lines} line${dot.lines === 1 ? "" : "s"}`}
                />
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function StatePill({ state }: { state: string }) {
  return <span class={`${PILL} aa-tone-${stateTone(state)}`}>{state}</span>;
}

interface CauseListProps {
  rows: CauseRow[];
  picked: number;
  inRange: boolean;
  onPick: (lane: number) => void;
}

function CauseList({ rows, picked, inRange, onPick }: CauseListProps) {
  return (
    <ul class={ERR_CAUSES} aria-label="Causes">
      {rows.map((row) => (
        <li key={row.cause.message}>
          <button
            type="button"
            class={row.lane === picked ? `${ERR_CAUSE} aa-on` : ERR_CAUSE}
            aria-pressed={row.lane === picked}
            onClick={() => onPick(row.lane)}
          >
            <span class={ERR_CAUSE_MESSAGE}>{row.cause.message}</span>
            <span class="aa-err-cause-meta tw:[grid-area:meta] tw:text-muted tw:text-[.76rem]">
              {row.cause.frame ? `${row.cause.frame.path}:${row.cause.frame.line} · ` : ""}
              {`versions ${row.cause.versions.join(", ") || "—"}`}
            </span>
            <span class={ERR_CAUSE_COUNT} title={inRange ? "Lines in the range picked" : "Lines in the window"}>
              {row.lines.toLocaleString()}
            </span>
            <StatePill state={row.cause.state} />
          </button>
        </li>
      ))}
    </ul>
  );
}

const IMAGE_NOTE =
  "Its code is in a container image, which this page doesn't pull: docker pull it from ECR to look inside.";

function SourceLines({ name, cause, isImage }: { name: string; cause: PageCause; isImage: boolean }) {
  const frame = cause.frame && !cause.frame.library ? cause.frame : null;
  const source = useRead<SourcePage>(frame && !isImage ? sourceAddress(name, frame.path, frame.line) : null);
  if (!frame) return null;
  const note = isImage ? IMAGE_NOTE : source.error || source.data?.note || "";
  const heading = `Where it fails: ${frame.path}, line ${frame.line}${frame.function ? `, in ${frame.function}` : ""}`;
  return (
    <section
      class="aa-err-source tw:[&_h3_a]:ml-2 tw:[&_h3_a]:font-normal tw:[&_h3_a]:text-accent"
      aria-label={heading}
    >
      <h3>
        {heading}{" "}
        {isImage ? null : (
          <a href={functionPage(name, CODE_TAB, { file: frame.path, line: String(frame.line) })}>Open in Code</a>
        )}
      </h3>
      {note ? <p class={QUIET}>{note}</p> : null}
      {source.data?.lines.length ? (
        <ol class={ERR_CODE}>
          {source.data.lines.map((line) => (
            <li key={line.number} class={line.number === frame.line ? "aa-on" : ""}>
              <span class="aa-err-code-number tw:pr-2.5 tw:border-r tw:border-r-line tw:text-muted tw:text-right">
                {line.number}
              </span>
              <span class="aa-err-code-text tw:pl-2.5 tw:whitespace-pre">{line.text}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

function CauseRuns({ name, cause }: { name: string; cause: PageCause }) {
  const shown = cause.request_ids.slice(0, RUNS_SHOWN);
  const [picked, setPicked] = useState(shown[0] ?? "");
  useEffect(() => setPicked(shown[0] ?? ""), [cause.message]);
  const read = useRead<RunsPage>(picked ? runAddress(name, picked) : null);
  if (!shown.length) return null;
  const run = read.data?.runs.find((each) => each.request_id === picked);
  return (
    <section class="aa-err-runs tw:flex tw:flex-col tw:gap-2" aria-label="Runs that hit it">
      <div class={ERR_RUNS_HEAD}>
        <h3>Runs that hit it</h3>
        <div role="tablist" aria-label="Runs">
          {shown.map((requestId) => (
            <button
              key={requestId}
              type="button"
              role="tab"
              aria-selected={requestId === picked}
              class={requestId === picked ? `${CHIP} aa-on` : CHIP}
              onClick={() => setPicked(requestId)}
            >
              <code class="tw:font-mono">{requestId.slice(0, 8)}</code>
            </button>
          ))}
        </div>
      </div>
      {read.reading ? <p class={QUIET}>Reading the run…</p> : null}
      {read.error ? <p class={QUIET}>{read.error}</p> : null}
      {run ? <RunLog key={run.key} run={run} /> : null}
      {read.data && !run && !read.reading ? <p class={QUIET}>The run's lines aren't in the last day's logs.</p> : null}
      <p class="aa-err-links tw:flex tw:flex-wrap tw:gap-3.5 tw:m-0 tw:text-[.86rem] tw:[&_a]:text-accent">
        <a href={functionPage(name, LOGS_TAB, { request: picked })}>Open this run in Logs</a>
        <a href={functionPage(name, LOGS_TAB, { search: cause.search })}>Find every run it failed in</a>
      </p>
    </section>
  );
}

interface PanelProps {
  name: string;
  cause: PageCause;
  place: number;
  count: number;
  isImage: boolean;
  onStep: (place: number) => void;
}

function CausePanel({ name, cause, place, count, isImage, onStep }: PanelProps) {
  return (
    <aside class={ERR_PANEL} aria-label={`Cause: ${cause.message}`}>
      <div class="aa-err-panel-head tw:flex tw:items-center tw:gap-2">
        <StatePill state={cause.state} />
        <span class={PILL}>{cause.kind}</span>
        <span class="aa-err-panel-nav tw:flex tw:gap-1 tw:ml-auto">
          <button
            type="button"
            class={GHOST}
            disabled={place === 0}
            onClick={() => onStep(place - 1)}
            title="Cause above"
          >
            ‹
          </button>
          <button
            type="button"
            class={GHOST}
            disabled={place >= count - 1}
            onClick={() => onStep(place + 1)}
            title="Cause below"
          >
            ›
          </button>
        </span>
      </div>
      <h2 class="aa-err-panel-title tw:m-0 tw:[font:500_1rem_var(--mono)] tw:[overflow-wrap:anywhere]">
        {cause.message}
      </h2>
      <p
        class={QUIET}
      >{`${cause.state_says} · ${cause.count.toLocaleString()} lines · first ${new Date(cause.first).toLocaleString()}`}</p>
      <section class={ERR_ADVICE}>
        <h3>What it means</h3>
        <p>
          <Prose parts={cause.means} />
        </p>
        <h3>What to do</h3>
        <ul>
          {cause.steps.map((step, index) => (
            <li key={index}>
              <Prose parts={step} />
            </li>
          ))}
        </ul>
      </section>
      <SourceLines name={name} cause={cause} isImage={isImage} />
      <details class={ERR_EXAMPLE}>
        <summary>The full message</summary>
        <pre>{cause.example}</pre>
        <CopyButton text={cause.example} />
      </details>
      <CauseRuns name={name} cause={cause} />
    </aside>
  );
}

function FateCard({ fate }: { fate: EventFate }) {
  return (
    <li class={`${ERR_FATE} aa-tone-${FATE_TONES[fate.outcome] ?? ""}`}>
      <span class={PILL}>{fate.outcome}</span>
      <strong>{fate.source}</strong>
      <span>{fate.headline}</span>
      <span class={QUIET}>{fate.says}</span>
    </li>
  );
}

function Fates({ page }: { page: ErrorsPage }) {
  if (!page.fates.length) return null;
  return (
    <section class={ERR_FATES} aria-label="What happened to the failed events">
      <h2>What happened to the failed events</h2>
      <ul>
        {page.fates.map((fate) => (
          <FateCard key={`${fate.source}-${fate.outcome}`} fate={fate} />
        ))}
      </ul>
    </section>
  );
}

function ReadNotes({ page }: { page: ErrorsPage }) {
  const unread = Object.entries({ ...page.errors, ...page.fate_errors });
  return (
    <>
      {page.truncated ? (
        <p
          class={B_NOTE}
        >{`Reading stopped at its limit, back to ${new Date(page.covered_from ?? page.since).toLocaleString()}.`}</p>
      ) : null}
      {unread.map(([section, code]) => (
        <p key={section} class={B_NOTE}>{`Couldn't read its ${section} (${code}).`}</p>
      ))}
    </>
  );
}

function RangeLine({
  columns,
  range,
  page,
  onClear,
}: {
  columns: Column[];
  range: ColumnRange;
  page: ErrorsPage;
  onClear: () => void;
}) {
  const failed = failedIn(page, range);
  return (
    <p class={ERR_RANGE}>
      {`${rangeLabel(columns, range, page.chart.period)}: ${failed.toLocaleString()} failed calls. The causes count their lines in this range.`}
      <button type="button" class={GHOST} onClick={onClear}>
        Show the whole window
      </button>
    </p>
  );
}

function ErrorsBody({ name, page }: { name: string; page: ErrorsPage }) {
  const Chart = useChart();
  const [range, setRange] = useState<ColumnRange | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [picked, setPicked] = useState(0);
  const columns = chartColumns(page);
  const cause = page.causes[picked];
  return (
    <>
      <VerdictLine page={page} />
      <ReadNotes page={page} />
      {page.causes.length ? (
        <section class={ERR_CHART} aria-label="When it failed">
          <p class={QUIET}>{page.pattern}</p>
          {Chart ? (
            <Chart
              columns={columns}
              period={page.chart.period}
              deploys={deployMarks(page)}
              range={range}
              onRange={setRange}
              onHover={setHovered}
            />
          ) : (
            <div class={`${CHART} aa-skeleton ${SHEEN}`} />
          )}
          <Lanes page={page} hovered={hovered} picked={picked} onPick={setPicked} />
          {range ? <RangeLine columns={columns} range={range} page={page} onClear={() => setRange(null)} /> : null}
        </section>
      ) : null}
      {cause ? (
        <div class={ERR_BODY}>
          <CauseList rows={causeRows(page, range)} picked={picked} inRange={range !== null} onPick={setPicked} />
          <CausePanel
            name={name}
            cause={cause}
            place={picked}
            count={page.causes.length}
            isImage={page.function.package_type === "Image"}
            onStep={setPicked}
          />
        </div>
      ) : null}
      <Fates page={page} />
      <Findings
        block={{ kind: "findings", items: page.findings, empty: page.causes.length ? "" : "No errors in this window." }}
      />
    </>
  );
}

/** The Errors tab of `name`'s page, for the time its address asks (since=, until=; the last 24h by default). */
export function ErrorsTab({ name, args }: { name: string; args: Record<string, string> }) {
  const now = new Date();
  const window = windowOf(args, now);
  const read = useRead<ErrorsPage>(errorsAddress(name, window, now));
  const report = routeFor(LAMBDA, "errors", { name, since: windowArgs(window).since ?? "", run: "1" });
  const pick = (picked: TimeWindow) => {
    location.hash = functionPage(name, ERRORS_TAB, windowArgs(picked));
  };
  return (
    <div class={ERR}>
      <div class="aa-err-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        <TimePicker
          id="aa-err-time"
          value={window}
          onPick={pick}
          marks={read.data ? deployDays(read.data) : undefined}
        />
        <button type="button" class={GHOST} disabled={read.reading} onClick={read.readAgain}>
          <Icon of={RotateCw} />
          Read again
        </button>
        <a class="aa-err-report tw:ml-auto tw:text-[.88rem] tw:text-accent" href={report}>
          See it as a report
        </a>
      </div>
      {read.reading && !read.data ? <p class={QUIET}>Reading the errors…</p> : null}
      {read.error ? <p class={`${B_NOTE} aa-b-warn`}>{read.error}</p> : null}
      {read.data ? <ErrorsBody key={windowKey(window)} name={name} page={read.data} /> : null}
    </div>
  );
}
