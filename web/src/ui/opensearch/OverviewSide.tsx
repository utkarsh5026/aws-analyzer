/**
 * The side column of an OpenSearch store's Overview: how it's set up in plain words, and what it costs a month: a
 * domain's nodes and storage as one bar, or the OCUs a collection is billed for and what the region's collections use.
 */

import { ExternalLink } from "lucide-preact";
import { Fragment } from "preact";
import type { ServerlessCapacity, StorePage } from "../../api/opensearch";
import { safeHref } from "../../blocks/bedrockParts";
import { monthlyMoney } from "../../lib/functionList";
import { capacityWords } from "../../lib/storeList";
import { storePage } from "../../lib/storePage";
import { Icon } from "../Icon";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { COST_BAR, COST_ROWS, GROW_RIGHT, partColour } from "../overview/Parts";
import { SETTINGS } from "./parts";

const PERCENT = 100;
const SIDE_NOTE = "tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.78rem] tw:leading-normal";

function Settings({ page }: { page: StorePage }) {
  const { store } = page;
  const dashboard = store.dashboard ? safeHref(store.dashboard) : null;
  const rows = [{ label: "Kind", value: store.kind_words }, ...page.settings];
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="How it's set up">
      <div class={OV_PANEL_HEAD}>
        <h2>How it's set up</h2>
      </div>
      {store.description ? <p class="tw:mt-0 tw:mb-1.5 tw:text-[.84rem]">{store.description}</p> : null}
      <dl class={SETTINGS}>
        {rows.map((setting) => (
          <div key={setting.label}>
            <dt>{setting.label}</dt>
            <dd>{setting.value}</dd>
          </div>
        ))}
      </dl>
      {dashboard ? (
        <a
          class="tw:inline-flex tw:items-center tw:gap-1 tw:mt-2.5 tw:text-[.84rem]"
          href={dashboard}
          target="_blank"
          rel="noopener noreferrer"
        >
          OpenSearch Dashboards
          <Icon of={ExternalLink} size={13} />
        </a>
      ) : null}
    </section>
  );
}

function DomainCost({ page }: { page: StorePage }) {
  const parts = page.cost_parts.flatMap((part) => (part.monthly ? [{ label: part.label, monthly: part.monthly }] : []));
  const total = parts.reduce((sum, part) => sum + part.monthly, 0);
  const unpriced = page.cost_parts.filter((part) => part.monthly === null).map((part) => part.label.toLowerCase());
  return (
    <>
      <div class={`${COST_BAR} ${GROW_RIGHT}`} aria-hidden="true">
        {parts.map((part, index) => (
          <i
            key={part.label}
            style={{ width: `${(part.monthly / total) * PERCENT}%`, background: partColour(index) }}
          />
        ))}
      </div>
      <dl class={COST_ROWS}>
        {parts.map((part, index) => (
          <Fragment key={part.label}>
            <i style={{ background: partColour(index) }} />
            <dt class="tw:text-[.8rem]">{part.label}</dt>
            <dd>{monthlyMoney(part.monthly)}</dd>
          </Fragment>
        ))}
      </dl>
      {unpriced.length ? <p class={SIDE_NOTE}>{`No known price for its ${unpriced.join(" and ")}.`}</p> : null}
    </>
  );
}

function SharedWith({ names }: { names: string[] }) {
  if (!names.length) return null;
  return (
    <p class={SIDE_NOTE}>
      Shared with{" "}
      {names.map((name, index) => (
        <Fragment key={name}>
          {index ? ", " : ""}
          <a href={storePage(name)}>{name}</a>
        </Fragment>
      ))}
      .
    </p>
  );
}

function CollectionCost({ page, capacity }: { page: StorePage; capacity: ServerlessCapacity }) {
  const { note } = page.cost;
  return (
    <>
      <p class="tw:m-0 tw:text-[.84rem]">{`It's ${note}.`}</p>
      <SharedWith names={page.cost.shares_with} />
      <p class={SIDE_NOTE}>
        {`Every collection in the region together: about ${monthlyMoney(capacity.monthly)} a month. ${capacityWords(capacity)} Storage is billed on top.`}
      </p>
    </>
  );
}

function Cost({ page }: { page: StorePage }) {
  const { cost, capacity } = page;
  if (cost.monthly === null) return null;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Cost">
      <div class={OV_PANEL_HEAD}>
        <h2>{`${monthlyMoney(cost.monthly)} a month`}</h2>
        <span>{capacity ? "at least" : "estimate"}</span>
      </div>
      {capacity ? <CollectionCost page={page} capacity={capacity} /> : <DomainCost page={page} />}
    </section>
  );
}

/** The side column. */
export function OverviewSide({ page }: { page: StorePage }) {
  return (
    <aside class="aa-os-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <Settings page={page} />
      <Cost page={page} />
    </aside>
  );
}
