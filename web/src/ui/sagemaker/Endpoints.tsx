/**
 * SageMaker's Endpoints tab: what the endpoints cost and which ones nobody calls, a line per endpoint with its
 * requests a day as bars, and for each idle one the command that deletes it and the one that brings it back. Nothing
 * here deletes anything.
 */

import type { EndpointLine, EndpointsPage } from "../../api/sagemaker";
import { changedAgo } from "../../lib/ago";
import { type DayWindow, inDays, lastDays } from "../../lib/dayWindow";
import { asksOf } from "../../lib/nimAnswers";
import { dollars, wholeDollars } from "../../lib/sagemakerPage";
import { Command } from "../apigateway/TabParts";
import { Pill } from "../athena/parts";
import { OV_ENTER, QUIET } from "../look";
import { Counted, VerdictPanel, whole } from "../overview/Parts";
import { Boxed, Figure, NAME, Notes, NUMBER, Panel, SMALL, Strip } from "./parts";

const PERCENT = 100;
const LOWEST_BAR = 4;
const LINE = [
  "aa-sm-endpoint tw:grid tw:grid-cols-[230px_minmax(0,1fr)_250px_100px] tw:gap-4 tw:items-center tw:py-3.5",
  "tw:[&+&]:border-t tw:[&+&]:border-line",
].join(" ");

function shareWords(share: number): string {
  const percent = share * PERCENT;
  return percent > 0 && percent < 0.1 ? "<0.1%" : `${percent.toFixed(1)}%`;
}

function Days({ endpoint }: { endpoint: EndpointLine }) {
  if (!endpoint.daily.length) return <span class={QUIET}>No requests a day to show.</span>;
  const most = Math.max(1, ...endpoint.daily.map((day) => day.count));
  const total = endpoint.daily.reduce((sum, day) => sum + day.count, 0);
  return (
    <span
      class="aa-sm-days tw:flex tw:items-end tw:gap-0.75 tw:h-11"
      role="img"
      aria-label={`${whole(total)} requests over ${endpoint.daily.length} days`}
    >
      {endpoint.daily.map((day) => (
        <i
          key={day.day}
          title={`${day.day}: ${whole(day.count)} requests`}
          class={`tw:flex-1 tw:min-h-0.5 tw:rounded-t-[2px] ${day.count ? "tw:bg-accent" : "tw:bg-line-2"}`}
          style={{ height: day.count ? `${Math.max(LOWEST_BAR, (day.count / most) * PERCENT)}%` : "2px" }}
        />
      ))}
    </span>
  );
}

function trafficWords(endpoint: EndpointLine, days: DayWindow): string {
  if (endpoint.is_serverless && endpoint.requests === null) return "traffic isn't counted for serverless";
  if (endpoint.requests === null) return "its requests couldn't be read";
  if (!endpoint.requests) return `no requests ${inDays(days)}`;
  const failed = endpoint.failed ? ` · ${whole(endpoint.failed)} failed (${shareWords(endpoint.failed_share)})` : "";
  return `${whole(endpoint.requests)} requests${failed}`;
}

function Line({ endpoint, days }: { endpoint: EndpointLine; days: DayWindow }) {
  const isPerRequest = endpoint.is_serverless;
  return (
    <div class={LINE}>
      <span class="tw:min-w-0">
        <b class={NAME}>{endpoint.name}</b>
        <small class={SMALL}>{`${endpoint.instances} · made ${changedAgo(endpoint.created)}`}</small>
      </span>
      <Days endpoint={endpoint} />
      <span>
        <Pill label={endpoint.state} tone={endpoint.tone} />
        <small class={`${SMALL} tw:mt-1`}>{trafficWords(endpoint, days)}</small>
      </span>
      <span class={NUMBER}>
        <b class="tw:font-semibold">{isPerRequest ? "per request" : dollars(endpoint.monthly)}</b>
        {isPerRequest || endpoint.monthly === null ? null : <small class={SMALL}>a month</small>}
      </span>
    </div>
  );
}

function CanGo({ endpoint, step }: { endpoint: EndpointLine; step: number }) {
  return (
    <Panel title={`If nothing uses ${endpoint.name}, delete it`} note="never run for you" step={step}>
      <Boxed tone="warn">
        <p>
          {`It costs ${dollars(endpoint.monthly)} a month. Deleting it keeps its model and its configuration, so it can come back.`}
        </p>
        <Command text={endpoint.delete} />
        <p>To bring it back later, from the configuration that stays:</p>
        <Command text={endpoint.bring_back} />
      </Boxed>
    </Panel>
  );
}

function Numbers({ page }: { page: EndpointsPage }) {
  const { totals } = page;
  if (!totals) return null;
  const share = totals.requests ? totals.failed / totals.requests : 0;
  return (
    <Strip>
      <Figure label="Endpoints" about={page.region}>
        <Counted value={totals.endpoints} format={whole} />
      </Figure>
      <Figure
        label="Cost"
        unit="a month"
        about={totals.unpriced ? `${totals.unpriced} without a known price` : "if left on"}
      >
        <Counted value={totals.monthly} format={wholeDollars} />
      </Figure>
      <Figure
        label="Idle"
        tone={totals.idle ? "warn" : ""}
        unit="a month"
        about={`${totals.idle} ${totals.idle === 1 ? "endpoint" : "endpoints"}`}
      >
        <Counted value={totals.idle_monthly} format={wholeDollars} />
      </Figure>
      <Figure label="Requests" about={`in ${lastDays(page)}`}>
        <Counted value={totals.requests} format={whole} />
      </Figure>
      <Figure label="Failed" about={`${whole(totals.failed)} with a 5xx error`}>
        {shareWords(share)}
      </Figure>
    </Strip>
  );
}

export function Endpoints({ page }: { page: EndpointsPage }) {
  const idle = page.endpoints.filter((endpoint) => endpoint.can_go);
  return (
    <>
      <VerdictPanel verdict={page.verdict} asks={asksOf(page.answers)} links={[]} />
      <Notes notes={page.notes} />
      {page.endpoints.length ? (
        <>
          <Numbers page={page} />
          <Panel title="Every endpoint" note={`requests a day, ${lastDays(page)} (UTC)`}>
            {page.endpoints.map((endpoint) => (
              <Line key={endpoint.name} endpoint={endpoint} days={page} />
            ))}
          </Panel>
          {idle.map((endpoint, index) => (
            <CanGo key={endpoint.name} endpoint={endpoint} step={3 + index} />
          ))}
        </>
      ) : null}
      {page.endpoints.length && !idle.length ? (
        <p class={`${QUIET} ${OV_ENTER}`}>None of them looks idle, so there's nothing to delete.</p>
      ) : null}
    </>
  );
}
