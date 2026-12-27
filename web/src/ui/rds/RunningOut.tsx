/**
 * What the RDS list opens with: the databases about to run out of something, the most urgent first, each a drum filled as
 * far as it's used with its one figure ('6 days until its disk is full'), beside where the month's money goes.
 */

import type { DatabaseListing, Limit, ListedDatabase } from "../../api/rds";
import { lastDays } from "../../lib/dayWindow";
import { databasePage } from "../../lib/rds";
import { type CostSlice, costSlices, monthlyMoney, runningOut, urgency } from "../../lib/rdsList";
import { useListDays } from "../ListFrame";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { LiveNim } from "../nim/LiveNim";
import { GROW_RIGHT, partColour } from "../overview/Parts";
import { Tank } from "./Tank";

const PERCENT = 100;
const NAMED_SLICES = 3;
const CARD = [
  "aa-db-short tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:items-center tw:gap-4 tw:py-2 tw:px-4.5 tw:text-ink",
  "tw:no-underline tw:[&+&]:border-l tw:[&+&]:border-line tw:hover:bg-paper tw:hover:text-ink",
  "tw:motion-safe:[transition:background-color_.15s] tw:[&:hover_.aa-db-short-name]:text-accent",
].join(" ");

function Short({ database, limit }: { database: ListedDatabase; limit: Limit }) {
  const { figure, words } = urgency(limit);
  return (
    <a class={CARD} href={databasePage(database.ref, "", { look: limit.key })}>
      <Tank share={limit.share} isOff />
      <span class="tw:min-w-0">
        <span class="aa-db-short-name tw:block tw:truncate tw:font-mono tw:text-[.86rem] tw:font-semibold">
          {database.name}
        </span>
        <span class="tw:block tw:mt-1 tw:text-[1.55rem] tw:leading-tight tw:font-semibold tw:tracking-[-.02em] tw:text-bad">
          {figure}
        </span>
        <span class="tw:block tw:text-[.84rem]">{words}</span>
        <span class="tw:block tw:mt-1 tw:text-[.76rem] tw:text-muted">{limit.says}</span>
      </span>
    </a>
  );
}

function sliceColour(slice: CostSlice, place: number): string {
  return slice.isUnused ? "var(--bad)" : partColour(place);
}

/** The bill as one bar, a part per database; what nobody uses in red, and named whatever its size. */
function Money({ databases }: { databases: ListedDatabase[] }) {
  const slices = costSlices(databases);
  const total = slices.reduce((sum, slice) => sum + slice.monthly, 0);
  const unused = slices.filter((slice) => slice.isUnused);
  const wasted = unused.reduce((sum, slice) => sum + slice.monthly, 0);
  if (!total) return null;
  const used = slices.filter((slice) => !slice.isUnused);
  const named = [...unused, ...used.slice(0, NAMED_SLICES - Math.min(unused.length, 1))];
  return (
    <section class={`${OV_PANEL} aa-db-money ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="What they cost">
      <div class={OV_PANEL_HEAD}>
        <h2>{`${monthlyMoney(total)} a month`}</h2>
        <span>estimate</span>
      </div>
      <div
        class={`tw:flex tw:gap-0.5 tw:h-3 tw:my-3 tw:rounded-[6px] tw:overflow-hidden ${GROW_RIGHT}`}
        aria-hidden="true"
      >
        {[...unused, ...used].map((slice) => (
          <i
            key={slice.name}
            style={{
              width: `${(slice.monthly / total) * PERCENT}%`,
              background: sliceColour(slice, used.indexOf(slice)),
            }}
          />
        ))}
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none tw:text-[.82rem]">
        {named.map((slice) => (
          <li key={slice.name} class="tw:flex tw:items-center tw:gap-2 tw:py-0.5">
            <i
              class="tw:w-2 tw:h-2 tw:rounded-[2px] tw:flex-none"
              style={{ background: sliceColour(slice, used.indexOf(slice)) }}
            />
            <code class="tw:truncate">{slice.name}</code>
            {slice.isUnused ? <span class="tw:text-bad">nobody uses it</span> : null}
            <span class="tw:ml-auto tw:[font-variant-numeric:tabular-nums]">{monthlyMoney(slice.monthly)}</span>
          </li>
        ))}
      </ul>
      {wasted ? (
        <p class="tw:mt-2 tw:mb-0 tw:text-[.78rem] tw:text-muted">
          {`${Math.round((wasted / total) * PERCENT)}% of the bill is for what nobody connects to.`}
        </p>
      ) : null}
    </section>
  );
}

/** The region in two panels; nothing until the numbers are read. */
export function RunningOut({ listing }: { listing: DatabaseListing }) {
  const days = useListDays();
  if (!listing.steps.includes("usage") || !listing.databases.length) return null;
  const short = runningOut(listing.databases);
  return (
    <div class="tw:grid tw:grid-cols-[minmax(0,1fr)_300px] tw:gap-4.5">
      <section class={`${OV_PANEL} aa-db-next tw:px-0! ${OV_ENTER}`} aria-label="Runs out next">
        <div class={`${OV_PANEL_HEAD} tw:px-4.5`}>
          <h2>{short.length ? "Runs out next" : "Nothing is about to run out"}</h2>
          <span>{short.length ? `in the busiest hours of ${lastDays(days)}` : ""}</span>
        </div>
        {short.length ? (
          <div class="tw:grid tw:grid-flow-col tw:auto-cols-fr tw:mt-1">
            {short.map(({ database, limit }) => (
              <Short key={database.ref} database={database} limit={limit} />
            ))}
          </div>
        ) : (
          <div class="tw:flex tw:items-center tw:gap-4 tw:px-4.5 tw:text-[.9rem]">
            <LiveNim mood="napping" size={84} />
            Every database has room on its disk and connections, memory and CPU to spare.
          </div>
        )}
      </section>
      <Money databases={listing.databases} />
    </div>
  );
}
