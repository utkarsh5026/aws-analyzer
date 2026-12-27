/**
 * An API Gateway API's own page (`#/apigateway/@api/orders-api`), drawn from the API read once (GET
 * /api/apigateway/apis/<api>, server/api_pages.py). The Overview reads like the Lambda function page's: the verdict in
 * one sentence with where to go next, its numbers in one strip, server errors a day, a map of where each route sends a
 * call, what to fix, numbered, beside why calls failed, where their time goes and what it costs. The other tabs
 * (ui/apigateway/*Tab.tsx) read their own data on the page's stage.
 */

import type { LucideIcon } from "lucide-preact";
import {
  Activity,
  ClipboardCheck,
  Gauge,
  History,
  Layers,
  LayoutDashboard,
  List,
  Route as RouteIcon,
  SearchCheck,
  Send,
  TriangleAlert,
} from "lucide-preact";
import { useState } from "preact/hooks";
import type { ApiPage as Page } from "../../api/apigateway";
import type { Service } from "../../api/types";
import { ActionsContext, copyText } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import {
  API_TABS,
  APIGATEWAY,
  type ApiTab,
  apiLabelFor,
  apiPage,
  apiPageForAction,
  apiPlaceOfCall,
  apiTabOf,
  apiVerdictLinks,
  CHANGES_TAB,
  CHECKUP_TAB,
  countWords,
  DAY_LIMITS,
  daysOf,
  isSlow,
  msWords,
  OVERVIEW_TAB,
  percentWords,
  TEST_TAB,
  WHY_TAB,
} from "../../lib/apiPage";
import { apiTabPage } from "../../lib/apiTabs";
import { dayQuery, daysWords, keptWindow, lastDays } from "../../lib/dayWindow";
import { monthlyMoney } from "../../lib/functionList";
import { asksOf } from "../../lib/nimAnswers";
import type { ChartDay } from "../../lib/overview";
import type { Route } from "../../lib/route";
import { parseRoute } from "../../lib/route";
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
} from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { useRead } from "../useRead";
import { WatchPageButton } from "../watch/WatchButton";
import { CallsTab } from "./CallsTab";
import { ChangesTab } from "./ChangesTab";
import { CheckupTab } from "./CheckupTab";
import { ErrorsTab } from "./ErrorsTab";
import { Gates } from "./Gates";
import { OverviewSide } from "./OverviewSide";
import { PerformanceTab } from "./PerformanceTab";
import { RouteMap } from "./RouteMap";
import { RoutesTab } from "./RoutesTab";
import { StagesTab } from "./StagesTab";
import { ReadAgain, type TabPlace } from "./TabParts";
import { TestTab } from "./TestTab";
import { WhyTab } from "./WhyTab";

const PERCENT = 100;
const FAILING_SHARE = 0.001;

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  [WHY_TAB]: SearchCheck,
  [TEST_TAB]: Send,
  [CHECKUP_TAB]: ClipboardCheck,
  [CHANGES_TAB]: History,
  errors: TriangleAlert,
  performance: Gauge,
  calls: Activity,
  routes: RouteIcon,
  stages: Layers,
};

interface Place {
  name: string;
  stage: string;
  /** The window the address asks for, kept from tab to tab. */
  window: Record<string, string>;
}

function TabLink({ place, tab, isOn }: { place: Place; tab: ApiTab; isOn: boolean }) {
  const drawing = TAB_ICONS[tab.key] ?? List;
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
          href={apiTabPage(place.name, tab.key === OVERVIEW_TAB ? "" : tab.key, place.stage, place.window)}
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

function TabBar({ place, picked }: { place: Place; picked: ApiTab }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${place.name}'s tabs`}>
      {API_TABS.map((tab) => (
        <TabLink key={tab.key} place={place} tab={tab} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

function CallsStat({ page }: { page: Page }) {
  const numbers = page.numbers;
  return (
    <Stat label={`${numbers?.unit === "messages" ? "Messages" : "Calls"}, ${daysWords(page)}`}>
      <dd>
        {numbers ? <Counted value={numbers.requests} format={countWords} /> : "—"}
        <small>{numbers ? `${countWords(numbers.requests / page.days)} a day` : "not read"}</small>
      </dd>
      {page.daily.some((day) => day.requests > 0) ? <Sparkline values={page.daily.map((day) => day.requests)} /> : null}
    </Stat>
  );
}

function ServerErrorsStat({ page }: { page: Page }) {
  const numbers = page.numbers;
  const isBad = page.verdict.tone === "bad";
  return (
    <Stat label="Server errors (5xx)" tone={isBad ? "bad" : ""}>
      <dd>
        {numbers ? (
          <Counted value={numbers.rate_5xx * PERCENT} format={(value) => percentWords(value / PERCENT)} />
        ) : (
          "—"
        )}
        <small>{numbers ? `${countWords(numbers.errors_5xx)} calls` : ""}</small>
      </dd>
      {page.daily.length > 1 ? (
        <Sparkline
          values={page.daily.map((day) => (day.requests ? day.errors_5xx / day.requests : 0))}
          tone={isBad ? "bad" : ""}
        />
      ) : null}
    </Stat>
  );
}

function RefusedStat({ page }: { page: Page }) {
  const numbers = page.numbers;
  return (
    <Stat label="Refused (4xx)">
      <dd>
        {numbers ? (
          <Counted value={numbers.rate_4xx * PERCENT} format={(value) => percentWords(value / PERCENT)} />
        ) : (
          "—"
        )}
        <small>{numbers ? `${countWords(numbers.errors_4xx)} calls` : ""}</small>
      </dd>
    </Stat>
  );
}

function SlowestStat({ page }: { page: Page }) {
  const numbers = page.numbers;
  const p95 = numbers?.p95_ms ?? null;
  const limit = numbers?.limit_ms ?? 0;
  return (
    <Stat label="Slowest 5% take" tone={isSlow(page) ? "warn" : ""}>
      <dd>
        {msWords(p95)}
        <small>{limit ? `of ${msWords(limit)} it waits` : ""}</small>
      </dd>
      {p95 !== null && limit ? (
        <div class={METER} aria-hidden="true">
          <i class={METER_FILL} style={{ width: `${Math.min(PERCENT, Math.max(2, (p95 / limit) * PERCENT))}%` }} />
        </div>
      ) : null}
    </Stat>
  );
}

function Strip({ page }: { page: Page }) {
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <CallsStat page={page} />
      {page.numbers?.requests ? (
        <>
          <ServerErrorsStat page={page} />
          <RefusedStat page={page} />
          <SlowestStat page={page} />
        </>
      ) : null}
      <Stat label="Cost a month">
        <dd>
          <Counted value={page.monthly} format={monthlyMoney} />
          <small>estimate</small>
        </dd>
      </Stat>
    </dl>
  );
}

/** Whether server errors are worth a chart of their own: a tenth of a percent of calls or more. */
function failsEnough(page: Page): boolean {
  return (page.numbers?.rate_5xx ?? 0) >= FAILING_SHARE;
}

function chartDays(page: Page): ChartDay[] {
  const isFailing = failsEnough(page);
  return page.daily.map((day) => ({
    day: day.day,
    calls: day.requests,
    failed: isFailing ? day.errors_5xx : 0,
    deploys: [],
  }));
}

/** Server errors as a share of calls a day, over calls a day; only for an API that had calls. */
function CallsChart({ page }: { page: Page }) {
  const days = chartDays(page);
  const failing = failsEnough(page);
  const unit = page.numbers?.unit ?? "calls";
  return (
    <section class={`${OV_PANEL} aa-api-chart ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label={`${unit} a day`}>
      <div class={OV_PANEL_HEAD}>
        <h2>{failing ? `Server errors, % of ${unit} a day` : `${unit[0]?.toUpperCase()}${unit.slice(1)} a day`}</h2>
        <span>{lastDays(page)}</span>
      </div>
      <RateChart page={{ change: null }} days={days} />
      <RateLegend
        failing={failing}
        failed={`5xx, % of ${unit}`}
        source="UTC days, from CloudWatch's AWS/ApiGateway · point at a day for its numbers"
      />
    </section>
  );
}

function unreadWords(part: string, code: string): string {
  if (part === "functions" && code.includes("NotFound")) {
    return "A Lambda function its routes call wasn't found, so its timeout can't be held against the API's: check the routes' targets on the Routes tab.";
  }
  return `Its ${part} couldn't be read (${code}): README lists the read-only permissions.`;
}

function Notes({ page }: { page: Page }) {
  const unread = Object.entries(page.errors).map(([part, code]) => unreadWords(part, code));
  return (
    <>
      {unread.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-warn`}>
          {note}
        </p>
      ))}
    </>
  );
}

const WAYS_IN: { tab: string; words: string; says: string }[] = [
  { tab: WHY_TAB, words: "Someone got an error", says: "Tell me what they saw. I find the reason." },
  { tab: TEST_TAB, words: "Does a route work?", says: "Send it a call and watch how far it gets." },
  { tab: CHECKUP_TAB, words: "Is it all set up right?", says: "Every route at every check, nothing called." },
  { tab: CHANGES_TAB, words: "It worked before", says: "What changed around the day errors began." },
];
const WAY_IN = [
  "aa-api-way tw:flex tw:items-start tw:gap-3 tw:py-3 tw:px-3.5 tw:border tw:border-line tw:rounded-xl tw:bg-surface",
  "tw:text-ink! tw:no-underline tw:hover:border-accent tw:motion-safe:[transition:border-color_.15s]",
].join(" ");

/** What someone comes here to do, each a click from the tab that does it. */
function WaysIn({ page }: { page: Page }) {
  return (
    <nav
      class={`aa-api-ways tw:grid tw:grid-cols-4 tw:gap-3 ${OV_ENTER}`}
      style={{ "--aa-step": 1 }}
      aria-label="What do you want to do?"
    >
      {WAYS_IN.map((way) => (
        <a key={way.tab} class={WAY_IN} href={apiTabPage(page.api.name, way.tab, page.api.stage)}>
          <span class="tw:text-accent tw:pt-0.5">
            <Icon of={TAB_ICONS[way.tab] ?? List} size={18} />
          </span>
          <span class="tw:min-w-0">
            <b class="tw:block tw:font-semibold tw:text-[.92rem]">{way.words}</b>
            <span class="tw:text-muted tw:text-[.82rem]">{way.says}</span>
          </span>
        </a>
      ))}
    </nav>
  );
}

/** Where its calls stop, for an API whose access log says so. */
function WhereCallsStop({ page }: { page: Page }) {
  if (!page.gates.length) return null;
  const to = apiTabPage(page.api.name, WHY_TAB, page.api.stage);
  return (
    <div class={OV_ENTER} style={{ "--aa-step": 2 }}>
      <Gates
        title="Where calls stop"
        sub={page.gates_say}
        steps={page.gates}
        more={(step) =>
          step.stopped ? (
            <a class={`${GHOST} tw:mt-2`} href={to}>
              Find out why
            </a>
          ) : null
        }
      />
    </div>
  );
}

function OverviewBody({ page, names, offered }: { page: Page; names: string[]; offered: Set<string> }) {
  const stage = page.api.stage;
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        findings={page.findings}
        links={apiVerdictLinks(page)}
        asks={asksOf(page.answers)}
      />
      <WaysIn page={page} />
      <Strip page={page} />
      <Notes page={page} />
      {page.daily.some((day) => day.requests > 0) ? <CallsChart page={page} /> : null}
      <WhereCallsStop page={page} />
      <RouteMap page={page} more={apiPage(page.api.name, "routes", stage, page)} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix: no route fails, and every check passed."
          pageFor={(action) => apiPageForAction(names, action, stage)}
          labelFor={apiLabelFor}
          offered={offered}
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

const TABS: Record<string, (props: { place: TabPlace }) => preact.JSX.Element> = {
  [WHY_TAB]: WhyTab,
  [TEST_TAB]: TestTab,
  [CHECKUP_TAB]: CheckupTab,
  [CHANGES_TAB]: ChangesTab,
  errors: ErrorsTab,
  performance: PerformanceTab,
  calls: CallsTab,
  routes: RoutesTab,
  stages: StagesTab,
};

function TabBody(props: {
  tab: ApiTab;
  page: Page;
  names: string[];
  offered: Set<string>;
  args: Record<string, string>;
}) {
  const { tab, page, names, offered, args } = props;
  const Drawn = TABS[tab.key];
  if (Drawn) return <Drawn place={{ name: page.api.name, stage: page.api.stage, args }} />;
  return <OverviewBody page={page} names={names} offered={offered} />;
}

function StagePick({ page, tab, window }: { page: Page; tab: ApiTab; window: Record<string, string> }) {
  const { stages, stage, name } = page.api;
  if (stages.length < 2) {
    return stage ? <span class="tw:text-muted tw:text-[.86rem]">{`stage ${stage}`}</span> : null;
  }
  return (
    <span class="aa-api-stages tw:inline-flex tw:items-center tw:gap-1 tw:text-[.86rem] tw:text-muted">
      stage
      {stages.map((each) => (
        <a
          key={each}
          href={apiTabPage(name, tab.key === OVERVIEW_TAB ? "" : tab.key, each, window)}
          class={`tw:py-0.5 tw:px-2 tw:rounded-md tw:font-mono tw:no-underline tw:text-[.8rem] ${each === stage ? "tw:bg-paper-2 tw:text-ink! tw:font-semibold" : "tw:text-muted!"}`}
          aria-current={each === stage ? "true" : undefined}
        >
          {each}
        </a>
      ))}
    </span>
  );
}

function kindWords(page: Page): string {
  const api = page.api;
  const routes = `${api.routes} route${api.routes === 1 ? "" : "s"}`;
  return [api.kind_label, api.endpoint_type, routes].filter(Boolean).join(" · ");
}

interface ControlsProps {
  page: Page | null;
  tab: ApiTab;
  window: Record<string, string>;
  picker: preact.ComponentChildren;
  reading: boolean;
  onRead: () => void;
}

function Controls({ page, tab, window, picker, reading, onRead }: ControlsProps) {
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-3">
      {picker}
      {page ? <span class="tw:text-muted tw:text-[.86rem]">{kindWords(page)}</span> : null}
      {page ? <StagePick page={page} tab={tab} window={window} /> : null}
      <span class="tw:ml-auto" />
      {page && tab.key === OVERVIEW_TAB ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
      {tab.key === OVERVIEW_TAB ? <ReadAgain reading={reading} onRead={onRead} /> : null}
    </div>
  );
}

function Head({ service, name, page }: { service: Service; name: string; page: Page | null }) {
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={`#/${service.key}`}>{service.title}</a>
        {" › one API"}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code>{page?.api.name ?? name}</code>
        {page ? <RegionTag code={page.api.region} /> : null}
        <WatchPageButton route={parseRoute(apiPage(page?.api.name ?? name))} />
        <button
          class={GHOST}
          type="button"
          title="Copy the call that shows this API in a notebook cell"
          onClick={() => copyText(`ui.api_info('${name}')`)}
        >
          Copy as cell
        </button>
      </h1>
      {page?.api.url ? <p class="tw:m-0 tw:font-mono tw:text-[.8rem] tw:text-muted">{page.api.url}</p> : null}
    </div>
  );
}

function useActions(service: Service, names: string[], stage: string) {
  const offered = new Set(service.commands.map((command) => command.name));
  const run = (action: Action) => {
    const onPage = apiPageForAction(names, action, stage);
    const route = onPage ?? apiPlaceOfCall(action);
    if (route) location.hash = route;
  };
  return { offered, run };
}

/** The page of the API `route` names, on the tab and stage it asks for. */
export function ApiPage({ service, route }: { service: Service; route: Route }) {
  const name = route.name;
  const tab = apiTabOf(route.args);
  const days = daysOf(route.args);
  const asked = route.args.stage ?? "";
  const [readings, setReadings] = useState(0);
  const base = `api/${APIGATEWAY}/apis/${encodeURIComponent(name)}?${new URLSearchParams({ ...dayQuery(days), stage: asked })}`;
  const read = useRead<Page>(readings ? `${base}&refresh=true&n=${readings}` : base);
  const page = read.data;
  const names = page ? [name, page.api.name, page.api.id].filter(Boolean) : [name];
  const actions = useActions(service, names, page?.api.stage ?? asked);
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} name={name} page={page} />
      <TabBar place={{ name, stage: asked, window: keptWindow(route.args) }} picked={tab} />
      <div class={`${OV} aa-api tw:[:where(&_button,&_select,&_small)]:font-sans`}>
        <Controls
          page={page}
          tab={tab}
          window={keptWindow(route.args)}
          picker={
            tab.key === OVERVIEW_TAB ? (
              <DaysPicker
                id="aa-api-time"
                days={days}
                limits={DAY_LIMITS}
                hrefFor={(args) => apiTabPage(name, "", asked, args)}
                disabled={read.reading}
              />
            ) : null
          }
          reading={read.reading}
          onRead={() => setReadings(readings + 1)}
        />
        {tab.key === OVERVIEW_TAB ? <PastDays days={days} now="Its routes, stages and settings" /> : null}
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="apigateway">
            Reading its routes, stages, CloudWatch's numbers and a day of its access log…
          </Waiting>
        ) : null}
        {page ? <TabBody tab={tab} page={page} names={names} offered={actions.offered} args={route.args} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}
