/**
 * The Performance tab of an API's page (GET /api/apigateway/api-tabs/performance/<api>, server/api_tabs.py): the
 * verdict, the strip (the median, the slowest 5% against the limit, CloudWatch's over a week, the calls that ran into
 * the limit, the backend's share and the authorizer's time), every call as a dot on a log scale of time under the
 * limit API Gateway waits, each route's spread from fastest to slowest against its limit, and beside them where the
 * time goes and what to fix. The window (since=, until=) is in the address.
 */

import type { RouteTiming, PerformanceTab as Tab } from "../../api/apiTabs";
import { apiLabelFor, apiPageForAction, msWords, percentWords } from "../../lib/apiPage";
import { apiTabPage, clock, logBounds, logShare, logTicks, timeShare, timeTicks } from "../../lib/apiTabs";
import { pageRoute } from "../../lib/route";
import { OV_ENTER } from "../look";
import {
  COST_BAR,
  Counted,
  Fixes,
  METER,
  METER_FILL,
  partColour,
  STRIP,
  Stat,
  VerdictPanel,
  whole,
} from "../overview/Parts";
import { useWidth } from "../useWidth";
import {
  AXIS,
  LogNote,
  PANEL,
  PANEL_HEAD,
  Passing,
  SIDE_COLUMNS,
  type TabPlace,
  TabState,
  Unread,
  useReadings,
  useTab,
  WindowBar,
} from "./TabParts";

const LEFT = 56;
const RIGHT = 150;
const CHART_HEIGHT = 260;
const PLOT_TOP = 12;
const PLOT_BOTTOM = 28;
const DOT = 3.5;
const ROUTE_LABEL = 190;
const ROUTE_ROW = 34;
const PERCENT = 100;
const MS_PER_SECOND = 1000;
const PART_WORDS: Record<string, string> = {
  authorizer: "the authorizer",
  backend: "the backend",
  "API Gateway": "API Gateway itself",
};

function tickWords(ms: number): string {
  return ms >= MS_PER_SECOND ? `${ms / MS_PER_SECOND} s` : `${ms} ms`;
}

function Strip({ tab }: { tab: Tab }) {
  const limit = tab.api.limit_ms;
  const p95 = tab.p95_ms;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Half answer within">
        <dd>{msWords(tab.median_ms)}</dd>
      </Stat>
      <Stat label="Slowest 5% take" tone={p95 !== null && p95 >= limit * 0.8 ? "bad" : ""}>
        <dd>
          {msWords(p95)}
          <small>{`of ${msWords(limit)} it waits`}</small>
        </dd>
        {p95 !== null ? (
          <div class={`${METER} aa-tone-bad`} aria-hidden="true">
            <i
              class={`${METER_FILL} tw:bg-bad!`}
              style={{ width: `${Math.min(PERCENT, Math.max(2, (p95 / limit) * PERCENT))}%` }}
            />
          </div>
        ) : null}
      </Stat>
      <Stat label="CloudWatch's, 7 days">
        <dd>
          {msWords(tab.cloudwatch_p95_ms)}
          <small>p95</small>
        </dd>
      </Stat>
      <Stat label="Ran into the limit" tone={tab.at_limit ? "bad" : ""}>
        <dd>
          <Counted value={tab.at_limit} format={whole} />
          <small>{tab.at_limit ? "got a 504" : "calls"}</small>
        </dd>
      </Stat>
      <Stat label="Backend's share">
        <dd>
          {tab.backend_share === null ? "—" : percentWords(tab.backend_share)}
          <small>{tab.authorizer_ms === null ? "" : `authorizer ${msWords(tab.authorizer_ms)}`}</small>
        </dd>
      </Stat>
    </dl>
  );
}

/** Every call as a dot by when and how long, on a log scale, under the dashed limit; the ones at it in red. */
function Scatter({ tab }: { tab: Tab }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const since = tab.api.since ?? "";
  const until = tab.api.until ?? "";
  const limit = tab.api.limit_ms;
  const [low, high] = logBounds(Math.min(...tab.calls.map((call) => call.latency_ms), limit), limit * 1.2);
  const right = width - RIGHT;
  const bottom = CHART_HEIGHT - PLOT_BOTTOM;
  const x = (iso: string) => LEFT + timeShare(iso, since, until) * (right - LEFT);
  const y = (ms: number) => bottom - logShare(ms, low, high) * (bottom - PLOT_TOP);
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Every call's time">
      <div class={PANEL_HEAD}>
        <h2>Every call, how long it took</h2>
        <span>{`${tab.calls.length.toLocaleString("en-US")} calls in ${tab.api.window} · log scale · a dot is one call`}</span>
      </div>
      <div ref={box} class={AXIS}>
        {width ? (
          <svg width={width} height={CHART_HEIGHT} role="img" aria-label="Call times over the window">
            {logTicks(low, high).map((tick) => (
              <g key={tick}>
                <line x1={LEFT} x2={right} y1={y(tick)} y2={y(tick)} stroke="var(--line)" />
                <text x={LEFT - 8} y={y(tick) + 4} text-anchor="end">
                  {tickWords(tick)}
                </text>
              </g>
            ))}
            <line
              x1={LEFT}
              x2={right}
              y1={y(limit)}
              y2={y(limit)}
              stroke="var(--bad)"
              stroke-dasharray="5 4"
              stroke-width="1.5"
            />
            <text x={right + 8} y={y(limit) + 4} style={{ fill: "var(--bad)", fontWeight: 600 }}>
              {`${msWords(limit)} limit: a 504`}
            </text>
            {tab.calls.map((call, index) => (
              <circle
                key={`${call.time}-${index}`}
                cx={x(call.time)}
                cy={y(call.latency_ms)}
                r={call.at_limit ? DOT + 1 : DOT}
                fill={call.at_limit ? "var(--bad)" : "var(--accent)"}
                opacity={call.at_limit ? 0.9 : 0.5}
              >
                <title>{`${clock(call.time)} · ${call.route} · ${msWords(call.latency_ms)} · ${call.status ?? ""}`}</title>
              </circle>
            ))}
            {timeTicks(since, until).map((tick) => (
              <text key={tick.share} x={LEFT + tick.share * (right - LEFT)} y={CHART_HEIGHT - 6} text-anchor="middle">
                {tick.label}
              </text>
            ))}
          </svg>
        ) : null}
      </div>
    </section>
  );
}

function RouteRow(props: { timing: RouteTiming; index: number; x: (ms: number) => number; right: number }) {
  const { timing, index, x, right } = props;
  const y = index * ROUTE_ROW + ROUTE_ROW / 2;
  const colour = timing.tone === "bad" ? "var(--bad)" : timing.tone === "warn" ? "var(--warn)" : "var(--accent)";
  const from = x(timing.fastest_ms ?? 1);
  const to = x(timing.slowest_ms ?? 1);
  return (
    <g>
      <text x="0" y={y + 4} style={{ fill: "var(--ink)", fontWeight: 600 }}>
        {timing.route}
      </text>
      <line x1={ROUTE_LABEL} x2={right} y1={y} y2={y} stroke="var(--line)" stroke-dasharray="2 4" />
      <rect x={from} y={y - 4} width={Math.max(2, to - from)} height="8" rx="4" fill={colour} opacity=".25" />
      <line
        x1={x(timing.median_ms ?? 1)}
        x2={x(timing.median_ms ?? 1)}
        y1={y - 8}
        y2={y + 8}
        stroke={colour}
        stroke-width="2.5"
      />
      <circle cx={x(timing.p95_ms ?? 1)} cy={y} r="4.5" fill={colour} />
      <line
        x1={x(timing.waits_ms)}
        x2={x(timing.waits_ms)}
        y1={y - 11}
        y2={y + 11}
        stroke="var(--bad)"
        stroke-width="1.5"
      />
      <text x={right + 10} y={y + 4}>
        {`p95 ${msWords(timing.p95_ms)} · ${timing.calls} calls`}
      </text>
      <title>{`${timing.route}: fastest ${msWords(timing.fastest_ms)}, half within ${msWords(timing.median_ms)}, 95% within ${msWords(timing.p95_ms)}, slowest ${msWords(timing.slowest_ms)}; API Gateway waits ${msWords(timing.waits_ms)}`}</title>
    </g>
  );
}

/** Each route's spread, fastest to slowest, with its median, 95th percentile and the limit, on one log scale. */
function Routes({ tab }: { tab: Tab }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const routes = tab.routes;
  const fastest = Math.min(...routes.map((route) => route.fastest_ms ?? tab.api.limit_ms));
  const [low, high] = logBounds(fastest, tab.api.limit_ms * 1.2);
  const right = width - RIGHT;
  const x = (ms: number) => ROUTE_LABEL + logShare(ms, low, high) * (right - ROUTE_LABEL);
  const height = routes.length * ROUTE_ROW + PLOT_BOTTOM;
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="Each route's times">
      <div class={PANEL_HEAD}>
        <h2>Each route, fastest to slowest</h2>
        <span>bar: fastest to slowest · tick: half · dot: 95% · red line: the limit</span>
      </div>
      <div ref={box} class={AXIS}>
        {width ? (
          <svg width={width} height={height} role="img" aria-label="Each route's spread of times">
            {routes.map((timing, index) => (
              <RouteRow key={timing.route} timing={timing} index={index} x={x} right={right} />
            ))}
            {logTicks(low, high).map((tick) => (
              <text key={tick} x={x(tick)} y={height - 6} text-anchor="middle">
                {tickWords(tick)}
              </text>
            ))}
          </svg>
        ) : null}
      </div>
    </section>
  );
}

/** Where the time goes on the whole: one bar of the authorizer, the backend and API Gateway, each named. */
function Split({ tab }: { tab: Tab }) {
  if (!tab.split.length) return null;
  return (
    <section class={PANEL} aria-label="Where the time goes">
      <div class={PANEL_HEAD}>
        <h2>Where the time goes</h2>
        <span>half of calls</span>
      </div>
      <div class={COST_BAR} aria-hidden="true">
        {tab.split.map((part, index) => (
          <i key={part.part} style={{ flex: `${Math.max(0.01, part.share)} 0 0`, background: partColour(index) }} />
        ))}
      </div>
      <ul class="tw:list-none tw:m-0 tw:p-0 tw:text-[.84rem]">
        {tab.split.map((part, index) => (
          <li key={part.part} class="tw:flex tw:items-center tw:gap-2 tw:py-1">
            <i class="tw:w-2.5 tw:h-2.5 tw:rounded-sm tw:inline-block" style={{ background: partColour(index) }} />
            <span>{PART_WORDS[part.part] ?? part.part}</span>
            <span class="tw:ml-auto tw:text-muted tw:[font-variant-numeric:tabular-nums]">
              {`${msWords(part.median_ms)} · ${percentWords(part.share)}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function verdictLinks(tab: Tab, place: TabPlace) {
  const window = { since: place.args.since ?? "", until: place.args.until ?? "" };
  const slowest = tab.routes[0];
  const links = [];
  if (tab.at_limit)
    links.push({ label: "See the 504s", href: apiTabPage(place.name, "errors", place.stage, window), isPrimary: true });
  if (slowest?.function) {
    const href = pageRoute("lambda_functions", "function", slowest.function, { tab: "performance" });
    links.push({ label: `How ${slowest.function} spends it`, href, isPrimary: !links.length });
  }
  return links;
}

function Body({ tab, place }: { tab: Tab; place: TabPlace }) {
  return (
    <>
      <VerdictPanel verdict={tab.verdict} findings={tab.findings} links={verdictLinks(tab, place)} />
      <LogNote api={tab.api} log={tab.log} />
      <Unread errors={tab.errors} />
      {tab.calls.length ? (
        <>
          <Strip tab={tab} />
          <Scatter tab={tab} />
          <Routes tab={tab} />
        </>
      ) : null}
      <div class={`${SIDE_COLUMNS} ${OV_ENTER}`} style={{ "--aa-step": 4 }}>
        <Fixes
          findings={tab.findings}
          passing={[]}
          empty="Nothing to fix: no route comes near the time API Gateway waits."
          pageFor={(action) => apiPageForAction([tab.api.name, tab.api.id], action, tab.api.stage)}
          labelFor={apiLabelFor}
          offered={new Set()}
        />
        <aside class="tw:flex tw:flex-col tw:gap-3.5">
          <Split tab={tab} />
        </aside>
      </div>
      <Passing checks={tab.passing} />
    </>
  );
}

/** The Performance tab of the API `place` names, on its stage, for the window its address asks for. */
export function PerformanceTab({ place }: { place: TabPlace }) {
  const [readings, readAgain] = useReadings();
  const read = useTab<Tab>("performance", place, readings);
  return (
    <>
      <WindowBar tab="performance" place={place} window={read.window} reading={read.reading} onRead={readAgain} />
      <TabState name={place.name} read={read} what="access log" />
      {read.data ? <Body tab={read.data} place={place} /> : null}
    </>
  );
}
