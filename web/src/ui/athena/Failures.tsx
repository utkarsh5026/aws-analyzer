/**
 * The Failures tab: how many queries failed and why most of them did, each cause on a lane with a dot per query at the
 * moment it ran, then the causes as a list beside the picked one: what it means, what to do, Athena's own words and
 * the queries it stopped. The cause picked is in the address (cause=).
 */

import type { AthenaDay, AthenaPage, FailureCause, ListedQuery } from "../../api/athena";
import { changedAgo } from "../../lib/ago";
import {
  athenaPage,
  FAILURES_TAB,
  isRecent,
  pickedCause,
  placeInDays,
  QUERIES_TAB,
  queriesOfCause,
} from "../../lib/athenaPage";
import { asksOf } from "../../lib/nimAnswers";
import { shortDate } from "../../lib/overviewCharts";
import { PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { OV_ENTER } from "../look";
import { Nothing } from "../nim/Said";
import { CAUSE, RANK, STATE } from "../overview/causeLook";
import { GROUP, VerdictPanel } from "../overview/Parts";
import { QueryList } from "./parts";

const PERCENT = 100;
const LAYOUT = "tw:grid tw:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] tw:gap-4.5 tw:items-start";
const LANE = [
  "aa-at-lane tw:grid tw:grid-cols-[210px_minmax(0,1fr)_28px] tw:gap-3 tw:items-center tw:w-full tw:h-10 tw:px-2",
  "tw:border-0 tw:rounded-lg tw:bg-transparent tw:text-left tw:text-ink tw:[font:inherit] tw:cursor-pointer",
  "tw:hover:bg-paper tw:[&.aa-on]:bg-accent-soft",
].join(" ");
const DOT = [
  "tw:absolute tw:top-1/2 tw:w-[11px] tw:h-[11px] tw:-mt-[5.5px] tw:-ml-[5.5px] tw:rounded-full tw:border-[1.5px]",
  "tw:border-surface tw:motion-safe:[animation:aa-rise_.4s_both]",
].join(" ");

interface CauseProps {
  cause: FailureCause;
  queries: ListedQuery[];
  isOn: boolean;
  readAt: string;
  onPick: () => void;
}

function Lane({ cause, queries, isOn, readAt, onPick, days }: CauseProps & { days: AthenaDay[] }) {
  return (
    <button type="button" class={`${LANE}${isOn ? " aa-on" : ""}`} aria-pressed={isOn} onClick={onPick}>
      <b class="tw:font-semibold tw:text-[.82rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
        {cause.title}
      </b>
      <span class="tw:relative tw:h-full" aria-hidden="true">
        <i class="tw:absolute tw:inset-x-0 tw:top-1/2 tw:border-t tw:[border-top-style:dashed] tw:border-line-2" />
        {queries.map((query, order) =>
          query.submitted ? (
            <i
              key={query.id}
              class={DOT}
              title={`${query.workgroup}, ${changedAgo(query.submitted)}`}
              style={{
                left: `${placeInDays(days, query.submitted) * PERCENT}%`,
                background: isRecent(query.submitted, readAt) ? "var(--bad)" : "var(--warn)",
                animationDelay: `${200 + order * 20}ms`,
              }}
            />
          ) : null,
        )}
      </span>
      <span class="tw:text-right tw:font-semibold tw:[font-variant-numeric:tabular-nums]">{cause.count}</span>
    </button>
  );
}

function DayAxis({ days }: { days: AthenaDay[] }) {
  const every = Math.ceil(days.length / 8);
  return (
    <div class="tw:grid tw:grid-cols-[210px_minmax(0,1fr)_28px] tw:gap-3 tw:px-2 tw:pt-1.5 tw:text-muted tw:text-[11px]">
      <span />
      <span class="tw:flex">
        {days.map((day, index) => (
          <span key={day.day} class="tw:flex-1 tw:min-w-0 tw:whitespace-nowrap tw:border-l tw:border-line tw:pl-1">
            {index % every === 0 ? shortDate(day.day) : ""}
          </span>
        ))}
      </span>
      <span />
    </div>
  );
}

function CauseLine({ cause, queries, isOn, readAt, onPick, rank }: CauseProps & { rank: number }) {
  const newest = queries[0]?.submitted ?? null;
  const live = isRecent(newest, readAt) ? " aa-live" : "";
  return (
    <button
      type="button"
      class={`aa-at-cause tw:grid-cols-[26px_minmax(0,1fr)_auto] ${CAUSE}${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      onClick={onPick}
    >
      <span class={`${RANK}${live}`}>{rank}</span>
      <span class="tw:min-w-0">
        <b class="tw:font-semibold">{cause.title}</b>
        <span class="tw:block tw:text-muted tw:text-[.78rem] tw:mt-0.5 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          {cause.message}
        </span>
        <span class="tw:block tw:-ml-1.5 tw:mt-1">
          <span class={`${STATE}${live}`}>{live ? "in the last day" : `last ${changedAgo(newest) || "—"}`}</span>
        </span>
      </span>
      <span class="tw:text-right tw:text-[1.05rem] tw:font-semibold">{cause.count}</span>
    </button>
  );
}

function CauseDetail(props: { cause: FailureCause; queries: ListedQuery[]; window: Record<string, string> }) {
  const { cause, queries, window } = props;
  return (
    <section class={`${PANEL} aa-at-cause-detail`} aria-label={cause.title}>
      <div class={PANEL_HEAD}>
        <h2>{cause.title}</h2>
        <span>{cause.workgroups.join(", ")}</span>
      </div>
      <pre class="aa-at-error tw:mt-0 tw:mb-3.5 tw:py-2.5 tw:px-3 tw:rounded-lg tw:bg-bad-soft tw:font-mono tw:text-[.78rem] tw:leading-[1.55] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">
        {cause.message}
      </pre>
      <h4 class={GROUP}>What it means</h4>
      <p class="tw:mt-0 tw:mb-3 tw:text-[.88rem] tw:leading-[1.6] tw:first-letter:uppercase">{cause.meaning}.</p>
      <h4 class={GROUP}>What to do</h4>
      <p class="tw:mt-0 tw:mb-4 tw:text-[.88rem] tw:leading-[1.6] tw:first-letter:uppercase">{cause.fix}.</p>
      <h4 class={GROUP}>{cause.count === 1 ? "The query" : "The queries, newest first"}</h4>
      <QueryList queries={queries} hrefFor={(query) => athenaPage(QUERIES_TAB, { ...window, query: query.id })} />
    </section>
  );
}

/** The Failures tab; `args` are the address's, which pick the cause. */
export function Failures(props: { page: AthenaPage; window: Record<string, string>; args: Record<string, string> }) {
  const { page, window, args } = props;
  const picked = pickedCause(page.causes, args.cause);
  const verdict = page.verdicts.failures;
  const pick = (cause: FailureCause) => location.replace(athenaPage(FAILURES_TAB, { ...window, cause: cause.kind }));
  if (!picked) {
    return verdict ? (
      <VerdictPanel verdict={verdict} asks={asksOf(page.answers.failures)} links={[]} />
    ) : (
      <Nothing>No query failed.</Nothing>
    );
  }
  const propsOf = (cause: FailureCause): CauseProps => ({
    cause,
    queries: queriesOfCause(page, cause),
    isOn: cause.kind === picked.kind,
    readAt: page.read_at,
    onPick: () => pick(cause),
  });
  return (
    <>
      {verdict ? <VerdictPanel verdict={verdict} asks={asksOf(page.answers.failures)} links={[]} /> : null}
      <section class={`${PANEL} aa-at-lanes ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="When they failed">
        <div class={PANEL_HEAD}>
          <h2>When they failed, by cause</h2>
          <span>a dot is one query · red failed in the last day</span>
        </div>
        {page.causes.map((cause) => (
          <Lane key={cause.kind} {...propsOf(cause)} days={page.daily} />
        ))}
        <DayAxis days={page.daily} />
      </section>
      <div class={`${LAYOUT} ${OV_ENTER}`} style={{ "--aa-step": 2 }}>
        <section class={PANEL} aria-label="Why they failed">
          <div class={PANEL_HEAD}>
            <h2>Why they failed</h2>
            <span>the most common first</span>
          </div>
          {page.causes.map((cause, index) => (
            <CauseLine key={cause.kind} {...propsOf(cause)} rank={index + 1} />
          ))}
        </section>
        <CauseDetail key={picked.kind} cause={picked} queries={queriesOfCause(page, picked)} window={window} />
      </div>
    </>
  );
}
