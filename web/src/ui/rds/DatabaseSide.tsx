/** The Overview's side column: what the database costs a month by part, how long its version is supported, its instances. */

import { Fragment } from "preact";
import type { DatabasePage } from "../../api/rds";
import { dateWords } from "../../lib/ecs";
import { monthlyMoney } from "../../lib/functionList";
import { databasePage, QUERIES_TAB, supportWords } from "../../lib/rds";
import { shareWords } from "../../lib/redshift";
import { FL_STATUS, FL_STATUS_DOT } from "../listLook";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { COST_BAR, COST_ROWS, GROW_RIGHT, partColour } from "../overview/Parts";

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
        <a href={databasePage(page.database.ref, QUERIES_TAB)}>Queries</a>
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

export function DatabaseSide({ page }: { page: DatabasePage }) {
  return (
    <aside class="aa-db-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <Cost page={page} />
      <Instances page={page} />
      <Version page={page} />
    </aside>
  );
}
