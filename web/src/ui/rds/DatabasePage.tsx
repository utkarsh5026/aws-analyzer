/**
 * An RDS or Aurora database's own page (`#/rds/@database/instance/orders-db`), drawn from one read (GET
 * /api/rds/database, server/rds_pages.py). The Overview says how it stands in one sentence, then everything it could run
 * out of beside the one picked, hour by hour, and what to fix beside what keeps it busy and its cost. Queries reads what kept it busy when
 * it's opened; Events and Settings read nothing more.
 */

import type { LucideIcon } from "lucide-preact";
import { LayoutDashboard, ListTree, RotateCw, SlidersHorizontal, Timer } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { DatabasePage as Page } from "../../api/rds";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { keptWindow } from "../../lib/dayWindow";
import { asksOf } from "../../lib/nimAnswers";
import {
  DATABASE_TABS,
  DAY_LIMITS,
  type DatabaseTab,
  databasePage,
  databaseTabOf,
  daysOf,
  EVENTS_TAB,
  LOAD_LIMITS,
  limitShown,
  loadWindowOf,
  machineWords,
  OVERVIEW_TAB,
  pageAddress,
  QUERIES_TAB,
  SETTINGS_TAB,
  verdictLinks,
} from "../../lib/rds";
import { nameOfRef } from "../../lib/redshift";
import type { Route } from "../../lib/route";
import { windowArgs } from "../../lib/timeWindow";
import { ServiceIcon } from "../bits";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { B_NOTE, CRUMBS, GHOST, HEAD, OV, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { Fixes, VerdictPanel } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { TimePicker } from "../TimePicker";
import { useRead } from "../useRead";
import { DatabaseSide } from "./DatabaseSide";
import { EventsTab } from "./EventsTab";
import { LimitPanel } from "./LimitPanel";
import { QueriesTab } from "./QueriesTab";
import { SettingsTab } from "./SettingsTab";

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  [QUERIES_TAB]: Timer,
  [EVENTS_TAB]: ListTree,
  [SETTINGS_TAB]: SlidersHorizontal,
};

interface TabLinkProps {
  name: string;
  tab: DatabaseTab;
  kept: Record<string, string>;
  isOn: boolean;
}

function TabLink({ name, tab, kept, isOn }: TabLinkProps) {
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
          href={databasePage(name, tab.key, kept)}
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

function TabBar({ name, picked, kept }: Pick<TabLinkProps, "name" | "kept"> & { picked: DatabaseTab }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${nameOfRef(name)}'s tabs`}>
      {DATABASE_TABS.map((tab) => (
        <TabLink key={tab.key} name={name} tab={tab} kept={kept} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

function OverviewBody({ page, look }: { page: Page; look: string }) {
  const shown = limitShown(page.limits, look);
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        asks={asksOf(page.answers)}
        findings={page.findings}
        links={verdictLinks(page)}
      />
      <LimitPanel page={page} shown={shown} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix."
          pageFor={() => null}
          labelFor={() => ""}
          offered={new Set()}
        />
        <DatabaseSide page={page} />
      </div>
    </>
  );
}

function TabBody({ tab, page, args }: { tab: DatabaseTab; page: Page; args: Record<string, string> }) {
  if (tab.key === QUERIES_TAB) return <QueriesTab page={page} args={args} />;
  if (tab.key === EVENTS_TAB) return <EventsTab page={page} />;
  if (tab.key === SETTINGS_TAB) return <SettingsTab page={page} />;
  return <OverviewBody page={page} look={args.look ?? ""} />;
}

interface ControlsProps {
  page: Page | null;
  picker: ComponentChildren;
  reading: boolean;
  onRead: () => void;
}

function Controls({ page, picker, reading, onRead }: ControlsProps) {
  const about = page ? machineWords(page) : "";
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      {picker}
      <span class="tw:text-muted tw:text-[.86rem]">{about}</span>
      <span class="tw:ml-auto" />
      {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
      <button type="button" class={GHOST} disabled={reading} onClick={onRead}>
        <Icon of={RotateCw} />
        {reading ? "Reading…" : "Read again"}
      </button>
    </div>
  );
}

function Head({ service, name, page }: { service: Service; name: string; page: Page | null }) {
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={`#/${service.key}`}>{service.title}</a>
        {" › Databases"}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code>{page?.database.name ?? nameOfRef(name)}</code>
        {page ? <RegionTag code={page.database.region} /> : null}
      </h1>
    </div>
  );
}

/** The time a tab reads, picked: days on the Overview, any stretch of a week on Queries, none on the others. */
function Picker({ name, tab, args, disabled }: PickerProps) {
  if (tab.key === OVERVIEW_TAB) {
    const look = args.look ? { look: args.look } : {};
    return (
      <DaysPicker
        id="aa-db-time"
        days={daysOf(args)}
        limits={DAY_LIMITS}
        hrefFor={(picked) => databasePage(name, "", { ...look, ...picked })}
        disabled={disabled}
      />
    );
  }
  if (tab.key !== QUERIES_TAB) return null;
  const member = args.member ? { member: args.member } : {};
  return (
    <TimePicker
      id="aa-db-load-time"
      value={loadWindowOf(args, new Date())}
      limits={LOAD_LIMITS}
      onPick={(window) => {
        const { since = "", until = "" } = windowArgs(window);
        location.hash = databasePage(name, QUERIES_TAB, { ...member, since, ...(until ? { until } : {}) });
      }}
      disabled={disabled}
    />
  );
}

interface PickerProps {
  name: string;
  tab: DatabaseTab;
  args: Record<string, string>;
  disabled: boolean;
}

const NO_ACTIONS = { offered: new Set<string>(), run: () => {} };

/** The page of the database `route` names, on the tab it asks for. */
export function DatabasePage({ service, route }: { service: Service; route: Route }) {
  const name = route.name;
  const tab = databaseTabOf(route.args);
  const [readings, setReadings] = useState(0);
  const address = pageAddress(name, daysOf(route.args), readings > 0);
  const read = useRead<Page>(readings ? `${address}&n=${readings}` : address);
  const page = read.data;
  return (
    <ActionsContext.Provider value={NO_ACTIONS}>
      <Head service={service} name={name} page={page} />
      <TabBar name={name} picked={tab} kept={keptWindow(route.args)} />
      <div class={`${OV} aa-db`}>
        <Controls
          page={page}
          picker={<Picker name={name} tab={tab} args={route.args} disabled={read.reading} />}
          reading={read.reading}
          onRead={() => setReadings(readings + 1)}
        />
        {read.error ? <Trouble>{`Couldn't read ${nameOfRef(name)}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="rds">Reading its settings, a week of its numbers and what RDS says of it…</Waiting>
        ) : null}
        {page ? (
          <>
            {page.notes.map((note) => (
              <p key={note} class={`${B_NOTE} aa-b-warn`}>
                {note}
              </p>
            ))}
            {tab.key === OVERVIEW_TAB ? <PastDays days={page} now="Its settings, and what it runs on," /> : null}
            <TabBody tab={tab} page={page} args={route.args} />
          </>
        ) : null}
      </div>
    </ActionsContext.Provider>
  );
}
