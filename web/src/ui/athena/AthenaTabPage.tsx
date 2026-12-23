/**
 * Athena and the Glue Data Catalog's page, a tab at a time (`#/athena/overview`, `queries`, `costs`, `failures`,
 * `tables`, `crawlers`, `price`): the head, the tabs with what each counts, the window read (the TimePicker's, in the
 * address), and the tab, all drawn from one read (GET /api/athena/overview), so moving between them reads nothing.
 */

import type { LucideIcon } from "lucide-preact";
import { Bug, Calculator, CircleX, Coins, LayoutDashboard, ListTree, RotateCw, Table2 } from "lucide-preact";
import { useMemo, useState } from "preact/hooks";
import type { AthenaPage } from "../../api/athena";
import type { Service } from "../../api/types";
import { ActionsContext, copyText } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import {
  ATHENA_TABS,
  type AthenaTab,
  athenaAddress,
  athenaPage,
  athenaPageForAction,
  athenaTabOf,
  athenaWindow,
  COSTS_TAB,
  CRAWLERS_TAB,
  FAILURES_TAB,
  OVERVIEW_TAB,
  PRICE_TAB,
  QUERIES_TAB,
  TABLES_TAB,
  tabCount,
  windowOptions,
} from "../../lib/athenaPage";
import type { TimeWindow } from "../../lib/timeWindow";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { CRUMBS, GHOST, HEAD, OV, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { whole } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { TimePicker } from "../TimePicker";
import { useRead } from "../useRead";
import { Costs } from "./Costs";
import { Crawlers } from "./Crawlers";
import { Failures } from "./Failures";
import { Overview } from "./Overview";
import { Price } from "./Price";
import { Queries } from "./Queries";
import { Tables } from "./Tables";

const COUNT = [
  "aa-at-count tw:ml-1 tw:py-px tw:px-1.5 tw:rounded-full tw:font-mono tw:text-[.7rem] tw:font-medium",
  "tw:bg-paper-2 tw:text-muted tw:[&.aa-bad]:bg-bad-soft tw:[&.aa-bad]:text-bad",
].join(" ");
const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  [QUERIES_TAB]: ListTree,
  [COSTS_TAB]: Coins,
  [FAILURES_TAB]: CircleX,
  [TABLES_TAB]: Table2,
  [CRAWLERS_TAB]: Bug,
  [PRICE_TAB]: Calculator,
};
const CALLS: Record<string, string> = {
  [QUERIES_TAB]: "ui.queries()",
  [COSTS_TAB]: "ui.expensive()",
  [FAILURES_TAB]: "ui.failures()",
  [TABLES_TAB]: "ui.catalog()",
  [CRAWLERS_TAB]: "ui.crawlers()",
  [PRICE_TAB]: "ui.query_code('SELECT ...')",
};

interface TabLinkProps {
  tab: AthenaTab;
  page: AthenaPage | null;
  options: Record<string, string>;
  isOn: boolean;
}

function TabLink({ tab, page, options, isOn }: TabLinkProps) {
  const drawing = TAB_ICONS[tab.key] ?? LayoutDashboard;
  const count = page ? tabCount(page, tab.key) : null;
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
          href={athenaPage(tab.key, options)}
          class={isOn ? "aa-on" : ""}
          aria-current={isOn ? "page" : undefined}
        >
          <Icon of={drawing} />
          {tab.label}
          {count ? <span class={`${COUNT}${count.isBad ? " aa-bad" : ""}`}>{whole(count.count)}</span> : null}
        </a>
      )}
    </WithTip>
  );
}

function TabBar({ picked, page, options }: { picked: AthenaTab } & Pick<TabLinkProps, "page" | "options">) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label="Athena's tabs">
      {ATHENA_TABS.map((tab) => (
        <TabLink key={tab.key} tab={tab} page={page} options={options} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

function Head({ service, region, tab }: { service: Service; region: string; tab: AthenaTab }) {
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {` › ${service.title} › ${tab.label}`}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        {service.title}
        {region ? <RegionTag code={region} /> : null}
        <button
          class={GHOST}
          type="button"
          title="Copy the call that shows this in a notebook cell"
          onClick={() => copyText(CALLS[tab.key] ?? "ui.overview()")}
        >
          Copy as cell
        </button>
      </h1>
    </div>
  );
}

/** The window read and Read again, over Athena's tabs and a table's page. */
export function Controls(props: {
  /** Null for a tab that reads no window. */
  window: TimeWindow | null;
  onPick: (window: TimeWindow) => void;
  readAt: string;
  reading: boolean;
  onRead: () => void;
}) {
  const { window, onPick, readAt, reading, onRead } = props;
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      {window ? <TimePicker id="aa-at-time" value={window} onPick={onPick} disabled={reading} /> : null}
      <span class="tw:ml-auto" />
      {readAt ? <span class={QUIET}>{`Read ${readAgo(readAt)}`}</span> : null}
      <button type="button" class={GHOST} disabled={reading} onClick={onRead}>
        {reading ? (
          "Reading…"
        ) : (
          <>
            <Icon of={RotateCw} />
            Read again
          </>
        )}
      </button>
    </div>
  );
}

/** What a call in a finding does on Athena's pages: it opens the place that took its report's. */
export function useAthenaActions(service: Service, options: Record<string, string>) {
  const offered = new Set(service.commands.map((command) => command.name));
  const run = (action: Action) => {
    const route = athenaPageForAction(action, options);
    if (route) location.hash = route;
  };
  return { offered, run };
}

interface BodyProps {
  tab: AthenaTab;
  page: AthenaPage;
  options: Record<string, string>;
  args: Record<string, string>;
  offered: Set<string>;
}

function TabBody({ tab, page, options, args, offered }: BodyProps) {
  const shared = { page, window: options, args };
  if (tab.key === QUERIES_TAB) return <Queries {...shared} />;
  if (tab.key === COSTS_TAB) return <Costs {...shared} />;
  if (tab.key === FAILURES_TAB) return <Failures {...shared} />;
  if (tab.key === TABLES_TAB) return <Tables {...shared} />;
  if (tab.key === CRAWLERS_TAB) return <Crawlers {...shared} />;
  if (tab.key === PRICE_TAB) return <Price page={page} args={args} />;
  return <Overview page={page} window={options} offered={offered} />;
}

/** The region's page on the tab `tabKey`. */
export function AthenaTabPage(props: { service: Service; args: Record<string, string>; tabKey: string }) {
  const { service, args, tabKey } = props;
  const tab = athenaTabOf(tabKey);
  const [readings, setReadings] = useState(0);
  const { since = "", until = "" } = args;
  const window = useMemo(() => athenaWindow({ since, until }, new Date()), [since, until]);
  const options = windowOptions(window);
  const base = useMemo(() => athenaAddress("overview", window, new Date()), [window]);
  const read = useRead<AthenaPage>(readings ? `${base}&refresh=true&n=${readings}` : base);
  const page = read.data;
  const actions = useAthenaActions(service, options);
  const pickWindow = (picked: TimeWindow) => {
    location.hash = athenaPage(tab.key, windowOptions(picked));
  };
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} region={page?.region ?? ""} tab={tab} />
      <TabBar picked={tab} page={page} options={options} />
      <div class={`${OV} aa-at`}>
        <Controls
          window={tab.key === PRICE_TAB ? null : window}
          onPick={pickWindow}
          readAt={page?.read_at ?? ""}
          reading={read.reading}
          onRead={() => setReadings(readings + 1)}
        />
        {read.error ? <Trouble>{`Couldn't read the region: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="athena">Reading the queries, the catalog's tables and folders, and the crawlers…</Waiting>
        ) : null}
        {page ? <TabBody tab={tab} page={page} options={options} args={args} offered={actions.offered} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}
