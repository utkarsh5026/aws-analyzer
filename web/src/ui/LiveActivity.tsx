/**
 * Lambda's "Running now" panel, which the function list's button opens: the functions that ran in the last 10 minutes, a bar a minute (the failed part red),
 * pushed by the server's live stream (GET /api/live/lambda_functions/activity) every minute while the panel is on
 * screen. It says when it last read, what reading costs, and stops after the stream's time, with Go on to watch more.
 * Every name and number is text (JSX escapes it), never HTML.
 */

import { useEffect, useState } from "preact/hooks";
import { followLive } from "../api/events";
import type { ActivityRow, ActivitySample, LiveStart, NoteEvent } from "../api/types";
import { agoText, lastCalledText, minuteBars, watchCost } from "../lib/live";
import { functionPage } from "../lib/pages";
import { GHOST } from "./look";

const MINUTE = [
  "aa-minute tw:relative tw:flex-1 tw:flex tw:flex-col tw:justify-end tw:overflow-hidden tw:rounded-xs",
  "tw:bg-line-2",
].join(" ");
const LIVE_WORDS = "aa-live-words tw:text-muted tw:text-[.82rem] tw:[@media(max-width:720px)]:[grid-column:1_/_-1]";
const LIVE_ROW = [
  "aa-live-row tw:grid tw:grid-cols-[minmax(140px,220px)_130px_1fr] tw:items-center tw:gap-3.5",
  "tw:py-[7px] tw:px-0 tw:[.aa-live-row_+_&]:border-t tw:[.aa-live-row_+_&]:border-t-line",
  "tw:[&_a]:min-w-0 tw:[&_a]:text-ink tw:[&_a]:no-underline tw:[&_a_code]:block",
  "tw:[&_a_code]:overflow-hidden tw:[&_a_code]:text-ellipsis tw:[&_a_code]:whitespace-nowrap",
  "tw:[&_a_code]:[font:.85rem_var(--mono)] tw:[&_a:hover_code]:text-accent",
  "tw:[@media(max-width:720px)]:grid-cols-[1fr_100px]",
].join(" ");
const LIVE_FOOT = "aa-live-foot tw:mt-2.5 tw:mx-0 tw:mb-0 tw:text-muted tw:text-[.78rem]";
const LIVE = [
  "aa-live tw:m-0 tw:pt-3.5 tw:px-4.5 tw:pb-3 tw:border tw:border-line",
  "tw:rounded-[10px] tw:bg-surface tw:[box-shadow:var(--shadow)]",
].join(" ");
const GROUP = [
  "aa-group tw:mt-6.5 tw:mx-0 tw:mb-2 tw:text-muted tw:text-[.75rem] tw:font-semibold",
  "tw:[letter-spacing:.06em] tw:uppercase tw:[.aa-live-head_&]:m-0 tw:[.aa-live-head_&]:flex",
  "tw:[.aa-live-head_&]:items-center tw:[.aa-live-head_&]:gap-2",
].join(" ");
const LIVE_DOT = [
  "aa-live-dot tw:w-2 tw:h-2 tw:rounded-[50%] tw:bg-line-2 tw:[&.aa-on]:bg-ok",
  "tw:[&.aa-on]:[animation:aa-pulse_2s_ease-in-out_infinite]",
  "tw:motion-reduce:[&:is(html_*).aa-on]:[animation:none]",
].join(" ");
const LIVE_NOTE = "aa-live-note tw:mt-2.5 tw:mx-0 tw:mb-0 tw:text-muted tw:text-[.85rem]";

const STREAM = "api/live/lambda_functions/activity";
const TICK_MS = 5000;
const SHOWN_MOST = 12;

interface Watch {
  start: LiveStart | null;
  sample: ActivitySample | null;
  note: string;
  ended: string;
  readAt: number;
}

const NOT_YET: Watch = { start: null, sample: null, note: "", ended: "", readAt: 0 };

function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** The stream's samples while `round` isn't 0: a new round follows it afresh. */
function useActivity(round: number): Watch {
  const [watch, setWatch] = useState<Watch>(NOT_YET);
  useEffect(() => {
    if (!round) return;
    setWatch(NOT_YET);
    const stream = followLive(
      STREAM,
      {
        start: (data) => setWatch((now) => ({ ...now, start: data as LiveStart })),
        sample: (data) => setWatch((now) => ({ ...now, sample: data as ActivitySample, note: "", readAt: Date.now() })),
        note: (data) => setWatch((now) => ({ ...now, note: (data as NoteEvent).text })),
        done: (data) => setWatch((now) => ({ ...now, ended: (data as { reason: string }).reason })),
      },
      () => setWatch((now) => ({ ...now, ended: "Lost the connection to the server." })),
    );
    return () => stream.close();
  }, [round]);
  return watch;
}

function MinuteBars({ row }: { row: ActivityRow }) {
  const heights = minuteBars(row.calls);
  return (
    <span class="aa-minutes tw:flex tw:items-end tw:gap-0.5 tw:h-5.5" aria-hidden="true">
      {heights.map((height, minute) => {
        const failedShare = row.calls[minute] ? (row.errors[minute] ?? 0) / row.calls[minute] : 0;
        return (
          <span key={minute} class={MINUTE} style={{ height: `${Math.max(height * 100, 4)}%` }}>
            <span class="aa-minute-bad tw:bg-bad" style={{ height: `${Math.min(failedShare, 1) * 100}%` }} />
          </span>
        );
      })}
    </span>
  );
}

function count(amount: number, noun: string): string {
  return `${amount.toLocaleString("en-US")} ${noun}${amount === 1 ? "" : "s"}`;
}

function RowWords({ row }: { row: ActivityRow }) {
  const most = Math.max(0, ...row.concurrency);
  const called = lastCalledText(row.minutes_since_called);
  return (
    <span class={LIVE_WORDS}>
      {count(row.total_calls, "call")}
      {row.total_errors ? (
        <>
          {" · "}
          <span class="aa-live-failed tw:text-bad">{`${row.total_errors.toLocaleString("en-US")} failed`}</span>
        </>
      ) : null}
      {most > 1 ? ` · up to ${Math.round(most)} at once` : ""}
      {called ? ` · ${called}` : ""}
    </span>
  );
}

function ActivityLine({ row }: { row: ActivityRow }) {
  return (
    <li class={LIVE_ROW}>
      <a href={functionPage(row.name)}>
        <code>{row.name}</code>
      </a>
      <MinuteBars row={row} />
      <RowWords row={row} />
    </li>
  );
}

function headline(sample: ActivitySample): string {
  if (!sample.functions.length) return `Nothing ran in the last ${sample.minutes} minutes.`;
  return `${count(sample.functions.length, "function")} ran in the last ${sample.minutes} minutes.`;
}

function Footer({ watch, now }: { watch: Watch; now: number }) {
  const { sample, start } = watch;
  if (!sample || !start) return <p class={LIVE_FOOT}>Reading CloudWatch…</p>;
  const read = agoText((now - watch.readAt) / 1000);
  const cost = watchCost(sample.metrics_read, start.every);
  const quiet = sample.quiet && sample.functions.length ? ` The other ${sample.quiet} didn't run.` : "";
  return (
    <p class={LIVE_FOOT}>
      {`Read ${read}, every ${Math.round(start.every)} s, for up to ${start.minutes} minutes: ${sample.metrics_read} `}
      {`CloudWatch metrics a read, ${cost}. CloudWatch's numbers come a minute or two late.${quiet}`}
    </p>
  );
}

export function LiveActivity() {
  const [round, setRound] = useState(1);
  const watch = useActivity(round);
  const now = useNow();
  const rows = watch.sample?.functions.slice(0, SHOWN_MOST) ?? [];
  const isLive = round !== 0 && !watch.ended;
  return (
    <section class={LIVE} aria-labelledby="aa-live-title">
      <div class="aa-live-head tw:flex tw:flex-wrap tw:items-baseline tw:gap-[6px_14px]">
        <h2 id="aa-live-title" class={GROUP}>
          <span class={`${LIVE_DOT}${isLive ? " aa-on" : ""}`} aria-hidden="true" />
          Running now
        </h2>
        {watch.sample ? (
          <span class="aa-live-headline tw:text-muted tw:text-[.88rem]">{headline(watch.sample)}</span>
        ) : null}
        <button type="button" class={GHOST} onClick={() => setRound(isLive ? 0 : Date.now())}>
          {isLive ? "Pause" : "Watch again"}
        </button>
      </div>
      {rows.length ? (
        <ul class="aa-live-rows tw:mt-2.5 tw:mx-0 tw:mb-0 tw:p-0 tw:list-none">
          {rows.map((row) => (
            <ActivityLine key={row.arn} row={row} />
          ))}
        </ul>
      ) : null}
      {watch.note ? <p class={LIVE_NOTE}>{watch.note}</p> : null}
      {watch.ended ? <p class={LIVE_NOTE}>{watch.ended}</p> : null}
      {isLive ? <Footer watch={watch} now={now} /> : null}
    </section>
  );
}
