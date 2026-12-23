/**
 * The page of an OpenSearch domain or Serverless collection (`#/opensearch/@store/vectors-prod`): Overview and Indexes,
 * from its indexes read once (GET /api/opensearch/store, server/os_pages.py); Documents, a sample of an index's
 * documents and how healthy their vectors are; and Search, the documents nearest to a question. The index a tab is on,
 * and what it asks, are in the address.
 */

import type { LucideIcon } from "lucide-preact";
import { FileText, LayoutDashboard, List, RotateCw, Search } from "lucide-preact";
import { useState } from "preact/hooks";
import type { StorePage as Page } from "../../api/opensearch";
import type { Service } from "../../api/types";
import { ActionsContext, copyText } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import { formTextsOf } from "../../lib/kbPages";
import { type Route, routeFor } from "../../lib/route";
import {
  DOCUMENTS_TAB,
  INDEXES_TAB,
  OPENSEARCH,
  OVERVIEW_TAB,
  SEARCH_TAB,
  STORE_TABS,
  type StoreTab,
  storeAddress,
  storePage,
  storePageForAction,
  storeTabOf,
} from "../../lib/storePage";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { CRUMBS, GHOST, HEAD, OV, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { useRead } from "../useRead";
import { DocumentsTab } from "./DocumentsTab";
import { IndexesTab } from "./IndexesTab";
import { OverviewTab } from "./OverviewTab";
import { SearchTab } from "./SearchTab";

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  [INDEXES_TAB]: List,
  [DOCUMENTS_TAB]: FileText,
  [SEARCH_TAB]: Search,
};

function TabLink({ name, tab, isOn }: { name: string; tab: StoreTab; isOn: boolean }) {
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
          href={storePage(name, tab.key)}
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

function TabBar({ name, picked }: { name: string; picked: StoreTab }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${name}'s tabs`}>
      {STORE_TABS.map((tab) => (
        <TabLink key={tab.key} name={name} tab={tab} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

const ONE_OF: Record<Page["store"]["kind"], string> = {
  collection: "one collection",
  domain: "one domain",
  endpoint: "one address",
};

interface HeadProps {
  service: Service;
  name: string;
  page: Page | null;
  isReading: boolean;
  /** Reads it again, or null on a tab that reads for itself. */
  onRead: (() => void) | null;
}

function Head({ service, name, page, isReading, onRead }: HeadProps) {
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={`#/${service.key}`}>{service.title}</a>
        {" › "}
        {page ? ONE_OF[page.store.kind] : "one of them"}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code>{name}</code>
        {page?.store.region ? <RegionTag code={page.store.region} /> : null}
        <button
          class={GHOST}
          type="button"
          title="Copy the call that shows it in a notebook cell"
          onClick={() => copyText(`ui.indexes('${name}')`)}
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

/** What a click on a call does: open its place on these pages, else run its command. */
function useActions(service: Service, store: string, index: string) {
  const offered = new Set(service.commands.map((command) => command.name));
  const run = (action: Action) => {
    const command = service.commands.find((each) => each.name === action.command);
    const texts = command ? formTextsOf(command, action) : null;
    const elsewhere = command && texts ? routeFor(OPENSEARCH, command.name, { ...texts, run: "1" }) : null;
    const target = storePageForAction(action, { store, index }) ?? elsewhere;
    if (target) location.hash = target;
  };
  return { offered, run };
}

/** The page of the store `route` names, on the tab it asks for. */
export function StorePage({ service, route }: { service: Service; route: Route }) {
  const { name } = route;
  const tab = storeTabOf(route.args);
  const [readings, setReadings] = useState(0);
  const read = useRead<Page>(storeAddress(name, readings));
  const page = read.data;
  const actions = useActions(service, name, route.args.index ?? "");
  const readAgain = () => setReadings(readings + 1);
  return (
    <ActionsContext.Provider value={actions}>
      <Head
        service={service}
        name={name}
        page={page}
        isReading={read.reading}
        onRead={tab.key === OVERVIEW_TAB || tab.key === INDEXES_TAB ? readAgain : null}
      />
      <TabBar name={name} picked={tab} />
      <div class={`${OV} aa-os`}>
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="opensearch">Reading its settings, its indexes and their vectors…</Waiting>
        ) : null}
        {page && tab.key === OVERVIEW_TAB ? <OverviewTab page={page} name={name} offered={actions.offered} /> : null}
        {page && tab.key === INDEXES_TAB ? (
          <IndexesTab page={page} args={route.args} name={name} offered={actions.offered} />
        ) : null}
        {page && tab.key === DOCUMENTS_TAB ? (
          <DocumentsTab page={page} args={route.args} name={name} offered={actions.offered} />
        ) : null}
        {page && tab.key === SEARCH_TAB ? (
          <SearchTab page={page} args={route.args} name={name} offered={actions.offered} />
        ) : null}
      </div>
    </ActionsContext.Provider>
  );
}
