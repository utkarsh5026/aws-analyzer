/**
 * A DynamoDB table's own page (`#/dynamodb/@table/orders`): Overview, from the table read once (GET
 * /api/dynamodb/tables/<table>, server/ddb_pages.py), which reads none of its items; Items, the table's data, asked for
 * by key or from the start; and Schema, the schema() report on a sample of items.
 */

import type { LucideIcon } from "lucide-preact";
import { Braces, LayoutDashboard, RotateCw, Rows3 } from "lucide-preact";
import { useState } from "preact/hooks";
import type { TablePage as Page } from "../../api/dynamodb";
import type { Service } from "../../api/types";
import { ActionsContext, copyText } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import { formTextsOf } from "../../lib/kbPages";
import { type Route, routeFor } from "../../lib/route";
import {
  DYNAMODB,
  ITEMS_TAB,
  OVERVIEW_TAB,
  SCHEMA_TAB,
  TABLE_TABS,
  type TableTab,
  tablePage,
  tablePageForAction,
  tableTabOf,
} from "../../lib/tablePage";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { CRUMBS, GHOST, HEAD, OV, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { RegionTag } from "../RegionPicker";
import { ReportTab } from "../ReportTab";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { useRead } from "../useRead";
import { ItemsTab } from "./ItemsTab";
import { OverviewTab } from "./OverviewTab";

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  [ITEMS_TAB]: Rows3,
  [SCHEMA_TAB]: Braces,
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
        {" › one table"}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code>{name}</code>
        {page ? <RegionTag code={page.table.region} /> : null}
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

function SchemaTab({ service, name }: { service: Service; name: string }) {
  const command = service.commands.find((each) => each.name === "schema");
  if (!command) return null;
  return <ReportTab service={service} command={command} formTexts={{ table: name }} pageFor={tablePageForAction} />;
}

function useActions(service: Service) {
  const offered = new Set(service.commands.map((command) => command.name));
  const run = (action: Action) => {
    const command = service.commands.find((each) => each.name === action.command);
    const texts = command ? formTextsOf(command, action) : null;
    const elsewhere = command && texts ? routeFor(DYNAMODB, command.name, { ...texts, run: "1" }) : null;
    const target = tablePageForAction(action) ?? elsewhere;
    if (target) location.hash = target;
  };
  return { offered, run };
}

/** The page of the table `route` names, on the tab it asks for. */
export function TablePage({ service, route }: { service: Service; route: Route }) {
  const { name } = route;
  const tab = tableTabOf(route.args);
  const [readings, setReadings] = useState(0);
  const base = `api/${DYNAMODB}/tables/${encodeURIComponent(name)}`;
  const read = useRead<Page>(readings ? `${base}?refresh=true&n=${readings}` : base);
  const page = read.data;
  const actions = useActions(service);
  const readAgain = () => setReadings(readings + 1);
  return (
    <ActionsContext.Provider value={actions}>
      <Head
        service={service}
        name={name}
        page={page}
        isReading={read.reading}
        onRead={tab.key === OVERVIEW_TAB ? readAgain : null}
      />
      <TabBar name={name} picked={tab} />
      <div class={`${OV} aa-ddb`}>
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="dynamodb">Reading its keys, indexes and settings, and the last day's traffic…</Waiting>
        ) : null}
        {page && tab.key === OVERVIEW_TAB ? <OverviewTab page={page} offered={actions.offered} /> : null}
        {page && tab.key === ITEMS_TAB ? <ItemsTab page={page} route={route} /> : null}
        {page && tab.key === SCHEMA_TAB ? <SchemaTab service={service} name={name} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}
