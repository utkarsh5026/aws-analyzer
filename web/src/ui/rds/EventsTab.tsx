/** The Events tab: what's waiting to be updated, then what RDS wrote about the database in 14 days, newest first. */

import type { DatabasePage } from "../../api/rds";
import { dateWords, momentWords } from "../../lib/ecs";
import { eventTone } from "../../lib/rds";
import { FL_STATUS, FL_STATUS_DOT, FL_TABLE } from "../listLook";
import { OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";

const LINE = [
  "tw:grid tw:grid-cols-[9em_10em_minmax(0,1fr)] tw:items-baseline tw:gap-4 tw:py-2.5 tw:px-4.5 tw:text-[.88rem]",
  "tw:border-t tw:border-line tw:first:border-t-0",
].join(" ");

function capitalized(text: string): string {
  return `${text[0]?.toUpperCase() ?? ""}${text.slice(1)}`;
}

function Ahead({ page }: { page: DatabasePage }) {
  if (!page.maintenance.length) return null;
  return (
    <section class={`${OV_PANEL} aa-db-ahead`} aria-label="Waiting to be applied">
      <div class={OV_PANEL_HEAD}>
        <h2>Updates waiting</h2>
        <span>{page.database.maintenance_window && `window ${page.database.maintenance_window} UTC`}</span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none tw:text-[.88rem]">
        {page.maintenance.map((each) => (
          <li key={each.action}>
            {each.about || each.action}
            {each.applied_at ? (
              <span class="tw:text-muted">{` · ${each.is_forced ? "AWS applies it by" : "planned for"} ${dateWords(each.applied_at)}`}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EventsTab({ page }: { page: DatabasePage }) {
  return (
    <>
      <Ahead page={page} />
      <section aria-label="Events">
        {page.events.length ? (
          <ol class={`${FL_TABLE} aa-db-events tw:m-0 tw:p-0 tw:list-none`}>
            {page.events.map((event, index) => (
              <li key={index} class={LINE}>
                <time class="tw:text-muted tw:text-[.8rem]" dateTime={event.time}>
                  {momentWords(event.time)}
                </time>
                <span class={`${FL_STATUS} aa-tone-${eventTone(event.categories)} tw:justify-self-start`}>
                  <span class={FL_STATUS_DOT} aria-hidden="true" />
                  {capitalized(event.categories[0] ?? "event")}
                </span>
                <span class="tw:wrap-anywhere">
                  {page.members.length > 1 ? <code class="tw:mr-2 tw:text-muted">{event.source}</code> : null}
                  {event.message}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p class={QUIET}>RDS wrote nothing about it in the last 14 days.</p>
        )}
        <p class={`${QUIET} tw:mt-3`}>RDS keeps events for 14 days.</p>
      </section>
    </>
  );
}
