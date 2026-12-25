/**
 * Follow a request (`#/cloudwatch_logs/request?id=...`): one request through every service that logged it. The answer
 * first, then the services on the request's own clock with the longest silence between them, then its lines in the
 * order they were written. Without an ID, the requests that failed lately, to pick one.
 */

import { ArrowRight, Route } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { LinesPage, PageLine, TracePage, TraceStop } from "../../api/logs";
import { CopyButton } from "../../blocks/actions";
import { groupColours, linesAddress, linesPage, lineTime, searchFromArgs } from "../../lib/logsPage";
import {
  clockTicks,
  failedRequests,
  lineRequestPage,
  pauseBefore,
  placeOnClock,
  type RequestAsked,
  requestFromArgs,
  requestPage,
  spanWords,
  traceAddress,
  traceClock,
} from "../../lib/logsTrace";
import { Icon } from "../Icon";
import { LevelBadge, LogText } from "../LogLook";
import { FL_SEARCH } from "../listLook";
import { GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET, RUN } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { VerdictPanel, whole } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { TimePicker } from "../TimePicker";
import { useRead } from "../useRead";
import { GroupDot, groupColour, HEADLINE, LINE_LEVEL, levelClass, WholeLine } from "./LineList";

const COLUMNS = "tw:grid tw:grid-cols-[200px_minmax(0,1fr)] tw:gap-x-4 tw:items-center";
const NEAR_END = 0.95;
const TICK_LABEL = [
  "tw:absolute tw:-translate-x-1/2 tw:whitespace-nowrap tw:first:translate-x-0",
  "tw:[&.aa-end]:-translate-x-full",
].join(" ");
const TRACK = "aa-lg-track tw:relative tw:h-9";
const SILENT = [
  "aa-lg-silence tw:absolute tw:inset-y-0 tw:grid tw:place-items-center tw:overflow-hidden tw:text-[.76rem]",
  "tw:text-warn tw:border-x tw:border-x-warn-ring",
  "tw:[background:repeating-linear-gradient(135deg,var(--warn-soft)_0_5px,transparent_5px_10px)]",
].join(" ");
const TICK = [
  "aa-lg-tick tw:absolute tw:top-1/2 tw:-translate-x-1/2 tw:-translate-y-1/2 tw:w-3 tw:h-3 tw:p-0 tw:border-2",
  "tw:border-surface tw:rounded-full tw:cursor-pointer tw:hover:scale-150 tw:[&.aa-on]:scale-150",
  "tw:motion-safe:[transition:scale_.15s] tw:[&.aa-error]:bg-bad! tw:[&.aa-error]:z-1 tw:[&.aa-warn]:bg-warn!",
  "tw:focus-visible:[outline:2px_solid_var(--focus)]",
].join(" ");
const STEP = [
  "aa-lg-step tw:[&+&]:border-t tw:[&+&]:border-t-line tw:[&.aa-warn]:bg-warn-wash tw:[&.aa-error]:bg-bad-soft tw:[&.aa-on]:bg-accent-soft",
  "tw:[&.aa-quieter]:text-muted",
].join(" ");
const STEP_FACE = [
  "tw:grid tw:grid-cols-[5.6em_13em_6em_minmax(0,1fr)] tw:gap-3 tw:items-baseline tw:w-full tw:py-2 tw:px-3.5 tw:border-0",
  "tw:[background:none] tw:[font:inherit] tw:text-inherit tw:text-left tw:cursor-pointer",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:-2px]",
].join(" ");
const PAUSE = [
  "aa-lg-pause tw:py-1.5 tw:px-3.5 tw:pl-[7.4em] tw:border-t tw:border-t-line tw:text-warn tw:text-[.76rem]",
  "tw:[background:repeating-linear-gradient(135deg,var(--warn-soft)_0_5px,transparent_5px_10px)]",
].join(" ");
const STEPS = [
  "tw:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-hidden tw:font-mono",
  "tw:text-[.78rem]",
].join(" ");
/** The silence is written on the chart only where it's wide enough to hold the words. */
const SILENCE_WIDE = 22;

interface ChartProps {
  page: TracePage;
  colours: Map<string, number>;
  pointed: string | null;
  onPoint: (id: string | null) => void;
  onOpen: (id: string) => void;
}

function Axis({ length }: { length: number }) {
  return (
    <div class={COLUMNS}>
      <span />
      <div class="tw:relative tw:h-5 tw:text-muted tw:text-[.72rem] tw:font-mono">
        {clockTicks(length).map((tick) => (
          <span
            key={tick}
            class={`${TICK_LABEL}${tick > length * NEAR_END ? " aa-end" : ""}`}
            style={{ left: `${length ? (tick / length) * 100 : 0}%` }}
          >
            {tick ? spanWords(tick) : "0"}
          </span>
        ))}
      </div>
    </div>
  );
}

function StopRow({ stop, page, colours, pointed, onPoint, onOpen }: ChartProps & { stop: TraceStop }) {
  const clock = traceClock(page);
  const colour = groupColour(colours.get(stop.group) ?? 0);
  const from = placeOnClock(stop.first, clock);
  const to = placeOnClock(stop.last, clock);
  const { silence } = page;
  const quietFrom = silence ? placeOnClock(silence.start, clock) : 0;
  const quietTo = silence ? placeOnClock(silence.end, clock) : 0;
  return (
    <li class={`${COLUMNS} tw:border-t tw:border-t-line`}>
      <span class="tw:min-w-0 tw:py-1.5" title={stop.group}>
        <span class="tw:block tw:font-mono tw:text-[.8rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          {stop.label}
        </span>
        <span class="tw:text-muted tw:text-[.74rem]">
          {`${stop.kind_label} · ${whole(stop.lines)} ${stop.lines === 1 ? "line" : "lines"}`}
          {stop.errors ? <span class="tw:text-bad">{` · failed`}</span> : null}
        </span>
      </span>
      <div class={TRACK}>
        {silence ? <span class={SILENT} style={{ left: `${quietFrom}%`, width: `${quietTo - quietFrom}%` }} /> : null}
        <span
          class="tw:absolute tw:top-1/2 tw:-mt-1 tw:h-2 tw:min-w-1 tw:rounded-full tw:opacity-45 tw:origin-left tw:motion-safe:[animation:aa-grow-right_.9s_cubic-bezier(.2,.7,.2,1)_both]"
          style={{ left: `${from}%`, width: `${to - from}%`, background: colour }}
        />
        {page.lines
          .filter((line) => line.group === stop.group)
          .map((line) => (
            <button
              key={line.id}
              type="button"
              class={`${TICK}${levelClass(line.level)}${pointed === line.id ? " aa-on" : ""}`}
              style={{ left: `${placeOnClock(line.time, clock)}%`, background: colour }}
              aria-label={`${spanWords(Date.parse(line.time) - clock.began)} in: ${line.headline}`}
              title={line.headline}
              onPointerEnter={() => onPoint(line.id)}
              onPointerLeave={() => onPoint(null)}
              onClick={() => onOpen(line.id)}
            />
          ))}
      </div>
    </li>
  );
}

function Chart(props: ChartProps) {
  const { page } = props;
  const clock = traceClock(page);
  const { silence } = page;
  const quietFrom = silence ? placeOnClock(silence.start, clock) : 0;
  const quietWidth = silence ? placeOnClock(silence.end, clock) - quietFrom : 0;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="Where it went">
      <div class={OV_PANEL_HEAD}>
        <h2>Where it went</h2>
        <span>{`${spanWords(clock.length)} from its first line to its last; a dot is a line`}</span>
      </div>
      {silence && quietWidth >= SILENCE_WIDE ? (
        <div class={COLUMNS}>
          <span />
          <div class="tw:relative tw:h-5 tw:text-warn tw:text-[.78rem] tw:font-medium">
            <span
              class="tw:absolute tw:text-center tw:whitespace-nowrap"
              style={{ left: `${quietFrom}%`, width: `${quietWidth}%` }}
            >
              {`${spanWords(silence.seconds * 1000)} with nothing logged`}
            </span>
          </div>
        </div>
      ) : null}
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {page.stops.map((stop) => (
          <StopRow key={stop.group} stop={stop} {...props} />
        ))}
      </ul>
      <Axis length={clock.length} />
    </section>
  );
}

interface StepsProps extends ChartProps {
  opened: string[];
}

function Steps({ page, colours, pointed, onPoint, onOpen, opened }: StepsProps) {
  const clock = traceClock(page);
  const missing = page.lines_there - page.lines.length;
  return (
    <section aria-label="What happened, in order">
      <h2 class="tw:mt-0 tw:mb-2 tw:text-[.95rem] tw:font-semibold">What happened, in order</h2>
      <ol class={STEPS}>
        {page.lines.map((line, index) => {
          const pause = pauseBefore(line, page.lines[index - 1], clock.length);
          const isOpen = opened.includes(line.id);
          return (
            <li
              key={line.id}
              id={`aa-lg-${line.id}`}
              class={`${STEP}${levelClass(line.level)}${pointed === line.id ? " aa-on" : ""}`}
              onPointerEnter={() => onPoint(line.id)}
              onPointerLeave={() => onPoint(null)}
            >
              {pause ? <p class={`${PAUSE} tw:m-0 tw:bg-surface`}>{`${spanWords(pause)} later`}</p> : null}
              <button type="button" class={STEP_FACE} aria-expanded={isOpen} onClick={() => onOpen(line.id)}>
                <time dateTime={line.time} title={new Date(line.time).toString()} class="tw:text-muted tw:text-right">
                  {`+${spanWords(Date.parse(line.time) - clock.began)}`}
                </time>
                <span class="tw:flex tw:items-center tw:gap-1.5 tw:min-w-0">
                  <GroupDot place={colours.get(line.group) ?? 0} />
                  <span class="tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">{line.label}</span>
                </span>
                <span class={LINE_LEVEL}>
                  <LevelBadge level={line.level} />
                </span>
                <span class={`${HEADLINE} tw:min-w-0 tw:[overflow-wrap:anywhere]`}>
                  <LogText text={line.headline} />
                </span>
              </button>
              {isOpen ? <WholeLine line={line} words={[]} isFollowed /> : null}
            </li>
          );
        })}
      </ol>
      {missing > 0 ? <p class={QUIET}>{`Its last ${whole(missing)} lines aren't here.`}</p> : null}
    </section>
  );
}

function searchedWords(page: TracePage): string {
  const now = new Date();
  const from = `${lineTime(page.start, now)} to ${lineTime(page.end, now)}`;
  const unread = page.not_whole.length ? ` Not read whole: ${page.not_whole.join(", ")}.` : "";
  return `Looked in ${page.searched} log groups, ${from}, in ${page.seconds.toFixed(1)} s.${unread}`;
}

function How({ page }: { page: TracePage }) {
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="How it was followed">
      <div class={OV_PANEL_HEAD}>
        <h2>How it was followed</h2>
      </div>
      <ul class="tw:flex tw:flex-col tw:gap-1.5 tw:m-0 tw:p-0 tw:list-none tw:text-[.84rem]">
        <li class="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <span>By its ID,</span>
          <code class="tw:font-mono tw:text-[.8rem]">{page.id}</code>
          <CopyButton text={page.id} label="Copy" />
        </li>
        {page.linked.map((link) => (
          <li key={link.id} class="aa-lg-linked tw:flex tw:flex-wrap tw:items-center tw:gap-2">
            <span>{`and by the ${link.name} in ${link.label}'s line,`}</span>
            <code class="tw:font-mono tw:text-[.8rem]">{link.id}</code>
          </li>
        ))}
      </ul>
      <p class={`${QUIET} tw:mt-2 tw:mb-0`}>{searchedWords(page)}</p>
    </section>
  );
}

function Traced({ page }: { page: TracePage }) {
  const [pointed, setPointed] = useState<string | null>(null);
  const [opened, setOpened] = useState<string[]>([]);
  const colours = useMemo(() => groupColours(page.stops.map((stop) => stop.group)), [page]);
  const toggle = (id: string) => {
    setOpened(opened.includes(id) ? opened.filter((each) => each !== id) : [...opened, id]);
  };
  const openFromChart = (id: string) => {
    if (!opened.includes(id)) toggle(id);
    document.getElementById(`aa-lg-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  const shared = { page, colours, pointed, onPoint: setPointed };
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={[]} />
      {page.lines.length ? (
        <>
          <Chart {...shared} onOpen={openFromChart} />
          <Steps {...shared} opened={opened} onOpen={toggle} />
        </>
      ) : null}
      <How page={page} />
    </>
  );
}

function FailedRow({ line }: { line: PageLine }) {
  return (
    <li class="tw:[&+&]:border-t tw:[&+&]:border-t-line">
      <a
        class="aa-lg-failed tw:grid tw:grid-cols-[max-content_12em_minmax(0,1fr)_auto] tw:gap-3.5 tw:items-center tw:py-2.5 tw:px-1.5 tw:text-ink! tw:no-underline tw:text-[.84rem] tw:rounded-md tw:hover:bg-paper"
        href={lineRequestPage(line)}
      >
        <time class="tw:text-muted tw:font-mono tw:text-[.78rem]" dateTime={line.time}>
          {lineTime(line.time, new Date())}
        </time>
        <span class="tw:font-mono tw:text-[.78rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          {line.label}
        </span>
        <span class="tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap" title={line.headline}>
          {line.headline}
        </span>
        <Icon of={ArrowRight} />
      </a>
    </li>
  );
}

/** The requests that failed in the last day, for when there's no ID to follow yet. */
function FailedLately() {
  const search = useMemo(() => searchFromArgs({ since: "24h", errors: "true" }, new Date()), []);
  const address = useMemo(() => linesAddress(search, new Date()), [search]);
  const { data, error, reading } = useRead<LinesPage>(address);
  if (error) return <Trouble>{`Couldn't look for requests that failed: ${error}`}</Trouble>;
  if (reading || !data) return <Waiting service="cloudwatch_logs">Looking for requests that failed…</Waiting>;
  const failed = failedRequests(data.lines);
  if (!failed.length) {
    return <Nothing>No error in the last 24 hours names its request. Paste an ID above to follow one.</Nothing>;
  }
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} aria-label="Requests that failed lately">
      <div class={OV_PANEL_HEAD}>
        <h2>Requests that failed lately</h2>
        <span>the last 24 hours, newest first; click one to follow it</span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {failed.map((line) => (
          <FailedRow key={line.id} line={line} />
        ))}
      </ul>
      <p class={`${QUIET} tw:mt-2 tw:mb-0`}>
        <a href={linesPage(search)}>Every error in the last 24 hours</a>
      </p>
    </section>
  );
}

function AskBar({ asked, isReading }: { asked: RequestAsked; isReading: boolean }) {
  const [id, setId] = useState(asked.id);
  useEffect(() => setId(asked.id), [asked.id]);
  const follow = (wanted: RequestAsked) => {
    if (wanted.id.trim()) location.hash = requestPage({ ...wanted, id: wanted.id.trim() });
  };
  return (
    <form
      class={`${FL_SEARCH} aa-lg-ask`}
      aria-label="Follow a request"
      onSubmit={(event) => {
        event.preventDefault();
        follow(id.trim() === asked.id ? asked : { ...asked, id, at: "", group: "" });
      }}
    >
      <input
        type="search"
        value={id}
        placeholder="A request ID, a trace ID, or any ID your services write in their logs"
        aria-label="The request's ID"
        onInput={(event) => setId(event.currentTarget.value)}
      />
      <button type="submit" class={RUN} disabled={isReading}>
        <Icon of={Route} /> Follow
      </button>
      {asked.at ? (
        <button
          type="button"
          class={GHOST}
          title="Look through the last 24 hours instead"
          onClick={() => follow({ ...asked, at: "", group: "" })}
        >
          {`Around ${lineTime(asked.at, new Date())}. Look wider`}
        </button>
      ) : (
        <TimePicker
          id="aa-lg-request-time"
          value={asked.window}
          onPick={(window) => {
            location.hash = requestPage({ ...asked, id: id.trim(), window });
          }}
          disabled={isReading}
        />
      )}
    </form>
  );
}

export function RequestTab(props: { args: Record<string, string>; onRegion: (region: string) => void }) {
  const { args, onRegion } = props;
  const key = JSON.stringify(args);
  const asked = useMemo(() => requestFromArgs(args, new Date()), [key]);
  const { data, error, reading } = useRead<TracePage>(asked.id ? traceAddress(asked, new Date()) : null);
  useEffect(() => {
    if (data) onRegion(data.region);
  }, [data]);
  return (
    <>
      <AskBar asked={asked} isReading={reading} />
      {asked.id ? null : <FailedLately />}
      {error ? <Trouble>{`Couldn't follow it: ${error}`}</Trouble> : null}
      {asked.id && reading ? <Waiting service="cloudwatch_logs">Following it through the log groups…</Waiting> : null}
      {data && !reading ? <Traced key={data.id + data.read_at} page={data} /> : null}
    </>
  );
}
