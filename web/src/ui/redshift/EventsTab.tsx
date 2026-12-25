/** The Events tab: what Redshift wrote about a cluster in the last 14 days, newest first, the errors marked. */

import type { WarehousePage } from "../../api/redshift";
import { momentWords } from "../../lib/ecs";
import { FL_STATUS, FL_STATUS_DOT, FL_TABLE } from "../listLook";
import { QUIET } from "../look";

const LINE = [
  "tw:grid tw:grid-cols-[9em_9em_minmax(0,1fr)] tw:items-baseline tw:gap-4 tw:py-2.5 tw:px-4.5 tw:text-[.88rem]",
  "tw:border-t tw:border-line tw:first:border-t-0",
].join(" ");

function capitalized(text: string): string {
  return `${text[0]?.toUpperCase() ?? ""}${text.slice(1)}`;
}

export function EventsTab({ page }: { page: WarehousePage }) {
  return (
    <section aria-label="Events">
      {page.events.length ? (
        <ol class={`${FL_TABLE} aa-rs-events tw:m-0 tw:p-0 tw:list-none`}>
          {page.events.map((event, index) => (
            <li key={index} class={LINE}>
              <time class="tw:text-muted tw:text-[.8rem]" dateTime={event.time}>
                {momentWords(event.time)}
              </time>
              <span class={`${FL_STATUS} aa-tone-${event.is_error ? "bad" : "idle"} tw:justify-self-start`}>
                <span class={FL_STATUS_DOT} aria-hidden="true" />
                {event.is_error ? "Error" : capitalized(event.categories[0] ?? "event")}
              </span>
              <span class="tw:wrap-anywhere">{event.message}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p class={QUIET}>Redshift wrote nothing about it in the last 14 days.</p>
      )}
      <p class={`${QUIET} tw:mt-3`}>Redshift keeps a cluster's events for 14 days.</p>
    </section>
  );
}
