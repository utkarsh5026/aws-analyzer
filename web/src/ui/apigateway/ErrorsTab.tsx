/**
 * The Errors tab of an API's page (GET /api/apigateway/api-tabs/errors/<api>, server/api_tabs.py): the verdict with
 * the run behind the newest failure to read, the strip (failed calls with a bar an hour, server errors and refused
 * calls by status, the causes, the newest), every call over the window with the failed ones in red above a lane of
 * dots per cause, then the causes as a triage list beside the picked one: what it means, what to do, the Lambda run
 * behind its newest call and its newest calls. The window (since=, until=) is in the address.
 */

import { ExternalLink } from "lucide-preact";
import { useState } from "preact/hooks";
import type { FailureCase, ErrorsTab as Tab } from "../../api/apiTabs";
import { readAgo } from "../../lib/ago";
import { apiPage } from "../../lib/apiPage";
import { apiTabPage, clock, lambdaRunRoute, timeShare, timeTicks, wholePercent } from "../../lib/apiTabs";
import { Icon } from "../Icon";
import { OV_ENTER } from "../look";
import { BUTTON, Counted, GROUP, METER, METER_FILL, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { useWidth } from "../useWidth";
import {
  AXIS,
  COLUMNS,
  LogNote,
  MONO,
  PANEL,
  PANEL_HEAD,
  Passing,
  StatusPill,
  TabFixes,
  type TabPlace,
  TabState,
  Unread,
  useReadings,
  useTab,
  WindowBar,
} from "./TabParts";

const LABEL_WIDTH = 210;
const RIGHT = 24;
const BARS_HEIGHT = 44;
const LANE = 38;
const TOP = 58;
const AXIS_ROOM = 26;
const DOT = 5.5;
const SPARK_HEIGHT = 26;
const SPARK_WIDTH = 200;
const PERCENT = 100;

const CAUSE = [
  "aa-ag-cause tw:grid tw:grid-cols-[26px_46px_minmax(0,1fr)_auto] tw:gap-2.5 tw:items-center tw:w-full",
  "tw:py-2.5 tw:px-3 tw:rounded-[10px] tw:border tw:border-transparent tw:bg-transparent tw:text-left tw:text-ink",
  "tw:[font:inherit] tw:cursor-pointer tw:hover:bg-paper tw:[&+&]:mt-1 tw:[&.aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:[border-color:color-mix(in_srgb,var(--accent)_30%,transparent)]",
].join(" ");
const RANK = [
  "tw:w-[22px] tw:h-[22px] tw:rounded-full tw:grid tw:place-items-center tw:text-[.74rem] tw:font-semibold",
  "tw:bg-paper-2 tw:text-muted tw:[&.aa-live]:bg-bad-soft tw:[&.aa-live]:text-bad",
].join(" ");
const STATE = [
  "tw:inline-block tw:ml-1.5 tw:px-1.5 tw:rounded-full tw:text-[.7rem] tw:font-semibold tw:align-[1px]",
  "tw:bg-paper-2 tw:text-muted tw:[&.aa-live]:bg-bad-soft tw:[&.aa-live]:text-bad",
].join(" ");
const RUN = [
  "aa-ag-run tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:gap-3 tw:items-center tw:mt-3.5 tw:p-3",
  "tw:rounded-[10px] tw:bg-paper tw:border tw:border-line",
].join(" ");
const LAMBDA = [
  "tw:w-[34px] tw:h-[34px] tw:rounded-lg tw:grid tw:place-items-center tw:font-semibold",
  "tw:[background:color-mix(in_srgb,var(--accent)_14%,var(--surface))] tw:text-accent-deep",
].join(" ");
const NEWEST = [
  "tw:grid tw:grid-cols-[64px_56px_minmax(0,1fr)_auto] tw:gap-2.5 tw:py-[7px] tw:border-b tw:border-line",
  "tw:text-[.8rem] tw:items-center",
].join(" ");

function isLive(cause: FailureCase): boolean {
  return cause.state === "still failing";
}

function dotColour(status: number | null, index: number): string {
  const base = (status ?? 0) >= 500 ? "var(--bad)" : "var(--warn)";
  return index ? `color-mix(in srgb, ${base} 60%, var(--surface))` : base;
}

function colours(tab: Tab): Map<string, string> {
  const seen: Record<string, number> = {};
  const found = new Map<string, string>();
  for (const cause of tab.cases) {
    const family = (cause.status ?? 0) >= 500 ? "5" : "4";
    found.set(cause.key, dotColour(cause.status, seen[family] ?? 0));
    seen[family] = (seen[family] ?? 0) + 1;
  }
  return found;
}

function Spark({ tab }: { tab: Tab }) {
  const top = Math.max(1, ...tab.slices.map((slice) => slice.failed));
  const step = SPARK_WIDTH / Math.max(1, tab.slices.length);
  return (
    <svg
      class="tw:block tw:w-full tw:h-[26px] tw:mt-1.5"
      viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {tab.slices.map((slice, index) => {
        const height = (slice.failed / top) * SPARK_HEIGHT;
        return (
          <rect
            key={slice.start}
            x={index * step + 1}
            y={SPARK_HEIGHT - height}
            width={Math.max(1, step - 2)}
            height={height}
            rx="1"
            fill="var(--bad)"
            opacity=".75"
          />
        );
      })}
    </svg>
  );
}

function Meter({ share, tone }: { share: number; tone: string }) {
  return (
    <div class={`${METER} aa-tone-${tone}`} aria-hidden="true">
      <i class={`${METER_FILL} tw:[.aa-tone-bad_&]:bg-bad`} style={{ width: `${Math.max(2, share * PERCENT)}%` }} />
    </div>
  );
}

function Strip({ tab }: { tab: Tab }) {
  const newest = tab.cases.reduce<FailureCase | null>(
    (found, cause) => (!found || cause.newest > found.newest ? cause : found),
    null,
  );
  const live = tab.cases.filter(isLive).length;
  const failed = tab.failed || 1;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Failed calls" tone={tab.failed ? "bad" : ""}>
        <dd>
          <Counted value={tab.failed} format={whole} />
          <small>
            {tab.calls ? `${wholePercent(tab.failed / tab.calls)} of ${tab.calls.toLocaleString("en-US")}` : ""}
          </small>
        </dd>
        {tab.failed ? <Spark tab={tab} /> : null}
      </Stat>
      <Stat label="Server errors (5xx)" tone={tab.server_errors ? "bad" : ""}>
        <dd>
          <Counted value={tab.server_errors} format={whole} />
          <small>{tab.server_words}</small>
        </dd>
        {tab.failed ? <Meter share={tab.server_errors / failed} tone="bad" /> : null}
      </Stat>
      <Stat label="Refused (4xx)">
        <dd>
          <Counted value={tab.refused} format={whole} />
          <small>{tab.refused_words}</small>
        </dd>
        {tab.failed ? <Meter share={tab.refused / failed} tone="warn" /> : null}
      </Stat>
      <Stat label="Causes">
        <dd>
          {tab.cases.length}
          <small>{`${live} still failing`}</small>
        </dd>
      </Stat>
      <Stat label="Newest failure">
        <dd>
          {newest ? readAgo(newest.newest).replace(" ago", "") : "—"}
          <small>{newest ? `ago · ${newest.route}` : ""}</small>
        </dd>
      </Stat>
    </dl>
  );
}

function Bars({ tab, x, width }: { tab: Tab; x: (iso: string) => number; width: number }) {
  const top = Math.max(1, ...tab.slices.map((slice) => slice.calls));
  const step = (width - LABEL_WIDTH - RIGHT) / Math.max(1, tab.slices.length);
  return (
    <g>
      <text x="0" y="22" class="tw:font-semibold" style={{ fill: "var(--ink)" }}>
        All calls
      </text>
      <text x="0" y="36">{`${tab.calls.toLocaleString("en-US")} in the log, failed in red`}</text>
      {tab.slices.map((slice) => {
        const all = (slice.calls / top) * (BARS_HEIGHT - 8);
        const bad = (slice.failed / top) * (BARS_HEIGHT - 8);
        const left = x(slice.start) + 2;
        const barWidth = Math.max(1, step - 4);
        return (
          <g key={slice.start}>
            <rect x={left} y={BARS_HEIGHT - all} width={barWidth} height={all} rx="2" fill="var(--paper-2)">
              <title>{`${clock(slice.start)}: ${slice.calls} calls, ${slice.failed} failed`}</title>
            </rect>
            <rect
              x={left}
              y={BARS_HEIGHT - bad}
              width={barWidth}
              height={bad}
              rx="2"
              fill="var(--bad)"
              opacity=".8"
              pointer-events="none"
            />
          </g>
        );
      })}
    </g>
  );
}

function Lane(props: { cause: FailureCase; index: number; x: (iso: string) => number; right: number; colour: string }) {
  const { cause, index, x, right, colour } = props;
  const y = TOP + index * LANE + LANE / 2;
  return (
    <g>
      <line x1={LABEL_WIDTH} x2={right} y1={y} y2={y} stroke="var(--line)" stroke-dasharray="2 4" />
      <text
        x="0"
        y={y - 2}
        class="tw:font-semibold"
        style={{ fill: "var(--ink)" }}
      >{`${cause.status ?? "—"} · ${cause.route}`}</text>
      <text x="0" y={y + 12}>
        {cause.error.length > 32 ? `${cause.error.slice(0, 31)}…` : cause.error}
      </text>
      {cause.times.map((time, order) => (
        <circle
          key={time}
          cx={x(time)}
          cy={y}
          r={DOT}
          fill={colour}
          stroke="var(--surface)"
          stroke-width="1.5"
          class="tw:motion-safe:[animation:aa-rise_.4s_both]"
          style={{ animationDelay: `${200 + order * 12}ms` }}
        >
          <title>{`${clock(time)} · ${cause.route} · ${cause.status ?? ""}`}</title>
        </circle>
      ))}
      <text x={right} y={y - 10} text-anchor="end" class="tw:font-semibold" style={{ fill: "var(--ink)" }}>
        {cause.count}
      </text>
    </g>
  );
}

/** Every call over the window, failed in red, above a lane per cause with a dot per failed call. */
function Lanes({ tab }: { tab: Tab }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const since = tab.api.since ?? "";
  const until = tab.api.until ?? "";
  const right = width - RIGHT;
  const x = (iso: string) => LABEL_WIDTH + timeShare(iso, since, until) * (right - LABEL_WIDTH);
  const height = TOP + tab.cases.length * LANE + AXIS_ROOM;
  const tints = colours(tab);
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="When calls failed">
      <div class={PANEL_HEAD}>
        <h2>When calls failed, by cause</h2>
        <span>{`every failed call in ${tab.api.window} · a dot is one call`}</span>
      </div>
      <div ref={box} class={`aa-ag-lanes ${AXIS}`}>
        {width ? (
          <svg width={width} height={height} role="img" aria-label="Failed calls over time, a lane per cause">
            <Bars tab={tab} x={x} width={width} />
            {tab.cases.map((cause, index) => (
              <Lane
                key={cause.key}
                cause={cause}
                index={index}
                x={x}
                right={right}
                colour={tints.get(cause.key) ?? "var(--bad)"}
              />
            ))}
            {timeTicks(since, until).map((tick) => (
              <text
                key={tick.share}
                x={LABEL_WIDTH + tick.share * (right - LABEL_WIDTH)}
                y={height - 4}
                text-anchor="middle"
              >
                {tick.label}
              </text>
            ))}
          </svg>
        ) : null}
      </div>
    </section>
  );
}

function CauseLine({
  cause,
  rank,
  isOn,
  onPick,
}: {
  cause: FailureCase;
  rank: number;
  isOn: boolean;
  onPick: () => void;
}) {
  const live = isLive(cause);
  return (
    <button type="button" class={`${CAUSE}${isOn ? " aa-on" : ""}`} aria-pressed={isOn} onClick={onPick}>
      <span class={`${RANK}${live ? " aa-live" : ""}`}>{rank}</span>
      <StatusPill status={cause.status} />
      <span class="tw:min-w-0">
        <b class="tw:font-semibold">
          {cause.title}
          <span class={`${STATE}${live ? " aa-live" : ""}`}>
            {live ? "still failing" : `stopped ${readAgo(cause.newest)}`}
          </span>
        </b>
        <span class="tw:block tw:text-muted tw:text-[.78rem] tw:mt-0.5">{`${cause.error || "no error logged"} · newest ${readAgo(cause.newest)}`}</span>
      </span>
      <span class="tw:text-right tw:text-[1.05rem] tw:font-semibold tw:[font-variant-numeric:tabular-nums]">
        {cause.count}
        <small class="tw:block tw:text-[.72rem] tw:font-normal tw:text-muted">{`${wholePercent(cause.share)} of failures`}</small>
      </span>
    </button>
  );
}

function RunBox({ cause }: { cause: FailureCase }) {
  if (!cause.function || !cause.lambda_request) return null;
  return (
    <div class={RUN}>
      <span class={LAMBDA} aria-hidden="true">
        λ
      </span>
      <div class="tw:min-w-0">
        <b class="tw:font-semibold">The run behind the newest</b>
        <small
          class={`tw:block tw:text-muted tw:mt-0.5 ${MONO} tw:break-all`}
        >{`${cause.function} · ${cause.lambda_request}`}</small>
      </div>
      <a class={BUTTON} href={lambdaRunRoute(cause.function, cause.lambda_request)}>
        Open in Lambda
        <Icon of={ExternalLink} size={13} />
      </a>
    </div>
  );
}

function CauseDetail({ cause, place }: { cause: FailureCase; place: TabPlace }) {
  return (
    <section class={`${PANEL} aa-ag-detail`} aria-label={cause.title}>
      <div class={PANEL_HEAD}>
        <StatusPill status={cause.status} />
        <span>{`${cause.count} calls · newest ${readAgo(cause.newest)}`}</span>
      </div>
      <h3 class="tw:mt-0 tw:mb-0.5 tw:text-[1.02rem] tw:font-semibold">{cause.title}</h3>
      <p class="tw:mt-0 tw:mb-3 tw:text-muted">{cause.means}</p>
      <h4 class={GROUP}>What to do</h4>
      <ol class="tw:m-0 tw:pl-[18px] tw:leading-[1.65]">
        {cause.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <RunBox cause={cause} />
      <h4 class={`${GROUP} tw:mt-4`}>Newest calls</h4>
      <div class="tw:border-t tw:border-line">
        {cause.newest_calls.map((call) => (
          <div key={call.request_id || call.time} class={NEWEST}>
            <span>{clock(call.time)}</span>
            <span>{call.latency_ms === null ? "—" : `${Math.round(call.latency_ms / 1000)} s`}</span>
            <span class={`${MONO} tw:text-muted tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap`}>
              {call.request_id}
            </span>
            <a href={apiTabPage(place.name, "calls", place.stage, { ...windowArgsOf(place), q: call.request_id })}>
              Open
            </a>
          </div>
        ))}
      </div>
    </section>
  );
}

function windowArgsOf(place: TabPlace): Record<string, string> {
  return { since: place.args.since ?? "", until: place.args.until ?? "" };
}

function verdictLinks(tab: Tab, place: TabPlace) {
  const worst = tab.cases[0];
  const links = [];
  if (worst?.function && worst.lambda_request) {
    links.push({
      label: `Read the run behind the newest ${worst.status ?? "failure"}`,
      href: lambdaRunRoute(worst.function, worst.lambda_request),
      isPrimary: true,
    });
  }
  if (worst?.status === 504) {
    links.push({
      label: "Where the time goes",
      href: apiTabPage(place.name, "performance", place.stage, windowArgsOf(place)),
      isPrimary: !links.length,
    });
  } else if (tab.failed) {
    links.push({
      label: "See the failed calls",
      href: apiTabPage(place.name, "calls", place.stage, { ...windowArgsOf(place), status: "failed" }),
      isPrimary: !links.length,
    });
  } else if (tab.log.state === "none") {
    links.push({ label: "Turn the log on", href: apiPage(place.name, "stages"), isPrimary: true });
  }
  return links;
}

function Body({ tab, place }: { tab: Tab; place: TabPlace }) {
  const [picked, setPicked] = useState("");
  const cause = tab.cases.find((each) => each.key === picked) ?? tab.cases[0];
  return (
    <>
      <VerdictPanel verdict={tab.verdict} links={verdictLinks(tab, place)} />
      <LogNote api={tab.api} log={tab.log} />
      <Unread errors={tab.errors} />
      {tab.log.state === "read" ? <Strip tab={tab} /> : null}
      {tab.cases.length ? <Lanes tab={tab} /> : null}
      {cause ? (
        <div class={`${COLUMNS} ${OV_ENTER}`} style={{ "--aa-step": 3 }}>
          <section class={PANEL} aria-label="Why calls failed">
            <div class={PANEL_HEAD}>
              <h2>Why calls failed</h2>
              <span>still failing first</span>
            </div>
            {tab.cases.map((each, index) => (
              <CauseLine
                key={each.key}
                cause={each}
                rank={index + 1}
                isOn={each.key === cause.key}
                onPick={() => setPicked(each.key)}
              />
            ))}
          </section>
          <CauseDetail cause={cause} place={place} />
        </div>
      ) : null}
      {!tab.cases.length && tab.findings.length ? <TabFixes findings={tab.findings} api={tab.api} /> : null}
      <Passing checks={tab.passing} />
    </>
  );
}

/** The Errors tab of the API `place` names, on its stage, for the window its address asks for. */
export function ErrorsTab({ place }: { place: TabPlace }) {
  const [readings, readAgain] = useReadings();
  const read = useTab<Tab>("errors", place, readings);
  return (
    <>
      <WindowBar tab="errors" place={place} window={read.window} reading={read.reading} onRead={readAgain} />
      <TabState name={place.name} read={read} what="access log" />
      {read.data ? <Body tab={read.data} place={place} /> : null}
    </>
  );
}
