/**
 * The Failures tab of a state machine's page (GET /api/stepfunctions/failures/<machine>?days=,
 * server/sfn_failures.py): the kind of failure to start with in one sentence, the numbers in one strip, executions a
 * day above a lane per cause with a dot per failed execution and a line at each deploy, then the causes as a list
 * beside the picked one: its error, what to do step by step, the Retry rule to paste when one would help, the Lambda
 * run behind the newest, the executions behind it and the commands that redrive them, to copy. The cause picked is in
 * the address (cause=).
 */

import { ArrowRight, ExternalLink } from "lucide-preact";
import type {
  ChangeMark,
  FailedExecution,
  FailureCase,
  MachineDay,
  MachinePage,
  FailuresTab as Tab,
} from "../../api/stepfunctions";
import { changedAgo } from "../../lib/ago";
import { lambdaRunRoute, wholePercent } from "../../lib/apiTabs";
import type { DayWindow } from "../../lib/dayWindow";
import { executionPage } from "../../lib/executionPage";
import { dayTicks, EXECUTIONS_TAB, startedWords } from "../../lib/executions";
import {
  chartWindow,
  daySpan,
  failureRoute,
  failuresAddress,
  pickedCase,
  placeIn,
  redriveCommands,
} from "../../lib/failures";
import { failureIssue, type Issue } from "../../lib/investigate";
import { machinePage, secondsWords, shareWords } from "../../lib/machinePage";
import { asksOf } from "../../lib/nimAnswers";
import { functionPage } from "../../lib/pages";
import { AXIS, Command, MONO, PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { Icon } from "../Icon";
import { InvestigateOne } from "../investigate/Investigations";
import { B_NOTE, OV_ENTER, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { CAUSE, LAMBDA, RANK, RUN, STATE } from "../overview/causeLook";
import { BUTTON, Counted, GROUP, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { useWidth } from "../useWidth";
import { StatusPill } from "./ExecutionParts";

const LABEL_WIDTH = 240;
const RIGHT = 34;
const BARS_TOP = 22;
const BARS_HEIGHT = 40;
const LANES_TOP = BARS_TOP + BARS_HEIGHT + 14;
const LANE = 40;
const AXIS_ROOM = 26;
const DOT = 5.5;
const LABEL_CHARS = 34;
const EXECUTIONS_SHOWN = 8;
const MS_PER_DAY = 86_400_000;

const LAYOUT = "aa-sfn-failures tw:grid tw:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] tw:gap-4.5 tw:items-start";
const EXECUTION = [
  "aa-sfn-failed tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto_auto_16px] tw:gap-3 tw:items-center tw:py-[7px] tw:px-1",
  "tw:border-b tw:border-line tw:text-[.8rem] tw:text-ink! tw:no-underline tw:hover:bg-paper",
].join(" ");

function clipped(text: string): string {
  return text.length > LABEL_CHARS ? `${text.slice(0, LABEL_CHARS - 1)}…` : text;
}

function laneColour(failure: FailureCase): string {
  return failure.is_recent ? "var(--bad)" : "var(--warn)";
}

function Strip({ tab }: { tab: Tab }) {
  const recent = tab.cases.filter((each) => each.is_recent).length;
  const newest = tab.cases.flatMap((each) => each.executions).sort(byNewest)[0];
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Didn't succeed" tone="bad">
        <dd>
          <Counted value={tab.unsuccessful} format={whole} />
          <small>{failedShare(tab)}</small>
        </dd>
      </Stat>
      <Stat label="Causes">
        <dd>
          {tab.cases.length}
          <small>{`${recent} seen in the last day`}</small>
        </dd>
      </Stat>
      <Stat label="Newest failure">
        <dd>
          {changedAgo(newest?.start ?? null) || "—"}
          <small>{newest?.name ?? ""}</small>
        </dd>
      </Stat>
      <Stat label="Can be redriven">
        <dd>
          <Counted value={tab.redrivable} format={whole} />
          <small>{`of the ${tab.failed} read`}</small>
        </dd>
      </Stat>
    </dl>
  );
}

function byNewest(one: FailedExecution, other: FailedExecution): number {
  return (other.start ?? "").localeCompare(one.start ?? "");
}

function failedShare(tab: Tab): string {
  return tab.started ? `${shareWords(tab.unsuccessful / tab.started)} of ${tab.started.toLocaleString("en-US")}` : "";
}

interface Scale {
  window: [number, number];
  right: number;
  at: (share: number) => number;
}

function DayBars({ daily, scale }: { daily: MachineDay[]; scale: Scale }) {
  const top = Math.max(1, ...daily.map((day) => day.started));
  const base = BARS_TOP + BARS_HEIGHT;
  return (
    <g>
      <text x="0" y={BARS_TOP + 14} class="tw:font-semibold" style={{ fill: "var(--ink)" }}>
        Every execution
      </text>
      <text x="0" y={BARS_TOP + 28}>
        a UTC day each, from CloudWatch
      </text>
      {daily.map((day) => {
        const [from, until] = daySpan(scale.window, day);
        const left = scale.at(from) + 1.5;
        const width = Math.max(1, scale.at(until) - scale.at(from) - 3);
        const all = (day.started / top) * BARS_HEIGHT;
        const bad = day.unsuccessful ? Math.max(2, (day.unsuccessful / top) * BARS_HEIGHT) : 0;
        return (
          <g key={day.day}>
            <title>{`${day.day}: ${day.started.toLocaleString("en-US")} started, ${day.unsuccessful.toLocaleString("en-US")} didn't succeed`}</title>
            <rect x={left} y={base - all} width={width} height={all} rx="2" fill="var(--paper-2)" />
            <rect x={left} y={base - bad} width={width} height={bad} rx="1" fill="var(--bad)" opacity=".8" />
          </g>
        );
      })}
    </g>
  );
}

function Lane(props: { failure: FailureCase; index: number; isOn: boolean; scale: Scale; onPick: () => void }) {
  const { failure, index, isOn, scale, onPick } = props;
  const y = LANES_TOP + index * LANE + LANE / 2;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a lane is the pointer's shortcut; the list under the chart is the keyboard's way to pick a cause.
    <g class="aa-sfn-lane tw:cursor-pointer" onClick={onPick}>
      <rect
        x="-6"
        y={y - LANE / 2 + 2}
        width={scale.right + RIGHT + 6}
        height={LANE - 4}
        rx="7"
        fill={isOn ? "var(--accent-soft)" : "transparent"}
      />
      <line x1={LABEL_WIDTH} x2={scale.right} y1={y} y2={y} stroke="var(--line-2)" stroke-dasharray="2 4" />
      <text x="2" y={y - 2} class="tw:font-semibold" style={{ fill: "var(--ink)" }}>
        {clipped(failure.state)}
      </text>
      <text x="2" y={y + 12}>
        {clipped(failure.error)}
      </text>
      {failure.executions.map((execution, order) =>
        execution.start ? (
          <circle
            key={execution.arn}
            cx={scale.at(placeIn(scale.window, Date.parse(execution.start)))}
            cy={y}
            r={DOT}
            fill={laneColour(failure)}
            stroke="var(--surface)"
            stroke-width="1.5"
            class="tw:motion-safe:[animation:aa-rise_.4s_both]"
            style={{ animationDelay: `${200 + order * 12}ms` }}
          >
            <title>{`${execution.name} · ${startedWords(execution.start)}`}</title>
          </circle>
        ) : null,
      )}
      <text
        x={scale.right + RIGHT - 6}
        y={y + 4}
        text-anchor="end"
        class="tw:font-semibold"
        style={{ fill: "var(--ink)" }}
      >
        {failure.count}
      </text>
    </g>
  );
}

function ChangeLine({ change, scale, bottom }: { change: ChangeMark; scale: Scale; bottom: number }) {
  const x = scale.at(placeIn(scale.window, Date.parse(change.when)));
  const isSuspect = Boolean(change.suspect_of);
  const colour = isSuspect ? "var(--accent)" : "var(--muted)";
  const isNearEnd = x > scale.right - 160;
  return (
    <g>
      <title>{`${change.words}, ${startedWords(change.when)}`}</title>
      <line x1={x} x2={x} y1={14} y2={bottom} stroke={colour} stroke-width="1.5" stroke-dasharray="4 3" />
      <circle cx={x} cy={10} r="3.5" fill={colour} />
      {isSuspect ? (
        <text x={x + (isNearEnd ? -8 : 8)} y={14} text-anchor={isNearEnd ? "end" : "start"} style={{ fill: colour }}>
          {change.words}
        </text>
      ) : null}
    </g>
  );
}

function Chart(props: { tab: Tab; picked: FailureCase; onPick: (failure: FailureCase) => void }) {
  const { tab, picked, onPick } = props;
  const [box, width] = useWidth<HTMLDivElement>();
  const window = chartWindow(tab);
  const right = Math.max(LABEL_WIDTH + 1, width - RIGHT);
  const plot = right - LABEL_WIDTH;
  const scale: Scale = { window, right, at: (share) => LABEL_WIDTH + share * plot };
  const bottom = LANES_TOP + tab.cases.length * LANE;
  const height = bottom + AXIS_ROOM;
  const days = (window[1] - window[0]) / MS_PER_DAY;
  return (
    <section class={`${PANEL} aa-sfn-lanes ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="When they failed">
      <div class={PANEL_HEAD}>
        <h2>When they failed, by cause</h2>
        <span>a dot is one execution · red failed in the last day · a dashed line is a deploy</span>
      </div>
      <div ref={box} class={AXIS} style={{ height: `${height}px` }}>
        {width ? (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label="Failed executions over time, a lane per cause"
            class="tw:block tw:overflow-visible"
          >
            {tab.daily.length ? <DayBars daily={tab.daily} scale={scale} /> : null}
            {tab.cases.map((failure, index) => (
              <Lane
                key={failure.key}
                failure={failure}
                index={index}
                isOn={failure.key === picked.key}
                scale={scale}
                onPick={() => onPick(failure)}
              />
            ))}
            {tab.changes.map((change) => (
              <ChangeLine key={`${change.when}|${change.name}`} change={change} scale={scale} bottom={bottom} />
            ))}
            {dayTicks(days, window[1], plot).map((tick) => (
              <text key={tick.label} x={LABEL_WIDTH + tick.at} y={height - 4} text-anchor="middle">
                {tick.label}
              </text>
            ))}
          </svg>
        ) : null}
      </div>
    </section>
  );
}

function CauseLine(props: { failure: FailureCase; rank: number; isOn: boolean; onPick: () => void }) {
  const { failure, rank, isOn, onPick } = props;
  const live = failure.is_recent ? " aa-live" : "";
  return (
    <button
      type="button"
      class={`aa-sfn-cause tw:grid-cols-[26px_minmax(0,1fr)_auto] ${CAUSE}${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      onClick={onPick}
    >
      <span class={`${RANK}${live}`}>{rank}</span>
      <span class="tw:min-w-0">
        <b class="tw:font-semibold tw:[overflow-wrap:anywhere]">{failure.title}</b>
        <span class="tw:block tw:text-muted tw:text-[.78rem] tw:mt-0.5 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          {failure.cause || failure.function || "no cause given"}
        </span>
        <span class="tw:block tw:-ml-1.5 tw:mt-1">
          <span class={`${STATE}${live}`}>
            {failure.is_recent ? "in the last day" : `last ${changedAgo(failure.times[0] ?? null) || "—"}`}
          </span>
        </span>
      </span>
      <span class="tw:text-right tw:text-[1.05rem] tw:font-semibold tw:[font-variant-numeric:tabular-nums]">
        {failure.count}
        <small class="tw:block tw:text-[.72rem] tw:font-normal tw:text-muted">{wholePercent(failure.share)}</small>
      </span>
    </button>
  );
}

function LambdaBox({ failure }: { failure: FailureCase }) {
  const { function: name, request_id: request } = failure;
  if (!name) return null;
  return (
    <div class={RUN}>
      <span class={LAMBDA} aria-hidden="true">
        λ
      </span>
      <div class="tw:min-w-0">
        <b class="tw:font-semibold">{request ? "The run behind the newest" : "The function it stopped in"}</b>
        <small class={`tw:block tw:text-muted tw:mt-0.5 ${MONO} tw:break-all`}>
          {request ? `${name} · ${request}` : name}
        </small>
      </div>
      <a class={BUTTON} href={request ? lambdaRunRoute(name, request) : functionPage(name, "errors")}>
        {request ? "Read its log" : "Its errors"}
        <Icon of={ExternalLink} size={13} />
      </a>
    </div>
  );
}

function Executions({ failure, machine, days }: { failure: FailureCase; machine: string; days: DayWindow }) {
  const shown = failure.executions.slice(0, EXECUTIONS_SHOWN);
  const left = failure.executions.length - shown.length;
  return (
    <>
      <h4 class={`${GROUP} tw:mt-4`}>{failure.count === 1 ? "The execution" : "The executions, newest first"}</h4>
      <div class="tw:border-t tw:border-line">
        {shown.map((execution) => (
          <a key={execution.arn} class={EXECUTION} href={executionPage(machine, execution, "", days)}>
            <StatusPill status={execution.status} />
            <span class={`${MONO} tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap`}>{execution.name}</span>
            <span class="tw:text-muted">{startedWords(execution.start)}</span>
            <span class="tw:text-right tw:[font-variant-numeric:tabular-nums]">{secondsWords(execution.seconds)}</span>
            <Icon of={ArrowRight} size={13} />
          </a>
        ))}
      </div>
      {left ? (
        <p class={`${QUIET} tw:mb-0`}>
          {`${left} more: `}
          <a href={machinePage(machine, EXECUTIONS_TAB, days, { status: "failed", q: failure.error })}>
            find them in Executions
          </a>
        </p>
      ) : null}
    </>
  );
}

interface CauseDetailProps {
  failure: FailureCase;
  machine: string;
  days: DayWindow;
  /** Every cause as a problem to look into, and this one's number among them, from 1. */
  issues: Issue[];
  number: number;
}

function CauseDetail({ failure, machine, days, issues, number }: CauseDetailProps) {
  const redrive = redriveCommands(failure);
  return (
    <section class={`${PANEL} aa-sfn-cause-detail`} aria-label={failure.title}>
      <div class={PANEL_HEAD}>
        <h2>{failure.title}</h2>
        <span class="tw:whitespace-nowrap">{`${failure.count} execution${failure.count === 1 ? "" : "s"}`}</span>
      </div>
      {failure.cause ? (
        <pre class="aa-sfn-cause-text tw:mt-0 tw:mb-3.5 tw:py-2.5 tw:px-3 tw:rounded-lg tw:bg-bad-soft tw:font-mono tw:text-[.78rem] tw:leading-[1.55] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">
          {failure.cause}
        </pre>
      ) : null}
      <div class="tw:mb-3.5">
        <InvestigateOne issues={issues} clicked={number} />
      </div>
      <h4 class={GROUP}>What to do</h4>
      <ol class="tw:m-0 tw:pl-[18px] tw:text-[.88rem] tw:leading-[1.6] tw:[&>li+li]:mt-1">
        {failure.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {failure.retry_rule ? (
        <>
          <h4 class={`${GROUP} tw:mt-4`}>{`A Retry rule for ${failure.state}`}</h4>
          <Command text={failure.retry_rule} />
        </>
      ) : null}
      <LambdaBox failure={failure} />
      <Executions failure={failure} machine={machine} days={days} />
      {redrive ? (
        <details class="aa-sfn-redrive tw:mt-3.5">
          <summary class="tw:cursor-pointer tw:text-[.84rem] tw:text-muted tw:mb-2">
            {failure.count === 1 ? "The command to redrive it, to copy" : "Commands to redrive them, to copy"}
          </summary>
          <Command text={redrive} />
        </details>
      ) : null}
    </section>
  );
}

function verdictLinks(failure: FailureCase | undefined, machine: string, days: DayWindow) {
  if (!failure)
    return [{ label: "Its executions", href: machinePage(machine, EXECUTIONS_TAB, days), isPrimary: false }];
  const newest = failure.executions[0];
  const links = [];
  if (failure.function && failure.request_id) {
    links.push({
      label: "Read the run behind the newest",
      href: lambdaRunRoute(failure.function, failure.request_id),
      isPrimary: true,
    });
  }
  if (newest) {
    links.push({
      label: "Open the newest execution",
      href: executionPage(machine, newest, "", days),
      isPrimary: !links.length,
    });
  }
  return links;
}

function Body({ tab, days, cause }: { tab: Tab; days: DayWindow; cause: string }) {
  const picked = pickedCase(tab.cases, cause);
  const issues = tab.cases.map(failureIssue);
  const pick = (failure: FailureCase) => location.replace(failureRoute(tab.machine, failure.key, days));
  return (
    <>
      <VerdictPanel
        verdict={tab.verdict}
        issues={issues}
        asks={tab.unsuccessful ? asksOf(tab.answers) : []}
        links={verdictLinks(tab.cases[0], tab.machine, days)}
      />
      {tab.notes.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-info`}>
          {note}
        </p>
      ))}
      {picked ? (
        <>
          <Strip tab={tab} />
          <Chart tab={tab} picked={picked} onPick={pick} />
          <div class={`${LAYOUT} ${OV_ENTER}`} style={{ "--aa-step": 3 }}>
            <section class={PANEL} aria-label="Why they failed">
              <div class={PANEL_HEAD}>
                <h2>Why they failed</h2>
                <span>the last day's first</span>
              </div>
              {tab.cases.map((failure, index) => (
                <CauseLine
                  key={failure.key}
                  failure={failure}
                  rank={index + 1}
                  isOn={failure.key === picked.key}
                  onPick={() => pick(failure)}
                />
              ))}
            </section>
            <CauseDetail
              key={picked.key}
              failure={picked}
              machine={tab.machine}
              days={days}
              issues={issues}
              number={tab.cases.indexOf(picked) + 1}
            />
          </div>
        </>
      ) : null}
      <p class={QUIET}>
        {tab.source === "logs"
          ? "Read from its log group, with CloudWatch's numbers."
          : "Read from each failed execution's history, with CloudWatch's numbers and the functions' versions."}
      </p>
    </>
  );
}

/** The Failures tab of the state machine `page` is about, over its days. */
export function FailuresTab(props: { page: MachinePage; args: Record<string, string>; readings: number }) {
  const { page, args, readings } = props;
  const base = failuresAddress(page.machine.name, page);
  const read = useRead<Tab>(
    page.machine.keeps_history ? (readings ? `${base}&refresh=true&n=${readings}` : base) : null,
  );
  if (!page.machine.keeps_history) {
    return (
      <p class={QUIET}>
        It's an Express workflow with logging off, so nothing says why an execution failed. Turn on logging (ERROR or
        ALL, with execution data) to see it here.
      </p>
    );
  }
  return (
    <>
      {read.error ? <Trouble>{`Couldn't read why it fails: ${read.error}`}</Trouble> : null}
      {!read.data && read.reading ? (
        <Waiting service="stepfunctions">Reading where each failed execution stopped…</Waiting>
      ) : null}
      {read.data ? <Body tab={read.data} days={page} cause={args.cause ?? ""} /> : null}
    </>
  );
}
