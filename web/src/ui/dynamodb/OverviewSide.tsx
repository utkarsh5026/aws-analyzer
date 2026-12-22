/**
 * The table Overview's side column: how it's set up, each setting in plain words, its tags, and what it costs a month as
 * one bar of its parts.
 */

import { Fragment } from "preact";
import type { TablePage } from "../../api/dynamodb";
import { monthlyMoney } from "../../lib/functionList";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, PILL } from "../look";
import { COST_BAR, COST_ROWS, GROW_RIGHT, partColour } from "../overview/Parts";

const PERCENT = 100;
const SIDE_NOTE = "tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.78rem] tw:leading-normal";
const SETTINGS = [
  "aa-ddb-settings tw:m-0 tw:text-[.82rem] tw:[&_div]:flex tw:[&_div]:justify-between tw:[&_div]:gap-3",
  "tw:[&_div]:py-1.5 tw:[&_div+div]:border-t tw:[&_div+div]:border-line tw:[&_dt]:text-muted",
  "tw:[&_dt]:whitespace-nowrap tw:[&_dd]:m-0 tw:[&_dd]:text-right tw:[&_dd]:min-w-0 tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");

function Settings({ page }: { page: TablePage }) {
  const tags = Object.entries(page.tags);
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="How it's set up">
      <div class={OV_PANEL_HEAD}>
        <h2>How it's set up</h2>
      </div>
      <dl class={SETTINGS}>
        {page.settings.map((setting) => (
          <div key={setting.label}>
            <dt>{setting.label}</dt>
            <dd>{setting.value}</dd>
          </div>
        ))}
      </dl>
      {tags.length ? (
        <p class="aa-ddb-tags tw:flex tw:flex-wrap tw:gap-1.5 tw:mt-2.5 tw:mb-0">
          {tags.map(([name, value]) => (
            <span key={name} class={PILL} title="Tag">
              {value ? `${name}: ${value}` : name}
            </span>
          ))}
        </p>
      ) : null}
    </section>
  );
}

function Cost({ page }: { page: TablePage }) {
  const parts = page.cost.filter((part) => part.monthly > 0);
  if (!parts.length) return null;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Cost">
      <div class={OV_PANEL_HEAD}>
        <h2>{`${monthlyMoney(page.monthly)} a month`}</h2>
        <span>estimate</span>
      </div>
      <div class={`${COST_BAR} ${GROW_RIGHT}`} aria-hidden="true">
        {parts.map((part, index) => (
          <i
            key={part.label}
            style={{ width: `${(part.monthly / page.monthly) * PERCENT}%`, background: partColour(index) }}
          />
        ))}
      </div>
      <dl class={COST_ROWS}>
        {parts.map((part, index) => (
          <Fragment key={part.label}>
            <i style={{ background: partColour(index) }} />
            <dt class="tw:text-[.8rem]" title={part.basis}>
              {part.label}
            </dt>
            <dd>{monthlyMoney(part.monthly)}</dd>
          </Fragment>
        ))}
      </dl>
      <p class={SIDE_NOTE}>{`${parts[0]?.label}: ${parts[0]?.basis}.`}</p>
    </section>
  );
}

/** The side column. */
export function OverviewSide({ page }: { page: TablePage }) {
  return (
    <aside class="aa-ddb-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <Settings page={page} />
      <Cost page={page} />
    </aside>
  );
}
