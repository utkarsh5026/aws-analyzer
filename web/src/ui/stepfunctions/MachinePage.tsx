/**
 * A Step Functions state machine's own page (`#/stepfunctions/@machine/order-pipeline`), drawn from the state machine
 * read once (GET /api/stepfunctions/machines/<machine>, server/sfn_pages.py). The Overview reads like the Lambda
 * function's and the API's pages: the verdict in one sentence with where to go next, its numbers in one strip,
 * executions a day, then its flow as a graph the way the console draws it, coloured by where executions stop, where the
 * time goes or the path one execution took (each read when picked: GET .../marks), with the state picked beside it,
 * what to fix, numbered, and its newest executions, what it calls and what it costs. Executions lists every execution
 * over the page's days beside the one picked, inspected whole (ExecutionsTab); Failures works through each
 * kind of failure (FailuresTab);
 * Definition is its Amazon States Language beside a list of its states (DefinitionTab); Start starts a new execution
 * (StartTab).
 */

import type { LucideIcon } from "lucide-preact";
import { FileCode, LayoutDashboard, List, ListChecks, Play, RotateCw, TriangleAlert } from "lucide-preact";
import { useRef, useState } from "preact/hooks";
import type { MachinePage as Page, PageMarks } from "../../api/stepfunctions";
import type { Service } from "../../api/types";
import { ActionsContext, copyText } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { DAY_LIMITS, DEFAULT_DAYS, daysOf, MOST_DAYS } from "../../lib/apiPage";
import { type DayWindow, dayLimits, dayQuery, daysWords, lastDays } from "../../lib/dayWindow";
import { EXECUTIONS_TAB } from "../../lib/executions";
import { monthlyMoney } from "../../lib/functionList";
import {
  BY_EXECUTION,
  BY_TIMINGS,
  COLOURINGS,
  colouringOf,
  DEFINITION_TAB,
  defaultColouring,
  drawnBox,
  FAILURES_TAB,
  failingAsks,
  MACHINE_TABS,
  MARK_WORDS,
  type MachineTab,
  machineLabelFor,
  machinePage,
  machinePageForAction,
  machineTabOf,
  machineVerdictLinks,
  marksAddress,
  OVERVIEW_TAB,
  PLAIN,
  pickableExecutions,
  START_TAB,
  STEPFUNCTIONS,
  secondsWords,
  shareWords,
  stateNamed,
  statusWords,
  usedMarks,
} from "../../lib/machinePage";
import type { ChartDay } from "../../lib/overview";
import type { Route } from "../../lib/route";
import { ServiceIcon } from "../bits";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { RateChart, RateLegend, Sparkline } from "../lambda/OverviewCharts";
import {
  B_NOTE,
  CRUMBS,
  GHOST,
  HEAD,
  OV,
  OV_ENTER,
  OV_PANEL,
  OV_PANEL_HEAD,
  PAGETABS,
  PAGETITLE,
  QUIET,
  SEG,
  STATUS,
} from "../look";
import { useGlide } from "../motion";
import { SmallTrouble, Trouble } from "../nim/Said";
import { Counted, Fixes, STRIP, Stat, VerdictPanel } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { FULL_WINDOW, useFullScreen } from "../useFullScreen";
import { useRead } from "../useRead";
import { WatchPageButton } from "../watch/WatchButton";
import { DefinitionTab } from "./DefinitionTab";
import type { FixPlace } from "./ExecutionInspector";
import { SFN_PICK } from "./ExecutionParts";
import { ExecutionsTab } from "./ExecutionsTab";
import { FailuresTab } from "./FailuresTab";
import { FlowGraph } from "./FlowGraph";
import { OverviewSide } from "./OverviewSide";
import { StartTab } from "./StartTab";
import { StatePanel } from "./StatePanel";
import { TimingsPanel } from "./TimingsPanel";
import { useMachineActions } from "./useMachineActions";
import { Waterfall } from "./Waterfall";

const PERCENT = 100;
const FAILING_SHARE = 0.001;

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  executions: List,
  [FAILURES_TAB]: TriangleAlert,
  [DEFINITION_TAB]: FileCode,
  [START_TAB]: Play,
};

interface Place {
  name: string;
  days: DayWindow;
}

function TabLink({ place, tab, isOn }: { place: Place; tab: MachineTab; isOn: boolean }) {
  const drawing = TAB_ICONS[tab.key] ?? ListChecks;
  const card: TipCard = {
    title: tab.label,
    icon: drawing,
    badge: isOn ? "Showing" : undefined,
    about: tab.about,
    shows: tab.shows,
    reads: tab.reads,
  };
  return (
    <WithTip card={card}>
      {(target) => (
        <a
          {...pointerHandlers(target)}
          aria-describedby={target.describedBy}
          href={machinePage(place.name, tab.key, place.days)}
          class={isOn ? "aa-on" : ""}
          aria-current={isOn ? "page" : undefined}
        >
          <Icon of={drawing} />
          {tab.label}
        </a>
      )}
    </WithTip>
  );
}

function TabBar({ place, picked }: { place: Place; picked: MachineTab }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${place.name}'s tabs`}>
      {MACHINE_TABS.map((tab) => (
        <TabLink key={tab.key} place={place} tab={tab} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

function StartedStat({ page }: { page: Page }) {
  const numbers = page.numbers;
  return (
    <Stat label={`Executions, ${daysWords(page)}`}>
      <dd>
        {numbers ? (
          <Counted value={numbers.started} format={(value) => Math.round(value).toLocaleString("en-US")} />
        ) : (
          "—"
        )}
        <small>
          {numbers
            ? `${Math.round(numbers.started / Math.max(1, page.days)).toLocaleString("en-US")} a day`
            : "not read"}
        </small>
      </dd>
      {page.daily.some((day) => day.started > 0) ? <Sparkline values={page.daily.map((day) => day.started)} /> : null}
    </Stat>
  );
}

function UnsuccessfulStat({ page }: { page: Page }) {
  const numbers = page.numbers;
  const isBad = page.verdict.tone === "bad";
  return (
    <Stat label="Didn't succeed" tone={isBad ? "bad" : numbers?.unsuccessful ? "warn" : ""}>
      <dd>
        {numbers ? (
          <Counted value={numbers.failure_rate * PERCENT} format={(value) => shareWords(value / PERCENT)} />
        ) : (
          "—"
        )}
        <small>{numbers ? `${numbers.unsuccessful.toLocaleString("en-US")} executions` : ""}</small>
      </dd>
      {page.daily.length > 1 ? (
        <Sparkline
          values={page.daily.map((day) => (day.started ? day.unsuccessful / day.started : 0))}
          tone={isBad ? "bad" : ""}
        />
      ) : null}
    </Stat>
  );
}

function Strip({ page }: { page: Page }) {
  const numbers = page.numbers;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <StartedStat page={page} />
      {numbers?.started ? (
        <>
          <UnsuccessfulStat page={page} />
          <Stat label="Average execution">
            <dd>
              {secondsWords(numbers.average_ms === null ? null : numbers.average_ms / 1000)}
              <small>{page.machine.type === "EXPRESS" ? "Express" : "Standard"}</small>
            </dd>
          </Stat>
          {numbers.throttled ? (
            <Stat label="Starts throttled" tone="warn">
              <dd>
                {numbers.throttled.toLocaleString("en-US")}
                <small>never ran</small>
              </dd>
            </Stat>
          ) : null}
        </>
      ) : null}
      <Stat label="Cost a month">
        <dd>
          {page.monthly === null ? "—" : <Counted value={page.monthly} format={monthlyMoney} />}
          <small>estimate</small>
        </dd>
      </Stat>
    </dl>
  );
}

function failsEnough(page: Page): boolean {
  return (page.numbers?.failure_rate ?? 0) >= FAILING_SHARE;
}

function chartDays(page: Page): ChartDay[] {
  const isFailing = failsEnough(page);
  return page.daily.map((day) => ({
    day: day.day,
    calls: day.started,
    failed: isFailing ? day.unsuccessful : 0,
    deploys: [],
  }));
}

function ExecutionsChart({ page }: { page: Page }) {
  const failing = failsEnough(page);
  return (
    <section class={`${OV_PANEL} aa-sfn-chart ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Executions a day">
      <div class={OV_PANEL_HEAD}>
        <h2>{failing ? "Didn't succeed, % of executions a day" : "Executions a day"}</h2>
        <span>{`${lastDays(page)}`}</span>
      </div>
      <RateChart page={{ change: null }} days={chartDays(page)} />
      <RateLegend
        failing={failing}
        failed="didn't succeed, % of executions"
        source="UTC days, from CloudWatch's AWS/States · point at a day for its numbers"
      />
    </section>
  );
}

function unreadWords(part: string, code: string): string {
  if (part === "lambda" && code.includes("NotFound")) {
    return "A Lambda function its states call wasn't found, so its timeout can't be held against theirs.";
  }
  if (part === "children") return `A state machine it starts couldn't be read (${code}), so its limits aren't checked.`;
  return `Its ${part} couldn't be read (${code}): README lists the read-only permissions.`;
}

function Notes({ page }: { page: Page }) {
  return (
    <>
      {Object.entries(page.errors).map(([part, code]) => (
        <p key={part} class={`${B_NOTE} aa-b-warn`}>
          {unreadWords(part, code)}
        </p>
      ))}
    </>
  );
}

interface Colouring {
  by: string;
  execution: string;
  picked: string;
  set: (change: { by?: string; execution?: string; picked?: string }) => void;
}

function ColourPicker({ page, colouring }: { page: Page; colouring: Colouring }) {
  const pickable = pickableExecutions(page.recent);
  return (
    <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      <fieldset class={SEG} aria-label="Colour the graph by">
        {COLOURINGS.map((each) => (
          <button
            key={each.key}
            type="button"
            title={each.about}
            class={each.key === colouring.by ? "aa-on" : ""}
            aria-pressed={each.key === colouring.by}
            disabled={each.key !== PLAIN && !page.machine.keeps_history}
            onClick={() =>
              colouring.set({
                by: each.key,
                execution: each.key === BY_EXECUTION ? colouring.execution || (pickable[0]?.name ?? "") : "",
              })
            }
          >
            {each.label}
          </button>
        ))}
      </fieldset>
      {colouring.by === BY_EXECUTION && pickable.length ? (
        <select
          class={SFN_PICK}
          aria-label="The execution to draw"
          value={colouring.execution}
          onChange={(event) => colouring.set({ execution: (event.currentTarget as HTMLSelectElement).value })}
        >
          {pickable.map((execution) => (
            <option key={execution.arn} value={execution.name}>
              {`${execution.name} · ${statusWords(execution.status)}`}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

function Legend({ marks }: { marks: PageMarks }) {
  return (
    <p class="tw:m-0 tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-1 tw:text-[.78rem] tw:text-muted">
      <b class="tw:text-ink tw:font-semibold">{marks.legend}</b>
      {usedMarks(marks.states).map((mark) => (
        <span key={mark} class="tw:inline-flex tw:items-center tw:gap-1">
          <i
            class={`aa-sfn-swatch aa-sfn-${mark} tw:inline-block tw:w-3 tw:h-3 tw:rounded-[3px] tw:border`}
            style={swatch(mark)}
          />
          {MARK_WORDS[mark]}
        </span>
      ))}
      {marks.taken.length ? <span>the arrows it took, flowing</span> : null}
      {marks.truncated ? <span>(more than were read)</span> : null}
    </p>
  );
}

function swatch(mark: keyof typeof MARK_WORDS): Record<string, string> {
  const colour =
    mark.startsWith("t") || mark === "running" ? "var(--accent)" : mark === "ok" ? "var(--ok)" : "var(--bad)";
  const share = { h1: 14, h2: 30, h3: 50, t1: 14, t2: 30, t3: 50 }[mark as string] ?? 18;
  if (mark === "skip") return { background: "var(--paper)", borderColor: "var(--line-2)", borderStyle: "dashed" };
  return { background: `color-mix(in oklab, ${colour} ${share}%, var(--surface))`, borderColor: colour };
}

/** The graph beside the state picked; with the whole window, as tall as what's left of it. */
function graphColumns(isFull: boolean, hasState: boolean): string {
  const rows = isFull ? "tw:flex-1 tw:min-h-0 tw:grid-rows-[minmax(0,1fr)]" : "";
  const side = isFull ? "tw:grid-cols-[minmax(0,1fr)_400px]" : "tw:grid-cols-[minmax(0,1fr)_360px]";
  return `tw:grid tw:gap-4 tw:items-start ${rows} ${hasState ? side : ""}`;
}

function GraphPanel({ page, colouring, fixPlace }: { page: Page; colouring: Colouring; fixPlace: FixPlace }) {
  const address = marksAddress(page.machine.name, colouring.by, page, colouring.execution);
  const read = useRead<PageMarks>(address);
  const marks = address ? read.data : null;
  const picked = colouring.picked ? drawnBox(page.graph, page, colouring.picked) : "";
  const state = colouring.picked ? stateNamed(page, colouring.picked) : undefined;
  const panel = useRef<HTMLElement>(null);
  const full = useFullScreen(panel);
  return (
    <>
      <section
        ref={panel}
        class={`${full.isFull ? FULL_WINDOW : `${OV_PANEL} ${OV_ENTER}`} aa-sfn-flow tw:flex tw:flex-col tw:gap-2.5`}
        style={{ "--aa-step": 3 }}
        aria-label="Its flow"
      >
        <div class={OV_PANEL_HEAD}>
          <h2>{full.isFull ? `${page.machine.name}'s flow` : "Its flow"}</h2>
          <span>{`${page.machine.states} states · click one for its details, drag to move`}</span>
        </div>
        <ColourPicker page={page} colouring={colouring} />
        {read.reading ? <p class={QUIET}>Reading executions' histories to colour it…</p> : null}
        {read.error ? <SmallTrouble class={STATUS}>{`Couldn't colour it: ${read.error}`}</SmallTrouble> : null}
        {marks?.message ? <p class={QUIET}>{marks.message}</p> : null}
        {marks ? <Legend marks={marks} /> : null}
        <div class={graphColumns(full.isFull, state !== undefined)}>
          <FlowGraph
            layout={page.graph}
            marks={marks}
            picked={picked}
            onPick={(name) => colouring.set({ picked: name === colouring.picked ? "" : name })}
            label={`${page.machine.name}'s flow, ${page.machine.states} states`}
            full={full}
          />
          {state ? (
            <div class={full.isFull ? "tw:min-w-0 tw:max-h-full tw:overflow-auto" : "tw:min-w-0"}>
              <StatePanel
                page={page}
                state={state}
                marks={marks}
                onPick={(name) => colouring.set({ picked: name })}
                onClose={() => colouring.set({ picked: "" })}
              />
            </div>
          ) : null}
        </div>
      </section>
      {marks?.by === BY_EXECUTION ? <Waterfall marks={marks} /> : null}
      {marks?.by === BY_TIMINGS ? (
        <TimingsPanel
          marks={marks}
          picked={colouring.picked}
          onPick={(name) => colouring.set({ picked: name })}
          fixPlace={fixPlace}
        />
      ) : null}
    </>
  );
}

function OverviewBody(props: { page: Page; names: string[]; offered: Set<string>; colouring: Colouring }) {
  const { page, names, offered, colouring } = props;
  const fixPlace: FixPlace = {
    pageFor: (action) => machinePageForAction(names, action, page),
    labelFor: machineLabelFor,
    offered,
  };
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        asks={failingAsks(page)}
        findings={page.findings}
        links={machineVerdictLinks(page)}
      />
      <Strip page={page} />
      <Notes page={page} />
      {page.daily.some((day) => day.started > 0) ? <ExecutionsChart page={page} /> : null}
      {page.graph.nodes.length ? (
        <GraphPanel page={page} colouring={colouring} fixPlace={fixPlace} />
      ) : (
        <p class={QUIET}>Its definition has no states to draw.</p>
      )}
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix: no execution failed, and every check passed."
          {...fixPlace}
        />
        <OverviewSide page={page} />
      </div>
      {page.notes.map((note) => (
        <p key={note} class={QUIET}>
          {note}
        </p>
      ))}
    </>
  );
}

function TabBody(props: {
  tab: MachineTab;
  page: Page;
  names: string[];
  offered: Set<string>;
  colouring: Colouring;
  args: Record<string, string>;
  readings: number;
}) {
  const { tab, page, names, offered, colouring } = props;
  if (tab.key === EXECUTIONS_TAB) {
    return (
      <ExecutionsTab
        page={page}
        args={props.args}
        readings={props.readings}
        offered={offered}
        pageFor={(action) => machinePageForAction(names, action, page)}
        labelFor={machineLabelFor}
      />
    );
  }
  if (tab.key === OVERVIEW_TAB)
    return <OverviewBody page={page} names={names} offered={offered} colouring={colouring} />;
  if (tab.key === FAILURES_TAB) return <FailuresTab page={page} args={props.args} readings={props.readings} />;
  if (tab.key === START_TAB) return <StartTab page={page} args={props.args} />;
  return (
    <DefinitionTab
      page={page}
      args={props.args}
      onGraph={(name) => {
        colouring.set({ picked: name });
        location.hash = machinePage(page.machine.name, OVERVIEW_TAB, page);
      }}
    />
  );
}

function kindWords(page: Page): string {
  const machine = page.machine;
  const logging = machine.log_level === "OFF" ? "logging off" : `logging ${machine.log_level.toLowerCase()}`;
  return [
    machine.type === "EXPRESS" ? "Express" : "Standard",
    `${machine.states} states`,
    logging,
    machine.tracing ? "X-Ray on" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What the tabs read: whole UTC days from CloudWatch, and executions, which are remembered for 90 days. */
const EXECUTION_LIMITS = dayLimits("rolling", DEFAULT_DAYS, MOST_DAYS, 90);
const LISTING_TABS = new Set([EXECUTIONS_TAB, FAILURES_TAB]);
const WINDOWED_TABS = new Set([OVERVIEW_TAB, ...LISTING_TABS]);

function Controls(props: {
  page: Page | null;
  name: string;
  tab: MachineTab;
  days: DayWindow;
  reading: boolean;
  onRead: () => void;
}) {
  const { page, name, tab, days, reading, onRead } = props;
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-3">
      {WINDOWED_TABS.has(tab.key) ? (
        <DaysPicker
          id="aa-sfn-time"
          days={days}
          limits={LISTING_TABS.has(tab.key) ? EXECUTION_LIMITS : DAY_LIMITS}
          hrefFor={(args) => machinePage(name, tab.key, { days: DEFAULT_DAYS }, args)}
          disabled={reading}
        />
      ) : null}
      {page ? <span class="tw:text-muted tw:text-[.86rem]">{kindWords(page)}</span> : null}
      <span class="tw:ml-auto" />
      {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
      <button type="button" class={GHOST} disabled={reading} onClick={onRead}>
        {reading ? (
          "Reading…"
        ) : (
          <>
            <Icon of={RotateCw} />
            Read again
          </>
        )}
      </button>
    </div>
  );
}

function Head({ service, route, page }: { service: Service; route: Route; page: Page | null }) {
  const name = route.name;
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={`#/${service.key}`}>{service.title}</a>
        {" › one state machine"}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code>{page?.machine.name ?? name}</code>
        {page ? <RegionTag code={page.machine.region} /> : null}
        <WatchPageButton route={route} />
        <button
          class={GHOST}
          type="button"
          title="Copy the call that shows this state machine in a notebook cell"
          onClick={() => copyText(`ui.state_machine('${name}')`)}
        >
          Copy as cell
        </button>
      </h1>
      {page?.machine.description ? (
        <p class="tw:m-0 tw:text-[.86rem] tw:text-muted">{page.machine.description}</p>
      ) : null}
    </div>
  );
}

function useColouring(
  name: string,
  tab: MachineTab,
  days: DayWindow,
  args: Record<string, string>,
  page: Page | null,
): Colouring {
  const [picked, setPicked] = useState(args.state ?? "");
  const by = colouringOf(args, page ? defaultColouring(page) : PLAIN);
  const execution = args.execution ?? "";
  return {
    by,
    execution,
    picked,
    set: (change) => {
      if (change.picked !== undefined) setPicked(change.picked);
      const next = { by: change.by ?? by, execution: change.execution ?? execution };
      if (change.by === undefined && change.execution === undefined) return;
      const options: Record<string, string> = { by: next.by };
      if (next.by === BY_EXECUTION && next.execution) options.execution = next.execution;
      location.replace(machinePage(name, tab.key, days, options));
    },
  };
}

/** The page of the state machine `route` names, on the tab and days it asks for. */
export function MachinePage({ service, route }: { service: Service; route: Route }) {
  const name = route.name;
  const tab = machineTabOf(route.args);
  const days = daysOf(route.args);
  const [readings, setReadings] = useState(0);
  const base = `api/${STEPFUNCTIONS}/machines/${encodeURIComponent(name)}?${new URLSearchParams(dayQuery(days))}`;
  const read = useRead<Page>(readings ? `${base}&refresh=true&n=${readings}` : base);
  const page = read.data;
  const names = page ? [name, page.machine.name, page.machine.arn].filter(Boolean) : [name];
  const actions = useMachineActions(service, names, days);
  const colouring = useColouring(name, tab, days, route.args, page);
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} route={route} page={page} />
      <TabBar place={{ name, days }} picked={tab} />
      <div class={`${OV} aa-sfn`}>
        <Controls
          page={page}
          name={name}
          tab={tab}
          days={days}
          reading={read.reading}
          onRead={() => setReadings(readings + 1)}
        />
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="stepfunctions">
            Reading its definition, CloudWatch's numbers and its newest executions…
          </Waiting>
        ) : null}
        {tab.key === OVERVIEW_TAB ? <PastDays days={days} now="Its definition and settings" /> : null}
        {page ? (
          <TabBody
            tab={tab}
            page={page}
            names={names}
            offered={actions.offered}
            colouring={colouring}
            args={route.args}
            readings={readings}
          />
        ) : null}
      </div>
    </ActionsContext.Provider>
  );
}
