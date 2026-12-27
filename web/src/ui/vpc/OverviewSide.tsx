/**
 * The VPC Overview's side column, what supports the fixes at a glance: the GB the NAT gateways carried a day (what
 * their bill follows), what runs inside, each thing that can't get out marked, and where the money goes, as one bar
 * of its parts and a sentence naming the dearest.
 */

import { Fragment } from "preact";
import type { DayGb, PageThing, VpcPage } from "../../api/vpc";
import { inDays, lastDays } from "../../lib/dayWindow";
import { monthlyMoney } from "../../lib/functionList";
import { residentRoute } from "../../lib/links";
import { gbWords } from "../../lib/vpcPage";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { COST_BAR, COST_ROWS, GROW_RIGHT, partColour } from "../overview/Parts";

const SIDE_NOTE = "tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.78rem] tw:leading-normal";
const DAY_BARS = "aa-vpc-days tw:flex tw:items-end tw:gap-[2px] tw:h-16 tw:mt-1";
const DAY_BAR = [
  "tw:flex-1 tw:min-w-[2px] tw:rounded-t-[2px] tw:bg-[color-mix(in_srgb,var(--accent)_65%,var(--surface))]",
  "tw:origin-bottom tw:motion-safe:[animation:aa-grow-up_.6s_ease-out_both]",
].join(" ");
const THING_LINK = "tw:font-mono tw:text-[.8rem] tw:text-ink tw:no-underline tw:hover:text-accent";
const PERCENT = 100;
const MOST_THINGS = 8;

function share(part: number, whole: number): string {
  return `${whole ? (part / whole) * PERCENT : 0}%`;
}

function dayWords(day: DayGb): string {
  const date = new Date(day.day);
  const shown = date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${shown}: ${gbWords(day.gb)}`;
}

function NatTraffic({ page }: { page: VpcPage }) {
  const days = page.nat_daily;
  if (!page.map.exits.some((exit) => exit.kind === "nat")) return null;
  const most = Math.max(0.001, ...days.map((day) => day.gb));
  const total = days.reduce((sum, day) => sum + day.gb, 0);
  return (
    <section class={`${OV_PANEL} aa-vpc-nat ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="NAT traffic">
      <div class={OV_PANEL_HEAD}>
        <h2>Through the NAT</h2>
        <span>{days.length ? `${gbWords(total)} ${inDays(page)}` : "not read"}</span>
      </div>
      {days.length ? (
        <div class={DAY_BARS} role="img" aria-label={`GB a day through the NAT gateways, ${gbWords(total)} in all`}>
          {days.map((day) => (
            <i key={day.day} class={DAY_BAR} style={{ height: share(day.gb, most) }} title={dayWords(day)} />
          ))}
        </div>
      ) : (
        <p class={QUIET}>CloudWatch's AWS/NATGateway numbers couldn't be read.</p>
      )}
      <p class={SIDE_NOTE}>Each GB through a NAT gateway costs $0.045, on top of its hours.</p>
    </section>
  );
}

function ThingName({ thing }: { thing: PageThing }) {
  const href = residentRoute(thing.kind, thing.label);
  return href ? (
    <a class={THING_LINK} href={href}>
      {thing.label}
    </a>
  ) : (
    <span class="tw:font-mono tw:text-[.8rem]">{thing.label}</span>
  );
}

function ThingRow({ thing }: { thing: PageThing }) {
  return (
    <li class="tw:py-1.5 tw:[&+&]:border-t tw:[&+&]:border-line">
      <div class="tw:flex tw:justify-between tw:gap-2 tw:items-baseline">
        <ThingName thing={thing} />
        <span class={thing.stuck ? "tw:text-bad tw:text-[.74rem] tw:font-semibold" : "tw:text-muted tw:text-[.74rem]"}>
          {thing.stuck ? "can't get out" : thing.kind_words}
        </span>
      </div>
      <p class="tw:m-0 tw:text-muted tw:text-[.74rem]">{thing.subnets.join(", ")}</p>
    </li>
  );
}

function Inside({ page }: { page: VpcPage }) {
  const shown = page.things.slice(0, MOST_THINGS);
  const more = page.things.length - shown.length;
  return (
    <section class={`${OV_PANEL} aa-vpc-inside ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Running inside">
      <div class={OV_PANEL_HEAD}>
        <h2>Running inside</h2>
        <span>{`${page.things.length} thing${page.things.length === 1 ? "" : "s"}`}</span>
      </div>
      {shown.length ? (
        <ul class="tw:m-0 tw:p-0 tw:list-none">
          {shown.map((thing) => (
            <ThingRow key={`${thing.kind}|${thing.label}`} thing={thing} />
          ))}
        </ul>
      ) : (
        <p class={QUIET}>Nothing has a network interface in this VPC.</p>
      )}
      {more > 0 ? <p class={SIDE_NOTE}>{`and ${more} more, on the Inside tab`}</p> : null}
    </section>
  );
}

function costLead(page: VpcPage): string {
  const [dearest] = page.cost;
  if (!dearest || !page.monthly) return "";
  const percent = Math.round((dearest.monthly / page.monthly) * PERCENT);
  return `${dearest.label} is ${percent}% of it. At us-east-1 list prices, from ${lastDays(page)}.`;
}

function Cost({ page }: { page: VpcPage }) {
  if (!page.cost.length) return null;
  return (
    <section class={`${OV_PANEL} aa-vpc-cost ${OV_ENTER}`} style={{ "--aa-step": 8 }} aria-label="Cost">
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

/** The side column: NAT traffic a day, what runs inside, and what it costs. */
export function OverviewSide({ page }: { page: VpcPage }) {
  return (
    <aside class="aa-vpc-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <NatTraffic page={page} />
      <Inside page={page} />
      <Cost page={page} />
    </aside>
  );
}
