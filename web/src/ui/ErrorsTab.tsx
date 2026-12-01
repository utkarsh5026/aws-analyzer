/**
 * A Lambda function's Errors tab, drawn from GET /api/lambda_functions/functions/<name>/errors: the verdict, the
 * chart of calls and failed calls with a lane of dots per cause under it and the deploys marked, the causes as a
 * triage list, the one picked in a panel beside it (what it means, what to do, the line it fails at, the runs that
 * hit it), then what happened to the failed events. Dragging across the chart narrows the list's counts to that
 * range in the page, with no new read. The window (since=) is kept in the address; the notebook's report is a link.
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
  deployMarks,
  ERROR_WINDOWS,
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
import { Icon } from "./Icon";
import { RunLines } from "./RunsTab";
import { useRead } from "./useRead";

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

function WindowPicker({ name, since }: { name: string; since: string }) {
  return (
    <nav class="aa-err-windows" aria-label="How far back to read">
      {ERROR_WINDOWS.map((window) => (
        <a
          key={window}
          href={functionPage(name, ERRORS_TAB, { since: window })}
          class={window === since ? "aa-chip aa-on" : "aa-chip"}
          aria-current={window === since ? "true" : undefined}
        >
          {`last ${window}`}
        </a>
      ))}
    </nav>
  );
}

function VerdictLine({ page }: { page: ErrorsPage }) {
  return (
    <div class={`aa-b-verdict aa-tone-${page.verdict.tone || "bad"}`} role="status">
      <p class="aa-b-verdict-head">{page.verdict.headline}</p>
      {page.verdict.detail ? <p class="aa-b-verdict-detail">{page.verdict.detail}</p> : null}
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
    <div class="aa-err-lanes" style={{ paddingRight: `${inset.right}px` }}>
      {page.causes.map((cause, lane) => (
        <div key={cause.message} class={lane === picked ? "aa-err-lane aa-on" : "aa-err-lane"}>
          <button
            type="button"
            class="aa-err-lane-name"
            style={{ width: `${inset.left}px` }}
            onClick={() => onPick(lane)}
          >
            {cause.kind}
          </button>
          <div class="aa-err-lane-cells" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {dots
              .filter((dot) => dot.lane === lane)
              .map((dot) => (
                <span
                  key={dot.index}
                  class={dot.index === hovered ? "aa-err-dot aa-hover" : "aa-err-dot"}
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
  return <span class={`aa-pill aa-tone-${stateTone(state)}`}>{state}</span>;
}

interface CauseListProps {
  rows: CauseRow[];
  picked: number;
  inRange: boolean;
  onPick: (lane: number) => void;
}

function CauseList({ rows, picked, inRange, onPick }: CauseListProps) {
  return (
    <ul class="aa-err-causes" aria-label="Causes">
      {rows.map((row) => (
        <li key={row.cause.message}>
          <button
            type="button"
            class={row.lane === picked ? "aa-err-cause aa-on" : "aa-err-cause"}
            aria-pressed={row.lane === picked}
            onClick={() => onPick(row.lane)}
          >
            <span class="aa-err-cause-message">{row.cause.message}</span>
            <span class="aa-err-cause-meta">
              {row.cause.frame ? `${row.cause.frame.path}:${row.cause.frame.line} · ` : ""}
              {`versions ${row.cause.versions.join(", ") || "—"}`}
            </span>
            <span class="aa-err-cause-count" title={inRange ? "Lines in the range picked" : "Lines in the window"}>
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
    <section class="aa-err-source" aria-label={heading}>
      <h3>
        {heading}{" "}
        {isImage ? null : (
          <a href={functionPage(name, CODE_TAB, { file: frame.path, line: String(frame.line) })}>Open in Code</a>
        )}
      </h3>
      {note ? <p class="aa-quiet">{note}</p> : null}
      {source.data?.lines.length ? (
        <ol class="aa-err-code">
          {source.data.lines.map((line) => (
            <li key={line.number} class={line.number === frame.line ? "aa-on" : ""}>
              <span class="aa-err-code-number">{line.number}</span>
              <span class="aa-err-code-text">{line.text}</span>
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
    <section class="aa-err-runs" aria-label="Runs that hit it">
      <div class="aa-err-runs-head">
        <h3>Runs that hit it</h3>
        <div role="tablist" aria-label="Runs">
          {shown.map((requestId) => (
            <button
              key={requestId}
              type="button"
              role="tab"
              aria-selected={requestId === picked}
              class={requestId === picked ? "aa-chip aa-on" : "aa-chip"}
              onClick={() => setPicked(requestId)}
            >
              <code>{requestId.slice(0, 8)}</code>
            </button>
          ))}
        </div>
      </div>
      {read.reading ? <p class="aa-quiet">Reading the run…</p> : null}
      {read.error ? <p class="aa-quiet">{read.error}</p> : null}
      {run ? <RunLines lines={run.lines} /> : null}
      {read.data && !run && !read.reading ? (
        <p class="aa-quiet">The run's lines aren't in the last day's logs.</p>
      ) : null}
      <p class="aa-err-links">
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
    <aside class="aa-err-panel" aria-label={`Cause: ${cause.message}`}>
      <div class="aa-err-panel-head">
        <StatePill state={cause.state} />
        <span class="aa-pill">{cause.kind}</span>
        <span class="aa-err-panel-nav">
          <button
            type="button"
            class="aa-ghost"
            disabled={place === 0}
            onClick={() => onStep(place - 1)}
            title="Cause above"
          >
            ‹
          </button>
          <button
            type="button"
            class="aa-ghost"
            disabled={place >= count - 1}
            onClick={() => onStep(place + 1)}
            title="Cause below"
          >
            ›
          </button>
        </span>
      </div>
      <h2 class="aa-err-panel-title">{cause.message}</h2>
      <p class="aa-quiet">{`${cause.state_says} · ${cause.count.toLocaleString()} lines · first ${new Date(cause.first).toLocaleString()}`}</p>
      <section class="aa-err-advice">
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
      <details class="aa-err-example">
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
    <li class={`aa-err-fate aa-tone-${FATE_TONES[fate.outcome] ?? ""}`}>
      <span class="aa-pill">{fate.outcome}</span>
      <strong>{fate.source}</strong>
      <span>{fate.headline}</span>
      <span class="aa-quiet">{fate.says}</span>
    </li>
  );
}

function Fates({ page }: { page: ErrorsPage }) {
  if (!page.fates.length) return null;
  return (
    <section class="aa-err-fates" aria-label="What happened to the failed events">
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
        <p class="aa-b-note">{`Reading stopped at its limit, back to ${new Date(page.covered_from ?? page.since).toLocaleString()}.`}</p>
      ) : null}
      {unread.map(([section, code]) => (
        <p key={section} class="aa-b-note">{`Couldn't read its ${section} (${code}).`}</p>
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
    <p class="aa-err-range">
      {`${rangeLabel(columns, range, page.chart.period)}: ${failed.toLocaleString()} failed calls. The causes count their lines in this range.`}
      <button type="button" class="aa-ghost" onClick={onClear}>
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
        <section class="aa-err-chart" aria-label="When it failed">
          <p class="aa-quiet">{page.pattern}</p>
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
            <div class="aa-chart aa-skeleton" />
          )}
          <Lanes page={page} hovered={hovered} picked={picked} onPick={setPicked} />
          {range ? <RangeLine columns={columns} range={range} page={page} onClear={() => setRange(null)} /> : null}
        </section>
      ) : null}
      {cause ? (
        <div class="aa-err-body">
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

/** The Errors tab of `name`'s page, for the window its address asks (since=, last 24h by default). */
export function ErrorsTab({ name, args }: { name: string; args: Record<string, string> }) {
  const since = windowOf(args.since);
  const read = useRead<ErrorsPage>(errorsAddress(name, since));
  const report = routeFor(LAMBDA, "errors", { name, since, run: "1" });
  return (
    <div class="aa-err">
      <div class="aa-err-controls">
        <WindowPicker name={name} since={since} />
        <button type="button" class="aa-ghost" disabled={read.reading} onClick={read.readAgain}>
          <Icon of={RotateCw} />
          Read again
        </button>
        <a class="aa-err-report" href={report}>
          See it as a report
        </a>
      </div>
      {read.reading && !read.data ? <p class="aa-quiet">Reading the errors…</p> : null}
      {read.error ? <p class="aa-b-note aa-b-warn">{read.error}</p> : null}
      {read.data ? <ErrorsBody key={since} name={name} page={read.data} /> : null}
    </div>
  );
}
