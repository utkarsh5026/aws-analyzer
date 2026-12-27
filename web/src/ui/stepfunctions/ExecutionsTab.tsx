/**
 * The Executions tab of a state machine's page (GET /api/stepfunctions/executions/<machine>?days=,
 * server/sfn_executions.py): how its executions went in one sentence, their numbers in one strip, every execution as
 * a dot by when it started and how long it took (a log scale, so a 200 ms run and a 2 hour one both show), then the
 * list beside the execution picked, inspected whole (ExecutionInspector). Chips by outcome and a search narrow the
 * list; j and k step through it, o opens the one picked in a tab of its own. The execution (execution=), its view (view=), its step (step=), the chip (status=)
 * and the search (q=) are in the address, so a link opens on the same execution and step.
 */

import { Search } from "lucide-preact";
import { useLayoutEffect, useState } from "preact/hooks";
import type { MachinePage, PageExecution, ExecutionsTab as Tab } from "../../api/stepfunctions";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import { type DayWindow, daysWords, windowEnd } from "../../lib/dayWindow";
import { executionPage } from "../../lib/executionPage";
import {
  chartDots,
  chipCounts,
  type Dot,
  dayTicks,
  EXECUTIONS_TAB,
  executionAddress,
  executionsAddress,
  filterExecutions,
  isUnsuccessful,
  pickedExecution,
  STATUS_CHIPS,
  startedWords,
  stepThrough,
  timeRange,
  timeTicks,
  tookSeconds,
  tookShare,
  yOfSeconds,
} from "../../lib/executions";
import { machinePage, secondsWords, shareWords, statusWords } from "../../lib/machinePage";
import { openInNewTab } from "../../state";
import { Icon } from "../Icon";
import { WithoutInvestigate } from "../investigate/Investigations";
import { CHIP, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Counted, STRIP, Stat, VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { useWidth } from "../useWidth";
import { ExecutionInspector, type FixPlace } from "./ExecutionInspector";
import { StatusPill } from "./ExecutionParts";

const CHART_HEIGHT = 170;
const AXIS_LEFT = 52;
const AXIS_BOTTOM = 22;
const PAD_TOP = 8;
const PAD_RIGHT = 12;
const SHOWN_AT_FIRST = 80;
const PERCENT = 100;

const SEARCH = [
  "aa-sfn-search tw:flex tw:items-center tw:gap-2 tw:py-[5px] tw:px-2.5 tw:border tw:border-line-2 tw:rounded-[7px]",
  "tw:bg-surface tw:text-muted tw:focus-within:border-accent",
  "tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:border-0 tw:[&_input]:bg-transparent",
  "tw:[&_input]:[font:inherit] tw:[&_input]:text-ink tw:[&_input]:outline-none",
].join(" ");
const ROW = [
  "aa-sfn-exec tw:grid tw:grid-cols-[minmax(0,1fr)_92px] tw:gap-x-3 tw:gap-y-0.5 tw:items-center tw:w-full",
  "tw:py-2 tw:px-3.5 tw:border-0 tw:border-t tw:border-line tw:bg-transparent tw:text-left tw:text-ink",
  "tw:[font:inherit] tw:text-[.82rem] tw:cursor-pointer tw:hover:bg-paper tw:[&.aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:[box-shadow:inset_3px_0_0_var(--accent)]",
].join(" ");
const TOOK = [
  "aa-sfn-took tw:relative tw:h-1.5 tw:rounded-[3px] tw:bg-paper-2",
  "tw:[&>i]:absolute tw:[&>i]:inset-y-0 tw:[&>i]:left-0 tw:[&>i]:rounded-[3px] tw:[&>i]:bg-ok tw:[&>i]:opacity-70",
  "tw:[&.aa-t-bad>i]:bg-bad tw:[&.aa-t-bad>i]:opacity-90 tw:[&.aa-t-warn>i]:bg-warn tw:[&.aa-t-run>i]:bg-accent",
].join(" ");
const DOT_FILL: Record<string, string> = {
  bad: "var(--bad)",
  warn: "var(--warn)",
  run: "var(--accent)",
  ok: "var(--ok)",
};

interface Picks {
  days: DayWindow;
  view: string;
  step: string;
  other: string;
  set: (change: { view?: string; step?: string; execution?: string; other?: string }) => void;
}

function Strip({ tab }: { tab: Tab }) {
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label={`Executions, ${daysWords(tab)}`}>
        <dd>
          <Counted value={tab.total} format={(value) => Math.round(value).toLocaleString("en-US")} />
          <small>{tab.truncated ? "the newest" : "read"}</small>
        </dd>
      </Stat>
      {tab.total ? (
        <Stat label="Didn't succeed" tone={tab.unsuccessful ? "bad" : ""}>
          <dd>
            <Counted value={tab.unsuccessful} format={(value) => Math.round(value).toLocaleString("en-US")} />
            <small>{shareWords(tab.unsuccessful / Math.max(1, tab.total))}</small>
          </dd>
        </Stat>
      ) : null}
      {tab.running ? (
        <Stat label="Running now">
          <dd>{tab.running.toLocaleString("en-US")}</dd>
        </Stat>
      ) : null}
      {tab.median !== null ? (
        <>
          <Stat label="Typical execution">
            <dd>
              {secondsWords(tab.median)}
              <small>median</small>
            </dd>
          </Stat>
          <Stat label="95% finish within">
            <dd>{secondsWords(tab.p95)}</dd>
          </Stat>
          <Stat label="Slowest">
            <dd>{secondsWords(tab.longest)}</dd>
          </Stat>
        </>
      ) : null}
    </dl>
  );
}

function Tip({ dot, width }: { dot: Dot; width: number }) {
  const execution = dot.execution;
  const onRight = dot.x > width - 220;
  return (
    <div
      class="aa-sfn-tip tw:absolute tw:pointer-events-none tw:z-2 tw:py-1.5 tw:px-2.5 tw:rounded-lg tw:border tw:border-line tw:bg-surface tw:shadow-md tw:text-[.78rem] tw:whitespace-nowrap"
      style={{
        left: `${AXIS_LEFT + dot.x + (onRight ? -12 : 12)}px`,
        top: `${PAD_TOP + dot.y - 10}px`,
        transform: onRight ? "translateX(-100%)" : "",
      }}
    >
      <b class="tw:font-mono tw:block">{execution.name}</b>
      <span class="tw:text-muted">
        {`${statusWords(execution.status)} · ${secondsWords(tookSeconds(execution, Date.now()))} · ${startedWords(execution.start)}`}
      </span>
    </div>
  );
}

function Chart(props: { tab: Tab; picked: PageExecution | undefined; onPick: (execution: PageExecution) => void }) {
  const { tab, picked, onPick } = props;
  const [box, width] = useWidth<HTMLDivElement>();
  const [pointed, setPointed] = useState<Dot | null>(null);
  const now = windowEnd(tab.until, Date.parse(tab.read_at));
  const plotWidth = Math.max(0, width - AXIS_LEFT - PAD_RIGHT);
  const plotHeight = CHART_HEIGHT - PAD_TOP - AXIS_BOTTOM;
  const dots = chartDots(tab.executions, { width: plotWidth, height: plotHeight, days: tab.days, now });
  const ordered = [...dots].sort((a, b) => (a.tone === "ok" ? 0 : 1) - (b.tone === "ok" ? 0 : 1));
  const range = timeRange(tab.executions, now);
  const typical = tab.median !== null ? yOfSeconds(tab.median, range, plotHeight) : null;
  return (
    <section class={`${OV_PANEL} aa-sfn-scatter ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Every execution">
      <div class={OV_PANEL_HEAD}>
        <h2>Every execution: when it started, how long it took</h2>
        <span>a dot each · red didn't succeed · orange running · click one to inspect it</span>
      </div>
      <div
        ref={box}
        class="tw:relative"
        style={{ height: `${CHART_HEIGHT}px` }}
        role="img"
        aria-label={`${tab.executions.length} executions over ${daysWords(tab)} by how long each took`}
      >
        {width ? (
          <svg width={width} height={CHART_HEIGHT} aria-hidden="true" class="tw:block tw:overflow-visible">
            <g transform={`translate(${AXIS_LEFT} ${PAD_TOP})`}>
              {timeTicks(range, plotHeight).map((tick) => (
                <g key={tick.label}>
                  <line x1={0} x2={plotWidth} y1={tick.at} y2={tick.at} stroke="var(--line)" stroke-dasharray="2 4" />
                  <text x={-8} y={tick.at + 3.5} text-anchor="end" class="tw:fill-muted tw:text-[10.5px]">
                    {tick.label}
                  </text>
                </g>
              ))}
              {dayTicks(tab.days, now, plotWidth).map((tick) => (
                <text
                  key={tick.label}
                  x={tick.at}
                  y={plotHeight + 16}
                  text-anchor="middle"
                  class="tw:fill-muted tw:text-[10.5px]"
                >
                  {tick.label}
                </text>
              ))}
              <line x1={0} x2={plotWidth} y1={plotHeight} y2={plotHeight} stroke="var(--line-2)" />
              {typical !== null ? (
                <g>
                  <line
                    x1={0}
                    x2={plotWidth}
                    y1={typical}
                    y2={typical}
                    stroke="var(--accent)"
                    stroke-opacity={0.55}
                    stroke-dasharray="5 4"
                    pathLength={1}
                    class="tw:motion-safe:[animation:aa-draw_1s_ease-out_both]"
                  />
                  <text x={4} y={typical - 5} class="tw:fill-accent tw:text-[10.5px]">
                    {`typical ${secondsWords(tab.median)}`}
                  </text>
                </g>
              ) : null}
              {ordered.map((dot, index) => {
                const isPicked = dot.execution.arn === picked?.arn;
                return (
                  // biome-ignore lint/a11y/noStaticElementInteractions: a dot is the pointer's shortcut; the list beside the chart is the keyboard's way to pick an execution.
                  <circle
                    key={dot.execution.arn}
                    cx={dot.x}
                    cy={dot.y}
                    r={isPicked ? 6 : dot.tone === "ok" ? 3.5 : 4.5}
                    fill={DOT_FILL[dot.tone] ?? "var(--muted)"}
                    fill-opacity={dot.tone === "ok" ? 0.55 : 0.9}
                    stroke={isPicked ? "var(--ink)" : "var(--surface)"}
                    stroke-width={isPicked ? 2 : 1}
                    class="aa-sfn-scatter-dot tw:cursor-pointer tw:[transform-box:fill-box] tw:origin-center tw:motion-safe:[animation:aa-rise_.4s_both]"
                    style={{ animationDelay: `${Math.min(index, 80) * 6}ms` }}
                    onMouseEnter={() => setPointed(dot)}
                    onMouseLeave={() => setPointed(null)}
                    onClick={() => onPick(dot.execution)}
                  />
                );
              })}
            </g>
          </svg>
        ) : null}
        {pointed ? <Tip dot={pointed} width={plotWidth} /> : null}
      </div>
    </section>
  );
}

function ExecutionRow(props: { execution: PageExecution; isOn: boolean; longest: number; onPick: () => void }) {
  const { execution, isOn, longest, onPick } = props;
  const now = Date.now();
  const share = tookShare(execution, longest, now);
  const tone = isUnsuccessful(execution.status) ? (execution.status === "ABORTED" ? "warn" : "bad") : "";
  return (
    <button type="button" class={`${ROW}${isOn ? " aa-on" : ""}`} aria-pressed={isOn} onClick={onPick}>
      <span class="tw:flex tw:items-center tw:gap-2 tw:min-w-0">
        <StatusPill status={execution.status} />
        <span class="tw:font-mono tw:text-[.8rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          {execution.name}
        </span>
      </span>
      <span class="tw:text-right tw:text-muted tw:text-[.76rem] tw:[font-variant-numeric:tabular-nums]">
        {startedWords(execution.start, now)}
      </span>
      <span class={`${TOOK} aa-t-${tone || (execution.status === "RUNNING" ? "run" : "ok")}`}>
        <i style={{ width: `${share * PERCENT}%` }} />
      </span>
      <span class="tw:text-right tw:text-[.76rem] tw:[font-variant-numeric:tabular-nums]">
        {secondsWords(tookSeconds(execution, now))}
      </span>
      {execution.error ? (
        <span class="tw:col-span-2 tw:text-bad tw:text-[.74rem] tw:font-mono tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          {execution.error}
        </span>
      ) : null}
    </button>
  );
}

function Filters(props: {
  tab: Tab;
  chip: string;
  text: string;
  onChip: (chip: string) => void;
  onText: (text: string) => void;
}) {
  const counts = chipCounts(props.tab.executions);
  return (
    <div class="aa-sfn-filters tw:flex tw:flex-col tw:gap-2 tw:p-3 tw:border-b tw:border-line">
      <label class={SEARCH}>
        <Icon of={Search} size={14} />
        <input
          type="search"
          value={props.text}
          placeholder="Search a name, status or error…"
          aria-label="Search the executions"
          onInput={(event) => props.onText((event.target as HTMLInputElement).value)}
        />
      </label>
      <div class="tw:flex tw:flex-wrap tw:gap-1.5">
        {STATUS_CHIPS.filter((chip) => chip.key === "all" || counts[chip.key]).map((chip) => (
          <button
            key={chip.key}
            type="button"
            class={`${CHIP}${chip.key === props.chip ? " aa-on" : ""}${chip.key === "failed" ? " aa-kb-chip-bad" : ""} tw:text-[.78rem]! tw:py-0.5! tw:px-2.5!`}
            aria-pressed={chip.key === props.chip}
            onClick={() => props.onChip(chip.key)}
          >
            {chip.label}
            <small class="tw:opacity-70">{counts[chip.key] ?? 0}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function List(props: {
  tab: Tab;
  kept: PageExecution[];
  picked: PageExecution | undefined;
  chip: string;
  text: string;
  onChip: (chip: string) => void;
  onText: (text: string) => void;
  onPick: (execution: PageExecution) => void;
}) {
  const { tab, kept, picked } = props;
  const [shown, setShown] = useState(SHOWN_AT_FIRST);
  const now = Date.now();
  const longest = Math.max(0, ...kept.map((execution) => tookSeconds(execution, now)));
  return (
    <div class="aa-sfn-list tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-hidden tw:sticky tw:top-3">
      <Filters tab={tab} chip={props.chip} text={props.text} onChip={props.onChip} onText={props.onText} />
      <div class="tw:max-h-[min(760px,calc(100vh-180px))] tw:overflow-auto">
        {kept.slice(0, shown).map((execution) => (
          <ExecutionRow
            key={execution.arn}
            execution={execution}
            isOn={execution.arn === picked?.arn}
            longest={longest}
            onPick={() => props.onPick(execution)}
          />
        ))}
        <div class="tw:py-2.5 tw:px-3.5 tw:border-t tw:border-line tw:text-center tw:text-muted tw:text-[.78rem]">
          {kept.length > shown ? (
            <button type="button" class={CHIP} onClick={() => setShown(shown + SHOWN_AT_FIRST)}>
              {`Show ${Math.min(SHOWN_AT_FIRST, kept.length - shown)} more of ${kept.length - shown}`}
            </button>
          ) : kept.length ? (
            tab.truncated ? (
              `The newest ${tab.executions.length.toLocaleString("en-US")} are listed; pick a shorter window for the rest.`
            ) : (
              "That's every one in the window."
            )
          ) : (
            "No execution matches: clear the search or pick All."
          )}
        </div>
      </div>
    </div>
  );
}

function useSteppingKeys(
  list: PageExecution[],
  picked: PageExecution | undefined,
  pick: (execution: PageExecution) => void,
  open: (execution: PageExecution) => void,
) {
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping = target?.closest("input, textarea, select, [contenteditable]");
      if (isTyping || event.metaKey || event.ctrlKey || event.altKey || !picked) return;
      if (event.key === "o") {
        event.preventDefault();
        open(picked);
        return;
      }
      const by = event.key === "j" ? 1 : event.key === "k" ? -1 : 0;
      const next = by ? stepThrough(list, picked, by) : undefined;
      if (next) {
        event.preventDefault();
        pick(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [list, picked]);
}

function Body(props: { tab: Tab; page: MachinePage; args: Record<string, string>; fixPlace: FixPlace }) {
  const { tab, page, args, fixPlace } = props;
  const [chip, setChip] = useState(args.status || "all");
  const [text, setText] = useState(args.q ?? "");
  const kept = filterExecutions(tab.executions, chip, text);
  const picked = pickedExecution(kept, args.execution ?? "") ?? pickedExecution(tab.executions, args.execution ?? "");
  const go = (change: Record<string, string>) => {
    const options: Record<string, string> = {
      execution: args.execution ?? "",
      view: args.view ?? "",
      step: args.step ?? "",
      other: change.execution ? "" : (args.other ?? ""),
      status: chip === "all" ? "" : chip,
      q: text,
      ...change,
    };
    const filled = Object.fromEntries(Object.entries(options).filter(([, value]) => value));
    location.replace(machinePage(page.machine.name, EXECUTIONS_TAB, page, filled));
  };
  const pick = (execution: PageExecution) => go({ execution: execution.name, step: "" });
  useSteppingKeys(kept, picked, pick, (execution) =>
    openInNewTab(executionPage(page.machine.name, execution, args.step, page)),
  );
  const picks: Picks = {
    days: tab,
    view: args.view || "steps",
    step: args.step ?? "",
    other: args.other ?? "",
    set: (change) => go(Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined))),
  };
  return (
    <>
      {tab.executions.length ? <Chart tab={tab} picked={picked} onPick={pick} /> : null}
      {tab.executions.length ? (
        <div
          class={`aa-sfn-execs tw:grid tw:grid-cols-[360px_minmax(0,1fr)] tw:gap-4.5 tw:items-start ${OV_ENTER}`}
          style={{ "--aa-step": 3 }}
        >
          <List
            tab={tab}
            kept={kept}
            picked={picked}
            chip={chip}
            text={text}
            onChip={(next) => {
              setChip(next);
              go({ status: next === "all" ? "" : next });
            }}
            onText={(next) => {
              setText(next);
              go({ q: next });
            }}
            onPick={pick}
          />
          {picked ? (
            <WithoutInvestigate>
              <ExecutionInspector
                machine={page.machine.name}
                address={executionAddress(page.machine.arn, picked)}
                graph={page.graph}
                before={stepThrough(kept, picked, -1)}
                after={stepThrough(kept, picked, 1)}
                picks={picks}
                fixPlace={fixPlace}
              />
            </WithoutInvestigate>
          ) : null}
        </div>
      ) : null}
      {tab.note ? <p class={QUIET}>{tab.note}</p> : null}
      <p class={QUIET}>
        {`${tab.source === "logs" ? "Read from its log group" : "Read from ListExecutions"} ${readAgo(tab.read_at)}.`}
      </p>
    </>
  );
}

/** The Executions tab of the state machine `page` is about, over its days. */
export function ExecutionsTab(props: {
  page: MachinePage;
  args: Record<string, string>;
  readings: number;
  offered: Set<string>;
  pageFor: (action: Action) => string | null;
  labelFor: (action: Action) => string;
}) {
  const { page, args, readings } = props;
  const base = executionsAddress(page.machine.name, page);
  const read = useRead<Tab>(readings ? `${base}&refresh=true&n=${readings}` : base);
  const tab = read.data;
  if (!page.machine.keeps_history) {
    return (
      <p class={QUIET}>
        It's an Express workflow with logging off, so its executions aren't kept anywhere to read. Turn on logging (ALL,
        with execution data) to see them here.
      </p>
    );
  }
  return (
    <>
      {read.error ? <Trouble>{`Couldn't read its executions: ${read.error}`}</Trouble> : null}
      {!tab && read.reading ? <Waiting service="stepfunctions">Reading its executions…</Waiting> : null}
      {tab ? (
        <>
          <VerdictPanel verdict={tab.verdict} links={[]} />
          <Strip tab={tab} />
          <Body
            key={tab.read_at}
            tab={tab}
            page={page}
            args={args}
            fixPlace={{ offered: props.offered, pageFor: props.pageFor, labelFor: props.labelFor }}
          />
        </>
      ) : null}
    </>
  );
}
