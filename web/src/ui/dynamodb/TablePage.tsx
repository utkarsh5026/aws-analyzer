/**
 * A DynamoDB table's own page (`#/dynamodb/@table/orders`): Overview, from the table read once (GET
 * /api/dynamodb/tables/<table>, server/ddb_pages.py), which reads none of its items; Items, the table's data, asked for
 * by key, from the start or spread across it, and counted; Schema, what a sample of its items looks like, each value
 * counted and the largest found (SchemaTab); Query advisor, how a program should ask for what it needs (AdvisorTab); and PartiQL, a SELECT (SqlTab). It's all DynamoDB has here besides the
 * list it's opened from (TableList). The Query writer (WriterTab) turns plain words into a query, with the agent.
 */

import type { LucideIcon } from "lucide-preact";
import {
  Braces,
  LayoutDashboard,
  RotateCw,
  Route as RouteIcon,
  Rows3,
  SquareTerminal,
  WandSparkles,
} from "lucide-preact";
import { useState } from "preact/hooks";
import type { TablePage as Page } from "../../api/dynamodb";
import type { Service } from "../../api/types";
import { ActionsContext, copyText } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import { askedDays } from "../../lib/dayWindow";
import type { Route } from "../../lib/route";
import { parseRoute } from "../../lib/route";
import {
  ADVISOR_TAB,
  DAY_LIMITS,
  DYNAMODB,
  ITEMS_TAB,
  OVERVIEW_TAB,
  PARTIQL_TAB,
  SCHEMA_TAB,
  TABLE_TABS,
  type TableTab,
  tableAddress,
  tablePage,
  tablePageForAction,
  tableTabOf,
  WRITER_TAB,
} from "../../lib/tablePage";
import { ServiceIcon } from "../bits";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { CRUMBS, GHOST, HEAD, OV, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { useRead } from "../useRead";
import { WatchPageButton } from "../watch/WatchButton";
import { AdvisorTab } from "./AdvisorTab";
import { ItemsTab } from "./ItemsTab";
import { OverviewTab } from "./OverviewTab";
import { SchemaTab } from "./SchemaTab";
import { SqlTab } from "./SqlTab";
import { WriterTab } from "./WriterTab";

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  [ITEMS_TAB]: Rows3,
  [WRITER_TAB]: WandSparkles,
  [ADVISOR_TAB]: RouteIcon,
  [SCHEMA_TAB]: Braces,
  [PARTIQL_TAB]: SquareTerminal,
};

function TabLink({ name, tab, isOn }: { name: string; tab: TableTab; isOn: boolean }) {
  const drawing = TAB_ICONS[tab.key] ?? LayoutDashboard;
  const card: TipCard = {
    title: tab.label,
    icon: drawing,
    badge: isOn ? "Showing" : undefined,
    about: tab.about,
    shows: tab.shows,
    reads: tab.reads,
  };
  return (
    <WithTip card={card}>
      {(target) => (
        <a
          {...pointerHandlers(target)}
          aria-describedby={target.describedBy}
          href={tablePage(name, tab.key)}
          class={isOn ? "aa-on" : ""}
          aria-current={isOn ? "page" : undefined}
        >
          <Icon of={drawing} />
          {tab.label}
        </a>
      )}
    </WithTip>
  );
}

function TabBar({ name, picked }: { name: string; picked: TableTab }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${name}'s tabs`}>
      {TABLE_TABS.map((tab) => (
        <TabLink key={tab.key} name={name} tab={tab} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

interface HeadProps {
  service: Service;
  name: string;
  page: Page | null;
  isReading: boolean;
  /** Reads the table again, or null on a tab that reads for itself. */
  onRead: (() => void) | null;
}

function Head({ service, name, page, isReading, onRead }: HeadProps) {
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={`#/${service.key}`}>{service.title}</a>
        {` › ${name}`}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code>{name}</code>
        {page ? <RegionTag code={page.table.region} /> : null}
        <WatchPageButton route={parseRoute(tablePage(name))} />
        <button
          class={GHOST}
          type="button"
          title="Copy the call that shows this table in a notebook cell"
          onClick={() => copyText(`ui.table_info('${name}')`)}
        >
          Copy as cell
        </button>
        {page && onRead ? (
          <span class="tw:flex tw:items-center tw:gap-2">
            <span class={`${QUIET} tw:font-normal`}>{`Read ${readAgo(page.read_at)}`}</span>
            <button type="button" class={`${GHOST} tw:[&]:ml-0`} disabled={isReading} onClick={onRead}>
              <Icon of={RotateCw} />
              {isReading ? "Reading…" : "Read again"}
            </button>
          </span>
        ) : null}
      </h1>
    </div>
  );
}

function useActions(service: Service) {
  const offered = new Set(service.commands.map((command) => command.name));
  const run = (action: Action) => {
    location.hash = tablePageForAction(action) ?? `#/${DYNAMODB}`;
  };
  return { offered, run };
}

/** The page of the table `route` names, on the tab it asks for. */
export function TablePage({ service, route }: { service: Service; route: Route }) {
  const { name } = route;
  const tab = tableTabOf(route.args);
  const [readings, setReadings] = useState(0);
  const isOverview = tab.key === OVERVIEW_TAB;
  const days = askedDays(isOverview ? route.args : {}, DAY_LIMITS);
  const read = useRead<Page>(tableAddress(name, days, readings));
  const page = read.data;
  const actions = useActions(service);
  const readAgain = () => setReadings(readings + 1);
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} name={name} page={page} isReading={read.reading} onRead={isOverview ? readAgain : null} />
      <TabBar name={name} picked={tab} />
      <div class={`${OV} aa-ddb`}>
        {isOverview ? (
          <div class="aa-ov-controls tw:flex tw:items-center tw:gap-2">
            <DaysPicker
              id="ddb-days"
              days={days}
              limits={DAY_LIMITS}
              hrefFor={(window) => tablePage(name, OVERVIEW_TAB, window)}
              disabled={read.reading}
            />
          </div>
        ) : null}
        <PastDays days={days} now="Its size, settings and capacity" />
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="dynamodb">Reading its keys, indexes and settings, and its traffic…</Waiting>
        ) : null}
        {page && isOverview ? <OverviewTab page={page} offered={actions.offered} /> : null}
        {page && tab.key === ITEMS_TAB ? <ItemsTab page={page} route={route} /> : null}
        {page && tab.key === WRITER_TAB ? <WriterTab page={page} route={route} /> : null}
        {page && tab.key === ADVISOR_TAB ? <AdvisorTab page={page} route={route} /> : null}
        {page && tab.key === SCHEMA_TAB ? (
          <SchemaTab table={page.table} route={route} offered={actions.offered} />
        ) : null}
        {page && tab.key === PARTIQL_TAB ? <SqlTab page={page} route={route} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}
