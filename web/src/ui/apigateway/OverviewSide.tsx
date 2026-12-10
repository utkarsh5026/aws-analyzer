/**
 * An API's Overview side column, what supports the fixes at a glance: why calls failed in the access log's last day
 * (each status and route as one bar of the whole), where an average call's time goes (the backend or API Gateway
 * itself), and where the money goes, as one bar of its parts and a sentence naming the dearest.
 */

import { Fragment } from "preact";
import type { ApiPage, Cause } from "../../api/apigateway";
import { gatewayShare, msWords, percentWords } from "../../lib/apiPage";
import { monthlyMoney } from "../../lib/functionList";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { COST_BAR, COST_ROWS, GROW_RIGHT, partColour } from "../overview/Parts";

const SIDE_NOTE = "tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.78rem] tw:leading-normal";
const CAUSE_BAR = [
  "tw:block tw:h-1.5 tw:mt-1 tw:rounded-[3px] tw:[transform-origin:left]",
  "tw:motion-safe:[animation:aa-grow-right_1s_cubic-bezier(.2,.7,.2,1)_.3s_both]",
].join(" ");
const STATUS = "tw:font-mono tw:text-[.76rem] tw:font-semibold tw:py-px tw:px-1.5 tw:rounded-md";
const SERVER_ERROR = 500;
const PERCENT = 100;

function share(part: number, whole: number): string {
  return `${whole ? (part / whole) * PERCENT : 0}%`;
}

function statusLook(status: number | null): string {
  if (status !== null && status >= SERVER_ERROR) return "tw:text-bad tw:bg-bad-soft";
  return "tw:text-warn tw:bg-warn-soft";
}

function CauseRow({ cause }: { cause: Cause }) {
  const isServer = cause.status !== null && cause.status >= SERVER_ERROR;
  return (
    <li class="tw:py-1.5 tw:[&+&]:border-t tw:[&+&]:border-line">
      <div class="tw:flex tw:items-baseline tw:gap-2">
        <span class={`${STATUS} ${statusLook(cause.status)}`}>{cause.status ?? "—"}</span>
        <span class="tw:font-mono tw:text-[.78rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:flex-1">
          {cause.route}
        </span>
        <span class="tw:text-[.76rem] tw:font-semibold tw:[font-variant-numeric:tabular-nums]">
          {cause.count.toLocaleString("en-US")}
        </span>
      </div>
      <p class="tw:m-0 tw:text-muted tw:text-[.74rem]">
        {cause.error ? `${cause.means}: ${cause.error}` : cause.means}
      </p>
      <i
        class={CAUSE_BAR}
        style={{ width: share(cause.share, 1), background: isServer ? "var(--bad)" : "var(--warn)" }}
      />
    </li>
  );
}

function Causes({ page }: { page: ApiPage }) {
  const total = page.causes.reduce((sum, cause) => sum + cause.count, 0);
  return (
    <section class={`${OV_PANEL} aa-api-causes ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="Why calls failed">
      <div class={OV_PANEL_HEAD}>
        <h2>Why calls failed</h2>
        <span>{page.causes_from}</span>
      </div>
      {page.causes.length ? (
        <>
          <ul class="tw:m-0 tw:p-0 tw:list-none">
            {page.causes.map((cause) => (
              <CauseRow key={`${cause.status}|${cause.route}|${cause.error}`} cause={cause} />
            ))}
          </ul>
          <p class={SIDE_NOTE}>{`${total.toLocaleString("en-US")} failed calls in the log, by status and route.`}</p>
        </>
      ) : (
        <p class={QUIET}>{causesMissing(page)}</p>
      )}
    </section>
  );
}

function causesMissing(page: ApiPage): string {
  if (page.causes_from === "no access log")
    return "Its stage keeps no access log, so failed calls can't be told apart.";
  if (page.causes_from === "not read") return "Its access log couldn't be read.";
  return "No call failed in the access log's last day.";
}

function TimeSplit({ page }: { page: ApiPage }) {
  const gateway = gatewayShare(page);
  const numbers = page.numbers;
  if (gateway === null || !numbers?.latency_ms) return null;
  const backend = 1 - gateway;
  return (
    <section class={`${OV_PANEL} aa-api-time ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Where the time goes">
      <div class={OV_PANEL_HEAD}>
        <h2>Where time goes</h2>
        <span>{`${msWords(numbers.latency_ms)} a call`}</span>
      </div>
      <div class={`${COST_BAR} ${GROW_RIGHT}`} aria-hidden="true">
        <i style={{ width: share(backend, 1), background: partColour(0) }} />
        <i style={{ width: share(gateway, 1), background: partColour(2) }} />
      </div>
      <dl class={COST_ROWS}>
        <i style={{ background: partColour(0) }} />
        <dt class="tw:text-[.8rem]">The backend</dt>
        <dd>{percentWords(backend)}</dd>
        <i style={{ background: partColour(2) }} />
        <dt class="tw:text-[.8rem]">API Gateway itself</dt>
        <dd>{percentWords(gateway)}</dd>
      </dl>
      <p class={SIDE_NOTE}>
        {backend >= gateway
          ? "Most of it is the backend's: make that faster before anything in API Gateway."
          : "API Gateway takes most of it: look at the authorizer and any request mapping."}
      </p>
    </section>
  );
}

function costLead(page: ApiPage): string {
  const [dearest] = page.cost;
  if (!dearest || !page.monthly) return "";
  const percent = Math.round((dearest.monthly / page.monthly) * PERCENT);
  return `${dearest.label} is ${percent}% of it: ${dearest.basis}. At us-east-1 list prices.`;
}

function Cost({ page }: { page: ApiPage }) {
  if (!page.cost.length) return null;
  return (
    <section class={`${OV_PANEL} aa-api-cost ${OV_ENTER}`} style={{ "--aa-step": 8 }} aria-label="Cost">
      <div class={OV_PANEL_HEAD}>
        <h2>{`${monthlyMoney(page.monthly)} a month`}</h2>
        <span>estimate</span>
      </div>
      <div class={`${COST_BAR} ${GROW_RIGHT}`} aria-hidden="true">
        {page.cost.map((part, index) => (
          <i key={part.label} style={{ width: share(part.monthly, page.monthly), background: partColour(index) }} />
        ))}
      </div>
      <dl class={COST_ROWS}>
        {page.cost.map((part, index) => (
          <Fragment key={part.label}>
            <i style={{ background: partColour(index) }} />
            <dt class="tw:text-[.8rem]" title={part.basis}>
              {part.label}
            </dt>
            <dd>{monthlyMoney(part.monthly)}</dd>
          </Fragment>
        ))}
      </dl>
      <p class={SIDE_NOTE}>{costLead(page)}</p>
    </section>
  );
}

/** The side column: why calls failed, where their time goes, and what it costs. */
export function OverviewSide({ page }: { page: ApiPage }) {
  return (
    <aside class="aa-api-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      {page.numbers?.requests ? <Causes page={page} /> : null}
      <TimeSplit page={page} />
      <Cost page={page} />
    </aside>
  );
}
