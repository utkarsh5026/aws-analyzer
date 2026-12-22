/**
 * An API Gateway API's own page (`#/apigateway/@api/orders-api`), drawn from the API read once (GET
 * /api/apigateway/apis/<api>, server/api_pages.py). The Overview reads like the Lambda function page's: the verdict in
 * one sentence with where to go next, its numbers in one strip, server errors a day, a map of where each route sends a
 * call, what to fix, numbered, beside why calls failed, where their time goes and what it costs. The other tabs are the
 * notebook's reports, each run on the page's stage.
 */

import type { LucideIcon } from "lucide-preact";
import { Activity, Gauge, Layers, LayoutDashboard, List, Route as RouteIcon, TriangleAlert } from "lucide-preact";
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
  apiCommandArguments,
  apiLabelFor,
  apiPage,
  apiPageForAction,
  apiTabOf,
  apiVerdictLinks,
  countWords,
  daysOf,
  isSlow,
  msWords,
  OVERVIEW_TAB,
  percentWords,
} from "../../lib/apiPage";
import { monthlyMoney } from "../../lib/functionList";
import { formTextsOf } from "../../lib/kbPages";
import type { ChartDay } from "../../lib/overview";
import { type Route, routeFor } from "../../lib/route";
import { ServiceIcon } from "../bits";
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
import { ReportTab } from "../ReportTab";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { useRead } from "../useRead";
import { CallsTab } from "./CallsTab";
import { ErrorsTab } from "./ErrorsTab";
import { OverviewSide } from "./OverviewSide";
import { PerformanceTab } from "./PerformanceTab";
import { RouteMap } from "./RouteMap";
import { RoutesTab } from "./RoutesTab";
import { StagesTab } from "./StagesTab";
import { ReadAgain, type TabPlace } from "./TabParts";

const PERCENT = 100;
const FAILING_SHARE = 0.001;

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  errors: TriangleAlert,
  performance: Gauge,
  calls: Activity,
  routes: RouteIcon,
  stages: Layers,
};

interface Place {
  name: string;
  stage: string;
  days: number;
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
          href={apiPage(place.name, tab.key, place.stage, place.days)}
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
    <Stat label={`${numbers?.unit === "messages" ? "Messages" : "Calls"}, ${page.days} days`}>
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
        <span>{`the last ${page.days} days`}</span>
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

function OverviewBody({ page, names, offered }: { page: Page; names: string[]; offered: Set<string> }) {
  const stage = page.api.stage;
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={apiVerdictLinks(page)} />
      <Strip page={page} />
      <Notes page={page} />
      {page.daily.some((day) => day.requests > 0) ? <CallsChart page={page} /> : null}
      <RouteMap page={page} more={apiPage(page.api.name, "routes", stage, page.days)} />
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
  errors: ErrorsTab,
  performance: PerformanceTab,
  calls: CallsTab,
  routes: RoutesTab,
  stages: StagesTab,
};

function TabBody(props: {
  service: Service;
  tab: ApiTab;
  page: Page;
  names: string[];
  offered: Set<string>;
  args: Record<string, string>;
}) {
  const { service, tab, page, names, offered, args } = props;
  if (tab.key === OVERVIEW_TAB) return <OverviewBody page={page} names={names} offered={offered} />;
  const Drawn = TABS[tab.key];
  if (Drawn) return <Drawn place={{ name: page.api.name, stage: page.api.stage, args }} />;
  const command = service.commands.find((each) => each.name === tab.command);
  if (!command) return <p class={QUIET}>{`This page can't run ${tab.command}().`}</p>;
  return (
    <ReportTab
      service={service}
      command={command}
      formTexts={apiCommandArguments(page.api.name, tab, page.api.stage)}
      pageFor={(action) => apiPageForAction(names, action, page.api.stage)}
    />
  );
}

function StagePick({ page, tab }: { page: Page; tab: ApiTab }) {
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
          href={apiPage(name, tab.key, each, page.days)}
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

function Controls(props: { page: Page | null; tab: ApiTab; reading: boolean; onRead: () => void }) {
  const { page, tab, reading, onRead } = props;
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-3">
      {page ? <span class="tw:text-muted tw:text-[.86rem]">{kindWords(page)}</span> : null}
      {page ? <StagePick page={page} tab={tab} /> : null}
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
    const command = service.commands.find((each) => each.name === action.command);
    const texts = command ? formTextsOf(command, action) : null;
    const route = onPage ?? (command && texts ? routeFor(APIGATEWAY, command.name, { ...texts, run: "1" }) : null);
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
  const base = `api/${APIGATEWAY}/apis/${encodeURIComponent(name)}?days=${days}&stage=${encodeURIComponent(asked)}`;
  const read = useRead<Page>(readings ? `${base}&refresh=true&n=${readings}` : base);
  const page = read.data;
  const names = page ? [name, page.api.name, page.api.id].filter(Boolean) : [name];
  const actions = useActions(service, names, page?.api.stage ?? asked);
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} name={name} page={page} />
      <TabBar place={{ name, stage: asked, days }} picked={tab} />
      <div class={`${OV} aa-api`}>
        <Controls page={page} tab={tab} reading={read.reading} onRead={() => setReadings(readings + 1)} />
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="apigateway">
            Reading its routes, stages, CloudWatch's numbers and a day of its access log…
          </Waiting>
        ) : null}
        {page ? (
          <TabBody service={service} tab={tab} page={page} names={names} offered={actions.offered} args={route.args} />
        ) : null}
      </div>
    </ActionsContext.Provider>
  );
}
