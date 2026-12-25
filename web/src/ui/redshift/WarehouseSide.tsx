/**
 * The Overview's side column: where its queries' time went, waiting first, and what the warehouse costs a month as one
 * bar of its parts.
 */

import { Fragment } from "preact";
import type { WarehousePage } from "../../api/redshift";
import { monthlyMoney } from "../../lib/functionList";
import { QUERIES_TAB, shareWords, warehousePage } from "../../lib/redshift";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { COST_BAR, COST_ROWS, GROW_RIGHT, partColour } from "../overview/Parts";
import { StageBar, StageRows } from "./Stages";

const SIDE_NOTE = "tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.78rem] tw:leading-normal";
const PERCENT = 100;

function Time({ page }: { page: WarehousePage }) {
  if (!page.stages.length) return null;
  return (
    <section
      class={`${OV_PANEL} aa-rs-time ${OV_ENTER}`}
      style={{ "--aa-step": 6 }}
      aria-label="Where queries' time went"
    >
      <div class={OV_PANEL_HEAD}>
        <h2>{`${shareWords(page.numbers.waiting)} of queries' time is waiting`}</h2>
        <a href={warehousePage(page.warehouse.ref, QUERIES_TAB, page.days)}>Queries</a>
      </div>
      <StageBar page={page} />
      <StageRows page={page} most={4} />
    </section>
  );
}

function Cost({ page }: { page: WarehousePage }) {
  const monthly = page.numbers.monthly;
  return (
    <section class={`${OV_PANEL} aa-rs-cost ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Cost">
      <div class={OV_PANEL_HEAD}>
        <h2>{monthly === null ? "Cost" : `${monthlyMoney(monthly)} a month`}</h2>
        <span>{monthly === null ? "" : "estimate"}</span>
      </div>
      {page.cost.length && monthly ? (
        <>
          <div class={`${COST_BAR} ${GROW_RIGHT}`} aria-hidden="true">
            {page.cost.map((part, index) => (
              <i
                key={part.label}
                style={{ width: `${(part.monthly / monthly) * PERCENT}%`, background: partColour(index) }}
              />
            ))}
          </div>
          <dl class={COST_ROWS}>
            {page.cost.map((part, index) => (
              <Fragment key={part.label}>
                <i style={{ background: partColour(index) }} />
                <dt>
                  {part.label}
                  <span class="tw:block tw:text-[.76rem] tw:text-muted">{part.basis}</span>
                </dt>
                <dd>{monthlyMoney(part.monthly)}</dd>
              </Fragment>
            ))}
          </dl>
        </>
      ) : null}
      <p class={SIDE_NOTE}>{page.cost_note}</p>
    </section>
  );
}

export function WarehouseSide({ page }: { page: WarehousePage }) {
  return (
    <aside class="aa-rs-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <Time page={page} />
      <Cost page={page} />
    </aside>
  );
}
