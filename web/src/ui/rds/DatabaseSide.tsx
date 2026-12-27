/** The Overview's side column: the statements that keep it busy, what the database costs a month by part, how long its version is supported, its instances. */

import { Fragment } from "preact";
import type { DatabasePage, LoadPage } from "../../api/rds";
import { dayArgs, isOver } from "../../lib/dayWindow";
import { dateWords } from "../../lib/ecs";
import { monthlyMoney } from "../../lib/functionList";
import { DEFAULT_DAYS, databasePage, loadAddress, loadWindowOf, QUERIES_TAB, supportWords } from "../../lib/rds";
import { shareWords } from "../../lib/redshift";
import { SqlText } from "../athena/parts";
import { FL_STATUS, FL_STATUS_DOT } from "../listLook";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { COST_BAR, COST_ROWS, GROW_RIGHT, partColour } from "../overview/Parts";
import { useRead } from "../useRead";

const SIDE_NOTE = "tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.78rem] tw:leading-normal";
const PERCENT = 100;

function Cost({ page }: { page: DatabasePage }) {
  const monthly = page.cost.reduce((sum, part) => sum + part.monthly, 0);
  return (
    <section class={`${OV_PANEL} aa-db-cost ${OV_ENTER}`} style={{ "--aa-step": 5 }} aria-label="Cost">
      <div class={OV_PANEL_HEAD}>
        <h2>{page.cost.length ? `${monthlyMoney(monthly)} a month` : "Cost"}</h2>
        <span>{page.cost.length ? "estimate" : "not known"}</span>
      </div>
      {monthly ? (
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

function Version({ page }: { page: DatabasePage }) {
  const support = supportWords(page.support, new Date());
  if (!support) return null;
  return (
    <section class={`${OV_PANEL} aa-db-version ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="Its version">
      <div class={OV_PANEL_HEAD}>
        <h2>{`${page.database.engine_title} ${page.support?.major ?? ""}`}</h2>
        <span class={`${FL_STATUS} aa-tone-${support.tone}`}>
          <span class={FL_STATUS_DOT} aria-hidden="true" />
          {support.label}
        </span>
      </div>
      <p class={SIDE_NOTE}>
        {`Until ${dateWords(support.until)}. Past its standard support, AWS bills a version for every vCPU.`}
      </p>
    </section>
  );
}

/** Each instance of a cluster, with what it's closest to running out of. */
function Instances({ page }: { page: DatabasePage }) {
  if (page.members.length < 2) return null;
  return (
    <section class={`${OV_PANEL} aa-db-members ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Its instances">
      <div class={OV_PANEL_HEAD}>
        <h2>{`${page.members.length} instances`}</h2>
        <a href={databasePage(page.database.ref, QUERIES_TAB, dayArgs(page, DEFAULT_DAYS))}>Queries</a>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none tw:text-[.86rem]">
        {page.members.map((member) => {
          const closest = [...member.limits].sort((one, other) => other.share - one.share)[0];
          return (
            <li key={member.name} class="tw:py-2 tw:border-t tw:border-line tw:first:border-t-0">
              <span class="tw:flex tw:justify-between tw:gap-2">
                <code class="tw:truncate">{member.name}</code>
                <span class="tw:text-muted">{member.is_writer ? "writer" : "reader"}</span>
              </span>
              <span class="tw:block tw:mt-0.5 tw:text-[.78rem] tw:text-muted">
                {[
                  member.instance_class,
                  member.zone,
                  closest && `${closest.label.toLowerCase()} ${shareWords(closest.share)} used`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const SHOWN_STATEMENTS = 3;

/** The statements that keep it busy, the heaviest first, read once the page is drawn; the Queries tab has them all. */
function Busiest({ page }: { page: DatabasePage }) {
  const member = page.members.find((each) => each.load_days > 0);
  const kept = dayArgs(page, DEFAULT_DAYS);
  const window = isOver(page) ? loadWindowOf(kept, new Date()) : undefined;
  const address = member && !page.database.is_stopped ? loadAddress(page.database.ref, member.name, window) : null;
  const { data } = useRead<LoadPage>(address);
  if (!member || !data?.queries.length) return null;
  return (
    <section class={`${OV_PANEL} aa-db-busiest ${OV_ENTER}`} style={{ "--aa-step": 4 }} aria-label="What keeps it busy">
      <div class={OV_PANEL_HEAD}>
        <h2>What keeps it busy</h2>
        <a href={databasePage(page.database.ref, QUERIES_TAB, { member: member.name, ...kept })}>All of them</a>
      </div>
      <ol class="tw:m-0 tw:p-0 tw:list-none">
        {data.queries.slice(0, SHOWN_STATEMENTS).map((query) => (
          <li key={query.id} class="tw:py-2.5 tw:border-t tw:border-line tw:first:border-t-0 tw:first:pt-1">
            <code class="tw:block tw:text-[.74rem] tw:leading-normal tw:line-clamp-2" title={query.text}>
              <SqlText sql={query.text} />
            </code>
            <span class="tw:flex tw:items-center tw:gap-2 tw:mt-1.5 tw:text-[.76rem] tw:text-muted">
              <b class="tw:w-9 tw:text-ink tw:font-semibold">{shareWords(query.share)}</b>
              <span class="tw:flex-1 tw:h-1.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden" aria-hidden="true">
                <i
                  class={`tw:block tw:h-full tw:rounded-[3px] tw:bg-accent ${GROW_RIGHT}`}
                  style={{ width: `${query.share * PERCENT}%` }}
                />
              </span>
            </span>
            <span class="tw:block tw:mt-1 tw:text-[.76rem] tw:text-muted">{query.waits[0]?.says}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function DatabaseSide({ page }: { page: DatabasePage }) {
  return (
    <aside class="aa-db-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <Busiest page={page} />
      <Cost page={page} />
      <Instances page={page} />
      <Version page={page} />
    </aside>
  );
}
