/**
 * The knowledge base Overview's two pictures, hand-drawn: every file as a square in its state's colour (problems
 * first; past the server's limit, the whole as one bar and only the files that need something as squares), and the
 * syncs of the last days as dots on a lane per data source, sized by what each changed, a failed one red, one that
 * left files failed amber, and the files still waiting for a sync as a dashed ring at today.
 */

import type { KbOverview, KbSource, StateCount } from "../../api/kb";
import { changedAgo } from "../../lib/ago";
import { type DayWindow, inDays, isOver, lastDays, windowEnd } from "../../lib/dayWindow";
import {
  countShares,
  noSyncWords,
  squareClass,
  squareTitle,
  syncDots,
  syncLanes,
  syncWords,
} from "../../lib/kbOverview";
import { FILES_TAB, kbPage } from "../../lib/kbPages";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET, SR } from "../look";
import { useWidth } from "../useWidth";

const PERCENT = 100;

/** A file state's colour, on any element carrying its `aa-sq-<state>` class. */
export const STATE_FILL = [
  "tw:[&.aa-sq-indexed]:[background:color-mix(in_srgb,var(--ok)_50%,var(--surface))]",
  "tw:[&.aa-sq-failed]:bg-bad tw:[&.aa-sq-partial]:bg-bad",
  "tw:[&.aa-sq-changed]:bg-warn tw:[&.aa-sq-new]:bg-warn",
  "tw:[&.aa-sq-deleted]:[background:transparent] tw:[&.aa-sq-deleted]:[box-shadow:inset_0_0_0_2px_var(--warn)]",
  "tw:[&.aa-sq-skipped]:[background:color-mix(in_srgb,var(--warn)_40%,var(--surface))]",
  "tw:[&.aa-sq-ignored]:bg-paper-2 tw:[&.aa-sq-ignored]:[box-shadow:inset_0_0_0_1px_var(--line-2)]",
  "tw:[&.aa-sq-indexing]:[background:color-mix(in_srgb,var(--accent)_35%,var(--surface))]",
  "tw:[&.aa-sq-unchecked]:bg-line-2 tw:[&.aa-sq-unknown]:bg-line-2",
].join(" ");
const SQUARES = [
  "aa-kbo-squares tw:grid tw:gap-1 tw:m-0 tw:mt-1.5 tw:mb-3 tw:p-0 tw:list-none",
  "tw:grid-cols-[repeat(auto-fill,minmax(22px,1fr))] tw:[&.aa-small]:grid-cols-[repeat(auto-fill,minmax(14px,1fr))]",
  "tw:[&.aa-small]:gap-[3px]",
].join(" ");
const SQUARE = [
  "aa-kbo-square tw:block tw:aspect-square tw:rounded-[4px] tw:no-underline",
  "tw:motion-safe:[animation:aa-pop_.4s_cubic-bezier(.2,.7,.2,1)_both]",
  "tw:[animation-delay:calc(var(--aa-i,0)_*_10ms_+_.2s)] tw:hover:[outline:2px_solid_var(--ink)]",
  "tw:hover:[outline-offset:1px]",
  STATE_FILL,
].join(" ");
const LEGEND = [
  "aa-kbo-legend tw:flex tw:flex-wrap tw:gap-x-4.5 tw:gap-y-1.5 tw:m-0 tw:p-0 tw:list-none tw:text-[.84rem]",
  "tw:[&_li]:flex tw:[&_li]:items-center tw:[&_li]:gap-1.5 tw:[&_b]:[font-variant-numeric:tabular-nums]",
].join(" ");
const SWATCH = `tw:inline-block tw:w-2.5 tw:h-2.5 tw:rounded-[3px] ${STATE_FILL}`;
const WHOLE = [
  "aa-kbo-whole tw:flex tw:h-3 tw:gap-0.5 tw:my-2 tw:rounded-[5px] tw:overflow-hidden",
  "tw:[transform-origin:left] tw:motion-safe:[animation:aa-grow-right_1s_cubic-bezier(.2,.7,.2,1)_.3s_both]",
].join(" ");
const NOTE = `${QUIET} tw:mt-2.5 tw:mb-0 tw:text-[.82rem]`;
const MOST_SQUARE_STEPS = 60;

function Legend({ counts }: { counts: StateCount[] }) {
  return (
    <ul class={LEGEND}>
      {counts.map((count) => (
        <li key={count.state}>
          <i class={`${SWATCH} ${squareClass(count)}`} aria-hidden="true" />
          {count.label}
          <b>{count.count.toLocaleString("en-US")}</b>
        </li>
      ))}
    </ul>
  );
}

/** The whole as one bar of its states, for a knowledge base with too many files to draw one by one. */
function WholeBar({ counts }: { counts: StateCount[] }) {
  return (
    <div class={WHOLE} aria-hidden="true">
      {countShares(counts).map((part) => (
        <span key={part.state} class={squareClass(part)} style={{ flexGrow: part.share, minWidth: "3px" }} />
      ))}
    </div>
  );
}

function filesNote(page: KbOverview): string {
  const words = [];
  if (!page.all_squares) {
    words.push(
      `Too many files to draw one by one: the bar is all ${page.tally.total.toLocaleString("en-US")}, the squares the ones that need something.`,
    );
  }
  if (page.unlisted.length) {
    const names = page.unlisted.join(" and ");
    words.push(
      `${names} ${page.unlisted.length === 1 ? "is" : "are"} not counted: Bedrock keeps no list of a web site's pages.`,
    );
  }
  return words.join(" ");
}

/** Every file as a square (or the whole as a bar and the problems as squares), with the counts under them. */
export function FilesPanel({ page, name, small = false }: { page: KbOverview; name: string; small?: boolean }) {
  const { tally } = page;
  const note = filesNote(page);
  const title = small ? "Files" : page.all_squares ? "Every file, one square each" : "Its files";
  return (
    <section class={`${OV_PANEL} aa-kbo-files ${OV_ENTER}`} style={{ "--aa-step": small ? 4 : 2 }} aria-label="Files">
      <div class={OV_PANEL_HEAD}>
        <h2>{title}</h2>
        <span>{`${tally.current.toLocaleString("en-US")} of ${tally.total.toLocaleString("en-US")} searchable as they are in S3`}</span>
      </div>
      {page.all_squares ? null : <WholeBar counts={page.counts} />}
      <ul class={`${SQUARES}${small ? " aa-small" : ""}`} aria-label="One square per file">
        {page.squares.map((square, index) => (
          <li key={square.uri}>
            <a
              class={`${SQUARE} ${squareClass(square)}`}
              style={{ "--aa-i": Math.min(index, MOST_SQUARE_STEPS) }}
              href={kbPage(name, FILES_TAB, { file: square.uri })}
              title={squareTitle(square)}
            >
              <span class={SR}>{squareTitle(square)}</span>
            </a>
          </li>
        ))}
      </ul>
      <Legend counts={page.counts} />
      {note ? <p class={NOTE}>{note}</p> : null}
    </section>
  );
}

const LANES_SVG = [
  "aa-kbo-lanes tw:block tw:w-full tw:overflow-visible tw:[&_text]:text-[11px] tw:[&_text]:fill-muted",
  "tw:[&_.aa-lane-name]:fill-ink tw:[&_.aa-lane-name]:font-mono tw:[&_.aa-lane-name]:text-[11.5px]",
].join(" ");
const DOT = [
  "aa-kbo-dot tw:[fill:color-mix(in_srgb,var(--accent)_80%,var(--surface))] tw:[&.aa-tone-bad]:fill-bad",
  "tw:[&.aa-tone-warn]:fill-warn tw:[&.aa-tone-run]:[fill:var(--accent-soft)] tw:[&.aa-tone-run]:stroke-accent",
  "tw:motion-safe:[animation:aa-pop_.45s_cubic-bezier(.2,.7,.2,1)_both] tw:[transform-box:fill-box]",
  "tw:[transform-origin:center] tw:[animation-delay:calc(var(--aa-i,0)_*_70ms_+_.25s)]",
].join(" ");
const WAITING_RING = [
  "aa-kbo-waiting tw:fill-none tw:stroke-warn tw:[stroke-width:2] tw:[stroke-dasharray:3_2]",
  "tw:motion-safe:[animation:aa-march_1.4s_linear_7]",
].join(" ");

interface LaneGeometry {
  left: number;
  right: number;
  top: number;
  laneHeight: number;
  days: number;
}

function laneGeometry(width: number, lanes: number, days: number, small: boolean): LaneGeometry {
  const left = small ? 4 : 104;
  const right = small ? width - 10 : width - 92;
  return { left, right, top: small ? 30 : 24, laneHeight: lanes > 1 ? (small ? 44 : 52) : 0, days };
}

function xOf(g: LaneGeometry, daysAgo: number): number {
  return g.left + (g.right - g.left) * (1 - Math.min(daysAgo, g.days) / g.days);
}

function LaneLabels({
  g,
  lanes,
  sources,
  small,
}: {
  g: LaneGeometry;
  lanes: string[];
  sources: KbSource[];
  small: boolean;
}) {
  return (
    <>
      {lanes.map((lane, index) => {
        const y = g.top + index * g.laneHeight;
        const waiting = sources.find((source) => source.name === lane)?.waiting ?? 0;
        return (
          <g key={lane}>
            <line x1={g.left} x2={g.right} y1={y} y2={y} stroke="var(--line)" />
            <text class="aa-lane-name" x={small ? g.left : 0} y={small ? y - 13 : y + 4}>
              {lane}
            </text>
            {waiting ? (
              <>
                <circle class={WAITING_RING} cx={g.right} cy={y} r={7}>
                  <title>{`${waiting} files changed in S3 since its last sync`}</title>
                </circle>
                {small ? null : (
                  <text class="tw:fill-warn" x={g.right + 14} y={y + 4}>
                    {`${waiting.toLocaleString("en-US")} waiting`}
                  </text>
                )}
              </>
            ) : null}
          </g>
        );
      })}
    </>
  );
}

function axisDays(days: number, small: boolean): number[] {
  return small ? [days, 0] : [days, Math.round((days * 2) / 3), Math.round(days / 3), 0];
}

function dayLabel(daysAgo: number, now: number, last = "today"): string {
  if (daysAgo === 0 && last) return last;
  const day = new Date(now - daysAgo * 86_400_000);
  return day.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** What the lanes are drawn from: an Overview, or the Syncs tab's page. */
type LanesPage = Pick<KbOverview, "sources" | "syncs" | "newest_sync" | "sync_days" | "read_at"> & {
  until?: string | null;
};

/** The syncs of the last `sync_days`, or of those up to the day `until`, as dots on a lane per data source. */
export function SyncLanes({ page, small = false }: { page: LanesPage; small?: boolean }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const now = Date.parse(page.read_at);
  const days: DayWindow = { days: page.sync_days, until: page.until ?? null };
  const isPast = isOver(days, new Date(now));
  const end = windowEnd(page.until, now);
  const lanes = syncLanes(page);
  const dots = syncDots(page, end);
  const g = laneGeometry(width, lanes.length, page.sync_days, small);
  const height = g.top + g.laneHeight * Math.max(lanes.length - 1, 0) + 40;
  const newest = page.newest_sync;
  const said = dots.length
    ? `${dots.length} syncs ${inDays(days)}: ${dots.map((dot) => syncWords(dot.sync)).join("; ")}`
    : noSyncWords(newest, days, changedAgo(newest?.started ?? null, now));
  return (
    <section class={`${OV_PANEL} aa-kbo-syncs ${OV_ENTER}`} style={{ "--aa-step": small ? 5 : 2 }} aria-label="Syncs">
      <div class={OV_PANEL_HEAD}>
        <h2>Syncs</h2>
        <span>{`${lastDays(days).replace(/^the /, "")} · size is files changed`}</span>
      </div>
      <div ref={box} role="img" aria-label={said}>
        {width && lanes.length ? (
          <svg class={LANES_SVG} width={width} height={height} aria-hidden="true">
            <LaneLabels g={g} lanes={lanes} sources={page.sources} small={small} />
            {dots.map((dot, index) => (
              <circle
                key={`${dot.sync.data_source}|${dot.sync.started}`}
                class={`${DOT}${dot.tone ? ` aa-tone-${dot.tone}` : ""}`}
                style={{ "--aa-i": index }}
                cx={xOf(g, dot.daysAgo)}
                cy={g.top + dot.lane * g.laneHeight}
                r={dot.radius}
              >
                <title>{syncWords(dot.sync)}</title>
              </circle>
            ))}
            {axisDays(page.sync_days, small).map((daysAgo) => (
              <text
                key={daysAgo}
                x={xOf(g, daysAgo)}
                y={height - 4}
                text-anchor={daysAgo === 0 && small ? "end" : "middle"}
              >
                {isPast ? dayLabel(daysAgo, end - 1, "") : dayLabel(daysAgo, now)}
              </text>
            ))}
          </svg>
        ) : null}
      </div>
      {dots.length ? (
        <p class={NOTE}>
          {small
            ? "Red: a sync that failed. Amber: one that left files failed. Dashed: changes waiting for the next."
            : "Point at a dot for what that sync did. Red: it failed. Amber: it left files failed. Dashed: files changed in S3 since."}
        </p>
      ) : (
        <p class={NOTE}>{said}</p>
      )}
    </section>
  );
}

/** The share of `part` in `whole`, as a CSS width. */
export function widthOf(part: number, whole: number): string {
  return `${whole ? (part / whole) * PERCENT : 0}%`;
}
